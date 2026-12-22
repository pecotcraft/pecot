// workflow doctor の振る舞い（PW-WORKFLOW-DOCTOR-*）を、MCP のツールをプロセス内で呼んで確かめる。secret と変数は github-ops の workflow-doctor の結果で渡す。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { pluginRoot } from '../../src/version.js'
import { runCommand, runTool } from '../_helpers/command-harness.js'
import type { ToolResult } from '../_helpers/command-harness.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { explains } from '../_helpers/explains.js'

useIsolatedEnvironment()

const DESTINATION = '.github/workflows/pecot-review.yml'
const TEMPLATE_FILE = path.join(pluginRoot(), 'cli/workflows/pecot-review.yml')
// eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
const BUNDLED = readFileSync(TEMPLATE_FILE, 'utf8')
const OLD = BUNDLED.replace(/^# pecot-workflow-template: review \d+/u, '# pecot-workflow-template: review 0')
const HANDOFF_DESTINATION = '.github/workflows/pecot-handoff.yml'
// eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
const BUNDLED_HANDOFF = readFileSync(path.join(pluginRoot(), 'cli/workflows/pecot-handoff.yml'), 'utf8')
const GITHUB_OPS_DESTINATION = '.github/workflows/pecot-github-ops.yml'
// eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
const BUNDLED_GITHUB_OPS = readFileSync(path.join(pluginRoot(), 'cli/workflows/pecot-github-ops.yml'), 'utf8')
const TOKEN_MISSING = 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*'
const KEY_MISSING = 'secret PECOT_WORKFLOW_APP_PRIVATE_KEY'
const CLIENT_ID_MISSING = 'variable PECOT_WORKFLOW_APP_CLIENT_ID'
const ACTIONS_ITEM = `${DESTINATION} calls the pecot actions, not npx @pecot/workflow-mcp`
const APP_PERMISSIONS = 'GitHub App installation permissions'
const REGISTRATION_DETAIL: unknown = expect.stringMatching(/^2 item\(s\) of workflow github-ops are missing or outdated\n[\s\S]*call app_create$/u)
// cli/templates/app/manifest.json の default_permissions と同じ
const MANIFEST_PERMISSIONS: Readonly<Record<string, string>> = { actions_variables: 'read', contents: 'write', issues: 'read', organization_projects: 'write', pull_requests: 'read', secrets: 'read' }

interface Settings {
  readonly secrets?: readonly string[]
  readonly variables?: readonly string[]
  // false にした一覧は、トークンで読めない一覧があったことを示す
  readonly secretsComplete?: boolean
  readonly variablesComplete?: boolean
  // ワークフローが式で書いた登録の有無
  readonly registered?: { readonly secrets: Readonly<Record<string, boolean>>, readonly variables: Readonly<Record<string, boolean>> }
  // App のインストールの権限
  readonly permissions?: Readonly<Record<string, string>>
  readonly installationError?: string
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
    ...settings.registered !== undefined && { registered: settings.registered },
    ...settings.permissions !== undefined && { installation: { permissions: settings.permissions } },
    ...settings.installationError !== undefined && { installation_error: settings.installationError },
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

describe('workflow_doctor', () => {
  it('呼ぶと、確かめた項目を name と state の組で items に入れる', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-01')
    await explains('ワークフローの診断（`workflow_doctor`）を、ファイルと設定がそろった状態で呼び出した場合のテストです。確認した項目が `name` と `state` の組として `items` に格納され、問題が 1 件も報告されないことを確認します。')
    const input = givenStepSync<Parameters<typeof doctor>[0]>('workflow_doctor に渡す入力がある', () => READY)
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(input))
    await thenStep('確かめた項目が name と state の組で items に入っている', () => {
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
    const input = givenStepSync<Parameters<typeof doctor>[0]>('workflow_doctor に渡す入力がある', () => READY)
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(input))
    await thenStep('ready を true にして成功が返る', () => {
      expect(result.isError).toBe(false)
      expect(result.structured).toMatchObject({ repository: 'acme/demo', ready: true })
    })
  })

  it('もしワークフローのファイルが存在しないなら、その項目を missing にして失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-02')
    await explains('ワークフローのファイル（`.github/workflows/pecot-review.yml`）が存在しない場合のテストです。その項目が `missing` になって失敗の結果が返り、ワークフローの版の項目は `items` に含まれないことを確認します。')
    const inputs = givenStepSync<Parameters<typeof doctor>>('workflow_doctor に渡す入力がある', () => [READY, {}])
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(...inputs))
    await thenStep('その項目が missing になり、失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: DESTINATION, state: 'missing' })
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ name: 'workflow template review' }))
    })
  })

  it('もしファイルの版が同梱のワークフローより古いなら、その項目を outdated にして失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-03')
    await explains('ワークフローのファイルの版が、同梱のワークフローより古い場合のテストです。ワークフローの項目が `outdated` になり、`repo-setting-missing` の失敗の結果が返ることを確認します。')
    const inputs = givenStepSync<Parameters<typeof doctor>>('workflow_doctor に渡す入力がある', () => [READY, { [DESTINATION]: OLD }])
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(...inputs))
    await thenStep('その項目が outdated になり、失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: 'workflow template review', state: 'outdated' })
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false, detail: '1 item(s) of workflow review are missing or outdated' })
    })
  })

  it('review で自前の App の変数を置き、秘密鍵の secret を置いていなくても、秘密鍵の項目を入れずに成功を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-01')
    await explains('`review` で、Client ID の変数（`PECOT_WORKFLOW_APP_CLIENT_ID`）だけを設定した場合のテストです。秘密鍵の項目が `items` に含まれず、モデルの認証がそろっていれば成功の結果が返ることを確認します。')
    const input = givenStepSync<Parameters<typeof doctor>[0]>('workflow_doctor に渡す入力がある', () => ({ secrets: ['CLAUDE_CODE_OAUTH_TOKEN'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'] }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(input))
    await thenStep('秘密鍵の secret が無くても、秘密鍵の項目が無く、成功が返る', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ name: KEY_MISSING }))
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'ok' })
    })
  })

  it('もしモデルの認証の secret も 4 つの変数のそろった組も無いなら、その項目を missing にして失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-05')
    await explains('モデルの認証の secret（`CLAUDE_CODE_OAUTH_TOKEN`）と、4 つの変数（`PECOT_AGENT_ANTHROPIC_*`）の完全な組のどちらも存在しない場合のテストです。モデルの認証の項目が `missing` になり、`repo-setting-missing` の失敗の結果が返ることを確認します。')
    const input = givenStepSync<Parameters<typeof doctor>[0]>('workflow_doctor に渡す入力がある', () => ({ variables: ['PECOT_AGENT_ANTHROPIC_FEDERATION_RULE_ID'] }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(input))
    await thenStep('その項目が missing になり、失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', repository: 'acme/demo', ready: false })
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'missing' })
    })
  })

  it('review では、Claude の App は確かめず、その項目を skipped で入れる', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-07')
    await explains('ワークフロー `review` を診断した場合のテストです。Claude GitHub App の項目が確認されず、`skipped` として `items` に含まれることを確認します。')
    const input = givenStepSync<Parameters<typeof doctor>[0]>('workflow_doctor に渡す入力がある', () => READY)
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(input))
    await thenStep('Claude の App の項目が skipped になっている', () => {
      expect(itemsOf(result)).toContainEqual({ name: 'Claude GitHub App', state: 'skipped' })
    })
  })

  it('secret の一覧に読めないものがあると、その一覧に依存する項目を skipped にし、不足として数えない', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-08')
    await explains('`reads.settings` の secret の一覧の `complete` が `false` の場合のテストです。その一覧に依存する項目が `skipped` になり、不足（`missing`）として数えられないことを確認します。')
    const input = givenStepSync<Parameters<typeof doctor>[0]>('workflow_doctor に渡す入力がある', () => ({ secretsComplete: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(input))
    await thenStep('secret の項目が skipped で、missing が無い', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'skipped' })
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ state: 'missing' }))
    })
  })

  it('一部の一覧を読めなくても、読めた一覧に名前があれば ok にする', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-08')
    await explains('一部の一覧を読めない場合のテストです。secret の一覧の `complete` が `false` でも、読めた名前に必要な secret があれば、その項目が `ok` になることを確認します。')
    const input = givenStepSync<Parameters<typeof doctor>[0]>('workflow_doctor に渡す入力がある', () => ({ secrets: ['CLAUDE_CODE_OAUTH_TOKEN'], secretsComplete: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(input))
    await thenStep('読めた一覧に名前があれば ok となっている', () => {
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
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: { name: 'review', ...reads !== undefined && { reads } }, files: INSTALLED, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('secret と変数の項目が skipped で、ready になっている', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'skipped' })
      expect(result.structured).toMatchObject({ ready: true })
    })
  })

  it('workflow-doctor の結果の result だけを渡しても、secret と変数の名前を読む', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-20')
    await explains('`workflow_doctor` の `reads.settings` のテストです。`PECOT_RESULT` の行の `result` だけを渡した場合も、secret の名前を読んでその項目を `ok` にすることを確認します。')
    const settings = givenStepSync('secret と変数の設定がある', () => ({ secrets: { names: ['CLAUDE_CODE_OAUTH_TOKEN'], complete: true }, variables: { names: [], complete: true } }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings } }, files: INSTALLED, config: false }))
    await thenStep('secret と変数の名前が読まれる', () => {
      expect(itemsOf(result)).toContainEqual({ name: TOKEN_MISSING, state: 'ok' })
    })
  })

  it('reads.settings が workflow-doctor の結果の形でないと、invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-21')
    await explains('`workflow_doctor` の `reads.settings` のテストです。github-ops の workflow-doctor の結果と異なる形を渡した場合に、`invalid-input` の失敗を返すことを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings: { secrets: ['CLAUDE_CODE_OAUTH_TOKEN'] } } }, files: INSTALLED, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('invalid-input の失敗が返る', () => {
      expect(result.structured).toEqual({ kind: 'invalid-input', detail: 'reads.settings is not the result of the workflow-doctor operation of github-ops\n  pass the JSON of its PECOT_RESULT line, or its result' })
    })
  })

  it('名前がワークフローの一覧に存在しないと、一覧の名前を detail に含めて invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-12')
    await explains('存在しないワークフローの名前（`deploy`）を指定した場合のテストです。`invalid-input` の失敗が返り、`detail` に不明なワークフローの名前と、指定できる名前の一覧が含まれることを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: { name: 'deploy' }, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('一覧の名前を detail に含む invalid-input の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'invalid-input' })
      expect(result.structured['detail']).toContain('unknown workflow template: deploy')
      expect(result.structured['detail']).toContain('available: board-sync, review, handoff, github-ops')
    })
  })

  it('name に handoff を渡すと、pecot-handoff.yml と、review と共通のエージェント用の認証を確かめ、Claude の App の項目を入れない', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-01')
    await explains('`name` に `handoff` を指定した場合のテストです。pecot-handoff.yml と、`review` と同じエージェント用の認証が項目に含まれ、Claude GitHub App の項目は含まれないことを確認します。')
    await verifies(context, 'PW-WORKFLOW-DOCTOR-16')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('handoff', READY), files: { [HANDOFF_DESTINATION]: BUNDLED_HANDOFF }, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('pecot-handoff.yml と、review と共通のエージェント用の認証の項目が ok で、Claude の App の項目が無い', () => {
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
    const old = givenStepSync('古い版のファイルがある', () => BUNDLED_HANDOFF.replace(/^# pecot-workflow-template: handoff \d+/u, '# pecot-workflow-template: handoff 1'))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('handoff', READY), files: { [HANDOFF_DESTINATION]: old }, config: false }))
    await thenStep('その項目が outdated になり、失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: 'workflow template handoff', state: 'outdated' })
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false })
    })
  })

  it('もし github-ops で App の変数と secret が無いなら、その 2 つを missing にし、Claude の App の項目を入れずに失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-17')
    await explains('`name` に `github-ops` を指定し、App の変数と secret が存在しない場合のテストです。その 2 項目が `missing` になり、Claude GitHub App の項目は含まれず、失敗の結果が返ることを確認します。')
    await verifies(context, 'PW-WORKFLOW-DOCTOR-16')
    await verifies(context, 'PW-WORKFLOW-DOCTOR-25')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('github-ops'), files: { [GITHUB_OPS_DESTINATION]: BUNDLED_GITHUB_OPS }, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('その 2 つが missing になり、Claude の App の項目が無く、失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toEqual([
        { name: GITHUB_OPS_DESTINATION, state: 'ok' },
        { name: 'workflow template github-ops', state: 'ok' },
        { name: `${GITHUB_OPS_DESTINATION} calls the pecot actions, not npx @pecot/workflow-mcp`, state: 'ok' },
        { name: CLIENT_ID_MISSING, state: 'missing' },
        { name: KEY_MISSING, state: 'missing' },
        { name: APP_PERMISSIONS, state: 'skipped' },
      ])
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false, detail: REGISTRATION_DETAIL })
    })
  })

  it('github-ops で App の変数と secret がそろっていると、モデルの認証が無くても ready を true にして成功を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-06')
    await explains('`name` に `github-ops` を指定し、App の変数と secret がそろっている場合のテストです。モデルの認証が存在しなくても、`ready` が `true` になり、成功の結果が返ることを確認します。')
    const settings = givenStepSync('secret と変数の設定がある', () => ({ secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'] }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('github-ops', settings), files: { [GITHUB_OPS_DESTINATION]: BUNDLED_GITHUB_OPS }, config: false }))
    await thenStep('モデルの認証が無くても、ready が true で成功が返る', () => {
      expect(result.isError).toBe(false)
      expect(result.structured).toMatchObject({ ready: true })
    })
  })

  it('git remote からリポジトリを特定できないと、git-unresolved の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-13')
    await explains('git remote の URL からリポジトリを特定できない場合のテストです。`git-unresolved` の失敗が返ることを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), remoteUrl: '/srv/git/demo.git', config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('git-unresolved の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'git-unresolved' })
      expect(result.structured['detail']).toContain('cannot read the repository from the git remote')
    })
  })

  it('Git リポジトリの外だと、git-unresolved の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-13')
    await explains('Git リポジトリの外で実行した場合のテストです。`git-unresolved` の失敗が返ることを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), remote: false, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('git-unresolved の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'git-unresolved' })
    })
  })

  it('リポのサブディレクトリを directory に渡すと、リポのルートに置いたワークフローのファイルを見る', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-14')
    await explains('リポジトリのサブディレクトリを `directory` に指定した場合のテストです。リポジトリのルートに置いたワークフローのファイルが対象になり、その項目が `ok` になることを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY, { directory: 'sub' }), files: { ...INSTALLED, 'sub/.keep': '' }, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('ルートのワークフローの項目が ok になっている', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).toContainEqual({ name: DESTINATION, state: 'ok' })
    })
  })

  it('打つと、確かめた項目を状態と名前の行で標準出力に出す', async () => {
    await explains('`workflow_doctor review` を実行した場合のテストです。確認した項目が、状態と名前の行として標準出力に表示され、終了コード 0 で終了することを確認します。')
    const input = givenStepSync<Parameters<typeof runCommand>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), files: INSTALLED, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runCommand(input))
    await thenStep('確かめた項目が状態と名前の行で標準出力に出る', () => {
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
    const inputs = givenStepSync<Parameters<typeof doctor>>('workflow_doctor に渡す入力がある', () => [READY, { [DESTINATION]: row.installed }])
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(...inputs))
    await thenStep('版が同じでも、その項目が outdated になり、失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(itemsOf(result)).toContainEqual({ name: 'workflow template review', state: 'ok' })
      expect(itemsOf(result)).toContainEqual({ name: ACTIONS_ITEM, state: 'outdated' })
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false })
    })
  })

  it('SHA で固定した pecot の action を呼ぶファイルは、その項目を ok にする', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-18')
    await explains('`workflow_doctor` の、置いたワークフローの pecot の action の確認のテストです。SHA で固定した pecot の action を呼ぶファイルの場合に、その項目を `ok` にすることを確認します。')
    const pinned = givenStepSync('SHA で固定した action を呼ぶファイルがある', () => BUNDLED.replace(/(uses: pecotcraft\/pecot\/actions\/review-finish)@(\S+)/u, (_match, use: string, tag: string) => `${use}@${'a'.repeat(40)} # ${tag}`))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor(READY, { [DESTINATION]: pinned }))
    await thenStep('その項目が ok になっている', () => {
      expect(itemsOf(result)).toContainEqual({ name: ACTIONS_ITEM, state: 'ok' })
    })
  })

  it.for([
    { name: 'App の組', settings: { secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'] }, state: 'ok', app: [{ name: APP_PERMISSIONS, state: 'skipped' }] },
    { name: 'PAT の組', settings: { secrets: ['PECOT_BOARD_SYNC_TOKEN'], variables: ['PECOT_BOARD_SYNC_USE_PAT'] }, state: 'ok', app: [] },
    { name: 'App の変数だけ', settings: { variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'] }, state: 'missing', app: [{ name: APP_PERMISSIONS, state: 'skipped' }] },
  ])('board-sync で $name があると、token の組の項目を $state にする', async (row, context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-19')
    await explains(`\`workflow_doctor\` の、board sync のトークンの設定の確認のテストです。リポジトリに \`${row.name}\` がある場合に、トークンの組の項目を \`${row.state}\` にすることを確認します。`)
    const destination = givenStepSync('置き先のパスがある', () => '.github/workflows/pecot-board-sync.yml')
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
    const bundled = givenStepSync('同梱のワークフローがある', () => readFileSync(path.join(pluginRoot(), 'cli/workflows/pecot-board-sync.yml'), 'utf8'))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('board-sync', row.settings), files: { [destination]: bundled }, config: false }))
    await thenStep('board-sync の項目の一覧が期待どおりになっている', () => {
      expect(itemsOf(result)).toEqual([
        { name: destination, state: 'ok' },
        { name: 'workflow template board-sync', state: 'ok' },
        { name: `${destination} calls the pecot actions, not npx @pecot/workflow-mcp`, state: 'ok' },
        { name: 'variable PECOT_WORKFLOW_APP_CLIENT_ID and secret PECOT_WORKFLOW_APP_PRIVATE_KEY, or variable PECOT_BOARD_SYNC_USE_PAT and secret PECOT_BOARD_SYNC_TOKEN', state: row.state },
        ...row.app,
      ])
    })
  })

  it.for(Object.entries(MANIFEST_PERMISSIONS).map(([name, level]) => ({ name, level })))('github-ops でインストールに $name の権限が無いと、その権限と必要な値を detail に記載する', async ({ name, level }, context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-22')
    await explains(`\`workflow_doctor\` の、App のインストールの権限の確認のテストです。インストールに \`${name}\` の権限が無い場合に、App の権限の項目を \`missing\` にし、\`${name}\` と必要な値を \`detail\` に記載することを確認します。`)
    const permissions = givenStepSync(`${name} を除いたインストールの権限がある`, () => Object.fromEntries(Object.entries(MANIFEST_PERMISSIONS).filter(([each]) => each !== name)))
    const settings = { secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], permissions }
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('github-ops', settings), files: { [GITHUB_OPS_DESTINATION]: BUNDLED_GITHUB_OPS }, config: false }))
    await thenStep('App の権限の項目が missing になり、detail にその権限だけが記載される', () => {
      expect(itemsOf(result)).toContainEqual({ name: APP_PERMISSIONS, state: 'missing' })
      const detail = String(result.structured['detail'])
      expect(detail).toContain(`  ${name}: needs ${level}, not granted`)
      expect(detail.match(/: needs /gu)).toHaveLength(1)
    })
  })

  it('github-ops でインストールを読めなかった理由が届くと、App の権限の項目を skipped にして、理由を warnings に記載する', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-27')
    await explains('`workflow_doctor` の、インストールを読めなかった結果の扱いのテストです。`installation_error` がある場合に、App の権限の項目を `skipped` にし、理由と確認する点を `warnings` に記載することを確認します。')
    const settings = givenStepSync('鍵が登録済みで、インストールを読めなかった理由がある', () => ({ secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'], installationError: 'not found: /repos/acme/demo/installation' }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('github-ops', settings), files: { [GITHUB_OPS_DESTINATION]: BUNDLED_GITHUB_OPS }, config: false }))
    await thenStep('App の権限の項目が skipped になり、warnings に理由が記載される', () => {
      expect(itemsOf(result)).toContainEqual({ name: APP_PERMISSIONS, state: 'skipped' })
      expect(result.structured['warnings']).toEqual([expect.stringContaining('could not read the GitHub App installation permissions: not found: /repos/acme/demo/installation')])
    })
  })

  it('github-ops で一覧が読めず、登録の有無だけが届くと、前の名前の登録と移行の手順を記載する', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-26')
    await verifies(context, 'PW-WORKFLOW-DOCTOR-23')
    await explains('`workflow_doctor` の、ワークフローが式で書いた登録の有無の読み取りのテストです。secret と variable の一覧が読めず、`registered` で前の名前だけが登録済みの場合を扱います。App の鍵の項目を `missing` にし、移行の手順を `detail` に記載することを確認します。')
    const settings = givenStepSync('一覧が読めず、前の名前だけが登録済みの結果がある', () => ({
      secretsComplete: false,
      variablesComplete: false,
      registered: {
        secrets: { PECOT_WORKFLOW_APP_PRIVATE_KEY: false, PECOT_AGENT_APP_PRIVATE_KEY: true, PECOT_BOARD_SYNC_APP_PRIVATE_KEY: false },
        variables: { PECOT_WORKFLOW_APP_CLIENT_ID: false, PECOT_AGENT_APP_CLIENT_ID: true, PECOT_BOARD_SYNC_APP_CLIENT_ID: false },
      },
    }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('github-ops', settings), files: { [GITHUB_OPS_DESTINATION]: BUNDLED_GITHUB_OPS }, config: false }))
    await thenStep('App の鍵の項目が missing になり、登録済みの前の名前だけが detail に記載される', () => {
      expect(itemsOf(result)).toContainEqual({ name: CLIENT_ID_MISSING, state: 'missing' })
      expect(itemsOf(result)).toContainEqual({ name: KEY_MISSING, state: 'missing' })
      const detail = String(result.structured['detail'])
      expect(detail).toContain('variable PECOT_AGENT_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID')
      expect(detail).toContain('secret PECOT_AGENT_APP_PRIVATE_KEY -> PECOT_WORKFLOW_APP_PRIVATE_KEY')
      expect(detail).not.toContain('PECOT_BOARD_SYNC_APP_')
    })
  })

  it('board-sync で PAT の組と前の名前の鍵があると、PAT の名前も前の名前も報告しない', async (context) => {
    await verifies(context, 'PW-WORKFLOW-DOCTOR-24')
    await explains('`workflow_doctor` の、personal access token でボードを同期するリポのテストです。PAT の組で要件を満たす場合に、App の権限の項目と、前の名前の報告を出力しないことを確認します。')
    const settings = givenStepSync('PAT の組と、前の名前の鍵が登録済みの結果がある', () => ({
      secrets: ['PECOT_BOARD_SYNC_TOKEN', 'PECOT_BOARD_SYNC_APP_PRIVATE_KEY'],
      variables: ['PECOT_BOARD_SYNC_USE_PAT', 'PECOT_BOARD_SYNC_APP_CLIENT_ID'],
    }))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
    const bundled = givenStepSync('同梱のワークフローがある', () => readFileSync(path.join(pluginRoot(), 'cli/workflows/pecot-board-sync.yml'), 'utf8'))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('board-sync', settings), files: { '.github/workflows/pecot-board-sync.yml': bundled }, config: false }))
    await thenStep('ready が true で、App の権限の項目と warnings が無い', () => {
      expect(result.isError).toBe(false)
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ name: APP_PERMISSIONS }))
      expect(result.structured['warnings']).toBeUndefined()
    })
  })
})
