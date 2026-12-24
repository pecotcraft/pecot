// slide_theme ツールのハンドラのコンポーネント統合テスト。fixture テーマ（with-declaration）を node_modules/<name> に symlink した一時的な Slidev のプロジェクトに対し、ハンドラを直接呼ぶ。
// tools/list に載る形は src/mcp/tests/contract.test.ts が pin する。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下の fixture のみ */
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { isRecord } from '../../../../tests/_helpers/records.js'
import { verifies } from '../../../../tests/_helpers/verifies.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'
import { snapshotTree } from './tree-snapshot.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { slideThemeDefaultDependencies } from '../../../commands/slidev-project/theme.js'
import type { ToolCallContext } from '../../server.js'
import { slideThemeTool } from '../slide-theme.js'
import { withOutputCheck } from './_output.js'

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

function makeProject(options: Readonly<{ link?: boolean, theme?: string }> = {}): string {
  const project = temporaryRoot('talk')
  mkdirSync(project, { recursive: true })
  writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${options.theme ?? THEME_NAME}\n---\n`)
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'talk', dependencies: { [THEME_NAME]: `file:${THEME}` } }))
  if (options.link !== false) {
    mkdirSync(path.join(project, 'node_modules'))
    symlinkSync(THEME, path.join(project, 'node_modules', THEME_NAME), 'dir')
  }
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

describe('slide_theme の成功', () => {
  it('theme・declaration・layouts・warnings と lint を返す', async (context) => {
    await verifies(context, 'PV-SLIDE-THEME-01')
    await explains('`slide_theme` ツールの成功時の結果のテストです。テーマを張った Slidev のプロジェクトを渡した場合に、`theme`・`declaration`・`layouts`・`lint` を返し、`warnings` が空であることを確認します。')
    const project = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProject())
    const result = await whenStep('テーマを張った Slidev のプロジェクトで slide_theme を呼ぶ', async () => tool.handler({ dir: project }, CALL))

    thenStepSync('応答が kind を持たず、文に theme 名と 8 layouts が含まれ、エラーではない', () => {
      const structured = structuredOf(result)
      expect(structured).not.toHaveProperty('kind')
      expect(sentenceOf(result)).toBe(`slide_theme: ${THEME_NAME} (8 layouts)`)
      expect(result.isError).toBeUndefined()
    })

    const data = dataOf(result)
    thenStepSync('theme が Slidev のプロジェクトに張られた宣言済みのテーマを示し、declaration が東アジアのフォントと PPTX のリンク色を持つ', () => {
      expect(data['event']).toBe('slide.theme.done')
      expect(data['theme']).toEqual({
        name: THEME_NAME,
        spec: `file:${THEME}`,
        declared: true,
        directory: path.join(project, 'node_modules', THEME_NAME),
        linked: true,
      })
      expect(data['declaration']).toMatchObject({
        fonts: { eastAsian: 'Test Sans JP' },
        pptx: { eastAsianFont: 'Test Sans JP', linkColor: '0A7F3F' },
      })
    })
    thenStepSync('layouts が、text と figure のカテゴリの 8 種類を、legacy-panel を非推奨として返す', () => {
      expect(data['layouts']).toEqual([
        expect.objectContaining({ layout: 'cover', category: 'text', filename: 'cover.yaml' }),
        expect.objectContaining({ layout: 'end', category: 'text', filename: 'end.yaml' }),
        expect.objectContaining({ layout: 'link', category: 'text', filename: 'link.yaml' }),
        expect.objectContaining({ layout: 'plain', category: 'text', filename: 'plain.yaml' }),
        expect.objectContaining({ layout: 'section', category: 'text', filename: 'section.yaml' }),
        expect.objectContaining({ layout: 'marked', category: 'figure', filename: 'marked.yaml' }),
        expect.objectContaining({ layout: 'panel', category: 'figure', filename: 'panel.yaml' }),
        expect.objectContaining({ layout: 'legacy-panel', category: 'figure', filename: 'legacy-panel.yaml', deprecated: true }),
      ])
    })
    thenStepSync('lint が参照ディレクトリ・パネル・マーカーのレイアウト・規則を持ち、warnings が空で、categories が text と figure になる', () => {
      expect(data['lint']).toEqual({
        referencesDirectories: [
          path.join(project, 'references'),
          path.join(project, 'node_modules', THEME_NAME, 'references'),
        ],
        panels: { panel: { width: 400, height: 300 } },
        markerLayouts: ['marked'],
        rules: {
          'slidev-pages-lint/no-unknown-props': 'error',
          'slidev-pages-lint/no-missing-page': 'error',
          'text-constraints/max-chars': 'error',
        },
      })
      expect(data['warnings']).toEqual([])
      expect(data['categories']).toEqual([
        expect.objectContaining({ id: 'text' }),
        expect.objectContaining({ id: 'figure' }),
      ])
    })
  })

  it('呼んでも Slidev のプロジェクトのファイルは変わらない', async (context) => {
    await verifies(context, 'PV-SLIDE-THEME-02')
    await explains('`slide_theme` ツールが Slidev のプロジェクトを変更しないことのテストです。ツールを呼び出した場合に、Slidev のプロジェクト内のファイルの構成と内容が呼び出しの前後で変わらないことを確認します。')
    const project = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProject())
    const before = whenStepSync('呼ぶ前の Slidev のプロジェクトの構成を取る', () => snapshotTree(project))

    const result = await whenStep('構成を控えた Slidev のプロジェクトで slide_theme を呼ぶ', async () => tool.handler({ dir: project }, CALL))

    thenStepSync('成功し、構成が変わらない', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(snapshotTree(project)).toEqual(before)
    })
  })
})

describe('slide_theme の失敗', () => {
  it('テーマを張っていなければ theme-unlinked で、slide_sync の案内を含む', async (context) => {
    await verifies(context, 'PV-SLIDE-THEME-02')
    await explains('`slide_theme` ツールのテーマが張られていない場合のテストです。`node_modules` にテーマがないときに、`theme-unlinked` のエラーと `slide_sync` の案内を返し、Slidev のプロジェクトを変更しないことを確認します。')
    await verifies(context, 'PV-SLIDE-THEME-04')
    const project = givenStepSync('テーマを張っていない Slidev のプロジェクトを作ってある', () => makeProject({ link: false }))
    const before = whenStepSync('呼ぶ前の Slidev のプロジェクトの構成を取る', () => snapshotTree(project))
    const result = await whenStep('テーマの無い Slidev のプロジェクトで slide_theme を呼ぶ', async () => tool.handler({ dir: project }, CALL))

    thenStepSync('theme-unlinked のエラーが返り、detail に node_modules_only が、文に slide_sync の案内が含まれる', () => {
      const structured = structuredOf(result)
      expect(structured).toHaveProperty('kind')
      expect(result.isError).toBe(true)
      const data = dataOf(result)
      expect(data['event']).toBe('slide.theme.error')
      expect(data['kind']).toBe('theme-unlinked')
      expect(data['detail']).toEqual(expect.stringContaining('node_modules_only'))
      expect(sentenceOf(result)).toEqual(expect.stringContaining('slide_sync'))
    })
    thenStepSync('Slidev のプロジェクトの構成が変わらない', () => {
      // 張り直しと取得をしないので、node_modules は作られない。
      expect(snapshotTree(project)).toEqual(before)
    })
  })

  it('theme: none で宣言も無ければ theme-none で、slide_sync の theme を案内する', async (context) => {
    await verifies(context, 'PV-SLIDE-THEME-03')
    await explains('`slide_theme` ツールのテーマが指定されていない場合のテストです。`theme: none` で宣言もないときに、`theme-none` のエラーと `slide sync --theme` の案内を返すことを確認します。')
    const project = givenStepSync('theme: none の Slidev のプロジェクトを作ってある', () => makeProject({ theme: 'none' }))
    const result = await whenStep('theme: none の Slidev のプロジェクトで slide_theme を呼ぶ', async () => tool.handler({ dir: project }, CALL))

    thenStepSync('theme-none のエラーが返り、detail に theme を指定した slide_sync の案内が含まれる', () => {
      expect(structuredOf(result)).toHaveProperty('kind')
      const data = dataOf(result)
      expect(data['kind']).toBe('theme-none')
      expect(data['detail']).toEqual(expect.stringContaining('slide_sync with theme: <theme-spec>'))
    })
  })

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

  it('宣言の形が決まった形でなければ theme-invalid-shape で返す', async (context) => {
    await verifies(context, 'PV-SLIDE-THEME-05')
    await explains('`slide_theme` ツールのテーマの宣言の形式の検証のテストです。`slide.width` に負の値を指定した宣言の場合に、`theme-invalid-shape` のエラーを返すことを確認します。')
    const project = givenStepSync('形の違う宣言のテーマを張った Slidev のプロジェクトを作ってある', () => {
      const project = makeProject()
      const broken = temporaryRoot('broken-shape-theme')
      mkdirSync(broken)
      writeFileSync(path.join(broken, 'package.json'), '{"name":"b"}')
      writeFileSync(path.join(broken, 'pecot-theme.json'), JSON.stringify({ schema: 1, slide: { width: -1, height: 1 } }))
      rmSync(path.join(project, 'node_modules', THEME_NAME))
      symlinkSync(broken, path.join(project, 'node_modules', THEME_NAME), 'dir')
      return project
    })

    const result = await whenStep('形の違う宣言のテーマで slide_theme を呼ぶ', async () => tool.handler({ dir: project }, CALL))

    thenStepSync('theme-invalid-shape のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.theme.error', kind: 'theme-invalid-shape' })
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
