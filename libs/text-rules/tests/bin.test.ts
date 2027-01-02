/**
@module-tag component-integration
*/
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import type { TextlintPluginProcessor } from '@textlint/types'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { TextlintKernelDescriptor } from '@textlint/kernel'
import { buildDescriptor } from '../src/descriptor.js'
import { formatMessage, main, parseArgv, REAL_DEPS, relativeToCwd, stripCommitComments } from '../src/main.js'
import type { IgnoreCheck, MainDependencies } from '../src/main.js'
import { buildRules } from '../src/rules.js'
import { sentence } from './helpers/strings.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('TEXT_RULES-COMMAND-PECOT_TEXT_LINT')

// 感嘆符の literal は日本語の文字列で no-exclamation-question-mark に止められるので、入力例は日本語を含まない定数に置く。
const BREAKING = 'feat!:'
const BREAKING_SCOPED = 'feat(x)!:'
const SCISSORS = '# ------------------------ >8 ------------------------'
const descriptor = buildDescriptor()

// 除外の判定のスタブ。既定はどのファイルも除外しない。
function ignoring(check: IgnoreCheck): MainDependencies['ignoreCheck'] {
  return vi.fn<MainDependencies['ignoreCheck']>().mockResolvedValue(check)
}
const ignoreNothing = ignoring(vi.fn<IgnoreCheck>().mockResolvedValue(false))
const ignoreSpecs = ignoring(vi.fn<IgnoreCheck>().mockImplementation(file => Promise.resolve(file.startsWith('specs/'))))
const ignoreCheckFailing = ignoring(vi.fn<IgnoreCheck>().mockRejectedValue(new Error('Failed to read ignore file: .textlintignore')))

interface Run {
  readonly code: number
  readonly stdout: readonly string[]
  readonly stderr: readonly string[]
}

// I/O 境界（ファイル読み込みと出力）だけを差し替え、kernel と規則は実物を使う。
async function run(argv: readonly string[], files: Readonly<Record<string, string>>, overrides: Partial<MainDependencies> = {}): Promise<Run> {
  const stdout: string[] = []
  const stderr: string[] = []
  const contents = new Map(Object.entries(files))
  const code = await main(argv, {
    descriptor: () => descriptor,
    readFile: (file) => {
      const text = contents.get(file)
      return text === undefined ? Promise.reject(new Error(`ENOENT: ${file}`)) : Promise.resolve(text)
    },
    stdout: (text) => {
      stdout.push(text)
    },
    stderr: (text) => {
      stderr.push(text)
    },
    ignoreCheck: ignoreNothing,
    ...overrides,
  })
  return { code, stdout, stderr }
}

function wordLines(result: Run): string[] {
  return result.stdout.filter(line => line.includes(' ja-no-redundant-expression '))
}

