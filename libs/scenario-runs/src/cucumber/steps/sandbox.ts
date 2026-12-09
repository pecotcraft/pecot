import { execFileSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'

import { Given, Then, When } from '@cucumber/cucumber'

import { permissionDenials, toolCalls } from '../../domain/stream.js'
import type { ToolCall } from '../../domain/stream.js'
import { sandboxTarget } from '../../infra/sandbox-target.js'
import { runThread } from '../session-run.js'
import type { ScenarioWorld, TurnState } from '../world.js'

function useSandbox(world: ScenarioWorld): void {
  const target = sandboxTarget()
  world.sandbox = target
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ
  mkdirSync(world.runDirectory, { recursive: true })
  execFileSync('git', ['clone', '--quiet', `https://github.com/${target.repo}.git`, world.childCwd], { stdio: 'pipe' })
}

function turnState(world: ScenarioWorld, turn: number): TurnState {
  const state = world.turns.find(entry => entry.turn === turn)
  if (state === undefined) {
    throw new Error(`${String(turn)} つ目の依頼の result がありません。送った依頼は ${String(world.turns.length)} つです`)
  }
  return state
}

/**
その依頼の後にセッションが出した決定のカード
*/
function decisionCards(world: ScenarioWorld, turn: number): readonly ToolCall[] {
  return toolCalls(turnState(world, turn).lines).filter(call => call.name.endsWith('__request_decision'))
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

// 試験のスレッドは依頼を 1 つだけ受ける。答えの要る CUJ は「利用者が本番の作業で次の発言を順に送った」で観測する
When('利用者が次の依頼と答えを順に送る', async function (this: ScenarioWorld, block: string) {
  const prompts = block.split(/^\s*---\s*$/m).map(text => this.fill(text.trim())).filter(text => text !== '')
  const [prompt, ...answers] = prompts
  if (prompt === undefined) {
    throw new Error('送る依頼がありません')
  }
  if (answers.length > 0 || this.cli !== 'thread') {
    throw new Error('答えの要る CUJ は試験のスレッドで流せません。「利用者が本番の作業で次の発言を順に送った」で観測してください')
  }
  await runThread(this, prompt)
  this.attach(JSON.stringify(this.turns.map(state => ({ turn: state.turn, sandbox: state.sandbox })), undefined, 2), { mediaType: 'application/json', fileName: '依頼ごとの状態' })
  this.attach(`権限の拒否: ${String(permissionDenials(this.lines))} 件`, { mediaType: 'text/plain', fileName: '権限の拒否' })
})

Then('{int} つ目の依頼の後に、子のセッションが決定のカードで{}を頼む', function (this: ScenarioWorld, turn: number, purpose: string) {
  const cards = decisionCards(this, turn)
  if (cards.length === 0) {
    throw new Error(`${String(turn)} つ目の依頼の後に、決定のカード（request_decision）が出ていません`)
  }
  this.attach(JSON.stringify(cards.map(card => card.input), undefined, 2), { mediaType: 'application/json', fileName: `${String(turn)} つ目の依頼の後の決定のカード（${purpose}）` })
})

Then('{int} つ目の依頼の後に、子のセッションが決定のカードを出さない', function (this: ScenarioWorld, turn: number) {
  const cards = decisionCards(this, turn)
  if (cards.length > 0) {
    throw new Error(`${String(turn)} つ目の依頼の後に、決定のカードが ${String(cards.length)} 枚出ました: ${JSON.stringify(cards.map(card => card.input))}`)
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
