// slide 系 4 ツールのハンドラのコンポーネント統合テスト。tools/list 側の契約は src/mcp/tests/contract.test.ts が pin し、ここはハンドラを直接呼んだときの ToolResult への写像だけを見る。
// 子プロセスとブラウザは起こさず、SlidevRunner・SlidevPptxPipeline・EslintRunner は fake にする。
// slide_sync と slide_lint の pluginRoot は依存ルートだけを持つので、自動 deck lint は skipped に畳まれる（観測対象）。

// SpawnResult 契約上 exitCode / signal は null を取り得るため、本ファイルで no-null を許可する。
/* eslint-disable unicorn/no-null */
// fs path も全て tmpdir 由来でリテラルではない。
/* eslint-disable security/detect-non-literal-fs-filename */
// SDK の CallToolResult / ToolDefinition と test stub はいずれも mutable メンバを持つ。
// そのため prefer-readonly-parameter-types は本ファイル全体で外す (src/mcp/tests/_client.ts と同じ扱い)。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'

import type { CallToolResult } from '@modelcontextprotocol/server'
import type { SlideCreateDependencies } from '../../../commands/slidev-project/create.js'
import type { SlideLintDependencies } from '../../../commands/slidev-project/lint.js'
import type { SlideSyncDependencies } from '../../../commands/slidev-project/sync.js'
import type { SlideConvertDependencies } from '../../../commands/slidev-to-pptx/convert.js'
import type {
  PptxArchive,
  SlidevPptxPipeline,
  SlidevRunner,
  XmlEngine,
} from '../../../domain/_shared/ports.js'
import type { EslintRunner } from '../../../domain/slidev-project/lint.js'
import { DEFAULT_THEME_DECLARATION } from '../../../domain/slidev-theme/defaults.js'
import { PipelineRuntimeError } from '../../../domain/slidev-to-pptx/errors.js'
import { YauzlYazlPptxArchive } from '../../../infra/pptx-ooxml/archive.js'
import { XmldomXmlEngine } from '../../../infra/pptx-ooxml/xml-engine.js'
import type { ToolCallContext, ToolDefinition } from '../../server.js'
import { seedDependencyRoot } from '../../../../tests/_helpers/dependency-probes.js'
import { copyFixtureTheme, FIXTURE_THEMES } from '../../../../tests/_helpers/theme-fixtures.js'
import { verifies } from '../../../../tests/_helpers/verifies.js'
import { expectDeclaredOutput, withOutputCheck } from './_output.js'
import { snapshotTree } from './tree-snapshot.js'
import {
  slideConvertTool,
  slideCreateTool,
  slideLintTool,
  slideSyncTool,
  slideTools,
} from '../slide.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
// 単スライド PPTX の実 fixture。fake pipeline の出力としてそのまま置く。
const DUMMY_PPTX = path.join(CLI_ROOT, 'tests', 'fixtures', 'pptx', 'dummy.pptx')

/**
tools/call の第 2 引数。ハンドラは progress と cancel を見ないため、最小限だけ埋める。
progress ハートビートは server.ts 側が包む責務で、ハンドラの関知するところではない。
*/
const TOOL_CALL: ToolCallContext = { signal: new AbortController().signal }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function call(
  tool: ToolDefinition,
  arguments_: Readonly<Record<string, unknown>>,
): Promise<CallToolResult> {
  const result = await tool.handler(arguments_, TOOL_CALL)
  await expectDeclaredOutput(tool, result)
  return result
}

function structuredOf(result: CallToolResult): Record<string, unknown> {
  const structured = result.structuredContent
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
  return structured
}

function dataOf(result: CallToolResult): Record<string, unknown> {
  return structuredOf(result)
}

function sentenceOf(result: { readonly content?: unknown }): string {
  const content: unknown = result.content
  const first: unknown = Array.isArray(content) ? content[0] : undefined
  return isRecord(first) && typeof first['text'] === 'string' ? first['text'] : ''
}

/**
structuredContent の任意フィールドを文字列として取り出す (未捕捉なら空文字)。
*/
function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

const temporaryRoot = useTemporaryDirectory('pecotv-test-slide-')
// slide_convert の実行時ガードは playwright の browsers root を見る。そのため取得済みの一時ディレクトリへ向ける。
// ガード自体は chromium-guard.test.ts が見る。
vi.mock('playwright', async () => {
  const { launchablePlaywright } = await import('../../../../tests/_helpers/fake-playwright.js')
  return launchablePlaywright()
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

interface CapturedStream {
  readonly chunks: string[]
  write: (data: string) => boolean
}

function makeStream(): CapturedStream {
  const chunks: string[] = []
  return {
    chunks,
    write(data: string): boolean {
      chunks.push(data)
      return true
    },
  }
}

function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream に narrowing
  return captured as unknown as NodeJS.WritableStream
}

/**
依存ルートだけを持つ plugin root の fixture を作る。
eslint は同梱しないので、自動 deck lint は起動前に解決失敗して skipped に畳まれる。
*/
function makePluginRoot(): string {
  const pluginRoot = temporaryRoot('plugin-root')
  seedDependencyRoot(pluginRoot)
  return pluginRoot
}

const THEME_NAME = 'slidev-theme-pecotv-test-declared'

/**
fixture テーマの見せ方の分類 id を、宣言（references/_common.yaml の layout_categories）の並びのまま返す。
*/
function fixtureCategoryIds(): readonly string[] {
  const common: unknown = parse(readFileSync(path.join(FIXTURE_THEMES, 'with-declaration', 'references', '_common.yaml'), 'utf8'))
  const categories = isRecord(common) ? common['layout_categories'] : undefined
  if (!Array.isArray(categories)) throw new TypeError('_common.yaml に layout_categories が無い')
  return categories.map(entry => (isRecord(entry) ? String(entry['id']) : ''))
}

/**
fixture テーマ (宣言あり) の写しを作り、`file:` の指定を返す。
*/
function makeThemeSpec(): string {
  return copyFixtureTheme('with-declaration', temporaryRoot('theme')).spec
}

/**
slides.md だけを持つ talk-dir。sync / convert の対象として最小構成。
テーマを参照しない形 (theme 無し) で、sync の node_modules のみの張り直しは何も取得しない。
*/
function makeTalkDirectory(name: string, slidesContent = '---\ntitle: デモ\n---\n\n# hello\n'): string {
  const directory = temporaryRoot(name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'slides.md'), slidesContent, 'utf8')
  return directory
}

