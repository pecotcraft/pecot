/**
@module-tag component
*/
// テスト用テーマ 2 つ（宣言ありの with-declaration と、なしの without-declaration）の構成を固定する。後続のテストの前提。

/* eslint-disable security/detect-non-literal-fs-filename -- fixture ツリーの走査と読み込みのみ */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'

import { extractSkeleton, isFrontmatterBlock } from '../../../src/domain/slidev-theme/skeleton.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_THEME')

// tests/unit/fixtures → tests/fixtures/themes
const THEMES_ROOT = path.resolve(import.meta.dirname, '..', '..', 'fixtures', 'themes')
const DECLARED = path.join(THEMES_ROOT, 'with-declaration')
const BARE = path.join(THEMES_ROOT, 'without-declaration')
const DEP = path.join(THEMES_ROOT, 'theme-only-dep')

interface PackageJson {
  readonly name?: string
  readonly version?: string
  readonly private?: boolean
  readonly type?: string
  readonly peerDependencies?: Record<string, string>
  readonly scripts?: unknown
  readonly engines?: Record<string, string>
  readonly dependencies?: Record<string, string>
}

interface ThemeDeclaration {
  readonly schema?: number
  readonly slide?: { width?: number, height?: number }
  readonly fonts?: { body?: string[], heading?: string[], eastAsian?: string }
  readonly fontSizes?: Record<string, number>
  readonly pptx?: { eastAsianFont?: string, linkColor?: string }
  readonly lint?: { rules?: Record<string, string> }
  readonly layouts?: { references?: string }
  readonly drawio?: {
    panels?: Record<string, { width: number, height: number }>
    markerLayouts?: string[]
  }
}

interface LayoutReference {
  readonly layout?: string
  readonly description?: string
  readonly category?: string
  readonly includes?: string[]
  readonly props?: Record<string, unknown>
  readonly text_constraints?: Record<string, unknown>
  readonly layout_categories?: { id: string }[]
}

function readPackage(file: string): PackageJson {
  // eslint-disable-next-line no-restricted-syntax -- fixture の JSON を test 用の型へ絞り込む
  return JSON.parse(readFileSync(file, 'utf8')) as PackageJson
}

function readDeclaration(file: string): ThemeDeclaration {
  // eslint-disable-next-line no-restricted-syntax -- fixture の JSON を test 用の型へ絞り込む
  return JSON.parse(readFileSync(file, 'utf8')) as ThemeDeclaration
}

function readYaml(file: string): LayoutReference {
  // eslint-disable-next-line no-restricted-syntax -- fixture の yaml を test 用の型へ絞り込む
  return parse(readFileSync(file, 'utf8')) as LayoutReference
}

function byName(left = '', right = ''): number {
  return left.localeCompare(right)
}

