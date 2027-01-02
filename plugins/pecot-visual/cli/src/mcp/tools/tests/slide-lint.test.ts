/**
@module-tag component-integration
*/
// slide_lint のハンドラのコンポーネント統合テスト。tools/list 側の契約は src/mcp/tests/contract.test.ts が pin する。
// 規則名の一致のテストだけが実物の eslint を動かす。ほかは EslintRunner をテストダブルにする。

/* eslint-disable unicorn/no-null -- SpawnResult の exitCode と signal は null を取る契約 */
/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリ配下のテスト生成物のみを触る */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { beforeAll, describe, expect, it } from 'vitest'

import type { SlideLintDependencies } from '../../../commands/slidev-project/lint.js'
import type { EslintRunner } from '../../../domain/slidev-project/lint.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { assertTemplatePluginsBuilt, createProjectDirectory } from '../../../../tests/_helpers/project-directory.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'
import type { ToolDefinition } from '../../server.js'
import { slideLintTool } from '../slide-lint.js'
import { CALL, dataOf, sentenceOf, structuredOf } from './_call.js'
import { withOutputCheck } from './_output.js'
import { asStream, call, makeStream, useSlideWorkspace } from './_slide.js'
import { PARITY_RULES, PARITY_TEXT } from './_text-rules.js'

testFeature('PV-MCP-SLIDE_LINT')

const { temporaryRoot, makePluginRoot, makeProjectDirectory, makeThemedProjectDirectory } = useSlideWorkspace()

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

