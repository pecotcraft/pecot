/* eslint-disable unicorn/no-null -- list・記録の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { main, recordCuj } from '../src/cli.js'
import { explains } from './_helpers/explains.js'
import { temporaryRepository } from './_helpers/repository.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const TESTS = 'plugins/pecot-workflow/cli/tests'
const FEATURE = `${TESTS}/cuj/w-help.feature`
const RECORD = `${TESTS}/cuj/runs/w-help.json`
const SKILL = 'plugins/pecot-workflow/skills/w-help/SKILL.md'
const COPY = '/cache/capture-1/plugin-pecot-workflow'
const GHERKIN = 'Feature: w-help\n\n  Scenario: 使い方を尋ねると w-help で答える\n    Given 利用者がいる\n    When 依頼を送る\n    Then 答える\n'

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

function stream(): string {
  return [
    { type: 'system', subtype: 'init', plugins: [{ name: 'pecot-w', path: COPY }] },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_1', name: 'Skill', input: { skill: 'pecot-w:w-help' } }] } },
    { type: 'result', subtype: 'success' },
  ].map(line => `${JSON.stringify(line)}\n`).join('\n')
}

// CUJ のテストと eval のケースを 1 つずつ commit したリポ。テストの後に消す
function committedRepository(): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
  })
  repository.write('plugins/pecot-workflow/.claude-plugin/plugin.json', '{"name":"pecot-w"}\n')
  repository.write(SKILL, '# w-help\n')
  repository.write(FEATURE, GHERKIN)
  repository.write(`${TESTS}/cuj/steps/w-help.ts`, 'export {}\n')
  repository.write(`${TESTS}/evals/plan/prompt.md`, '計画を立ててください\n')
  repository.write(`${TESTS}/evals/notes/README.md`, 'prompt.md の無いディレクトリ\n')
  repository.commit('initial')
  return repository
}

function headBlob(repository: TemporaryRepository, file: string): string {
  return repository.git('rev-parse', `HEAD:${file}`).trim()
}

function parsed(text: string): unknown {
  return JSON.parse(text)
}

function recordFile(repository: TemporaryRepository): unknown {
  return parsed(readFileSync(path.join(repository.root, RECORD), 'utf8'))
}

describe('scenario-runs list', () => {
  it('記録の無い CUJ のテストを、Scenario の題と null の結果で返す', async () => {
    await explains('`scenario-runs list` のテストです。記録の無い CUJ のテストがある場合に、`.feature` の Scenario の題と、`result`・`commit`・`executed_at` を `null` にした JSON を返すことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const cwd = givenStepSync('CUJ のテストが 1 つあるリポの下のディレクトリにいる', () => path.join(repository.root, TESTS))
    const run = whenStepSync('list --kind cuj を実行する', () => runCli(cwd, ['list', '--kind', 'cuj', '--project', 'pecot-workflow']))
    thenStepSync('Scenario の題と null の結果を返す', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([{ scenario: FEATURE, title: '使い方を尋ねると w-help で答える', result: null, commit: null, executed_at: null }])
    })
  })

  it('eval は prompt.md を持つケースのディレクトリだけを返す', async () => {
    await explains('`scenario-runs list --kind eval` のテストです。`evals/` の下に `prompt.md` を持つディレクトリと持たないディレクトリがある場合に、持つものだけをケースとして返すことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const cwd = givenStepSync('prompt.md を持つケースと持たないディレクトリがある', () => repository.root)
    const run = whenStepSync('list --kind eval をすべてのプラグインで実行する', () => runCli(cwd, ['list', '--kind', 'eval']))
    thenStepSync('prompt.md を持つケースだけを返す', () => {
      expect(run.code).toBe(0)
      expect(parsed(run.stdout)).toEqual([{ scenario: `${TESTS}/evals/plan`, title: 'plan', result: null, commit: null, executed_at: null }])
    })
  })
})

describe('scenario-runs select', () => {
  it('記録の無いシナリオを no-record で、リリースの前の eval を release で選ぶ', async () => {
    await explains('`scenario-runs select` のテストです。記録の無い CUJ のテストの場合に理由を `no-record` として選び、`--release` を付けた eval の場合に理由を `release` として選ぶことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const cwd = givenStepSync('記録の無い CUJ のテストと eval のケースがある', () => repository.root)
    const runs = whenStepSync('CUJ と、リリースの前の eval の対象を選ぶ', () => [
      runCli(cwd, ['select', '--kind', 'cuj', '--project', 'pecot-workflow']),
      runCli(cwd, ['select', '--kind', 'eval', '--release']),
    ])
    thenStepSync('それぞれの理由で選ぶ', () => {
      expect(runs.map(run => run.code)).toEqual([0, 0])
      expect(runs.map(run => parsed(run.stdout))).toEqual([
        [{ scenario: FEATURE, reason: 'no-record' }],
        [{ scenario: `${TESTS}/evals/plan`, reason: 'release' }],
      ])
    })
  })
})

describe('scenario-runs record cuj', () => {
  it('実行を記録すると、list が結果を返し、select が選ばなくなる', async () => {
    await explains('`scenario-runs record cuj` のテストです。読み込まれたファイルが HEAD と同じ場合に、`runs/` の下に記録を書き、その後の `list` が結果を返し、`select` が対象に選ばないことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const head = givenStepSync('HEAD の commit を控える', () => repository.git('rev-parse', 'HEAD').trim())
    const runs = whenStepSync('record cuj の後に list と select を実行する', () => [
      runCli(repository.root, ['record', 'cuj', '--scenario', FEATURE, '--result', 'passed']),
      runCli(repository.root, ['list', '--kind', 'cuj', '--project', 'pecot-workflow']),
      runCli(repository.root, ['select', '--kind', 'cuj', '--project', 'pecot-workflow']),
    ])
    thenStepSync('記録を書き、list が結果を返し、select が空を返す', () => {
      const [record, list, select] = runs.map(run => parsed(run.stdout))
      expect(runs.map(run => run.code)).toEqual([0, 0, 0])
      expect(record).toMatchObject({ schema: 1, kind: 'cuj', scenario: FEATURE, result: 'passed', commit: head, eval: null })
      expect(recordFile(repository)).toEqual(record)
      expect(list).toMatchObject([{ scenario: FEATURE, result: 'passed', commit: head }])
      expect(select).toEqual([])
    })
  })

  it('子のセッションの stream-json を渡すと、スキルと起動のときのファイルを blob の SHA と一緒に記録する', async () => {
    await explains('`recordCuj` のテストです。Skill を呼んだ stream-json を渡した場合に、シナリオ・manifest・スキルのファイルを、HEAD の blob の SHA と実行の日時と一緒に記録することを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const file = givenStepSync('w-help を呼んだ stream-json のファイルがある', () => {
      repository.write('.pecot/stream.jsonl', stream())
      return path.join(repository.root, '.pecot/stream.jsonl')
    })
    const record = whenStepSync('stream-json を渡して記録する', () => recordCuj({
      repositoryRoot: repository.root,
      scenario: path.join(repository.root, FEATURE),
      result: 'failed',
      stream: file,
      executedAt: '2026-12-08T09:00:00.000Z',
    }))
    thenStepSync('読み込まれたファイルを HEAD の blob の SHA と記録する', () => {
      const files = ['plugins/pecot-workflow/.claude-plugin/plugin.json', `${TESTS}/cuj/steps/w-help.ts`, FEATURE, SKILL]
      expect(record).toMatchObject({ result: 'failed', executed_at: '2026-12-08T09:00:00.000Z' })
      expect(record.read_files).toEqual({ known: true, files: files.map(name => ({ path: name, blob: headBlob(repository, name) })) })
    })
  })

  it('記録を 2 回続けて書ける', async () => {
    await explains('`scenario-runs record cuj` のテストです。1 回目の記録のファイルを commit せずに 2 回目を記録する場合に、記録のファイルを HEAD との比較から除き、2 回目の結果で上書きすることを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const first = givenStepSync('1 回目の記録を commit せずに残している', () => runCli(repository.root, ['record', 'cuj', '--scenario', FEATURE, '--result', 'failed']))
    const second = whenStepSync('2 回目の記録を書く', () => runCli(repository.root, ['record', 'cuj', '--scenario', FEATURE, '--result', 'passed']))
    thenStepSync('2 回目の結果で上書きする', () => {
      expect([first.code, second.code]).toEqual([0, 0])
      expect(recordFile(repository)).toMatchObject({ result: 'passed' })
    })
  })

  it('読み込まれたファイルが作業ツリーで HEAD と違うと、記録せずに終了コード 1 で理由を 1 行で返す', async () => {
    await explains('`scenario-runs record cuj` のテストです。読み込まれたスキルを commit しないで変えた場合に、記録のファイルを書かず、終了コード 1 と、違うファイルを含む 1 行のエラーを返すことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const file = givenStepSync('stream-json があり、SKILL.md を commit せずに変えている', () => {
      repository.write('.pecot/stream.jsonl', stream())
      repository.write(SKILL, '# w-help（変更）\n')
      return path.join(repository.root, '.pecot/stream.jsonl')
    })
    const run = whenStepSync('record cuj を実行する', () => runCli(repository.root, ['record', 'cuj', '--scenario', FEATURE, '--result', 'passed', '--stream', file]))
    thenStepSync('記録せずに理由を返す', () => {
      expect(run).toEqual({ code: 1, stdout: '', stderr: `scenario-runs: 作業ツリーで HEAD と違うファイルがあるので記録しません。commit してから実行し直してください: ${SKILL}\n` })
      expect(existsSync(path.join(repository.root, RECORD))).toBe(false)
    })
  })

  it('記録の後に変えて元に戻したファイルは、select が選ばない', async () => {
    await explains('`scenario-runs select` のテストです。記録の後に `.feature` を変えて commit し、元の内容に戻して commit した場合に、blob の SHA が記録と同じなので対象に選ばないことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    givenStepSync('記録の後に .feature を変えて、元に戻した', () => {
      runCli(repository.root, ['record', 'cuj', '--scenario', FEATURE, '--result', 'passed'])
      repository.write(FEATURE, `${GHERKIN}    And 追加\n`)
      repository.commit('change')
      repository.write(FEATURE, GHERKIN)
      repository.commit('revert')
    })
    const run = whenStepSync('select を実行する', () => runCli(repository.root, ['select', '--kind', 'cuj', '--project', 'pecot-workflow']))
    thenStepSync('どのシナリオも選ばない', () => {
      expect(parsed(run.stdout)).toEqual([])
    })
  })

  it('記録の後に変えたファイルがあると、select が changed で選ぶ', async () => {
    await explains('`scenario-runs select` のテストです。記録の後に読み込まれたファイルを変えた場合に、commit の前でも、理由を `changed` として選ぶことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    givenStepSync('記録の後に .feature を変えた', () => {
      runCli(repository.root, ['record', 'cuj', '--scenario', FEATURE, '--result', 'passed'])
      repository.write(FEATURE, `${GHERKIN}    And 追加\n`)
    })
    const run = whenStepSync('select を実行する', () => runCli(repository.root, ['select', '--kind', 'cuj', '--project', 'pecot-workflow']))
    thenStepSync('changed で選ぶ', () => {
      expect(parsed(run.stdout)).toEqual([{ scenario: FEATURE, reason: 'changed' }])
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
    { case: '余分な引数', arguments_: ['list', 'cuj', 'extra'], message: '余分な引数があります: extra' },
    { case: 'kind が違う', arguments_: ['list', '--kind', 'unit'], message: '--kind は cuj か eval です: unit' },
    { case: 'kind が無い', arguments_: ['select'], message: '--kind は cuj か eval です: （無し）' },
    { case: 'project がプラグインでない', arguments_: ['list', '--kind', 'cuj', '--project', 'workflow-core'], message: 'プラグインの project ではありません: workflow-core' },
    { case: 'CUJ に release', arguments_: ['select', '--kind', 'cuj', '--release'], message: '--release は --kind eval のときだけ使えます' },
    { case: 'scenario が無い', arguments_: ['record', 'cuj', '--result', 'passed'], message: '--scenario で CUJ のテストの .feature を指定してください' },
    { case: 'result が違う', arguments_: ['record', 'cuj', '--scenario', FEATURE, '--result', 'ok'], message: '--result は passed か failed です: ok' },
    { case: 'result が無い', arguments_: ['record', 'cuj', '--scenario', FEATURE], message: '--result は passed か failed です: （無し）' },
    { case: 'eval の case が無い', arguments_: ['record', 'eval', '--json', 'o.json', '--threshold', '0.5'], message: '--case で eval のケースのディレクトリを指定してください' },
    { case: 'eval の json が無い', arguments_: ['record', 'eval', '--case', `${TESTS}/evals/plan`, '--threshold', '0.5'], message: '--json で claude plugin eval --json の出力のファイルを指定してください' },
    { case: '閾値が 1 より大きい', arguments_: ['record', 'eval', '--case', `${TESTS}/evals/plan`, '--json', 'o.json', '--threshold', '1.5'], message: '--threshold は 0 以上 1 以下の数です: 1.5' },
    { case: '閾値が数でない', arguments_: ['record', 'eval', '--case', `${TESTS}/evals/plan`, '--json', 'o.json', '--threshold', 'high'], message: '--threshold は 0 以上 1 以下の数です: high' },
    { case: '閾値が無い', arguments_: ['record', 'eval', '--case', `${TESTS}/evals/plan`, '--json', 'o.json'], message: '--threshold は 0 以上 1 以下の数です: （無し）' },
    { case: 'eval のケースの置き場所が違う', arguments_: ['record', 'eval', '--case', `${TESTS}/cuj`, '--json', 'o.json', '--threshold', '0.5'], message: 'eval のケースのディレクトリではありません' },
    { case: 'eval の出力が無い', arguments_: ['record', 'eval', '--case', `${TESTS}/evals/plan`, '--json', 'missing.json', '--threshold', '0.5'], message: 'JSON のファイルを読めません' },
    { case: 'page の無い session', arguments_: ['bridge', 'respond', '--request', 'r.request.json', '--text', 'x', '--session', 's'], message: '--session は --page のときだけ使えます' },
    { case: 'stream-json が壊れている', arguments_: ['record', 'cuj', '--scenario', FEATURE, '--result', 'passed', '--stream', 'broken.jsonl'], message: 'stream-json の 2 行目を JSON として読めません' },
  ])('引数が違うとき（$case）は、終了コード 1 と理由を 1 行で返す', async ({ arguments_, message }) => {
    await explains('`scenario-runs` の引数の確認のテストです。コマンド・オプション・入力のファイルが違う場合に、標準出力に何も書かず、終了コード 1 と理由の 1 行を標準エラー出力に返すことを確認します。')
    const repository = givenStepSync('CUJ のテストと eval のケースを commit したリポがある', () => committedRepository())
    const cwd = givenStepSync('壊れた stream-json のあるリポにいる', () => {
      repository.write('broken.jsonl', '{"type":"system"}\n{\n')
      return repository.root
    })
    const run = whenStepSync('違う引数で実行する', () => runCli(cwd, arguments_.map(argument => argument === 'broken.jsonl' ? path.join(cwd, argument) : argument)))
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
    const run = whenStepSync('list を実行する', () => runCli(cwd, ['list', '--kind', 'cuj']))
    thenStepSync('終了コード 1 と理由の 1 行を返す', () => {
      expect(run.code).toBe(1)
      expect(run.stderr).toMatch(/^scenario-runs: .+\n$/)
    })
  })
})
