/**
@module-tag component-integration
*/
/* eslint-disable unicorn/no-null -- list の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { main } from '../src/cli.js'
import { byCodePoint } from '../src/domain/record.js'
import { headBlobs } from '../src/infra/git.js'
import { writeScenarioRecord } from '../src/infra/files.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { temporaryRepository } from './_helpers/repository.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

const FEATURES = 'plugins/pecot-workflow/features'
const FEATURE = `${FEATURES}/w-help.feature`
const ASSERT = '使い方を尋ねると w-help で答える'
const EVAL = 'w-help の手順で答える'
const ASSERT_ID = '@scenario-w-help-001'
const EVAL_ID = '@scenario-w-help-002'
const GHERKIN = [
  'Feature: w-help',
  '',
  `  @system ${ASSERT_ID}`,
  `  Scenario: ${ASSERT}`,
  '    Given 利用者がいる',
  '    When 依頼を送る',
  '    Then 答える',
  '',
  `  @system @eval ${EVAL_ID}`,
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

// @eval の Scenario の passed の記録を書く。読み込まれたファイルは .feature と step 定義
function record(repository: TemporaryRepository): void {
  const blobs = headBlobs(repository.root)
  const files = [FEATURE, `${FEATURES}/steps/w-help.ts`].map(file => ({ path: file, blob: blobs.get(file) ?? '' }))
  writeScenarioRecord(repository.root, FEATURE, EVAL_ID, {
    kind: 'eval',
    result: 'passed',
    commit: repository.git('rev-parse', 'HEAD').trim(),
    executed_at: '2026-12-08T09:00:00.000Z',
    read_files: { known: true, files },
    eval: { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: null },
  })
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
        { feature: FEATURE, id: ASSERT_ID, name: ASSERT, line: 4, kind: 'assert', result: null, commit: null, executed_at: null },
        { feature: FEATURE, id: EVAL_ID, name: EVAL, line: 10, kind: 'eval', result: null, commit: null, executed_at: null },
      ])
    })
  })

  it('記録の後は、その Scenario の結果を返す', async () => {
    await explains('`scenario-runs list` のテストです。@eval の Scenario の記録がある場合に、その Scenario だけに記録の結果・commit・日時を返すことを確認します。')
    const repository = givenStepSync('@eval の Scenario の記録を書いたリポがある', () => {
      const committed = committedRepository()
      record(committed)
      return committed
    })
    const run = whenStepSync('project を指定せずに list を実行する', () => runCli(repository.root, ['list']))
    thenStepSync('記録のある Scenario だけに結果を返す', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([
        { feature: FEATURE, id: ASSERT_ID, name: ASSERT, line: 4, kind: 'assert', result: null, commit: null, executed_at: null },
        { feature: FEATURE, id: EVAL_ID, name: EVAL, line: 10, kind: 'eval', result: 'passed', commit: repository.git('rev-parse', 'HEAD').trim(), executed_at: '2026-12-08T09:00:00.000Z' },
      ])
    })
  })
})

describe('scenario-runs select', () => {
  it('記録の無い @eval の Scenario だけを no-record で選び、@eval の無い Scenario は選ばない', async () => {
    await explains('`scenario-runs select` のテストです。記録の無い Scenario の場合に、@eval の Scenario だけを理由 `no-record` で選ぶことを確認します。@eval の無い Scenario は CI が実行するので選びません。')
    const repository = givenStepSync('assert と @eval の Scenario を commit したリポがある', () => committedRepository())
    const run = whenStepSync('select を実行する', () => runCli(repository.root, ['select', '--project', 'pecot-workflow']))
    thenStepSync('@eval の Scenario だけを no-record で選ぶ', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([
        { feature: FEATURE, id: EVAL_ID, name: EVAL, line: 10, kind: 'eval', reason: 'no-record' },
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
      expect(parsed(run.stdout)).toEqual([
        { feature: FEATURE, id: EVAL_ID, name: EVAL, line: 10, kind: 'eval', reason: 'changed' },
      ])
    })
  })
})

describe('scenario-runs allure', () => {
  it('@eval の Scenario だけ、記録の結果の Allure の結果を書く', async () => {
    await explains('`scenario-runs allure` のテストです。@eval の Scenario に記録がある場合に、`--out` の相対パスに @eval の Scenario の結果だけを書き、書いた数を返すことを確認します。@eval の無い Scenario の結果は書きません。')
    const repository = givenStepSync('@eval の Scenario に記録を持つリポがある', () => {
      const committed = committedRepository()
      record(committed)
      return committed
    })
    const run = whenStepSync('allure を実行する', () => runCli(repository.root, ['allure', '--project', 'pecot-workflow', '--out', 'allure-results']))
    thenStepSync('@eval の Scenario の結果だけを書く', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual({ results: 1 })
      const out = path.join(repository.root, 'allure-results')
      const results = readdirSync(out).map(name => parsed(readFileSync(path.join(out, name), 'utf8')))
      expect(results).toEqual([expect.objectContaining({ name: EVAL, status: 'passed' })])
    })
  })

  it('@eval の Scenario が 1 つも無い project では、結果を書かずに終了コード 1 と理由を返す', async () => {
    await explains('`scenario-runs allure` のテストです。@eval の Scenario が 1 つも無い project の場合に、`--out` のディレクトリを作らず、終了コード 1 と理由の 1 行を返すことを確認します。')
    const repository = givenStepSync('pecot-workflow だけが @eval の Scenario を持つリポがある', () => committedRepository())
    const run = whenStepSync('pecot-tools の allure を実行する', () => runCli(repository.root, ['allure', '--project', 'pecot-tools', '--out', 'allure-results']))
    thenStepSync('結果を書かず、終了コード 1 と理由の 1 行を返す', () => {
      expect(run.code).toBe(1)
      expect(run.stdout).toBe('')
      expect(run.stderr).toBe('scenario-runs: pecot-tools に @eval の Scenario が無いので、Allure の結果を書けません。@eval の Scenario を追加するか、eval-records を project.json と report-lanes.json から削除してください\n')
      expect(existsSync(path.join(repository.root, 'allure-results'))).toBe(false)
    })
  })
})

describe('scenario-runs prune', () => {
  it('Scenario ごとに、今の HEAD と一致する記録を 1 つ残し、Scenario の無くなった記録を削除する', async () => {
    await explains('`scenario-runs prune` のテストです。一致する記録より後に一致しない記録がある場合に、一致する記録を残すことを確認します。作業ツリーで変えたファイルは無視して HEAD と比べます。Scenario の無い記録はすべて削除し、削除したパスを返します。')
    const given = givenStepSync('一致する記録、後の一致しない記録、無くなった Scenario の記録を commit したリポがある', () => {
      const repository = committedRepository()
      const blobs = headBlobs(repository.root)
      const write = (id: string, executedAt: string, blob: string): string => writeScenarioRecord(repository.root, FEATURE, id, {
        kind: 'eval',
        result: 'passed',
        commit: repository.git('rev-parse', 'HEAD').trim(),
        executed_at: executedAt,
        read_files: { known: true, files: [{ path: FEATURE, blob }] },
        eval: { runs: 3, pass_rate: 1, threshold: 1, previous_pass_rate: null },
      })
      const matching = write(EVAL_ID, '2026-12-08T09:00:00.000Z', blobs.get(FEATURE) ?? '')
      repository.commit('matching')
      const later = write(EVAL_ID, '2026-12-09T09:00:00.000Z', 'old')
      const orphan = write('@scenario-w-help-003', '2026-12-09T09:00:00.000Z', blobs.get(FEATURE) ?? '')
      repository.commit('records')
      repository.write(FEATURE, `${GHERKIN}\n# 版の書き換え\n`)
      return { root: repository.root, matching, later, orphan }
    })
    const run = whenStepSync('prune を実行する', () => runCli(given.root, ['prune']))
    thenStepSync('一致する記録だけが残る', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual({ deleted: [given.later, given.orphan].toSorted(byCodePoint) })
      expect(existsSync(path.join(given.root, given.matching))).toBe(true)
      expect(existsSync(path.join(given.root, given.later))).toBe(false)
    })
  })
})

describe('scenario-runs の失敗', () => {
  it.each([
    { case: 'prune に --project がある', arguments_: ['prune', '--project', 'pecot-workflow'], message: 'prune は --project を受け取りません' },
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