describe('slide_lint', () => {
  it('dir が相対パスなら、invalid-path のエラーを返す', async () => {
    await explains('`slide_lint` ツールの入力パスの検証のテストです。`dir` に相対パスを指定した場合に、`invalid-path` のエラーと `must be an absolute path` を含む本文を返すことを確認します。')
    const toolArguments = givenStepSync('相対パスの dir を指定した引数がある', () => ({ dir: 'relative/talk' }))
    const result = await whenStep('相対パスの dir で slide_lint を呼ぶ', async () => call(createLintTool(fakeEslint(0, [])), toolArguments))

    thenStepSync('invalid-path のエラーが返り、文に絶対パスを求める案内が含まれる', () => {
      expect(structuredOf(result)['kind']).toBe('invalid-path')
      expect(sentenceOf(result)).toContain('must be an absolute path')
    })
  })

  it('違反がなければ、outcome が clean の slide.lint.done を返す', async () => {
    await explains('`slide_lint` ツールの lint に違反がない場合のテストです。eslint の結果が違反なしの場合に、エラーにはせず、`event` が `slide.lint.done`、`outcome` が `clean` の結果を返すことを確認します。')
    const slidevProject = givenStepSync('テーマを参照する Slidev のプロジェクトを作ってある', () => makeThemedProjectDirectory('talk-clean'))
    const eslint = givenStepSync('違反ゼロを返す eslint のテストダブルを用意してある', () => fakeEslint(0, [
      { filePath: path.join(slidevProject, 'slides.md'), errorCount: 0, warningCount: 0, messages: [] },
    ]))

    const result = await whenStep('違反の無い Slidev のプロジェクトで slide_lint を呼ぶ', async () => call(createLintTool(eslint), { dir: slidevProject }))
    const structured = structuredOf(result)

    thenStepSync('エラーが無く、event が slide.lint.done で outcome が clean になる', () => {
      expect(structured).not.toHaveProperty('kind')
      expect(dataOf(result)).toMatchObject({ event: 'slide.lint.done', outcome: 'clean' })
    })
  })

  it('違反があっても、エラーにせず outcome が violations の結果を返す', async () => {
    await explains('`slide_lint` ツールの lint に違反がある場合のテストです。eslint が違反を報告した場合に、違反の検出自体は成功として扱い、`slide.lint.violations` と `errorCount` を返すことを確認します。')
    const slidevProject = givenStepSync('テーマを参照する Slidev のプロジェクトを作ってある', () => makeThemedProjectDirectory('talk-violations'))
    const eslint = givenStepSync('no-missing-page の違反を 1 件返す eslint のテストダブルを用意してある', () => fakeEslint(1, [
      {
        filePath: path.join(slidevProject, 'slides.md'),
        errorCount: 1,
        warningCount: 0,
        messages: [{ ruleId: 'slidev-pages-lint/no-missing-page', message: '幽霊 src', line: 3, column: 1 }],
      },
    ]))

    const result = await whenStep('違反のある Slidev のプロジェクトで slide_lint を呼ぶ', async () => call(createLintTool(eslint), { dir: slidevProject }))
    const structured = structuredOf(result)

    thenStepSync('違反の検出がエラーにならない', () => {
      // ok は「目的の実行を完了したか」なので、違反の検出自体は成功として扱う。
      expect(result.isError).toBeUndefined()
      expect(structured).not.toHaveProperty('kind')
    })
    thenStepSync('文に違反の検出が含まれ、event が slide.lint.violations で errorCount が 1 になる', () => {
      expect(sentenceOf(result)).toContain('violations found')
      expect(dataOf(result)).toMatchObject({
        event: 'slide.lint.violations',
        outcome: 'violations',
        errorCount: 1,
      })
    })
  })

  it('slides.md の無いディレクトリは、eslint を起動せず not-slidev-project の失敗を返す', async () => {
    await explains('`slide_lint` ツールの対象のディレクトリの検証のテストです。`slides.md` を持たないディレクトリを指定した場合に、eslint を起動せず、`not-slidev-project` のエラーを返すことを確認します。')
    const notProject = givenStepSync('slides.md の無いディレクトリを作ってある', () => {
      const notProject = temporaryRoot('lint-not-talk')
      mkdirSync(notProject, { recursive: true })
      return notProject
    })
    const eslint = givenStepSync('呼ばれた回数を数える eslint のテストダブルを用意してある', () => countingEslint())

    const result = await whenStep('slides.md の無いディレクトリで slide_lint を呼ぶ', async () => call(createLintTool(eslint.runner), { dir: notProject }))

    thenStepSync('not-slidev-project のエラーが slide.lint.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.lint.error', kind: 'not-slidev-project' })
    })
    thenStepSync('eslint を起動していない', () => {
      expect(eslint.calls()).toBe(0)
    })
  })

  it('テーマを参照しない Slidev のプロジェクトは、eslint を起動せず theme-none の失敗を返す', async () => {
    await explains('`slide_lint` ツールのテーマの検証のテストです。テーマを参照しない Slidev のプロジェクトの場合に、eslint を起動せず、`theme-none` のエラーを返すことを確認します。')
    const slidevProject = givenStepSync('theme: none の slides.md を持つ Slidev のプロジェクトを作ってある', () => makeProjectDirectory('lint-theme-none', '---\ntheme: none\ntitle: デモ\n---\n\n# hello\n'))
    const eslint = givenStepSync('呼ばれた回数を数える eslint のテストダブルを用意してある', () => countingEslint())

    const result = await whenStep('theme: none の Slidev のプロジェクトで slide_lint を呼ぶ', async () => call(createLintTool(eslint.runner), { dir: slidevProject }))

    thenStepSync('theme-none のエラーが slide.lint.error の event で返る', () => {
      expect(result.isError).toBe(true)
      expect(structuredOf(result)).toMatchObject({ event: 'slide.lint.error', kind: 'theme-none' })
    })
    thenStepSync('eslint を起動していない', () => {
      expect(eslint.calls()).toBe(0)
    })
  })

  it('eslint が異常終了すると実行失敗として返り、stderr 抜粋が message に載る', async () => {
    await explains('`slide_lint` ツールの eslint の異常終了のテストです。eslint が終了コード 2 で終了した場合に、`eslint-failed` のエラーを返し、本文に標準エラー出力の抜粋が含まれることを確認します。')
    const slidevProject = givenStepSync('テーマを参照する Slidev のプロジェクトを作ってある', () => makeThemedProjectDirectory('talk-eslint-broken'))
    const broken = givenStepSync('終了コード 2 と config error を返す eslint のテストダブルを用意してある', (): EslintRunner => ({
      run: () => Promise.resolve({
        exitCode: 2,
        signal: null,
        stdout: '',
        stderr: 'config error',
        timedOut: false,
      }),
    }))

    const result = await whenStep('eslint が異常終了する状態で slide_lint を呼ぶ', async () => call(createLintTool(broken), { dir: slidevProject }))
    const structured = structuredOf(result)

    thenStepSync('eslint-failed のエラーが返り、文に eslint の設定エラーの抜粋が含まれる', () => {
      expect(structured).toHaveProperty('kind')
      expect(sentenceOf(result)).toContain('config error')
      expect(structuredOf(result)['kind']).toBe('eslint-failed')
    })
  })
})

