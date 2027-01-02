/**
@module-tag component
*/
// workflow_install のコマンドだけを、ファイルの読み書きと git をテストダブルに替えて確かめる。結果の値と、エージェントに返す文を見る
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { registerToolHints } from '@pecot/workflow-core/commands-shared/command-hint.js'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { tool } from '../workflow-install.js'
import { capture } from './support.js'

testFeature('PW-MCP-WORKFLOW_INSTALL')

const doubles = vi.hoisted(() => ({
  readBundledWorkflow: vi.fn<() => string>(),
  readInstalledWorkflow: vi.fn<() => string | undefined>(),
  writeWorkflow: vi.fn<(root: string, template: unknown, content: string) => void>(),
}))

vi.mock('../../infra/workflow-file.js', () => doubles)
vi.mock('@pecot/workflow-core/infra/git.js', () => ({ gitToplevel: () => '/repo' }))

registerToolHints([tool])

type Fields = Readonly<Record<string, unknown>>

const SHA = 'c0ffee'.padEnd(40, '0')
const READS = { commit: { sha: SHA, html_url: `https://github.com/pecotcraft/pecot/commit/${SHA}`, commit: { message: 'chore(release): publish' } } }

function workflow(version: string, action: string, field = ''): string {
  return `${version}
on: push
jobs:
  sync:
    runs-on: ubuntu-latest
    steps:
      # pecot-board-sync:prepare:begin
${field}      # pecot-board-sync:prepare:end
      - uses: pecotcraft/pecot/actions/board-sync@${action}
`
}

const MARKER = '# pecot-workflow-template: board-sync 6'
const BUNDLED = workflow(MARKER, 'pecot-actions/v4.0.1')
const PINNED = workflow(MARKER, `${SHA} # pecot-actions/v4.0.1`)
const USER_LINE = '      - run: pnpm install\n'

interface Observed {
  readonly code: number
  readonly kinds: readonly string[]
  readonly data: Fields
  readonly text: string
}

async function call(arguments_: Fields): Promise<Observed> {
  const kinds: string[] = []
  let data: Fields = {}
  const io = capture({ attach: false })
  const code = await tool.parse({ name: 'board-sync', ...arguments_ }).run({
    ...io,
    failureKind: (kind) => {
      kinds.push(kind)
    },
    data: (fields) => {
      data = { ...data, ...fields }
    },
  })
  return { code, kinds, data, text: [...io.out, ...io.err].join('') }
}

beforeEach(() => {
  vi.resetAllMocks()
  doubles.readBundledWorkflow.mockReturnValue(BUNDLED)
})

describe('workflow_install の確認', () => {
  it.for([
    { name: '版の番号が古いファイル', installed: workflow('# pecot-workflow-template: board-sync 5', 'pecot-actions/v4.0.1'), reason: 'is outdated (installed 5, bundled 6)' },
    { name: '版の記載の無いファイル', installed: workflow('# my workflow', 'pecot-actions/v4.0.1'), reason: 'is outdated (installed unknown, bundled 6)' },
    { name: '前のパスで 5.0.0 の action を指定したファイル', installed: workflow(MARKER, 'pecot-actions/v5.0.0'), reason: 'calls the pecot actions at a path that version 5.0.0 does not have' },
    { name: 'action だけが古いファイル', installed: workflow(MARKER, 'pecot-actions/v3.0.0'), reason: 'are outdated (installed 3.0.0, bundled 4.0.1)' },
  ])('$name があると、古い版と同梱の版を示して、更新の方法を案内する', async ({ name, installed, reason }) => {
    await explains(`更新が必要な場合の案内のテストです。「${name}」を確認すると、配置済みの版と同梱の版を文に示すことを確認します。`)
    givenStepSync(`${name}がある`, () => doubles.readInstalledWorkflow.mockReturnValue(installed))
    const observed = await whenStep('更新が必要かを確認する', async () => await call({ check: true }))
    thenStepSync('版と、force を指定する案内を返す', () => {
      expect(observed).toMatchObject({ kinds: ['not-ready'], data: { written: false, upToDate: false } })
      expect(observed.text).toContain(reason)
      expect(observed.text).toContain('force')
      expect(doubles.writeWorkflow).not.toHaveBeenCalled()
    })
  })

  it('ファイルが存在しないと、force を指定せずに作成する方法を案内する', async () => {
    await explains('ワークフローを配置していない場合の案内のテストです。ファイルが存在しないことを示し、`force` を指定しない呼び出しを案内することを確認します。')
    givenStepSync('ファイルが存在しない', () => doubles.readInstalledWorkflow.mockReturnValue(undefined))
    const observed = await whenStep('更新が必要かを確認する', async () => await call({ check: true }))
    thenStepSync('ファイルが無いことと、force の無い案内を返す', () => {
      expect(observed).toMatchObject({ kinds: ['not-ready'], data: { upToDate: false } })
      expect(observed.data).not.toHaveProperty('installedVersion')
      expect(observed.text).toContain('.github/workflows/pecot-board-sync.yml is missing')
      expect(observed.text).not.toContain('force')
    })
  })

  it('同梱と同じ版のファイルがあると、終了コード 0 で最新と返す', async () => {
    await explains('更新が必要でない場合のテストです。同梱と同じ版のファイルを確認すると、`upToDate` が `true` になることを確認します。')
    givenStepSync('同梱と同じ版のファイルがある', () => doubles.readInstalledWorkflow.mockReturnValue(PINNED))
    const observed = await whenStep('更新が必要かを確認する', async () => await call({ check: true }))
    thenStepSync('最新と返す', () => {
      expect(observed).toMatchObject({ code: 0, kinds: [], data: { version: 6, installedVersion: 6, upToDate: true } })
    })
  })
})

