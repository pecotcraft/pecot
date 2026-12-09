/* eslint-disable unicorn/no-null -- list の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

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
  '  @e2e',
  `  Scenario: ${ASSERT}`,
  '    Given 利用者がいる',
  '    When 依頼を送る',
  '    Then 答える',
  '',
  '  @e2e @eval',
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
  it('記録の無い assert の Scenario を no-record で選び、--release では @eval を含めて release で選ぶ', async () => {
    await explains('`scenario-runs select` のテストです。記録の無い Scenario の場合に assert だけを `no-record` で選び、`--release` を付けた場合に @eval を含めて `release` で選ぶことを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    const runs = whenStepSync('select と select --release を実行する', () => [
      runCli(repository.root, ['select', '--project', 'pecot-workflow']),
      runCli(repository.root, ['select', '--project', 'pecot-workflow', '--release']),
    ])
    thenStepSync('それぞれの理由で選ぶ', () => {
      expect(runs.map(run => run.code)).toEqual([0, 0])
      expect(runs.map(run => parsed(run.stdout))).toEqual([
        [{ feature: FEATURE, name: ASSERT, line: 4, kind: 'assert', reason: 'no-record' }],
        [
          { feature: FEATURE, name: ASSERT, line: 4, kind: 'assert', reason: 'release' },
          { feature: FEATURE, name: EVAL, line: 10, kind: 'eval', reason: 'release' },
        ],
      ])
    })
  })

  it('記録の後に読み込まれたファイルが同じなら選ばない', async () => {
    await explains('`scenario-runs select` のテストです。記録の後に `.feature` を変えて commit し、元の内容に戻して commit した場合に、blob の SHA が記録と同じなので対象に選ばないことを確認します。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    givenStepSync('記録の後に .feature を変えて、元に戻した', () => {
      record(repository)
      repository.write(FEATURE, `${GHERKIN}\n# 追加\n`)
      repository.commit('change')
      repository.write(FEATURE, GHERKIN)
      repository.commit('revert')
    })
    const run = whenStepSync('select を実行する', () => runCli(repository.root, ['select', '--project', 'pecot-workflow']))
    thenStepSync('どの Scenario も選ばない', () => {
      expect(parsed(run.stdout)).toEqual([])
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
      expect(parsed(run.stdout)).toEqual([{ feature: FEATURE, name: ASSERT, line: 4, kind: 'assert', reason: 'changed' }])
    })
  })
})

describe('scenario-runs bridge respond', () => {
  it('--page と --session を渡すと、ページのパスとセッションの id を答えに書く', async () => {
    await explains('試験のスレッドの記録を答える `bridge respond` のテストです。`--page` と `--session` を指定した場合に、答えのファイルにページの絶対パスと `result.sessionId` が書かれることを確認します。')
    const repository = givenStepSync('頼みのファイルのあるリポがある', () => {
      const created = committedRepository()
      created.write('t.request.json', '{}\n')
      return created
    })
    const run = whenStepSync('ページとセッションの id を渡して答える', () => runCli(repository.root, ['bridge', 'respond', '--request', path.join(repository.root, 't.request.json'), '--page', 'page-1.txt', '--session', 'session_1']))
    thenStepSync('答えのファイルにページとセッションの id がある', () => {
      const response = readFileSync(path.join(repository.root, 't.response.json'), 'utf8')
      expect(run.code).toBe(0)
      expect(parsed(response)).toEqual({
        pages: [path.resolve('page-1.txt')],
        result: { sessionId: 'session_1' },
      })
    })
  })
})

describe('scenario-runs の失敗', () => {
  it.each([
    { case: 'コマンドが無い', arguments_: [], message: 'コマンドが違います。使い方: scenario-runs list|select' },
    { case: 'コマンドが違う', arguments_: ['record'], message: 'コマンドが違います。使い方: scenario-runs list|select' },
    { case: '余分な引数', arguments_: ['list', 'extra'], message: '余分な引数があります: extra' },
    { case: 'project がシナリオを持たない', arguments_: ['list', '--project', 'workflow-core'], message: 'シナリオを持つ project ではありません: workflow-core' },
    { case: 'list に release', arguments_: ['list', '--release'], message: '--release は select のときだけ使えます' },
    { case: '知らないオプション', arguments_: ['list', '--kind', 'cuj'], message: 'Unknown option' },
    { case: 'page の無い session', arguments_: ['bridge', 'respond', '--request', 'r.request.json', '--text', 'x', '--session', 's'], message: '--session は --page のときだけ使えます' },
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
