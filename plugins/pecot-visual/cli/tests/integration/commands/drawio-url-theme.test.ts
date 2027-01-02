/**
@module-tag component-integration
*/
// drawio url の書体・文字サイズの確認が、テーマの宣言（pecot-theme.json）から取る値で動くことを確かめる。優先順は theme > 図の祖先の Slidev のプロジェクト > 本体の既定値。
// モックはテーマの取得（fetchTheme）と PNG の撮影（capturePng）だけ。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの組み立てのみ */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DrawioUrlRuntimeError,
  DrawioUrlUsageError,
  errorToReason,
  executeDrawioUrl,
} from '../../../src/commands/drawio/url.js'
import type { DrawioUrlDependencies } from '../../../src/commands/drawio/url.js'
import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { ThemeDeclarationError } from '../../../src/domain/slidev-theme/declaration.js'
import { ThemeFetchError } from '../../../src/domain/slidev-theme/store-layout.js'
import { ThemeResolveError } from '../../../src/domain/slidev-theme/project-theme.js'
import { ThemeSpecError } from '../../../src/domain/slidev-theme/theme-spec.js'
import { defaultLintText } from '../../../src/infra/text-lint.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { asStream, makeStream } from '../../_helpers/project-directory.js'
import { copyFixtureTheme } from '../../_helpers/theme-fixtures.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-DRAWIO_CREATE')

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const TEST_THEME_NAME = 'slidev-theme-pecotv-test-declared'

type FetchTheme = NonNullable<DrawioUrlDependencies['fetchTheme']>
type CapturePng = DrawioUrlDependencies['capturePng']

const TEST_SANS = {
  schema: 1,
  fonts: { body: ['Test Sans'], heading: ['Test Sans'], eastAsian: 'Test Sans JP' },
  fontSizes: { heading: 18, headingSm: 15, body: 14, bodySm: 11, label: 10 },
}
// 既定の書体と同じ値の宣言
const TWO_FONTS = {
  schema: 1,
  fonts: { body: ['Inter', 'Noto Sans JP'], heading: ['Inter', 'Noto Sans JP'], eastAsian: 'Noto Sans JP' },
  fontSizes: { heading: 16, headingSm: 13, body: 12, bodySm: 10, label: 9 },
}

const STYLE = 'html=1;whiteSpace=wrap;fontFamily=Inter, Noto Sans JP;'
function cell(id: string, value: string, size: number, style = STYLE): string {
  return `<mxCell id="${id}" value="${value}" style="${style}fontSize=${String(size)};" vertex="1" parent="1"><mxGeometry x="0" y="0" width="100" height="40" as="geometry"/></mxCell>`
}
function diagram(...cells: readonly string[]): string {
  return `<mxfile><diagram name="d"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells.join('')}</root></mxGraphModel></diagram></mxfile>`
}
// 書体とサイズだけを確かめる図: Alpha 14px、Beta 16px、構成 14px
const CHECK_XML = diagram(cell('s14', 'Alpha', 14), cell('s16', 'Beta', 16), cell('ja', '構成', 14))

const NO_STORE_ROOT = (): string | undefined => undefined

const state = { root: '', stderr: makeStream(), stdout: makeStream() }

beforeEach(() => {
  state.root = mkdtempSync(path.join(tmpdir(), 'pecotv-drawio-theme-'))
  state.stderr = makeStream('stderr')
  state.stdout = makeStream('stdout')
})

afterEach(() => {
  rmSync(state.root, { recursive: true, force: true })
})

function writeDiagram(directory: string, xml = CHECK_XML, name = 'check.drawio'): string {
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, name)
  writeFileSync(file, xml)
  return file
}

/**
fixture テーマの写し。declaration が null なら宣言を外す。
*/
function makeTheme(label: string, declaration: object = TEST_SANS): string {
  const directory = path.join(state.root, 'themes', label)
  copyFixtureTheme('with-declaration', directory)
  writeFileSync(path.join(directory, 'pecot-theme.json'), JSON.stringify(declaration))
  return directory
}

/**
theme を参照する Slidev のプロジェクト。node_modules にテーマの写しを置く。
*/
function makeProject(name: string, themeRoot: string): string {
  const project = path.join(state.root, name)
  mkdirSync(path.join(project, 'node_modules'), { recursive: true })
  writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${TEST_THEME_NAME}\n---\n\n# t\n`)
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name, dependencies: { [TEST_THEME_NAME]: `file:${themeRoot}` } }))
  cpSync(themeRoot, path.join(project, 'node_modules', TEST_THEME_NAME), { recursive: true })
  return project
}

function diagramIn(project: string, xml = CHECK_XML): string {
  return writeDiagram(path.join(project, 'public', 'slides', 'diagrams'), xml)
}

