// workflow install の振る舞い（PW-WORKFLOW-INSTALL-*）を、MCP のツールをプロセス内で呼んで確かめる。タグの commit は get_commit の結果で渡す。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { pluginRoot } from '../../src/version.js'
import { runCommand, runTool } from '../_helpers/command-harness.js'
import type { ToolResult } from '../_helpers/command-harness.js'
import { givenStepSync, thenStep, whenStep, whenStepSync } from '../_helpers/step.js'
import { verifies } from '../_helpers/verifies.js'
import { explains } from '../_helpers/explains.js'

useIsolatedEnvironment()

const DESTINATION = '.github/workflows/pecot-review.yml'
const TEMPLATE_FILE = path.join(pluginRoot(), 'cli/workflows/pecot-review.yml')
// eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
const BUNDLED = readFileSync(TEMPLATE_FILE, 'utf8')
// ワークフローの pecot の action のタグ。どのワークフローも libs/actions/package.json の同じ版を指す
const TAG = /@(pecot-actions\/v\S+)$/mu.exec(BUNDLED)?.[1] ?? ''
const TAG_SHA = 'c0ffee'.padEnd(40, '0')
// get_commit（owner pecotcraft、repo pecot、sha はタグ）の結果
const COMMIT_READ = { sha: TAG_SHA, html_url: `https://github.com/pecotcraft/pecot/commit/${TAG_SHA}`, commit: { message: 'chore(release): publish' } }
const READS = { commit: COMMIT_READ }

function pinned(text: string): string {
  return text.replaceAll(`@${TAG}\n`, () => `@${TAG_SHA} # ${TAG}\n`)
}

