/**
@module-tag component-integration
*/
// slide_page ツールのハンドラのコンポーネント統合テスト。fixture テーマ（with-declaration）の複製を node_modules/<name> に symlink した Slidev のプロジェクトに対し、ハンドラを直接呼ぶ。
// 複製にするのは、参照 yaml を足したり壊したりするケースがあるため。tools/list に載る形は src/mcp/tests/contract.test.ts が pin する。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下の fixture のみ */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'

import { isRecord } from '../../../../tests/_helpers/records.js'
import { compareStrings } from '../../../domain/_shared/compare-strings.js'
import { executeSlideTheme } from '../../../commands/slidev-project/theme.js'
import { NodeThemeFiles } from '../../../infra/slidev-theme/fs.js'
import type { ToolCallContext } from '../../server.js'
import { normalizePageFileName, slidePageTool } from '../slide-page.js'
import { withOutputCheck } from './_output.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_PAGE')

// src/mcp/tools/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const THEMES = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes')
const THEME_FIXTURE = path.join(THEMES, 'with-declaration')
const BARE_FIXTURE = path.join(THEMES, 'without-declaration')
const THEME_NAME = 'slidev-theme-pecotv-test-declared'
const BARE_NAME = 'slidev-theme-pecotv-test-bare'

/**
応答 1 件あたりのサイズ予算 (JSON.stringify 後の文字数)。
toCallToolResult() は content と structuredContent の双方に同じ JSON を載せる (src/mcp/result.ts)。
クライアントへ渡る量は、この倍になる。参照 yaml が肥大したときに気づくよう、fixture テーマの応答（数千文字）に余裕を見た上限を置く。
*/
const DATA_SIZE_BUDGET = 40_000

/**
ハンドラは呼び出し文脈を読まないが、ToolHandler の型が 2 引数を要求するため最小のテストダブルを渡す。
*/
const CALL: ToolCallContext = { signal: new AbortController().signal }
const CANCELLED: ToolCallContext = { signal: AbortSignal.abort() }

const tool = withOutputCheck(slidePageTool())

const temporaryDirectories: string[] = []

interface ProjectOptions {
  readonly themeFixture?: string
  readonly themeName?: string
  // false でテーマを node_modules に張らない
  readonly link?: boolean
}

/**
テーマの複製を node_modules/<name> に symlink した Slidev のプロジェクト。`theme` は複製の root（参照 yaml をいじるための場所）。
*/
function makeProjectDirectory(options: Readonly<ProjectOptions> = {}): string {
  const { themeFixture = THEME_FIXTURE, themeName = THEME_NAME, link = true } = options
  const root = mkdtempSync(path.join(tmpdir(), 'pecotv-test-slide-page-'))
  temporaryDirectories.push(root)
  const directory = path.join(root, 'talk')
  const theme = path.join(root, 'theme')
  cpSync(themeFixture, theme, { recursive: true })
  mkdirSync(path.join(directory, 'pages'), { recursive: true })
  writeFileSync(path.join(directory, 'slides.md'), `---\ntheme: ${themeName}\n---\n`, 'utf8')
  writeFileSync(
    path.join(directory, 'package.json'),
    JSON.stringify({ name: 'talk', dependencies: { [themeName]: `file:${theme}` } }),
    'utf8',
  )
  if (link) {
    mkdirSync(path.join(directory, 'node_modules'))
    symlinkSync(theme, path.join(directory, 'node_modules', themeName), 'dir')
  }
  return directory
}

/**
複製したテーマの references/ のディレクトリ。Slidev のプロジェクトから node_modules 経由で辿る。
*/
function themeReferences(directory: string): string {
  return path.join(directory, 'node_modules', THEME_NAME, 'references')
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { recursive: true, force: true })
  }
})

/**
レイアウト全件のテーブル駆動に使う catalog。fixture テーマから `slide theme` と同じ手順で取る。
*/
const catalogExecution = await executeSlideTheme({ dir: makeProjectDirectory() }, { files: new NodeThemeFiles() })
const CATALOG = catalogExecution.data.layouts

