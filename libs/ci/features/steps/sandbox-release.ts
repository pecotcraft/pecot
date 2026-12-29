/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の一時ディレクトリ */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as sleep } from 'node:timers/promises'

import { Before } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { sandboxTokenSource } from '../../../scenario-runs/src/infra/sandbox-token.ts'
import { isRecord, stateOf } from './mcp-release-repository.ts'
import { requestGithub, sandboxSlug } from './sandbox-github.ts'

const WORKFLOW = 'publish-npm.yml'
const MAX_BUFFER = 64 * 1024 * 1024
const POLL_MS = 5000
const WAIT_MS = 180_000

interface SandboxRelease {
  // 作成した Release の ID。Release が無い Scenario では undefined
  releaseId: number | undefined
  // When の前からある publish-npm.yml の実行の ID。同じ名前のタグを、複数の Scenario が使用する
  readonly runsBefore: ReadonlySet<number>
}

const releases = new WeakMap<World, SandboxRelease>()

// CI が GH_TOKEN で渡すトークンは 1 時間で失効するので、App の鍵があれば作成し直す
const tokenSource = sandboxTokenSource({ clientId: process.env['PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID'], privateKey: process.env['PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY'] })

// GitHub の実物を使用する Scenario では、gh のテストダブルを削除し、origin をテスト環境のリポにする
Before({ tags: '@github' }, function (this: World) {
  const renewed = tokenSource()
  if (renewed !== undefined) process.env['GH_TOKEN'] = renewed
  const state = stateOf(this)
  rmSync(path.join(state.root, 'bin/gh'))
  state.originSlug = sandboxSlug()
  state.isGithubReal = true
})

function gh(arguments_: readonly string[]): { readonly status: number | null, readonly stdout: Buffer, readonly stderr: string } {
  const done = spawnSync('gh', arguments_, { maxBuffer: MAX_BUFFER })
  if (done.error !== undefined) throw done.error
  return { status: done.status, stdout: done.stdout, stderr: done.stderr.toString('utf8') }
}

function recordsOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.filter(entry => isRecord(entry)) : []
}

function numberOf(value: unknown): number {
  assert.ok(typeof value === 'number', JSON.stringify(value))
  return value
}

function releaseOf(world: World): SandboxRelease {
  const release = releases.get(world)
  if (release === undefined) throw new Error('テスト環境のリポに、リリースのタグが作成されていない')
  return release
}

function runsOf(world: World, tag: string): readonly Readonly<Record<string, unknown>>[] {
  const listed = requestGithub(`actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=100`)
  assert.ok(isRecord(listed), `${stateOf(world).originSlug} に ${WORKFLOW} が無い`)
  return recordsOf(listed['workflow_runs']).filter(run => run['head_branch'] === tag)
}

// リポを作成した直後は、ワークフローがまだ登録されていないことがある
async function waitForWorkflow(world: World): Promise<void> {
  const deadline = Date.now() + WAIT_MS
  for (;;) {
    const workflow = requestGithub(`actions/workflows/${WORKFLOW}`)
    if (isRecord(workflow) && workflow['state'] === 'active') return
    if (Date.now() > deadline) throw new Error(`${stateOf(world).originSlug} の main に ${WORKFLOW} が無い。CI の一時的なリポで実行する`)
    await sleep(POLL_MS)
  }
}

// テスト環境のリポの main の先頭に、タグを作成する。Scenario の終了時に、Release とタグを削除する
export async function createSandboxTag(world: World, tag: string): Promise<void> {
  await waitForWorkflow(world)
  const main = requestGithub('git/ref/heads/main')
  assert.ok(isRecord(main) && isRecord(main['object']))
  const created = requestGithub('git/refs', 'POST', { ref: `refs/tags/${tag}`, sha: main['object']['sha'] })
  assert.ok(isRecord(created), `${stateOf(world).originSlug} にタグを作成できない`)
  const release: SandboxRelease = { releaseId: undefined, runsBefore: new Set(runsOf(world, tag).map(run => numberOf(run['id']))) }
  releases.set(world, release)
  stateOf(world).cleanups.push(async () => {
    if (release.releaseId !== undefined) requestGithub(`releases/${String(release.releaseId)}`, 'DELETE')
    requestGithub(`git/refs/tags/${tag}`, 'DELETE')
    await Promise.resolve()
  })
}

export async function createSandboxRelease(world: World, tag: string): Promise<void> {
  await createSandboxTag(world, tag)
  const created = requestGithub('releases', 'POST', { tag_name: tag, name: tag })
  assert.ok(isRecord(created), `${stateOf(world).originSlug} に Release を作成できない`)
  releaseOf(world).releaseId = numberOf(created['id'])
}

export function uploadSandboxAsset(world: World, name: string, content: Buffer): void {
  const file = path.join(stateOf(world).root, 'asset-before')
  writeFileSync(file, content)
  const url = `https://uploads.github.com/repos/${stateOf(world).originSlug}/releases/${String(releaseOf(world).releaseId)}/assets?name=${name}`
  const { status, stderr } = gh(['api', url, '--method', 'POST', '--header', 'Content-Type: application/octet-stream', '--input', file])
  assert.equal(status, 0, stderr)
}

// Release の添付ファイルの内容を、名前ごとに返す
export function sandboxAssets(world: World): ReadonlyMap<string, Buffer> {
  const { releaseId } = releaseOf(world)
  if (releaseId === undefined) return new Map()
  const assets = recordsOf(requestGithub(`releases/${String(releaseId)}/assets`))
  return new Map(assets.map((asset) => {
    assert.equal(asset['state'], 'uploaded')
    const { status, stdout, stderr } = gh(['api', `repos/${stateOf(world).originSlug}/releases/assets/${String(numberOf(asset['id']))}`, '--header', 'Accept: application/octet-stream'])
    assert.equal(status, 0, stderr)
    return [String(asset['name']), stdout]
  }))
}

// タグの Release が GitHub に無いことを確認する
export function assertNoSandboxRelease(tag: string): void {
  assert.equal(requestGithub(`releases/tags/${tag}`), undefined)
}

function newRuns(world: World, tag: string): readonly Readonly<Record<string, unknown>>[] {
  const { runsBefore } = releaseOf(world)
  return runsOf(world, tag).filter(run => !runsBefore.has(numberOf(run['id'])))
}

// 実行の表示名は、テスト環境の publish-npm.yml が、受け取った tag の入力から作成する
export async function assertSandboxWorkflowStarted(world: World, tag: string): Promise<void> {
  const deadline = Date.now() + WAIT_MS
  let runs = newRuns(world, tag)
  while (runs.length === 0 && Date.now() < deadline) {
    await sleep(POLL_MS)
    runs = newRuns(world, tag)
  }
  assert.deepEqual(runs.map(run => run['display_title']), [`publish-npm ${tag}`])
}

export function assertNothingPublishedToSandbox(world: World, tag: string): void {
  assert.deepEqual(sandboxAssets(world).keys().toArray(), [])
  assert.deepEqual(newRuns(world, tag).map(run => run['html_url']), [])
}
