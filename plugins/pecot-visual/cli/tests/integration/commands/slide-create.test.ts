/**
@module-tag component-integration
*/
// commands/slidev-project/create.ts の integration test。テーマは `file:` で指し、fixture テーマを一時ディレクトリへ写す（file: の取得は install しないため）。
// plugin-root が pnpm install 済みでないと、node_modules の張り先を realpath で解決できない。
// そのため plugins/pecot-visual に node_modules が存在する前提とする。

/* eslint-disable security/detect-non-literal-fs-filename */
import {
  existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, realpathSync,
  rmSync, writeFileSync,
} from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  executeSlideCreate,
  slideCreateDefaultDependencies,
  runSlideCreate,
} from '../../../src/commands/slidev-project/create.js'
import type { SlideCreateDependencies } from '../../../src/commands/slidev-project/create.js'
import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { START_SCRIPT_SOURCE, viteConfigSource } from '../../../src/domain/slidev-project/generated-files.js'
import { resolvePluginRoot } from '../../../src/infra/_shared/plugin-root.js'
import { copyFixtureTheme as copyTheme } from '../../_helpers/theme-fixtures.js'
import type { CopiedTheme, FixtureTheme } from '../../_helpers/theme-fixtures.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'
import { rejectionOf } from '../../_helpers/rejection.js'
import { readOutput } from '../../_helpers/attach.js'
import { makeStream } from '../../_helpers/project-directory.js'
import type { CapturedStream } from '../../_helpers/project-directory.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_CREATE')

const HERE = import.meta.dirname
// repo の plugins/pecot-visual が plugin-root（cli/.. = plugins/pecot-visual）。
const PLUGIN_ROOT = path.resolve(HERE, '..', '..', '..', '..')
const DEPENDENCY_NODE_MODULES = path.resolve(PLUGIN_ROOT, '..', '..', 'node_modules')
const DECLARED_THEME_NAME = 'slidev-theme-pecotv-test-declared'
const BARE_THEME_NAME = 'slidev-theme-pecotv-test-bare'

// 実装が呼ぶのは write のみなので、NodeJS.WritableStream の代わりに write だけを持つ stub を渡す。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
function asStream(captured: CapturedStream): NodeJS.WritableStream {
  // eslint-disable-next-line no-restricted-syntax -- test 内 stub を NodeJS.WritableStream に narrowing
  return captured as unknown as NodeJS.WritableStream
}

const temporaryRoot = useTemporaryDirectory('pecotv-slide-create-')

