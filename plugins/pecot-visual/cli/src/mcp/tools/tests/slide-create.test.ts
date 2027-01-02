/**
@module-tag component-integration
*/
// slide_create のハンドラのコンポーネント統合テスト。tools/list 側の契約は src/mcp/tests/contract.test.ts が pin する。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- SDK の型とテストダブルは可変 */
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { slideCreateDefaultDependencies, type SlideCreateDependencies } from '../../../commands/slidev-project/create.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import type { ToolDefinition } from '../../server.js'
import { slideCreateTool } from '../slide-create.js'
import { CALL, CANCELLED, dataOf, sentenceOf, structuredOf } from './_call.js'
import { withOutputCheck } from './_output.js'
import { expectInstallFailure, failingRuntime } from './_runtime.js'
import { asStream, call, makeStream, useSlideWorkspace, type CapturedStream } from './_slide.js'

testFeature('PV-MCP-SLIDE_CREATE')

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const THEME_SPEC = `file:${path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')}`

const { temporaryRoot, makePluginRoot, makeThemeSpec } = useSlideWorkspace()

function createCreateTool(
  pluginRoot: string,
  stdout: CapturedStream,
  stderr: CapturedStream,
): ToolDefinition {
  const dependencies: SlideCreateDependencies = {
    pluginRoot,
    stdout: asStream(stdout),
    stderr: asStream(stderr),
    now: () => 0,
    themeStoreRoot: () => temporaryRoot('store'),
  }
  return slideCreateTool(() => dependencies)
}

