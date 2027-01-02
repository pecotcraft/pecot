/**
@module-tag component
*/
// cli/src/ と eslint の規則・設定の固定の文言が英語であることを確かめる（spec 021 FR-015 / SC-007）。
// 対象は文字列リテラルとテンプレートリテラルの固定部分。コメント・`${}` の中・tests/・dist/・node_modules/・*.test.ts は外す。

/* eslint-disable security/detect-non-literal-fs-filename -- src ツリーの走査と読み込みのみ */
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('PV-MCP-COMMON')

// tests/unit → プラグインのルート。報告のパスと例外の file はこのルートからの相対にする。
const PLUGIN_ROOT = path.resolve(import.meta.dirname, '..', '..', '..')
const SOURCE_ROOT = path.join(PLUGIN_ROOT, 'cli', 'src')
const SLIDEV_ROOT = path.join(PLUGIN_ROOT, 'assets', 'slidev')
const ESLINT_ROOT = path.join(SLIDEV_ROOT, 'scripts', 'eslint')
const EXCLUDED_DIRS = new Set(['tests', 'dist', 'node_modules'])

// かな・CJK 漢字（拡張を含む）・CJK の句読点・全角形。pecot-workflow の test_english_only.py と同じ範囲。
// eslint-disable-next-line security/detect-unsafe-regex -- 文字クラス 1 つだけで量指定子が無く、後戻りしない
const JAPANESE = /[\u{3000}-\u{303F}\u{3040}-\u{30FF}\u{31F0}-\u{31FF}\u{3400}-\u{4DBF}\u{4E00}-\u{9FFF}\u{F900}-\u{FAFF}\u{FF00}-\u{FFEF}]/u

interface Allowed {
  readonly file: string
  readonly text: string
}

// 例外: エージェントへの文言でなく、利用者に渡す帳票（evidence の xlsx）のシート名とセルに入る中身。
// 例外: 利用者のリポジトリに作成する `.pecotv/.gitignore` のコメント。フックが作成する内容と同じにする。
// 例外: このリポのテストの題の規則（.claude/rules/test-titles.md）。slidev の scripts のテストにだけ当たり、slide_lint を通らない。
const ALLOWED: readonly Allowed[] = [
  { file: 'cli/src/domain/evidence-xlsx/layout.ts', text: '作成日' },
  { file: 'cli/src/domain/evidence-xlsx/layout.ts', text: '実行コマンド' },
  { file: 'cli/src/domain/evidence-xlsx/layout.ts', text: '項目へ戻る' },
  { file: 'cli/src/domain/evidence-xlsx/layout.ts', text: 'ログ: ' },
  { file: 'cli/src/domain/evidence-xlsx/log-sheet.ts', text: 'ログ' },
  { file: 'cli/src/domain/evidence-xlsx/log-sheet.ts', text: 'ファイル名' },
  { file: 'cli/src/domain/evidence-xlsx/log-sheet.ts', text: 'ファイルの更新日時' },
  { file: 'cli/src/domain/evidence-xlsx/log-sheet.ts', text: '取得日時' },
  { file: 'cli/src/domain/evidence-xlsx/log-sheet.ts', text: '行数' },
  { file: 'cli/src/domain/evidence-xlsx/log-table.ts', text: '行番号' },
  { file: 'cli/src/domain/evidence-xlsx/log-table.ts', text: '内容' },
  { file: 'cli/src/domain/evidence-xlsx/log-table.ts', text: '（続き）' },
  { file: 'cli/src/infra/_shared/draft-ignore.ts', text: '# pecotv の生成物を管理外にする許可の一覧。追跡する設定は無い。\n*\n' },
  { file: 'assets/slidev/eslint.config.js', text: '題に日本語が無い（.claude/rules/test-titles.md）' },
  { file: 'assets/slidev/eslint.config.js', text: '題が句点で終わる（.claude/rules/test-titles.md）' },
  { file: 'assets/slidev/eslint.config.js', text: '。$' },
]

interface Finding {
  readonly file: string
  readonly line: number
  readonly text: string
}

function relativeToPlugin(absolute: string): string {
  return path.relative(PLUGIN_ROOT, absolute).split(path.sep).join('/')
}

function walk(root: string, isWanted: (relative: string) => boolean): readonly string[] {
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => path.join(entry.parentPath, entry.name))
    .filter(absolute => path.relative(root, absolute).split(path.sep).every(part => !EXCLUDED_DIRS.has(part)))
    .map(absolute => relativeToPlugin(absolute))
    .filter(relative => isWanted(relative))
}

function isTs(file: string): boolean {
  return file.endsWith('.ts') && !file.endsWith('.test.ts')
}

function sourceFiles(): readonly string[] {
  // eslint の各パッケージは <package>/index.ts と <package>/lib/**/*.ts が配布側。
  const isEslintSource = (file: string): boolean => {
    const [packageName, second, ...rest] = path.relative(ESLINT_ROOT, path.join(PLUGIN_ROOT, file)).split(path.sep)
    return isTs(file) && packageName !== undefined && (second === 'lib' || (second === 'index.ts' && rest.length === 0))
  }
  const slidevConfigs = readdirSync(SLIDEV_ROOT, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^(?:deck-lint.*|eslint)\.config\.js$/u.test(entry.name))
    .map(entry => relativeToPlugin(path.join(SLIDEV_ROOT, entry.name)))
  return [...walk(SOURCE_ROOT, isTs), ...walk(ESLINT_ROOT, isEslintSource), ...slidevConfigs]
    .toSorted((left, right) => left.localeCompare(right))
}

