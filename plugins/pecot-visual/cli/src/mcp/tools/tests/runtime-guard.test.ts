// 実行時依存の準備の処理 (ensureRuntimeDependencies) と、slide ツールへの接続のコンポーネント統合テスト。
// npm install はテストダブルに差し替える。

/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の型は可変 */
/* eslint-disable security/detect-non-literal-fs-filename -- mkdtemp で作った一時ディレクトリの中 */
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { CallToolResult } from '@modelcontextprotocol/server'
import { describe, expect, it, vi } from 'vitest'

import { SoftwareUnavailableError } from '../../../domain/_shared/software-unavailable.js'
import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { rejectionOf } from '../../../../tests/_helpers/rejection.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import type { ToolCallContext, ToolDefinition } from '../../server.js'
import { ensureRuntimeDependencies, type RuntimeDependencies } from '../_shared.js'
import { slideDevTool } from '../slide-dev.js'
import { slideConvertTool, slideCreateTool, slideSyncTool } from '../slide.js'
import { withOutputCheck } from './_output.js'
import { snapshotTree } from './tree-snapshot.js'

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const MINIMAL_PROJECT = path.join(CLI_ROOT, 'tests', 'fixtures', 'minimal-slidev')
const THEME_SPEC = `file:${path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')}`
const THEME_NAME = 'slidev-theme-pecotv-test-declared'
const RUNTIME_ROOT = '/fake/pecotv-runtime'
const CALL: ToolCallContext = { signal: new AbortController().signal }

const temporaryRoot = useTemporaryDirectory('pecotv-runtime-guard-')

function spawnResult(overrides: Partial<SpawnResult> = {}): SpawnResult {
  return {
    exitCode: 0,
    // eslint-disable-next-line unicorn/no-null -- SpawnResult の signal は null を取る契約
    signal: null,
    stdout: '',
    stderr: '',
    timedOut: false,
    ...overrides,
  }
}

const NPM_FAILURE = spawnResult({ exitCode: 1, stderr: 'npm error code ENOTFOUND' })

/**
result を返す npm install のテストダブルを持つ依存。isResolvable が true なら、成功の後にパッケージを解決できる。
*/
function fakeRuntime(options: Readonly<{ installed?: boolean, result?: SpawnResult, isResolvable?: boolean }> = {}) {
  let isInstalled = options.installed ?? false
  const install = vi.fn((_signal?: AbortSignal) => {
    const result = options.result ?? spawnResult()
    isInstalled = result.exitCode === 0 && (options.isResolvable ?? true)
    return Promise.resolve(result)
  })
  const dependencies: RuntimeDependencies = { isInstalled: () => isInstalled, root: () => RUNTIME_ROOT, install }
  return { deps: dependencies, install }
}

describe('ensureRuntimeDependencies', () => {
  it('インストール済みの場合は、何もしない', async () => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。実行時依存がインストール済みの場合に、`npm install` を実行しないことを確認します。')
    const { deps, install } = givenStepSync('インストール済みの実行時依存がある', () => fakeRuntime({ installed: true }))

    await whenStep('実行時依存を準備する', async () => {
      await ensureRuntimeDependencies('slide_convert', deps)
    })

    thenStepSync('インストールしない', () => {
      expect(install).not.toHaveBeenCalled()
    })
  })

  it('インストールされていない場合は、進捗を通知してインストールする', async () => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。実行時依存がインストールされていない場合に、呼び出し元の `signal` を渡して `npm install` を実行し、進捗を通知することを確認します。')
    const { deps, install } = givenStepSync('実行時依存がインストールされていない', () => fakeRuntime())
    const reportProgress = vi.fn<(message: string) => void>()
    const { signal } = new AbortController()

    await whenStep('実行時依存を準備する', async () => {
      await ensureRuntimeDependencies('slide_convert', deps, { signal, reportProgress })
    })

    thenStepSync('1 回インストールし、開始と再開を通知する', () => {
      expect(install.mock.calls).toEqual([[signal]])
      expect(reportProgress.mock.calls.map(([message]) => message)).toEqual([
        expect.stringContaining('installing runtime dependencies'),
        'running',
      ])
    })
  })

  it.each([
    { name: 'npm install が失敗する', options: { result: NPM_FAILURE }, expected: 'HTTPS_PROXY' },
    { name: '成功してもパッケージを解決できない', options: { isResolvable: false }, expected: 'delete that directory' },
  ])('準備できない場合は、理由と対処の方法を返す: $name', async ({ options, expected }) => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。インストールできない場合に、`runtime-install-failed` のエラーになり、対処の方法がメッセージに含まれることを確認します。')
    const { deps } = givenStepSync('インストールしても実行時依存を使えない', () => fakeRuntime(options))

    const error = await whenStep('実行時依存を準備する', async () => await rejectionOf(ensureRuntimeDependencies('slide_convert', deps)))

    thenStepSync('失敗の種類、インストール先、対処の方法を持つ', () => {
      expect(error).toBeInstanceOf(SoftwareUnavailableError)
      expect(error).toMatchObject({ kind: 'runtime-install-failed', event: 'runtime-dependencies.unavailable', expectedAt: RUNTIME_ROOT })
      expect(String(error)).toContain(expected)
    })
  })

  it('インストール先を特定できない場合は、データディレクトリの中の場所として示す', async () => {
    await explains('実行時依存の準備の処理 `ensureRuntimeDependencies` のテストです。インストール先を特定できない場合に、期待する場所が `<data-dir>/mcp-dist` になることを確認します。')
    const { deps } = givenStepSync('インストールが失敗する', () => fakeRuntime({ result: NPM_FAILURE }))

    // eslint-disable-next-line unicorn/no-useless-undefined -- root は場所を特定できないとき undefined を返す契約
    const error = await whenStep('インストール先を特定できない状態で準備する', async () => await rejectionOf(ensureRuntimeDependencies('slide_convert', { ...deps, root: () => undefined })))

    thenStepSync('期待する場所を文で示す', () => {
      expect(error).toMatchObject({ expectedAt: '<data-dir>/mcp-dist' })
    })
  })
})

