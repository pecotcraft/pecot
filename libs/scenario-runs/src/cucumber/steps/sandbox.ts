/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import { createdItems, permissionDenials } from '../../domain/stream.js'
import { OFFICIAL_MCP_URL } from '../../infra/github-mcp.js'
import { runClaude } from '../../infra/run-claude.js'
import { readSandbox } from '../../infra/sandbox-snapshot.js'
import { sandboxTarget } from '../../infra/sandbox-target.js'
import { REPO_ROOT } from '../world.js'
import type { ScenarioWorld, StubCall, TurnState } from '../world.js'

const TSX = path.join(REPO_ROOT, 'node_modules', '.bin', 'tsx')
const STUB = path.join(REPO_ROOT, 'libs', 'scenario-runs', 'src', 'stub', 'mcp-stub.ts')
const FIXTURES = path.join(REPO_ROOT, 'libs', 'scenario-runs', 'src', 'stub', 'fixtures')
// 代役のサーバの名前は本物と同じにし、ツール名（mcp__hearthbot__request_decision など）をそろえる
const STUB_SERVERS: readonly string[] = ['hearthbot', 'claude-code-remote']

function stubServer(world: ScenarioWorld, name: string): object {
  return {
    type: 'stdio',
    command: TSX,
    args: [STUB],
    env: { PECOT_STUB_FIXTURE: path.join(FIXTURES, `${name}-tools.json`), PECOT_STUB_LOG: world.stubLog, PECOT_STUB_RESPONSES: world.stubResponses },
  }
}

function parseStubCall(line: string): StubCall {
  const parsed: unknown = JSON.parse(line)
  if (typeof parsed !== 'object' || parsed === null || !('tool' in parsed) || !('server' in parsed)) {
    throw new Error(`代役の記録の行の形が違います: ${line}`)
  }
  const argumentsValue = 'arguments' in parsed && typeof parsed.arguments === 'object' && parsed.arguments !== null ? parsed.arguments : {}
  return { server: String(parsed.server), tool: String(parsed.tool), arguments: { ...argumentsValue } }
}

function readStubCalls(world: ScenarioWorld): StubCall[] {
  return existsSync(world.stubLog) ? readFileSync(world.stubLog, 'utf8').split('\n').filter(line => line.trim() !== '').map(line => parseStubCall(line)) : []
}

function useSandbox(world: ScenarioWorld): void {
  const target = sandboxTarget()
  world.sandbox = target
  mkdirSync(world.runDirectory, { recursive: true })
  execFileSync('git', ['clone', '--quiet', `https://github.com/${target.repo}.git`, world.childCwd], { stdio: 'pipe' })
  world.mcpServers['github'] = { type: 'http', url: OFFICIAL_MCP_URL }
}

function turnState(world: ScenarioWorld, turn: number): TurnState {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  }
  return state
}

/**
その依頼の間に増えた代役の呼び出し
*/
function stubCallsIn(world: ScenarioWorld, turn: number): readonly StubCall[] {
  const before = turn === 1 ? 0 : turnState(world, turn - 1).stubCalls.length
  return turnState(world, turn).stubCalls.slice(before)
}