describe('main', () => {
  it('違反のある .py ファイルを渡すと、違反ごとに「パス:行:桁 規則 ID メッセージ」の 1 行を出力し、終了コード 1 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。違反を含む `.py` ファイルを渡した場合に、違反ごとに 1 行を標準出力へ出力し、指摘の位置が `sample.py` の 1 行目 6 桁になり、終了コードが 1 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['sample.py'], files: { 'sample.py': `x = "${sentence}"\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(result.stderr).toEqual([])
      expect(result.stdout.length).toBeGreaterThan(0)
      for (const line of result.stdout) {
        expect(line).toMatch(/^sample\.py:\d+:\d+ \S+ [^\n]+\n$/)
      }
      expect(wordLines(result)).toHaveLength(1)
      expect(wordLines(result)[0]).toMatch(/^sample\.py:1:6 ja-no-redundant-expression /)
    })
  })

  it('.go ファイルのコメントに違反があると、その位置を指摘として返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。`.go` ファイルのコメントに違反がある場合に、コメントの 1 行目 4 桁の `ja-no-redundant-expression` の指摘を返し、終了コードが 1 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['main.go'], files: { 'main.go': `// ${sentence}\npackage main\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(wordLines(result)[0]).toMatch(/^main\.go:1:4 ja-no-redundant-expression /)
    })
  })

  it.each([
    ['a.ts', `export const a = '${sentence}'\n`, /^a\.ts:1:19 ja-no-redundant-expression /],
    ['App.vue', `<template>\n  <p>${sentence}</p>\n</template>\n`, /^App\.vue:2:6 ja-no-redundant-expression /],
  ])('%s の文字列に違反があると、その位置を指摘として返す', async (file, content, expected) => {
    await explains(`文章の規則違反を 1 行ずつ出力するコマンド \`pecot-text-lint\` の \`main\` のテストです。\`${file}\` の文字列に違反がある場合に、文字列の位置の \`ja-no-redundant-expression\` の指摘を返し、終了コードが 1 になることを確認します。`)
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: [file], files: { [file]: content }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(wordLines(result)[0]).toMatch(expected)
    })
  })

  it('対応する plugin が存在しない拡張子のファイルは、読み込まずに飛ばし、終了コード 0 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。`.png` や `README` のように対応する plugin が存在しないファイルを渡した場合に、何も読み込まず、何も出力せず、終了コードが 0 になることを確認します。')
    const readFile = vi.fn<MainDependencies['readFile']>()
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['logo.png', 'notes.txt', 'README'], files: {}, overrides: { readFile } }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result).toEqual({ code: 0, stdout: [], stderr: [] })
      expect(readFile).not.toHaveBeenCalled()
    })
  })

  it('複数の指摘をまとめる message は出力せず、個別の指摘だけを 1 行ずつ出力する', async () => {
    // 同じ接続詞で始まる文を続け、ai-tech-writing-guideline の【構造化】（文の始まりの単調さ）を狙う。
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。同じ接続詞で始まる文が続く文章を渡した場合に、【構造化】の個別の指摘は出力され、まとめの message は出力されず、各行が 1 行で終わることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['sample.md'], files: { 'sample.md': 'また、短い文です。'.repeat(2) }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(result.stdout.some(line => line.includes('【構造化】'))).toBe(true)
      expect(result.stdout.some(line => line.includes('【テクニカルライティング品質分析】'))).toBe(false)
      for (const line of result.stdout) {
        expect(line.indexOf('\n')).toBe(line.length - 1)
      }
    })
  })

  it('複数のファイルを渡し、1 つでも違反があると、終了コード 1 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。違反のない `a.md` と違反のある `b.sh` を渡した場合に、`b.sh` の指摘だけが 1 件出力され、終了コードが 1 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['a.md', 'b.sh'], files: { 'a.md': '短い文です。\n', 'b.sh': `echo "${sentence}"\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(wordLines(result)).toHaveLength(1)
      expect(wordLines(result)[0]).toMatch(/^b\.sh:1:7 /)
    })
  })

  it('読み込みに失敗したファイルの名前を、標準エラーの出力に含めて、終了コード 2 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。読めるファイルと存在しないファイルを渡した場合に、標準エラーの出力に存在しないファイルの名前が含まれ、終了コードが 2 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['a.md', 'missing.md'], files: { 'a.md': '短い文です。\n' }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result).toEqual({ code: 2, stdout: [], stderr: ['pecot-text-lint: missing.md: ENOENT: missing.md\n'] })
    })
  })

  it('plugin が例外を投げると、違反としてではなく実行の失敗として標準エラーへ出力し、終了コード 2 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。解析の途中で例外を投げる plugin を使った場合に、標準出力には何も出力せず、ファイル名と例外のメッセージを標準エラーへ 1 行出力し、終了コードが 2 になることを確認します。')
    class ThrowingProcessor {
      availableExtensions(): string[] {
        return ['.boom']
      }

      processor(): ReturnType<TextlintPluginProcessor['processor']> {
        return {
          preProcess() {
            throw new Error('解析できません')
          },
          postProcess(messages, filePath = '') {
            return { messages, filePath }
          },
        }
      }
    }
    const throwing = new TextlintKernelDescriptor({
      rules: buildRules(),
      filterRules: [],
      plugins: [{ pluginId: 'boom', plugin: { Processor: ThrowingProcessor } }],
    })
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['x.boom'], files: { 'x.boom': 'text\n' }, overrides: { descriptor: () => throwing } }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(2)
      expect(result.stdout).toEqual([])
      expect(result.stderr).toHaveLength(1)
      expect(result.stderr[0]).toMatch(/^pecot-text-lint: x\.boom: .*解析できません.*\n$/)
    })
  })

  it('先頭に BOM がある .ts ファイルでも、BOM が無い場合と同じ位置にコメントの違反を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。先頭に BOM がある `.ts` ファイルを渡した場合に、BOM が無いファイルと同じ出力になることを確認します。')
    const sources = givenStepSync('BOM 無しと BOM 付きの .ts ファイルの内容がある', () => ({ plain: `// ${sentence}\n`, withBom: `\u{FEFF}// ${sentence}\n` }))
    const plain = await whenStep('BOM 無しの入力を規則にかける', () => run(['a.ts'], { 'a.ts': sources.plain }))
    const withBom = await whenStep('BOM 付きの入力を規則にかける', () => run(['a.ts'], { 'a.ts': sources.withBom }))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(wordLines(plain)).toHaveLength(1)
      expect(withBom).toEqual(plain)
    })
  })

  it('規則の読み込みに失敗すると、理由を標準エラーへ出力し、終了コード 2 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。規則の一式（descriptor）の生成が例外で失敗した場合に、その理由を標準エラーへ 1 行出力し、終了コードが 2 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['sample.md'], files: {}, overrides: {
      descriptor: () => {
        throw new Error('規則を読み込めません')
      },
    } }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result).toEqual({ code: 2, stdout: [], stderr: ['pecot-text-lint: 規則を読み込めません\n'] })
    })
  })

  it('Error ではない値で失敗しても、その理由を文字列にして標準エラーへ出力し、終了コード 2 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。ファイルの読み込みが Error ではなく文字列で失敗した場合に、ファイル名と文字列を標準エラーへ出力し、終了コードが 2 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['sample.md'], files: {}, overrides: { readFile: vi.fn<MainDependencies['readFile']>().mockRejectedValue('文字列の失敗') } }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result).toEqual({ code: 2, stdout: [], stderr: ['pecot-text-lint: sample.md: 文字列の失敗\n'] })
    })
  })
})

