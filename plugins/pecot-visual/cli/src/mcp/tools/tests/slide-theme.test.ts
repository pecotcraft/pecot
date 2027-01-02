/**
@module-tag component-integration
*/
// slide_theme ツールのハンドラのコンポーネント統合テスト。fixture テーマ（with-declaration）を node_modules/<name> に symlink した一時的な Slidev のプロジェクトに対し、ハンドラを直接呼ぶ。
// tools/list に載る形は src/mcp/tests/contract.test.ts が pin する。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下の fixture のみ */
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { isRecord } from '../../../../tests/_helpers/records.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { slideThemeDefaultDependencies } from '../../../commands/slidev-project/theme.js'
import type { ToolCallContext } from '../../server.js'
import { slideThemeTool } from '../slide-theme.js'
import { withOutputCheck } from './_output.js'

testFeature('PV-MCP-SLIDE_THEME')

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const THEME = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')
const THEME_NAME = 'slidev-theme-pecotv-test-declared'

const CALL: ToolCallContext = { signal: new AbortController().signal }

const temporaryRoot = useTemporaryDirectory('pecotv-test-slide-theme-', { resolveRealPath: true })

afterEach(() => {
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

const tool = withOutputCheck(slideThemeTool(slideThemeDefaultDependencies))

function makeProject(): string {
  const project = temporaryRoot('talk')
  mkdirSync(project, { recursive: true })
  writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${THEME_NAME}\n---\n`)
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'talk', dependencies: { [THEME_NAME]: `file:${THEME}` } }))
  mkdirSync(path.join(project, 'node_modules'))
  symlinkSync(THEME, path.join(project, 'node_modules', THEME_NAME), 'dir')
  return project
}

function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が object ではありません')
  return structured
}

function dataOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return structuredOf(result)
}

function sentenceOf(result: { readonly content?: unknown }): string {
  const content: unknown = result.content
  const first: unknown = Array.isArray(content) ? content[0] : undefined
  return isRecord(first) && typeof first['text'] === 'string' ? first['text'] : ''
}

describe('slide_theme の定義', () => {
  it('ツールの定義が、名前・3 文の description・読み取り専用の注釈を持つ', async () => {
    await explains('`slide_theme` ツールの定義のテストです。名前が `slide_theme` で、`description` が決まった 3 文であり、注釈が読み取り専用であることを確認します。')
    const definition = givenStepSync('slide_theme ツールの定義がある', () => tool)
    const config = whenStepSync('ツールの定義を読む', () => ({ name: definition.name, config: definition.config }))
    thenStepSync('ツールの名前が slide_theme になる', () => {
      expect(config.name).toBe('slide_theme')
    })
    thenStepSync('description が、決まった 3 文になる', () => {
      expect(config.config.description).toBe(
        'Returns the theme declaration referenced by a Slidev project and the list of layouts. '
        + 'The declaration covers fonts, font sizes, PPTX fonts and link colors, and lint rules. '
        + 'Skills use it to obtain theme values.',
      )
    })
    thenStepSync('注釈が、読み取り専用で外部に開かれていないことを示す', () => {
      expect(config.config.annotations).toEqual({ readOnlyHint: true, openWorldHint: false })
    })
  })
})

describe('slide_theme の失敗', () => {
  it('宣言に未知の lint ルールがあると、theme-unknown-rule のエラーを返す', async () => {
    await explains('`slide_theme` ツールのテーマの宣言の検証のテストです。宣言の `lint.rules` に存在しないルールが含まれる場合に、`kind` が `theme-unknown-rule` のエラーを返すことを確認します。')
    const project = givenStepSync('未知の lint ルールを持つテーマを張った Slidev のプロジェクトを作ってある', () => {
      const project = makeProject()
      const broken = temporaryRoot('broken-theme')
      mkdirSync(broken)
      writeFileSync(path.join(broken, 'package.json'), '{"name":"b"}')
      writeFileSync(path.join(broken, 'pecot-theme.json'), JSON.stringify({ schema: 1, lint: { rules: { 'no-such/rule': 'error' } } }))
      rmSync(path.join(project, 'node_modules', THEME_NAME))
      symlinkSync(broken, path.join(project, 'node_modules', THEME_NAME), 'dir')
      return project
    })

    const result = await whenStep('未知の lint ルールのあるテーマで slide_theme を呼ぶ', async () => tool.handler({ dir: project }, CALL))
    thenStepSync('theme-unknown-rule のエラーが返る', () => {
      expect(dataOf(result)['kind']).toBe('theme-unknown-rule')
    })
  })

  it('ファイルを dir に指定すると、not-a-directory のエラーを返す', async () => {
    await explains('`slide_theme` ツールの `dir` の検証のテストです。`slides.md` のファイルのパスを指定した場合に、`not-a-directory` のエラーを返し、`slide_create` で作成したディレクトリの指定を案内することを確認します。')
    const file = givenStepSync('Slidev のプロジェクトに slides.md がある', () => path.join(makeProject(), 'slides.md'))
    const result = await whenStep('slides.md のパスで slide_theme を呼ぶ', async () => tool.handler({ dir: file }, CALL))
    thenStepSync('not-a-directory のエラーが、対処の方法と一緒に返る', () => {
      expect(structuredOf(result)).toMatchObject({ event: 'slide.theme.error', kind: 'not-a-directory' })
      expect(sentenceOf(result)).toContain('specify a directory created by slide_create')
    })
  })

  it('相対パスの dir は invalid-path で拒む', async () => {
    await explains('`slide_theme` ツールの入力パスの検証のテストです。`dir` に相対パスを指定した場合に、`invalid-path` のエラーを返すことを確認します。')
    const relative = givenStepSync('相対パスの dir がある', () => 'relative/talk')
    const result = await whenStep('相対パスの dir で slide_theme を呼ぶ', async () => tool.handler({ dir: relative }, CALL))
    thenStepSync('invalid-path のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
    })
  })
})
