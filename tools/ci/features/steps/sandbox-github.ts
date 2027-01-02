// テスト環境のリポの GitHub を、gh の実物で読み書きする処理
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

import { After } from '@cucumber/cucumber'

import { retryGitRemote } from '../../../scenario-runs/src/infra/git-remote.ts'
import { githubRequests } from '../../../scenario-runs/src/infra/github-requests.ts'
import { sandboxRepositoryName, sandboxTarget } from '../../../scenario-runs/src/infra/sandbox-target.ts'
import { organizationToken, sandboxTokenSource } from '../../../scenario-runs/src/infra/sandbox-token.ts'
import type { TokenPermissions } from '../../../scenario-runs/src/infra/sandbox-token.ts'

import type { CiWorld } from './world.ts'
import { list, record, text } from './world.ts'

const OWNER = 'pecotcraft'
const TEMPORARY_PREFIX = 'pecot-ci-tmp-'
const CREDENTIAL_HELPER = 'credential.https://github.com.helper=!gh auth git-credential'
const POLL_MS = 5000
const RUN_WAIT_MS = 600_000

export const github = githubRequests()

const cleanups = new WeakMap<CiWorld, (() => void)[]>()

export function sandboxSlug(): string {
  return `${OWNER}/${sandboxRepositoryName()}`
}

function appKey(): { readonly clientId: string | undefined, readonly privateKey: string | undefined } {
  return { clientId: process.env['PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID'], privateKey: process.env['PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY'] }
}

// テスト環境のリポだけに使用できる、権限を限定したトークンを作成する
export function limitedToken(permissions: TokenPermissions): string {
  const issued = sandboxTokenSource(appKey(), { permissions })()
  if (issued === undefined) throw new Error('App pecot-ci-sandbox-writer の鍵がありません')
  return issued
}

// REST API を呼び出す。404 のときは undefined を返す
export function requestGithub(endpoint: string, method = 'GET', body?: Readonly<Record<string, unknown>>): unknown {
  return github.request(`repos/${sandboxSlug()}/${endpoint}`, method, body)
}

// テスト環境のリポの管理者を 1 人返す。1 つのリポに限定したトークンでは一覧が空になるので、限定しないトークンで読む
export function sandboxAdministrator(): string {
  const { clientId, privateKey } = appKey()
  if (clientId === undefined || privateKey === undefined) throw new Error('App pecot-ci-sandbox-writer の鍵がありません')
  const reader = githubRequests({ environment: () => ({ ...process.env, GH_TOKEN: organizationToken({ clientId, privateKey }) }) })
  const [administrator] = list(reader.request(`repos/${sandboxSlug()}/collaborators?permission=admin&per_page=100`))
  return text(record(administrator)['login'])
}

export function cleanUpLater(world: CiWorld, cleanup: () => void): void {
  cleanups.set(world, [...cleanups.get(world) ?? [], cleanup])
}

After(function (this: CiWorld) {
  const pending = cleanups.get(this) ?? []
  for (const cleanup of pending.toReversed()) cleanup()
})

// CI が run ごとに作成するリポでなければ、main か決まった名前のブランチに書き込む Scenario を中止する
export function requireTemporaryRepository(): void {
  if (!sandboxRepositoryName().startsWith(TEMPORARY_PREFIX)) throw new Error(`CI の一時的なリポで実行する: ${sandboxSlug()}`)
}

// 片付けのコマンドが削除する名前で、ブランチの名前を作成する
export function sandboxBranch(name: string): string {
  return `${sandboxTarget().branchPrefix}/${name}`
}

export function branchHead(branch: string): string | undefined {
  const reference = requestGithub(`git/ref/heads/${branch}`)
  return reference === undefined ? undefined : text(record(record(reference)['object'])['sha'])
}

export function deleteBranchLater(world: CiWorld, branch: string): void {
  cleanUpLater(world, () => {
    if (branchHead(branch) !== undefined) requestGithub(`git/refs/heads/${branch}`, 'DELETE')
  })
}

// Scenario の終了時に削除するブランチを、main の先頭から作成する
export function createBranch(world: CiWorld, branch: string): void {
  requestGithub('git/refs', 'POST', { ref: `refs/heads/${branch}`, sha: branchHead('main') })
  deleteBranchLater(world, branch)
}

// ブランチにファイルを 1 つ追加し、追加した commit の SHA を返す
export function addFile(branch: string, file: string, content: string): string {
  const added = requestGithub(`contents/${file}`, 'PUT', { message: `test: add ${path.basename(file)}`, content: Buffer.from(content).toString('base64'), branch })
  return text(record(record(added)['commit'])['sha'])
}

export function fileContent(branch: string, file: string): string | undefined {
  const found = requestGithub(`contents/${file}?ref=${branch}`)
  return found === undefined ? undefined : Buffer.from(text(record(found)['content']), 'base64').toString('utf8')
}

export function cloneSandbox(directory: string): void {
  retryGitRemote(() => execFileSync('git', ['clone', '-q', '--config', CREDENTIAL_HELPER, `https://github.com/${sandboxSlug()}.git`, directory], { stdio: 'pipe' }))
}

// ブランチからファイルを 1 つ削除する
export function removeFile(branch: string, file: string): void {
  const found = requestGithub(`contents/${file}?ref=${branch}`)
  if (found !== undefined) requestGithub(`contents/${file}`, 'DELETE', { message: `test: remove ${path.basename(file)}`, sha: text(record(found)['sha']), branch })
}

// commit の push が起動したワークフローの、完了した実行を返す
export async function waitForCompletedRun(commit: string, workflow: string): Promise<Record<string, unknown>> {
  const deadline = Date.now() + RUN_WAIT_MS
  while (Date.now() < deadline) {
    const { workflow_runs: listed } = record(requestGithub(`actions/runs?head_sha=${commit}&event=push&per_page=100`))
    assert.ok(Array.isArray(listed))
    const run = listed.map(entry => record(entry)).find(entry => entry['path'] === workflow)
    if (run?.['status'] === 'completed') return run
    await sleep(POLL_MS)
  }
  throw new Error(`${workflow} の実行が完了しない: ${sandboxSlug()} ${commit}`)
}

// commit の push が起動したワークフローの、成功した実行の ID を返す
export async function waitForPushRun(commit: string, workflow: string): Promise<number> {
  const run = await waitForCompletedRun(commit, workflow)
  assert.equal(run['conclusion'], 'success', text(run['html_url']))
  return Number(run['id'])
}
