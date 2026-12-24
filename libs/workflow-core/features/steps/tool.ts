import assert from 'node:assert/strict'

import { z } from 'zod'

import {
  abortRebase,
  activeIssueOf,
  conflictedFiles,
  continueRebase,
  fetchRemote,
  hasSameTree,
  mergeBase,
  pushWithLease,
  rebaseOnto,
  remoteBranchHead,
  remoteOnlyChanges,
  resetHardTo,
  resolveCommit,
} from '../../src/infra/git.js'
import { projectRoot } from '../../src/infra/paths.js'
import { sha } from './git.js'
import { snapshot } from './stack.js'
import { outcomeOf } from './world.js'
import type { CoreWorld, Outcome } from './world.js'

const cwd = z.string()
const text = z.string()

function handler<Schema extends z.ZodType>(schema: Schema, run: (input: z.output<Schema>) => unknown): (input: unknown) => unknown {
  return input => run(schema.parse(input))
}

// ツールが呼び出す libs/workflow-core の関数。When の doc string の 1 行が、1 回の呼び出しになる
const HANDLERS = {
  rebaseOnto: handler(z.strictObject({ cwd, newBase: text, oldBase: text }), input => rebaseOnto(input.cwd, input.newBase, input.oldBase)),
  continueRebase: handler(z.strictObject({ cwd }), input => continueRebase(input.cwd)),
  abortRebase: handler(z.strictObject({ cwd }), (input) => {
    abortRebase(input.cwd)
  }),
  conflictedFiles: handler(z.strictObject({ cwd }), input => conflictedFiles(input.cwd)),
  hasSameTree: handler(z.strictObject({ cwd, a: text, b: text }), input => hasSameTree(input.cwd, input.a, input.b)),
  resetHardTo: handler(z.strictObject({ cwd, reference: text }), (input) => {
    resetHardTo(input.cwd, input.reference)
  }),
  remoteOnlyChanges: handler(z.strictObject({ cwd, local: text, remoteBranch: text, excluded: z.array(text) }), input => remoteOnlyChanges(input.cwd, input.local, input.remoteBranch, input.excluded)),
  pushWithLease: handler(z.strictObject({ cwd, remote: text, branch: text, expectedSha: text, timeoutMilliseconds: z.number().optional() }), async input => await pushWithLease(input.cwd, input.remote, input.branch, input.expectedSha, { timeoutMilliseconds: input.timeoutMilliseconds })),
  remoteBranchHead: handler(z.strictObject({ cwd, remote: text, branch: text }), async input => await remoteBranchHead(input.cwd, input.remote, input.branch)),
  fetchRemote: handler(z.strictObject({ cwd, remote: text }), async input => await fetchRemote(input.cwd, input.remote)),
  resolveCommit: handler(z.strictObject({ cwd, reference: text }), input => resolveCommit(input.cwd, input.reference)),
  mergeBase: handler(z.strictObject({ cwd, a: text, b: text }), input => mergeBase(input.cwd, input.a, input.b)),
  activeIssueOf: handler(z.strictObject({ directory: text }), input => activeIssueOf(input.directory)),
  projectRoot: handler(z.strictObject({ cwd }), input => projectRoot({ cwd: input.cwd })),
}
const FUNCTIONS = new Map(Object.entries(HANDLERS))

function variablesOf(world: CoreWorld, directory: string | undefined): ReadonlyMap<string, string> {
  if (directory !== undefined) return new Map([['DIRECTORY', directory]])
  const { upper, origin, recordedBase } = world.stack
  return new Map([['UPPER', upper], ['RECORDED_BASE', recordedBase], ['REMOTE_UPPER', sha(origin, 'refs/heads/upper')]])
}

async function callLine(line: string, variables: ReadonlyMap<string, string>): Promise<Outcome> {
  const [name = ''] = line.split(' ', 1)
  const call = FUNCTIONS.get(name)
  assert.ok(call, `doc string の関数が一覧に無い: ${name}`)
  const input: unknown = JSON.parse(line.slice(name.length).replaceAll(/\$([A-Z_]+)/g, (whole, key: string) => variables.get(key) ?? whole))
  return await outcomeOf(() => call(input))
}

/**
doc string の呼び出しを、作業ディレクトリごとに順に実行する
*/
export async function callTool(world: CoreWorld, documentString: string): Promise<void> {
  if (world.currentStack !== undefined) world.before ??= snapshot(world.currentStack)
  const directories = world.directories.length === 0 ? [undefined] : world.directories
  const outcomes: Outcome[] = []
  world.startedAt = Date.now()
  for (const directory of directories) {
    const variables = variablesOf(world, directory)
    for (const line of documentString.split('\n')) outcomes.push(await callLine(line, variables))
  }
  world.elapsed = Date.now() - world.startedAt
  world.outcomes = outcomes
}

export function resultOf(world: CoreWorld, index = 0): unknown {
  const outcome = world.outcomes.at(index)
  assert.ok(outcome, 'When の step が実行されていない')
  if ('error' in outcome) throw outcome.error
  return outcome.value
}

export function errorOf(world: CoreWorld): unknown {
  const [outcome] = world.outcomes
  assert.ok(outcome, 'When の step が実行されていない')
  assert.ok('error' in outcome, 'エラーが発生しなかった')
  return outcome.error
}