describe('main の除外', () => {
  it('除外の対象のファイルは、読み込まずに飛ばし、終了コード 0 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。`.textlintignore` の除外の対象になるファイルを渡した場合に、ファイルを読み込まず、何も出力せず、終了コードが 0 になることを確認します。')
    const readFile = vi.fn<MainDependencies['readFile']>()
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['specs/a.md'], files: {}, overrides: { ignoreCheck: ignoreSpecs, readFile } }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result).toEqual({ code: 0, stdout: [], stderr: [] })
      expect(readFile).not.toHaveBeenCalled()
    })
  })

  it('--commit-msg を付けると、除外の判定を作らずに、メッセージのファイルを調べる', async () => {
    await explains('`--commit-msg` を付けて、コミットメッセージを調べる `main` のテストです。`specs/` の下のファイルを渡した場合に、除外の判定が 1 回も呼ばれず、違反が無いので終了コードが 0 になることを確認します。')
    const ignoreCheck = vi.fn<MainDependencies['ignoreCheck']>()
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', 'specs/MSG'], files: { 'specs/MSG': '短い文です。\n' }, overrides: { ignoreCheck } }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(0)
      expect(ignoreCheck).not.toHaveBeenCalled()
    })
  })

  it('除外の判定に失敗すると、ファイル名と理由を標準エラーへ出力し、終了コード 2 を返す', async () => {
    await explains('文章の規則違反を 1 行ずつ出力するコマンド `pecot-text-lint` の `main` のテストです。除外の判定が例外で失敗した場合に、ファイル名と例外のメッセージを標準エラーへ 1 行出力し、終了コードが 2 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['a.md'], files: { 'a.md': '短い文です。\n' }, overrides: { ignoreCheck: ignoreCheckFailing } }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result).toEqual({ code: 2, stdout: [], stderr: ['pecot-text-lint: a.md: Failed to read ignore file: .textlintignore\n'] })
    })
  })
})