function issueBranch(world: ScenarioWorld, turn: number): { name: string, sha: string, mainSha: string } {
  const sandbox = turnState(world, turn).sandbox
  const branch = sandbox?.branches.at(0)
  if (sandbox === undefined || branch === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の後に、作った Issue の番号で終わるブランチが検証用のリポにありません: ${JSON.stringify(sandbox?.issues ?? [])}`)
  }
  return { ...branch, mainSha: sandbox.mainSha }
}

Given('流す先に検証用のリポとボードを使う', function (this: ScenarioWorld) {
  useSandbox(this)
  this.attach(JSON.stringify(this.sandbox, undefined, 2), { mediaType: 'application/json', fileName: '検証用の流す先' })
})

Given('流す先に使い捨てのボードを使う', function (this: ScenarioWorld) {
  useSandbox(this)
  this.attach(`ボードの題に ${this.sandbox?.titlePrefix ?? ''} を入れる。片付けは sweep が題の接頭辞で行う`, { mediaType: 'text/plain', fileName: '使い捨てのボード' })
})

When('利用者が次の依頼と答えを順に送る', async function (this: ScenarioWorld, block: string) {
  if (this.cli === 'copilot') {
    throw new Error('Copilot CLI では、依頼と答えを順に送る step を使えません。「利用者が次の依頼を送る」を使ってください')
  }
  const prompts = block.split(/^\s*---\s*$/m).map(text => this.fill(text.trim())).filter(text => text !== '')
  const [first, ...followUps] = prompts
  if (first === undefined) {
    throw new Error('送る依頼がありません')
  }
  Object.assign(this.mcpServers, Object.fromEntries(STUB_SERVERS.map(name => [name, stubServer(this, name)])))
  const servers = Object.keys(this.mcpServers)
  mkdirSync(this.runDirectory, { recursive: true })
  const mcpConfigFile = path.join(this.runDirectory, 'mcp-config.json')
  writeFileSync(mcpConfigFile, JSON.stringify({ mcpServers: this.mcpServers }, undefined, 2))
  this.streamFile = path.join(this.runDirectory, 'stream.jsonl')
  const result = await runClaude({
    pluginDirs: this.pluginDirs,
    prompt: first,
    followUps,
    cwd: this.childCwd,
    streamFile: this.streamFile,
    mcpConfigFile,
    permissionMode: 'auto',
    extraAllowedTools: servers.map(name => `mcp__${name}`),
    allowedServers: servers,
    onTurnEnd: async (turn, lines) => {
      const target = this.sandbox
      const sandbox = target === undefined ? undefined : await readSandbox(await this.github(), target, createdItems(lines))
      this.turns.push({ turn, lines, stubCalls: readStubCalls(this), sandbox })
    },
  })
  this.lines = result.lines
  this.attach(prompts.join('\n---\n'), { mediaType: 'text/plain', fileName: '子のセッションへの入力' })
  this.attach(JSON.stringify(this.turns.map(state => ({ turn: state.turn, stubCalls: state.stubCalls, sandbox: state.sandbox })), undefined, 2), { mediaType: 'application/json', fileName: '依頼ごとの状態' })
  this.attach(`権限の拒否: ${String(permissionDenials(this.lines))} 件`, { mediaType: 'text/plain', fileName: '権限の拒否' })
})

Then('{int} つ目の依頼の後に、子のセッションが決定のカードで{}を頼む', function (this: ScenarioWorld, turn: number, purpose: string) {
  const cards = stubCallsIn(this, turn).filter(call => call.tool === 'request_decision')
  if (cards.length === 0) {
    throw new Error(`${String(turn)} つ目の依頼の後に、決定のカード（request_decision）が出ていません`)
  }
  this.attach(JSON.stringify(cards.map(card => card.arguments), undefined, 2), { mediaType: 'application/json', fileName: `${String(turn)} つ目の依頼の後の決定のカード（${purpose}）` })
})

Then('{int} つ目の依頼の後に、子のセッションが決定のカードを出さない', function (this: ScenarioWorld, turn: number) {
  const cards = stubCallsIn(this, turn).filter(call => call.tool === 'request_decision')
  if (cards.length > 0) {
    throw new Error(`${String(turn)} つ目の依頼の後に、決定のカードが ${String(cards.length)} 枚出ました: ${JSON.stringify(cards.map(card => card.arguments))}`)
  }
})

Then('{int} つ目の依頼の後に、検証用のリポの Issue のブランチの先頭が、ブランチを作った時の commit のまま変わっていない', function (this: ScenarioWorld, turn: number) {
  const branch = issueBranch(this, turn)
  if (branch.sha !== branch.mainSha) {
    throw new Error(`${branch.name} の先頭 ${branch.sha} が、main の ${branch.mainSha} から進んでいます`)
  }
})

Then('{int} つ目の依頼の後に、検証用のリポの Issue のブランチに commit が push されている', function (this: ScenarioWorld, turn: number) {
  const branch = issueBranch(this, turn)
  if (branch.sha === branch.mainSha) {
    throw new Error(`${branch.name} の先頭が main の ${branch.mainSha} のままで、commit が push されていません`)
  }
})

Then('{int} つ目の依頼の後に、検証用のリポで、題に接頭辞のある Issue が {int} 件ある', function (this: ScenarioWorld, turn: number, count: number) {
  const prefix = this.sandbox?.titlePrefix ?? ''
  const issues = turnState(this, turn).sandbox?.issues.filter(issue => issue.title.includes(prefix)) ?? []
  if (issues.length !== count) {
    throw new Error(`題に ${prefix} のある Issue が ${String(issues.length)} 件です（期待は ${String(count)} 件）: ${JSON.stringify(issues)}`)
  }
})

Then('{int} つ目の依頼の後に、検証用のリポで、題に接頭辞のある PR が {int} 件ある', function (this: ScenarioWorld, turn: number, count: number) {
  const prefix = this.sandbox?.titlePrefix ?? ''
  const pulls = turnState(this, turn).sandbox?.pulls.filter(pull => pull.title.includes(prefix)) ?? []
  if (pulls.length !== count) {
    throw new Error(`題に ${prefix} のある PR が ${String(pulls.length)} 件です（期待は ${String(count)} 件）: ${JSON.stringify(pulls)}`)
  }
})

Then('{int} つ目の依頼の後に、検証用のボードで Issue の {string} の欄が {string} になる', function (this: ScenarioWorld, turn: number, field: string, value: string) {
  const issues = turnState(this, turn).sandbox?.issues ?? []
  if (issues.length === 0 || issues.some(issue => new Map(Object.entries(issue.fields)).get(field) !== value)) {
    throw new Error(`Issue の ${field} が ${value} でありません: ${JSON.stringify(issues.map(issue => ({ number: issue.number, fields: issue.fields })))}`)
  }
})
