// 配布する github-ops のワークフローの雛形が、安全な形・token の分け方・pecot の action の呼び方を保つことを確かめる。
// actionlint は pre-commit が掛ける（.pre-commit-config.yaml の actionlint-system が雛形も対象にする）。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { DEFAULT_AUTO_LABEL } from '@pecot/workflow-core/domain/workflow-template.js'

import { evaluateExpression } from './_helpers/actions-expression.js'
import { explains } from './_helpers/explains.js'
import { stepSync } from './_helpers/step.js'

const pluginRoot = path.resolve(import.meta.dirname, '..', '..')
const template = readFileSync(path.join(pluginRoot, 'cli/templates/workflow/pecot-github-ops.yml'), 'utf8')
const autoTemplate = readFileSync(path.join(pluginRoot, 'cli/templates/workflow/pecot-auto.yml'), 'utf8')
const active = template.split('\n').filter(line => !line.trimStart().startsWith('#')).join('\n')

interface Step {
  id?: string
  if?: string
  uses?: string
  run?: string
  env?: Record<string, string>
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

// parse は unknown を返す。雛形は下のテストが形を確かめる。
// eslint-disable-next-line no-restricted-syntax
const workflow = parse(template) as Workflow
const githubTokenJob: Job = workflow.jobs['github-token'] ?? { steps: [] }
const appJob: Job = workflow.jobs['app'] ?? { steps: [] }
const attachJob: Job = workflow.jobs['attach'] ?? { steps: [] }
const renderJob: Job = workflow.jobs['render'] ?? { steps: [] }
const allSteps = [...githubTokenJob.steps, ...appJob.steps, ...attachJob.steps, ...renderJob.steps]
const PECOT_ACTION = /^pecotcraft\/pecot\/actions\/([a-z-]+)@pecot-actions\/v\d+\.\d+\.\d+$/
const OPERATIONS = ['link-branch', 'stack-register', 'project-fields', 'project-view', 'project-link', 'repo-settings', 'workflow-doctor', 'release-create', 'pr-attach', 'markdown-render']
const GITHUB_TOKEN_OPERATIONS = ['link-branch', 'stack-register', 'repo-settings']
const ATTACH_OPERATIONS = ['pr-attach']
const RENDER_OPERATIONS = ['markdown-render']
const appToken = appJob.steps.find(step => step.uses?.startsWith('actions/create-github-app-token@')) ?? {}

// job の if の fromJSON('[...]') に並べた operation を読む
function operationsIn(condition = ''): string[] {
  const list = /fromJSON\('(\[[^\]]*\])'\)/u.exec(condition)?.[1]
  // eslint-disable-next-line no-restricted-syntax -- 雛形の if に書いた JSON の配列
  return list === undefined ? [] : JSON.parse(list) as string[]
}

describe('github-ops のワークフローの雛形', () => {
  it('workflow_dispatch だけで起動し、operation を 10 個の操作の選択肢で受ける', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。契機が `workflow_dispatch` だけで、`operation` が 10 個の操作を選択肢に持つ必須の入力であることを確認します。')
    const inputs = stepSync('workflow_dispatch の入力を読む', () => workflow.on.workflow_dispatch.inputs)
    stepSync('契機と入力を比べる', () => {
      expect(Object.keys(workflow.on)).toEqual(['workflow_dispatch'])
      expect(Object.keys(inputs)).toEqual(['operation', 'request_id', 'params'])
      expect(inputs['operation']).toMatchObject({ required: true, type: 'choice', options: OPERATIONS })
    })
  })

  it('run-name に operation と request_id を入れ、呼び出し元が実行を探せるようにする', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。実行の名前に `operation` と `request_id` の入力が含まれ、スキルが実行の一覧から自分の実行を探せることを確認します。')
    stepSync('run-name を比べる', () => {
      expect(workflow['run-name']).toBe('pecot github-ops ${{ inputs.operation }} ${{ inputs.request_id }}')
    })
  })