function placeLegacyDiagram(): string {
  const project = path.join(state.root, 'talk-legacy')
  mkdirSync(project, { recursive: true })
  writeFileSync(path.join(project, 'slides.md'), '---\ntheme: none\n---\n\n# t\n')
  return diagramIn(project, diagram(cell('a', 'Alpha', 52, 'html=1;fontFamily=sans-serif;')))
}

function dependencies(overrides: Partial<DrawioUrlDependencies> = {}): DrawioUrlDependencies {
  return {
    pluginRoot: PLUGIN_ROOT,
    stdout: asStream(state.stdout),
    stderr: asStream(state.stderr),
    readFile: file => Promise.resolve(readFileSync(file, 'utf8')),
    writeFile: (file, content) => {
      writeFileSync(file, content)
      return Promise.resolve()
    },
    capturePng: () => Promise.resolve([]),
    lintText: defaultLintText,
    now: () => 0,
    themeStoreRoot: () => path.join(state.root, 'store'),
    dependencyRoot: PLUGIN_ROOT,
    currentDirectory: state.root,
    ...overrides,
  }
}

interface ThemeData {
  readonly source: string
  readonly name?: string
  readonly fonts: { readonly body: readonly string[], readonly eastAsian?: string }
  readonly fontSizes?: Readonly<Record<string, number>>
}

async function run(input: string, options: { readonly theme?: string } = {}, overrides: Partial<DrawioUrlDependencies> = {}) {
  const execution = await executeDrawioUrl(input, { mode: 'view', png: false, ...options }, dependencies(overrides))
  // eslint-disable-next-line no-restricted-syntax -- data.theme の形を narrowing
  const theme = execution.data['theme'] as ThemeData
  return { execution, theme, stderr: state.stderr.chunks.join('') }
}

function warnLines(stderr: string): readonly string[] {
  return stderr.split('\n').filter(line => line.startsWith('warning:'))
}

describe('宣言の値が違う 2 つのテーマの Slidev のプロジェクト', () => {
  it('テーマが Test Sans の Slidev のプロジェクトでは、宣言した書体と文字サイズ 18・15・14・11・10 を基準に警告する', async () => {
    await explains('`drawio url` のテーマの宣言に基づく警告のテストです。宣言した書体と文字サイズを持つ Slidev のプロジェクトの図の場合に、結果の `theme` が宣言どおりになることを確認します。書体の警告 4 件とサイズの警告 1 件を出して、終了コードが 3 になることも確認します。')
    const project = givenStepSync('Test Sans を宣言したテーマの Slidev のプロジェクトがある', () => makeProject('talk-test', makeTheme('test-sans')))
    const { execution, theme, stderr } = await whenStep('Slidev のプロジェクトの図の URL を求める', async () => await run(diagramIn(project)))

    thenStepSync('結果の theme が宣言した書体とサイズの値になる', () => {
      expect(theme).toEqual({
        source: 'project',
        name: TEST_THEME_NAME,
        fonts: { body: ['Test Sans'], eastAsian: 'Test Sans JP' },
        fontSizes: { heading: 18, headingSm: 15, body: 14, bodySm: 11, label: 10 },
      })
    })
    thenStepSync('書体の警告 4 件とサイズの警告 1 件が標準エラー出力に出る', () => {
      const warnings = warnLines(stderr)
      // 3 セルすべての書体、ja の和文の書体、16px のサイズ
      expect(warnings.filter(line => line.includes('first font'))).toHaveLength(3)
      expect(warnings.filter(line => line.includes('has no Test Sans JP'))).toHaveLength(1)
      const sizeWarnings = warnings.filter(line => line.includes('not a theme size'))
      expect(sizeWarnings).toHaveLength(1)
      expect(sizeWarnings[0]).toContain('mxCell id=s16')
    })
    thenStepSync('警告の件数が警告の行の数と一致する', () => {
      expect(execution.warningCount).toBeGreaterThan(0)
      expect(execution.warningCount).toBe(warnLines(stderr).length)
    })
  })

  it('既定と同じ書体を宣言した Slidev のプロジェクトでは、書体の警告を出さず、文字サイズの警告だけを出す', async () => {
    await explains('`drawio url` のテーマの宣言に基づく警告のテストです。宣言の書体が既定と同じ場合に、書体の警告を出さず、文字サイズの警告が `ja` と `s14` の 2 件になり、終了コードが 3 になることを確認します。')
    const project = givenStepSync('既定と同じ書体を宣言したテーマの Slidev のプロジェクトがある', () => makeProject('talk-default-fonts', makeTheme('two-fonts', TWO_FONTS)))
    const { execution, theme, stderr } = await whenStep('Slidev のプロジェクトの図の URL を求める', async () => await run(diagramIn(project)))

    thenStepSync('結果の theme が宣言した書体とサイズの値になる', () => {
      expect(theme).toEqual({
        source: 'project',
        name: TEST_THEME_NAME,
        fonts: { body: ['Inter', 'Noto Sans JP'], eastAsian: 'Noto Sans JP' },
        fontSizes: { heading: 16, headingSm: 13, body: 12, bodySm: 10, label: 9 },
      })
    })
    thenStepSync('書体の警告が無く、サイズの警告が ja と s14 の 2 件だけ出る', () => {
      const warnings = warnLines(stderr)
      expect(warnings.filter(line => /first font|font list/.test(line))).toEqual([])
      expect(warnings.filter(line => line.includes('not a theme size')).map(line => /mxCell id=(\w+)/.exec(line)?.[1] ?? '').toSorted(compareStrings)).toEqual(['ja', 's14'])
      expect(execution.warningCount).toBeGreaterThan(0)
    })
  })

  it('宣言に合う図は警告 0', async () => {
    await explains('`drawio url` の書体とサイズの検証のテストです。Slidev のプロジェクトのテーマの宣言と合う書体とサイズの図の場合は、標準エラー出力へ何も出力せず、警告が 0 件であることを確認します。')
    const project = givenStepSync('Test Sans を宣言したテーマの Slidev のプロジェクトがある', () => makeProject('talk-test', makeTheme('test-sans')))
    const xml = diagram(cell('a', 'Alpha', 14, 'html=1;fontFamily=Test Sans;'), cell('b', '構成', 18, 'html=1;whiteSpace=wrap;fontFamily=Test Sans, Test Sans JP;'))
    const { execution, stderr } = await whenStep('宣言に合う図の URL を求める', async () => await run(diagramIn(project, xml)))
    thenStepSync('標準エラー出力が空で警告が 0 件になる', () => {
      expect(stderr).toBe('')
      expect(execution.warningCount).toBe(0)
    })
  })
})