describe('relativeToCwd', () => {
  let directory = ''

  beforeAll(async () => {
    const created = await mkdtemp(path.join(tmpdir(), 'pecot-text-lint-relative-'))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- テスト用に作った一時ディレクトリの中のパス
    directory = await realpath(created)
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
    await mkdir(path.join(directory, 'repo/specs'), { recursive: true })
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
    await symlink(path.join(directory, 'repo'), path.join(directory, 'link'))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
    await mkdir(path.join(directory, 'outside'))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
    await symlink(path.join(directory, 'outside'), path.join(directory, 'repo/vendor'))
  })

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true })
  })

  it('作業ディレクトリの下の絶対パスを、/ 区切りの相対パスにして返す', async () => {
    await explains('絶対パスを作業ディレクトリからの相対パスにする `relativeToCwd` のテストです。作業ディレクトリの下のファイルの絶対パスを渡した場合に、`specs/a.md` のような / 区切りの相対パスを返すことを確認します。')
    const cwd = givenStepSync('作業ディレクトリの下に specs/a.md がある', () => path.join(directory, 'repo'))
    const actual = await whenStep('相対パスを求める', () => relativeToCwd(path.join(cwd, 'specs/a.md'), cwd))
    thenStepSync('相対パスが specs/a.md になる', () => {
      expect(actual).toBe('specs/a.md')
    })
  })

  it('作業ディレクトリがシンボリックリンクでも、実体のパスで渡したときと同じ相対パスを返す', async () => {
    await explains('絶対パスを作業ディレクトリからの相対パスにする `relativeToCwd` のテストです。作業ディレクトリがシンボリックリンクの場合に、リンクのパスで渡しても実体のパスで渡しても、同じ相対パスを返すことを確認します。')
    const cwd = givenStepSync('実体のディレクトリへのシンボリックリンクがある', () => path.join(directory, 'link'))
    const actual = await whenStep('リンクのパスと実体のパスの相対パスを求める', async () => ({
      viaLink: await relativeToCwd(path.join(cwd, 'specs/a.md'), cwd),
      viaReal: await relativeToCwd(path.join(directory, 'repo/specs/a.md'), cwd),
    }))
    thenStepSync('どちらも相対パスが specs/a.md になる', () => {
      expect(actual.viaLink).toBe('specs/a.md')
      expect(actual.viaReal).toBe('specs/a.md')
    })
  })

  it('作業ディレクトリの中のリンクの下のファイルは、リンク先が外にあっても、リンクを通った相対パスを返す', async () => {
    await explains('絶対パスを作業ディレクトリからの相対パスにする `relativeToCwd` のテストです。作業ディレクトリの中のリンクが、外のディレクトリを指している場合に、リンクを通ったままの相対パスを返すことを確認します。')
    const cwd = givenStepSync('外のディレクトリを指すリンクが作業ディレクトリの中にある', () => path.join(directory, 'repo'))
    const actual = await whenStep('リンクの下のファイルの相対パスを求める', () => relativeToCwd(path.join(cwd, 'vendor/a.md'), cwd))
    thenStepSync('相対パスが vendor/a.md になる', () => {
      expect(actual).toBe('vendor/a.md')
    })
  })

  it('名前が .. で始まるファイルは、親ディレクトリではなく、作業ディレクトリの中のファイルとして扱う', async () => {
    await explains('絶対パスを作業ディレクトリからの相対パスにする `relativeToCwd` のテストです。`..notes.md` のように名前が `..` で始まるファイルを渡した場合に、その名前のままの相対パスを返すことを確認します。')
    const cwd = givenStepSync('作業ディレクトリがある', () => path.join(directory, 'repo'))
    const actual = await whenStep('名前が .. で始まるファイルの相対パスを求める', () => relativeToCwd(path.join(cwd, '..notes.md'), cwd))
    thenStepSync('相対パスが ..notes.md になる', () => {
      expect(actual).toBe('..notes.md')
    })
  })

  it('作業ディレクトリの外のパスを渡すと、undefined を返す', async () => {
    await explains('絶対パスを作業ディレクトリからの相対パスにする `relativeToCwd` のテストです。作業ディレクトリの外のファイルを渡した場合に、相対パスを求められないので `undefined` を返すことを確認します。')
    const cwd = givenStepSync('作業ディレクトリの外にファイルがある', () => path.join(directory, 'repo/specs'))
    const actual = await whenStep('作業ディレクトリの外のファイルの相対パスを求める', () => relativeToCwd(path.join(directory, 'repo/a.md'), cwd))
    thenStepSync('相対パスが undefined になる', () => {
      expect(actual).toBeUndefined()
    })
  })
})

