// `@system` の Scenario で、git・jq・gh の代わりに使うテストダブル。`@system-integration` の Scenario は実物を使う
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリ配下のみ */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Before, type World } from '@cucumber/cucumber'

import { installFakeExecutable, installFakeGh, shellQuote } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { installFakeGit, repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { FakeGit } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

const JQ = path.resolve(import.meta.dirname, '../doubles/jq.mjs')

export interface Doubles {
  readonly root: string
  readonly bin: string
  readonly git: FakeGit
}

const SYSTEM = new WeakSet<World>()
const DOUBLES = new WeakMap<World, Doubles>()

Before({ tags: '@system and not @eval' }, function (this: World) {
  SYSTEM.add(this)
})

export function hasDoubles(world: World): boolean {
  return SYSTEM.has(world)
}

const COMPONENT_INTEGRATION = new WeakSet<World>()

Before({ tags: '@component-integration' }, function (this: World) {
  COMPONENT_INTEGRATION.add(this)
})

/**
`@component-integration` の Scenario か。同じプロセスのサーバを呼び出す
*/
export function isComponentIntegration(world: World): boolean {
  return COMPONENT_INTEGRATION.has(world)
}

function jqProblems(doubles: Doubles): string {
  return path.join(doubles.bin, 'jq.problems')
}

export function doublesOf(world: World): Doubles {
  const found = DOUBLES.get(world)
  if (found !== undefined) return found
  const prefix = path.join(tmpdir(), 'pecot-doubles-')
  const root = realpathSync(mkdtempSync(prefix))
  const bin = path.join(root, 'stub')
  mkdirSync(bin)
  const created: Doubles = { root, bin, git: installFakeGit(bin) }
  installFakeGh(bin)
  installFakeExecutable(bin, 'jq', `exec ${[process.execPath, JQ, jqProblems(created)].map(part => shellQuote(part)).join(' ')} "$@"\n`)
  DOUBLES.set(world, created)
  return created
}

const TREE = '6'.repeat(40)

/**
git のテストダブルが作成する、一時的なブランチの commit
*/
export const PUSHED = '7'.repeat(40)

/**
作業リポのファイルだけを含む一時的なブランチを push する git の応答。push の前に止まることがあるツールでは、isOptional を true にする
*/
export function respondToPush(world: World, repositoryDirectory: string, operation: 'pr-attach' | 'markdown-render', names: readonly string[], isOptional = false): void {
  const prefix = operation === 'pr-attach' ? 'pecot-attach' : 'pecot-render'
  const outputs = new Map([
    ['write-tree', `${TREE}\n`],
    [`commit-tree ${TREE} -m ${operation} <ID> [skip ci]`, `${PUSHED}\n`],
    [`push origin ${PUSHED}:refs/heads/${prefix}/<ID>`, ''],
    [`update-ref -d refs/remotes/origin/${prefix}/<ID>`, ''],
  ])
  for (const [index, name] of names.entries()) {
    const blob = String(index + 1).repeat(40)
    outputs.set(`hash-object -w --no-filters -- ${path.join(repositoryDirectory, name)}`, `${blob}\n`)
    outputs.set(`update-index --add --cacheinfo 100644,${blob},${name}`, '')
  }
  doublesOf(world).git.respond(repositoryDirectory, {
    'rev-parse --absolute-git-dir': { stdout: `${path.join(repositoryDirectory, '.git')}\n`, isOptional: true },
    ...Object.fromEntries(Array.from(outputs, ([line, stdout]) => [line, { stdout, isOptional }])),
  })
}

/**
origin が git@<host>:acme/demo.git の作業リポを、git のテストダブルで用意する
*/
export function createDoubleSandbox(world: World, host: string): Sandbox {
  const { root, bin, git } = doublesOf(world)
  const sandbox: Sandbox = { root, repositoryDirectory: path.join(root, 'demo'), dataDirectory: path.join(root, 'data'), stubDir: bin }
  for (const directory of [path.join(sandbox.repositoryDirectory, '.git'), sandbox.dataDirectory, path.join(root, 'home'), path.join(root, 'tmp')]) mkdirSync(directory, { recursive: true })
  git.respond(sandbox.repositoryDirectory, repositoryReads(sandbox.repositoryDirectory, { remotes: { origin: `git@${host}:acme/demo.git` } }))
  return sandbox
}

// 想定していない呼び出しは製品が失敗として受け流すことがあるので、Scenario の最後に記録を確かめる
After(function (this: World) {
  const doubles = DOUBLES.get(this)
  if (doubles === undefined) return
  const file = jqProblems(doubles)
  const filters = existsSync(file) ? readFileSync(file, 'utf8') : ''
  const problems = [...doubles.git.problems(), ...filters.split('\n').filter(line => line !== '').map(line => `jq の応答の無いフィルター: ${line}`)]
  this.attach(doubles.git.calls().map(call => `${call.directory} $ git ${call.arguments.join(' ')}`).join('\n'), { mediaType: 'text/plain', fileName: 'git の呼び出し' })
  rmSync(doubles.root, { recursive: true, force: true })
  assert.deepEqual(problems, [])
})