/**
テーマを参照する talk-dir。lint が宣言を読むため、node_modules にテーマ (fixture) を張る。
*/
function makeThemedTalkDirectory(name: string): string {
  const directory = makeTalkDirectory(name, `---\ntheme: ${THEME_NAME}\ntitle: デモ\n---\n\n# hello\n`)
  writeFileSync(
    path.join(directory, 'package.json'),
    JSON.stringify({ name, dependencies: { [THEME_NAME]: 'file:../theme' } }),
    'utf8',
  )
  const theme = copyFixtureTheme('with-declaration', temporaryRoot(`${name}-theme`))
  mkdirSync(path.join(directory, 'node_modules'), { recursive: true })
  symlinkSync(theme.directory, path.join(directory, 'node_modules', THEME_NAME), 'dir')
  return directory
}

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

function createSyncTool(pluginRoot: string): ToolDefinition {
  const dependencies: SlideSyncDependencies = {
    pluginRoot,
    stdout: asStream(makeStream()),
    stderr: asStream(makeStream()),
    themeStoreRoot: () => temporaryRoot('store'),
  }
  return slideSyncTool(() => dependencies)
}

function createLintTool(eslint: EslintRunner): ToolDefinition {
  const dependencies: SlideLintDependencies = {
    pluginRoot: makePluginRoot(),
    stdout: asStream(makeStream()),
    stderr: asStream(makeStream()),
    eslint,
  }
  return slideLintTool(() => dependencies)
}

/** eslint の `--format json` 出力を返す fake runner。子プロセスは起こさない。 */
function fakeEslint(exitCode: number, report: unknown): EslintRunner {
  return {
    run: () => Promise.resolve({
      exitCode,
      signal: null,
      stdout: JSON.stringify(report),
      stderr: '',
      timedOut: false,
    }),
  }
}

/**
呼ばれた回数を数える fake runner。
*/
function countingEslint(): { readonly runner: EslintRunner, readonly calls: () => number } {
  let count = 0
  return {
    runner: {
      run: () => {
        count += 1
        return Promise.resolve({ exitCode: 0, signal: null, stdout: '[]', stderr: '', timedOut: false })
      },
    },
    calls: () => count,
  }
}

function fakeSlidevRunner(): SlidevRunner {
  return {
    build: (projectDirectory) => {
      // 後段が dist/ の存在を前提にするため空 dir を作る。
      mkdirSync(path.join(projectDirectory, 'dist'), { recursive: true })
      return Promise.resolve({ exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false })
    },
  }
}

/**
MCP のパラメータが pipeline へどう写ったかを観測するための記録。
*/
interface PipelineCall {
  theme?: string
  cacheSkipRead: boolean
}

interface RecordingPipeline extends SlidevPptxPipeline {
  readonly calls: PipelineCall[]
}

/**
単スライド PPTX の実 fixture を staging に置くだけの fake pipeline。
*/
function fakePipeline(): RecordingPipeline {
  const calls: PipelineCall[] = []
  return {
    calls,
    convert: (arguments_) => {
      const entry: PipelineCall = { cacheSkipRead: arguments_.cacheSkipRead === true }
      if (arguments_.theme !== undefined) entry.theme = arguments_.theme
      calls.push(entry)
      arguments_.onStepProgress?.(0, 3)
      arguments_.onStepProgress?.(2, 3)
      arguments_.onStepProgress?.(3, 3)

      const slidesDirectory = path.join(arguments_.outputDirectory, 'slides')
      mkdirSync(slidesDirectory, { recursive: true })
      copyFileSync(DUMMY_PPTX, path.join(slidesDirectory, 'slide-1.pptx'))
      return Promise.resolve({
        success: true,
        slideCount: 1,
        slidesDirectory,
        errors: [],
        warnings: ['キャッシュ再利用のため要素診断をスキップしました'],
        timing: { total: 12, scan: 1, phase1: 5, phase2: 6, perSlide: { 1: 5 } },
        cache: {
          enabled: true,
          hits: 0,
          misses: 1,
          invalidated: 'none',
          perStep: [{ stepIndex: 0, key: '1', cache: 'miss' }],
        },
      })
    },
  }
}

function failingPipeline(): SlidevPptxPipeline {
  return {
    convert: () => Promise.resolve({
      success: false,
      slideCount: 0,
      slidesDirectory: '',
      errors: [{ level: 'slide', slideNumber: 1, message: '変換に失敗しました' }],
      warnings: [],
      timing: { total: 0, scan: 0, phase1: 0, phase2: 0, perSlide: {} },
    }),
  }
}

function createConvertTool(pipeline: SlidevPptxPipeline): ToolDefinition {
  const archive: PptxArchive = new YauzlYazlPptxArchive()
  const engine: XmlEngine = new XmldomXmlEngine()
  const dependencies: SlideConvertDependencies = {
    slidevRunner: fakeSlidevRunner(),
    pptxConverter: pipeline,
    archive,
    engine,
    stdout: asStream(makeStream()),
    stderr: asStream(makeStream()),
    now: () => 0,
    pluginVersion: () => 'test-plugin',
    ensureThemeLinked: () => Promise.resolve({ theme: { directory: '/theme-root' } }),
    readThemeDeclaration: () => Promise.resolve({ declaration: DEFAULT_THEME_DECLARATION, warnings: [] }),
  }
  return withOutputCheck(slideConvertTool(() => dependencies))
}

