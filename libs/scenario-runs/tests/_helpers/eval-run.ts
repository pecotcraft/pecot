/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは tests/fixtures、書くのは一時ディレクトリの下だけ */
import { chmodSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { onTestFinished, vi } from 'vitest'

import { temporaryRepository } from './repository.js'
import type { TemporaryRepository } from './repository.js'

export const PLUGIN = 'plugins/pecot-workflow'
export const EVALS = `${PLUGIN}/cli/tests/evals`
export const W_READY = `${EVALS}/w-ready-plans-next-subtask`
export const W_PR = `${EVALS}/w-pr-writes-title-and-body`
export const W_READY_RECORD = `${EVALS}/runs/w-ready-plans-next-subtask.json`
export const W_PR_RECORD = `${EVALS}/runs/w-pr-writes-title-and-body.json`
const FIXTURES = path.join(import.meta.dirname, '..', 'fixtures', 'eval')
export const TRACE = '.pecot/trace.jsonl'

// eval のケースの記録が読むリポのファイル。trace の Read・Skill と、常に記録するファイルに当たるもの
export const REPOSITORY_FILES: Readonly<Record<string, string>> = {
  [`${PLUGIN}/.claude-plugin/plugin.json`]: '{"name":"pecot-w"}\n',
  [`${PLUGIN}/skills/w-ready/SKILL.md`]: '# w-ready\n',
  [`${PLUGIN}/skills/w-ready/references/gap.md`]: '# GAP\n',
  [`${PLUGIN}/skills/w-help/SKILL.md`]: '# w-help\n',
  [`${PLUGIN}/skills/w-help/references/github-write.md`]: '# github-write\n',
  [`${PLUGIN}/skills/w-help/references/ask-user.md`]: '# ask-user\n',
  [`${PLUGIN}/cli/src/main.ts`]: 'export {}\n',
  [`${PLUGIN}/cli/templates/issue/task.md`]: '## Goal\n',
  [`${W_READY}/prompt.md`]: '#10 の Epic の次のサブタスクを 1 件作ってください\n',
  [`${W_READY}/graders/plans-second-gap.md`]: '---\ntype: llm\n---\n\nPASS\n',
  [`${W_PR}/prompt.md`]: 'PR を作ってください\n',
  [`${W_PR}/graders/title-and-closes.md`]: '---\ntype: regex\n---\n',
  [`${EVALS}/mocks/github/issue_read.md`]: '{}\n',
  [`${EVALS}/scaffold/common.sh`]: 'set -euo pipefail\n',
  [`${EVALS}/thresholds.json`]: '{\n  "w-ready-plans-next-subtask": 0.67,\n  "w-pr-writes-title-and-body": 0.67\n}\n',
  'libs/scenario-runs/src/test-eval.ts': 'export {}\n',
  'libs/scenario-runs/bin/test-eval.mjs': 'export {}\n',
  'libs/scenario-runs/src/infra/copy-plugin.ts': 'export {}\n',
  'libs/scenario-runs/src/infra/run-claude.ts': 'export {}\n',
  'libs/scenario-runs/src/cucumber/world.ts': 'export {}\n',
  'README.md': 'x\n',
}

// nx show project と nx show target inputs に答える偽の pnpm
const FAKE_PNPM = `#!/usr/bin/env node
const inputs = process.argv.includes('inputs')
process.stdout.write(JSON.stringify(inputs ? { files: ['${PLUGIN}/cli/src/main.ts'] } : { targets: { 'build-cli': {} } }))
`

type JsonObject = Record<string, unknown>

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function objectOf(value: unknown, what: string): JsonObject {
  if (!isObject(value)) throw new TypeError(`fixture に ${what} がありません`)
  return value
}

function firstCase(output: unknown): JsonObject {
  const cases = objectOf(output, '出力')['cases']
  return objectOf(Array.isArray(cases) ? cases.at(0) : undefined, 'cases[0]')
}

/**
fixture の出力の、ケースの score を置き換える
*/
export function setScore(output: unknown, score: number): void {
  objectOf(firstCase(output)['aggregates'], 'aggregates')['score'] = score
}

export function fixtureText(name: string): string {
  return readFileSync(path.join(FIXTURES, name), 'utf8')
}

export function fixtureJson(name: string): unknown {
  return JSON.parse(fixtureText(name))
}

/**
eval のケースと、偽の pnpm を置いたリポ。テストの後に消す
*/
export function evalRepository(): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
    vi.unstubAllEnvs()
  })
  for (const [file, content] of Object.entries(REPOSITORY_FILES)) repository.write(file, content)
  repository.write('.gitignore', '.pecot/\n.bin/\n')
  repository.write('.bin/pnpm', FAKE_PNPM)
  chmodSync(path.join(repository.root, '.bin/pnpm'), 0o755)
  repository.commit('initial')
  vi.stubEnv('PATH', `${path.join(repository.root, '.bin')}${path.delimiter}${process.env['PATH'] ?? ''}`)
  return repository
}

/**
fixture の trace を、リポの .pecot/trace.jsonl に置く。プラグインの写しのパスは fixture のまま
*/
export function writeTrace(repository: TemporaryRepository): string {
  repository.write(TRACE, fixtureText('w-ready-trace.jsonl'))
  return path.join(repository.root, TRACE)
}

/**
fixture の出力の、プラグインを読み込む実行の tracePath を traces に替えた JSON
*/
export function outputWithTraces(name: string, traces: readonly string[]): unknown {
  const output = fixtureJson(name)
  const runs = objectOf(firstCase(output)['arms'], 'arms')['with']
  if (!Array.isArray(runs)) throw new TypeError('fixture に arms.with がありません')
  for (const [index, trace] of traces.entries()) objectOf(runs.at(index), `arms.with[${String(index)}]`)['tracePath'] = trace
  return output
}

export function writeOutput(repository: TemporaryRepository, output: unknown, file = '.pecot/eval.json'): string {
  repository.write(file, `${JSON.stringify(output, undefined, 2)}\n`)
  return path.join(repository.root, file)
}

export function readJson(repository: TemporaryRepository, file: string): unknown {
  return JSON.parse(readFileSync(path.join(repository.root, file), 'utf8'))
}

export function headBlob(repository: TemporaryRepository, file: string): string {
  return repository.git('rev-parse', `HEAD:${file}`).trim()
}
