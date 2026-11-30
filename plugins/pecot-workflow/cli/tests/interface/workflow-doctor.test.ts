// workflow doctor の振る舞い（PW-WORKFLOW-DOCTOR-*）を、MCP のツールをプロセス内で呼んで確かめる。secret と変数は github-ops の workflow-doctor の結果で渡す。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { pluginRoot } from '../../src/version.js'
import { CONFIG_FILE, projectConfig, runCommand, runTool } from '../_helpers/command-harness.js'
import type { ToolResult } from '../_helpers/command-harness.js'
import { step } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { explains } from '../_helpers/explains.js'

useIsolatedEnvironment()

const DESTINATION = '.github/workflows/pecot-review.yml'
const TEMPLATE_FILE = path.join(pluginRoot(), 'cli/templates/workflow/pecot-review.yml')
// eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱の雛形のパス
const BUNDLED = readFileSync(TEMPLATE_FILE, 'utf8')
const OLD = BUNDLED.replace(/^# pecot-workflow-template: review \d+/u, '# pecot-workflow-template: review 0')
const HANDOFF_DESTINATION = '.github/workflows/pecot-handoff.yml'
// eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱の雛形のパス
const BUNDLED_HANDOFF = readFileSync(path.join(pluginRoot(), 'cli/templates/workflow/pecot-handoff.yml'), 'utf8')
const TOKEN_MISSING = 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*'
const KEY_MISSING = 'secret PECOT_AGENT_APP_PRIVATE_KEY'
const CLIENT_ID_MISSING = 'variable PECOT_AGENT_APP_CLIENT_ID'
const AUTO_DESTINATION = '.github/workflows/pecot-auto.yml'
const ACTIONS_ITEM = `${DESTINATION} calls the pecot actions, not npx @pecot/workflow-mcp`
const AUTO_ACTIONS_ITEM = `${AUTO_DESTINATION} calls the pecot actions, not npx @pecot/workflow-mcp`

// 雛形が無くても、ほかのケースは流れるように、使うケースの中で読む
function bundledAuto(): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱の雛形のパス
  return readFileSync(path.join(pluginRoot(), 'cli/templates/workflow/pecot-auto.yml'), 'utf8')
}
interface Settings {
  readonly secrets?: readonly string[]
  readonly variables?: readonly string[]
  // false にした一覧は、トークンで読めない一覧があったことを示す
  readonly secretsComplete?: boolean
  readonly variablesComplete?: boolean
}

// github-ops の workflow-doctor が出す PECOT_RESULT の行の JSON
function settingsRead(settings: Readonly<Settings> = {}): Readonly<Record<string, unknown>> {
  return { ok: true, operation: 'workflow-doctor', result: settingsResult(settings) }
}

function settingsResult(settings: Readonly<Settings>): Readonly<Record<string, unknown>> {
  return {
    secrets: { names: settings.secrets ?? [], complete: settings.secretsComplete ?? true },
    variables: { names: settings.variables ?? [], complete: settings.variablesComplete ?? true },
    workflows: [],
  }
}

function doctorArguments(name: string, settings: Readonly<Settings> = {}, extra: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return { name, reads: { settings: settingsRead(settings) }, ...extra }
}

const INSTALLED: Readonly<Record<string, string>> = { [DESTINATION]: BUNDLED }

async function doctor(settings: Readonly<Settings>, files = INSTALLED): Promise<ToolResult> {
  return await runTool({ tool: 'workflow_doctor', arguments: doctorArguments('review', settings), files, config: false })
}

function itemsOf(result: Readonly<ToolResult>): unknown {
  return result.structured['items']
}

const READY: Settings = { secrets: ['CLAUDE_CODE_OAUTH_TOKEN'] }

const AUTO_SETTINGS: Settings = { secrets: ['CLAUDE_CODE_OAUTH_TOKEN', 'PECOT_AGENT_APP_PRIVATE_KEY'], variables: ['PECOT_AGENT_APP_CLIENT_ID'] }
const BOARD_WORKFLOWS = ['Item added to project', 'Pull request linked to issue', 'Item closed']
const LABEL_ITEM = 'label pecot-auto'
const STATUS_ITEM = 'project config fields.status'
const WAITING_ITEM = 'Status option Needs Attention'
const BOARD_ITEMS = BOARD_WORKFLOWS.map(name => `project workflow ${name}`)
const CI_ITEM = 'workflow named CI'
const AUTO_READY_ITEMS = [
  { name: LABEL_ITEM, state: 'ok' },
  { name: STATUS_ITEM, state: 'ok' },
  { name: WAITING_ITEM, state: 'ok' },
  ...BOARD_ITEMS.map(name => ({ name, state: 'ok' })),
  { name: CI_ITEM, state: 'ok' },
  { name: 'GitHub App permissions', state: 'skipped' },
]

// 版 5 の github-ops の workflow-doctor が、params の project に 1 を入れて返す result
function autoSettingsRead(settings: Readonly<Settings>, extra: Readonly<Record<string, unknown>>): Readonly<Record<string, unknown>> {
  return {
    ok: true,
    operation: 'workflow-doctor',
    result: {
      ...settingsResult(settings),
      workflows: [{ path: '.github/workflows/pecot-github-ops.yml', present: true, template: 'github-ops', version: 5 }],
      trigger_label: 'pecot-auto',
      project_workflows: { project: 1, workflows: BOARD_WORKFLOWS.map(name => ({ name, enabled: true })) },
      ...extra,
    },
  }
}