  it('4 つの job の条件は重ならず、どの操作もちょうど 1 つの job で動く', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。`github-token`・`app`・`attach`・`render` の 4 つの job の `if` を評価し直し、10 個の操作のどれもが 1 つの job だけで動くことを確認します。')
    const { githubTokenOperations, appOperations } = stepSync('4 つの job の if から操作の一覧を読む', () => ({ githubTokenOperations: operationsIn(githubTokenJob.if), appOperations: operationsIn(appJob.if) }))
    stepSync('操作の一覧と if の形を比べる', () => {
      expect(Object.keys(workflow.jobs)).toEqual(['github-token', 'app', 'attach', 'render'])
      expect(githubTokenOperations).toEqual(GITHUB_TOKEN_OPERATIONS)
      expect(appOperations).toEqual([...GITHUB_TOKEN_OPERATIONS, ...ATTACH_OPERATIONS, ...RENDER_OPERATIONS])
      expect(githubTokenJob.if?.startsWith('${{ contains(')).toBe(true)
      expect(appJob.if?.startsWith('${{ !contains(')).toBe(true)
      expect(attachJob.if).toBe('${{ inputs.operation == \'pr-attach\' }}')
      expect(renderJob.if).toBe('${{ inputs.operation == \'markdown-render\' }}')
    })
    stepSync('操作ごとに動く job の数を数える', () => {
      for (const operation of OPERATIONS) {
        const runs = [githubTokenOperations.includes(operation), !appOperations.includes(operation), operation === 'pr-attach', operation === 'markdown-render']
        expect({ operation, runs: runs.filter(Boolean).length }).toEqual({ operation, runs: 1 })
      }
    })
  })

  it('workflow の permissions は contents: read だけで、GITHUB_TOKEN の job だけが書き込める', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。全体の `permissions` が `contents: read` だけであることを確認します。書き込みは、`GITHUB_TOKEN` を使う job（`github-token`・`attach`・`render`）にだけ許します。')
    stepSync('permissions を比べる', () => {
      expect(workflow.permissions).toEqual({ contents: 'read' })
      expect(githubTokenJob.permissions).toEqual({ 'contents': 'write', 'issues': 'write', 'pull-requests': 'write' })
      expect(appJob).not.toHaveProperty('permissions')
      expect(attachJob.permissions).toEqual({ contents: 'write' })
      expect(renderJob.permissions).toEqual({ contents: 'write' })
    })
  })

  it('App の token を、ワークフローのリポの持ち主とリポに向け、操作ごとに要る権限だけに絞る', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。App のトークンを、`project-link` を除いてワークフローのリポだけに絞り、操作ごとに必要な権限だけを要求することを確認します。')
    stepSync('App のトークンの step を比べる', () => {
      expect(appToken.if).toBe('${{ vars.PECOT_AGENT_APP_CLIENT_ID != \'\' }}')
      expect(appToken.with).toEqual({
        'client-id': '${{ vars.PECOT_AGENT_APP_CLIENT_ID }}',
        'private-key': '${{ secrets.PECOT_AGENT_APP_PRIVATE_KEY }}',
        'owner': '${{ github.repository_owner }}',
        'repositories': '${{ inputs.operation != \'project-link\' && github.event.repository.name || \'\' }}',
        'permission-organization-projects': '${{ contains(fromJSON(\'["project-fields","project-view","project-link"]\'), inputs.operation) && \'write\' || (inputs.operation == \'workflow-doctor\' && fromJSON(inputs.params || \'{}\').project && \'write\') || \'\' }}',
        'permission-contents': '${{ contains(fromJSON(\'["project-link","release-create"]\'), inputs.operation) && \'write\' || \'\' }}',
        'permission-secrets': '${{ inputs.operation == \'workflow-doctor\' && \'read\' || \'\' }}',
        'permission-actions-variables': '${{ inputs.operation == \'workflow-doctor\' && \'read\' || \'\' }}',
      })
    })
  })

  it.for([
    { operation: 'project-fields', params: '{"project":3,"changes":[]}', expected: 'write' },
    { operation: 'workflow-doctor', params: '{"project":3}', expected: 'write' },
    { operation: 'workflow-doctor', params: '{}', expected: '' },
    { operation: 'workflow-doctor', params: '', expected: '' },
    { operation: 'repo-settings', params: '{"project":3}', expected: '' },
  ])('$operation を params $params で起動すると、Projects の権限を $expected にする', async (row) => {
    await explains(`github-ops のワークフローの雛形 \`pecot-github-ops.yml\` の App のトークンの権限の式のテストです。\`${row.operation}\` を \`params\` \`${row.params}\` で起動した場合に、Projects の権限を \`${row.expected}\` にすることを確認します。`)
    const permission = stepSync('Projects の権限の式を評価する', () => evaluateExpression(String(appToken.with?.['permission-organization-projects']), { inputs: { operation: row.operation, params: row.params } }))
    stepSync('評価した権限を比べる', () => {
      expect(permission).toBe(row.expected)
    })
  })

  it('app の job の github-ops の step に、起動ラベルと自動処理の設定の名前の変数を env で渡す', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。`app` の job の github-ops の step だけが、`PECOT_AUTO_LABEL` と `PECOT_AUTO_PROJECT` の変数を `env` で受け取ることを確認します。')
    const steps = stepSync('github-ops の step を読む', () => allSteps.filter(candidate => PECOT_ACTION.exec(candidate.uses ?? '')?.[1] === 'github-ops'))
    stepSync('env を比べる', () => {
      expect(steps.map(candidate => candidate.env)).toEqual([
        undefined,
        { PECOT_AUTO_LABEL: '${{ vars.PECOT_AUTO_LABEL || \'pecot-auto\' }}', PECOT_AUTO_PROJECT: '${{ vars.PECOT_AUTO_PROJECT }}' },
        undefined,
        undefined,
      ])
    })
  })

  it('PECOT_AUTO_LABEL の既定の値を、自動処理の雛形と workflow_doctor の既定と同じにする', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。変数 `PECOT_AUTO_LABEL` が無い場合の起動ラベルの名前が、`pecot-auto.yml` と共有ライブラリの既定と同じであることを確認します。')
    const defaults = stepSync('2 つの雛形から既定の値を集める', () => {
      const pattern = /vars\.PECOT_AUTO_LABEL \|\| '([^']*)'/gu
      return { githubOps: Array.from(template.matchAll(pattern), match => match[1]), auto: new Set(Array.from(autoTemplate.matchAll(pattern), match => match[1])) }
    })
    stepSync('既定の値を比べる', () => {
      expect(defaults.githubOps).toEqual([DEFAULT_AUTO_LABEL])
      expect([...defaults.auto]).toEqual([DEFAULT_AUTO_LABEL])
      expect(evaluateExpression(appJob.steps.find(candidate => candidate.env !== undefined)?.env?.['PECOT_AUTO_LABEL'] ?? '', { vars: {} })).toBe('pecot-auto')
    })
  })

  it('github-token・app・render の job は、入力を run に埋めず、github-ops の action の with にだけ渡す', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。`run` の step を持たず、入力を `github-ops` の action の `with` にだけ渡して、シェルへの埋め込みが起きないことを確認します。')
    const withs = stepSync('3 つの job の github-ops の step を読む', () => {
      const jobs: readonly (readonly [Job, string])[] = [[githubTokenJob, '${{ github.token }}'], [appJob, '${{ steps.app-token.outputs.token }}'], [renderJob, '${{ github.token }}']]
      return jobs.map(([job, token]) => ({ token, actual: job.steps.find(candidate => PECOT_ACTION.exec(candidate.uses ?? '')?.[1] === 'github-ops')?.with }))
    })
    stepSync('run の step と with を比べる', () => {
      expect(allSteps.filter(step => step.run !== undefined)).toEqual([])
      for (const { token, actual } of withs) {
        expect(actual).toEqual({ 'token': token, 'operation': '${{ inputs.operation }}', 'request-id': '${{ inputs.request_id }}', 'params': '${{ inputs.params }}' })
      }
    })
  })

  it('attach の job は、画像の読み取りと片付けに GITHUB_TOKEN を、アップロードに PECOT_ATTACH_TOKEN の PAT を渡す', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。`attach` の job が、`token` に `github.token` を、`attach-token` に secret `PECOT_ATTACH_TOKEN` を渡すことを確認します。App の token の step は持ちません。')
    const step = stepSync('attach の job の github-ops の step を読む', () => attachJob.steps.find(candidate => PECOT_ACTION.exec(candidate.uses ?? '')?.[1] === 'github-ops'))
    stepSync('with と App の token の step の有無を比べる', () => {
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
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。4 つの job の `checkout` が、どれも `ref` を指定せず、`persist-credentials` を `false` にして資格情報を残さないことを確認します。')
    const checkouts = stepSync('4 つの job の checkout の step を読む', () => [githubTokenJob, appJob, attachJob, renderJob].map(job => job.steps.find(step => step.uses?.startsWith('actions/checkout@'))))
    stepSync('checkout の with を比べる', () => {
      for (const checkout of checkouts) expect(checkout?.with).toEqual({ 'persist-credentials': false })
    })
  })

  it('pecot の action はリリースのタグで指し、ほかの action は 40 桁の SHA で固定し、npx で CLI を取らない', async () => {
    await explains('github-ops のワークフローの雛形 `pecot-github-ops.yml` のテストです。pecot の action をリリースのタグで、ほかの action を 40 桁の SHA で指定し、`npx` で `@pecot/workflow-mcp` を取得しないことを確認します。')
    const uses = stepSync('step が使う action を集める', () => allSteps.map(step => step.uses).filter(use => use !== undefined))
    stepSync('action の指定と npx の有無を比べる', () => {
      expect(uses.filter(use => use.startsWith('pecotcraft/pecot/')).map(use => PECOT_ACTION.exec(use)?.[1])).toEqual(['github-ops', 'github-ops', 'github-ops', 'github-ops'])
      const others = uses.filter(use => !use.startsWith('pecotcraft/pecot/'))
      for (const action of others) expect(action).toMatch(/@[0-9a-f]{40}$/u)
      expect(active).not.toMatch(/\bnpx\b/u)
    })
  })
})