function expectInstallFailure(result: Readonly<CallToolResult>, toolName: string): void {
  expect(result.isError).toBe(true)
  expect(result.structuredContent).toMatchObject({
    kind: 'runtime-install-failed',
    event: 'runtime-dependencies.unavailable',
    expectedAt: RUNTIME_ROOT,
  })
  expect(result.structuredContent).toHaveProperty('log', expect.stringContaining('npm error code ENOTFOUND'))
  expect(result.structuredContent).toHaveProperty('detail', expect.stringContaining(`cannot run ${toolName}`))
}

function failingRuntime(): RuntimeDependencies {
  return fakeRuntime({ result: NPM_FAILURE }).deps
}

describe('slide ツールへの接続: 実行時依存をインストールできない', () => {
  it('slide_create は、Slidev のプロジェクトを作成せずに失敗を返す', async () => {
    await explains('`slide_create` のテストです。実行時依存をインストールできない場合に、`runtime-install-failed` の失敗を返し、Slidev のプロジェクトを作成しないことを確認します。')
    const tool = givenStepSync('npm install が失敗する slide_create がある', () => withOutputCheck(slideCreateTool(undefined, failingRuntime)))
    const project = temporaryRoot('talk')

    const result = await whenStep('まだ無い Slidev のプロジェクトを指定して slide_create を呼ぶ', async () => await tool.handler({ project_dir: project, theme: THEME_SPEC }, CALL))

    thenStepSync('失敗を返し、Slidev のプロジェクトが無い', () => {
      expectInstallFailure(result, 'slide_create')
      expect(existsSync(project)).toBe(false)
    })
  })

  it('slide_sync は、Slidev のプロジェクトを変更せずに失敗を返す', async () => {
    await explains('`slide_sync` のテストです。実行時依存をインストールできない場合に、`runtime-install-failed` の失敗を返し、Slidev のプロジェクトを変更しないことを確認します。')
    const tool = givenStepSync('npm install が失敗する slide_sync がある', () => withOutputCheck(slideSyncTool(undefined, failingRuntime)))
    const project = givenStepSync('テーマを参照する Slidev のプロジェクトがある', () => {
      const directory = temporaryRoot('talk')
      mkdirSync(directory, { recursive: true })
      writeFileSync(path.join(directory, 'slides.md'), `---\ntheme: ${THEME_NAME}\n---\n`)
      writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ dependencies: { [THEME_NAME]: THEME_SPEC } }))
      return directory
    })
    const before = whenStepSync('呼ぶ前の Slidev のプロジェクトの構成を取る', () => snapshotTree(project))

    const result = await whenStep('Slidev のプロジェクトを指定して slide_sync を呼ぶ', async () => await tool.handler({ dir: project }, CALL))

    thenStepSync('失敗を返し、Slidev のプロジェクトが変わらない', () => {
      expectInstallFailure(result, 'slide_sync')
      expect(snapshotTree(project)).toEqual(before)
    })
  })

  it.for<{ name: string, build: () => ToolDefinition, toolArguments: Record<string, unknown> }>([
    { name: 'slide_dev', build: () => slideDevTool(undefined, failingRuntime), toolArguments: { dir: MINIMAL_PROJECT } },
    { name: 'slide_convert', build: () => slideConvertTool(undefined, failingRuntime), toolArguments: { project_dir: MINIMAL_PROJECT } },
  ])('$name は、Slidev のプロジェクトを変更せずに失敗を返す', async ({ name, build, toolArguments }) => {
    await explains(`\`${name}\` のテストです。実行時依存をインストールできない場合に、\`runtime-install-failed\` の失敗を返し、Slidev のプロジェクトを変更しないことを確認します。`)
    const tool = givenStepSync(`npm install が失敗する ${name} がある`, () => withOutputCheck(build()))
    const before = whenStepSync('呼ぶ前の Slidev のプロジェクトの構成を取る', () => snapshotTree(MINIMAL_PROJECT))

    const result = await whenStep(`最小のデッキで ${name} を呼ぶ`, async () => await tool.handler(toolArguments, CALL))

    thenStepSync('失敗を返し、Slidev のプロジェクトが変わらない', () => {
      expectInstallFailure(result, name)
      expect(snapshotTree(MINIMAL_PROJECT)).toEqual(before)
    })
  })

  it('入力の誤りは、インストールを始める前に返す', async () => {
    await explains('`slide_convert` の検証の順序のテストです。`project_dir` が相対パスの場合に、実行時依存をインストールせずに、`invalid-path` のエラーを返すことを確認します。')
    const { deps, install } = givenStepSync('実行時依存がインストールされていない', () => fakeRuntime())
    const tool = withOutputCheck(slideConvertTool(undefined, () => deps))

    const result = await whenStep('相対パスの project_dir で slide_convert を呼ぶ', async () => await tool.handler({ project_dir: 'relative/dir' }, CALL))

    thenStepSync('パスの誤りを返し、インストールしない', () => {
      expect(result.structuredContent).toMatchObject({ kind: 'invalid-path' })
      expect(install).not.toHaveBeenCalled()
    })
  })
})