describe('Slidev のプロジェクトの外', () => {
  const POSTER = diagram(
    cell('big', 'Title', 52, 'html=1;fontFamily=Inter;'),
    cell('plain', 'Plain', 52, 'html=1;fontFamily=sans-serif;'),
  )

  it('theme 無しは既定値で、書体だけを確かめる。data.theme に name と fontSizes を載せない', async () => {
    await explains('`drawio url` のテーマの決め方のテストです。テーマを指定せず Slidev のプロジェクトの外にある図の場合は、既定の宣言で書体だけを検証し、結果の `theme` へ `name` と `fontSizes` を含めないことを確認します。')
    const input = givenStepSync('Slidev のプロジェクトの外にポスターの図が置かれている', () => writeDiagram(path.join(state.root, 'outside'), POSTER, 'poster.drawio'))
    const { execution, theme, stderr } = await whenStep('theme を指定せず図の URL を求める', async () => await run(input))

    thenStepSync('結果の theme が既定の書体だけになる', () => {
      expect(theme).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
    })
    thenStepSync('書体の警告が 1 件でサイズを確かめていない', () => {
      expect(warnLines(stderr)).toHaveLength(1)
      expect(stderr).toContain('mxCell id=big')
      expect(stderr).toContain('the default font')
      expect(stderr).not.toContain('52px')
      expect(execution.warningCount).toBeGreaterThan(0)
    })
  })

  it('`public/` の外の図は、祖先に `slides.md` があっても既定の宣言を使う', async () => {
    await explains('`drawio url` のテーマの決め方のテストです。Slidev のプロジェクトの `public/` の外にある図の場合に、祖先に `slides.md` があっても、結果の `theme.source` が `default` になることを確認します。')
    const project = givenStepSync('Test Sans を宣言したテーマの Slidev のプロジェクトがある', () => makeProject('talk-test', makeTheme('test-sans')))
    const input = givenStepSync('Slidev のプロジェクトの public の外に図が置かれている', () => writeDiagram(path.join(project, '.pecotv', 'work'), CHECK_XML))
    const { theme } = await whenStep('図の URL を求める', async () => await run(input))
    thenStepSync('theme.source が default になる', () => {
      expect(theme.source).toBe('default')
    })
  })

  it('theme にテーマの Slidev のプロジェクトを渡すと、その宣言で書体とサイズを確かめる', async () => {
    await explains('`drawio url` の `theme` オプションのテストです。テーマの Slidev のプロジェクトを `theme` へ指定した場合は、その宣言に基づく書体とサイズの警告を表示し、`theme.source` が `option` になることを確認します。')
    const project = givenStepSync('Test Sans を宣言したテーマの Slidev のプロジェクトがある', () => makeProject('talk-test', makeTheme('test-sans')))
    const input = givenStepSync('Slidev のプロジェクトの外にポスターの図が置かれている', () => writeDiagram(path.join(state.root, 'outside'), POSTER, 'poster.drawio'))
    const { theme, stderr } = await whenStep('theme に Slidev のプロジェクトを渡して図の URL を求める', async () => await run(input, { theme: project }))

    thenStepSync('theme が option 由来の名前とサイズを持つ', () => {
      expect(theme.source).toBe('option')
      expect(theme.name).toBe(TEST_THEME_NAME)
      expect(theme.fontSizes).toEqual(TEST_SANS.fontSizes)
    })
    thenStepSync('2 つのセルの書体とサイズの警告がある', () => {
      const warnings = warnLines(stderr)
      expect(warnings.some(line => line.includes('id=big') && /first font|font list/.test(line))).toBe(true)
      expect(warnings.some(line => line.includes('id=big') && line.includes('52px'))).toBe(true)
      expect(warnings.some(line => line.includes('id=plain') && /first font|font list/.test(line))).toBe(true)
      expect(warnings.some(line => line.includes('id=plain') && line.includes('52px'))).toBe(true)
    })
  })

  it('theme はテーマ root（pecot-theme.json を持つ dir）も受ける。相対パスは currentDirectory を基準にする', async () => {
    await explains('`drawio url` の `theme` オプションのテストです。テーマの root（`pecot-theme.json` を持つディレクトリ）を相対パスで指定した場合に、`currentDirectory` を基準に解決し、宣言の書体が結果に含まれることを確認します。')
    const themeRoot = givenStepSync('テーマの root がある', () => makeTheme('test-sans'))
    const input = givenStepSync('Slidev のプロジェクトの外にポスターの図が置かれている', () => writeDiagram(path.join(state.root, 'outside'), POSTER, 'poster.drawio'))
    const { theme } = await whenStep('theme にテーマの root の相対パスを渡して図の URL を求める', async () => await run(input, { theme: path.relative(state.root, themeRoot) }))
    thenStepSync('theme が option 由来の名前と書体を持つ', () => {
      expect(theme.source).toBe('option')
      expect(theme.name).toBe(TEST_THEME_NAME)
      expect(theme.fonts).toEqual({ body: ['Test Sans'], eastAsian: 'Test Sans JP' })
    })
  })

  it('theme file:<dir> は pecot-theme.json を直接読み、取得（install）を呼ばない', async () => {
    await explains('`drawio url` の `theme` オプションのテストです。`file:` で始まるディレクトリを指定した場合に、`pecot-theme.json` を直接読み込み、テーマの取得処理を呼び出さないことを確認します。')
    const themeRoot = givenStepSync('テーマの root がある', () => makeTheme('test-sans'))
    const fetchTheme = vi.fn<FetchTheme>().mockRejectedValue(new Error('呼ばれない'))
    const input = givenStepSync('Slidev のプロジェクトの外にポスターの図が置かれている', () => writeDiagram(path.join(state.root, 'outside'), POSTER, 'poster.drawio'))
    const { theme } = await whenStep('theme に file: の指定を渡して図の URL を求める', async () => await run(input, { theme: `file:${themeRoot}` }, { fetchTheme }))

    thenStepSync('取得が呼ばれず、theme が宣言から読まれた', () => {
      expect(fetchTheme).not.toHaveBeenCalled()
      expect(theme).toMatchObject({ source: 'option', name: TEST_THEME_NAME, fontSizes: TEST_SANS.fontSizes })
    })
  })

  it('theme git+...#tag は fetchTheme で置き場から取り、signal と置き場を渡す。取得の警告は [info] で stderr へ', async () => {
    await explains('`drawio url` の `theme` オプションのテストです。`git+` で始まるタグつきの指定の場合に、`fetchTheme` を 1 回呼び出して置き場と `signal` を渡し、取得時の警告を標準エラー出力へ `[info]` で表示することを確認します。')
    const themeRoot = givenStepSync('テーマの root がある', () => makeTheme('test-sans'))
    const fetchTheme = vi.fn<FetchTheme>().mockImplementation((_spec, options) => {
      options.warn?.('キャッシュを使います')
      return Promise.resolve({ name: TEST_THEME_NAME, directory: themeRoot, reused: true })
    })
    const controller = new AbortController()
    const input = givenStepSync('Slidev のプロジェクトの外にポスターの図が置かれている', () => writeDiagram(path.join(state.root, 'outside'), POSTER, 'poster.drawio'))
    const spec = 'git+file:///themes/test-sans.git#v1.0.0'
    const { theme, stderr, execution } = await whenStep('theme に git+ のタグ付きの指定を渡して図の URL を求める', async () => await run(input, { theme: spec }, { fetchTheme, signal: controller.signal }))

    thenStepSync('fetchTheme が 1 回だけ、指定の spec とオプションで呼ばれる', () => {
      expect(fetchTheme).toHaveBeenCalledTimes(1)
      const [passedSpec, passedOptions] = fetchTheme.mock.calls[0] ?? []
      expect(passedSpec).toEqual({ kind: 'git', url: 'file:///themes/test-sans.git', tag: 'v1.0.0' })
      expect(passedOptions).toMatchObject({ storeRoot: path.join(state.root, 'store'), dependencyRoot: PLUGIN_ROOT, signal: controller.signal })
    })
    thenStepSync('theme が取得できた値を持ち、標準エラーはキャッシュの注意だけを出して警告を出さない', () => {
      expect(theme).toMatchObject({ source: 'option', name: TEST_THEME_NAME, fontSizes: TEST_SANS.fontSizes })
      expect(stderr).toContain('note: キャッシュを使います')
      expect(warnLines(stderr).every(line => !line.includes('キャッシュ'))).toBe(true)
      expect(execution.warningCount).toBe(warnLines(stderr).length)
    })
  })

  it('theme は図の祖先の Slidev のプロジェクトより優先する', async () => {
    await explains('`drawio url` のテーマの優先順位のテストです。`theme` を指定した場合に、図の祖先の Slidev のプロジェクトのテーマよりも指定したテーマの宣言を使うことを確認します。')
    const { projectTest, twoFonts } = givenStepSync('Test Sans の Slidev のプロジェクトと、既定と同じ書体のテーマの root がある', () => ({
      projectTest: makeProject('talk-test', makeTheme('test-sans')),
      twoFonts: makeTheme('two-fonts', TWO_FONTS),
    }))
    const { theme } = await whenStep('theme を指定して Slidev のプロジェクトの図の URL を求める', async () => await run(diagramIn(projectTest), { theme: twoFonts }))
    thenStepSync('指定したテーマの宣言が使われた', () => {
      expect(theme.source).toBe('option')
      expect(theme.fonts.body).toEqual(['Inter', 'Noto Sans JP'])
    })
  })

  it('宣言の無いテーマは既定値で続け、欠落は [info] にして 警告の件数に数えない', async () => {
    await explains('`drawio url` の宣言のないテーマのテストです。`pecot-theme.json` が存在しないテーマを指定した場合に、既定の宣言で処理を続け、欠落を `[info]` として表示し、警告の件数には数えないことを確認します。')
    const themeRoot = givenStepSync('宣言を外したテーマの root がある', () => {
      const root = makeTheme('no-declaration')
      rmSync(path.join(root, 'pecot-theme.json'))
      return root
    })
    const xml = diagram(cell('a', 'Alpha', 12, 'html=1;fontFamily=sans-serif;'))
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside'), xml, 'a.drawio'))
    const { theme, stderr, execution } = await whenStep('宣言の無いテーマを指定して図の URL を求める', async () => await run(input, { theme: `file:${themeRoot}` }))

    thenStepSync('theme が既定の宣言で続いている', () => {
      expect(theme).toMatchObject({ source: 'option', name: TEST_THEME_NAME, fonts: { body: ['sans-serif'] }, fontSizes: { heading: 16, headingSm: 13, body: 12, bodySm: 10, label: 9 } })
    })
    thenStepSync('欠落が note で、警告に数えられていない', () => {
      expect(stderr).toContain('note:')
      expect(stderr).toContain('pecot-theme.json')
      expect(warnLines(stderr)).toEqual([])
      expect(execution.warningCount).toBe(0)
    })
  })

  it('schema 違いの宣言の警告も [info] で、警告の件数に数えない', async () => {
    await explains('`drawio url` の `schema` の版が異なる宣言のテストです。宣言の `schema` が未対応の版の場合に、警告を `[info]` として表示し、警告の件数には数えないことを確認します。')
    const themeRoot = givenStepSync('schema が 2 の宣言を持つテーマの root がある', () => makeTheme('future', { schema: 2 }))
    const xml = diagram(cell('a', 'Alpha', 12, 'html=1;fontFamily=sans-serif;'))
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside'), xml, 'a.drawio'))
    const { stderr, execution } = await whenStep('schema 違いのテーマを指定して図の URL を求める', async () => await run(input, { theme: themeRoot }))
    thenStepSync('警告が note で、件数に数えられていない', () => {
      expect(stderr).toContain('note:')
      expect(warnLines(stderr)).toEqual([])
      expect(execution.warningCount).toBe(0)
    })
  })
})

