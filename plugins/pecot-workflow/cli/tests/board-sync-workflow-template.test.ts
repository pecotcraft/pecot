/**
@module-tag component-integration
*/
// 配布する pecot-board-sync.yml が、安全な形と pecot の action の呼び方を保つことを確かめる。
// actionlint は pre-commit が掛ける。
// .pre-commit-config.yaml の actionlint-system が、pecot-actions のワークフローも対象にする。
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { readOutput } from '../../../../tools/living-docs/src/vitest/attach.js'
import { makeTemporaryDirectory } from '../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('PA-WORKFLOW-PECOT_BOARD_SYNC')

const pluginRoot = path.resolve(import.meta.dirname, '..', '..')
const template = readFileSync(path.join(pluginRoot, 'cli/workflows/pecot-board-sync.yml'), 'utf8')
const active = template.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n')

interface Step {
  name?: string
  id?: string
  if?: string
  uses?: string
  run?: string
  with?: Record<string, unknown>
  env?: Record<string, string>
}
interface Job {
  if?: string
  needs?: string
  concurrency?: Record<string, unknown>
  permissions?: Record<string, string>
  steps: Step[]
}
interface Workflow {
  on: Record<string, unknown>
  permissions: Record<string, string>
  concurrency?: unknown
  jobs: Record<string, Job>
}

// parse は unknown を返す。pecot-board-sync.yml は下のテストが形を確かめる。
// eslint-disable-next-line no-restricted-syntax
const workflow = parse(template) as Workflow
const sync: Job = workflow.jobs['sync'] ?? { steps: [] }
const finish: Job = workflow.jobs['finish'] ?? { steps: [] }
const steps = sync.steps
const PECOT_ACTION = /^pecotcraft\/pecot\/(?:packages\/pecot-)?actions\/([a-z-]+)@pecot-actions\/v\d+\.\d+\.\d+$/
const tokenCondition = '(vars.PECOT_WORKFLOW_APP_CLIENT_ID != \'\' || vars.PECOT_BOARD_SYNC_USE_PAT == \'true\')'
const finishStep = finish.steps.find(step => PECOT_ACTION.exec(step.uses ?? '')?.[1] === 'session-finish') ?? {}
const syncStep = steps.find(step => PECOT_ACTION.exec(step.uses ?? '')?.[1] === 'board-sync') ?? {}
const branchStep = finish.steps.find(step => step.id === 'branch') ?? {}

// head ブランチを見る step の run を bash で動かし、session-finish の step に渡す出力を読む。
function branchOutput(headReference: string): string {
  const output = path.join(makeTemporaryDirectory(), 'output')
  execFileSync('bash', ['-e'], {
    input: `: > "$GITHUB_OUTPUT"\n${branchStep.run ?? ''}`,
    env: { ...process.env, HEAD_REF: headReference, GITHUB_OUTPUT: output },
    encoding: 'utf8',
  })
  return readOutput(output).trim()
}