describe('slide_create', () => {
  it('project_dir が相対パスなら、実処理を呼ばずに invalid-path のエラーを返す', async () => {
    await explains('`slide_create` ツールの入力パスの検証のテストです。`project_dir` に相対パスを指定した場合に、実処理に進まず `invalid-path` のエラーと、該当する指定の一覧を返すことを確認します。')
    const toolArguments = givenStepSync('相対パスの project_dir を指定した引数がある', () => ({ project_dir: 'relative/deck', theme: makeThemeSpec() }))
    const result = await whenStep('相対パスの project_dir で slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), makeStream(), makeStream()), toolArguments))
    const structured = structuredOf(result)

    thenStepSync('invalid-path のエラーが返り、文に絶対パスを求める案内が含まれる', () => {
      expect(result.isError).toBe(true)
      expect(structured['kind']).toBe('invalid-path')
      expect(sentenceOf(result)).toContain('must be an absolute path')
    })
    thenStepSync('data の invalidPaths に project_dir の指定が載る', () => {
      expect(dataOf(result)['invalidPaths']).toEqual(['project_dir=relative/deck'])
    })
  })

  it('layout catalog は stdout と結果のどちらにも出さない (emitCatalog: false 固定)', async () => {
    await explains('`slide_create` ツールの出力のテストです。成功した場合に、レイアウトの一覧を標準出力と結果のどちらにも含めないことを確認します。')
    const stdout = givenStepSync('標準出力の記録先がある', () => makeStream())
    const result = await whenStep('標準出力を控えて slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), stdout, makeStream()), {
      project_dir: temporaryRoot('deck-no-catalog'),
      theme: makeThemeSpec(),
    }))

    thenStepSync('標準出力に Layout Catalog が出ない', () => {
      expect(stdout.chunks.join('')).not.toContain('Layout Catalog')
    })
    thenStepSync('結果に stdout の項目と Layout Catalog が出ない', () => {
      expect(structuredOf(result)).not.toHaveProperty('stdout')
      expect(JSON.stringify(dataOf(result))).not.toContain('Layout Catalog')
    })
  })

  it('相対の file: は実処理前に invalid-option・exitCode 2 で返す (サーバの cwd は呼び出し元と別)', async () => {
    await explains('`slide_create` ツールのテーマの指定の検証のテストです。`theme` に `file:` つきの相対パスを指定した場合に、実処理に進まず `invalid-option` のエラーを返し、生成先を作らないことを確認します。')
    const projectDirectory = temporaryRoot('deck-relative-theme')
    const toolArguments = givenStepSync('相対パスの file: テーマを指定した引数がある', () => ({ project_dir: projectDirectory, theme: 'file:../my-theme' }))
    const result = await whenStep('相対パスの file: テーマで slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), makeStream(), makeStream()), toolArguments))

    thenStepSync('invalid-option のエラーが返り、文に絶対パスを求める案内が含まれる', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.create.error', kind: 'invalid-option' })
      expect(sentenceOf(result)).toContain('must be an absolute path')
    })
    thenStepSync('生成先が作られていない', () => {
      expect(existsSync(projectDirectory)).toBe(false)
    })
  })

  it('解決できない Windows 形式の file: (ドライブ相対) は invalid-option・exitCode 2 で返す', async () => {
    await explains('`slide_create` ツールのテーマの指定の検証のテストです。`file:C:my-theme` のようなドライブ相対の指定の場合に、`invalid-option` のエラーを返し、生成先を作らないことを確認します。')
    const projectDirectory = temporaryRoot('deck-drive-relative')
    const toolArguments = givenStepSync('ドライブ相対の file:C:my-theme を指定した引数がある', () => ({ project_dir: projectDirectory, theme: 'file:C:my-theme' }))
    const result = await whenStep('ドライブ相対の file:C:my-theme で slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), makeStream(), makeStream()), toolArguments))

    thenStepSync('invalid-option のエラーが返り、文に drive-relative の案内が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-option')
      expect(sentenceOf(result)).toContain('drive-relative')
    })
    thenStepSync('生成先が作られていない', () => {
      expect(existsSync(projectDirectory)).toBe(false)
    })
  })

  it('Windows 形式の file: は POSIX パスに変換して取得する', async () => {
    await explains('`slide_create` ツールの Windows 形式のパスのテストです。ドライブ文字つきの `file:` を指定した場合に、変換後の `/mnt/c/themes/my-theme` が、取得に失敗した `theme-unknown` のエラーに含まれることを確認します。')
    const toolArguments = givenStepSync('ドライブ文字つきの file: テーマを指定した引数がある', () => ({ project_dir: temporaryRoot('deck-windows-theme'), theme: 'file:C:\\themes\\my-theme' }))
    const result = await whenStep('ドライブ文字つきの file: テーマで slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), makeStream(), makeStream()), toolArguments))

    thenStepSync('取得失敗のエラーに変換後の POSIX パスが出る', () => {
      // 変換後の /mnt/c/themes/my-theme は実在しないので、取得の失敗として返る。変換されたパスが文言に出る。
      expect(structuredOf(result)).toHaveProperty('kind')
      expect(sentenceOf(result)).toContain('/mnt/c/themes/my-theme')
      expect(structuredOf(result)['kind']).toBe('theme-unknown')
    })
  })
})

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
})

describe('取り消し済みの呼び出し', () => {
  it('slide_create の呼び出しが取り消されていると、ファイルを作成しない', async () => {
    await explains('`slide_create` の呼び出しの取り消しのテストです。取り消し済みの呼び出しを処理した場合に、結果のファイルを作成しないことを確認します。')
    const { output, spec, tool } = givenStepSync('有効な入力と、まだ存在しない出力先がある', () => {
      const output = temporaryRoot('new-talk')
      const spec = makeThemeSpec()
      const tool = slideCreateTool(() => ({
        ...slideCreateDefaultDependencies(),
        pluginRoot: makePluginRoot(),
        themeStoreRoot: () => temporaryRoot('store'),
      }))
      return { output, spec, tool }
    })

    const result = await whenStep('取り消し済みの呼び出しとしてツールを実行する', async () => await tool.handler({ project_dir: output, theme: spec }, CANCELLED))

    thenStepSync('取り消しのエラーになり、出力先にファイルが存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('abort')
      expect(existsSync(output)).toBe(false)
    })
  })
})