describe('workflow_install の書き込み', () => {
  it('ファイルが存在しないと、action を SHA で固定した内容を書き込み、removedLines を返さない', async () => {
    await explains('ワークフローを新しく作成する場合のテストです。action を SHA で固定した内容を書き込み、消した行の項目を返さないことを確認します。')
    givenStepSync('ファイルが存在しない', () => doubles.readInstalledWorkflow.mockReturnValue(undefined))
    const observed = await whenStep('ワークフローを導入する', async () => await call({ reads: READS }))
    thenStepSync('固定した内容を書き込む', () => {
      expect(observed).toMatchObject({ code: 0, data: { written: true } })
      expect(observed.data).not.toHaveProperty('removedLines')
      expect(doubles.writeWorkflow).toHaveBeenCalledExactlyOnceWith('/repo', expect.anything(), PINNED)
    })
  })

  it('更新で消した行があると、removedLines と警告の両方で返し、記入欄の行を引き継ぐ', async () => {
    await explains('利用者が変更したファイルの更新のテストです。記入欄の行を引き継ぎ、記入欄の外で消した行を、結果と警告の両方で返すことを確認します。')
    givenStepSync('記入欄に step を追加し、実行環境を変更したファイルがある', () => doubles.readInstalledWorkflow.mockReturnValue(workflow(MARKER, 'pecot-actions/v3.0.0', USER_LINE).replace('ubuntu-latest', 'self-hosted')))
    const observed = await whenStep('ワークフローを更新する', async () => await call({ force: true, reads: READS }))
    thenStepSync('消した行を返し、記入欄の行を含む内容を書き込む', () => {
      expect(observed).toMatchObject({ code: 0, data: { written: true, removedLines: ['    runs-on: self-hosted'] } })
      expect(observed.text).toMatch(/warning: these lines are not in the updated file:\n\s+runs-on: self-hosted\n/u)
      expect(doubles.writeWorkflow).toHaveBeenCalledExactlyOnceWith('/repo', expect.anything(), workflow(MARKER, `${SHA} # pecot-actions/v4.0.1`, USER_LINE))
    })
  })

  it('更新で消した行が無いと、空の removedLines を返し、警告しない', async () => {
    await explains('利用者が変更していないファイルの更新のテストです。消した行が無い場合に、空の一覧を返し、警告を表示しないことを確認します。')
    givenStepSync('action だけが古いファイルがある', () => doubles.readInstalledWorkflow.mockReturnValue(workflow(MARKER, 'pecot-actions/v3.0.0')))
    const observed = await whenStep('ワークフローを更新する', async () => await call({ force: true, reads: READS }))
    thenStepSync('空の一覧を返す', () => {
      expect(observed.data).toMatchObject({ written: true, removedLines: [] })
      expect(observed.text).not.toContain('these lines')
    })
  })

  it('force を指定せずに既にあるファイルを導入すると、書き込まずに終了コード 2 で止まる', async () => {
    await explains('更新を指定せずに導入した場合のテストです。既にあるファイルに書き込まず、`force` の指定を案内することを確認します。')
    givenStepSync('ファイルが既にある', () => doubles.readInstalledWorkflow.mockReturnValue(PINNED))
    const observed = await whenStep('ワークフローを導入する', async () => await call({ reads: READS }))
    thenStepSync('already-exists で止まる', () => {
      expect(observed).toMatchObject({ code: 2, kinds: ['already-exists'] })
      expect(observed.text).toContain('force')
      expect(doubles.writeWorkflow).not.toHaveBeenCalled()
    })
  })

  it.for([
    { name: '読み取りの結果が無い', bundled: BUNDLED, kind: 'invalid-input', message: 'read the commit of tag pecot-actions/v4.0.1 with get_commit' },
    { name: '同梱のファイルの action のタグが 2 つある', bundled: `${BUNDLED}      - uses: pecotcraft/pecot/actions/session-finish@pecot-actions/v4.0.0\n`, kind: 'other', message: 'more than one tag of the pecot actions: pecot-actions/v4.0.1, pecot-actions/v4.0.0' },
  ])('$name と、理由を示し、書き込まずに失敗する', async ({ name, bundled, kind, message }) => {
    await explains(`action を固定する SHA を決定できない場合のテストです。「${name}」場合に、ファイルを書き込まずに理由を返すことを確認します。`)
    givenStepSync(name, () => doubles.readBundledWorkflow.mockReturnValue(bundled))
    const observed = await whenStep('ワークフローを導入する', async () => await call({}))
    thenStepSync('理由を返し、書き込まない', () => {
      expect(observed.kinds).toEqual([kind])
      expect(observed.text).toContain(message)
      expect(doubles.writeWorkflow).not.toHaveBeenCalled()
    })
  })
})