describe('slideTools', () => {
  it('4 件を既定 deps で組み立てる', async () => {
    await explains('`slideTools` が返すツールの一覧のテストです。既定の依存で組み立てた場合に、`slide_create`・`slide_convert`・`slide_sync`・`slide_lint` の順に 4 件のツールを返すことを確認します。')
    const build = givenStepSync('ツールを組み立てる slideTools がある', () => slideTools)
    const tools = whenStepSync('既定の依存で slideTools を呼ぶ', () => build())

    thenStepSync('ツール名が slide_create・slide_convert・slide_sync・slide_lint の順に並ぶ', () => {
      expect(tools.map(tool => tool.name))
        .toEqual(['slide_create', 'slide_convert', 'slide_sync', 'slide_lint'])
    })
  })
})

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

  it('生成に成功すると slide.create.done を data に載せ、生成先を projectDir に返す', async (context) => {
    await verifies(context, 'PV-SLIDE-CREATE-01')

    await explains('`slide_create` ツールの成功時の結果のテストです。有効なテーマを指定した場合に、`slide.create.done` と生成先の `projectDir` を返し、`slides.md` にテーマが書かれ、レイアウトの分類が宣言と一致することを確認します。')

    await verifies(context, 'PV-SLIDE-CREATE-02')

    await verifies(context, 'PV-SLIDE-CREATE-03')
    const projectDirectory = temporaryRoot('deck')
    const theme = givenStepSync('fixture テーマの写しを作り、file: の指定を得てある', () => makeThemeSpec())
    const result = await whenStep('fixture テーマを指定して slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), makeStream(), makeStream()), {
      project_dir: projectDirectory,
      theme,
    }))
    const structured = structuredOf(result)

    thenStepSync('エラーが無く、生成先が projectDir に返り、event が slide.create.done になる', () => {
      expect(result.isError).toBeUndefined()
      expect(structured).not.toHaveProperty('kind')
      expect(structured['projectDir']).toBe(projectDirectory)
      expect(dataOf(result)['event']).toBe('slide.create.done')
    })
    thenStepSync('テーマの名前と取得元を比べ、template を含まない', () => {
      expect(dataOf(result)['theme']).toEqual({
        name: THEME_NAME,
        spec: `file:${path.relative(projectDirectory, temporaryRoot('theme')).split(path.sep).join('/')}`,
      })
      expect(dataOf(result)).not.toHaveProperty('template')
    })
    thenStepSync('slides.md に theme の行が書かれ、レイアウトが 8 件返る', () => {
      expect(dataOf(result)['layouts']).toHaveLength(8)
      expect(readFileSync(path.join(projectDirectory, 'slides.md'), 'utf8')).toContain(`theme: ${THEME_NAME}`)
    })
    thenStepSync('レイアウトの分類が宣言の分類と一致する', () => {
      const categories = dataOf(result)['categories']
      if (!Array.isArray(categories)) throw new TypeError('slide_create が categories を返していません')
      const categoryIds = categories.map(entry => (isRecord(entry) ? entry['id'] : undefined))
      expect(categoryIds).toEqual(fixtureCategoryIds())
      const layouts = dataOf(result)['layouts']
      if (!Array.isArray(layouts)) throw new TypeError('slide_create が layouts を返していません')
      for (const entry of layouts) {
        expect(categoryIds).toContain(isRecord(entry) ? entry['category'] : undefined)
      }
    })
    thenStepSync('自動 deck lint が skipped になる', () => {
      // eslint を解決できない fixture なので、自動 deck lint は成否を変えず skipped として扱われる。
      expect(dataOf(result)['lint']).toMatchObject({ skipped: true })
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

  it('タグの無い git URL は取得に入らず usage error として exitCode 2 で返す', async (context) => {
    await verifies(context, 'PV-SLIDE-CREATE-07')
    await explains('`slide_create` ツールのテーマの指定の検証のテストです。タグのない git URL を指定した場合に、取得を始めず `theme-tag-required` のエラーを返し、生成先を作らないことを確認します。')
    const toolArguments = givenStepSync('タグの無い git URL を指定した引数がある', () => ({ project_dir: temporaryRoot('deck-no-tag'), theme: 'git+https://example.com/org/theme.git' }))
    const result = await whenStep('タグの無い git URL で slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), makeStream(), makeStream()), toolArguments))

    thenStepSync('theme-tag-required のエラーが slide.create.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.create.error', kind: 'theme-tag-required' })
    })
    thenStepSync('生成先とテーマの保管先が作られていない', () => {
      expect(existsSync(temporaryRoot('deck-no-tag'))).toBe(false)
      expect(existsSync(temporaryRoot('store'))).toBe(false)
    })
  })

  it('相対の file: は実処理前に invalid-option・exitCode 2 で返す (サーバの cwd は呼び出し元と別)', async (context) => {
    await verifies(context, 'PV-SLIDE-CREATE-08')
    await explains('`slide_create` ツールのテーマの指定の検証のテストです。`theme` に `file:` つきの相対パスを指定した場合に、実処理に進まず `invalid-option` のエラーを返し、生成先を作らないことを確認します。')
    const projectDirectory = temporaryRoot('deck-relative-theme')
    const toolArguments = givenStepSync('相対パスの file: テーマを指定した引数がある', () => ({ project_dir: projectDirectory, theme: 'file:../my-theme' }))
    const result = await whenStep('相対パスの file: テーマで slide_create を呼ぶ', async () => call(createCreateTool(makePluginRoot(), makeStream(), makeStream()), toolArguments))

    thenStepSync('invalid-option のエラーが返り、文に絶対パスを求める案内が含まれる', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.create.error', kind: 'invalid-option' })
      expect(textOf(sentenceOf(result))).toContain('must be an absolute path')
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
      expect(textOf(sentenceOf(result))).toContain('drive-relative')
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
      expect(textOf(sentenceOf(result))).toContain('/mnt/c/themes/my-theme')
      expect(structuredOf(result)['kind']).toBe('theme-unknown')
    })
  })

  it('force なしで既存ディレクトリを指すと dest-exists で返し、何も変更しない', async (context) => {
    await verifies(context, 'PV-SLIDE-CREATE-06')
    await explains('`slide_create` ツールの既存のディレクトリの扱いのテストです。`force` なしで既存のディレクトリを指定した場合に、`dest-exists` のエラーを返し、ディレクトリの中身を変更しないことを確認します。')
    const pluginRoot = makePluginRoot()
    const projectDirectory = makeTalkDirectory('existing')
    const theme = givenStepSync('fixture テーマの写しを作り、file: の指定を得てある', () => makeThemeSpec())
    const before = givenStepSync('既存の talk-dir の中身を控えてある', () => snapshotTree(projectDirectory))

    const rejected = await whenStep('force なしで既存の talk-dir を指して slide_create を呼ぶ', async () => call(createCreateTool(pluginRoot, makeStream(), makeStream()), {
      project_dir: projectDirectory,
      theme,
    }))
    thenStepSync('dest-exists のエラーが返り、talk-dir の中身が呼び出し前と一致する', () => {
      expect(structuredOf(rejected)['kind']).toBe('dest-exists')
      expect(snapshotTree(projectDirectory)).toEqual(before)
    })
  })

  it('force: true なら既存ディレクトリを指しても成功する', async () => {
    await explains('`slide_create` ツールの既存のディレクトリの扱いのテストです。`force: true` を指定した場合に、既存のディレクトリを指しても成功することを確認します。')
    const pluginRoot = makePluginRoot()
    const projectDirectory = makeTalkDirectory('existing')
    const theme = givenStepSync('fixture テーマの写しを作り、file: の指定を得てある', () => makeThemeSpec())

    const forced = await whenStep('force: true で既存の talk-dir を指して slide_create を呼ぶ', async () => call(createCreateTool(pluginRoot, makeStream(), makeStream()), {
      project_dir: projectDirectory,
      theme,
      force: true,
    }))
    thenStepSync('エラーを示す kind を含まない結果が返る', () => {
      expect(structuredOf(forced)).not.toHaveProperty('kind')
    })
  })
})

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

  it('node_modules_only の同期に成功すると slide.sync.done を返し、テーマを参照しない talk-dir では theme と migration が null になる', async () => {
    await explains('`slide_sync` ツールの `node_modules` だけを張り直す指定のテストです。テーマを参照しない talk-dir では、`slide.sync.done` を返し、`theme` と `migration` が `null` になることを確認します。')
    const talk = givenStepSync('テーマを参照しない talk-dir を作ってある', () => makeTalkDirectory('talk-sync'))
    const result = await whenStep('node_modules_only: true で slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: talk, node_modules_only: true }))
    const structured = structuredOf(result)

    thenStepSync('エラーが無く、event が slide.sync.done で、theme と migration が null になる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(dataOf(result)).toMatchObject({
        event: 'slide.sync.done',
        dir: talk,
        nodeModulesOnly: true,
        theme: null,
        migration: null,
      })
    })
  })

  it('移行済みの talk-dir は node_modules_only なしでも張り直し、message と data にテーマの name と spec を載せる', async () => {
    await explains('`slide_sync` ツールの移行済みの talk-dir のテストです。`node_modules_only` を指定しなくてもテーマを張り直し、本文と結果にテーマの名前と取得元を含めることを確認します。')
    const talk = givenStepSync('テーマを参照する移行済みの talk-dir を作ってある', () => makeThemedTalkDirectory('talk-migrated'))
    const spec = 'git+https://example.com/org/theme.git#v1.0.1'
    const directory = '/store/abc/v1.0.1/package'
    const tool = givenStepSync('テーマを張り直したと返す依存のテストダブルで slide_sync を組み立ててある', () => slideSyncTool(() => ({
      pluginRoot: makePluginRoot(),
      stdout: asStream(makeStream()),
      stderr: asStream(makeStream()),
      ensureThemeLinked: () => Promise.resolve({
        relinked: true, regenerated: false,
        theme: { name: THEME_NAME, spec, directory },
        nodeModulesTarget: '/runtime/current/node_modules',
      }),
    })))

    const result = await whenStep('node_modules_only を付けずに slide_sync を呼ぶ', async () => call(tool, { dir: talk }))
    const structured = structuredOf(result)

    thenStepSync('エラーが無く、文に同期の成功とテーマの名前・取得元が含まれる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(textOf(sentenceOf(result))).toBe(`slide_sync: succeeded (${talk}); theme: ${THEME_NAME} (${spec})`)
    })
    thenStepSync('結果の data に、テーマの名前・取得元・ディレクトリが載り、migration が null になる', () => {
      expect(dataOf(result)).toMatchObject({
        event: 'slide.sync.done',
        nodeModulesOnly: false,
        theme: { name: THEME_NAME, spec, directory },
        migration: null,
      })
    })
  })

  it('移行前の talk-dir に theme を渡すと、テーマを参照する形へ移し、消した名前を migration.removed と message に返す', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-01')
    await explains('`slide_sync` ツールの移行前の talk-dir のテストです。`theme` を指定した場合に、テーマを参照する形へ移し、削除した名前を `migration.removed` と本文に含め、`pages/` の内容を残すことを確認します。')
    const talk = givenStepSync('layouts/ と pages/cover.md を持つ移行前の talk-dir を作ってある', () => {
      const talk = makeTalkDirectory('talk-legacy')
      mkdirSync(path.join(talk, 'layouts'))
      mkdirSync(path.join(talk, 'pages'))
      writeFileSync(path.join(talk, 'pages', 'cover.md'), 'COVER')
      return talk
    })
    const theme = givenStepSync('fixture テーマの写しを作り、file: の指定を得てある', () => makeThemeSpec())

    const result = await whenStep('theme を渡して slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: talk, theme }))
    const structured = structuredOf(result)

    thenStepSync('エラー無しで消した名前とテーマを結果で比べる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(dataOf(result)).toMatchObject({
        event: 'slide.sync.done',
        nodeModulesOnly: false,
        migration: { removed: ['layouts'] },
        theme: { name: THEME_NAME },
      })
    })
    thenStepSync('文にテーマの名前と、テンプレートから消した 1 ファイル (layouts) の案内が含まれる', () => {
      expect(textOf(sentenceOf(result))).toContain(`theme: ${THEME_NAME}`)
      expect(textOf(sentenceOf(result))).toContain('migration: removed 1 files from the template (layouts)')
    })
    thenStepSync('layouts/ が消え、pages/ の中身と slides.md のテーマの行が残る', () => {
      expect(existsSync(path.join(talk, 'layouts'))).toBe(false)
      expect(readFileSync(path.join(talk, 'pages', 'cover.md'), 'utf8')).toBe('COVER')
      expect(readFileSync(path.join(talk, 'slides.md'), 'utf8')).toContain(`theme: ${THEME_NAME}`)
    })
  })

  it('移行前の talk-dir に theme を渡さないと、何も変えずに theme-required のエラーを返す', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-07')
    await explains('`slide_sync` ツールの移行前の talk-dir のテストです。`theme` を指定しない場合に、`theme-required` のエラーを返し、既存のファイルを変更しないことを確認します。')
    const talk = givenStepSync('layouts/ を持つ移行前の talk-dir を作ってある', () => {
      const talk = makeTalkDirectory('talk-legacy-no-theme')
      mkdirSync(path.join(talk, 'layouts'))
      return talk
    })

    const result = await whenStep('theme を渡さずに slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: talk }))

    thenStepSync('theme-required のエラーが slide.sync.error の event で返り、文に theme の書き方が含まれる', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.sync.error', kind: 'theme-required' })
      expect(textOf(sentenceOf(result))).toContain('theme: <theme-spec>')
    })
    thenStepSync('layouts/ が残っている', () => {
      expect(existsSync(path.join(talk, 'layouts'))).toBe(true)
    })
  })

  it('theme と node_modules_only を同時に渡すと、何も変えずに theme-with-node-modules-only のエラーを返す', async (context) => {
    await verifies(context, 'PV-SLIDE-SYNC-08')
    await explains('`slide_sync` ツールの引数の組み合わせの検証のテストです。`theme` と `node_modules_only` を同時に指定した場合に、`theme-with-node-modules-only` のエラーを返し、talk-dir を変更しないことを確認します。')
    const talk = givenStepSync('layouts/ を持つ talk-dir を作ってある', () => {
      const talk = makeTalkDirectory('talk-theme-with-node-modules-only')
      mkdirSync(path.join(talk, 'layouts'))
      return talk
    })
    const before = whenStepSync('talk-dir の中身を控える', () => snapshotTree(talk))

    const result = await whenStep('theme と node_modules_only: true を同時に渡して slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: talk, theme: makeThemeSpec(), node_modules_only: true }))

    thenStepSync('theme-with-node-modules-only のエラーが slide.sync.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.sync.error', kind: 'theme-with-node-modules-only' })
    })
    thenStepSync('talk-dir が変わっていない', () => {
      expect(snapshotTree(talk)).toEqual(before)
    })
  })

  it('theme に file: つきの相対パスを渡すと、実処理を呼ばずに invalid-option のエラーを返す', async () => {
    await explains('`slide_sync` ツールのテーマの指定の検証のテストです。`theme` に `file:` つきの相対パスを指定した場合に、`invalid-option` のエラーを返し、既存のファイルを変更しないことを確認します。')
    const talk = givenStepSync('layouts/ を持つ talk-dir を作ってある', () => {
      const talk = makeTalkDirectory('talk-relative-theme')
      mkdirSync(path.join(talk, 'layouts'))
      return talk
    })

    const result = await whenStep('相対パスの file: テーマで slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: talk, theme: 'file:../my-theme' }))

    thenStepSync('invalid-option のエラーが slide.sync.error の event で返る', () => {
      expect(structuredOf(result)).toMatchObject({ event: 'slide.sync.error', kind: 'invalid-option' })
    })
    thenStepSync('layouts/ が残っている', () => {
      expect(existsSync(path.join(talk, 'layouts'))).toBe(true)
    })
  })

  it('theme にタグのない git URL を渡すと、theme-tag-required のエラーを返す', async () => {
    await explains('`slide_sync` ツールのテーマの指定の検証のテストです。`theme` にタグのない git URL を指定した場合に、`theme-tag-required` のエラーを返すことを確認します。')
    const talk = givenStepSync('テーマを参照しない talk-dir を作ってある', () => makeTalkDirectory('talk-no-tag'))

    const result = await whenStep('タグの無い git URL で slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: talk, theme: 'git+https://example.com/org/theme.git' }))

    thenStepSync('theme-tag-required のエラーが slide.sync.error の event で返る', () => {
      expect(structuredOf(result)).toMatchObject({ event: 'slide.sync.error', kind: 'theme-tag-required' })
    })
  })

  it('slides.md がないディレクトリを渡すと、not-talk-dir のエラーを返す', async () => {
    await explains('`slide_sync` ツールの対象のディレクトリの検証のテストです。`slides.md` を持たないディレクトリを指定した場合に、`not-talk-dir` のエラーを返すことを確認します。')
    const notTalk = givenStepSync('slides.md の無いディレクトリを作ってある', () => {
      const notTalk = temporaryRoot('not-talk')
      mkdirSync(notTalk, { recursive: true })
      return notTalk
    })

    const result = await whenStep('slides.md の無いディレクトリで slide_sync を呼ぶ', async () => call(createSyncTool(makePluginRoot()), { dir: notTalk }))

    thenStepSync('not-talk-dir のエラーが slide.sync.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.sync.error', kind: 'not-talk-dir' })
    })
  })
})

