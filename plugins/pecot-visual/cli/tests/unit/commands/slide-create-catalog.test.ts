/**
@module-tag component-integration
*/
// slide create が返すレイアウトの一覧（件数・分類・SKILL.md が名指しするキー名）を、fixture テーマから固定する。
// 期待結果はテーマの references/ から導く。一覧の組み立て規則は domain の references.test.ts が持つ。

/* eslint-disable security/detect-non-literal-fs-filename -- fixture テーマ配下の固定パスと一時ディレクトリだけを触る */
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { executeSlideTheme } from '../../../src/commands/slidev-project/theme.js'
import { compareStrings } from '../../../src/domain/_shared/compare-strings.js'
import { NodeThemeFiles } from '../../../src/infra/slidev-theme/fs.js'
import { useTemporaryDirectory } from '../../_helpers/temporary-directory.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../_helpers/step.js'

testFeature('PV-MCP-SLIDE_CREATE')

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const THEME_ROOT = path.join(PLUGIN_ROOT, 'cli', 'tests', 'fixtures', 'themes', 'with-declaration')
const THEME_NAME = 'slidev-theme-pecotv-test-declared'
const REFERENCES_ROOT = path.join(THEME_ROOT, 'references')

const temporaryRoot = useTemporaryDirectory('pecotv-create-catalog-')

afterEach(() => {
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

/**
fixture テーマを node_modules/<name> に symlink した Slidev のプロジェクトを作る。
*/
function makeProject(): string {
  const project = temporaryRoot('talk')
  mkdirSync(path.join(project, 'node_modules'), { recursive: true })
  writeFileSync(path.join(project, 'slides.md'), `---\ntheme: ${THEME_NAME}\n---\n\n# 表紙\n`)
  writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'talk', dependencies: { [THEME_NAME]: `file:${THEME_ROOT}` } }))
  symlinkSync(THEME_ROOT, path.join(project, 'node_modules', THEME_NAME))
  return project
}

interface ReferenceEntry {
  readonly layout: string
  readonly category: string
  readonly status: string
}

/**
テーマの references/ を直に読み、`_` 始まりの共通 include を除いた各レイアウトの分類と状態を返す。
件数の固定値を書かず、fixture の増減に追従する。
*/
function readReferences(): readonly ReferenceEntry[] {
  return readdirSync(REFERENCES_ROOT)
    .filter(name => name.endsWith('.yaml') && !name.startsWith('_'))
    .toSorted(compareStrings)
    .map((name) => {
      const text = readFileSync(path.join(REFERENCES_ROOT, name), 'utf8')
      return {
        layout: name.replace(/\.yaml$/u, ''),
        category: /^category:\s*'([^']+)'/mu.exec(text)?.[1] ?? '',
        status: /^status:\s*'([^']+)'/mu.exec(text)?.[1] ?? 'stable',
      }
    })
}

describe('fixture テーマの一覧', () => {
  it('hidden を除いたすべてのレイアウトを、分類を付けて返す', async () => {
    await explains('fixture のテーマのレイアウトの一覧のテストです。`references` に書いた内容と比較して、hidden 以外のレイアウトが同じ数で、非推奨と分類が一致し、hidden のレイアウトが含まれないことを確認します。')
    const project = givenStepSync('fixture テーマを張った Slidev のプロジェクトがある', () => makeProject())
    const data = await whenStep('Slidev のプロジェクトで executeSlideTheme を呼ぶ', async () => {
      const { data } = await executeSlideTheme({ dir: project }, { files: new NodeThemeFiles() })
      return data
    })
    const { selectable, hiddenReferences } = whenStepSync('references/ を読んで、選べるものと hidden に分ける', () => {
      const references = readReferences()
      const selectable = references.filter(entry => entry.status !== 'hidden')
      const hiddenReferences = references.filter(entry => entry.status === 'hidden')
      return { selectable, hiddenReferences }
    })
    thenStepSync('hidden 以外のレイアウトと同じ数のレイアウトを返し、hidden のレイアウトを含まず、非推奨のレイアウトが references と一致する', () => {
      const { layouts } = data
      expect(layouts).toHaveLength(selectable.length)
      expect(hiddenReferences.length, 'fixture に hidden が無いと検証にならない').toBeGreaterThan(0)
      for (const hidden of hiddenReferences) {
        expect(layouts.map(entry => entry.layout)).not.toContain(hidden.layout)
      }
      expect(layouts.filter(entry => entry.deprecated).map(entry => entry.layout).toSorted(compareStrings))
        .toEqual(selectable.filter(entry => entry.status === 'deprecated').map(entry => entry.layout))
    })
    thenStepSync('分類の語彙が text と figure だけになる', () => {
      // 語彙は _common.yaml が基準。uncategorized は 1 件も出ない。
      expect(data.categories.map(category => category.id)).toEqual(['text', 'figure'])
    })
    thenStepSync('各レイアウトの所属が references に書いた category と一致し、分類に関する警告は出ない', () => {
      // 件数だけを固定すると、レイアウトを別の分類へ入れ替えた取り違えが通過する。
      // 所属そのものを、references/ に書いた category と照らし合わせる。
      const expected = new Map(selectable.map(entry => [entry.layout, entry.category]))
      const actual = new Map(data.layouts.map(entry => [entry.layout, entry.category]))
      expect(Object.fromEntries(actual)).toEqual(Object.fromEntries(expected))
      // 警告に出るのは宣言の不備だけ。分類の取り違えや読み飛ばしは無い。
      expect(data.warnings.filter(warning => /category|分類/.test(warning))).toEqual([])
    })
  })
})