function structuredOf(result: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const structured = result['structuredContent']
  if (!isRecord(structured)) throw new Error('structuredContent が返っていません')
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

function textOf(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError('文字列ではありません')
  return value
}

/**
`pages/` 直下の生成物一覧。「ファイルを作っていない」の観測に使う。
*/
function pageFilesOf(directory: string): readonly string[] {
  const pages = path.join(directory, 'pages')
  return existsSync(pages) ? readdirSync(pages).toSorted(compareStrings) : []
}

describe('slide_page の成功ルート', () => {
  it('ページを書くと、slides.md に登録する src の行を文で案内する', async () => {
    await explains('`slide_page` ツールの成功の文のテストです。ページを書き出した場合に、`slides.md` に別途登録する `src` の行が文に含まれることを確認します。')
    const directory = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProjectDirectory())

    const result = await whenStep('plain レイアウトと file: strategy で slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: 'strategy' }, CALL))

    thenStepSync('成功の event と、slides.md への登録の案内が返る', () => {
      expect(dataOf(result)['event']).toBe('slide.page.done')
      expect(sentenceOf(result)).toContain('register "src: ./pages/strategy.md" in slides.md')
    })
  })

  it('file の .md は省略できる (明示指定と同じ結果になる)', async () => {
    await explains('`slide_page` ツールの `file` の拡張子のテストです。`file` の `.md` を省略した場合と明示した場合で、`pages/` 配下のパスが決まり、同じ雛形が書き出されることを確認します。')
    const directory = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProjectDirectory())

    const omitted = await whenStep('.md を省略した file で slide_page を呼ぶ', async () => tool.handler({ layout: 'cover', dir: directory, file: 'chapter' }, CALL))
    const explicit = await whenStep('.md を明示した file で slide_page を呼ぶ', async () => tool.handler({ layout: 'cover', dir: directory, file: 'chapter-2.md' }, CALL))

    thenStepSync('2 つのパスが pages/ 配下の .md になる', () => {
      expect(dataOf(omitted)['path']).toBe(path.join(directory, 'pages', 'chapter.md'))
      expect(dataOf(explicit)['path']).toBe(path.join(directory, 'pages', 'chapter-2.md'))
    })
    thenStepSync('2 つの雛形が同じになる', () => {
      expect(dataOf(omitted)['skeleton']).toBe(dataOf(explicit)['skeleton'])
    })
  })

  it('layout_categories を持たないテーマでも生成でき、category は uncategorized になる', async () => {
    // 分類語彙を引けないだけでページ生成は止めない
    // (`slide_page` を丸ごと失敗させると、分類を宣言していないテーマのデッキが編集不能になる)。
    await explains('`slide_page` ツールのレイアウトの分類のテストです。テーマがレイアウトの分類を宣言していない場合でも、ページを書き出し、`category` が `uncategorized` になることを確認します。')
    const directory = givenStepSync('layout_categories を持たない共通仕様のテーマの Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(
        path.join(themeReferences(directory), '_common.yaml'),
        'description: 全レイアウトで使用可能な共通プロパティ。\n',
        'utf8',
      )
      return directory
    })

    const result = await whenStep('cover レイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'cover', dir: directory, file: 'legacy' }, CALL))

    thenStepSync('成功して category が uncategorized になる', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(dataOf(result)['category']).toBe('uncategorized')
    })
  })

  it('deprecated レイアウトも生成できる (deprecated: true で返る)', async () => {
    await explains('`slide_page` ツールの非推奨のレイアウトのテストです。参照 yaml が `status: deprecated` のレイアウトでも、ページを書き出し、結果の `deprecated` が `true` になることを確認します。')
    const directory = givenStepSync('cover の参照 yaml に status: deprecated を足した Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      const reference = path.join(themeReferences(directory), 'cover.yaml')
      writeFileSync(reference, `${readFileSync(reference, 'utf8')}\nstatus: deprecated\n`, 'utf8')
      return directory
    })

    const result = await whenStep('非推奨の cover レイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'cover', dir: directory, file: 'legacy-cover' }, CALL))

    thenStepSync('成功して deprecated が true になる', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(dataOf(result)['deprecated']).toBe(true)
    })
  })

  it('Slidev のプロジェクトの references/ の宣言がテーマの宣言に勝ち、includes も Slidev のプロジェクト側を先に探す', async () => {
    await explains('`slide_page` ツールの参照 yaml の優先順位のテストです。Slidev のプロジェクトの `references/` にある宣言がテーマの宣言より優先され、共通仕様の yaml も Slidev のプロジェクト側から先に探すことを確認します。')
    const directory = givenStepSync('Slidev のプロジェクトの references/ に plain と共通仕様の yaml を置いてある', () => {
      const directory = makeProjectDirectory()
      const projectReferences = path.join(directory, 'references')
      mkdirSync(projectReferences)
      writeFileSync(
        path.join(projectReferences, 'plain.yaml'),
        'layout: plain\ndescription: Slidev のプロジェクトの上書き\ncategory: text\nincludes:\n  - _common\nexamples:\n  - name: 基本\n'
        + '    frontmatter: |\n      ---\n      layout: plain\n      heading: Slidev のプロジェクトの雛形\n      ---\n',
        'utf8',
      )
      writeFileSync(path.join(projectReferences, '_common.yaml'), 'description: Slidev のプロジェクトの共通仕様\n', 'utf8')
      return directory
    })

    const result = await whenStep('plain レイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: 'override' }, CALL))
    const data = dataOf(result)

    thenStepSync('雛形が Slidev のプロジェクト側のものになる', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(data['skeleton']).toBe('---\nlayout: plain\nheading: Slidev のプロジェクトの雛形\n---\n')
    })
    thenStepSync('includes の共通仕様が Slidev のプロジェクト側のものになる', () => {
      const includes = data['includes']
      if (!isRecord(includes)) throw new Error('includes が返っていません')
      expect(includes['_common']).toBe('description: Slidev のプロジェクトの共通仕様\n')
    })
  })

  it.each(CATALOG)('$layout のスケルトンが有効なフロントマターとして書き出される', async (entry) => {
    // Acceptance「layouts に載る任意のレイアウト名」を代表値でなく全件で満たす。
    await explains('`slide_page` ツールが、テーマのすべてのレイアウトで雛形を書き出すテストです。各レイアウトで、雛形が `---` で囲まれた有効な YAML で、`includes` が宣言と一致し、結果のサイズが上限以内であることを確認します。')
    const directory = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProjectDirectory())

    const result = await whenStep('一覧のレイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: entry.layout, dir: directory, file: 'page' }, CALL))
    const data = dataOf(result)

    thenStepSync('成功して deprecated と category が一覧と一致する', () => {
      expect(result.isError, `layout: ${entry.layout}`).toBeUndefined()
      expect(data['deprecated'], `layout: ${entry.layout}`).toBe(entry.deprecated)
      expect(data['category'], `layout: ${entry.layout}`).toBe(entry.category)
    })

    const skeleton = textOf(data['skeleton'])
    thenStepSync('雛形が --- で囲まれ、YAML として layout が一致する', () => {
      expect(skeleton.startsWith('---\n'), `layout: ${entry.layout}`).toBe(true)
      expect(skeleton.endsWith('---\n'), `layout: ${entry.layout}`).toBe(true)

      // `---` を剥がした中身が YAML として解釈でき、layout が要求どおりであること
      // (先頭数行だけ合っていて途中で切れている、を弾く)。
      const body = skeleton.slice('---\n'.length, skeleton.length - '---\n'.length)
      const parsed: unknown = parseYaml(body)
      if (!isRecord(parsed)) throw new Error(`${entry.layout}: フロントマターが object ではありません`)
      expect(parsed['layout'], `layout: ${entry.layout}`).toBe(entry.layout)
    })
    thenStepSync('includes のキーが参照 yaml の宣言と一致する', () => {
      // includes は宣言と応答のキー集合が一致する。
      const reference: unknown = parseYaml(textOf(data['reference']))
      if (!isRecord(reference)) throw new Error(`${entry.layout}: 参照 yaml が object ではありません`)
      const declared: unknown = reference['includes']
      const declaredNames = Array.isArray(declared)
        ? declared.filter((name: unknown): name is string => typeof name === 'string')
        : []
      const includes = data['includes']
      if (!isRecord(includes)) throw new Error(`${entry.layout}: includes が返っていません`)
      expect(Object.keys(includes).toSorted(compareStrings), `layout: ${entry.layout}`).toEqual(declaredNames.toSorted(compareStrings))
    })
    thenStepSync('応答のサイズが予算以内に収まる', () => {
      // 応答サイズ予算。将来 yaml が肥大したらここで落ちる。
      expect(JSON.stringify(structuredOf(result)).length, `layout: ${entry.layout}`).toBeLessThan(DATA_SIZE_BUDGET)
    })
  })
})