describe('slide_lint', () => {
  it('dir が相対パスなら、invalid-path のエラーを返す', async () => {
    await explains('`slide_lint` ツールの入力パスの検証のテストです。`dir` に相対パスを指定した場合に、`invalid-path` のエラーと `must be an absolute path` を含む本文を返すことを確認します。')
    const toolArguments = givenStepSync('相対パスの dir を指定した引数がある', () => ({ dir: 'relative/talk' }))
    const result = await whenStep('相対パスの dir で slide_lint を呼ぶ', async () => call(createLintTool(fakeEslint(0, [])), toolArguments))

    thenStepSync('invalid-path のエラーが返り、文に絶対パスを求める案内が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(textOf(sentenceOf(result))).toContain('must be an absolute path')
    })
  })

  it('違反がなければ、outcome が clean の slide.lint.done を返す', async (context) => {
    await verifies(context, 'PV-SLIDE-LINT-03')
    await explains('`slide_lint` ツールの lint に違反がない場合のテストです。eslint の結果が違反なしの場合に、エラーにはせず、`event` が `slide.lint.done`、`outcome` が `clean` の結果を返すことを確認します。')
    const talk = givenStepSync('テーマを参照する talk-dir を作ってある', () => makeThemedTalkDirectory('talk-clean'))
    const eslint = givenStepSync('違反ゼロを返す eslint のテストダブルを用意してある', () => fakeEslint(0, [
      { filePath: path.join(talk, 'slides.md'), errorCount: 0, warningCount: 0, messages: [] },
    ]))

    const result = await whenStep('違反の無い talk-dir で slide_lint を呼ぶ', async () => call(createLintTool(eslint), { dir: talk }))
    const structured = structuredOf(result)

    thenStepSync('エラーが無く、event が slide.lint.done で outcome が clean になる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(dataOf(result)).toMatchObject({ event: 'slide.lint.done', outcome: 'clean' })
    })
  })

  it('違反があっても、エラーにせず outcome が violations の結果を返す', async (context) => {
    await verifies(context, 'PV-SLIDE-LINT-02')
    await explains('`slide_lint` ツールの lint に違反がある場合のテストです。eslint が違反を報告した場合に、違反の検出自体は成功として扱い、`slide.lint.violations` と `errorCount` を返すことを確認します。')
    const talk = givenStepSync('テーマを参照する talk-dir を作ってある', () => makeThemedTalkDirectory('talk-violations'))
    const eslint = givenStepSync('no-missing-page の違反を 1 件返す eslint のテストダブルを用意してある', () => fakeEslint(1, [
      {
        filePath: path.join(talk, 'slides.md'),
        errorCount: 1,
        warningCount: 0,
        messages: [{ ruleId: 'slidev-pages-lint/no-missing-page', message: '幽霊 src', line: 3, column: 1 }],
      },
    ]))

    const result = await whenStep('違反のある talk-dir で slide_lint を呼ぶ', async () => call(createLintTool(eslint), { dir: talk }))
    const structured = structuredOf(result)

    thenStepSync('違反の検出がエラーにならない', () => {
      // ok は「目的の実行を完了したか」なので、違反の検出自体は成功として扱う。
      expect(result.isError).toBeUndefined()
      expect(structured).not.toHaveProperty('kind')
    })
    thenStepSync('文に違反の検出が含まれ、event が slide.lint.violations で errorCount が 1 になる', () => {
      expect(textOf(sentenceOf(result))).toContain('violations found')
      expect(dataOf(result)).toMatchObject({
        event: 'slide.lint.violations',
        outcome: 'violations',
        errorCount: 1,
      })
    })
  })

  it('slides.md の無いディレクトリは、eslint を起動せず not-talk-dir の失敗を返す', async (context) => {
    await verifies(context, 'PV-SLIDE-LINT-05')
    await explains('`slide_lint` ツールの対象のディレクトリの検証のテストです。`slides.md` を持たないディレクトリを指定した場合に、eslint を起動せず、`not-talk-dir` のエラーを返すことを確認します。')
    const notTalk = givenStepSync('slides.md の無いディレクトリを作ってある', () => {
      const notTalk = temporaryRoot('lint-not-talk')
      mkdirSync(notTalk, { recursive: true })
      return notTalk
    })
    const eslint = givenStepSync('呼ばれた回数を数える eslint のテストダブルを用意してある', () => countingEslint())

    const result = await whenStep('slides.md の無いディレクトリで slide_lint を呼ぶ', async () => call(createLintTool(eslint.runner), { dir: notTalk }))

    thenStepSync('not-talk-dir のエラーが slide.lint.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.lint.error', kind: 'not-talk-dir' })
    })
    thenStepSync('eslint を起動していない', () => {
      expect(eslint.calls()).toBe(0)
    })
  })

  it('テーマを参照しない talk-dir は、eslint を起動せず theme-none の失敗を返す', async (context) => {
    await verifies(context, 'PV-SLIDE-LINT-06')
    await explains('`slide_lint` ツールのテーマの検証のテストです。テーマを参照しない talk-dir の場合に、eslint を起動せず、`theme-none` のエラーを返すことを確認します。')
    const talk = givenStepSync('theme: none の slides.md を持つ talk-dir を作ってある', () => makeTalkDirectory('lint-theme-none', '---\ntheme: none\ntitle: デモ\n---\n\n# hello\n'))
    const eslint = givenStepSync('呼ばれた回数を数える eslint のテストダブルを用意してある', () => countingEslint())

    const result = await whenStep('theme: none の talk-dir で slide_lint を呼ぶ', async () => call(createLintTool(eslint.runner), { dir: talk }))

    thenStepSync('theme-none のエラーが slide.lint.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.lint.error', kind: 'theme-none' })
    })
    thenStepSync('eslint を起動していない', () => {
      expect(eslint.calls()).toBe(0)
    })
  })

  it('talk-dir が存在しないと、dir-not-found のエラーを返す', async () => {
    await explains('`slide_lint` ツールの対象のディレクトリの検証のテストです。存在しないディレクトリを指定した場合に、`dir-not-found` のエラーを返すことを確認します。')
    const toolArguments = givenStepSync('存在しない talk-dir を指定した引数がある', () => ({ dir: temporaryRoot('no-such-talk') }))
    const result = await whenStep('存在しない talk-dir で slide_lint を呼ぶ', async () => call(createLintTool(fakeEslint(0, [])), toolArguments))

    thenStepSync('dir-not-found のエラーが slide.lint.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.lint.error', kind: 'dir-not-found' })
    })
  })

  it('eslint が異常終了すると実行失敗として返り、stderr 抜粋が message に載る', async () => {
    await explains('`slide_lint` ツールの eslint の異常終了のテストです。eslint が終了コード 2 で終了した場合に、`eslint-failed` のエラーを返し、本文に標準エラー出力の抜粋が含まれることを確認します。')
    const talk = givenStepSync('テーマを参照する talk-dir を作ってある', () => makeThemedTalkDirectory('talk-eslint-broken'))
    const broken = givenStepSync('終了コード 2 と config error を返す eslint のテストダブルを用意してある', (): EslintRunner => ({
      run: () => Promise.resolve({
        exitCode: 2,
        signal: null,
        stdout: '',
        stderr: 'config error',
        timedOut: false,
      }),
    }))

    const result = await whenStep('eslint が異常終了する状態で slide_lint を呼ぶ', async () => call(createLintTool(broken), { dir: talk }))
    const structured = structuredOf(result)

    thenStepSync('eslint-failed のエラーが返り、文に eslint の設定エラーの抜粋が含まれる', () => {
      expect(structured).toHaveProperty('kind')
      expect(textOf(sentenceOf(result))).toContain('config error')
      expect(structuredOf(result)['kind']).toBe('eslint-failed')
    })
  })
})