describe('main --commit-msg の type(scope)', () => {
  const file = 'COMMIT_EDITMSG'
  const scoped = 'fix(pecot-tools,pecot-visual,pecot-workflow,text-rules,repo):'

  it.each(['feat!:', 'feat(x)!:'])('件名の先頭が %s の形でも、先頭の type と印を外して、違反なしで通す', async (prefix) => {
    await explains(`\`--commit-msg\` を付けて、コミットメッセージを調べる \`main\` のテストです。件名の先頭が \`${prefix}\` の形の場合に、その部分を調べる対象から外し、何も出力せず、終了コードが 0 になることを確認します。`)
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `${prefix} 対応する\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.stdout).toEqual([])
      expect(result.code).toBe(0)
    })
  })

  it('件名の type(scope): より後ろに違反があると、終了コード 1 を返す', async () => {
    await explains('`--commit-msg` を付けて、コミットメッセージを調べる `main` のテストです。`type(scope):` の後ろの件名に違反がある場合に、指摘を出力し、終了コードが 1 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `${scoped} ${sentence}\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(wordLines(result).length).toBeGreaterThan(0)
    })
  })

  it('本文の段落に違反があると、その行番号を付けて、終了コード 1 を返す', async () => {
    await explains('`--commit-msg` を付けて、コミットメッセージを調べる `main` のテストです。件名の後ろの本文の段落に違反がある場合に、3 行目の指摘を出力し、終了コードが 1 になることを確認します。')
    // 件名が「する」で終わると、ja-no-redundant-expression が次の段落の違反を見逃すので、件名は別の動詞で終える。
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `${scoped} 設定を直す\n\n${sentence}\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(wordLines(result)[0]).toContain(`${file}:3:`)
    })
  })

  it.each([
    ['scope のある件名', 'fix(a,b): '],
    ['scope の無い件名', ''],
    ['破壊的変更の印のある件名', 'feat(x)!:  '],
  ])('%s の違反の桁は、先頭の type(scope): を含めた、ファイル上の桁と一致する', async (name, prefix) => {
    await explains(`\`--commit-msg\` を付けて、コミットメッセージを調べる \`main\` のテストです。件名の先頭が \`${name}\` の場合に、違反の桁が、先頭の部分の長さに 1 を加えた、ファイル上の桁と一致することを確認します。`)
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `${prefix}${sentence}\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    const columns = whenStepSync('指摘の桁を取り出す', () => wordLines(result).map(line => Number(/^\S+:1:(\d+) /.exec(line)?.[1])))
    thenStepSync('桁が期待どおりになる', () => {
      expect(columns).toEqual([prefix.length + 1])
    })
  })

  it('type(scope): が付いていない件名は、全体を調べて、違反があると終了コード 1 を返す', async () => {
    await explains('`--commit-msg` を付けて、コミットメッセージを調べる `main` のテストです。`type(scope):` が付いていない件名に違反がある場合に、件名の全体が調べられ、指摘を出力し、終了コードが 1 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `${sentence}\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result.code).toBe(1)
      expect(wordLines(result).length).toBeGreaterThan(0)
    })
  })
})

