/**
@module-tag component-integration
*/
// 配布する pecot-github-ops.yml が、安全な形・token の分け方・pecot の action の呼び方を保つことを確かめる。
// actionlint は pre-commit が掛ける。
// .pre-commit-config.yaml の actionlint-system が、pecot-actions のワークフローも対象にする。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('PA-WORKFLOW-PECOT_GITHUB_OPS')

const pluginRoot = path.resolve(import.meta.dirname, '..', '..')
const template = readFileSync(path.join(pluginRoot, 'cli/workflows/pecot-github-ops.yml'), 'utf8')
const active = template.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n')

interface Step {
  id?: string
  if?: string
  uses?: string
  run?: string
  with?: Record<string, unknown>
}
interface Job {
  if?: string
  permissions?: Record<string, string>
  steps: Step[]
}
interface Input {
  required?: boolean
  type?: string
  options?: string[]
}
interface Workflow {
  'run-name': string
  'on': { workflow_dispatch: { inputs: Record<string, Input> } }
  'permissions': Record<string, string>
  'jobs': Record<string, Job>
}

// parse は unknown を返す。pecot-github-ops.yml は下のテストが形を確かめる。
// eslint-disable-next-line no-restricted-syntax
const workflow = parse(template) as Workflow
const githubTokenJob: Job = workflow.jobs['github-token'] ?? { steps: [] }
const appJob: Job = workflow.jobs['app'] ?? { steps: [] }
const attachJob: Job = workflow.jobs['attach'] ?? { steps: [] }
const renderJob: Job = workflow.jobs['render'] ?? { steps: [] }
const allSteps = [...githubTokenJob.steps, ...appJob.steps, ...attachJob.steps, ...renderJob.steps]
const PECOT_ACTION = /^pecotcraft\/pecot\/(?:packages\/pecot-)?actions\/([a-z-]+)@pecot-actions\/v\d+\.\d+\.\d+$/
const OPERATIONS = ['link-branch', 'stack-register', 'project-fields', 'project-view', 'project-link', 'repo-settings', 'workflow-doctor', 'pr-attach', 'markdown-render']
const GITHUB_TOKEN_OPERATIONS = ['link-branch', 'stack-register', 'repo-settings']
const ATTACH_OPERATIONS = ['pr-attach']
const RENDER_OPERATIONS = ['markdown-render']

// job の if の fromJSON('[...]') に並べた operation を読む
function operationsIn(condition = ''): string[] {
  const list = /fromJSON\('(\[[^\]]*\])'\)/u.exec(condition)?.[1]
  // eslint-disable-next-line no-restricted-syntax -- `pecot-github-ops.yml` の if に書いた JSON の配列
  return list === undefined ? [] : JSON.parse(list) as string[]
}

const ANY_TEXT: unknown = expect.any(String)