describe('テーマを参照していない Slidev のプロジェクトと、解けないテーマ', () => {
  it('theme: none の Slidev のプロジェクトは、出力を書かない場合に既定値で続け、[info] でテーマの指定の方法を案内する', async () => {
    await explains('`drawio url` の、テーマを参照していない Slidev のプロジェクトのテストです。`slides.md` の `theme` が `none` の Slidev のプロジェクトの場合に、既定の宣言で処理を続けることを確認します。テーマの指定の方法を案内する `[info]` を表示することも確認します。')
    const input = givenStepSync('theme: none の slides.md を持つ Slidev のプロジェクトに図が置かれている', () => placeLegacyDiagram())
    const { theme, stderr, execution } = await whenStep('出力を書かずに図の URL を求める', async () => await run(input, {}, {}))
    thenStepSync('theme が既定値を指し、slide_sync を案内する note が出て、警告が 0 件になる', () => {
      expect(theme).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
      expect(stderr).toContain('note:')
      expect(stderr).toContain('slide_sync')
      expect(execution.warningCount).toBe(0)
    })
  })

  it('slides.md の YAML の誤りで theme を読み取れない Slidev のプロジェクトは、既定値で続け、[info] で slides.md の修正を案内する', async () => {
    await explains('`drawio url` のテーマを読み取れない Slidev のプロジェクトのテストです。`slides.md` の `title` の引用符が閉じていない場合に、既定の宣言で処理を続け、`slides.md` の修正を `[info]` で案内し、`slide_sync` を案内しないことを確認します。')
    const input = givenStepSync('title の引用符が閉じていない slides.md を持つ Slidev のプロジェクトに図が置かれている', () => {
      const diagramPath = placeLegacyDiagram()
      writeFileSync(path.join(state.root, 'talk-legacy', 'slides.md'), '---\ntitle: "Sales\ntheme: acme\n---\n')
      return diagramPath
    })
    const { theme, stderr, execution } = await whenStep('出力を書かずに図の URL を求める', async () => await run(input, {}, {}))
    thenStepSync('theme が既定値を指し、slides.md の修正を案内する note が出て、警告が 0 件になる', () => {
      expect(theme).toEqual({ source: 'default', fonts: { body: ['sans-serif'] } })
      expect(stderr).toContain('note:')
      expect(stderr).toContain('fix the YAML frontmatter of')
      expect(stderr).not.toContain('slide_sync')
      expect(execution.warningCount).toBe(0)
    })
  })

  it('theme: none の Slidev のプロジェクトは、出力と PNG を書く場合でも止まらない', async () => {
    await explains('`drawio url` の、テーマを参照していない Slidev のプロジェクトのテストです。`slides.md` の `theme` が `none` の Slidev のプロジェクトに、出力と PNG の書き出しを指定した場合に、止まらず出力と PNG を作り、警告が 0 件であることを確認します。')
    const input = givenStepSync('theme: none の slides.md を持つ Slidev のプロジェクトに図が置かれている', () => placeLegacyDiagram())
    const output = path.join(path.dirname(input), 'check.html')
    const pngs: string[] = []
    const capturePng = vi.fn<CapturePng>().mockImplementation((_xml, png) => {
      pngs.push(png)
      return Promise.resolve([])
    })
    const written = await whenStep('出力と PNG を書いて図の URL を求める', async () => await executeDrawioUrl(input, { mode: 'view', png: true, output }, dependencies({ capturePng })))
    thenStepSync('出力と PNG が作られ、警告が 0 件になる', () => {
      expect(existsSync(output)).toBe(true)
      expect(pngs).toEqual([path.join(path.dirname(output), 'check.png')])
      expect(written.warningCount).toBe(0)
    })
  })

  it('`node_modules` にテーマがない場合は、`theme-unlinked` で止まり、HTML と PNG を作らない', async () => {
    await explains('`drawio url` のテーマが張られていない場合のテストです。`node_modules` にテーマがない Slidev のプロジェクトの場合に、`theme-unlinked` の終了コード 1 で失敗することを確認します。HTML を書き出さず、PNG の撮影を呼ばないことも確認します。')
    const project = givenStepSync('node_modules のテーマを消した Slidev のプロジェクトがある', () => {
      const made = makeProject('talk-unlinked', makeTheme('test-sans'))
      rmSync(path.join(made, 'node_modules', TEST_THEME_NAME), { recursive: true })
      return made
    })
    const input = diagramIn(project)
    const output = path.join(path.dirname(input), 'check.html')
    const capturePng = vi.fn<CapturePng>().mockResolvedValue([])

    const error = await whenStep('出力と PNG を指定して図の URL を求め、拒否された理由を受け取る', async () => await rejectionOf(executeDrawioUrl(input, { mode: 'view', png: true, output }, dependencies({ capturePng }))))
    thenStepSync('ThemeResolveError が theme-unlinked の理由で投げられ、HTML が作られない', () => {
      expect(error).toBeInstanceOf(ThemeResolveError)
      expect(errorToReason(error)).toBe('theme-unlinked')
    })
    thenStepSync('HTML が作られず、PNG の撮影が呼ばれず、ThemeFetchError が投げられる', () => {
      expect(existsSync(output)).toBe(false)
      expect(capturePng).not.toHaveBeenCalled()
    })
  })

  it('取得の失敗は theme-<reason>', async () => {
    await explains('`drawio url` のテーマの取得に失敗した場合のテストです。`fetchTheme` が `ThemeFetchError` で失敗した場合に、例外の理由が `theme-tag` になることを確認します。')
    const fetchTheme = vi.fn<FetchTheme>().mockRejectedValue(new ThemeFetchError('タグがありません', 'tag'))
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside')))
    const error = await whenStep('取得が失敗する git+ の指定で図の URL を求め、拒否された理由を受け取る', async () => await rejectionOf(run(input, { theme: 'git+file:///x.git#v9.9.9' }, { fetchTheme })))
    thenStepSync('ThemeFetchError が theme-tag の理由で投げられる', () => {
      expect(error).toBeInstanceOf(ThemeFetchError)
      expect(errorToReason(error)).toBe('theme-tag')
    })
  })

  it('宣言の誤り（形の誤り）は theme-invalid-shape', async () => {
    await explains('`drawio url` の宣言の検証のテストです。テーマの宣言の形が不正な場合に、`ThemeDeclarationError` が発生し、理由が `theme-invalid-shape` になることを確認します。')
    const themeRoot = givenStepSync('形の不正な宣言を持つテーマの root がある', () => makeTheme('broken', { schema: 1, fonts: { body: [] } }))
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside')))
    const error = await whenStep('形の不正な宣言のテーマで図の URL を求め、拒否された理由を受け取る', async () => await rejectionOf(run(input, { theme: themeRoot })))
    thenStepSync('ThemeDeclarationError が theme-invalid-shape の理由で投げられる', () => {
      expect(error).toBeInstanceOf(ThemeDeclarationError)
      expect(errorToReason(error)).toBe('theme-invalid-shape')
    })
  })

  it('指定の誤り（ThemeSpecError）は theme-tag-required', async () => {
    await explains('`drawio url` の `theme` の指定の検証のテストです。タグのない `git+` の指定の場合に、`ThemeSpecError` が発生し、理由が `theme-tag-required` になることを確認します。')
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside')))
    const error = await whenStep('タグのない git+ の指定で図の URL を求め、拒否された理由を受け取る', async () => await rejectionOf(run(input, { theme: 'git+https://example.com/x.git' })))
    thenStepSync('ThemeSpecError が theme-tag-required の理由で投げられる', () => {
      expect(error).toBeInstanceOf(ThemeSpecError)
      expect(errorToReason(error)).toBe('theme-tag-required')
    })
  })

  it('slides.md も pecot-theme.json も無いパスは invalid-theme の usage error', async () => {
    await explains('`drawio url` の `theme` の指定の検証のテストです。`slides.md` と `pecot-theme.json` が存在しないパスの場合は、`DrawioUrlUsageError` が発生し、理由が `invalid-theme` になることを確認します。')
    const empty = path.join(state.root, 'empty')
    const input = givenStepSync('空のディレクトリと、Slidev のプロジェクトの外の図がある', () => {
      mkdirSync(empty)
      return writeDiagram(path.join(state.root, 'outside'))
    })
    const error = await whenStep('空のディレクトリを theme に渡して図の URL を求め、拒否された理由を受け取る', async () => await rejectionOf(run(input, { theme: empty })))
    thenStepSync('DrawioUrlUsageError が invalid-theme の理由で投げられる', () => {
      expect(error).toBeInstanceOf(DrawioUrlUsageError)
      expect(errorToReason(error)).toBe('invalid-theme')
    })
  })

  it('file: の指定先に pecot-theme.json も package.json も無ければ invalid-theme', async () => {
    await explains('`drawio url` の `theme` の指定の検証のテストです。`file:` の指定先へ宣言と `package.json` が存在しない場合は、`DrawioUrlUsageError` が発生し、理由が `invalid-theme` になることを確認します。')
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside')))
    const error = await whenStep('存在しない file: の指定で図の URL を求め、拒否された理由を受け取る', async () => await rejectionOf(run(input, { theme: `file:${path.join(state.root, 'missing')}` })))
    thenStepSync('DrawioUrlUsageError が invalid-theme の理由で投げられる', () => {
      expect(error).toBeInstanceOf(DrawioUrlUsageError)
      expect(errorToReason(error)).toBe('invalid-theme')
    })
  })

  it('テーマの root の `package.json` を読めないときは、ディレクトリ名をテーマの名前にする', async () => {
    await explains('`drawio url` のテーマの名前の決め方のテストです。テーマの root の `package.json` が JSON として不正な場合に、`theme.name` がディレクトリ名になることを確認します。')
    const themeRoot = givenStepSync('package.json が不正な JSON のテーマの root がある', () => {
      const root = makeTheme('broken-package')
      writeFileSync(path.join(root, 'package.json'), '{')
      return root
    })
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside')))
    const { theme } = await whenStep('file: の指定で図の URL を求める', async () => await run(input, { theme: `file:${themeRoot}` }))
    thenStepSync('テーマの名前がディレクトリ名になる', () => {
      expect(theme.name).toBe('broken-package')
    })
  })

  it('テーマ以外の例外の reason は unknown', async () => {
    await explains('`errorToReason` の理由の分類のテストです。テーマに関係しない例外を渡した場合に、理由が `unknown` になることを確認します。')
    const input = givenStepSync('errorToReason に渡す入力がある', () => [new Error('予期しない失敗')] satisfies Parameters<typeof errorToReason>)
    const reason = whenStepSync('テーマに関係しない例外の理由を求める', () => errorToReason(...input))
    thenStepSync('理由が unknown になる', () => {
      expect(reason).toBe('unknown')
    })
  })

  it('置き場を決められない git の指定は theme-unknown', async () => {
    await explains('`drawio url` のテーマの取得先の検証のテストです。取得先の置き場を決められない `git+` の指定の場合に、`DrawioUrlRuntimeError` が発生し、理由が `theme-unknown` になることを確認します。')
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside')))
    const error = await whenStep('置き場の無い状態で git+ の指定の図の URL を求め、拒否された理由を受け取る', async () => await rejectionOf(run(input, { theme: 'git+file:///x.git#v1.0.0' }, { themeStoreRoot: NO_STORE_ROOT })))
    thenStepSync('DrawioUrlRuntimeError が theme-unknown の理由で投げられる', () => {
      expect(error).toBeInstanceOf(DrawioUrlRuntimeError)
      expect(errorToReason(error)).toBe('theme-unknown')
    })
  })
})