const WORKFLOW_OPTIONS = { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' }

// 既定の設定に、Status の欄を足した設定
function autoConfig(statusOptions?: Readonly<Record<string, string>>): Record<string, unknown> {
  const status = { id: 'PVTSSF_status', options: statusOptions ?? { needs_attention: 'o_attention' } }
  return projectConfig({ extra: { project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'PVTSSF_workflow', options: WORKFLOW_OPTIONS }, status } } } })
}

interface AutoRun {
  readonly settings?: Settings
  // reads.settings の result に足す・上書きする欄
  readonly result?: Readonly<Record<string, unknown>>
  readonly reads?: Readonly<Record<string, unknown>>
  readonly config?: Readonly<Record<string, unknown>> | false
  readonly files?: Readonly<Record<string, string>>
  readonly installed?: string
  readonly project?: string
}

const LABEL_READ = { result: { id: 1, name: 'pecot-auto', color: 'ededed' } }
const WORKFLOWS_READ = { total_count: 1, workflows: [{ id: 7, name: 'CI', path: '.github/workflows/ci.yml', state: 'active' }] }

async function runAuto(run: Readonly<AutoRun> = {}): Promise<ToolResult> {
  const reads = { settings: autoSettingsRead(run.settings ?? AUTO_SETTINGS, run.result ?? {}), label: LABEL_READ, workflows: WORKFLOWS_READ, ...run.reads }
  return await runTool({
    tool: 'workflow_doctor',
    arguments: { name: 'auto', reads, ...run.project !== undefined && { project: run.project } },
    files: { [AUTO_DESTINATION]: run.installed ?? bundledAuto(), ...run.files },
    config: run.config ?? autoConfig(),
  })
}

const ITEMS = z.array(z.strictObject({ name: z.string(), state: z.string() }))

function stateOf(result: Readonly<ToolResult>, name: string): string | undefined {
  return ITEMS.parse(itemsOf(result)).find(item => item.name === name)?.state
}