function listFiles(directory: string): readonly string[] {
  const entries = existsSync(directory)
    ? readdirSync(directory, { recursive: true, withFileTypes: true })
    : []
  return entries
    .filter(entry => entry.isFile())
    .map(entry => path.relative(directory, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .toSorted(byName)
}

function declaredLayoutNames(): readonly string[] {
  return listFiles(path.join(DECLARED, 'layouts'))
    .filter(file => file.endsWith('.vue'))
    .map(file => file.replace(/\.vue$/u, ''))
}

describe('テスト用テーマのファイル構成', () => {
  it('宣言ありのテスト用テーマは、宣言・references・layouts・public などのファイルを持つ', async () => {
    await explains('テスト用テーマ `with-declaration` のファイル構成のテストです。`pecot-theme.json`・`references/`・`layouts/`・`public/`・`styles/` の下のファイルを、期待した一覧のとおりに持つことを確認します。')
    const root = givenStepSync('テスト用テーマ with-declaration のディレクトリがある', () => DECLARED)
    const files = whenStepSync('ディレクトリの下のファイルを一覧にする', () => listFiles(root))
    thenStepSync('宣言・references・layouts・public・styles の下の決めたファイルだけを並べる', () => {
      expect(files).toEqual([
        'layouts/cover.vue',
        'layouts/end.vue',
        'layouts/legacy-panel.vue',
        'layouts/link.vue',
        'layouts/marked.vue',
        'layouts/panel.vue',
        'layouts/plain.vue',
        'layouts/scratch.vue',
        'layouts/section.vue',
        'package.json',
        'pecot-theme.json',
        'public/fonts/Inter-latin.woff2',
        'public/fonts/Inter-OFL.txt',
        'public/fonts/NotoSansJP-latin.woff2',
        'public/fonts/NotoSansJP-OFL.txt',
        'public/sample.png',
        'public/sample.svg',
        'references/_common.yaml',
        'references/cover.yaml',
        'references/end.yaml',
        'references/legacy-panel.yaml',
        'references/link.yaml',
        'references/marked.yaml',
        'references/panel.yaml',
        'references/plain.yaml',
        'references/scratch.yaml',
        'references/section.yaml',
        'styles/index.css',
      ])
    })
  })

  it('宣言なしのテスト用テーマは、layouts と package.json だけを持ち、宣言と references を持たない', async () => {
    await explains('テスト用テーマ `without-declaration` のファイル構成のテストです。`layouts/` の 2 ファイルと `package.json` だけがあり、`pecot-theme.json` と `references/` が存在しないことを確認します。')
    const root = givenStepSync('テスト用テーマ without-declaration のディレクトリがある', () => BARE)
    const files = whenStepSync('ディレクトリの下のファイルを一覧にする', () => listFiles(root))
    thenStepSync('layouts の 2 ファイルと package.json だけを並べる', () => {
      expect(files).toEqual([
        'layouts/one.vue',
        'layouts/two.vue',
        'package.json',
      ])
    })
    thenStepSync('宣言ファイルと references が存在しない', () => {
      expect(existsSync(path.join(root, 'pecot-theme.json'))).toBe(false)
      expect(existsSync(path.join(root, 'references'))).toBe(false)
    })
  })
})

describe('package.json', () => {
  it.each([
    ['with-declaration', DECLARED, 'slidev-theme-pecotv-test-declared'],
    ['without-declaration', BARE, 'slidev-theme-pecotv-test-bare'],
  ])('%s は、取得時に何も実行しない形で、vue を peerDependencies に持つ', async (_label, root, name) => {
    await explains('テスト用テーマの `package.json` のテストです。名前・版・`private`・`type` が決めた値で、`scripts` を持たず、`peerDependencies` に `vue` と `@slidev/client` を持つことを確認します。')
    givenStepSync('テーマのディレクトリがある', () => root)
    const packageJson = whenStepSync('テーマの package.json を読む', () => readPackage(path.join(root, 'package.json')))

    thenStepSync('名前・版・private・type を決めた値で持ち、peerDependencies に vue と @slidev/client を持ち、scripts は無く、engines は node だけ', () => {
      expect(packageJson.name).toBe(name)
      expect(packageJson.version).toBe('0.0.0')
      expect(packageJson.private).toBe(true)
      expect(packageJson.type).toBe('module')
      expect(packageJson.peerDependencies).toHaveProperty('vue')
      expect(packageJson.peerDependencies).toHaveProperty('@slidev/client')
      expect(packageJson).not.toHaveProperty('scripts')
      expect(packageJson.engines).toHaveProperty('node')
      expect(packageJson.engines).not.toHaveProperty('slidev')
    })
  })

  it('宣言ありのテスト用テーマの dependencies は、テーマだけが使う依存 1 つだけにする', async () => {
    await explains('テスト用テーマ `with-declaration` の `package.json` のテストです。`dependencies` が `pecotv-test-theme-dep` の 1 つだけで、`file:../theme-only-dep` を指していることを確認します。')
    const declared = givenStepSync('宣言ありのテーマのディレクトリがある', () => DECLARED)
    const packageJson = whenStepSync('宣言ありのテーマの package.json を読む', () => readPackage(path.join(declared, 'package.json')))

    thenStepSync('dependencies に file:../theme-only-dep を指す依存 1 つだけを持つ', () => {
      expect(packageJson.dependencies).toEqual({ 'pecotv-test-theme-dep': 'file:../theme-only-dep' })
    })
  })

  it('宣言なしのテスト用テーマは、dependencies を持たない', async () => {
    await explains('テスト用テーマ `without-declaration` の `package.json` のテストです。`dependencies` の項目が存在しないことを確認します。')
    const bare = givenStepSync('宣言なしのテーマのディレクトリがある', () => BARE)
    const packageJson = whenStepSync('宣言なしのテーマの package.json を読む', () => readPackage(path.join(bare, 'package.json')))
    thenStepSync('dependencies の項目を持たない', () => {
      expect(packageJson).not.toHaveProperty('dependencies')
    })
  })

  it('テーマだけが使う依存は、engines.node と vue の peerDependencies を固定し、ファイルは 2 つだけにする', async () => {
    await explains('テスト用の依存 `theme-only-dep` のテストです。`engines.node` と `peerDependencies` が決めた値で、`dependencies` がなく、ファイルが `index.js` と `package.json` だけであることを確認します。')
    const dependency = givenStepSync('テーマだけが使う依存のディレクトリがある', () => DEP)
    const packageJson = whenStepSync('テーマだけが使う依存の package.json を読む', () => readPackage(path.join(dependency, 'package.json')))

    const files = whenStepSync('依存のディレクトリの下のファイルを一覧にする', () => listFiles(dependency))

    thenStepSync('名前と engines と peerDependencies を決めた値で持ち、dependencies を持たず、ファイルが index.js と package.json の 2 つだけになる', () => {
      expect(packageJson.name).toBe('pecotv-test-theme-dep')
      expect(packageJson.engines).toEqual({ node: '^24.24.0 || >=26.15.1' })
      expect(packageJson.peerDependencies).toEqual({ vue: '^3.5.44' })
      expect(packageJson).not.toHaveProperty('dependencies')
      expect(files).toEqual(['index.js', 'package.json'])
    })
  })
})

describe('pecot-theme.json', () => {
  const declaration = readDeclaration(path.join(DECLARED, 'pecot-theme.json'))

  it('宣言ファイルは、テーマの宣言に必要な項目をすべて持つ', async () => {
    await explains('テスト用テーマの `pecot-theme.json` のテストです。`schema`・`slide`・`fonts`・`fontSizes`・`pptx`・`lint.rules`・`layouts` が、決めた値で書かれていることを確認します。')
    const file = givenStepSync('テスト用テーマの宣言ファイルがある', () => path.join(DECLARED, 'pecot-theme.json'))
    const loaded = whenStepSync('宣言ファイルを読む', () => readDeclaration(file))
    thenStepSync('schema・slide・fonts・fontSizes・pptx・lint.rules・layouts を決めた値で持つ', () => {
      expect(loaded.schema).toBe(1)
      expect(loaded.slide).toEqual({ width: 960, height: 540 })
      expect(loaded.fonts).toEqual({
        body: ['Test Sans'],
        heading: ['Test Sans'],
        eastAsian: 'Test Sans JP',
      })
      expect(loaded.fontSizes).toEqual({ heading: 18, headingSm: 15, body: 14, bodySm: 11, label: 10 })
      expect(loaded.pptx).toEqual({ eastAsianFont: 'Test Sans JP', linkColor: '0A7F3F' })
      expect(loaded.lint?.rules).toEqual({
        'slidev-pages-lint/no-unknown-props': 'error',
        'slidev-pages-lint/no-missing-page': 'error',
        'text-constraints/max-chars': 'error',
      })
      expect(loaded.layouts).toEqual({ references: 'references' })
    })
  })

  it('宣言ファイルに書いた draw.io の枠と印のレイアウトは、layouts に存在する', async () => {
    await explains('テスト用テーマの `pecot-theme.json` の `drawio` のテストです。`panels` と `markerLayouts` に書いたレイアウトの名前が、すべて `layouts/` のファイル名として存在することを確認します。')
    const drawio = givenStepSync('テスト用テーマの宣言ファイルの drawio がある', () => declaration.drawio)
    const names = whenStepSync('layouts のレイアウト名を集める', () => declaredLayoutNames())
    thenStepSync('panels と markerLayouts のレイアウト名が、すべて layouts に存在する', () => {
      expect(drawio?.panels).toEqual({ panel: { width: 400, height: 300 } })
      expect(drawio?.markerLayouts).toEqual(['marked'])
      const panelNames = Object.keys(drawio?.panels ?? {})
      const markerNames = drawio?.markerLayouts ?? []
      for (const name of panelNames) {
        expect(names).toContain(name)
      }
      for (const name of markerNames) {
        expect(names).toContain(name)
      }
    })
  })
})

const DECLARED_LAYOUTS = ['cover', 'end', 'legacy-panel', 'link', 'marked', 'panel', 'plain', 'scratch', 'section']

describe('references', () => {
  const directory = path.join(DECLARED, 'references')
  const layoutFiles = listFiles(directory).filter(file => file !== '_common.yaml')

  it('_common.yaml は、description と 2 つ以上のカテゴリを持つ', async () => {
    await explains('テスト用テーマの `references/_common.yaml` のテストです。文字列の `description` と、2 つ以上の `layout_categories` を持つことを確認します。')
    const referencesDirectory = givenStepSync('references のディレクトリがある', () => directory)
    const common = whenStepSync('_common.yaml を読む', () => readYaml(path.join(referencesDirectory, '_common.yaml')))

    thenStepSync('文字列の description と 2 つ以上のカテゴリを持つ', () => {
      expect(common.description).toEqual(expect.any(String))
      expect(common.layout_categories?.length).toBeGreaterThanOrEqual(2)
    })
  })

  it('references の layout の値は、layouts の .vue のファイル名と 1 対 1 で対応する', async () => {
    await explains('テスト用テーマの `references/` と `layouts/` の対応のテストです。各 yaml の `layout` の値が、`layouts/` の `.vue` のファイル名の一覧と過不足なく一致することを確認します。')
    const files = givenStepSync('_common.yaml を除く references の宣言ファイルがある', () => layoutFiles)
    const declared = whenStepSync('references の layout の値を集める', () => {
      const declared = files.map(file => readYaml(path.join(directory, file)).layout)
        .toSorted(byName)
      return declared
    })
    const vueNames = whenStepSync('layouts の .vue のファイル名を集める', () => declaredLayoutNames().toSorted(byName))

    thenStepSync('layouts の .vue のファイル名と過不足なく一致する', () => {
      expect(declared).toEqual(vueNames)
      expect(declared).toEqual(['cover', 'end', 'legacy-panel', 'link', 'marked', 'panel', 'plain', 'scratch', 'section'])
    })
  })

  // hidden の scratch は一覧に出ないため、分類を持たない。
  it.each(DECLARED_LAYOUTS.filter(name => name !== 'scratch'))('%s の宣言は、_template.yaml の項目を持ち、includes は _common だけにする', async (name) => {
    await explains('テスト用テーマの `references/` にあるレイアウトの宣言のテストです。`layout`・`description`・`props`・`text_constraints` を持ち、`includes` が `_common` だけであることを確認します。')
    givenStepSync('レイアウト名と references のディレクトリがある', () => ({ name, directory }))
    const reference = whenStepSync('references の宣言を読む', () => readYaml(path.join(directory, `${name}.yaml`)))
    const categories = whenStepSync('_common.yaml のカテゴリの id を集める', () => (readYaml(path.join(directory, '_common.yaml')).layout_categories ?? []).map(category => category.id))

    thenStepSync('layout・description・props・text_constraints を持ち、includes が _common だけで、category が _common のカテゴリにある', () => {
      expect(reference.layout).toBe(name)
      expect(reference.description).toEqual(expect.any(String))
      expect(reference.includes).toEqual(['_common'])
      expect(reference.props).toBeTypeOf('object')
      expect(reference.text_constraints).toBeTypeOf('object')
      expect(categories).toContain(reference.category)
    })
  })

  it.each(DECLARED_LAYOUTS)('%s の宣言は、examples に --- で囲んだ frontmatter を 1 件以上持つ', async (name) => {
    await explains('テスト用テーマの `references/` にあるレイアウトの宣言のテストです。`examples` から取り出した見本が `---` で囲んだ frontmatter で、その `layout` に自分のレイアウト名を指定していることを確認します。')
    givenStepSync('レイアウト名と references のディレクトリがある', () => ({ name, directory }))
    const text = whenStepSync('宣言のテキストを読む', () => readFileSync(path.join(directory, `${name}.yaml`), 'utf8'))

    const skeleton = whenStepSync('examples から見本を取り出す', () => extractSkeleton(text))

    thenStepSync('examples の見本が --- で囲んだ frontmatter で、layout に自分の名前を指定している', () => {
      expect(skeleton, `${name}.yaml の examples`).toSatisfy(isFrontmatterBlock)
      expect(skeleton).toContain(`layout: ${name}\n`)
    })
  })
})