const PINNED = pinned(BUNDLED)
const BUNDLED_VERSION = Number(/^# pecot-workflow-template: review (\d+)/mu.exec(BUNDLED)?.[1])
const OLD = BUNDLED.replace(/^# pecot-workflow-template: review \d+/u, '# pecot-workflow-template: review 0')
const USER_LINE = '      - run: pnpm install --frozen-lockfile'
const WITH_USER_LINE = BUNDLED.replace('      # pecot-review:prepare:end', () => `${USER_LINE}\n      # pecot-review:prepare:end`)
const NO_FILES: Readonly<Record<string, string>> = {}

async function install(argumentsOfTool: Readonly<Record<string, unknown>>, files = NO_FILES): Promise<ToolResult> {
  return await runTool({ tool: 'workflow_install', arguments: { name: 'review', reads: READS, ...argumentsOfTool }, files, config: false })
}

describe('workflow_install', () => {
  it('置き先にファイルが存在しないとき呼ぶと、ワークフローを書き出し、written を true にする', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-01')
    await explains('pecot-actions のワークフローの書き出し（`workflow_install`）のテストです。置き先にファイルが存在しない場合に、ワークフローを書き出して `written` が `true` になることを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({}))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('ワークフローが書き出され、written が true になっている', () => {
      expect(result.isError).toBe(false)
      expect(result.read(DESTINATION)).toBe(PINNED)
      expect(result.structured).toMatchObject({ written: true })
    })
  })

  it('ワークフローを書き出すと、置き先を path に、同梱のワークフローの版を version に入れる', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-02')
    await explains('ワークフローを書き出した場合の、結果の項目のテストです。置き先が `path` に、同梱のワークフローの版が `version` に格納されることを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({}))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('置き先が path に、同梱のワークフローの版が version に入っている', () => {
      expect(result.structured).toMatchObject({ path: DESTINATION, version: BUNDLED_VERSION })
    })
  })

  it('置き先にファイルのあるとき force を付けずに呼ぶと、何も書かずに already-exists の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-04')
    await explains('置き先にファイルが存在する状態で、`force` を指定せずに呼び出した場合のテストです。ファイルを書き換えず、`already-exists` の失敗が返ることを確認します。')
    const inputs = givenStepSync<Parameters<typeof install>>('workflow_install に渡す入力がある', () => [{}, { [DESTINATION]: OLD }])
    const result = await whenStep('workflow_install を呼ぶ', () => install(...inputs))
    await thenStep('何も書かれず、already-exists の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.read(DESTINATION)).toBe(OLD)
      expect(result.structured).toMatchObject({ kind: 'already-exists' })
      expect(result.structured['detail']).toContain(`${DESTINATION} already exists`)
    })
  })

  it('force を付けて呼ぶと、既にあるファイルを同梱のワークフローで上書きし、written を true にする', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-05')
    await explains('`force` を指定して呼び出した場合のテストです。既存のファイルが同梱のワークフローで上書きされ、`written` が `true` になることを確認します。')
    const inputs = givenStepSync<Parameters<typeof install>>('workflow_install に渡す入力がある', () => [{ force: true }, { [DESTINATION]: OLD }])
    const result = await whenStep('workflow_install を呼ぶ', () => install(...inputs))
    await thenStep('既にあるファイルが同梱のワークフローで上書きされ、written が true となっている', () => {
      expect(result.isError).toBe(false)
      expect(result.read(DESTINATION)).toBe(PINNED)
      expect(result.structured).toMatchObject({ written: true })
    })
  })

  it('force で、利用者の追加した行が印の間にあると、削除される行を removedLines と warnings に含める', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-06')
    await explains('`force` を指定し、マーカーの間に利用者が追加した行を含む場合のテストです。削除される行が `removedLines` と `warnings` に含まれることを確認します。')
    const inputs = givenStepSync<Parameters<typeof install>>('workflow_install に渡す入力がある', () => [{ force: true }, { [DESTINATION]: WITH_USER_LINE }])
    const result = await whenStep('workflow_install を呼ぶ', () => install(...inputs))
    await thenStep('上書きされ、削除される行が removedLines と warnings に含まれる', () => {
      expect(result.isError).toBe(false)
      expect(result.read(DESTINATION)).toBe(PINNED)
      expect(result.structured).toMatchObject({ removedLines: [USER_LINE], warnings: [`these lines between the markers will be removed:\n  ${USER_LINE}`] })
    })
  })

  it('check を付けて呼び、版が同梱のワークフローと同じなら、何も書かずに upToDate を true にして成功を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-07')
    await explains('`check` を指定して呼び出し、版が同梱のワークフローと同じ場合のテストです。ファイルを書き換えず、`upToDate` が `true` になって成功の結果が返ることを確認します。')
    const inputs = givenStepSync<Parameters<typeof install>>('workflow_install に渡す入力がある', () => [{ check: true }, { [DESTINATION]: WITH_USER_LINE }])
    const result = await whenStep('workflow_install を呼ぶ', () => install(...inputs))
    await thenStep('何も書かれず、upToDate が true で成功が返る', () => {
      expect(result.isError).toBe(false)
      expect(result.read(DESTINATION)).toBe(WITH_USER_LINE)
      expect(result.structured).toMatchObject({ written: false, upToDate: true })
    })
  })

  it.for([
    { name: '版が古い', installed: OLD, line: 'workflow template review is outdated', call: 'workflow_install with name: "review", force: true' },
    { name: '版の印が無い', installed: 'name: pecot-review\n', line: 'outdated (installed unknown, bundled', call: 'workflow_install with name: "review", force: true' },
    { name: 'ファイルが存在しない', installed: undefined, line: `${DESTINATION} is missing`, call: 'workflow_install with name: "review"' },
  ])('check で $name とき、更新の呼び方を detail に含めて not-ready の失敗を返す', async (row, context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-08')
    await explains('`check` を指定して呼び出した場合のテストです。更新の要る 3 つの状態（古い版・版の印なし・ファイルなし）で、ファイルは書き換えず、更新の呼び出し方を含む `detail` と `not-ready` の失敗を返すことを確認します。')
    const inputs = givenStepSync<Parameters<typeof install>>('workflow_install に渡す入力がある', () => [{ check: true }, row.installed === undefined ? NO_FILES : { [DESTINATION]: row.installed }])
    const result = await whenStep('workflow_install を呼ぶ', () => install(...inputs))
    await thenStep('更新の呼び方を detail に含む not-ready の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'not-ready', path: DESTINATION, written: false, upToDate: false })
      expect(result.structured['detail']).toContain(row.line)
      expect(result.structured['detail']).toContain(row.call)
      expect(result.read(DESTINATION)).toBe(row.installed)
    })
  })

  it('名前がワークフローの一覧に存在しないと、一覧の名前を detail に含めて invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-09')
    await explains('存在しないワークフローの名前（`deploy`）を指定した場合のテストです。`invalid-input` の失敗が返り、`detail` に不明なワークフローであることと、指定できる名前の一覧が含まれることを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({ name: 'deploy' }))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('一覧の名前を detail に含む invalid-input の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'invalid-input' })
      expect(result.structured['detail']).toContain('unknown workflow template: deploy')
      expect(result.structured['detail']).toContain('available: board-sync, review, handoff, github-ops')
    })
  })

  it('name に handoff を渡すと、同梱の pecot-handoff.yml を .github/workflows/pecot-handoff.yml に書き出す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-01')
    await explains('`name` に `handoff` を指定した場合のテストです。同梱の pecot-handoff.yml が `.github/workflows/pecot-handoff.yml` に書き出され、結果に版が含まれることを確認します。')
    const handoffFile = givenStepSync('pecot-handoff.yml のパスがある', () => path.join(pluginRoot(), 'cli/workflows/pecot-handoff.yml'))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
    const bundledHandoff = givenStepSync('同梱の pecot-handoff.yml がある', () => readFileSync(handoffFile, 'utf8'))
    const result = await whenStep('workflow_install を呼ぶ', () => install({ name: 'handoff' }))
    await thenStep('pecot-handoff.yml のファイルと version が書き出されている', () => {
      expect(result.isError).toBe(false)
      expect(result.read('.github/workflows/pecot-handoff.yml')).toBe(bundledHandoff)
      expect(result.structured).toMatchObject({ written: true, path: '.github/workflows/pecot-handoff.yml', version: 9 })
    })
  })

  it('check と force を一緒に渡すと、何も書かずに invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-10')
    await explains('`check` と `force` を同時に指定した場合のテストです。ファイルを書き出さず、`invalid-input` の失敗が返ることを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({ check: true, force: true }))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('何も書かれず、invalid-input の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'invalid-input', detail: 'check cannot be used with force' })
      expect(result.read(DESTINATION)).toBeUndefined()
    })
  })

  it('リポのサブディレクトリを directory に渡すと、リポのルートからの置き先に書き出す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-11')
    await explains('リポジトリのサブディレクトリを `directory` に指定した場合のテストです。リポジトリのルートを基準にした置き先へ書き出し、サブディレクトリの下には書き出さないことを確認します。')
    const inputs = givenStepSync<Parameters<typeof install>>('workflow_install に渡す入力がある', () => [{ directory: 'sub' }, { 'sub/.keep': '' }])
    const result = await whenStep('workflow_install を呼ぶ', () => install(...inputs))
    await thenStep('リポのルートに書き出され、サブディレクトリには書かれていない', () => {
      expect(result.isError).toBe(false)
      expect(result.read(DESTINATION)).toBe(PINNED)
      expect(result.read(`sub/${DESTINATION}`)).toBeUndefined()
    })
  })

  it('directory が Git リポジトリの外なら、何も書かずに git-unresolved の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-12')
    await explains('`directory` が Git リポジトリの外の場合のテストです。ファイルを書き出さず、`git-unresolved` の失敗が返ることを確認します。')
    const input = givenStepSync<Parameters<typeof runTool>[0]>('workflow_install に渡す入力がある', () => ({ tool: 'workflow_install', arguments: { name: 'review', reads: READS }, remote: false, config: false }))
    const result = await whenStep('workflow_install を呼ぶ', () => runTool(input))
    await thenStep('何も書かれず、git-unresolved の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'git-unresolved' })
      expect(result.read(DESTINATION)).toBeUndefined()
    })
  })

  it('ワークフローが pecot の action をタグで指すと、タグの commit の SHA に直し、タグをコメントに残して書き出す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-15')
    await explains('ワークフローの中で pecot の action をタグで指す行のテストです。書き出したファイルでは、タグが commit の SHA に置き換わり、元のタグがコメントとして残ることを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('ワークフローが pecot の action をタグで指している', () => ({}))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    const written = whenStepSync('書き出したファイルを読む', () => result.read(DESTINATION) ?? '')
    await thenStep('action のタグが SHA とコメントに替わっている', () => {
      expect(written).toContain(`uses: pecotcraft/pecot/actions/review-finish@${TAG_SHA} # ${TAG}\n`)
      expect(written).not.toMatch(/@pecot-actions\/v\S+$/mu)
    })
  })

  it('reads.commit が無いと、何も書かずに get_commit を案内して invalid-input の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-17')
    await explains('`reads.commit` を省略して、pecot の action を使うワークフローを書き出そうとした場合のテストです。ファイルを書き出さず、タグを読む `get_commit` を案内する `invalid-input` の失敗を返すことを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({ reads: {} }))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('何も書かれず、get_commit を案内する invalid-input の失敗が返る', () => {
      expect(result.structured).toEqual({ kind: 'invalid-input', detail: `read the commit of tag ${TAG} with get_commit (owner pecotcraft, repo pecot, sha ${TAG}) and pass its result as reads.commit` })
      expect(result.read(DESTINATION)).toBeUndefined()
    })
  })

  it('reads.commit が get_commit の結果の形でないと、何も書かずに github-mcp-shape の失敗を返す', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-18')
    await explains('`reads.commit` の `sha` が 40 桁の 16 進数でない場合のテストです。ファイルを書き出さず、`github-mcp-shape` の失敗を返すことを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({ reads: { commit: { sha: 'pecot-actions' } } }))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('何も書かれず、github-mcp-shape の失敗が返る', () => {
      expect(result).toMatchObject({ isError: true, structured: { kind: 'github-mcp-shape' } })
      expect(result.read(DESTINATION)).toBeUndefined()
    })
  })

  it.for([
    { name: '置いたファイルの版を確かめる', installed: PINNED, argumentsOfTool: { check: true } },
    { name: 'pecot の action を使わないワークフローを書き出す', installed: undefined, argumentsOfTool: { name: 'handoff' } },
  ])('$name ときは、reads.commit が無くても成功を返す', async ({ installed, argumentsOfTool }, context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-17')
    await explains('`reads.commit` を省略した場合のテストです。`check` と、pecot の action をタグで指さないワークフローでは、commit を使わずに成功を返すことを確認します。')
    const inputs = givenStepSync<Parameters<typeof install>>('workflow_install に渡す入力がある', () => [{ reads: undefined, ...argumentsOfTool }, installed === undefined ? NO_FILES : { [DESTINATION]: installed }])
    const result = await whenStep('workflow_install を呼ぶ', () => install(...inputs))
    await thenStep('reads.commit が無くても成功が返る', () => {
      expect(result.isError).toBe(false)
    })
  })

  it('board-sync を書き出すと、.github/workflows/pecot-board-sync.yml に置く', async (context) => {
    await verifies(context, 'PW-WORKFLOW-INSTALL-01')
    await explains('pecot-board-sync.yml を書き出した場合のテストです。同梱のワークフローを、タグを SHA に直して `.github/workflows/pecot-board-sync.yml` に書き出すことを確認します。')
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同梱のワークフローのパス
    const bundled = givenStepSync('同梱のワークフローがある', () => readFileSync(path.join(pluginRoot(), 'cli/workflows/pecot-board-sync.yml'), 'utf8'))
    const result = await whenStep('workflow_install を呼ぶ', () => runCommand({ tool: 'workflow_install', arguments: { name: 'board-sync', reads: READS }, config: false }))
    await thenStep('終了コードが 0 で、pecot-board-sync.yml が置かれている', () => {
      expect(result.code).toBe(0)
      expect(result.read('.github/workflows/pecot-board-sync.yml')).toBe(pinned(bundled))
    })
  })
})
