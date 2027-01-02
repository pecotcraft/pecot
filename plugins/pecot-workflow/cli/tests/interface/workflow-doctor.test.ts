/**
@module-tag component-integration
*/
// workflow doctor の、.feature の Rule に無い入力の扱いと項目ごとの違いを、MCP のツールをプロセス内で呼んで確かめる。設定は github-ops の workflow-doctor の結果で渡す。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { pluginRoot } from '../../src/version.js'
import { runCommand, runTool } from '../_helpers/command-harness.js'
import type { ToolResult } from '../_helpers/command-harness.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'

testFeature('PW-MCP-WORKFLOW_DOCTOR')

useIsolatedEnvironment()

const DESTINATION = '.github/workflows/pecot-review.yml'
const GITHUB_OPS_DESTINATION = '.github/workflows/pecot-github-ops.yml'
const BOARD_SYNC_DESTINATION = '.github/workflows/pecot-board-sync.yml'
const TOKEN_ITEM = 'secret CLAUDE_CODE_OAUTH_TOKEN or variables PECOT_AGENT_ANTHROPIC_*'
const KEY_ITEM = 'secret PECOT_WORKFLOW_APP_PRIVATE_KEY'
const CLIENT_ID_ITEM = 'variable PECOT_WORKFLOW_APP_CLIENT_ID'
const APP_PERMISSIONS = 'GitHub App installation permissions'
// cli/templates/app/manifest.json の default_permissions と同じ
const MANIFEST_PERMISSIONS: Readonly<Record<string, string>> = { actions_variables: 'read', contents: 'write', issues: 'read', organization_projects: 'write', pull_requests: 'read', secrets: 'read' }

function bundledWorkflow(destination: string): string {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
  return readFileSync(path.join(pluginRoot(), 'cli/workflows', path.basename(destination)), 'utf8')
}