describe('workflow_doctor', () => {
  it('呼ぶと、確かめた項目を name と state の組で items に入れる', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-01')
    await explains('ワークフローの診断（`workflow_doctor`）を、ファイルと設定がそろった状態で呼び出した場合のテストです。確認した項目が `name` と `state` の組として `items` に格納され、問題が 1 件も報告されないことを確認します。')
    const result = await doctor(READY)
    await step('項目の一覧を比べる', () => {
      expect(itemsOf(result)).toEqual([
        { name: DESTINATION, state: 'ok' },
        { name: 'workflow template review', state: 'ok' },
        { name: ACTIONS_ITEM, state: 'ok' },
        { name: TOKEN_MISSING, state: 'ok' },
        { name: 'Claude GitHub App', state: 'skipped' },
      ])
    })
  })

  it('ファイルと設定がそろっていると、ready を true にして成功を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-06')
    await explains('ワークフローのファイルと設定がそろっている場合のテストです。`ready` が `true` になり、成功の結果が返ることを確認します。')
    const result = await doctor(READY)
    await step('ready と成功を確かめる', () => {
      expect(result.isError).toBe(false)
      expect(result.structured).toMatchObject({ repository: 'acme/demo', ready: true })
    })
  })

  it('もしワークフローのファイルが存在しないなら、その項目を missing にして失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-02')
    await explains('ワークフローのファイル（`.github/workflows/pecot-review.yml`）が存在しない場合のテストです。その項目が `missing` になって失敗の結果が返り、雛形の版の項目は `items` に含まれないことを確認します。')
    const result = await doctor(READY, {})
    await step('ファイルの項目が missing で、雛形の版の項目が無いことを確かめる', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: DESTINATION, state: 'missing' })
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ name: 'workflow template review' }))
    })
  })

  it('もしファイルの版が同梱の雛形より古いなら、その項目を outdated にして失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-03')
    await explains('ワークフローのファイルの版が、同梱の雛形より古い場合のテストです。雛形の項目が `outdated` になり、`repo-setting-missing` の失敗の結果が返ることを確認します。')
    const result = await doctor(READY, { [DESTINATION]: OLD })
    await step('雛形の項目が outdated で、失敗の種別と detail を確かめる', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: 'workflow template review', state: 'outdated' })
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false, detail: '1 item(s) of workflow review are missing, outdated or disabled' })
    })
  })

  it('review で自前の App の変数を置き、秘密鍵の secret を置いていなくても、秘密鍵の項目を入れずに成功を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-01')
    await explains('`review` で、Client ID の変数（`PECOT_AGENT_APP_CLIENT_ID`）だけを設定した場合のテストです。秘密鍵の項目が `items` に含まれず、モデルの認証がそろっていれば成功の結果が返ることを確認します。')
    const result = await doctor({ secrets: ['CLAUDE_CODE_OAUTH_TOKEN'], variables: ['PECOT_AGENT_APP_CLIENT_ID'] })
    await step('秘密鍵の項目が無く、成功になることを確かめる', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ name: KEY_MISSING }))
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'ok' })
    })
  })

  it('もしモデルの認証の secret も 4 つの変数のそろった組も無いなら、その項目を missing にして失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-05')
    await explains('モデルの認証の secret（`CLAUDE_CODE_OAUTH_TOKEN`）と、4 つの変数（`PECOT_AGENT_ANTHROPIC_*`）の完全な組のどちらも存在しない場合のテストです。モデルの認証の項目が `missing` になり、`repo-setting-missing` の失敗の結果が返ることを確認します。')
    const result = await doctor({ variables: ['PECOT_AGENT_ANTHROPIC_FEDERATION_RULE_ID'] })
    await step('モデルの認証の項目が missing で、失敗の種別を確かめる', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', repository: 'acme/demo', ready: false })
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'missing' })
    })
  })

  it('review では、Claude の App は確かめず、その項目を skipped で入れる', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-07')
    await explains('ワークフロー `review` を診断した場合のテストです。Claude GitHub App の項目が確認されず、`skipped` として `items` に含まれることを確認します。')
    const result = await doctor(READY)
    await step('Claude の App の項目が skipped であることを確かめる', () => {
      expect(itemsOf(result)).toContainEqual({ name: 'Claude GitHub App', state: 'skipped' })
    })
  })

  it('secret の一覧に読めないものがあると、その一覧に依存する項目を skipped にし、不足として数えない', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-08')
    await explains('`reads.settings` の secret の一覧の `complete` が `false` の場合のテストです。その一覧に依存する項目が `skipped` になり、不足（`missing`）として数えられないことを確認します。')
    const result = await doctor({ secretsComplete: false })
    await step('secret の項目が skipped で、missing が無いことを確かめる', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'skipped' })
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ state: 'missing' }))
    })
  })

  it('一部の一覧を読めなくても、読めた一覧に名前があれば ok にする', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-08')
    await explains('一部の一覧を読めない場合のテストです。secret の一覧の `complete` が `false` でも、読めた名前に必要な secret があれば、その項目が `ok` になることを確認します。')
    const result = await doctor({ secrets: ['CLAUDE_CODE_OAUTH_TOKEN'], secretsComplete: false })
    await step('secret の項目が ok であることを確かめる', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'ok' })
    })
  })

  it.for([
    { name: 'reads.settings を省く', reads: undefined },
    { name: '失敗した workflow-doctor の結果を渡す', reads: { settings: { ok: false, operation: 'workflow-doctor', kind: 'github-auth', detail: 'Bad credentials' } } },
  ])('$name と、secret と変数の項目を skipped にして、不足として数えない', async ({ name, reads }, context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-20')
    await explains(`\`workflow_doctor\` の \`reads.settings\` のテストです。条件が「${name}」の場合に、secret と変数の項目を \`skipped\` にし、成功を返すことを確認します。`)
    const result = await runTool({ tool: 'workflow_doctor', arguments: { name: 'review', ...reads !== undefined && { reads } }, files: INSTALLED, config: false })
    await step('secret と変数の項目が skipped で、ready であることを確かめる', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'skipped' })
      expect(result.structured).toMatchObject({ ready: true })
    })
  })

  it('workflow-doctor の結果の result だけを渡しても、secret と変数の名前を読む', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-20')
    await explains('`workflow_doctor` の `reads.settings` のテストです。`PECOT_RESULT` の行の `result` だけを渡した場合も、secret の名前を読んでその項目を `ok` にすることを確認します。')
    const settings = { secrets: { names: ['CLAUDE_CODE_OAUTH_TOKEN'], complete: true }, variables: { names: [], complete: true } }
    const result = await runTool({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings } }, files: INSTALLED, config: false })
    await step('secret の項目が ok であることを確かめる', () => {
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'ok' })
    })
  })

  it('reads.settings が workflow-doctor の結果の形でないと、invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-21')
    await explains('`workflow_doctor` の `reads.settings` のテストです。github-ops の workflow-doctor の結果と異なる形を渡した場合に、`invalid-input` の失敗を返すことを確認します。')
    const result = await runTool({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings: { secrets: ['CLAUDE_CODE_OAUTH_TOKEN'] } } }, files: INSTALLED, config: false })
    await step('invalid-input の失敗と detail を比べる', () => {
      expect(result.structured).toEqual({ kind: 'invalid-input', detail: 'reads.settings is not the result of the workflow-doctor operation of github-ops\n  pass the JSON of its PECOT_RESULT line, or its result' })
    })
  })

  it('名前が雛形の一覧に存在しないと、一覧の名前を detail に含めて invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-12')
    await explains('存在しない雛形の名前（`deploy`）を指定した場合のテストです。`invalid-input` の失敗が返り、`detail` に不明な雛形の名前と、指定できる名前の一覧が含まれることを確認します。')
    const result = await runTool({ tool: 'workflow_doctor', arguments: { name: 'deploy' }, config: false })
    await step('invalid-input の失敗と、雛形の名前の一覧を確かめる', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'invalid-input' })
      expect(result.structured['detail']).toContain('unknown workflow template: deploy')
      expect(result.structured['detail']).toContain('available: board-sync, review, handoff, auto, github-ops')
    })
  })

  it('name に handoff を渡すと、引き継ぎの雛形と review と同じエージェント用の認証を確かめ、Claude の App の項目を入れない', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-01')
    await explains('`name` に `handoff` を指定した場合のテストです。引き継ぎの雛形と、`review` と同じエージェント用の認証が項目に含まれ、Claude GitHub App の項目は含まれないことを確認します。')
    await verifies(context, 'PW-WORKFLOW-DOCTOR-16')
    const result = await runTool({ tool: 'workflow_doctor', arguments: doctorArguments('handoff', READY), files: { [HANDOFF_DESTINATION]: BUNDLED_HANDOFF }, config: false })
    await step('handoff の項目の一覧を比べる', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toEqual([
        { name: HANDOFF_DESTINATION, state: 'ok' },
        { name: 'workflow template handoff', state: 'ok' },
        { name: TOKEN_MISSING, state: 'ok' },
      ])
    })
  })

  it('もし handoff の 1 の版を置いているなら、その項目を outdated にして失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-03')
    await explains('`handoff` のワークフローのファイルが、古い版（`1`）の場合のテストです。その項目が `outdated` になり、失敗の結果が返ることを確認します。')
    const old = BUNDLED_HANDOFF.replace(/^# pecot-workflow-template: handoff \d+/u, '# pecot-workflow-template: handoff 1')
    const result = await runTool({ tool: 'workflow_doctor', arguments: doctorArguments('handoff', READY), files: { [HANDOFF_DESTINATION]: old }, config: false })
    await step('handoff の雛形の項目が outdated で、失敗になることを確かめる', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: 'workflow template handoff', state: 'outdated' })
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false })
    })
  })

  it('もし auto で App の変数と secret が無いなら、その 2 つを missing にし、Claude の App の項目を入れずに失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-17')
    await explains('`name` に `auto` を指定し、App の変数と secret が存在しない場合のテストです。その 2 項目が `missing` になり、Claude GitHub App の項目は含まれず、失敗の結果が返ることを確認します。')
    await verifies(context, 'PW-WORKFLOW-DOCTOR-16')
    const result = await runAuto({ settings: READY })
    await step('auto の項目の一覧と、不足の失敗を比べる', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toEqual([
        { name: AUTO_DESTINATION, state: 'ok' },
        { name: 'workflow template auto', state: 'ok' },
        { name: AUTO_ACTIONS_ITEM, state: 'ok' },
        { name: CLIENT_ID_MISSING, state: 'missing' },
        { name: KEY_MISSING, state: 'missing' },
        { name: TOKEN_MISSING, state: 'ok' },
        ...AUTO_READY_ITEMS,
      ])
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false, detail: '2 item(s) of workflow auto are missing, outdated or disabled' })
    })
  })

  it('auto で App の変数と secret とモデルの認証がそろっていると、ready を true にして成功を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-06')
    await explains('`name` に `auto` を指定し、App の変数と secret、モデルの認証と自動処理の設定がそろっている場合のテストです。`ready` が `true` になり、成功の結果が返ることを確認します。')
    const result = await runAuto()
    await step('auto の ready と、App の項目が無いことを確かめる', () => {
      expect(result.isError).toBe(false)
      expect(result.structured).toMatchObject({ ready: true })
      expect(result.structured).not.toHaveProperty('warnings')
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ name: 'Claude GitHub App' }))
    })
  })

  it('git remote からリポジトリを特定できないと、git-unresolved の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-13')
    await explains('git remote の URL からリポジトリを特定できない場合のテストです。`git-unresolved` の失敗が返ることを確認します。')
    const result = await runTool({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), remoteUrl: '/srv/git/demo.git', config: false })
    await step('git-unresolved の失敗と detail を確かめる', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'git-unresolved' })
      expect(result.structured['detail']).toContain('cannot read the repository from the git remote')
    })
  })

  it('Git リポジトリの外だと、git-unresolved の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-13')
    await explains('Git リポジトリの外で実行した場合のテストです。`git-unresolved` の失敗が返ることを確認します。')
    const result = await runTool({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), remote: false, config: false })
    await step('git-unresolved の失敗を確かめる', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'git-unresolved' })
    })
  })

  it('リポのサブディレクトリを directory に渡すと、リポのルートに置いたワークフローのファイルを見る', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-14')
    await explains('リポジトリのサブディレクトリを `directory` に指定した場合のテストです。リポジトリのルートに置いたワークフローのファイルが対象になり、その項目が `ok` になることを確認します。')
    const result = await runTool({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY, { directory: 'sub' }), files: { ...INSTALLED, 'sub/.keep': '' }, config: false })
    await step('ルートのワークフローの項目が ok であることを確かめる', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toContainEqual({ name: DESTINATION, state: 'ok' })
    })
  })

  it('打つと、確かめた項目を状態と名前の行で標準出力に出す', async () => {
    await explains('`workflow_doctor review` を実行した場合のテストです。確認した項目が、状態と名前の行として標準出力に表示され、終了コード 0 で終了することを確認します。')
    const result = await runCommand({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), files: INSTALLED, config: false })
    await step('標準出力の行と終了コードを比べる', () => {
      expect(result.code).toBe(0)
      expect(result.stdout).toBe([
        `ok: ${DESTINATION}`,
        'ok: workflow template review',
        `ok: ${ACTIONS_ITEM}`,
        `ok: ${TOKEN_MISSING}`,
        'skipped: Claude GitHub App',
        '',
      ].join('\n'))
    })
  })
  it.for([
    { name: 'npx で @pecot/workflow-mcp を呼ぶ', installed: BUNDLED.replace(/uses: pecotcraft\/pecot\/actions\/review-finish@\S+/u, 'run: npx -y --prefix=/ @pecot/workflow-mcp@latest review finish "$PR"') },
    { name: 'pecot の action を呼ばない', installed: BUNDLED.replace(/uses: pecotcraft\/pecot\/actions\/review-finish@\S+/u, 'run: echo finish') },
  ])('もし置いたファイルが $name なら、版が同じでも、その項目を outdated にして失敗を返す', async (row, context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-18')
    await explains(`\`workflow_doctor\` の、置いたワークフローの pecot の action の確認のテストです。置いたファイルが \`${row.name}\` 場合に、版が同じでもその項目を \`outdated\` にして失敗を返すことを確認します。`)
    const result = await doctor(READY, { [DESTINATION]: row.installed })
    await step('action の項目が outdated で、失敗になることを確かめる', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: 'workflow template review', state: 'ok' })
      expect(itemsOf(result)).toContainEqual({ name: ACTIONS_ITEM, state: 'outdated' })
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false })
    })
  })

  it('SHA で固定した pecot の action を呼ぶファイルは、その項目を ok にする', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-18')
    await explains('`workflow_doctor` の、置いたワークフローの pecot の action の確認のテストです。SHA で固定した pecot の action を呼ぶファイルの場合に、その項目を `ok` にすることを確認します。')
    const pinned = BUNDLED.replace(/(uses: pecotcraft\/pecot\/actions\/review-finish)@(\S+)/u, (_match, use: string, tag: string) => `${use}@${'a'.repeat(40)} # ${tag}`)
    const result = await doctor(READY, { [DESTINATION]: pinned })
    await step('action の項目が ok であることを確かめる', () => {
      expect(itemsOf(result)).toContainEqual({ name: ACTIONS_ITEM, state: 'ok' })
    })
  })

  it.for([
    { name: 'App の組', settings: { secrets: ['PECOT_BOARD_SYNC_APP_PRIVATE_KEY'], variables: ['PECOT_BOARD_SYNC_APP_CLIENT_ID'] }, state: 'ok' },
    { name: 'PAT の組', settings: { secrets: ['PECOT_BOARD_SYNC_TOKEN'], variables: ['PECOT_BOARD_SYNC_USE_PAT'] }, state: 'ok' },
    { name: 'App の変数だけ', settings: { variables: ['PECOT_BOARD_SYNC_APP_CLIENT_ID'] }, state: 'missing' },
  ])('board-sync で $name があると、token の組の項目を $state にする', async (row, context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-19')
    await explains(`\`workflow_doctor\` の、board sync のトークンの設定の確認のテストです。リポジトリに \`${row.name}\` がある場合に、トークンの組の項目を \`${row.state}\` にすることを確認します。`)
    const destination = '.github/workflows/pecot-board-sync.yml'
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱の雛形のパス
    const bundled = readFileSync(path.join(pluginRoot(), 'cli/templates/workflow/pecot-board-sync.yml'), 'utf8')
    const result = await runTool({ tool: 'workflow_doctor', arguments: doctorArguments('board-sync', row.settings), files: { [destination]: bundled }, config: false })
    await step('board-sync の項目の一覧を比べる', () => {
      expect(itemsOf(result)).toEqual([
        { name: destination, state: 'ok' },
        { name: 'workflow template board-sync', state: 'ok' },
        { name: `${destination} calls the pecot actions, not npx @pecot/workflow-mcp`, state: 'ok' },
        { name: 'variable PECOT_BOARD_SYNC_APP_CLIENT_ID and secret PECOT_BOARD_SYNC_APP_PRIVATE_KEY, or variable PECOT_BOARD_SYNC_USE_PAT and secret PECOT_BOARD_SYNC_TOKEN', state: row.state },
      ])
    })
  })

  describe('auto の設定', () => {
    it('auto を確かめると、ラベル・設定・既定の自動化・CI の名前・App の権限の項目を、この順で入れる', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-22')
      await explains('`name` に `auto` を指定し、自動処理の設定がそろっている場合のテストです。雛形と鍵の項目の後に、起動ラベルから App の権限までの項目が決まった順で並び、App の権限は `skipped` であることを確認します。')
      const result = await runAuto()
      await step('auto の設定の項目の並びを比べる', () => {
        expect(ITEMS.parse(itemsOf(result)).slice(-AUTO_READY_ITEMS.length)).toEqual(AUTO_READY_ITEMS)
      })
    })

    it.for([
      { name: '見つからない error', label: { error: 'label \'PECOT-AUTO\' not found in acme/demo' }, expected: 'missing' },
      { name: 'ほかの error', label: { error: 'Bad credentials' }, expected: 'skipped' },
      { name: '大文字の名前の result', label: { result: { name: 'Pecot-Auto' } }, expected: 'ok' },
    ])('reads.label が $name なら、ラベルの項目を $expected にする', async (row, context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-23')
      await explains(`\`workflow_doctor auto\` の起動ラベルの確認のテストです。\`reads.label\` が「${row.name}」の場合に、ラベルの項目が \`${row.expected}\` になることを確認します。`)
      const result = await runAuto({ reads: { label: row.label } })
      await step('ラベルの項目と ready を確かめる', () => {
        expect(stateOf(result, LABEL_ITEM)).toBe(row.expected)
        expect(result.structured).toMatchObject({ ready: row.expected !== 'missing' })
      })
    })

    it('reads.label が別のラベルなら、ラベルの項目を skipped にして warnings に入れる', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-23')
      await explains('`workflow_doctor auto` の起動ラベルの確認のテストです。`reads.label` に起動ラベルと異なる名前のラベルを渡した場合に、ラベルの項目を `skipped` にし、`warnings` で知らせることを確認します。')
      const result = await runAuto({ reads: { label: { result: { name: 'bug' } } } })
      await step('ラベルの項目と warnings を確かめる', () => {
        expect(stateOf(result, LABEL_ITEM)).toBe('skipped')
        expect(result.structured['warnings']).toEqual(['reads.label is the label bug, not the trigger label pecot-auto'])
      })
    })

    it('reads.label に get_label の結果を result で包まずに渡すと、invalid-input の失敗を返す', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-32')
      await explains('`workflow_doctor auto` の `reads.label` のテストです。`result` の欄で包んでいない `get_label` の結果を渡した場合、ラベルを読み飛ばさず `invalid-input` の失敗を返すことを確認します。')
      const result = await runAuto({ reads: { label: { name: 'pecot-auto', color: '0E8A16', description: '' } } })
      await step('invalid-input の失敗を確かめる', () => {
        expect(result.isError).toBe(true)
        expect(result.structured).toMatchObject({ kind: 'invalid-input' })
      })
    })

    it('github-ops の結果の trigger_label で替えた名前を、ラベルの項目に使う', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-23')
      await explains('`workflow_doctor auto` の起動ラベルの確認のテストです。github-ops の結果の `trigger_label` が `fix-me` の場合に、その名前でラベルの項目を作ることを確認します。')
      const result = await runAuto({ result: { trigger_label: 'fix-me' }, reads: { label: { error: 'label \'fix-me\' not found in acme/demo' } } })
      await step('替えた名前のラベルの項目を確かめる', () => {
        expect(stateOf(result, 'label fix-me')).toBe('missing')
        expect(stateOf(result, LABEL_ITEM)).toBeUndefined()
      })
    })

    it.for<Readonly<{ name: string, config: false | undefined, project: string | undefined, warning: string }>>([
      { name: 'リポを含む設定が無い', config: false, project: undefined, warning: 'acme/demo is in no project config under .pecot/config/projects' },
      { name: '名前の設定が無い', config: undefined, project: 'missing', warning: 'project config not found under .pecot/config/projects: missing' },
    ])('$name と、設定の項目を missing にし、待ちの値と既定の自動化を skipped にする', async (row, context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-24')
      await explains(`\`workflow_doctor auto\` のプロジェクトの設定の選び方のテストです。「${row.name}」場合に、\`fields.status\` の項目を \`missing\` にし、理由を \`warnings\` に入れることを確認します。`)
      const result = await runAuto({ ...row.config !== undefined && { config: row.config }, ...row.project !== undefined && { project: row.project } })
      await step('設定の項目と warnings を確かめる', () => {
        expect(result.isError).toBe(true)
        expect(stateOf(result, STATUS_ITEM)).toBe('missing')
        expect(stateOf(result, WAITING_ITEM)).toBe('skipped')
        for (const name of BOARD_ITEMS) expect(stateOf(result, name)).toBe('skipped')
        expect(result.structured['warnings']).toContain(row.warning)
      })
    })

    it('リポを含む設定が 2 つあり、.active と project のどちらも指さないと、候補を warnings に入れて設定の項目を missing にする', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-24')
      await explains('`workflow_doctor auto` のプロジェクトの設定の選び方のテストです。リポを含む設定が 2 つある場合に、設定の項目を `missing` にし、候補の名前と `project` の渡し方を `warnings` に入れることを確認します。')
      const second = `${JSON.stringify(autoConfig(), undefined, 2)}\n`
      const result = await runAuto({ files: { '.pecot/config/projects/other.json': second, '.pecot/config/projects/.active': '' } })
      await step('設定の項目と候補の warnings を確かめる', () => {
        expect(stateOf(result, STATUS_ITEM)).toBe('missing')
        expect(result.structured['warnings']).toContainEqual(expect.stringContaining(`acme/demo is in 2 project configs: ${path.basename(CONFIG_FILE, '.json')}, other`))
      })
    })

    it('project を省くと、github-ops の auto_project の名前の設定を選ぶ', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-24')
      await explains('`workflow_doctor auto` のプロジェクトの設定の選び方のテストです。`project` を省き、github-ops の結果に `auto_project` がある場合に、その名前の設定を選ぶことを確認します。')
      const second = `${JSON.stringify(autoConfig({}), undefined, 2)}\n`
      const result = await runAuto({ result: { auto_project: 'other' }, files: { '.pecot/config/projects/other.json': second } })
      await step('auto_project の設定で待ちの値を見たことを確かめる', () => {
        expect(stateOf(result, STATUS_ITEM)).toBe('ok')
        expect(stateOf(result, WAITING_ITEM)).toBe('missing')
      })
    })

    it.for([
      { name: 'Needs Attention の選択肢が無い', config: autoConfig({ blocked: 'o_blocked' }), status: 'ok', waiting: 'missing' },
      { name: 'fields.status が無い', config: projectConfig(), status: 'missing', waiting: 'skipped' },
    ])('設定に $name と、設定と待ちの値の項目で失敗を返す', async (row, context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-25')
      await explains(`\`workflow_doctor auto\` の待ちの値の確認のテストです。選んだ設定で「${row.name}」場合に、\`fields.status\` と Needs Attention の項目の状態が変わり、失敗を返すことを確認します。`)
      const result = await runAuto({ config: row.config })
      await step('設定と待ちの値の項目を確かめる', () => {
        expect(result.isError).toBe(true)
        expect(stateOf(result, STATUS_ITEM)).toBe(row.status)
        expect(stateOf(result, WAITING_ITEM)).toBe(row.waiting)
      })
    })

    it('もしボードの既定の自動化が止めてあるなら、その項目を disabled にして失敗を返す', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-26')
      await explains('`workflow_doctor auto` のボードの既定の自動化の確認のテストです。`Item closed` が `enabled: false` の場合に、その項目が `disabled` になり、`repo-setting-missing` の失敗を返すことを確認します。')
      const workflows = BOARD_WORKFLOWS.map(name => ({ name, enabled: name !== 'Item closed' }))
      const result = await runAuto({ result: { project_workflows: { project: 1, workflows } } })
      await step('止めた自動化の項目と失敗を確かめる', () => {
        expect(stateOf(result, 'project workflow Item closed')).toBe('disabled')
        expect(stateOf(result, 'project workflow Item added to project')).toBe('ok')
        expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false, detail: '1 item(s) of workflow auto are missing, outdated or disabled' })
      })
    })

    it('ボードに既定の自動化の名前が無いと、その項目を missing にする', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-26')
      await explains('`workflow_doctor auto` のボードの既定の自動化の確認のテストです。`project_workflows` が `Item closed` を持たない場合、その項目が `missing` になることを確認します。')
      const workflows = BOARD_WORKFLOWS.filter(name => name !== 'Item closed').map(name => ({ name, enabled: true }))
      const result = await runAuto({ result: { project_workflows: { project: 1, workflows } } })
      await step('無い自動化の項目を確かめる', () => {
        expect(stateOf(result, 'project workflow Item closed')).toBe('missing')
      })
    })

    it.for([
      { name: '版 4 の github-ops の結果', result: { trigger_label: undefined, project_workflows: undefined, workflows: [{ path: '.github/workflows/pecot-github-ops.yml', template: 'github-ops', version: 4 }] }, warning: 'update it with: workflow_install' },
      { name: '読めなかった理由のある結果', result: { project_workflows: undefined, project_workflows_error: 'Resource not accessible by integration' }, warning: 'cannot read the workflows of the board: Resource not accessible by integration\n  the GitHub App needs Organization projects: Read and write' },
      { name: 'params の project の無い結果', result: { project_workflows: undefined }, warning: 'start the workflow-doctor operation of github-ops with params {"project": 1} and pass its result as reads.settings' },
    ])('$name を渡すと、既定の自動化を skipped にし、原因に合わせた案内を warnings に入れる', async (row, context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-27')
      await explains(`\`workflow_doctor auto\` のボードの既定の自動化の確認のテストです。「${row.name}」を渡した場合に、3 つの項目を \`skipped\` にし、原因に合う案内を \`warnings\` に入れることを確認します。`)
      const result = await runAuto({ result: row.result })
      await step('既定の自動化の項目と案内を確かめる', () => {
        expect(result.isError).toBe(false)
        for (const name of BOARD_ITEMS) expect(stateOf(result, name)).toBe('skipped')
        expect(result.structured['warnings']).toContainEqual(expect.stringContaining(row.warning))
      })
    })

    it('版 4 の github-ops が params の project を invalid-input で拒んだ結果を渡すと、github-ops の更新を案内する', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-27')
      await explains('`workflow_doctor auto` の `reads.settings` に、版 4 の github-ops が `params` の `project` を拒んだ失敗の結果を渡した場合のテストです。既定の自動化の項目が `skipped` になり、`workflow_install` での github-ops の更新を案内することを確認します。')
      const settings = { ok: false, error: { kind: 'invalid-input', message: 'params: Unrecognized key: "project"' } }
      const result = await runAuto({ reads: { settings } })
      await step('既定の自動化の項目と案内を確かめる', () => {
        for (const name of BOARD_ITEMS) expect(stateOf(result, name)).toBe('skipped')
        expect(result.structured['warnings']).toContainEqual(expect.stringContaining('github-ops rejected the params with invalid-input'))
        expect(result.structured['warnings']).toContainEqual(expect.stringContaining('update it with: workflow_install'))
      })
    })

    it('版 4 の github-ops の結果では、ラベルの名前が分からないので、ラベルの項目を skipped にする', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-27')
      await explains('`workflow_doctor auto` に、`trigger_label` を持たない古い github-ops の結果を渡した場合のテストです。起動ラベルの項目が `trigger label` の名前で `skipped` になることを確認します。')
      const result = await runAuto({ result: { trigger_label: undefined, project_workflows: undefined } })
      await step('ラベルの項目を確かめる', () => {
        expect(stateOf(result, 'trigger label')).toBe('skipped')
        expect(result.structured['warnings']).toContainEqual(expect.stringContaining('older than version 5'))
      })
    })

    it('もし project_workflows のボードの番号が設定と違うなら、既定の自動化を skipped にして warnings に入れる', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-28')
      await explains('`workflow_doctor auto` のボードの既定の自動化の確認のテストです。`project_workflows` のボードの番号が設定の番号と異なる場合に、3 つの項目を `skipped` にし、`warnings` で知らせることを確認します。')
      const result = await runAuto({ result: { project_workflows: { project: 9, workflows: [] } } })
      await step('既定の自動化の項目と warnings を確かめる', () => {
        for (const name of BOARD_ITEMS) expect(stateOf(result, name)).toBe('skipped')
        expect(result.structured['warnings']).toEqual(['project_workflows of reads.settings is for board 9, but the project config is for board 1'])
      })
    })

    it('もし CI の名前のワークフローが reads.workflows に無いなら、その項目を missing にして失敗を返す', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-29')
      await explains('`workflow_doctor auto` の CI の名前の確認のテストです。囲みの名前を `NoSuchCI` に替えると、`workflow named NoSuchCI` の項目が `missing` になり、失敗を返すことを確認します。')
      const installed = bundledAuto().replace('workflows: ["CI"]', 'workflows: ["NoSuchCI"]')
      const result = await runAuto({ installed })
      await step('CI の名前の項目と失敗を確かめる', () => {
        expect(result.isError).toBe(true)
        expect(stateOf(result, 'workflow named NoSuchCI')).toBe('missing')
      })
    })

    it('reads.workflows が一覧の途中までなら、見つからない名前を skipped にする', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-29')
      await explains('`workflow_doctor auto` の CI の名前の確認のテストです。`total_count` が一覧の件数より多い場合、見つからない名前の項目が `missing` でなく `skipped` になることを確認します。')
      const installed = bundledAuto().replace('workflows: ["CI"]', 'workflows: ["NoSuchCI"]')
      const result = await runAuto({ installed, reads: { workflows: { ...WORKFLOWS_READ, total_count: 120 } } })
      await step('CI の名前の項目を確かめる', () => {
        expect(stateOf(result, 'workflow named NoSuchCI')).toBe('skipped')
      })
    })

    it.for([
      { state: 'disabled_manually' },
      { state: 'disabled_inactivity' },
    ])('もし CI の名前のワークフローの state が $state なら、disabled の項目を足して失敗を返す', async (row, context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-30')
      await explains(`\`workflow_doctor auto\` の CI の名前の確認のテストです。\`CI\` のワークフローの \`state\` が \`${row.state}\` の場合に、\`workflow CI\` の項目を \`disabled\` で足し、失敗を返すことを確認します。`)
      const result = await runAuto({ reads: { workflows: { total_count: 1, workflows: [{ name: 'CI', state: row.state }] } } })
      await step('CI の項目と失敗を確かめる', () => {
        expect(result.isError).toBe(true)
        expect(stateOf(result, CI_ITEM)).toBe('ok')
        expect(stateOf(result, 'workflow CI')).toBe('disabled')
      })
    })

    it.for([
      { name: 'glob の文字を含む CI の名前', installed: 'workflows: ["CI*"]', reads: {}, item: 'workflow named CI*' },
      { name: 'reads.workflows の無い呼び出し', installed: 'workflows: ["CI"]', reads: { workflows: undefined }, item: CI_ITEM },
      { name: 'reads.label の無い呼び出し', installed: 'workflows: ["CI"]', reads: { label: undefined }, item: LABEL_ITEM },
    ])('$name では、その項目を skipped にし、足りないと数えない', async (row, context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-31')
      await explains(`\`workflow_doctor auto\` の読めない項目のテストです。「${row.name}」の場合に、その項目を \`skipped\` にし、成功を返すことを確認します。`)
      const result = await runAuto({ installed: bundledAuto().replace('workflows: ["CI"]', () => row.installed), reads: row.reads })
      await step('項目が skipped で、ready であることを確かめる', () => {
        expect(stateOf(result, row.item)).toBe('skipped')
        expect(result.structured).toMatchObject({ ready: true })
      })
    })

    it('reads.workflows が list_workflows の結果の形でないと、github-mcp-shape の失敗を返す', async () => {
      await explains('`workflow_doctor auto` の `reads.workflows` のテストです。`workflows` の配列を持たない値を渡した場合に、`github-mcp-shape` の失敗を返すことを確認します。')
      const result = await runAuto({ reads: { workflows: { total_count: 1 } } })
      await step('失敗の種別を確かめる', () => {
        expect(result.isError).toBe(true)
        expect(result.structured).toMatchObject({ kind: 'github-mcp-shape' })
      })
    })

    it('review では、auto の設定の項目を入れない', async (context) => {
      await verifies(context, 'PW-WORKFLOW-DOCTOR-07')
      await explains('`name` に `review` を指定し、自動処理の設定の読み取りも渡した場合のテストです。起動ラベルや App の権限の項目が含まれず、今までと同じ項目だけが並ぶことを確認します。')
      const result = await runTool({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings: autoSettingsRead(READY, {}), label: LABEL_READ, workflows: WORKFLOWS_READ } }, files: INSTALLED, config: autoConfig() })
      await step('review の項目の一覧を比べる', () => {
        expect(itemsOf(result)).toEqual([
          { name: DESTINATION, state: 'ok' },
          { name: 'workflow template review', state: 'ok' },
          { name: ACTIONS_ITEM, state: 'ok' },
          { name: TOKEN_MISSING, state: 'ok' },
          { name: 'Claude GitHub App', state: 'skipped' },
        ])
      })
    })
  })
})