function japaneseLiterals(file: string, source: string): readonly Finding[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const found: Finding[] = []
  ts.forEachChild(sourceFile, function visit(node) {
    if (
      (ts.isStringLiteral(node)
        || ts.isNoSubstitutionTemplateLiteral(node)
        || ts.isTemplateHead(node)
        || ts.isTemplateMiddle(node)
        || ts.isTemplateTail(node))
      && JAPANESE.test(node.text)
    ) {
      const { line } = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile))
      found.push({ file, line: line + 1, text: node.text })
    }
    ts.forEachChild(node, visit)
  })
  return found
}

function isAllowed(finding: Finding): boolean {
  return ALLOWED.some(allowed => allowed.file === finding.file && allowed.text === finding.text)
}

const FILES = sourceFiles()
const FINDINGS = FILES.flatMap(file => japaneseLiterals(file, readFileSync(path.join(PLUGIN_ROOT, file), 'utf8')))

describe('cli/src/ と eslint の規則・設定の固定の文言が英語', () => {
  it('検索対象の .ts ファイルが 1 件以上見つかる', async () => {
    await explains('`cli/src/` と eslint の規則・設定から、英語の文言を確認する対象の `.ts` ファイルを集める処理のテストです。対象のファイルが 1 件以上見つかることを確認します。')
    const files = givenStepSync('cli/src/ と eslint の規則・設定がある', () => FILES)
    const count = whenStepSync('見つかったファイルの件数を数える', () => files.length)
    thenStepSync('対象の .ts ファイルが 1 件以上見つかる', () => {
      expect(count).toBeGreaterThan(0)
    })
  })

  it('eslint の規則・index.ts・設定ファイルも、検索対象に含まれる', async () => {
    await explains('英語の文言を確認する対象のファイルの一覧のテストです。`textlint.ts` などの規則と各パッケージの `index.ts`、設定ファイルが含まれ、`tests` や `dist` のファイルは含まれないことを確認します。')
    const base = givenStepSync('slidev の assets のディレクトリがある', () => 'assets/slidev')
    const hasExcluded = whenStepSync('tests と dist のファイルを探す', () => FILES.some(file => file.includes('/tests/') || file.includes('/dist/')))
    thenStepSync('規則・index.ts・設定ファイルが含まれ、tests と dist のファイルは含まれない', () => {
      expect(FILES).toEqual(expect.arrayContaining([
        `${base}/scripts/eslint/text-constraints/lib/rules/textlint.ts`,
        `${base}/scripts/eslint/validate-references/index.ts`,
        `${base}/scripts/eslint/_shared/lib/text-measurer.ts`,
        `${base}/deck-lint.config.js`,
        `${base}/deck-lint.env.config.js`,
        `${base}/eslint.config.js`,
      ]))
      expect(hasExcluded).toBe(false)
    })
  })

  it('対象のファイルの文字列リテラルに、日本語の文字が含まれない', async () => {
    await explains('`cli/src/` と eslint の規則・設定の、文字列リテラルとテンプレートリテラルの固定部分のテストです。許可した例外を除き、ひらがな・カタカナ・漢字などの日本語の文字が含まれないことを確認します。')
    const findings = givenStepSync('対象のファイルの文字列リテラルとテンプレートリテラルの固定部分から見つけた、日本語を含むリテラルがある', () => FINDINGS)
    const report = whenStepSync('許可した例外を除いた、日本語を含むリテラルを集める', () => findings.filter(finding => !isAllowed(finding)).map(
      finding => `${finding.file}:${String(finding.line)}: ${finding.text.trim().slice(0, 40)}`,
    ))
    thenStepSync('日本語を含むリテラルが無い', () => {
      expect(report, `Japanese text in string literals:\n${report.join('\n')}`).toEqual([])
    })
  })

  it('許可した例外は、すべて実際に使われている', async () => {
    await explains('日本語の文字を許可する例外の一覧のテストです。一覧のすべての項目が、実際に対象のファイルから見つかることを確認します。')
    const allowedList = givenStepSync('日本語の文字を許可する例外の一覧がある', () => ALLOWED)
    const unused = whenStepSync('使われていない例外を集める', () => allowedList.filter(
      allowed => FINDINGS.every(finding => !(finding.file === allowed.file && finding.text === allowed.text)),
    ))
    thenStepSync('使われていない例外が無い', () => {
      expect(unused).toEqual([])
    })
  })
})

describe('判定器', () => {
  it.each([
    ['const a = \'日本語\'', 1],
    ['const a = "カタカナ"', 1],
    ['const a = `ひらがな ${x}`', 1],
    ['const a = `${x} 漢字 ${y} 終わり`', 2],
    ['const a = \'full-width （）\'', 1],
    ['const a = \'English only — ok → §\'', 0],
    ['const a = `${日本}`', 0],
    ['const a = /[\\u3040-\\u30FF]|あ/u', 0],
    ['// コメント\nconst a = 1', 0],
  ])('ソースが %s のとき、日本語を含むリテラルを %i 件見つける', async (source, expected) => {
    await explains('日本語を含む文字列リテラルを見つける `japaneseLiterals` のテストです。文字列と、テンプレートリテラルの固定部分に日本語がある場合だけ数え、英語や記号だけの文字列、`${}` の中の式、正規表現、コメントは数えないことを確認します。')
    const code = givenStepSync('ソースがある', () => source)
    const literals = whenStepSync('ソースから日本語を含むリテラルを見つける', () => japaneseLiterals('sample.ts', code))
    thenStepSync('期待した件数のリテラルを見つける', () => {
      expect(literals).toHaveLength(expected)
    })
  })
})
