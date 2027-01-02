/**
@module-tag component-integration
*/
// slide_sync のハンドラのコンポーネント統合テスト。tools/list 側の契約は src/mcp/tests/contract.test.ts が pin する。
// pluginRoot は依存ルートだけを持つので、自動 deck lint は skipped に畳まれる（観測対象）。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */

import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { slideSyncDefaultDependencies, type SlideSyncDependencies } from '../../../commands/slidev-project/sync.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import type { ToolDefinition } from '../../server.js'
import { slideSyncTool } from '../slide-sync.js'
import { CALL, CANCELLED, dataOf, sentenceOf, structuredOf } from './_call.js'
import { withOutputCheck } from './_output.js'
import { expectInstallFailure, failingRuntime } from './_runtime.js'
import { asStream, call, makeStream, THEME_NAME, useSlideWorkspace } from './_slide.js'
import { snapshotTree } from './tree-snapshot.js'

testFeature('PV-MCP-SLIDE_SYNC')

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const THEME_SPEC = `file:${path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')}`

const { temporaryRoot, makePluginRoot, makeThemedProjectDirectory } = useSlideWorkspace()

function createSyncTool(pluginRoot: string): ToolDefinition {
  const dependencies: SlideSyncDependencies = {
    pluginRoot,
    stdout: asStream(makeStream()),
    stderr: asStream(makeStream()),
  }
  return slideSyncTool(() => dependencies)
}

describe('slide_sync', () => {
  it('dir が相対パスなら、invalid-path のエラーを返す', async () => {
    await explains('`slide_sync` ツールの入力パスの検証のテストです。`dir` に相対パスを指定した場合に、`invalid-path` のエラーと、該当する指定の一覧を返すことを確認します。')
    const toolArguments = givenStepSync('相対パスの dir を指定した引数がある', () => ({ dir: 'relative/talk' }))
    const result = await whenStep('相対パスの dir で slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), toolArguments))

    thenStepSync('invalid-path のエラーが返り、invalidPaths に dir の指定が載る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(dataOf(result)['invalidPaths']).toEqual(['dir=relative/talk'])
    })
  })

  it('テーマを張り直すと、message と data にテーマの name と spec を載せる', async () => {
    await explains('`slide_sync` ツールの成功の結果のテストです。テーマを張り直した場合に、本文と結果にテーマの名前と取得元を含めることを確認します。')
    const project = givenStepSync('テーマを参照する Slidev のプロジェクトを作ってある', () => makeThemedProjectDirectory('talk-migrated'))
    const spec = 'git+https://example.com/org/theme.git#v1.0.1'
    const directory = '/store/abc/v1.0.1/package'
    const tool = givenStepSync('テーマを張り直したと返す依存のテストダブルで slide_sync を組み立ててある', () => slideSyncTool(() => ({
      pluginRoot: makePluginRoot(),
      stdout: asStream(makeStream()),
      stderr: asStream(makeStream()),
      ensureThemeLinked: () => Promise.resolve({
        theme: { name: THEME_NAME, spec, directory },
        nodeModulesTarget: '/runtime/current/node_modules',
      }),
    })))

    const result = await whenStep('slide_sync を呼ぶ', async () => call(tool, { dir: project }))
    const structured = structuredOf(result)

    thenStepSync('エラーが無く、文に同期の成功とテーマの名前・取得元が含まれる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(sentenceOf(result)).toBe(`slide_sync: succeeded (${project}); theme: ${THEME_NAME} (${spec})`)
    })
    thenStepSync('結果の data に、テーマの名前・取得元・ディレクトリが載る', () => {
      expect(dataOf(result)).toMatchObject({
        event: 'slide.sync.done',
        theme: { name: THEME_NAME, spec, directory },
      })
    })
  })

  it('slides.md がないディレクトリを渡すと、not-slidev-project のエラーを返す', async () => {
    await explains('`slide_sync` ツールの対象のディレクトリの検証のテストです。`slides.md` を持たないディレクトリを指定した場合に、`not-slidev-project` のエラーを返すことを確認します。')
    const notProject = givenStepSync('slides.md の無いディレクトリを作ってある', () => {
      const notProject = temporaryRoot('not-talk')
      mkdirSync(notProject, { recursive: true })
      return notProject
    })

    const result = await whenStep('slides.md の無いディレクトリで slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: notProject }))

    thenStepSync('not-slidev-project のエラーが slide.sync.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.sync.error', kind: 'not-slidev-project' })
    })
  })
})

describe('slide ツールへの接続: 実行時依存をインストールできない', () => {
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
})

describe('取り消し済みの呼び出し', () => {
  it('slide_sync の呼び出しが取り消されていると、テーマの取得を中断する', async () => {
    await explains('`slide_sync` の呼び出しの取り消しのテストです。取り消し済みの呼び出しで git のテーマを取得する場合に、取得を中断し、Slidev のプロジェクトに `node_modules` を作成しないことを確認します。')
    const { project, tool } = givenStepSync('git のテーマを参照する Slidev のプロジェクトがある', () => {
      const project = temporaryRoot('talk')
      mkdirSync(project, { recursive: true })
      writeFileSync(path.join(project, 'slides.md'), '---\ntheme: slidev-theme-demo\n---\n')
      writeFileSync(path.join(project, 'package.json'), JSON.stringify({
        dependencies: { 'slidev-theme-demo': 'git+https://127.0.0.1:1/x/y.git#v1.0.0' },
      }))
      const tool = slideSyncTool(() => ({
        ...slideSyncDefaultDependencies(),
        pluginRoot: makePluginRoot(),
        themeStoreRoot: () => temporaryRoot('store'),
      }))
      return { project, tool }
    })

    const result = await whenStep('取り消し済みの呼び出しとして slide_sync を実行する', async () =>
      await tool.handler({ dir: project }, CANCELLED))

    thenStepSync('git を起動しないままエラーを返し、node_modules が存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('cannot start git')
      expect(existsSync(path.join(project, 'node_modules'))).toBe(false)
    })
  })
})