afterEach(() => {
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

function buildDependencies(overrides: Readonly<Partial<SlideCreateDependencies>> = {}): SlideCreateDependencies {
  return {
    pluginRoot: PLUGIN_ROOT,
    stdout: process.stdout,
    stderr: process.stderr,
    now: () => 0,
    themeStoreRoot: () => temporaryRoot('store'),
    ...overrides,
  }
}

// 宣言を持つ fixture テーマの写し。同じ名前への写しは同じ内容になるため、1 つのテストで何度呼んでもよい。
function declaredTheme(): CopiedTheme {
  return copyTheme('with-declaration', temporaryRoot('declared-theme-src'))
}

function copyFixtureTheme(fixture: FixtureTheme, name: string): CopiedTheme {
  return copyTheme(fixture, temporaryRoot(name))
}

function readJson(file: string): Record<string, unknown> {
  // eslint-disable-next-line no-restricted-syntax -- JSON.parse 戻りの narrowing
  return JSON.parse(readOutput(file)) as Record<string, unknown>
}

describe('executeSlideCreate (smoke)', () => {
  it('fixture のテーマを file: で指定すると、決まったファイルだけを生成し、レイアウトの一覧を標準出力に表示する', async () => {
    await explains('`slide create` の実行結果のテストです。fixture のテーマを `file:` で指定した場合に、`slides.md`・`package.json`・`pages` などが生成されることを確認します。')
    const theme = givenStepSync('宣言を持つ fixture のテーマが写されている', () => declaredTheme())
    const projectDirectory = temporaryRoot('sample')
    const stderr = makeStream('stderr')
    const { summary, data } = await whenStep('宣言を持つテーマを file: で指して Slidev のプロジェクトを作る', async () => await executeSlideCreate(
      projectDirectory,
      { theme: theme.spec, force: false },
      buildDependencies({ stderr: asStream(stderr) }),
    ))
    const relativeTheme = path.relative(projectDirectory, theme.directory).split(path.sep).join('/')
    thenStepSync('結果がテーマ名と file: の相対パスと出力先を返し、初期ファイルが作られる', () => {
      expect(summary.theme).toEqual({ name: DECLARED_THEME_NAME, spec: `file:${relativeTheme}` })
      expect(summary.projectDirectory).toBe(projectDirectory)
    })

    thenStepSync('生成したファイルの一覧が決まった 7 つだけになる', () => {
      // 生成するもの: slides.md・package.json・pages・public/slides・start.mjs・vite.config.ts・node_modules だけ。
      expect(readdirSync(projectDirectory).toSorted(compareStrings)).toEqual([
        'node_modules', 'package.json', 'pages', 'public', 'slides.md', 'start.mjs', 'vite.config.ts',
      ])
      expect(readdirSync(path.join(projectDirectory, 'public'))).toEqual(['slides'])
      expect(readdirSync(path.join(projectDirectory, 'public', 'slides')).toSorted(compareStrings)).toEqual(['diagrams', 'html', 'images'])
    })

    thenStepSync('テーマの実体を写したものが無い', () => {
      // 生成しないもの: テーマの layouts・styles・public・宣言のコピー・pages/_references。
      for (const name of [
        'layouts', 'components', 'composables', 'styles', 'setup', 'utils', 'scripts', 'patches', 'pecot-theme.json',
        path.join('public', 'assets'), path.join('public', 'fonts'), path.join('pages', '_references'),
      ]) {
        expect(existsSync(path.join(projectDirectory, name)), `${name} は生成しない`).toBe(false)
      }
    })

    thenStepSync('初期ページが cover・section・end の 3 枚で layout を持つ', () => {
      // 初期ページはテーマの参照の examples の雛形で作る。cover・agenda・section・end の順に、テーマにあるものだけを並べる。
      // fixture は agenda を持たない。
      expect(readdirSync(path.join(projectDirectory, 'pages')).toSorted(compareStrings)).toEqual(['cover.md', 'end.md', 'section.md'])
      for (const name of ['cover', 'section', 'end']) {
        expect(readOutput(path.join(projectDirectory, 'pages', `${name}.md`)).startsWith(`---\nlayout: ${name}\n`)).toBe(true)
      }
    })

    thenStepSync('slides.md の先頭と、テーマの headmatter が無い', () => {
      // slides.md: theme: はパッケージ名。テーマの headmatter は書かない。
      const slidesMd = readOutput(path.join(projectDirectory, 'slides.md'))
      expect(slidesMd).toBe(
        `---\ntheme: ${DECLARED_THEME_NAME}\ntitle: Sample\nsrc: ./pages/cover.md\n---\n<!-- markdownlint-disable -->\n`
        + '\n---\nsrc: ./pages/section.md\n---\n'
        + '\n---\nsrc: ./pages/end.md\n---\n',
      )
      expect(slidesMd).not.toMatch(/canvasWidth|aspectRatio|routerMode/)
    })

    thenStepSync('package.json の依存がテーマ 1 つだけになる', () => {
      // package.json: 依存はテーマ 1 つ。file: は Slidev のプロジェクトからの相対で書く。
      expect(readJson(path.join(projectDirectory, 'package.json'))).toEqual({
        name: 'sample',
        version: '0.0.0',
        private: true,
        type: 'module',
        dependencies: { [DECLARED_THEME_NAME]: `file:${relativeTheme}` },
      })
    })

    thenStepSync('vite.config.ts と start.mjs が本体の生成物と一致する', () => {
      // vite.config.ts と start.mjs は本体が生成した中身であること
      expect(readOutput(path.join(projectDirectory, 'vite.config.ts'))).toBe(viteConfigSource({ themeName: DECLARED_THEME_NAME }))
      expect(readOutput(path.join(projectDirectory, 'start.mjs'))).toBe(START_SCRIPT_SOURCE)
    })

    thenStepSync('node_modules の依存が相対 symlink になり、張り先が実在する', () => {
      // node_modules が実ディレクトリで、項目ごとに依存ルートの node_modules へ相対 symlink を張っていること
      const nodeModulesPath = path.join(projectDirectory, 'node_modules')
      expect(lstatSync(nodeModulesPath).isDirectory()).toBe(true)
      expect(lstatSync(nodeModulesPath).isSymbolicLink()).toBe(false)
      for (const name of ['vue', '@slidev', '.bin']) {
        const link = path.join(nodeModulesPath, name)
        expect(lstatSync(link).isSymbolicLink(), `${name} は symlink`).toBe(true)
        expect(path.isAbsolute(readlinkSync(link))).toBe(false)
        expect(realpathSync(link)).toBe(realpathSync(path.join(DEPENDENCY_NODE_MODULES, name)))
      }
      // テーマは name の項目としてテーマの実体へ張る。
      expect(realpathSync(path.join(nodeModulesPath, DECLARED_THEME_NAME))).toBe(realpathSync(theme.directory))
      expect(existsSync(path.join(nodeModulesPath, '.pecotv-link.json'))).toBe(true)
    })

    // layout catalog は data に載る。hidden の scratch は現れない。
    // eslint-disable-next-line no-restricted-syntax -- data の layouts / categories を検証用に narrowing
    const layouts = data['layouts'] as readonly { layout: string, category: string, deprecated: boolean }[]
    // eslint-disable-next-line no-restricted-syntax -- data の categories を検証用に narrowing
    const categories = data['categories'] as readonly { id: string, label: string }[]

    thenStepSync('レイアウトの一覧に cover があり、hidden の scratch が無い', () => {
      const names = layouts.map(entry => entry.layout)
      expect(names).toContain('cover')
      expect(names).not.toContain('scratch')
    })

    thenStepSync('分類の並びが宣言順になる', () => {
      // 分類の並びは _common.yaml の layout_categories の宣言順。
      expect(categories.map(category => category.label)).toEqual(['文章', '図'])
    })

    thenStepSync('deprecated のレイアウトが図の分類で stable の後ろに並ぶ', () => {
      // deprecated は所属分類（図）のまま残り、同じ群の中では stable が先。
      const figureId = categories.find(category => category.label === '図')?.id
      const figure = layouts.filter(entry => entry.category === figureId)
      expect(figure.find(entry => entry.layout === 'legacy-panel')?.deprecated).toBe(true)
      expect(figure.map(entry => entry.layout).indexOf('panel'))
        .toBeLessThan(figure.map(entry => entry.layout).indexOf('legacy-panel'))
    })

    thenStepSync('分類を読めなかったときの警告が標準エラーに無い', () => {
      // 分類を読み取れなかったときだけ出る warn が出ていないこと。
      expect(stderr.chunks.join('')).not.toContain('cannot read the layout categories')
    })
  })

  it('宣言を持つテーマでは、宣言の examples から初期ページを作成し、vite.config.ts はテーマの name だけで決まる', async () => {
    await explains('宣言を持つテーマに対する、`slide create` のテストです。宣言の `examples` から初期ページと `slides.md` が作成され、結果のイベントにレイアウトの名前・分類・並びが宣言どおりに含まれることを確認します。')
    const theme = givenStepSync('宣言を持つ fixture のテーマが写されている', () => copyFixtureTheme('with-declaration', 'declared-theme'))
    const projectDirectory = temporaryRoot('declared-talk')
    const stderr = makeStream('stderr')

    const { data } = await whenStep('宣言を持つテーマで Slidev のプロジェクトを作る', async () => await executeSlideCreate(
      projectDirectory,
      { theme: theme.spec, force: false },
      buildDependencies({ stderr: asStream(stderr) }),
    ))

    thenStepSync('examples の雛形から初期ページと slides.md が作られる', () => {
      // fixture は cover・section・end が 4 つの候補に当たる。各 examples の雛形がそのまま入る。
      expect(readdirSync(path.join(projectDirectory, 'pages')).toSorted(compareStrings)).toEqual(['cover.md', 'end.md', 'section.md'])
      expect(readOutput(path.join(projectDirectory, 'pages', 'cover.md')))
        .toBe('---\nlayout: cover\nheading: 発表タイトル\nsubtitle: 副題の例\n---\n')
      expect(readOutput(path.join(projectDirectory, 'slides.md')))
        .toBe(`---\ntheme: ${DECLARED_THEME_NAME}\ntitle: Declared Talk\nsrc: ./pages/cover.md\n---\n<!-- markdownlint-disable -->\n`
          + '\n---\nsrc: ./pages/section.md\n---\n'
          + '\n---\nsrc: ./pages/end.md\n---\n')
    })
    thenStepSync('vite.config.ts がテーマの name だけで決まる', () => {
      expect(readOutput(path.join(projectDirectory, 'vite.config.ts')))
        .toBe(viteConfigSource({ themeName: DECLARED_THEME_NAME }))
    })

    thenStepSync('結果のイベント・テーマ・レイアウトの一覧が宣言どおりになる', () => {
      // 一覧の出どころはテーマの宣言。レイアウト名・分類・並びが宣言どおり。
      expect(data['event']).toBe('slide.create.done')
      expect(data['theme']).toEqual({ name: DECLARED_THEME_NAME, spec: `file:${path.relative(projectDirectory, theme.directory)}` })
      expect(data['layouts']).toEqual([
        { layout: 'cover', description: '資料の表紙。タイトルと副題だけを置く。', category: 'text', deprecated: false, filename: 'cover.yaml' },
        { layout: 'end', description: '資料の最後に置く。結びの言葉だけを置く。', category: 'text', deprecated: false, filename: 'end.yaml' },
        { layout: 'link', description: '見出しと、リンク付きのカードを縦に並べる。参考資料や関連 URL をまとめる場面に使う。', category: 'text', deprecated: false, filename: 'link.yaml' },
        { layout: 'plain', description: '見出しと本文だけを置く最小のレイアウト。文章で伝える場面に使う。', category: 'text', deprecated: false, filename: 'plain.yaml' },
        { layout: 'section', description: '章の区切りに置く。見出しと一言の説明に、装飾の線を添える。', category: 'text', deprecated: false, filename: 'section.yaml' },
        { layout: 'marked', description: '見出しと印のセルを置く枠を持つレイアウト。図に印を付ける場面に使う。', category: 'figure', deprecated: false, filename: 'marked.yaml' },
        { layout: 'panel', description: '見出しと画像の枠を置くレイアウト。図を 1 つ見せる場面に使う。', category: 'figure', deprecated: false, filename: 'panel.yaml' },
        { layout: 'legacy-panel', description: '【非推奨】品質が水準に達していないため選ばない、見出しだけの枠。', category: 'figure', deprecated: true, filename: 'legacy-panel.yaml' },
      ])
    })
    thenStepSync('標準エラーに警告が出ていない', () => {
      expect(stderr.chunks.join('')).not.toContain('warning:')
    })
  })

  it('宣言を持たないテーマでは、layout だけの初期ページを 1 つ作成し、警告を表示する', async () => {
    await explains('宣言を持たないテーマに対する、`slide create` のテストです。初期ページが `one.md` の 1 つだけ作成され、`examples` に関する警告が標準エラーと結果の `warnings` に含まれることを確認します。')
    const theme = givenStepSync('宣言を持たない fixture のテーマが写されている', () => copyFixtureTheme('without-declaration', 'bare-theme'))
    const projectDirectory = temporaryRoot('bare-talk')
    const stderr = makeStream('stderr')

    const { data } = await whenStep('宣言を持たないテーマで Slidev のプロジェクトを作る', async () => await executeSlideCreate(
      projectDirectory,
      { theme: theme.spec, force: false },
      buildDependencies({ stderr: asStream(stderr) }),
    ))

    thenStepSync('初期ページが one.md の 1 つで、slides.md がテーマ名を持つ', () => {
      expect(readdirSync(path.join(projectDirectory, 'pages'))).toEqual(['one.md'])
      expect(readOutput(path.join(projectDirectory, 'pages', 'one.md'))).toBe('---\nlayout: one\n---\n')
      expect(readOutput(path.join(projectDirectory, 'slides.md')))
        .toContain(`theme: ${BARE_THEME_NAME}\n`)
    })
    thenStepSync('examples に関する警告が標準エラーと warnings に出る', () => {
      const warnings = stderr.chunks.join('')
      expect(warnings).toContain('warning: ')
      expect(warnings).toContain('examples')
      expect(data['warnings']).toEqual(expect.arrayContaining([expect.stringContaining('examples')]))
    })
  })

  it('テーマの取得中に警告が出ると結果の warnings に含め、package.json が JSON でないテーマでも生成を続ける', async () => {
    await explains('テーマの取得中に警告が発生した場合の、`slide create` のテストです。警告が `warnings` に含まれ、標準エラーには `warning:` の接頭辞が 1 回だけ付いて表示され、生成が最後まで進むことを確認します。')
    const theme = givenStepSync('宣言を持たない fixture のテーマが写されている', () => copyFixtureTheme('without-declaration', 'broken-manifest-theme'))
    const projectDirectory = temporaryRoot('broken-manifest-talk')
    const fetchTheme: NonNullable<SlideCreateDependencies['fetchTheme']> = (_spec, options) => {
      options.warn?.('取得中の警告')
      return Promise.resolve({ name: BARE_THEME_NAME, directory: theme.directory, reused: false })
    }
    givenStepSync('テーマの package.json が JSON として読めない中身になっている', () => {
      // fetchTheme の port が name と directory を返す。テーマの package.json は JSON として読めない。
      writeFileSync(path.join(theme.directory, 'package.json'), '{not json')
    })

    const stderr = makeStream('stderr')
    const dependencies = buildDependencies({ fetchTheme, stderr: asStream(stderr) })
    const { data } = await whenStep('取得中に警告を出すテーマで Slidev のプロジェクトを作る', async () => await executeSlideCreate(
      projectDirectory,
      { theme: theme.spec, force: false },
      dependencies,
    ))

    thenStepSync('取得中の警告が warnings と標準エラーに 1 回だけ出る', () => {
      expect(data['warnings']).toEqual(expect.arrayContaining(['取得中の警告']))
      // 接頭辞は create が 1 回だけ付ける。
      expect(stderr.chunks.join('')).toContain('warning: 取得中の警告\n')
      expect(stderr.chunks.join('')).not.toContain('warning: warning:')
    })
    thenStepSync('生成が続いて vite.config.ts が書かれている', () => {
      expect(readOutput(path.join(projectDirectory, 'vite.config.ts')))
        .toBe(viteConfigSource({ themeName: BARE_THEME_NAME }))
    })
  })

  it('相対パスの file: は現在のディレクトリを基準に絶対パスへ変換し、package.json には Slidev のプロジェクトからの相対パスで書く', async () => {
    await explains('相対パスで指定したテーマの扱いのテストです。`file:./bare-theme` を指定した場合に、`package.json` へ相対パス `file:../../bare-theme` が書かれることを確認します。')
    const theme = givenStepSync('宣言を持たない fixture のテーマが写されている', () => copyFixtureTheme('without-declaration', 'bare-theme'))
    const projectDirectory = temporaryRoot('nested', 'talk')
    const currentDirectory = temporaryRoot()

    const { summary } = await whenStep('相対パスの file: でテーマを指して Slidev のプロジェクトを作る', async () => await executeSlideCreate(
      projectDirectory,
      { theme: 'file:./bare-theme', force: false },
      buildDependencies({ currentDirectory }),
    ))

    thenStepSync('テーマの指定が Slidev のプロジェクトからの相対パスになり、node_modules が本体を指す', () => {
      expect(summary.theme.spec).toBe('file:../../bare-theme')
      expect(readJson(path.join(projectDirectory, 'package.json'))['dependencies']).toEqual({ [BARE_THEME_NAME]: 'file:../../bare-theme' })
      expect(realpathSync(path.join(projectDirectory, 'node_modules', BARE_THEME_NAME))).toBe(realpathSync(theme.directory))
    })
  })

  it('生成の途中で失敗すると、生成途中の Slidev のプロジェクトを削除する', async () => {
    await explains('生成が途中で失敗した場合の、`runSlideCreate` のテストです。依存のルートに `node_modules` が存在せず、`symlink-failed` で失敗した場合に、生成途中の出力先が残らないことを確認します。')
    const theme = givenStepSync('宣言を持たない fixture のテーマが写されている', () => copyFixtureTheme('without-declaration', 'bare-theme'))
    const projectDirectory = temporaryRoot('half-made')

    // 依存ルートに node_modules が無く、最後の node_modules の組み立てで失敗する。
    const dependencies = buildDependencies({ dependencyRoot: temporaryRoot('no-dependency-root') })
    const rejected = await whenStep('runSlideCreate を呼び、失敗の理由を受け取る', () => rejectionOf(runSlideCreate(
      projectDirectory,
      { theme: theme.spec, force: false },
      dependencies,
    )))
    thenStepSync('symlink-failed の理由で失敗する', () => {
      expect(rejected).toMatchObject({ reason: 'symlink-failed' })
    })

    thenStepSync('生成途中の出力先が残っていない', () => {
      expect(existsSync(projectDirectory)).toBe(false)
    })
  })

  it('--force を指定した生成の途中で node_modules の組み立てに失敗しても、既存の出力先を残し、一時ディレクトリを残さない', async () => {
    await explains('`--force` を指定した生成が途中で失敗した場合の、`runSlideCreate` のテストです。テーマのディレクトリが存在せず、`symlink-failed` で失敗した場合に、既存の `slides.md` は元の内容のまま残り、一時ディレクトリも残らないことを確認します。')
    const projectDirectory = temporaryRoot('forced', 'talk')
    givenStepSync('既存の slides.md を持つ出力先が置かれている', () => {
      mkdirSync(projectDirectory, { recursive: true })
      writeFileSync(path.join(projectDirectory, 'slides.md'), '# 既存\n')
    })
    // テーマの directory が実在せず、最後の node_modules の組み立てで失敗する。
    const fetchTheme: NonNullable<SlideCreateDependencies['fetchTheme']> = () => Promise.resolve({
      name: BARE_THEME_NAME,
      directory: temporaryRoot('no-such-theme-directory'),
      reused: false,
    })
    const dependencies = buildDependencies({ fetchTheme, stderr: asStream(makeStream()) })

    const rejected = await whenStep('runSlideCreate を呼び、失敗の理由を受け取る', () => rejectionOf(runSlideCreate(
      projectDirectory,
      { theme: 'file:./whatever', force: true },
      dependencies,
    )))
    thenStepSync('symlink-failed の理由で失敗し、対処の方法を案内する', () => {
      expect(rejected).toMatchObject({ reason: 'symlink-failed' })
      expect(String(rejected)).toContain('(fix: ')
    })

    thenStepSync('既存の slides.md が元のままで、一時ディレクトリが無い', () => {
      expect(readFileSync(path.join(projectDirectory, 'slides.md'), 'utf8')).toBe('# 既存\n')
      expect(readdirSync(path.dirname(projectDirectory))).toEqual(['talk'])
    })
  })
})

describe('runSlideCreate の組み立ての失敗', () => {
  it('一時ディレクトリに書き込めないと、copy-failed で失敗し、書き込める場所の指定を案内する', async () => {
    await explains('組み立て用の一時ディレクトリへの書き込みのテストです。書き込みが失敗した場合に、理由が `copy-failed` になり、`project_dir` の指定の案内を含むことを確認します。')
    const theme = givenStepSync('宣言を持つ fixture のテーマが写されている', () => declaredTheme())
    const dependencies = buildDependencies({
      stderr: asStream(makeStream()),
      makeStagingDirectory: () => Promise.reject(new Error('ENOSPC: no space left on device')),
    })
    const rejected = await whenStep('書き込みが失敗する状況で runSlideCreate を呼ぶ', () => rejectionOf(runSlideCreate(
      temporaryRoot('no-space'),
      { theme: theme.spec, force: false },
      dependencies,
    )))
    thenStepSync('copy-failed の理由と、元の原因と、対処の方法がある', () => {
      expect(rejected).toMatchObject({ reason: 'copy-failed' })
      expect(String(rejected)).toMatch(/ENOSPC.*\(fix: check the free disk space, and specify a project_dir/u)
    })
  })

  it('組み立ての途中で中断されると、中断の理由のまま失敗し、生成先を作成しない', async () => {
    await explains('呼び出しの中断のテストです。組み立ての途中で中断された場合に、中断の例外をそのまま返し、生成先と一時ディレクトリを残さないことを確認します。')
    const theme = givenStepSync('宣言を持つ fixture のテーマが写されている', () => declaredTheme())
    const controller = new AbortController()
    const reason = new Error('cancelled by test')
    const projectDirectory = temporaryRoot('aborted', 'talk')
    const dependencies = buildDependencies({
      stderr: asStream(makeStream()),
      signal: controller.signal,
      makeStagingDirectory: (directory) => {
        mkdirSync(directory, { recursive: true })
        controller.abort(reason)
        return Promise.resolve()
      },
    })
    const rejected = await whenStep('組み立ての途中で中断する', () => rejectionOf(runSlideCreate(projectDirectory, { theme: theme.spec, force: false }, dependencies)))
    thenStepSync('中断の例外が返り、生成先と一時ディレクトリが無い', () => {
      expect(rejected).toBe(reason)
      expect(readdirSync(path.dirname(projectDirectory))).toEqual([])
    })
  })
})

describe('executeSlideCreate の結果と失敗', () => {
  it('成功時の data に slide.create.done と projectDir・theme を載せ、template は載せない', async () => {
    await explains('`executeSlideCreate` の成功時の結果のテストです。テーマを指定して生成が成功した場合は、`slide.create.done` のイベントへ `projectDir` と `theme` が含まれ、`template` は含まれないことを確認します。')
    const projectDirectory = temporaryRoot('sample-cmd')
    const theme = givenStepSync('宣言を持つ fixture のテーマが写されている', () => declaredTheme())

    const { data } = await whenStep('宣言を持つテーマで Slidev のプロジェクトを作る', async () => await executeSlideCreate(
      projectDirectory,
      { theme: theme.spec, force: false },
      buildDependencies(),
    ))

    thenStepSync('done のイベントが出力先とテーマ名を返し、template を含まない', () => {
      expect(data['event']).toBe('slide.create.done')
      expect(data['projectDir']).toBe(projectDirectory)
      expect(data['theme']).toMatchObject({ name: DECLARED_THEME_NAME })
      expect(data).not.toHaveProperty('template')
    })
  })
})

describe('slideCreateDefaultDependencies', () => {
  it('CLAUDE_PLUGIN_ROOT があっても読まず、pluginRoot をサーバ自身の置き場所から求める', async () => {
    await explains('`slideCreateDefaultDependencies` の `pluginRoot` のテストです。環境変数 `CLAUDE_PLUGIN_ROOT` を設定していても、`pluginRoot` はサーバ自身の置き場所から求めた値になり、`now` が数値を返すことを確認します。')
    givenStepSync('CLAUDE_PLUGIN_ROOT がインストール先のパスに設定されている', () => {
      vi.stubEnv('CLAUDE_PLUGIN_ROOT', '/plugins/installed/pecot-visual')
    })
    try {
      const dependencies = whenStepSync('既定の依存を作る', () => slideCreateDefaultDependencies())
      thenStepSync('pluginRoot がサーバ自身の置き場所で、now が数値を返す', () => {
        expect(dependencies.pluginRoot).toBe(resolvePluginRoot())
        expect(typeof dependencies.now()).toBe('number')
      })
    }
    finally {
      vi.unstubAllEnvs()
    }
  })
})