describe('main --commit-msg', () => {
  const file = '.git/COMMIT_EDITMSG'

  it('# で始まる行だけのメッセージは、何も出力せず、終了コード 0 を返す', async () => {
    await explains('`--commit-msg` を付けて、コミットメッセージを調べる `main` のテストです。`#` で始まるコメントの行だけのメッセージを渡した場合に、コメントの行が調べられず、何も出力せず、終了コードが 0 になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `# ${sentence}\n# ${sentence}\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(result).toEqual({ code: 0, stdout: [], stderr: [] })
    })
  })

  it('scissors の行が存在しなくても、# の行を空行として扱い、元のファイルの行番号を保つ', async () => {
    await explains('`--commit-msg` を付けて、コミットメッセージを調べる `main` のテストです。`#` の行の次に違反の行がある場合に、違反の行番号が元のファイルと同じ 3 行目になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `件名です\n# ${sentence}\n${sentence}\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(wordLines(result)).toHaveLength(1)
      expect(wordLines(result)[0]).toMatch(/^\.git\/COMMIT_EDITMSG:3:1 ja-no-redundant-expression /)
    })
  })

  it('改行が CRLF のメッセージでも、違反の行番号が、元のファイルの行番号と一致する', async () => {
    await explains('`--commit-msg` を付けて、コミットメッセージを調べる `main` のテストです。改行が CRLF で、コメントの行と scissors の行を含むメッセージを渡した場合に、違反の行番号が元のファイルと同じ 3 行目になることを確認します。')
    const input = givenStepSync('コマンドの引数と入力のファイルがある', () => ({ argv: ['--commit-msg', file], files: { [file]: `件名です\r\n\r\n${sentence}\r\n# ${sentence}\r\n${SCISSORS}\r\n${sentence}\r\n` }, overrides: undefined }))
    const result = await whenStep('コマンドを実行する', () => run(input.argv, input.files, input.overrides))
    thenStepSync('実行結果が期待どおりになる', () => {
      expect(wordLines(result)).toHaveLength(1)
      expect(wordLines(result)[0]).toMatch(/^\.git\/COMMIT_EDITMSG:3:1 ja-no-redundant-expression /)
    })
  })
})

describe('parseArgv', () => {
  it.each([
    [[], { commitMsg: false, files: [] }],
    [['a.md', 'b.py'], { commitMsg: false, files: ['a.md', 'b.py'] }],
    [['--commit-msg', '.git/COMMIT_EDITMSG'], { commitMsg: true, files: ['.git/COMMIT_EDITMSG'] }],
    [['a.md', '--commit-msg'], { commitMsg: true, files: ['a.md'] }],
  ])('引数が %j のとき、%j を返す', async (argv, expected) => {
    await explains('`pecot-text-lint` のコマンドの引数を読み取る `parseArgv` のテストです。引数の配列を渡した場合に、`--commit-msg` の有無と、ファイルの一覧を、位置によらず返すことを確認します。')
    const arguments_ = givenStepSync('コマンドの引数がある', () => argv)
    const actual = whenStepSync('引数を解釈する', () => parseArgv(arguments_))
    thenStepSync('解釈の結果が期待どおりになる', () => {
      expect(actual).toEqual(expected)
    })
  })
})

