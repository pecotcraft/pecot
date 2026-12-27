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
import { judgeBoard, SYNCED_COLUMNS } from '../../src/commands-shared/board-judgment.js'
import { collectClosingIssueNumbers } from '../../src/commands-shared/session-finish-remote.js'
import { parseProjectConfig } from '../../src/domain/config.js'
import type { BoardItem } from '../../src/domain/format.js'
import { extractClosingIssueNumbers } from '../../src/domain/pull-request.js'
import { splitOwnerRepository } from '../../src/domain/repository-resolver.js'
import { loadConfig } from '../../src/infra/config-store.js'
import { resolveApiUrlOverride } from '../../src/infra/github/client.js'
import { projectRoot } from '../../src/infra/paths.js'
import { clientOf } from './github.js'
import { sha } from './git.js'
import { snapshot } from './stack.js'
import { outcomeOf } from './world.js'
import type { CoreWorld, Outcome } from './world.js'

const cwd = z.string()
const text = z.string()

function handler<Schema extends z.ZodType>(schema: Schema, run: (input: z.output<Schema>, world: CoreWorld) => unknown): (input: unknown, world: CoreWorld) => unknown {
  return (input, world) => run(schema.parse(input), world)
}

const CONFIG = parseProjectConfig({
  host: 'github.com',
  owner: 'acme',
  project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'PVTSSF_workflow', options: { ready: 'o3', blocked: 'ob' } } } },
  repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }],
})

function repositoryOf(fullName: string): { readonly owner: string, readonly repository: string } {
  const split = splitOwnerRepository(fullName)
  assert.ok(split, `リポジトリの名前が owner/repo の形式でない: ${fullName}`)
  return split
}

// ボードの Ready の列のカード。board-sync の action が判定する Issue と同じ形にする
function boardItems(world: CoreWorld, issues: readonly number[]): readonly BoardItem[] {
  return issues.map(number => ({
    workflow: 'Ready',
    title: world.github.issue(number).title ?? `課題${String(number)}`,
    content: { number, repository: 'acme/demo', url: `https://github.com/acme/demo/issues/${String(number)}` },
  }))
}

// どの Issue も個別に読み取る
function readEvery(): 'skip' | undefined {
  return undefined
}

async function judgeIssues(world: CoreWorld, issues: readonly number[]): Promise<unknown> {
  const items = boardItems(world, issues)
  return await judgeBoard(clientOf(world), CONFIG, items, new Map(), { columns: SYNCED_COLUMNS, withoutRead: readEvery })
}

const issuesInput = z.strictObject({ issues: z.array(z.number()) })
const repositoryInput = z.strictObject({ owner: text, repository: text })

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
  judgeBoard: handler(issuesInput, async (input, world) => await judgeIssues(world, input.issues)),
  extractClosingIssueNumbers: handler(z.strictObject({ repository: text }), (input, world) => extractClosingIssueNumbers(world.pullRequest.body, repositoryOf(input.repository))),
  collectClosingIssueNumbers: handler(z.strictObject({ repository: text }), (input, world) => {
    const { body, head, base } = world.pullRequest
    return collectClosingIssueNumbers({ state: 'MERGED', body, head_ref: head, base_ref: base, is_draft: false, closing_issues: [], default_branch: 'main' }, repositoryOf(input.repository))
  }),
  loadConfig: handler(z.strictObject({ file: text }), input => loadConfig(input.file)),
  getBranchSha: handler(repositoryInput.extend({ branch: text, timeoutMilliseconds: z.number().optional() }), async (input, world) => await clientOf(world, input.timeoutMilliseconds).getBranchSha(input.owner, input.repository, input.branch)),
  listOpenDependabotAlerts: handler(repositoryInput, async (input, world) => await clientOf(world).listOpenDependabotAlerts(input.owner, input.repository)),
  getIssuePrerequisites: handler(repositoryInput.extend({ number: z.number() }), async (input, world) => await clientOf(world).getIssuePrerequisites(input.owner, input.repository, input.number, 'PVT_1', { columnFieldId: 'PVTSSF_workflow', labelFieldName: 'Status' })),
  resolveApiUrlOverride: handler(z.strictObject({}), () => resolveApiUrlOverride()),
}
const FUNCTIONS = new Map(Object.entries(HANDLERS))

function variablesOf(world: CoreWorld, directory: string | undefined): ReadonlyMap<string, string> {
  if (directory !== undefined) return new Map([['DIRECTORY', directory]])
  if (world.currentStack === undefined) return new Map([['CONFIG_FILE', world.configFile]])
  const { upper, origin, recordedBase } = world.stack
  return new Map([['UPPER', upper], ['RECORDED_BASE', recordedBase], ['REMOTE_UPPER', sha(origin, 'refs/heads/upper')]])
}

async function callLine(world: CoreWorld, line: string, variables: ReadonlyMap<string, string>): Promise<Outcome> {
  const [name = ''] = line.split(' ', 1)
  const call = FUNCTIONS.get(name)
  assert.ok(call, `doc string の関数が一覧に無い: ${name}`)
  const input: unknown = JSON.parse(line.slice(name.length).replaceAll(/\$([A-Z_]+)/g, (whole, key: string) => variables.get(key) ?? whole))
  return await outcomeOf(() => call(input, world))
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
    for (const line of documentString.split('\n')) outcomes.push(await callLine(world, line, variables))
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