describe('slide_page の引数検証', () => {
  it('dir が相対パスなら、実処理を呼ばずに invalid-path のエラーを返す', async () => {
    await explains('`slide_page` ツールの入力パスの検証のテストです。`dir` に相対パスを指定した場合に、実処理に進まず `invalid-path` のエラーと、該当する指定の一覧を返すことを確認します。')
    const relative = givenStepSync('相対パスの dir がある', () => 'talk')
    const result = await whenStep('相対パスの dir で slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: relative, file: 'page' }, CALL))

    thenStepSync('invalid-path のエラーで、該当する dir の指定の一覧が返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(dataOf(result)['invalidPaths']).toEqual(['dir=talk'])
    })
  })

  it.for([{ file: 'sub/page.md' }, { file: String.raw`sub\page.md` }])(
    'パス区切りを含む file ($file) は拒否する',
    async ({ file }) => {
      await explains('`slide_page` ツールの `file` の検証のテストです。`sub/page.md` のようにパスの区切りを含む場合に、`invalid-file-name` のエラーを返し、ファイルを作らないことを確認します。')
      const directory = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProjectDirectory())

      const result = await whenStep('パス区切りを含む file で slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file }, CALL))

      thenStepSync('invalid-file-name のエラーが返る', () => {
        expect(structuredOf(result)['kind']).toBe('invalid-file-name')
      })
      thenStepSync('pages/ にファイルが作られていない', () => {
        expect(pageFilesOf(directory)).toEqual([])
      })
    },
  )

  it('空の file は拒否する', async () => {
    await explains('`slide_page` ツールの `file` の検証のテストです。`file` が空文字の場合に、`invalid-file-name` のエラーを返し、ファイルを作らないことを確認します。')
    const directory = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProjectDirectory())

    const result = await whenStep('空文字の file で slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: '' }, CALL))

    thenStepSync('invalid-file-name のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-file-name')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  // 拡張子だけ揃っていて名前として成立しない指定。書けてしまうと lint 以前に
  // 「意図しない名前のページが残る」ため、生成前に弾く。
  it.each(['..md', ' .md', '-cover.md', '.hidden.md', 'カバー.md', 'cover page.md'])(
    'ファイル名として成立しない file (%s) はファイルを作らずに拒否する',
    async (file) => {
      await explains('`slide_page` ツールの `file` の検証のテストです。`..md` や `カバー.md` のようにファイル名として成立しない場合に、`invalid-file-name` のエラーを返し、ファイルを作らないことを確認します。')
      const directory = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProjectDirectory())

      const result = await whenStep('ファイル名として成立しない file で slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file }, CALL))

      thenStepSync('invalid-file-name のエラーが返る', () => {
        expect(structuredOf(result)['kind'], `file: ${file}`).toBe('invalid-file-name')
      })
      thenStepSync('pages/ にファイルが作られていない', () => {
        expect(pageFilesOf(directory), `file: ${file}`).toEqual([])
      })
    },
  )

  // no-numeric-filename-prefix (slidev-pages-lint) と同じ判定であることを stem の境界で pin する。
  // ルール側は「拡張子を除いた stem の先頭が数字か」だけを見る。
  it.each([
    { file: '1cover', numeric: true },
    { file: '1cover.md', numeric: true },
    { file: '1.md', numeric: true },
    { file: '01-intro.md', numeric: true },
    { file: 'cover1', numeric: false },
    { file: 'cover-1.md', numeric: false },
    { file: 'cover.1.md', numeric: false },
  ])('file $file の数字始まり判定は lint ルールと一致する', async ({ file, numeric }) => {
    await explains('`normalizePageFileName` の数字で始まる名前の判定のテストです。拡張子を除いた名前が数字で始まる場合だけを不正とし、lint ルールの判定と同じ結果になることを確認します。')
    const name = givenStepSync('ページのファイル名がある', () => file)
    const checked = whenStepSync('ファイル名を normalizePageFileName で判定する', () => normalizePageFileName(name))

    thenStepSync('判定が数字始まりかどうかと一致する', () => {
      expect(checked.ok).toBe(!numeric)
    })
    thenStepSync('lint ルールと同じ手順で求めた stem の判定と一致する', () => {
      // ルール側と同じ手順で stem を求め、判定が一致することを確認する。
      const written = file.endsWith('.md') ? file : `${file}.md`
      const stem = written.slice(0, written.length - path.extname(written).length)
      expect(/^\d/.test(stem)).toBe(numeric)
    })
  })
})

describe('slide_page のテーマの失敗', () => {
  it('テーマを張っていない Slidev のプロジェクトは theme-unlinked で、slide_sync の呼び出しを案内する', async () => {
    await explains('`slide_page` ツールのテーマが張られていない場合のテストです。テーマを張っていない場合は、`theme-unlinked` のエラーと `slide_sync` の案内を返し、ファイルを作らないことを確認します。')
    const directory = givenStepSync('テーマを張っていない Slidev のプロジェクトを作ってある', () => makeProjectDirectory({ link: false }))

    const result = await whenStep('テーマの無い状態で slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: 'page' }, CALL))

    thenStepSync('theme-unlinked のエラーが slide.page.error の event で返る', () => {
      expect(structuredOf(result)).toHaveProperty('kind')
      expect(dataOf(result)['event']).toBe('slide.page.error')
      expect(structuredOf(result)['kind']).toBe('theme-unlinked')
    })
    thenStepSync('detail に slide_sync の案内が含まれ、結果の項目は detail・event・kind だけになる', () => {
      const detail = textOf(dataOf(result)['detail'])
      expect(detail).toContain('call slide_sync with dir: ')
      expect(Object.keys(structuredOf(result)).toSorted(compareStrings)).toEqual(['detail', 'event', 'kind'])
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('テーマの別のレイアウトの仕様に yaml の誤りがあると、invalid-reference のエラーを返し、ファイルを作らない', async () => {
    await explains('`slide_page` ツールのレイアウトの仕様の検証のテストです。指定していないレイアウトの yaml に構文の誤りがある場合に、`invalid-reference` のエラーとファイル名を返し、ファイルを作らないことを確認します。')
    const directory = givenStepSync('テーマの references/ に構文の誤った sales.yaml がある Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(path.join(themeReferences(directory), 'sales.yaml'), 'layout: sales\ndescription: "sales\n', 'utf8')
      return directory
    })

    const result = await whenStep('plain を指定して slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: 'page' }, CALL))

    thenStepSync('invalid-reference のエラーが返り、detail にファイル名が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-reference')
      expect(textOf(dataOf(result)['detail'])).toContain(path.join('references', 'sales.yaml'))
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('theme: none で宣言も無い Slidev のプロジェクトは theme-none で、テーマの指定の方法を案内する', async () => {
    await explains('`slide_page` ツールのテーマの指定のテストです。`theme: none` で宣言も存在しない場合に、`theme-none` のエラーと テーマの指定の方法の案内を返し、ファイルを作らないことを確認します。')
    const directory = givenStepSync('slides.md を theme: none に書き換えた Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(path.join(directory, 'slides.md'), '---\ntheme: none\n---\n', 'utf8')
      return directory
    })

    const result = await whenStep('theme: none の状態で slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: 'page' }, CALL))

    thenStepSync('theme-none のエラーが返り、detail に テーマの指定の方法の案内が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('theme-none')
      expect(textOf(dataOf(result)['detail'])).toContain('dependencies of package.json, set theme in slides.md')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('宣言に未知の lint ルールがあると、theme-unknown-rule のエラーを返す', async () => {
    await explains('`slide_page` ツールのテーマの宣言の検証のテストです。宣言の `lint.rules` に存在しないルールが含まれる場合に、`theme-unknown-rule` のエラーを返し、ファイルを作らないことを確認します。')
    const directory = givenStepSync('宣言に未知の lint ルールを書いたテーマの Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(
        path.join(directory, 'node_modules', THEME_NAME, 'pecot-theme.json'),
        JSON.stringify({ schema: 1, lint: { rules: { 'no-such/rule': 'error' } } }),
        'utf8',
      )
      return directory
    })

    const result = await whenStep('未知の lint ルールのあるテーマで slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: 'page' }, CALL))

    thenStepSync('theme-unknown-rule のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('theme-unknown-rule')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('参照 yaml を持たないテーマ（layouts/*.vue だけ）は skeleton-unavailable で失敗する', async () => {
    await explains('`slide_page` ツールの参照 yaml がないテーマのテストです。`layouts/*.vue` だけを持つテーマの場合に、`skeleton-unavailable` のエラーを返し、ファイルを作らないことを確認します。')
    const directory = givenStepSync('参照 yaml を持たないテーマの Slidev のプロジェクトを作ってある', () => makeProjectDirectory({ themeFixture: BARE_FIXTURE, themeName: BARE_NAME }))

    const result = await whenStep('参照 yaml の無いテーマで slide_page を呼ぶ', async () => tool.handler({ layout: 'one', dir: directory, file: 'page' }, CALL))

    thenStepSync('skeleton-unavailable のエラーが返り、detail に参照 yaml が無い旨を含む', () => {
      expect(structuredOf(result)['kind']).toBe('skeleton-unavailable')
      expect(textOf(dataOf(result)['detail'])).toContain('no reference yaml')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('テーマの警告は warnings に載せる', async () => {
    await explains('`slide_page` ツールのテーマの警告のテストです。参照 yaml を持たないテーマの場合に、テーマの警告が `warnings` に含まれることを確認します。')
    const directory = givenStepSync('参照 yaml を持たないテーマの Slidev のプロジェクトを作ってある', () => makeProjectDirectory({ themeFixture: BARE_FIXTURE, themeName: BARE_NAME }))

    const result = await whenStep('参照 yaml の無いテーマで slide_page を呼ぶ', async () => tool.handler({ layout: 'one', dir: directory, file: 'page' }, CALL))

    thenStepSync('warnings に接頭辞の無い警告が入る', () => {
      expect(dataOf(result)['warnings']).toEqual(expect.arrayContaining([expect.any(String)]))
      expect(String(dataOf(result)['warnings'])).not.toContain('warning: ')
    })
  })
})

describe('slide_page の失敗ルート', () => {
  // catalog 一致確認がファイル読み取りより先にあることの pin。順序が破損すると任意ファイル読みになる。
  it.each([
    '../../../etc/passwd',
    '_common',
    '_template',
    'Plain',
    ' plain ',
    '',
    // status: hidden は catalog から落ちるため、ファイルが実在しても選べない。
    'secret',
  ])('一覧にない layout (%s) を指定すると、ファイルを読まずに unknown-layout のエラーを返す', async (layout) => {
    await explains('`slide_page` ツールのレイアウト名の検証のテストです。`../../../etc/passwd` や `_common` など一覧にない名前を指定した場合に、ファイルを読まず `unknown-layout` のエラーを返すことを確認します。')
    const directory = givenStepSync('hidden の参照 yaml を足した Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(
        path.join(themeReferences(directory), 'secret.yaml'),
        'layout: secret\ncategory: text\nstatus: hidden\nexamples:\n  - name: 基本\n'
        + '    frontmatter: |\n      ---\n      layout: secret\n      ---\n',
        'utf8',
      )
      return directory
    })

    const result = await whenStep('一覧にないレイアウトで slide_page を呼ぶ', async () => tool.handler({ layout, dir: directory, file: 'page' }, CALL))

    thenStepSync('unknown-layout のエラーが返る', () => {
      expect(structuredOf(result)['kind'], `layout: ${layout}`).toBe('unknown-layout')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory), `layout: ${layout}`).toEqual([])
    })
  })

  it('examples を持たない参照 yaml はページを作らずに失敗する', async () => {
    await explains('`slide_page` ツールの参照 yaml の検証のテストです。`examples` を持たない参照 yaml の場合に、`skeleton-unavailable` のエラーを返し、ページを作らないことを確認します。')
    const directory = givenStepSync('examples を持たない参照 yaml を足した Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(
        path.join(themeReferences(directory), 'no-examples.yaml'),
        'layout: no-examples\ndescription: examples を持たない参照\ncategory: text\n\nincludes:\n  - _common\n',
        'utf8',
      )
      return directory
    })

    const result = await whenStep('examples の無いレイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'no-examples', dir: directory, file: 'page' }, CALL))

    thenStepSync('skeleton-unavailable のエラーが返る', () => {
      expect(structuredOf(result)['kind']).toBe('skeleton-unavailable')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('includes 宣言を持たない参照でも生成でき、includes は空になる', async () => {
    await explains('`slide_page` ツールの `includes` の読み取りのテストです。参照 yaml に `includes` の宣言がない場合でも、ページを書き出し、結果の `includes` が空になることを確認します。')
    const directory = givenStepSync('includes を持たない参照 yaml を足した Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(
        path.join(themeReferences(directory), 'standalone.yaml'),
        'layout: standalone\ndescription: includes を持たない参照\ncategory: text\nexamples:\n  - name: 基本\n'
        + '    frontmatter: |\n      ---\n      layout: standalone\n      ---\n',
        'utf8',
      )
      return directory
    })

    const result = await whenStep('includes の無いレイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'standalone', dir: directory, file: 'page' }, CALL))

    thenStepSync('成功して includes が空になる', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      expect(dataOf(result)['includes']).toEqual({})
    })
  })

  it('examples が `---` で囲まれていない参照 yaml はページを作らずに失敗する', async () => {
    // 囲みが無い雛形をそのまま書くと「フロントマター無しの Markdown 本文」になり、
    // レイアウトの当たらないページが通知なしに出来る。書き込む前に弾く。
    await explains('`slide_page` ツールの雛形の検証のテストです。`examples` の雛形が `---` で囲まれていない場合に、`skeleton-unavailable` のエラーを返し、ページを作らないことを確認します。')
    const directory = givenStepSync('--- で囲まれていない examples の参照 yaml を足した Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      writeFileSync(
        path.join(themeReferences(directory), 'unwrapped.yaml'),
        'layout: unwrapped\ndescription: 囲みの無い examples\ncategory: text\nexamples:\n  - name: 基本\n'
        + '    frontmatter: |\n      layout: unwrapped\n      title: 囲み無し\n',
        'utf8',
      )
      return directory
    })

    const result = await whenStep('囲みの無い雛形のレイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'unwrapped', dir: directory, file: 'page' }, CALL))

    thenStepSync('skeleton-unavailable のエラーが返り、detail に --- の案内が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('skeleton-unavailable')
      expect(textOf(dataOf(result)['detail'])).toContain('---')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('参照 yaml を読めないと、書き込みの失敗とは別の reference-read-failed のエラーを返す', async () => {
    // catalog の確認の後に参照 yaml が消える競合を、読み取りの差し替えで再現する。
    await explains('`slide_page` ツールの参照 yaml の読み取りに失敗した場合のテストです。一覧の確認の後でファイルが消えた場合に、`reference-read-failed` のエラーを返し、ファイルを作らないことを確認します。')
    const { directory, racing } = givenStepSync('読み取りが ENOENT で失敗する slide_page を組み立ててある', () => ({
      directory: makeProjectDirectory(),
      racing: withOutputCheck(slidePageTool(() => Promise.reject(new Error('ENOENT: no such file (race)')))),
    }))

    const result = await whenStep('参照 yaml を読めない状態で slide_page を呼ぶ', async () => racing.handler({ layout: 'plain', dir: directory, file: 'page' }, CALL))

    thenStepSync('reference-read-failed のエラーが返り、detail に plain.yaml・race・対処の方法が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('reference-read-failed')
      expect(textOf(dataOf(result)['detail'])).toContain('(fix: check that you have permission to read the file)')
      expect(textOf(dataOf(result)['detail'])).toContain('plain.yaml')
      expect(textOf(dataOf(result)['detail'])).toContain('race')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('書き込みに失敗すると、例外を投げずに write-failed の結果を structuredContent つきで返す', async () => {
    // ハンドラから例外が抜けると SDK が structuredContent 無しの応答を作り、
    // outputSchema を宣言したツールの契約が破れる。ENAMETOOLONG でルートを踏む。
    await explains('`slide_page` ツールの書き込みに失敗した場合のテストです。ファイル名が長すぎて書き込めない場合に、例外を発生させず、`write-failed` のエラーを `structuredContent` つきで返すことを確認します。')
    const directory = givenStepSync('テーマを張った Slidev のプロジェクトを作ってある', () => makeProjectDirectory())

    const result = await whenStep('300 文字の file で slide_page を呼ぶ', async () => tool.handler(
      { layout: 'plain', dir: directory, file: 'a'.repeat(300) },
      CALL,
    ))

    thenStepSync('write-failed のエラーが返り、detail に ENAMETOOLONG と対処の方法が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('write-failed')
      expect(textOf(dataOf(result)['detail'])).toContain('ENAMETOOLONG')
      expect(textOf(dataOf(result)['detail'])).toMatch(/\(fix: .*the length of the file name\)/)
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('共通仕様の yaml を読めないと、書き込みの失敗とは別の reference-read-failed のエラーを返す', async () => {
    await explains('`slide_page` ツールの共通仕様の yaml の読み取りに失敗した場合のテストです。`reference-read-failed` のエラーと対処の方法を返し、ファイルを作らないことを確認します。')
    const { directory, failing } = givenStepSync('_common.yaml の読み取りだけが失敗する slide_page を組み立ててある', () => ({
      directory: makeProjectDirectory(),
      failing: withOutputCheck(slidePageTool(async (file) => {
        if (path.basename(file) === '_common.yaml') throw new Error('EACCES: permission denied')
        return await readFile(file, 'utf8')
      })),
    }))

    const result = await whenStep('共通仕様を読めない状態で slide_page を呼ぶ', async () => failing.handler({ layout: 'plain', dir: directory, file: 'page' }, CALL))

    thenStepSync('reference-read-failed のエラーが返り、detail に _common.yaml と対処の方法が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('reference-read-failed')
      expect(textOf(dataOf(result)['detail'])).toMatch(/_common\.yaml.*\(fix: check that you have permission to read the file\)/)
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('pages という名前のファイルがあると、file-exists ではなく write-failed のエラーを返す', async () => {
    await explains('`slide_page` ツールの `pages/` の作成に失敗した場合のテストです。`pages` がディレクトリでなくファイルの場合に、`force` では解決しないので、`write-failed` のエラーと対処の方法を返すことを確認します。')
    const directory = givenStepSync('pages という名前のファイルがある Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      rmSync(path.join(directory, 'pages'), { recursive: true })
      writeFileSync(path.join(directory, 'pages'), '', 'utf8')
      return directory
    })

    const result = await whenStep('pages がファイルの Slidev のプロジェクトで slide_page を呼ぶ', async () => tool.handler({ layout: 'plain', dir: directory, file: 'page' }, CALL))

    thenStepSync('write-failed のエラーが返り、detail に pages/ の確認が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('write-failed')
      expect(textOf(dataOf(result)['detail'])).toContain('(fix: check that pages/ is a directory that you can write to')
    })
  })

  it('includes の名前が references/ の外を指すと、ファイルを読まずに broken-reference のエラーを返す', async () => {
    await explains('`slide_page` ツールの `includes` の検証のテストです。`includes` の名前が `references/` の外の実在する yaml を指す場合に、内容を返さずに `broken-reference` のエラーを返すことを確認します。')
    const directory = givenStepSync('references/ の外の yaml を include する参照 yaml を足した Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      const references = themeReferences(directory)
      writeFileSync(path.join(references, '..', 'outside.yaml'), 'secret: value\n', 'utf8')
      writeFileSync(
        path.join(references, 'escaping.yaml'),
        'layout: escaping\ndescription: 外の yaml を include する参照\ncategory: text\nincludes: [../outside]\nexamples:\n  - name: 基本\n'
        + '    frontmatter: |\n      ---\n      layout: escaping\n      ---\n',
        'utf8',
      )
      return directory
    })

    const result = await whenStep('外の yaml を include するレイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'escaping', dir: directory, file: 'page' }, CALL))

    thenStepSync('broken-reference のエラーが返り、detail に references/ の yaml の指定が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('broken-reference')
      expect(textOf(dataOf(result)['detail'])).toContain('specify the name of a yaml file in references/')
      expect(JSON.stringify(result)).not.toContain('secret')
    })
    thenStepSync('pages/ にファイルが作られていない', () => {
      expect(pageFilesOf(directory)).toEqual([])
    })
  })

  it('__proto__ を include する参照でもキーを取りこぼさない', async () => {
    await explains('`slide_page` ツールの `includes` のキーのテストです。`__proto__` を include する参照 yaml の場合に、そのキーを取りこぼさず、内容が `includes` に含まれることを確認します。')
    const directory = givenStepSync('__proto__ を include する参照 yaml を足した Slidev のプロジェクトを作ってある', () => {
      const directory = makeProjectDirectory()
      const references = themeReferences(directory)
      writeFileSync(path.join(references, '__proto__.yaml'), 'name: 危険なキー\n', 'utf8')
      writeFileSync(
        path.join(references, 'prototyped.yaml'),
        'layout: prototyped\ndescription: __proto__ を include する参照\ncategory: text\nincludes:\n'
        + '  - __proto__\nexamples:\n  - name: 基本\n'
        + '    frontmatter: |\n      ---\n      layout: prototyped\n      ---\n',
        'utf8',
      )
      return directory
    })

    const result = await whenStep('__proto__ を include するレイアウトで slide_page を呼ぶ', async () => tool.handler({ layout: 'prototyped', dir: directory, file: 'page' }, CALL))
    const includes = dataOf(result)['includes']

    thenStepSync('成功して includes の __proto__ に内容が入る', () => {
      expect(structuredOf(result)).not.toHaveProperty('kind')
      if (!isRecord(includes)) throw new Error('includes が返っていません')
      expect(Object.keys(includes)).toEqual(['__proto__'])
      expect(textOf(Object.getOwnPropertyDescriptor(includes, '__proto__')?.value)).toContain('危険なキー')
    })
  })
})

describe('取り消し済みの呼び出し', () => {
  it('slide_page の呼び出しが取り消されていると、ファイルを作成しない', async () => {
    await explains('`slide_page` の呼び出しの取り消しのテストです。取り消し済みの呼び出しを処理した場合に、結果のファイルを作成しないことを確認します。')
    const { project, output } = givenStepSync('有効な入力と、まだ存在しない出力先がある', () => {
      const project = makeProjectDirectory()
      return { project, output: path.join(project, 'pages', 'strategy.md') }
    })

    const result = await whenStep('取り消し済みの呼び出しとしてツールを実行する', async () => await slidePageTool().handler({ layout: 'plain', dir: project, file: 'strategy' }, CANCELLED))

    thenStepSync('取り消しのエラーになり、出力先にファイルが存在しない', () => {
      expect(result.isError).toBe(true)
      expect(JSON.stringify(result.structuredContent)).toContain('abort')
      expect(existsSync(output)).toBe(false)
    })
  })
})
