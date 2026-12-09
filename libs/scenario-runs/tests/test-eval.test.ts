/* eslint-disable unicorn/no-null -- 記録の JSON の null */
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { testEval } from '../src/test-eval.js'
import { evalRepository, headBlob, outputWithTraces, readJson, W_PR, W_PR_RECORD, W_READY, W_READY_RECORD, writeOutput, writeTrace } from './_helpers/eval-run.js'
import { explains } from './_helpers/explains.js'
import type { TemporaryRepository } from './_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

const STARTED_AT = '2026-12-10T01:02:03.000Z'

// 引数をログに書き、fixture の出力を --case のケースの出力にして --json に書く偽の claude
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
const args = process.argv.slice(2)
fs.appendFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify(args) + '\\n')
const value = name => args[args.indexOf(name) + 1]
const output = JSON.parse(fs.readFileSync(process.env.FAKE_CLAUDE_OUTPUT, 'utf8'))
output.startedAt = process.env.FAKE_CLAUDE_STARTED_AT
output.cases[0].name = value('--case')
output.cases[0].dir = 'cli/tests/evals/' + value('--case')
fs.writeFileSync(value('--json'), JSON.stringify(output))
`

// 読み込まれたファイルが今の作業ツリーと同じ記録
function unchangedRecord(repository: TemporaryRepository, scenario: string, file: string): string {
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
  const text = `${JSON.stringify(record, undefined, 2)}\n`
  repository.write(file, text)
  return text
}

function repositoryWithFakeClaude(): TemporaryRepository {
  const repository = evalRepository()
  const home = mkdtempSync(path.join(tmpdir(), 'scenario-runs-home-'))
  onTestFinished(() => {
    rmSync(home, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })
  repository.write('.bin/claude', FAKE_CLAUDE)
  chmodSync(path.join(repository.root, '.bin/claude'), 0o755)
  vi.stubEnv('HOME', home)
  vi.stubEnv('FAKE_CLAUDE_LOG', path.join(repository.root, '.pecot/claude.jsonl'))
  const output = outputWithTraces('two-arms.json', [writeTrace(repository)])
  vi.stubEnv('FAKE_CLAUDE_OUTPUT', writeOutput(repository, output))
  vi.stubEnv('FAKE_CLAUDE_STARTED_AT', STARTED_AT)
  return repository
}

function claudeCalls(repository: TemporaryRepository): string[][] {
  return readFileSync(path.join(repository.root, '.pecot/claude.jsonl'), 'utf8')
    .split('\n')
    .filter(line => line !== '')
    .map((line) => {
      const parsed: unknown = JSON.parse(line)
      return Array.isArray(parsed) ? parsed.map(String) : []
    })
}

function optionValue(arguments_: readonly string[], name: string): string | undefined {
  const index = arguments_.indexOf(name)
  return index === -1 ? undefined : arguments_[index + 1]
}

function recordText(repository: TemporaryRepository, file: string): string {
  return readFileSync(path.join(repository.root, file), 'utf8')
}

describe('testEval', () => {
  it('再実行の対象のケースだけを claude plugin eval で実行して記録する', async () => {
    await explains('eval の実行のテストです。記録の無いケースと変わっていないケースがある場合に、記録の無いケースだけをケースの閾値で実行し、その記録を書くことを確認します。')
    const repository = givenStepSync('記録の無いケースと、読み込まれたファイルが変わっていないケースがあり、偽の claude がある', () => repositoryWithFakeClaude())
    const before = givenStepSync('変わっていないケースの記録を控える', () => unchangedRecord(repository, W_PR, W_PR_RECORD))
    const code = whenStepSync('pecot-workflow の test-eval を実行する', () => testEval(['--project', 'pecot-workflow'], repository.root))
    thenStepSync('記録の無いケースの記録ができ、もう 1 つの記録は変わらない', () => {
      expect(code).toBe(0)
      expect(readJson(repository, W_READY_RECORD)).toMatchObject({ scenario: W_READY, result: 'passed', executed_at: STARTED_AT })
      expect(recordText(repository, W_PR_RECORD)).toBe(before)
    })
    thenStepSync('偽の claude の記録に、そのケースの --case と --threshold がある', () => {
      const calls = claudeCalls(repository)
      expect(calls).toHaveLength(1)
      const [call = []] = calls
      expect(call.slice(0, 2)).toEqual(['plugin', 'eval'])
      expect(optionValue(call, '--case')).toBe('w-ready-plans-next-subtask')
      expect(optionValue(call, '--threshold')).toBe('0.67')
    })
  })

  it('リリースの前の実行では、記録に関わらず全件を実行して記録する', async () => {
    await explains('eval の実行のテストです。`--release` を付けた場合に、読み込まれたファイルが変わっていないケースも含めて全件を実行し、記録を新しい実行の値に書き換えることを確認します。')
    const repository = givenStepSync('記録があり、読み込まれたファイルが変わっていないケースが 2 つあり、偽の claude がある', () => {
      const created = repositoryWithFakeClaude()
      unchangedRecord(created, W_READY, W_READY_RECORD)
      unchangedRecord(created, W_PR, W_PR_RECORD)
      return created
    })
    const code = whenStepSync('pecot-workflow の test-eval を --release で実行する', () => testEval(['--project', 'pecot-workflow', '--release'], repository.root))
    thenStepSync('2 つのケースの記録が新しい実行の値に変わる', () => {
      expect(code).toBe(0)
      expect(claudeCalls(repository).map(call => optionValue(call, '--case'))).toEqual(['w-pr-writes-title-and-body', 'w-ready-plans-next-subtask'])
      expect([readJson(repository, W_PR_RECORD), readJson(repository, W_READY_RECORD)]).toMatchObject([
        { scenario: W_PR, executed_at: STARTED_AT, eval: { previous_pass_rate: 1 } },
        { scenario: W_READY, executed_at: STARTED_AT, eval: { previous_pass_rate: 1 } },
      ])
    })
  })
})
