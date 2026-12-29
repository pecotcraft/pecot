/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World と SDK の型は mutable */
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { After, type World } from '@cucumber/cucumber'
import { Client } from '@modelcontextprotocol/client'
import type { ClientOptions } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { z } from 'zod'

import type { CommitSetup } from '../../../cli/tests/parity/scenario.js'
import { baseEnvironment, createSandbox, destroySandbox, writeFiles } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { createDoubleSandbox, hasDoubles } from './doubles.js'

export const BRANCH = 'feat/demo/12'
const HOST = 'github.com'
const BUILT_SERVER = fileURLToPath(new URL('../../../cli/dist/main.js', import.meta.url))

const RESULT = z.looseObject({ isError: z.boolean().optional(), structuredContent: z.record(z.string(), z.unknown()).optional() })
export type Result = z.infer<typeof RESULT>

interface Cleanup {
  readonly sandboxes: Sandbox[]
  readonly closers: (() => Promise<void> | void)[]
}

const CLEANUPS = new WeakMap<World, Cleanup>()

export function cleanupOf(world: World): Cleanup {
  const found = CLEANUPS.get(world)
  if (found !== undefined) return found
  const created: Cleanup = { sandboxes: [], closers: [] }
  CLEANUPS.set(world, created)
  return created
}

export interface RepositorySetup {
  readonly branch?: string
  readonly branches?: readonly Readonly<{ name: string, commits: readonly CommitSetup[] }>[]
}

// origin が git@github.com:acme/demo.git の作業リポと、その実体の bare リポを作る。
export function createRepository(world: World, setup: RepositorySetup = {}): Sandbox {
  if (hasDoubles(world)) return createDoubleSandbox(world, HOST)
  const sandbox = createSandbox({
    id: 'features',
    tool: '',
    arguments: {},
    setup: {
      repo: { owner: 'acme', name: 'demo', host: HOST, branch: setup.branch ?? 'main', commits: [], branches: [...setup.branches ?? []], tags: [], files: {} },
      cwd: '.',
      data: {},
      env: {},
      ghToken: undefined,
    },
  })
  cleanupOf(world).sandboxes.push(sandbox)
  return sandbox
}

export function git(sandbox: Sandbox, arguments_: readonly string[], cwd = sandbox.repositoryDirectory, environment: Readonly<Record<string, string>> = {}): string {
  return execFileSync('git', [...arguments_], { cwd, env: { ...baseEnvironment(sandbox), ...environment }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export function writeProjectConfig(sandbox: Sandbox): void {
  const name = 'github.com_acme_1.json'
  const config = {
    host: HOST,
    owner: 'acme',
    project: {
      number: 1,
      id: 'PVT_1',
      board_url: 'https://github.com/users/acme/projects/1',
      fields: { workflow: { id: 'PVTSSF_workflow', options: { backlog: 'o1', pending: 'o2', ready: 'o3', active: 'o4', in_review: 'o5', archived: 'o6' } } },
    },
    repositories: [{ owner: 'acme', name: 'demo', develop_branch: 'main' }],
  }
  writeFiles(sandbox.repositoryDirectory, {
    [`.pecot/config/projects/${name}`]: `${JSON.stringify(config, undefined, 2)}\n`,
    '.pecot/config/projects/.active': `${name}\n`,
  })
}

export interface Connection {
  readonly client: Client
  readonly transport: StdioClientTransport
}

// Cucumber の worker は process.chdir() を使えないので子プロセスで動かす。CLAUDE_PROJECT_DIR は worktree でもメインの作業リポのまま
export async function connect(world: World, sandbox: Sandbox, cwd: string, options: ClientOptions = {}): Promise<Connection> {
  const client = new Client({ name: 'test-client', version: '0.0.0' }, options)
  const transport = new StdioClientTransport({ command: process.execPath, args: [BUILT_SERVER], env: baseEnvironment(sandbox), cwd, stderr: 'inherit' })
  cleanupOf(world).closers.push(async () => {
    await client.close()
  })
  await client.connect(transport)
  return { client, transport }
}

export async function callTool(world: World, client: Client, name: string, arguments_: Record<string, unknown>): Promise<Result> {
  const raw = await client.callTool({ name, arguments: arguments_ })
  world.attach(JSON.stringify(raw, undefined, 2), { mediaType: 'application/json', fileName: `${name} の結果` })
  return RESULT.parse(raw)
}

// pull_request_read（get）の結果と依存の読み取り。PR #21 はマージ済みで、待つ Issue と子 PR は無い
export function mergedReads(): Record<string, unknown> {
  const end = (reference: string): Record<string, unknown> => ({ ref: reference, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/demo' } })
  return {
    pull_request: { number: 21, title: 'PR 21', body: 'Closes #12\n', state: 'closed', draft: false, merged: true, html_url: 'https://github.com/acme/demo/pull/21', head: end(BRANCH), base: end('main') },
    blocking: [{ issue: 'acme/demo/12', result: { issues: [] } }],
    children: [],
  }
}

After(async function (this: World) {
  const { closers, sandboxes } = cleanupOf(this)
  for (const close of closers.toReversed()) await close()
  for (const sandbox of sandboxes) destroySandbox(sandbox)
})