describe('stripCommitComments', () => {
  it.each([
    ['本文はそのまま', 'a\nb\n', 'a\nb\n'],
    ['# 行を空行にする', 'a\n# b\nc', 'a\n\nc'],
    ['scissors 行以降を捨てる', `a\n${SCISSORS}\nb\n`, 'a'],
    ['CRLF の scissors 行も見つける', `a\r\n${SCISSORS}\r\nb`, 'a\r'],
    ['行頭以外の # は残す', 'a # b', 'a # b'],
    ['type(scope): を外す', 'fix(a,b): c\nfix(a,b): d', 'c\nfix(a,b): d'],
    ['type: を外す', 'fix: c', 'c'],
    [`${BREAKING} の type と印を外す`, `${BREAKING} c`, 'c'],
    [`${BREAKING_SCOPED} の type・scope・印を外す`, `${BREAKING_SCOPED} c`, 'c'],
    ['コメント行の次の行を件名とする', '# x\nfix(a): c', '\nc'],
    ['type(scope): の無い件名はそのまま', 'Fix(a): c', 'Fix(a): c'],
  ])('コミットメッセージを整えるとき、%s', async (_name, input, expected) => {
    await explains('コミットメッセージから、調べる対象にならない部分を取り除く `stripCommitComments` のテストです。メッセージの種類ごとに、コメントの行・scissors の行より後ろ・先頭の `type(scope):` が取り除かれ、本文が残ることを確認します。')
    const message = givenStepSync('コミットメッセージがある', () => input)
    const actual = whenStepSync('コミットメッセージのコメントを除く', () => stripCommitComments(message))
    thenStepSync('除いた結果が期待どおりになる', () => {
      expect(actual).toBe(expected)
    })
  })
})

describe('formatMessage', () => {
  it('指摘を「パス:行:桁 規則 ID メッセージ」の 1 行にし、メッセージの改行と前後の空白を 1 つの空白にする', async () => {
    await explains('指摘を出力用の 1 行にする `formatMessage` のテストです。改行と前後の空白を含むメッセージを渡した場合に、改行が 1 つの空白になり、前後の空白が取り除かれた 1 行を返すことを確認します。')
    const message = givenStepSync('改行と前後の空白を含む指摘がある', () => ({ ruleId: 'rule-a', message: '1 行目\n  2 行目 ', loc: { start: { line: 3, column: 5 } } }))
    const actual = whenStepSync('出力用の 1 行を作る', () => formatMessage('dir/a.py', message))
    thenStepSync('1 行が期待どおりになる', () => {
      expect(actual).toBe('dir/a.py:3:5 rule-a 1 行目 2 行目')
    })
  })
})

describe('REAL_DEPS.ignoreCheck', () => {
  const previous = process.cwd()
  let directory = ''

  beforeAll(async () => {
    const created = await mkdtemp(path.join(tmpdir(), 'pecot-text-lint-'))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- テスト用に作った一時ディレクトリの中のパス
    directory = await realpath(created)
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
    await mkdir(path.join(directory, 'repository/specs/[id]'), { recursive: true })
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
    await mkdir(path.join(directory, 'specs'))
    // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
    await writeFile(path.join(directory, 'repository/.textlintignore'), 'specs/**\n')
    for (const file of ['repository/specs/a.md', 'repository/specs/[id]/a.md', 'specs/a.md']) {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
      await writeFile(path.join(directory, file), '')
    }
    process.chdir(path.join(directory, 'repository'))
  })

  afterAll(async () => {
    process.chdir(previous)
    await rm(directory, { recursive: true, force: true })
  })

  // textlint の scanFilePath はパスを glob の型として扱うので、[ ] を含むパスは除外と照らせない（CLI と同じ）。
  it.each([
    ['作業ディレクトリの中のファイル', 'specs/a.md', true],
    ['作業ディレクトリの外のファイル', '../specs/a.md', false],
    ['パスに [ と ] を含むファイル', 'specs/[id]/a.md', false],
  ])('.textlintignore に specs/** があるとき、%s（%s）を除外するかは %s になる', async (name, file, expected) => {
    await explains(`\`.textlintignore\` を読む \`REAL_DEPS.ignoreCheck\` のテストです。\`${name}\` を渡した場合に、除外の対象かどうかの判定が \`${String(expected)}\` になることを確認します。`)
    const target = givenStepSync('.textlintignore のあるディレクトリで実行している', () => file)
    const isActual = await whenStep('除外の対象かを判定する', async () => {
      const isIgnored = await REAL_DEPS.ignoreCheck(descriptor)
      return await isIgnored(target)
    })
    thenStepSync('判定が期待どおりになる', () => {
      expect(isActual).toBe(expected)
    })
  })
})