// SKILL.md は配布物であり、利用環境のエージェントはこの本文だけを手掛かりに応答を読む。
// 本文が名指しするキー名と実際の応答キーが割れると、エージェントは存在しないキーを探す。
describe('v-slidev SKILL.md の応答キー名', () => {
  it('SKILL.md が名指しするキー名が、fixture のテーマの一覧に実在する', async () => {
    await explains('`v-slidev` の `SKILL.md` と応答の整合のテストです。`categories` と `layouts` を名指しする行のキー名が、`executeSlideTheme` の応答のキーに含まれ、選択の手順が使うキーも存在することを確認します。')
    const project = givenStepSync('fixture テーマを張った Slidev のプロジェクトがある', () => makeProject())
    const skill = whenStepSync('v-slidev の SKILL.md を読む', () => {
      const skillPath = path.join(PLUGIN_ROOT, 'skills', 'v-slidev', 'SKILL.md')
      return readFileSync(skillPath, 'utf8')
    })
    const catalog = await whenStep('fixture テーマの一覧を取り出す', async () => {
      const { data } = await executeSlideTheme({ dir: project }, { files: new NodeThemeFiles() })
      return { categories: data.categories, layouts: data.layouts }
    })
    const { categoryKeys, layoutKeys, responseKeys, categoryIds } = whenStepSync('応答のキー名と分類の id を集める', () => {
      const categoryKeys = new Set(catalog.categories.flatMap(category => Object.keys(category)))
      const layoutKeys = new Set(catalog.layouts.flatMap(entry => Object.keys(entry)))
      const responseKeys = [...categoryKeys, ...layoutKeys]
      const categoryIds = new Set(catalog.categories.map(category => category.id))
      return { categoryKeys, layoutKeys, responseKeys, categoryIds }
    })
    const lines = whenStepSync('SKILL.md から名指しの行を集める', () => {
      // 見るのは `categories` / `layouts` を名指しする行だけ。その行のバッククォート
      // トークンのうち、1 語の小文字（= キー名の形）で分類 id でないものをキー名候補とする。
      const lines = skill.split('\n')
        .filter(line => line.includes('`categories`') || line.includes('`layouts`'))
      return lines
    })
    const { containers, fields } = whenStepSync('名指しの行のバッククォートからキー名を集める', () => {
      const containers = new Set<string>()
      const fields = new Set<string>()
      for (const line of lines) {
        for (const [, token = ''] of line.matchAll(/`([^`]+)`/g)) {
          if (token === 'categories' || token === 'layouts') containers.add(token)
          else if (/^[a-z]+$/.test(token) && !categoryIds.has(token)) fields.add(token)
        }
      }
      return { containers, fields }
    })
    thenStepSync('SKILL.md に categories か layouts を名指しする行がある', () => {
      expect(lines.length).toBeGreaterThan(0)
    })
    thenStepSync('名指しされる応答の入れ物が categories と layouts で、一覧のフィールド名と一致する', () => {
      // 応答の入れ物 2 つは一覧のフィールド名そのもの。
      expect(containers).toEqual(new Set(['categories', 'layouts']))
      expect(Object.keys(catalog).toSorted(compareStrings)).toEqual(['categories', 'layouts'])
    })
    thenStepSync('SKILL.md が名指しするキー名がすべて応答のキーに存在する', () => {
      expect(fields.size).toBeGreaterThan(0)
      for (const field of fields) {
        expect(responseKeys, `SKILL.md が名指しする '${field}' が応答キーに無い`).toContain(field)
      }
    })
    thenStepSync('選択手順が使う id・label・question・layout・description・category・deprecated のキーが応答に存在する', () => {
      // Step 2 の選択手順が依存するキーは、実キー側にも必ず在ること。
      expect([...categoryKeys]).toEqual(expect.arrayContaining(['id', 'label', 'question']))
      expect([...layoutKeys])
        .toEqual(expect.arrayContaining(['layout', 'description', 'category', 'deprecated']))
    })
  })
})
