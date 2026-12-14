/* eslint-disable unicorn/no-null -- list の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished } from 'vitest'

import { main } from '../src/cli.js'
import { recordAssert } from '../src/commands.js'
import { explains } from './_helpers/explains.js'
import { temporaryRepository } from './_helpers/repository.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const FEATURES = 'plugins/pecot-workflow/cli/tests/features'
const FEATURE = `${FEATURES}/w-help.feature`
const ASSERT = '使い方を尋ねると w-help で答える'
const EVAL = 'w-help の手順で答える'
const GHERKIN = [
  'Feature: w-help',
  '',
  '  @system',
  `  Scenario: ${ASSERT}`,
  '    Given 利用者がいる',
  '    When 依頼を送る',
  '    Then 答える',
  '',
  '  @system @eval',
  `  Scenario: ${EVAL}`,
  '    Given 利用者がいる',
  '    When 依頼を送る',
  '    Then 答える',
  '',
].join('\n')

interface Run {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

function runCli(cwd: string, arguments_: readonly string[]): Run {
  const stdout: string[] = []
  const stderr: string[] = []
  const code = main(arguments_, {
    cwd,
    stdout: (text) => {
      stdout.push(text)
    },
    stderr: (text) => {
      stderr.push(text)
    },
  })
  return { code, stdout: stdout.join(''), stderr: stderr.join('') }
}

// assert と @eval の Scenario を 1 つずつ持つ .feature を commit したリポ。テストの後に消す
function committedRepository(): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
  })
  repository.write('plugins/pecot-workflow/skills/w-help/SKILL.md', '# w-help\n')
  repository.write(FEATURE, GHERKIN)
  repository.write(`${FEATURES}/steps/w-help.ts`, 'export {}\n')
  repository.commit('initial')
  return repository
}

function record(repository: TemporaryRepository): void {
  recordAssert({ repositoryRoot: repository.root, feature: FEATURE, name: ASSERT, result: 'passed', commands: [], executedAt: '2026-12-08T09:00:00.000Z' })
}

function parsed(text: string): unknown {
  return JSON.parse(text)
}

describe('scenario-runs list', () => {
  it('記録の無い Scenario を、行と判定の手段と null の結果で返す', async () => {
    await explains('`scenario-runs list` のテストです。記録の無い assert と @eval の Scenario がある場合に、`.feature` のパス・Scenario の名前・行・判定の手段を返すことを確認します。`result`・`commit`・`executed_at` は `null` にした JSON です。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    const run = whenStepSync('list --project pecot-workflow を実行する', () => runCli(repository.root, ['list', '--project', 'pecot-workflow']))
    thenStepSync('2 つの Scenario を null の結果で返す', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([
        { feature: FEATURE, name: ASSERT, line: 4, kind: 'assert', result: null, commit: null, executed_at: null },
        { feature: FEATURE, name: EVAL, line: 10, kind: 'eval', result: null, commit: null, executed_at: null },
      ])
    })
  })

  it('記録の後は、その Scenario の結果を返す', async () => {
    await explains('`scenario-runs list` のテストです。assert の Scenario の記録がある場合に、その Scenario だけに記録の結果・commit・日時を返すことを確認します。')
    const repository = givenStepSync('assert の Scenario の記録を書いたリポがある', () => {
      const committed = committedRepository()
      record(committed)
      return committed
    })
    const run = whenStepSync('project を指定せずに list を実行する', () => runCli(repository.root, ['list']))
    thenStepSync('記録のある Scenario だけに結果を返す', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([
        { feature: FEATURE, name: ASSERT, line: 4, kind: 'assert', result: 'passed', commit: repository.git('rev-parse', 'HEAD').trim(), executed_at: '2026-12-08T09:00:00.000Z' },
        { feature: FEATURE, name: EVAL, line: 10, kind: 'eval', result: null, commit: null, executed_at: null },
      ])
    })
  })
})

describe('scenario-runs select', () => {
  it('記録の無い assert と @eval の Scenario を、どちらも no-record で選ぶ', async () => {
    await explains('`scenario-runs select` のテストです。記録の無い Scenario の場合に、assert と @eval のどちらも理由を `no-record` として選ぶことを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    const run = whenStepSync('select を実行する', () => runCli(repository.root, ['select', '--project', 'pecot-workflow']))
    thenStepSync('2 つの Scenario を no-record で選ぶ', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([
        { feature: FEATURE, name: ASSERT, line: 4, kind: 'assert', reason: 'no-record' },
        { feature: FEATURE, name: EVAL, line: 10, kind: 'eval', reason: 'no-record' },
      ])
    })
  })

  it('記録の後に読み込まれたファイルが同じなら、記録した Scenario を選ばない', async () => {
    await explains('`scenario-runs select` のテストです。記録の後に `.feature` を変えて戻した場合に、blob の SHA が記録と同じなので、記録した Scenario を選ばないことを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    givenStepSync('記録の後に .feature を変えて、元に戻した', () => {
      record(repository)
      repository.write(FEATURE, `${GHERKIN}\n# 追加\n`)
      repository.commit('change')
      repository.write(FEATURE, GHERKIN)
      repository.commit('revert')
    })
    const run = whenStepSync('select を実行する', () => runCli(repository.root, ['select', '--project', 'pecot-workflow']))
    thenStepSync('記録の無い @eval の Scenario だけを選ぶ', () => {
      expect(parsed(run.stdout)).toEqual([{ feature: FEATURE, name: EVAL, line: 10, kind: 'eval', reason: 'no-record' }])
    })
  })

  it('記録の後に変えたファイルがあると、changed で選ぶ', async () => {
    await explains('`scenario-runs select` のテストです。記録の後に読み込まれたファイルを変えた場合に、commit の前でも、理由を `changed` として選ぶことを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    givenStepSync('記録の後に step 定義を変えた', () => {
      record(repository)
      repository.write(`${FEATURES}/steps/w-help.ts`, 'export const changed = 1\n')
    })
    const run = whenStepSync('select を実行する', () => runCli(repository.root, ['select', '--project', 'pecot-workflow']))
    thenStepSync('changed で選ぶ', () => {
      expect(parsed(run.stdout)).toEqual([
        { feature: FEATURE, name: ASSERT, line: 4, kind: 'assert', reason: 'changed' },
        { feature: FEATURE, name: EVAL, line: 10, kind: 'eval', reason: 'no-record' },
      ])
    })
  })
})

// 実行のディレクトリの bridge/ に、答えの無い頼みを 1 つ置いた runs の親。テストの後に消す
function runsWithRequest(): { readonly runs: string, readonly request: string } {
  const runs = mkdtempSync(path.join(tmpdir(), 'scenario-runs-cli-bridge-'))
  onTestFinished(() => {
    rmSync(runs, { recursive: true, force: true })
  })
  const bridge = path.join(runs, 'run-1', 'bridge')
  mkdirSync(bridge, { recursive: true })
  const request = path.join(bridge, '0001.request.json')
  writeFileSync(request, JSON.stringify({ id: '0001', kind: 'github', payload: { tool: 'issue_read', arguments: { issue_number: 1 } }, created_at: '2026-12-09T00:00:00.000Z' }))
  return { runs, request }
}

function response(request: string): unknown {
  return JSON.parse(readFileSync(request.replace(/\.request\.json$/, '.response.json'), 'utf8'))
}

describe('scenario-runs bridge', () => {
  it('pending は答えの無い頼みを返し、respond の後は返さない', async () => {
    await explains('`scenario-runs bridge` のテストです。答えの無い頼みがある場合に `pending` がその頼みを返し、`respond --text` で答えを書いた後は返さないことを確認します。')
    const { runs, request } = givenStepSync('答えの無い頼みが 1 つある', () => runsWithRequest())
    const result = whenStepSync('pending・respond --text・pending の順に実行する', () => [
      runCli(tmpdir(), ['bridge', 'pending', '--runs', runs]),
      runCli(tmpdir(), ['bridge', 'respond', '--request', request, '--text', '{"number":1}']),
      runCli(tmpdir(), ['bridge', 'pending', '--runs', runs]),
    ])
    thenStepSync('最初の pending だけが頼みを返し、答えのファイルに文字が入る', () => {
      expect(result.map(run => run.code)).toEqual([0, 0, 0])
      expect(parsed(result[0]?.stdout ?? '')).toEqual([{ file: request, id: '0001', kind: 'github', payload: { tool: 'issue_read', arguments: { issue_number: 1 } }, created_at: '2026-12-09T00:00:00.000Z' }])
      expect(parsed(result[2]?.stdout ?? '')).toEqual([])
      expect(response(request)).toEqual({ result: '{"number":1}' })
    })
  })

  it.each([
    { case: 'エラー', option: () => ['--error', 'forbidden'], expected: { error: 'forbidden' } },
    { case: 'ツールの結果のファイル', option: (directory: string) => ['--from', path.join(directory, 'result.txt')], expected: { result: '{"number":1}' } },
  ])('respond は、$case を答えのファイルに書く', async ({ option, expected }) => {
    await explains('`scenario-runs bridge respond` のテストです。渡したオプションに応じて、理由と、注記を外したツールの結果を答えのファイルに書くことを確認します。')
    const { runs, request } = givenStepSync('答えの無い頼みと、保存したツールの結果がある', () => {
      const created = runsWithRequest()
      writeFileSync(path.join(created.runs, 'result.txt'), 'Output:\n[{"type":"text","text":"{\\"number\\":1}"}]\n')
      return created
    })
    const run = whenStepSync('respond を実行する', () => runCli(tmpdir(), ['bridge', 'respond', '--request', request, ...option(runs)]))
    thenStepSync('答えのファイルを書き、そのパスを返す', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual({ response: request.replace(/\.request\.json$/, '.response.json') })
      expect(response(request)).toEqual(expected)
    })
  })

  it.each([
    { case: '頼みのファイルが無い', arguments_: ['bridge', 'respond', '--text', 'x'], message: '--request で頼みのファイルを指定してください' },
    { case: '答えが 2 つ', arguments_: ['bridge', 'respond', '--request', 'a.request.json', '--text', 'x', '--error', 'y'], message: '--text・--from・--error のどれか 1 つを指定してください' },
    { case: '頼みのファイルでない', arguments_: ['bridge', 'respond', '--request', 'a.json', '--text', 'x'], message: '頼みのファイルではありません: a.json' },
    { case: 'サブコマンドが違う', arguments_: ['bridge', 'list'], message: 'コマンドが違います。使い方: scenario-runs list|select' },
    { case: '余分な引数', arguments_: ['bridge', 'pending', 'extra'], message: '余分な引数があります: extra' },
  ])('引数が違うとき（$case）は、終了コード 1 と理由を返す', async ({ arguments_, message }) => {
    await explains('`scenario-runs bridge` の引数の確認のテストです。頼みのファイル・答え・サブコマンドが違う場合に、終了コード 1 と理由の 1 行を返すことを確認します。')
    const cwd = givenStepSync('一時ディレクトリにいる', () => tmpdir())
    const run = whenStepSync('違う引数で bridge を実行する', () => runCli(cwd, arguments_))
    thenStepSync('終了コード 1 と理由を返す', () => {
      expect(run.code).toBe(1)
      expect(run.stderr).toContain(`scenario-runs: ${message}`)
    })
  })

  it('runs の親が無いときは、pending は空を返す', async () => {
    await explains('`scenario-runs bridge pending` のテストです。実行のディレクトリの親が無い場合に、空の配列を返すことを確認します。')
    const runs = givenStepSync('無いディレクトリのパスがある', () => path.join(tmpdir(), 'scenario-runs-cli-missing', String(process.pid)))
    const run = whenStepSync('pending を実行する', () => runCli(tmpdir(), ['bridge', 'pending', '--runs', runs]))
    thenStepSync('空の配列を返す', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([])
    })
  })
})

describe('scenario-runs allure', () => {
  it('@system の Scenario ごとに、記録の結果か skipped の Allure の結果を書く', async () => {
    await explains('`scenario-runs allure` のテストです。記録のある Scenario と無い Scenario がある場合に、`--out` の相対パスに Scenario ごとの結果を書き、書いた数を返すことを確認します。')
    const repository = givenStepSync('assert の Scenario だけに記録を持つリポがある', () => {
      const committed = committedRepository()
      record(committed)
      return committed
    })
    const run = whenStepSync('allure を実行する', () => runCli(repository.root, ['allure', '--project', 'pecot-workflow', '--out', 'allure-results']))
    thenStepSync('2 つの結果を、記録の有無に応じた状態で書く', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual({ results: 2 })
      const out = path.join(repository.root, 'allure-results')
      const results = readdirSync(out).map(name => parsed(readFileSync(path.join(out, name), 'utf8')))
      expect(results).toHaveLength(2)
      expect(results).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: ASSERT, status: 'passed' }),
        expect.objectContaining({ name: EVAL, status: 'skipped' }),
      ]))
    })
  })
})

describe('scenario-runs の失敗', () => {
  it.each([
    { case: 'コマンドが無い', arguments_: [], message: 'コマンドが違います。使い方: scenario-runs list|select' },
    { case: 'コマンドが違う', arguments_: ['record'], message: 'コマンドが違います。使い方: scenario-runs list|select' },
    { case: '余分な引数', arguments_: ['list', 'extra'], message: '余分な引数があります: extra' },
    { case: 'project がシナリオを持たない', arguments_: ['list', '--project', 'workflow-core'], message: 'シナリオを持つ project ではありません: workflow-core' },
    { case: '廃止した release', arguments_: ['select', '--release'], message: 'Unknown option' },
    { case: 'list に out', arguments_: ['list', '--out', 'results'], message: '--out は allure のときだけ使えます' },
    { case: 'allure に project が無い', arguments_: ['allure', '--out', 'results'], message: 'allure には --project を 1 つ指定してください' },
    { case: 'allure に project が 2 つ', arguments_: ['allure', '--project', 'pecot-workflow', '--project', 'pecot-tools', '--out', 'results'], message: 'allure には --project を 1 つ指定してください' },
    { case: 'allure に out が無い', arguments_: ['allure', '--project', 'pecot-workflow'], message: 'allure には --out で結果のディレクトリを指定してください' },
    { case: '知らないオプション', arguments_: ['list', '--kind', 'cuj'], message: 'Unknown option' },
  ])('引数が違うとき（$case）は、終了コード 1 と理由を 1 行で返す', async ({ arguments_, message }) => {
    await explains('`scenario-runs` の引数の確認のテストです。コマンド・オプションが違う場合に、標準出力に何も書かず、終了コード 1 と理由の 1 行を標準エラー出力に返すことを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    const run = whenStepSync('違う引数で実行する', () => runCli(repository.root, arguments_))
    thenStepSync('終了コード 1 と理由の 1 行を返す', () => {
      expect(run.code).toBe(1)
      expect(run.stdout).toBe('')
      expect(run.stderr).toContain(`scenario-runs: ${message}`)
      expect(run.stderr.trimEnd().split('\n')).toHaveLength(1)
    })
  })

  it('git のリポの外では、終了コード 1 で理由を返す', async () => {
    await explains('`scenario-runs` のテストです。git のリポの外のディレクトリで実行した場合に、終了コード 1 と git のエラーの 1 行目を返すことを確認します。')
    const cwd = givenStepSync('git のリポの外のディレクトリにいる', () => tmpdir())
    const run = whenStepSync('list を実行する', () => runCli(cwd, ['list']))
    thenStepSync('終了コード 1 と理由の 1 行を返す', () => {
      expect(run.code).toBe(1)
      expect(run.stderr).toMatch(/^scenario-runs: .+\n$/)
    })
  })
})