const BUNDLED = bundledWorkflow(DESTINATION)
const OLD = BUNDLED.replace(/^# pecot-workflow-template: review \d+/u, '# pecot-workflow-template: review 0')
const OLD_ACTION = BUNDLED.replaceAll(/@pecot-actions\/v\S+/gu, () => `@${'1'.repeat(40)} # pecot-actions/v3.0.0`)

function releasedFile(destination: string): Readonly<Record<string, unknown>> {
  const [, template, version] = /^# pecot-workflow-template: (\S+) (\d+)/u.exec(bundledWorkflow(destination)) ?? []
  return { path: destination, present: true, template, version: Number(version) }
}

const RELEASED_REVIEW = releasedFile(DESTINATION)
const RELEASED = [DESTINATION, GITHUB_OPS_DESTINATION, BOARD_SYNC_DESTINATION].map(destination => releasedFile(destination))

interface Settings {
  readonly secrets?: readonly string[]
  readonly variables?: readonly string[]
  // false にした一覧は、トークンで読めない一覧があったことを示す
  readonly secretsComplete?: boolean
  readonly variablesComplete?: boolean
  // 既定のブランチのワークフローのファイル
  readonly workflows?: readonly Readonly<Record<string, unknown>>[]
  // ワークフローが式で書いた登録の有無
  readonly registered?: { readonly secrets: Readonly<Record<string, boolean>>, readonly variables: Readonly<Record<string, boolean>> }
  // App のインストールの権限
  readonly permissions?: Readonly<Record<string, string>>
}

function settingsResult(settings: Readonly<Settings>): Readonly<Record<string, unknown>> {
  return {
    secrets: { names: settings.secrets ?? [], complete: settings.secretsComplete ?? true },
    variables: { names: settings.variables ?? [], complete: settings.variablesComplete ?? true },
    workflows: settings.workflows ?? RELEASED,
    ...settings.registered !== undefined && { registered: settings.registered },
    ...settings.permissions !== undefined && { installation: { permissions: settings.permissions } },
  }
}

// github-ops の workflow-doctor が出す PECOT_RESULT の行の JSON
function doctorArguments(name: string, settings: Readonly<Settings> = {}, extra: Readonly<Record<string, unknown>> = {}): Readonly<Record<string, unknown>> {
  return { name, reads: { settings: { ok: true, operation: 'workflow-doctor', result: settingsResult(settings) } }, ...extra }
}

const INSTALLED: Readonly<Record<string, string>> = { [DESTINATION]: BUNDLED }

async function doctor(name: string, settings: Readonly<Settings>, files: Readonly<Record<string, string>> = INSTALLED): Promise<ToolResult> {
  return await runTool({ tool: 'workflow_doctor', arguments: doctorArguments(name, settings), files, config: false })
}

function itemsOf(result: Readonly<ToolResult>): unknown {
  return result.structured['items']
}

function detailOf(result: Readonly<ToolResult>): string {
  return String(result.structured['detail'])
}

const READY: Settings = { secrets: ['CLAUDE_CODE_OAUTH_TOKEN'] }
const APP_KEYS = { secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY'], variables: ['PECOT_WORKFLOW_APP_CLIENT_ID'] }

describe('workflow_doctor', () => {
  it('確かめた項目を name と state の組で items に入れ、同じ順の行で標準出力に出す', async () => {
    await explains('`workflow_doctor` を、ファイルと設定がそろった状態で呼び出した場合のテストです。確認した項目が `name` と `state` の組として `items` に格納され、標準出力に同じ順の行として表示されることを確認します。')
    const input = givenStepSync<Parameters<typeof runCommand>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), files: INSTALLED, config: false }))
    const structured = await whenStep('workflow_doctor を呼び、構造化した結果を読む', () => runTool(input))
    const printed = await whenStep('workflow_doctor を呼び、標準出力を読む', () => runCommand(input))
    await thenStep('項目が name と state の組と、状態と名前の行で返る', () => {
      expect(structured.structured).toMatchObject({ repository: 'acme/demo', ready: true })
      expect(itemsOf(structured)).toEqual([
        { name: DESTINATION, state: 'ok' },
        { name: 'workflow template review', state: 'ok' },
        { name: TOKEN_ITEM, state: 'ok' },
      ])
      expect(printed.code).toBe(0)
      expect(printed.stdout).toBe([`ok: ${DESTINATION}`, 'ok: workflow template review', `ok: ${TOKEN_ITEM}`, ''].join('\n'))
    })
  })

  it('リポのサブディレクトリを directory に渡すと、リポのルートのファイルを見る', async () => {
    await explains('リポジトリのサブディレクトリを `directory` に指定した場合のテストです。リポジトリのルートの `pecot-review.yml` を読み、作成ではなくマージを案内することを確認します。')
    const settings = givenStepSync<Settings>('既定のブランチのファイルの不足を示す結果がある', () => ({ ...READY, workflows: [{ path: DESTINATION, present: false }] }))
    const result = await whenStep('サブディレクトリを渡して workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: doctorArguments('review', settings, { directory: 'sub' }), files: { ...INSTALLED, 'sub/.keep': '' }, config: false }))
    await thenStep('ルートのファイルのマージが案内される', () => {
      expect(detailOf(result)).toContain(`the working tree has ${DESTINATION} of the current version; merge it into the default branch`)
    })
  })

  it('名前がワークフローの一覧に存在しないと、一覧の名前を detail に含めて invalid-input の失敗を返す', async () => {
    await explains('存在しないワークフローの名前（`deploy`）を指定した場合のテストです。`invalid-input` の失敗が返り、`detail` に不明なワークフローの名前と、指定できる名前の一覧が含まれることを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: { name: 'deploy' }, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('一覧の名前を detail に含む invalid-input の失敗が返る', () => {
      expect(result.structured).toMatchObject({ kind: 'invalid-input' })
      expect(detailOf(result)).toContain('unknown workflow template: deploy')
      expect(detailOf(result)).toContain('available: board-sync, review, handoff, github-ops')
    })
  })

  it('reads.settings が workflow-doctor の結果の形でないと、invalid-input の失敗を返す', async () => {
    await explains('`workflow_doctor` の `reads.settings` のテストです。github-ops の workflow-doctor の結果と異なる形を渡した場合に、`invalid-input` の失敗を返すことを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings: { secrets: ['CLAUDE_CODE_OAUTH_TOKEN'] } } }, files: INSTALLED, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('invalid-input の失敗が返る', () => {
      expect(result.structured).toEqual({ kind: 'invalid-input', detail: 'reads.settings is not the result of the workflow-doctor operation of github-ops\n  pass the JSON of its PECOT_RESULT line, or its result' })
    })
  })

  it.for<{ readonly name: string, readonly repository: Pick<Parameters<typeof runTool>[0], 'remote' | 'remoteUrl'> }>([
    { name: 'git remote からリポジトリを特定できない', repository: { remoteUrl: '/srv/git/demo.git' } },
    { name: 'Git リポジトリの外の', repository: { remote: false } },
  ])('$name ディレクトリだと、git-unresolved の失敗を返す', async (row) => {
    await explains(`\`workflow_doctor\` の対象のリポジトリの判定のテストです。${row.name}ディレクトリで呼び出した場合に、\`git-unresolved\` の失敗が返ることを確認します。`)
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_doctor に渡す入力がある', () => ({ tool: 'workflow_doctor', arguments: doctorArguments('review', READY), ...row.repository, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('git-unresolved の失敗が返る', () => {
      expect(result.structured).toMatchObject({ kind: 'git-unresolved' })
    })
  })

  it('結果の result だけを渡しても、secret と variable の名前を読む', async () => {
    await explains('`workflow_doctor` の `reads.settings` のテストです。`PECOT_RESULT` の行の `result` だけを渡した場合も、内容を読んで `ready` を `true` にすることを確認します。')
    const settings = givenStepSync('result だけの結果がある', () => settingsResult(READY))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings } }, files: INSTALLED, config: false }))
    await thenStep('ready が true になる', () => {
      expect(result.structured).toMatchObject({ ready: true })
    })
  })

  it('失敗した結果を渡すと、項目を skipped にし、失敗の理由と読み取りの方法を返す', async () => {
    await explains('`workflow_doctor` の `reads.settings` のテストです。github-ops の workflow-doctor の失敗の結果を渡した場合に、項目を `skipped` にし、失敗の理由と読み取りの方法を `detail` に記載することを確認します。')
    const settings = givenStepSync('失敗した workflow-doctor の結果がある', () => ({ ok: false, operation: 'workflow-doctor', error: { kind: 'github-auth', message: 'Bad credentials' } }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool({ tool: 'workflow_doctor', arguments: { name: 'review', reads: { settings } }, files: INSTALLED, config: false }))
    await thenStep('項目が skipped になり、理由と読み取りの方法が返る', () => {
      expect(result.structured).toMatchObject({ kind: 'not-ready', ready: false })
      expect(itemsOf(result)).toEqual([{ name: DESTINATION, state: 'skipped' }, { name: TOKEN_ITEM, state: 'skipped' }])
      expect(detailOf(result)).toContain('the workflow-doctor operation of github-ops failed: Bad credentials')
      expect(detailOf(result)).toContain('start pecot-github-ops.yml with actions_run_trigger')
    })
  })

  it.for([
    { name: 'secret の一覧の一部', settings: { secretsComplete: false }, item: TOKEN_ITEM },
    { name: 'ワークフローのファイルの項目', settings: { ...READY, workflows: [] }, item: DESTINATION },
  ])('結果に $name が無いと、項目を skipped にし、pecot-github-ops.yml の更新を案内する', async (row) => {
    await explains(`\`workflow_doctor\` の \`reads.settings\` のテストです。結果に${row.name}が無い場合に、\`${row.item}\` を \`skipped\` にし、\`pecot-github-ops.yml\` の更新を案内することを確認します。`)
    const settings = givenStepSync<Settings>(`${row.name}の無い結果がある`, () => row.settings)
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('review', settings))
    await thenStep('項目が skipped になり、更新が案内される', () => {
      expect(result.structured).toMatchObject({ kind: 'not-ready', ready: false })
      expect(itemsOf(result)).toContainEqual({ name: row.item, state: 'skipped' })
      expect(detailOf(result)).toContain('update it: call workflow_install with name: "github-ops", force: true, then merge it into the default branch')
    })
  })

  it('一覧が読めず、登録の有無だけが届いても、前の名前だけの登録を判定する', async () => {
    await explains('`workflow_doctor` の、ワークフローが式で書いた登録の有無の読み取りのテストです。一覧が読めず、`registered` で前の名前だけが登録済みの場合を扱います。App の鍵の項目を `missing` にし、登録済みの前の名前だけを `detail` に記載することを確認します。')
    const settings = givenStepSync<Settings>('一覧が読めず、前の名前だけが登録済みの結果がある', () => ({
      secretsComplete: false,
      variablesComplete: false,
      registered: {
        secrets: { PECOT_WORKFLOW_APP_PRIVATE_KEY: false, PECOT_AGENT_APP_PRIVATE_KEY: true, PECOT_BOARD_SYNC_APP_PRIVATE_KEY: false },
        variables: { PECOT_WORKFLOW_APP_CLIENT_ID: false, PECOT_AGENT_APP_CLIENT_ID: true, PECOT_BOARD_SYNC_APP_CLIENT_ID: false },
      },
    }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('github-ops', settings))
    await thenStep('App の鍵の項目が missing になり、登録済みの前の名前だけが detail に記載される', () => {
      expect(itemsOf(result)).toContainEqual({ name: CLIENT_ID_ITEM, state: 'missing' })
      expect(itemsOf(result)).toContainEqual({ name: KEY_ITEM, state: 'missing' })
      expect(detailOf(result)).toContain('variable PECOT_AGENT_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID')
      expect(detailOf(result)).not.toContain('PECOT_BOARD_SYNC_APP_')
    })
  })

  it.for([
    { name: '既定のブランチのファイルに版の記載が無い', released: { path: DESTINATION, present: true }, working: OLD, step: 'update it: call workflow_install with name: "review", force: true' },
    { name: '作業中のブランチのファイルは更新済みで、既定のブランチのファイルが古い', released: { path: DESTINATION, present: true, template: 'review', version: 0 }, working: BUNDLED, step: `the working tree has ${DESTINATION} of the current version; merge it into the default branch` },
    { name: 'action の版だけが古い', released: RELEASED_REVIEW, working: OLD_ACTION, step: `${DESTINATION} calls the pecot actions of version 3.0.0, which is older than the version of the plugin\n  update it: call workflow_install with name: "review", force: true` },
  ])('$name と、版の項目を outdated にし、次の手順を返す', async (row) => {
    await explains(`\`workflow_doctor\` の、ワークフローのファイルの版の判定のテストです。${row.name}場合に、版の項目を \`outdated\` にし、作業中のブランチのファイルに合う手順を返すことを確認します。`)
    const settings = givenStepSync<Settings>(row.name, () => ({ ...READY, workflows: [row.released] }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('review', settings, { [DESTINATION]: row.working }))
    await thenStep('版の項目が outdated になり、手順が返る', () => {
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing', ready: false })
      expect(itemsOf(result)).toContainEqual({ name: 'workflow template review', state: 'outdated' })
      expect(detailOf(result)).toContain(row.step)
    })
  })

  it('既定のブランチにファイルが無く、作業中のブランチのファイルが古いと、更新してからのマージを案内する', async () => {
    await explains('`workflow_doctor` の、ワークフローのファイルの導入の案内のテストです。作業中のブランチのファイルが古い場合に、そのままマージせずに、更新してからマージするように案内することを確認します。')
    const settings = givenStepSync<Settings>('既定のブランチのファイルの不足を示す結果がある', () => ({ ...READY, workflows: [{ path: DESTINATION, present: false }] }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('review', settings, { [DESTINATION]: OLD }))
    await thenStep('更新とマージが案内される', () => {
      expect(detailOf(result)).toContain('update it: call workflow_install with name: "review", force: true, then merge it into the default branch')
    })
  })

  it('設定を読み取っておらず、対象のファイルも github-ops のファイルも無いと、両方の作成を案内する', async () => {
    await explains('`workflow_doctor` の、ワークフローのファイルの導入の案内のテストです。設定を読み取っておらず、作業中のブランチに 2 つのファイルが無い場合に、両方の作成を案内することを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('ファイルの無いリポジトリがある', () => ({ tool: 'workflow_doctor', arguments: { name: 'review' }, files: {}, config: false }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => runTool(input))
    await thenStep('2 つのファイルの作成が案内される', () => {
      expect(detailOf(result)).toContain('call workflow_install with name: "review"')
      expect(detailOf(result)).toContain('call workflow_install with name: "github-ops"')
    })
  })

  it.for(Object.entries(MANIFEST_PERMISSIONS).map(([name, level]) => ({ name, level })))('github-ops でインストールに $name の権限が無いと、その権限と必要な値を detail に記載する', async ({ name, level }) => {
    await explains(`\`workflow_doctor\` の、App のインストールの権限の確認のテストです。インストールに \`${name}\` の権限が無い場合に、App の権限の項目を \`missing\` にし、\`${name}\` と必要な値を \`detail\` に記載することを確認します。`)
    const permissions = givenStepSync(`${name} を除いたインストールの権限がある`, () => Object.fromEntries(Object.entries(MANIFEST_PERMISSIONS).filter(([each]) => each !== name)))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('github-ops', { ...APP_KEYS, permissions }))
    await thenStep('App の権限の項目が missing になり、detail にその権限だけが記載される', () => {
      expect(itemsOf(result)).toContainEqual({ name: APP_PERMISSIONS, state: 'missing' })
      expect(detailOf(result)).toContain(`  ${name}: needs ${level}, not granted`)
      expect(detailOf(result).match(/: needs /gu)).toHaveLength(1)
    })
  })

  it('board-sync で App の鍵が PECOT_BOARD_SYNC_APP_* だけで登録されていると、移行の手順を返す', async () => {
    await explains('`workflow_doctor` の、前の名前の App の鍵の確認のテストです。`PECOT_BOARD_SYNC_APP_*` だけが登録済みの場合に、移行先の名前を `detail` に記載することを確認します。')
    const settings = givenStepSync<Settings>('前の名前だけが登録済みの結果がある', () => ({ secrets: ['PECOT_BOARD_SYNC_APP_PRIVATE_KEY'], variables: ['PECOT_BOARD_SYNC_APP_CLIENT_ID'] }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('board-sync', settings))
    await thenStep('前の名前と移行先の名前が返る', () => {
      expect(result.structured).toMatchObject({ kind: 'repo-setting-missing' })
      expect(detailOf(result)).toContain('variable PECOT_BOARD_SYNC_APP_CLIENT_ID -> PECOT_WORKFLOW_APP_CLIENT_ID')
      expect(detailOf(result)).toContain('secret PECOT_BOARD_SYNC_APP_PRIVATE_KEY -> PECOT_WORKFLOW_APP_PRIVATE_KEY')
    })
  })

  it('App の Client ID だけが無く、前の名前の鍵があると、Client ID の登録と、前の名前の鍵の削除を案内する', async () => {
    await explains('`workflow_doctor` の、App の鍵の片方だけの登録のテストです。秘密鍵と前の名前の鍵が登録済みの場合に、`app_create` ではなく、設定画面の Client ID の登録と、前の名前の鍵の削除を案内することを確認します。')
    const settings = givenStepSync<Settings>('秘密鍵と前の名前の鍵が登録済みの結果がある', () => ({ secrets: ['PECOT_WORKFLOW_APP_PRIVATE_KEY', 'PECOT_AGENT_APP_PRIVATE_KEY'], variables: ['PECOT_AGENT_APP_CLIENT_ID'] }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('github-ops', settings))
    await thenStep('Client ID の登録と、前の名前の鍵の削除が案内される', () => {
      expect(detailOf(result)).toContain('open the settings page of the GitHub App, copy the Client ID, and register it as variable PECOT_WORKFLOW_APP_CLIENT_ID')
      expect(detailOf(result)).toContain('after checking that no other repository uses them, delete them')
      expect(detailOf(result)).not.toContain('app_create')
    })
  })

  it('board-sync で PAT の組と前の名前の鍵があると、PAT の項目だけを返し、前の名前を報告しない', async () => {
    await explains('`workflow_doctor` の、personal access token でボードを同期するリポのテストです。PAT の組が登録済みの場合に、App の権限の項目と、前の名前の報告を出力しないことを確認します。')
    const settings = givenStepSync<Settings>('PAT の組と、前の名前の鍵が登録済みの結果がある', () => ({
      secrets: ['PECOT_BOARD_SYNC_TOKEN', 'PECOT_BOARD_SYNC_APP_PRIVATE_KEY'],
      variables: ['PECOT_BOARD_SYNC_USE_PAT', 'PECOT_BOARD_SYNC_APP_CLIENT_ID'],
    }))
    const result = await whenStep('workflow_doctor を呼ぶ', () => doctor('board-sync', settings))
    await thenStep('ready が true で、App の権限の項目と warnings が無い', () => {
      expect(result.structured).toMatchObject({ ready: true })
      expect(itemsOf(result)).not.toContainEqual(expect.objectContaining({ name: APP_PERMISSIONS }))
      expect(result.structured['warnings']).toBeUndefined()
    })
  })
})
