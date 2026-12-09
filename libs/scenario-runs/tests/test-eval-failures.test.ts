/* eslint-disable unicorn/no-null -- 記録の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { testEval } from '../src/test-eval.js'
import { evalRepository, headBlob, outputWithTraces, readJson, setScore, W_PR, W_PR_RECORD, W_READY, W_READY_RECORD, writeOutput, writeTrace } from './_helpers/eval-run.js'
import { explains } from './_helpers/explains.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const EVALS = 'plugins/pecot-workflow/cli/tests/evals'

// 引数をログに書き、FAKE_CLAUDE_SKIP のケースのほかは fixture の出力を --json に書く偽の claude
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify(args) + '\\n')
const value = name => args[args.indexOf(name) + 1]
if (value('--case') !== process.env.FAKE_CLAUDE_SKIP) {
  const output = JSON.parse(fs.readFileSync(process.env.FAKE_CLAUDE_OUTPUT, 'utf8'))
  output.cases[0].name = value('--case')
  fs.writeFileSync(value('--json'), JSON.stringify(output))
}
process.exitCode = 1
`

interface Options {
  readonly score?: number
  readonly thresholds?: string
}

function repositoryWithFakeClaude(options: Options = {}): TemporaryRepository {
  const repository = evalRepository()
  const home = mkdtempSync(path.join(tmpdir(), 'scenario-runs-home-'))
  onTestFinished(() => {
    rmSync(home, { recursive: true, force: true })
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  })
  repository.write('.bin/claude', FAKE_CLAUDE)
  chmodSync(path.join(repository.root, '.bin/claude'), 0o755)
  if (options.thresholds !== undefined) {
    repository.write(`${EVALS}/thresholds.json`, options.thresholds)
    repository.commit('thresholds')
  }
  vi.stubEnv('HOME', home)
  vi.stubEnv('FAKE_CLAUDE_LOG', path.join(repository.root, '.pecot/claude.jsonl'))
  const output = outputWithTraces('two-arms.json', [writeTrace(repository)])
  if (options.score !== undefined) setScore(output, options.score)
  vi.stubEnv('FAKE_CLAUDE_OUTPUT', writeOutput(repository, output))
  return repository
}

// 読み込まれたファイルが今の作業ツリーと同じ記録
function unchangedRecord(repository: TemporaryRepository, scenario: string, file: string): void {
  const record = {
    schema: 1,
    kind: 'eval',
    scenario,
    result: 'passed',
    commit: repository.git('rev-parse', 'HEAD').trim(),
    executed_at: '2026-12-01T00:00:00.000Z',
    read_files: { known: true, files: [{ path: `${scenario}/prompt.md`, blob: headBlob(repository, `${scenario}/prompt.md`) }] },
    eval: { runs: 3, pass_rate: 1, threshold: 0.67, without_plugin_pass_rate: 0, previous_pass_rate: null },
  }
  repository.write(file, `${JSON.stringify(record, undefined, 2)}\n`)
}

function claudeCases(repository: TemporaryRepository): string[] {
  const log = path.join(repository.root, '.pecot/claude.jsonl')
  if (!existsSync(log)) return []
  return readFileSync(log, 'utf8').split('\n').filter(line => line !== '').map((line) => {
    const parsed: unknown = JSON.parse(line)
    const arguments_ = Array.isArray(parsed) ? parsed.map(String) : []
    return arguments_[arguments_.indexOf('--case') + 1] ?? ''
  })
}

interface EvalRun {
  readonly code: number
  readonly stdout: string
  readonly stderr: string
}

function runTestEval(arguments_: readonly string[], cwd: string): EvalRun {
  const stdout: string[] = []
  const stderr: string[] = []
  vi.spyOn(process.stdout, 'write').mockImplementation((...arguments_: readonly unknown[]) => {
    stdout.push(String(arguments_[0]))
    return true
  })
  vi.spyOn(process.stderr, 'write').mockImplementation((...arguments_: readonly unknown[]) => {
    stderr.push(String(arguments_[0]))
    return true
  })
  try {
    return { code: testEval(arguments_, cwd), stdout: stdout.join(''), stderr: stderr.join('') }
  }
  finally {
    vi.restoreAllMocks()
  }
}

// git だけを置いたディレクトリ。PATH をここに限ると claude が見つからない
function pathWithoutClaude(repository: TemporaryRepository): string {
  const directory = path.join(repository.root, '.pecot', 'path')
  mkdirSync(directory, { recursive: true })
  const git = (process.env['PATH'] ?? '').split(path.delimiter).map(entry => path.join(entry, 'git')).find(file => existsSync(file))
  if (git === undefined) throw new Error('PATH に git がありません')
  symlinkSync(git, path.join(directory, 'git'))
  return directory
}

describe('testEval の失敗と対象の無い実行', () => {
  it('再実行するケースが無いときは、claude を起動せずに 0 を返す', async () => {
    await explains('eval の実行のテストです。どのケースも読み込まれたファイルが変わっていない場合に、`claude` を起動せず、対象が無いことを標準出力に書いて終了コード 0 を返すことを確認します。')
    const repository = givenStepSync('記録があり、読み込まれたファイルが変わっていないケースが 2 つある', () => {
      const created = repositoryWithFakeClaude()
      unchangedRecord(created, W_READY, W_READY_RECORD)
      unchangedRecord(created, W_PR, W_PR_RECORD)
      return created
    })
    const run = whenStepSync('pecot-workflow の test-eval を実行する', () => runTestEval(['--project', 'pecot-workflow'], repository.root))
    thenStepSync('claude を起動せず、対象が無いと書いて 0 を返す', () => {
      expect(run).toEqual({ code: 0, stdout: 'pecot-workflow: 再実行する eval のケースはありません\n', stderr: '' })
      expect(claudeCases(repository)).toEqual([])
    })
  })

  it('閾値の無いケースは実行せずに失敗とし、ほかのケースを実行して 1 を返す', async () => {
    await explains('eval の実行のテストです。`thresholds.json` に閾値の無いケースがある場合に、そのケースを実行せずに失敗とし、ほかのケースは実行して記録し、終了コード 1 を返すことを確認します。')
    const repository = givenStepSync('w-pr だけに閾値のある thresholds.json と、記録の無いケースが 2 つある', () => repositoryWithFakeClaude({ thresholds: '{ "w-pr-writes-title-and-body": 0.67 }\n' }))
    const run = whenStepSync('pecot-workflow の test-eval を実行する', () => runTestEval(['--project', 'pecot-workflow'], repository.root))
    thenStepSync('w-pr だけを実行して記録し、1 を返す', () => {
      expect(run.code).toBe(1)
      expect(claudeCases(repository)).toEqual(['w-pr-writes-title-and-body'])
      expect(readJson(repository, W_PR_RECORD)).toMatchObject({ scenario: W_PR, result: 'passed' })
      expect(existsSync(path.join(repository.root, W_READY_RECORD))).toBe(false)
      expect(run.stdout).toContain(`${W_READY}: failed（thresholds.json に閾値がありません）`)
    })
  })

  it('出力の JSON を書かなかったケースは失敗とし、次のケースを実行して 1 を返す', async () => {
    await explains('eval の実行のテストです。`claude` が出力の JSON を書かなかったケースがある場合に、そのケースを記録できない失敗とし、次のケースは実行して記録し、終了コード 1 を返すことを確認します。')
    const repository = givenStepSync('w-pr の出力を書かない偽の claude と、記録の無いケースが 2 つある', () => {
      const created = repositoryWithFakeClaude()
      vi.stubEnv('FAKE_CLAUDE_SKIP', 'w-pr-writes-title-and-body')
      return created
    })
    const run = whenStepSync('pecot-workflow の test-eval を実行する', () => runTestEval(['--project', 'pecot-workflow'], repository.root))
    thenStepSync('w-pr は記録できない失敗になり、w-ready は記録して 1 を返す', () => {
      expect(run.code).toBe(1)
      expect(claudeCases(repository)).toEqual(['w-pr-writes-title-and-body', 'w-ready-plans-next-subtask'])
      expect(existsSync(path.join(repository.root, W_PR_RECORD))).toBe(false)
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({ scenario: W_READY, result: 'passed' })
      expect(run.stdout).toContain(`${W_PR}: failed`)
      expect(run.stdout).toContain('記録できません: JSON のファイルを読めません')
    })
  })

  it('通過率が閾値を下回ったケースは failed で記録し、1 を返す', async () => {
    await explains('eval の実行のテストです。出力の `score` がケースの閾値より小さい場合に、そのケースを `failed` で記録し、終了コード 1 を返すことを確認します。')
    const repository = givenStepSync('score が 0.33 の出力を書く偽の claude と、w-pr の変わっていない記録がある', () => {
      const created = repositoryWithFakeClaude({ score: 0.33 })
      unchangedRecord(created, W_PR, W_PR_RECORD)
      return created
    })
    const run = whenStepSync('pecot-workflow の test-eval を実行する', () => runTestEval(['--project', 'pecot-workflow'], repository.root))
    thenStepSync('w-ready を failed で記録し、1 を返す', () => {
      expect(run.code).toBe(1)
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({ result: 'failed', eval: { pass_rate: 0.33, threshold: 0.67 } })
      expect(run.stdout).toBe(`${W_READY}: failed（通過率 0.33・閾値 0.67）\n`)
    })
  })

  it('閾値が 0 以上 1 以下でないケースは、記録できない失敗にする', async () => {
    await explains('eval の実行のテストです。`thresholds.json` の閾値が 1 より大きい場合に、そのケースの記録を書かずに失敗とし、終了コード 1 を返すことを確認します。')
    const repository = givenStepSync('w-ready の閾値が 2 の thresholds.json と、w-pr の変わっていない記録がある', () => {
      const created = repositoryWithFakeClaude({ thresholds: '{ "w-ready-plans-next-subtask": 2, "w-pr-writes-title-and-body": 0.67 }\n' })
      unchangedRecord(created, W_PR, W_PR_RECORD)
      return created
    })
    const run = whenStepSync('pecot-workflow の test-eval を実行する', () => runTestEval(['--project', 'pecot-workflow'], repository.root))
    thenStepSync('記録を書かずに 1 を返す', () => {
      expect(run.code).toBe(1)
      expect(existsSync(path.join(repository.root, W_READY_RECORD))).toBe(false)
      expect(run.stdout).toContain('閾値は 0 以上 1 以下の数です: 2')
    })
  })

  it('claude が PATH に無いときは、記録できない失敗にして 1 を返す', async () => {
    await explains('eval の実行のテストです。`claude` のコマンドが `PATH` で見つからない場合に、起動できない失敗とし、記録を書かずに終了コード 1 を返すことを確認します。')
    const repository = givenStepSync('git だけが PATH にあり、w-pr の変わっていない記録がある', () => {
      const created = repositoryWithFakeClaude()
      unchangedRecord(created, W_PR, W_PR_RECORD)
      vi.stubEnv('PATH', pathWithoutClaude(created))
      return created
    })
    const run = whenStepSync('pecot-workflow の test-eval を実行する', () => runTestEval(['--project', 'pecot-workflow'], repository.root))
    thenStepSync('起動できないことを書き、記録を書かずに 1 を返す', () => {
      expect(run.code).toBe(1)
      expect(run.stdout).toContain(`${W_READY}: failed`)
      expect(run.stdout).toContain('記録できません: claude を起動できません')
      expect(existsSync(path.join(repository.root, W_READY_RECORD))).toBe(false)
    })
  })

  it('子に許すツールの決まっていないプラグインは、claude を起動せずに 1 を返す', async () => {
    await explains('eval の実行のテストです。子に許すツールの一覧を持たないプラグインの eval のケースがある場合に、`claude` を起動せず、理由を標準エラー出力に書いて終了コード 1 を返すことを確認します。')
    const repository = givenStepSync('pecot-tools に記録の無い eval のケースがある', () => {
      const created = repositoryWithFakeClaude()
      created.write('plugins/pecot-tools/cli/tests/evals/aws/prompt.md', 'S3 のバケットを一覧してください\n')
      created.commit('pecot-tools eval')
      return created
    })
    const run = whenStepSync('pecot-tools の test-eval を実行する', () => runTestEval(['--project', 'pecot-tools'], repository.root))
    thenStepSync('claude を起動せず、理由を書いて 1 を返す', () => {
      expect(run.code).toBe(1)
      expect(run.stderr).toBe('pecot-tools: eval の子に許すツールが決まっていません（test-eval.ts の ALLOWED_TOOLS）\n')
      expect(claudeCases(repository)).toEqual([])
    })
  })
})