describe('pecot-github-ops.yml', () => {
  it('workflow_dispatch だけで起動し、operation を 10 個の操作の選択肢で受ける', async () => {
    await explains('`pecot-github-ops.yml` のテストです。契機が `workflow_dispatch` だけで、`operation` が 10 個の操作を選択肢に持つ必須の入力であることを確認します。')
    const parsed = givenStepSync('pecot-github-ops.yml がある', () => workflow)
    const inputs = whenStepSync('workflow_dispatch の入力を読む', () => parsed.on.workflow_dispatch.inputs)
    thenStepSync('契機が workflow_dispatch だけで、operation が 10 個の操作を選択肢に持つ必須の入力となっている', () => {
      expect(Object.keys(parsed.on)).toEqual(['workflow_dispatch'])
      expect(Object.keys(inputs)).toEqual(['operation', 'request_id', 'params'])
      expect(inputs['operation']).toMatchObject({ required: true, type: 'choice', options: OPERATIONS })
    })
  })

  it('run-name に operation と request_id を入れ、呼び出し元が実行を探せるようにする', async () => {
    await explains('`pecot-github-ops.yml` のテストです。実行の名前に `operation` と `request_id` の入力が含まれ、スキルが実行の一覧から自分の実行を探せることを確認します。')
    const parsed = givenStepSync('pecot-github-ops.yml がある', () => workflow)
    const runName = whenStepSync('run-name を読む', () => parsed['run-name'])
    thenStepSync('run-name に operation と request_id の入力が含まれる', () => {
      expect(runName).toBe('pecot github-ops ${{ inputs.operation }} ${{ inputs.request_id }}')
    })
  })

  it('4 つの job の条件は重ならず、どの操作もちょうど 1 つの job で動く', async () => {
    await explains('`pecot-github-ops.yml` のテストです。`github-token`・`app`・`attach`・`render` の 4 つの job の `if` を評価し直し、10 個の操作のどれもが 1 つの job だけで動くことを確認します。')
    const jobs = givenStepSync('github-token・app・attach・render の 4 つの job がある', () => ({ githubToken: githubTokenJob, app: appJob }))
    const { githubTokenOperations, appOperations } = whenStepSync('2 つの job の if から操作の一覧を読む', () => ({ githubTokenOperations: operationsIn(jobs.githubToken.if), appOperations: operationsIn(jobs.app.if) }))
    thenStepSync('操作の一覧と if の形が決まったとおりになっている', () => {
      expect(Object.keys(workflow.jobs)).toEqual(['github-token', 'app', 'attach', 'render'])
      expect(githubTokenOperations).toEqual(GITHUB_TOKEN_OPERATIONS)
      expect(appOperations).toEqual([...GITHUB_TOKEN_OPERATIONS, ...ATTACH_OPERATIONS, ...RENDER_OPERATIONS])
      expect(githubTokenJob.if?.startsWith('${{ contains(')).toBe(true)
      expect(appJob.if?.startsWith('${{ !contains(')).toBe(true)
      expect(attachJob.if).toBe('${{ inputs.operation == \'pr-attach\' }}')
      expect(renderJob.if).toBe('${{ inputs.operation == \'markdown-render\' }}')
    })
    thenStepSync('どの操作も、動く job がちょうど 1 つになっている', () => {
      for (const operation of OPERATIONS) {
        const runs = [githubTokenOperations.includes(operation), !appOperations.includes(operation), operation === 'pr-attach', operation === 'markdown-render']
        expect({ operation, runs: runs.filter(Boolean).length }).toEqual({ operation, runs: 1 })
      }
    })
  })

  it('workflow の permissions は contents: read だけで、GITHUB_TOKEN の job だけが書き込める', async () => {
    await explains('`pecot-github-ops.yml` のテストです。全体の `permissions` が `contents: read` だけであることを確認します。書き込みは、`GITHUB_TOKEN` を使う job（`github-token`・`attach`・`render`）にだけ許します。')
    const parsed = givenStepSync('pecot-github-ops.yml がある', () => workflow)
    const permissions = whenStepSync('全体の permissions を読む', () => parsed.permissions)
    thenStepSync('全体が contents: read だけで、書き込めるのは GITHUB_TOKEN の job だけになっている', () => {
      expect(permissions).toEqual({ contents: 'read' })
      expect(githubTokenJob.permissions).toEqual({ 'contents': 'write', 'issues': 'write', 'pull-requests': 'write' })
      expect(appJob).not.toHaveProperty('permissions')
      expect(attachJob.permissions).toEqual({ contents: 'write' })
      expect(renderJob.permissions).toEqual({ contents: 'write' })
    })
  })

  it('App の token を、ワークフローのリポの持ち主とリポに向け、操作ごとに要る権限だけに絞る', async () => {
    await explains('`pecot-github-ops.yml` のテストです。App のトークンを、`project-link` を除いてワークフローのリポだけに絞り、操作ごとに必要な権限だけを要求することを確認します。`workflow-doctor` では step を実行せず、公式の action が宣言していない入力を渡しません。')
    const job = givenStepSync('pecot-github-ops.yml に app の job がある', () => appJob)
    const step = whenStepSync('App のトークンの step を読む', () => job.steps.find(candidate => candidate.uses?.startsWith('actions/create-github-app-token@')) ?? {})
    thenStepSync('App のトークンが、操作ごとに要る権限だけに絞られている', () => {
      expect(step.if).toBe('${{ vars.PECOT_WORKFLOW_APP_CLIENT_ID != \'\' && inputs.operation != \'workflow-doctor\' }}')
      expect(step).not.toHaveProperty('continue-on-error')
      expect(step.with).toEqual({
        'client-id': '${{ vars.PECOT_WORKFLOW_APP_CLIENT_ID }}',
        'private-key': '${{ secrets.PECOT_WORKFLOW_APP_PRIVATE_KEY }}',
        'owner': '${{ github.repository_owner }}',
        'repositories': '${{ inputs.operation != \'project-link\' && github.event.repository.name || \'\' }}',
        'permission-organization-projects': '${{ contains(fromJSON(\'["project-fields","project-view","project-link"]\'), inputs.operation) && \'write\' || \'\' }}',
        'permission-contents': '${{ inputs.operation == \'project-link\' && \'write\' || \'\' }}',
        'skip-token-revoke': '${{ env.PECOT_RATE_LIMITED == \'true\' }}',
      })
    })
  })

  it('github-token・app・render の job は、入力を run に埋めず、github-ops の action の with にだけ渡す', async () => {
    await explains('`pecot-github-ops.yml` のテストです。`run` の step を持たず、入力を `github-ops` の action の `with` にだけ渡して、シェルへの埋め込みが起きないことを確認します。')
    const appOnly = {
      'client-id': '${{ inputs.operation == \'workflow-doctor\' && vars.PECOT_WORKFLOW_APP_CLIENT_ID || \'\' }}',
      'private-key': '${{ inputs.operation == \'workflow-doctor\' && secrets.PECOT_WORKFLOW_APP_PRIVATE_KEY || \'\' }}',
      'registered': ANY_TEXT,
    }
    const jobs = givenStepSync('github-token・app・render の 3 つの job と、それぞれの渡す値がある', (): readonly (readonly [Job, string, Record<string, unknown>])[] => [[githubTokenJob, '${{ github.token }}', {}], [appJob, '${{ steps.app-token.outputs.token }}', appOnly], [renderJob, '${{ github.token }}', {}]])
    const withs = whenStepSync('3 つの job の github-ops の step を読む', () => jobs.map(([job, token, extra]) => ({ token, extra, actual: job.steps.find(candidate => PECOT_ACTION.exec(candidate.uses ?? '')?.[1] === 'github-ops')?.with })))
    thenStepSync('run の step が無く、with が入力と App の鍵だけを github-ops の action に渡す', () => {
      expect(allSteps.filter(step => step.run !== undefined)).toEqual([])
      for (const { token, extra, actual } of withs) {
        expect(actual).toEqual({ 'token': token, 'operation': '${{ inputs.operation }}', 'request-id': '${{ inputs.request_id }}', 'params': '${{ inputs.params }}', ...extra })
      }
    })
  })

  it('attach の job は、画像の読み取りと片付けに GITHUB_TOKEN を、アップロードに PECOT_ATTACH_TOKEN の PAT を渡す', async () => {
    await explains('`pecot-github-ops.yml` のテストです。`attach` の job が、`token` に `github.token` を、`attach-token` に secret `PECOT_ATTACH_TOKEN` を渡すことを確認します。App の token の step は持ちません。')
    const job = givenStepSync('pecot-github-ops.yml に attach の job がある', () => attachJob)
    const step = whenStepSync('attach の job の github-ops の step を読む', () => job.steps.find(candidate => PECOT_ACTION.exec(candidate.uses ?? '')?.[1] === 'github-ops'))
    thenStepSync('with が token と attach-token を渡し、App の token の step が無い', () => {
      expect(step?.with).toEqual({
        'token': '${{ github.token }}',
        'attach-token': '${{ secrets.PECOT_ATTACH_TOKEN }}',
        'operation': '${{ inputs.operation }}',
        'request-id': '${{ inputs.request_id }}',
        'params': '${{ inputs.params }}',
      })
      expect(attachJob.steps.some(candidate => candidate.uses?.startsWith('actions/create-github-app-token@'))).toBe(false)
    })
  })

  it('checkout は ref を指定せず、資格情報を残さない', async () => {
    await explains('`pecot-github-ops.yml` のテストです。4 つの job の `checkout` が、どれも `ref` を指定せず、`persist-credentials` を `false` にして資格情報を残さないことを確認します。')
    const jobs = givenStepSync('github-token・app・attach・render の 4 つの job がある', () => [githubTokenJob, appJob, attachJob, renderJob])
    const checkouts = whenStepSync('4 つの job の checkout の step を読む', () => jobs.map(job => job.steps.find(step => step.uses?.startsWith('actions/checkout@'))))
    thenStepSync('どの checkout も ref を指定せず、persist-credentials が false になっている', () => {
      for (const checkout of checkouts) expect(checkout?.with).toEqual({ 'persist-credentials': false })
    })
  })

  it('pecot の action はリリースのタグで指し、ほかの action は 40 桁の SHA で固定し、npx で CLI を取らない', async () => {
    await explains('`pecot-github-ops.yml` のテストです。pecot の action をリリースのタグで、ほかの action を 40 桁の SHA で指定し、`npx` で `@pecot/workflow-mcp` を取得しないことを確認します。')
    const steps = givenStepSync('4 つの job の step がある', () => allSteps)
    const uses = whenStepSync('step が使う action を集める', () => steps.map(step => step.uses).filter(use => use !== undefined))
    thenStepSync('pecot の action がリリースのタグで、ほかの action が 40 桁の SHA で固定され、npx で CLI を取らない', () => {
      expect(uses.filter(use => use.startsWith('pecotcraft/pecot/')).map(use => PECOT_ACTION.exec(use)?.[1])).toEqual(['github-ops', 'github-ops', 'github-ops', 'github-ops'])
      const others = uses.filter(use => !use.startsWith('pecotcraft/pecot/'))
      for (const action of others) expect(action).toMatch(/@[0-9a-f]{40}$/u)
      expect(active).not.toMatch(/\bnpx\b/u)
    })
  })
})