describe('PNG の書体', () => {
  it('`capturePng` に、宣言の書体（`body` と `eastAsian`）を渡す', async () => {
    await explains('`drawio url` の PNG の撮影のテストです。Slidev のプロジェクトの図で PNG を撮影する場合に、`capturePng` を 1 回呼び、宣言した本文の書体と東アジア文字の書体を渡すことを確認します。')
    const project = givenStepSync('Test Sans を宣言したテーマの Slidev のプロジェクトがある', () => makeProject('talk-test', makeTheme('test-sans')))
    const input = diagramIn(project)
    const capturePng = vi.fn<CapturePng>().mockResolvedValue([])
    await whenStep('PNG ありで図の URL を求める', async () => {
      await executeDrawioUrl(input, { mode: 'view', png: true, output: path.join(path.dirname(input), 'check.html') }, dependencies({ capturePng }))
    })
    thenStepSync('撮影が 1 回で、渡された書体が宣言どおりになる', () => {
      expect(capturePng).toHaveBeenCalledTimes(1)
      expect(capturePng.mock.calls[0]?.[2]).toEqual(['Test Sans', 'Test Sans JP'])
    })
  })

  it('図で使用しているテーマの書体を読み込めないと、その書体の名前だけを警告し、PNG の作成は成功にする', async () => {
    await explains('`drawio url` の PNG の撮影のテストです。`capturePng` が、図で使用していない書体も含めて読み込みの失敗を返す場合の動作を確認します。使用している `Test Sans` だけを警告し、`pngFailed` を `false` にすることを確認します。')
    const project = givenStepSync('Test Sans を宣言したテーマの Slidev のプロジェクトがある', () => makeProject('talk-test', makeTheme('test-sans')))
    const input = diagramIn(project, diagram(cell('a', 'Alpha', 14, 'html=1;whiteSpace=wrap;fontFamily=Test Sans, sans-serif;')))
    const capturePng = vi.fn<CapturePng>().mockResolvedValue(['Test Sans', 'Test Sans JP'])
    const execution = await whenStep('PNG ありで図の URL を求める', async () => await executeDrawioUrl(input, { mode: 'view', png: true, output: path.join(path.dirname(input), 'check.html') }, dependencies({ capturePng })))
    thenStepSync('Test Sans の警告が 1 件だけあり、PNG の作成は成功になる', () => {
      const warnings = warnLines(state.stderr.chunks.join(''))
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('cannot load the theme font "Test Sans"')
      expect(execution.warningCount).toBe(1)
      expect(execution.data['pngFailed']).toBe(false)
    })
  })

  it('Slidev のプロジェクトの外で theme 無しなら既定の書体を渡す', async () => {
    await explains('`drawio url` の PNG の撮影のテストです。Slidev のプロジェクトの外でテーマを指定しない場合に、`capturePng` へ既定の書体 `sans-serif` を渡すことを確認します。')
    const input = givenStepSync('Slidev のプロジェクトの外に図が置かれている', () => writeDiagram(path.join(state.root, 'outside')))
    const capturePng = vi.fn<CapturePng>().mockResolvedValue([])
    await whenStep('theme を指定せず PNG ありで図の URL を求める', async () => {
      await executeDrawioUrl(input, { mode: 'view', png: true, output: path.join(state.root, 'outside', 'check.html') }, dependencies({ capturePng }))
    })
    thenStepSync('渡された書体が既定になる', () => {
      expect(capturePng.mock.calls[0]?.[2]).toEqual(['sans-serif'])
    })
  })
})