// 「…（ruleId）」で終わるメッセージから規則名を取り出す。
function ruleIdOfMessage(message: string): string {
  const matched = /\(([^()]+)\)$/.exec(message)
  if (matched?.[1] === undefined) throw new Error(`末尾に（規則名）がありません: ${message}`)
  return matched[1]
}

// Slidev のプロジェクトに section ページを足す。frontmatter の表示項目と本文に同じ文を置く。
async function placeParityProject(): Promise<string> {
  const project = await createProjectDirectory(temporaryRoot(), 'parity', {
    'text-constraints/textlint': 'error',
    'text-constraints/textlint-body': 'error',
  })
  mkdirSync(path.join(project, 'pages'), { recursive: true })
  writeFileSync(
    path.join(project, 'pages', 'parity.md'),
    ['---', 'layout: section', 'heading: 基盤', `description: ${PARITY_TEXT}`, '---', '', PARITY_TEXT, ''].join('\n'),
    'utf8',
  )
  writeFileSync(path.join(project, 'slides.md'), `${readFileSync(path.join(project, 'slides.md'), 'utf8')}\n---\nsrc: ./pages/parity.md\n---\n`, 'utf8')
  return project
}

async function slideLintRuleIds(rule: string): Promise<Set<string>> {
  const result = await withOutputCheck(slideLintTool()).handler({ dir: await placeParityProject() }, CALL)
  const violations = dataOf(result)['violations']
  if (!Array.isArray(violations)) throw new TypeError('violations が配列ではありません')
  return new Set(
    violations
      .filter((entry: unknown) => isRecord(entry) && entry['rule'] === rule)
      .map((entry: unknown) => ruleIdOfMessage(String(isRecord(entry) ? entry['message'] : ''))),
  )
}

describe('止める場所ごとの規則名の一致', () => {
  // テンプレート側の eslint plugin の dist を使う
  beforeAll(assertTemplatePluginsBuilt)

  it('slide_lint の本文（text-constraints/textlint-body）に禁止文があると、ほかの止める場所と同じ 3 つの規則名を返す', async () => {
    await explains('スライドの本文に禁止された表現を含む場合の、`slide_lint` のテストです。`text-constraints/textlint-body` の違反として、ほかの確認の場所と同じ 3 つの規則名が返ることを確認します。')
    givenStepSync('本文に禁止された表現を含む Slidev のプロジェクトを作れる', () => PARITY_TEXT)
    const ruleIds = await whenStep('本文に禁止文のある Slidev のプロジェクトを slide_lint で確認する', async () => await slideLintRuleIds('text-constraints/textlint-body'))
    thenStepSync('textlint-body の違反の規則名の集合が 3 つの規則名と一致する', () => {
      expect(ruleIds).toStrictEqual(PARITY_RULES)
    })
  })

  it('slide_lint の frontmatter の表示項目（text-constraints/textlint）に禁止文があると、ほかの止める場所と同じ 3 つの規則名を返す', async () => {
    await explains('スライドの frontmatter の表示項目に禁止された表現を含む場合の、`slide_lint` のテストです。`text-constraints/textlint` の違反として、ほかの確認の場所と同じ 3 つの規則名が返ることを確認します。')
    givenStepSync('表示項目に禁止された表現を含む Slidev のプロジェクトを作れる', () => PARITY_TEXT)
    const ruleIds = await whenStep('表示項目に禁止文のある Slidev のプロジェクトを slide_lint で確認する', async () => await slideLintRuleIds('text-constraints/textlint'))
    thenStepSync('textlint の違反の規則名の集合が 3 つの規則名と一致する', () => {
      expect(ruleIds).toStrictEqual(PARITY_RULES)
    })
  })
})