describe('pecot-board-sync.yml', () => {
  it('3 つの契機がそろっている', async () => {
    await explains('`pecot-board-sync.yml` のテストです。契機に `pull_request`・`issues`・`workflow_dispatch` の 3 つが含まれることを確認します。')
    const parsed = givenStepSync('pecot-board-sync.yml がある', () => workflow)
    const triggers = whenStepSync('契機を読む', () => Object.keys(parsed.on))
    thenStepSync('契機に pull_request・issues・workflow_dispatch が含まれる', () => {
      expect(triggers).toEqual(expect.arrayContaining(['pull_request', 'issues', 'workflow_dispatch']))
    })
  })

  it('公開リポが既定で禁止する pull_request_target を使わず、pull_request を使う', async () => {
    await explains('`pecot-board-sync.yml` のテストです。公開リポジトリで既定の設定では実行されない `pull_request_target` を使わず、`pull_request` を使うことを確認します。')
    const parsed = givenStepSync('pecot-board-sync.yml がある', () => workflow)
    const triggers = whenStepSync('契機を読む', () => parsed.on)
    thenStepSync('契機が pull_request を持ち、pull_request_target を持たない', () => {
      expect(triggers).toHaveProperty('pull_request')
      expect(triggers).not.toHaveProperty('pull_request_target')
    })
  })

  it('job の if が変数で実行を省き、Dependabot が起こした実行と fork の PR の実行を除く', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`sync` の `if` が変数でトークンの有無を判定し、Dependabot と fork の PR の実行を除き、`secrets` を参照しないことを確認します。')
    const job = givenStepSync('pecot-board-sync.yml に sync の job がある', () => sync)
    const condition = whenStepSync('sync の if を読む', () => job.if ?? '')
    thenStepSync('if が変数でトークンの有無を判定し、Dependabot と fork の PR の実行を除き、secrets を参照しない', () => {
      expect(condition).toContain('vars.PECOT_WORKFLOW_APP_CLIENT_ID != \'\'')
      expect(condition).toContain('vars.PECOT_BOARD_SYNC_USE_PAT == \'true\'')
      expect(condition).toContain('github.actor != \'dependabot[bot]\'')
      expect(condition).toContain('(github.event_name != \'pull_request\' || github.event.pull_request.head.repo.full_name == github.repository)')
      expect(condition).not.toContain('secrets.')
    })
  })

  it('checkout は既定のブランチを指定し、資格情報を残さない', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`checkout` が PR のマージのコミットでなく既定のブランチを指定し、`persist-credentials` を `false` にして資格情報を残さないことを確認します。')
    const syncSteps = givenStepSync('sync の job の step がある', () => steps)
    const checkout = whenStepSync('checkout の step を読む', () => syncSteps.find(step => step.uses?.startsWith('actions/checkout@')))
    thenStepSync('checkout が既定のブランチを指定し、persist-credentials が false になっている', () => {
      expect(checkout?.with).toEqual({ 'ref': '${{ github.event.repository.default_branch }}', 'persist-credentials': false })
    })
  })

  it('workflow の permissions は contents: read だけで、concurrency の group には sync の job だけが入る', async () => {
    await explains('`pecot-board-sync.yml` のテストです。ワークフロー全体の `permissions` が `contents: read` だけで、`concurrency` の group を `sync` の job にだけ指定していることを確認します。')
    const parsed = givenStepSync('pecot-board-sync.yml がある', () => workflow)
    const { permissions, concurrency } = whenStepSync('permissions と concurrency を読む', () => ({ permissions: parsed.permissions, concurrency: parsed.jobs['sync']?.concurrency }))
    thenStepSync('permissions が contents: read だけで、concurrency の group が sync の job だけにある', () => {
      expect(permissions).toEqual({ contents: 'read' })
      expect(parsed).not.toHaveProperty('concurrency')
      expect(concurrency).toEqual({ 'group': 'pecot-board-sync', 'cancel-in-progress': false, 'queue': 'max' })
      expect(finish).not.toHaveProperty('concurrency')
    })
  })

  it('sync の job は finish の後に動き、finish が失敗しても取り消されない限り動く', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`sync` が `finish` の後に動き、`finish` が失敗しても、取り消されていない限り実行される条件であることを確認します。')
    const job = givenStepSync('pecot-board-sync.yml に sync の job がある', () => sync)
    const { needs, condition } = whenStepSync('sync の needs と if を読む', () => ({ needs: job.needs, condition: job.if }))
    thenStepSync('needs が finish で、if が取り消されていない限り動く条件になっている', () => {
      expect(needs).toBe('finish')
      expect(condition?.replaceAll(/\s+/g, ' ').startsWith('${{ !cancelled() && ')).toBe(true)
      expect(condition).toContain(tokenCondition)
    })
  })

  it('finish の job は、token の変数があり、同じリポの head の PR がマージされた closed の実行だけで動く', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`finish` の `if` が、トークンの変数があり、同じリポジトリの head の PR がマージで閉じた実行だけを対象にし、`secrets` を参照しないことを確認します。')
    const job = givenStepSync('pecot-board-sync.yml に finish の job がある', () => finish)
    const condition = whenStepSync('finish の if を読む', () => job.if ?? '')
    thenStepSync('if が、token の変数があり、同じリポの head の PR がマージで閉じた実行だけを対象にし、secrets を参照しない', () => {
      expect(condition).toContain(tokenCondition)
      expect(condition).toContain('github.event_name == \'pull_request\'')
      expect(condition).toContain('github.event.action == \'closed\'')
      expect(condition).toContain('github.event.pull_request.merged')
      expect(condition).toContain('github.event.pull_request.head.repo.full_name == github.repository')
      expect(condition).not.toContain('secrets.')
    })
  })

  it('finish の job は、ブランチを消さないので contents に書かず、issues: write・pull-requests: read だけを広げる', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`finish` の `permissions` が、`contents: read`・`issues: write`・`pull-requests: read` だけであることを確認します。')
    const job = givenStepSync('pecot-board-sync.yml に finish の job がある', () => finish)
    const permissions = whenStepSync('finish の permissions を読む', () => job.permissions)
    thenStepSync('permissions が contents: read・issues: write・pull-requests: read だけになっている', () => {
      expect(permissions).toEqual({ 'contents': 'read', 'issues': 'write', 'pull-requests': 'read' })
    })
  })

  it('finish の job は既定のブランチを checkout し、GITHUB_TOKEN と PR の番号を session-finish の action に渡す', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`finish` が既定のブランチを `checkout` し、`GITHUB_TOKEN` と PR の番号を `session-finish` の action に渡すことを確認します。')
    const job = givenStepSync('pecot-board-sync.yml に finish の job がある', () => finish)
    const checkout = whenStepSync('finish の checkout の step を読む', () => job.steps.find(step => step.uses?.startsWith('actions/checkout@')))
    thenStepSync('checkout が既定のブランチを指定し、session-finish に token と PR の番号を渡す', () => {
      expect(checkout?.with).toEqual({ 'ref': '${{ github.event.repository.default_branch }}', 'persist-credentials': false })
      expect(finishStep.with).toEqual({ token: '${{ github.token }}', pr: '${{ github.event.pull_request.number }}' })
      expect(finishStep.if).toBe('${{ steps.branch.outputs.ok == \'true\' }}')
    })
  })

  it.for([
    { name: 'feat/add-csv/732', expected: 'ok=true' },
    { name: 'develop', expected: '' },
    { name: 'feat/732-csv', expected: '' },
    { name: 'dependabot/npm_and_yarn/foo-1.2.3', expected: '' },
  ])('head ブランチが $name のとき、末尾が /<番号> のときだけ session-finish を動かす出力を出す', async ({ name, expected }) => {
    await explains(`\`pecot-board-sync.yml\` のテストです。head ブランチが \`${name}\` の場合に、末尾が \`/<番号>\` のときだけ \`session-finish\` の action を動かす出力を出すことを確認します。`)
    const headReference = givenStepSync(`head ブランチが ${name} になっている`, () => name)
    const output = whenStepSync('head ブランチを見る step を bash で動かす', () => branchOutput(headReference))
    thenStepSync('step が head ブランチを env で受け取り、末尾が /<番号> のときだけ出力を出す', () => {
      expect(branchStep.env).toEqual({ HEAD_REF: '${{ github.event.pull_request.head.ref }}' })
      expect(branchStep.run).not.toContain('${{')
      expect(output).toBe(expected)
    })
  })

  it('sync の job は、App の token か PAT を board-sync の action に渡す', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`sync` が、App のトークンか PAT（`PECOT_BOARD_SYNC_TOKEN`）を `board-sync` の action に渡すことを確認します。')
    const step = givenStepSync('pecot-board-sync.yml に board-sync の action の step がある', () => syncStep)
    const inputs = whenStepSync('action に渡す with を読む', () => step.with)
    thenStepSync('with が App の token か PAT を token に渡す', () => {
      expect(inputs).toEqual({ token: '${{ steps.app-token.outputs.token || secrets.PECOT_BOARD_SYNC_TOKEN }}' })
    })
  })

  it('npx で CLI を取らず、Node.js を用意しない', async () => {
    await explains('`pecot-board-sync.yml` のテストです。`npx` で `@pecot/workflow-mcp` を取得せず、`setup-node` で Node.js を用意しないことを確認します。')
    const text = givenStepSync('pecot-board-sync.yml のコメントを除いた記述がある', () => active)
    const found = whenStepSync('npx・@pecot/workflow-mcp・setup-node の記述を探す', () => ({
      npx: /\bnpx\b/.test(text),
      workflowMcp: text.includes('@pecot/workflow-mcp'),
      setupNode: text.includes('actions/setup-node@'),
    }))
    thenStepSync('どの記述も無い', () => {
      expect(found).toEqual({ npx: false, workflowMcp: false, setupNode: false })
    })
  })

  it('pecot の action はリリースのタグで指し、ほかの action は 40 桁の SHA で固定する', async () => {
    await explains('`pecot-board-sync.yml` のテストです。pecot の action をリリースのタグで指定し、ほかのすべての action を 40 桁の SHA で固定していることを確認します。')
    const allSteps = givenStepSync('finish と sync の job の step がある', () => [...finish.steps, ...steps])
    const uses = whenStepSync('step が使う action を集める', () => allSteps.map(step => step.uses).filter(use => use !== undefined))
    thenStepSync('pecot の action がリリースのタグで、ほかの action が 40 桁の SHA で固定されている', () => {
      const pecot = uses.filter(use => use.startsWith('pecotcraft/pecot/'))
      expect(pecot.map(use => PECOT_ACTION.exec(use)?.[1])).toEqual(['session-finish', 'board-sync'])
      const others = uses.filter(use => !use.startsWith('pecotcraft/pecot/'))
      for (const action of others) expect(action).toMatch(/@[0-9a-f]{40}$/)
    })
  })

  it('pecot-board-sync.yml が参照する variable と secret は、App の鍵の 2 つと PAT の組の 2 つだけになる', async () => {
    await explains('`pecot-board-sync.yml` のテストです。参照する変数と secret の名前が、App の鍵の 2 つと、PAT の組の 2 つだけであることを確認します。')
    const text = givenStepSync('pecot-board-sync.yml のコメントを除いた記述がある', () => active)
    const names = whenStepSync('pecot-board-sync.yml が参照する変数と secret の名前を集める', () => new Set(Array.from(text.matchAll(/\b(?:vars|secrets)\.(PECOT_[A-Z_]+)/g), match => match[1] ?? '')))
    thenStepSync('名前が App の鍵の 2 つと PAT の組の 2 つになっている', () => {
      expect([...names].toSorted((a, b) => a.localeCompare(b))).toEqual([
        'PECOT_BOARD_SYNC_TOKEN',
        'PECOT_BOARD_SYNC_USE_PAT',
        'PECOT_WORKFLOW_APP_CLIENT_ID',
        'PECOT_WORKFLOW_APP_PRIVATE_KEY',
      ])
    })
  })
})