describe('slide_convert', () => {
  it('project_dir と out_path が相対パスなら、両方をまとめて invalid-path のエラーにする', async () => {
    await explains('`slide_convert` ツールの入力パスの検証のテストです。`project_dir` と `out_path` の両方に相対パスを指定した場合に、`invalid-path` のエラーに、2 つの指定をまとめて含めることを確認します。')
    const toolArguments = givenStepSync('相対パスの project_dir と out_path を指定した引数がある', () => ({ project_dir: 'relative/deck', out_path: 'relative/out.pptx' }))
    const result = await whenStep('相対パスの project_dir と out_path で slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), toolArguments))

    thenStepSync('invalid-path のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
    })
    thenStepSync('2 つの指定がまとめて一覧に入る', () => {
      expect(dataOf(result)['invalidPaths'])
        .toEqual(['project_dir=relative/deck', 'out_path=relative/out.pptx'])
    })
  })

  it('変換に成功すると slide.convert.done を data に載せ、出力 PPTX を output に返す', async (context) => {
    await verifies(context, 'PV-SLIDE-CONVERT-01')

    await explains('`slide_convert` ツールの成功時の結果のテストです。変換が成功した場合は、`slide.convert.done` と出力した PPTX のパスを返し、警告・所要時間・キャッシュの情報も含めることを確認します。')

    await verifies(context, 'PV-SLIDE-CONVERT-02')
    const project = givenStepSync('slides.md だけの talk-dir を作ってある', () => makeTalkDirectory('convert-ok'))
    const out = temporaryRoot('out', 'deck.pptx')

    const result = await whenStep('出力先を指定して slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), { project_dir: project, out_path: out }))
    const structured = structuredOf(result)
    const data = dataOf(result)

    thenStepSync('エラーが無く、event が slide.convert.done で、出力先が out_path と一致する', () => {
      expect(result.isError).toBeUndefined()
      expect(structured).not.toHaveProperty('kind')
      // 進捗イベントの slide.convert.start は結果ではないので data に畳まない。
      expect(data['event']).toBe('slide.convert.done')
      expect(data['output']).toBe(out)
    })
    thenStepSync('warnings がキャッシュ再利用の警告とテーマ宣言の警告の順に並び、errors が空になる', () => {
      // pipeline の警告の後に、テーマの宣言の警告 (捕捉した warning の行) が続く。
      expect(data['warnings']).toEqual([
        'キャッシュ再利用のため要素診断をスキップしました',
        expect.stringContaining('pptx.linkColor is omitted'),
        expect.stringContaining('pptx.eastAsianFont is omitted'),
      ])
      expect(data['errors']).toEqual([])
    })
    thenStepSync('timings と cache に summary の値が載る', () => {
      // timings / cache は summary に載っているときだけ足される。
      expect(data['timings']).toMatchObject({ scan: 1, phase1: 5, phase2: 6 })
      expect(data['cache']).toMatchObject({ enabled: true, hits: 0, misses: 1 })
    })
  })

  it('工程と変換の件数・割合を reportProgress へ順に流す (#1160)', async () => {
    await explains('`slide_convert` ツールの進捗の通知のテストです。変換の工程と、スライドの変換の件数・割合が、`reportProgress` へ順に渡されることを確認します。')
    const project = givenStepSync('slides.md だけの talk-dir を作ってある', () => makeTalkDirectory('convert-progress'))
    const out = temporaryRoot('out', 'progress.pptx')
    const messages: string[] = []

    const result = await whenStep('reportProgress を渡して slide_convert を呼ぶ', async () => createConvertTool(fakePipeline()).handler(
      { project_dir: project, out_path: out },
      TOOL_CALL,
      { reportProgress: (message) => { messages.push(message) } },
    ))

    thenStepSync('エラーが無い', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
    })
    thenStepSync('進捗の文言が工程と割合の順に並ぶ', () => {
      // 割合は切り捨て (2/3 なら 66%)。
      expect(messages).toEqual([
        'running slidev build',
        'scanning slides',
        'converting 0/3 (0%)',
        'converting 2/3 (66%)',
        'converting 3/3 (100%)',
        'merging PPTX',
      ])
    })
  })

  it('省略可能なパラメータを全て指定しても CLI の option へ写る', async (context) => {
    await verifies(context, 'PV-SLIDE-CONVERT-04')
    await explains('`slide_convert` ツールの省略できる引数のテストです。省略できる引数をすべて指定した場合に、エラーにならず、`cache: false` が変換の処理の `cacheSkipRead` へ渡ることを確認します。')
    const project = givenStepSync('slides.md だけの talk-dir を作ってある', () => makeTalkDirectory('convert-full'))
    const out = temporaryRoot('out', 'full.pptx')
    const spacingJson = temporaryRoot('letter-spacing.json')
    const hrefJson = temporaryRoot('href-map.json')
    whenStepSync('字間と href の JSON を書き出す', () => {
      writeFileSync(spacingJson, JSON.stringify({ demo: { letterSpacing: '1px', fontSize: '20px' } }), 'utf8')
      writeFileSync(hrefJson, JSON.stringify({ demo: 'https://example.test/' }), 'utf8')
    })
    const pipeline = fakePipeline()

    const result = await whenStep('省略できる引数をすべて指定して slide_convert を呼ぶ', async () => call(createConvertTool(pipeline), {
      project_dir: project,
      out_path: out,
      theme: '@slidev/theme-default',
      spacing_json_path: spacingJson,
      href_json_path: hrefJson,
      transition_type: 'morph',
      transition_duration_ms: 250,
      morph_option: 'byWord',
      cache: false,
    }))

    thenStepSync('エラーが無い', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
    })
    thenStepSync('cache: false が cacheSkipRead として pipeline へ渡る', () => {
      // cache: false は「読み取りだけ止める」ので cacheSkipRead に写る。
      expect(pipeline.calls).toEqual([{ theme: '@slidev/theme-default', cacheSkipRead: true }])
    })
  })

  it('out_path 省略時は slides.md の title から既定の出力先を決める', async (context) => {
    await verifies(context, 'PV-SLIDE-CONVERT-01')
    await explains('`slide_convert` ツールの出力先の既定値のテストです。`out_path` を省略した場合に、`slides.md` の `title` から `pptx/` 配下の出力先が決まることを確認します。')
    const project = givenStepSync('title が「デモ資料」の slides.md を持つ talk-dir を作ってある', () => makeTalkDirectory('convert-default-out', '---\ntitle: デモ資料\n---\n\n# hello\n'))

    const result = await whenStep('out_path を省略して slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), { project_dir: project }))
    const expected = path.join(project, 'pptx', 'デモ資料.pptx')

    thenStepSync('出力先が pptx/ 配下の title 名になる', () => {
      expect(dataOf(result)['output']).toBe(expected)
    })
  })

  it('変換の処理が失敗すると、pptx-convert-failed のエラーと診断を返す', async () => {
    await explains('`slide_convert` ツールの変換に失敗した場合のテストです。変換の処理が失敗を返した場合に、`pptx-convert-failed` のエラーと、失敗した内容の一覧を返すことを確認します。')
    const project = givenStepSync('slides.md だけの talk-dir を作ってある', () => makeTalkDirectory('convert-fail'))

    const result = await whenStep('失敗する変換の処理で slide_convert を呼ぶ', async () => call(createConvertTool(failingPipeline()), {
      project_dir: project,
      out_path: temporaryRoot('out', 'fail.pptx'),
    }))
    const structured = structuredOf(result)
    const data = dataOf(result)

    thenStepSync('エラーが返り、event が slide.convert.error で kind が pptx-convert-failed になる', () => {
      expect(result.isError).toBe(true)
      expect(structured).toHaveProperty('kind')
      expect(data['event']).toBe('slide.convert.error')
      expect(data['kind']).toBe('pptx-convert-failed')
    })
    thenStepSync('errors に失敗したスライドの内容が載る', () => {
      expect(data['errors']).toEqual([{ level: 'slide', slideNumber: 1, message: '変換に失敗しました' }])
    })
  })

  it('クライアントのキャンセルで pipeline が止まり、PPTX を書かずに cancelled で返る (#1228)', async (context) => {
    await verifies(context, 'PV-SLIDE-CONVERT-10')
    await explains('`slide_convert` ツールのキャンセルのテストです。クライアントがキャンセルした場合に、変換の処理を止め、PPTX を書き出さず、`cancelled` のエラーを返すことを確認します。')
    const project = givenStepSync('slides.md だけの talk-dir を作ってある', () => makeTalkDirectory('convert-cancel'))
    const out = temporaryRoot('out', 'cancel.pptx')
    const controller = new AbortController()
    let received: AbortSignal | undefined
    const pipeline = givenStepSync('受けた signal を控え、中断で失敗する変換の処理を用意してある', (): SlidevPptxPipeline => ({
      convert: (arguments_) => {
        received = arguments_.signal
        return new Promise((_resolve, reject) => {
          arguments_.signal?.addEventListener('abort', () => {
            reject(new PipelineRuntimeError('aborted'))
          })
          controller.abort()
        })
      },
    }))

    const result = await whenStep('変換の途中でキャンセルして slide_convert を呼ぶ', async () => createConvertTool(pipeline).handler(
      { project_dir: project, out_path: out },
      { ...TOOL_CALL, signal: controller.signal },
    ))

    thenStepSync('変換の処理が中断された signal を受けた', () => {
      expect(received?.aborted).toBe(true)
    })
    thenStepSync('cancelled のエラーが返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('cancelled')
    })
    thenStepSync('PPTX が書き出されていない', () => {
      expect(existsSync(out)).toBe(false)
    })
  })

  it('theme に不正な値を渡すと、invalid-theme のエラーを返す', async () => {
    await explains('`slide_convert` ツールのテーマの指定の検証のテストです。`theme` に空白を含む不正な値を指定した場合に、`invalid-theme` のエラーを返すことを確認します。')
    const project = givenStepSync('slides.md だけの talk-dir を作ってある', () => makeTalkDirectory('convert-theme'))

    const result = await whenStep('空白を含む theme で slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), {
      project_dir: project,
      theme: 'bad theme',
    }))

    thenStepSync('invalid-theme のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-theme')
    })
  })

  it('project_dir が存在しないと、project-not-found のエラーを返す', async (context) => {
    await verifies(context, 'PV-SLIDE-CONVERT-08')
    await explains('`slide_convert` ツールの入力ディレクトリの検証のテストです。存在しないディレクトリを `project_dir` で指定した場合に、`project-not-found` のエラーを返すことを確認します。')
    const toolArguments = givenStepSync('存在しない project_dir を指定した引数がある', () => ({ project_dir: temporaryRoot('no-such-project') }))
    const result = await whenStep('存在しない project_dir で slide_convert を呼ぶ', async () => call(createConvertTool(fakePipeline()), toolArguments))

    thenStepSync('project-not-found のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('project-not-found')
    })
  })
})
