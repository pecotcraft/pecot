/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の一時ディレクトリ */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import { respondAudit, useAdvisoryRegistry } from './mcp-audit.steps.ts'
import { assetPath, createPublishRepository, failureLog, ghCalls, git, isRecord, isSystem, linkModules, publishEnvironment, resultOf, runShell, stateOf, tagHead } from './mcp-release-repository.ts'
import { createSandboxRelease } from './sandbox-release.ts'
import { createRun, expand, finishRun, isEnabled, runWorkflowJob, setEvent } from './workflow-run.ts'
import type { Step, Values, WorkflowRun } from './workflow-run.ts'
import { workflowJob } from './world.ts'
import type { CiWorld } from './world.ts'

const WORKFLOW = 'attach-mcp-tgz.yml'
const JOB = 'attach'
const CONTAINER_ROOT = '/workspaces/base/pecot'
const README = 'plugins/pecot-tools/cli/docs/mcp-dist-README.md'
const TAG = 'pecot-tools-v1.2.3'

async function createTaggedRelease(world: CiWorld, tag: string, version: string): Promise<void> {
  createPublishRepository(world, 'pecot-tools', version)
  tagHead(world, tag)
  if (isSystem(world)) respondAudit(world, { advisories: {} })
  if (stateOf(world).isGithubReal) await createSandboxRelease(world, tag)
}

// actions/checkout と同じく、ref の commit を job のディレクトリに取得する。@system の Scenario では、タグの commit のファイルが job のディレクトリにある
function checkOut(world: CiWorld, inputs: Step, cwd: string, values: Values): number {
  assert.equal(inputs['persist-credentials'], false)
  const reference = expand(String(inputs['ref']), values)
  const state = stateOf(world)
  if (isSystem(world)) return state.headTags.some(tag => reference === `refs/tags/${tag}`) ? 0 : 1
  execFileSync('git', ['clone', '--quiet', '--no-checkout', state.repository, cwd])
  execFileSync('git', ['-C', cwd, 'checkout', '--quiet', '--detach', reference])
  execFileSync('git', ['-C', cwd, 'remote', 'set-url', 'origin', `https://github.com/${state.originSlug}.git`])
  linkModules(cwd)
  return 0
}

// devcontainers/ci は、`env` に名前がある環境変数だけをコンテナに渡す
async function runInContainer(world: CiWorld, run: WorkflowRun, inputs: Step, cwd: string, environment: Readonly<Record<string, string>>): Promise<number> {
  const passed = new Set(String(inputs['env']).split('\n').map(name => name.trim()))
  const given = Object.fromEntries(Object.entries(environment).filter(([name]) => passed.has(name)))
  const registry = isSystem(world) ? {} : { PECOT_AUDIT_REGISTRY: await useAdvisoryRegistry(world) }
  const command = String(inputs['runCmd']).split(CONTAINER_ROOT).join(cwd)
  const done = await runShell(world, command, cwd, { ...publishEnvironment(world, 'pecot-tools'), ...given, ...registry })
  run.output.push(done.output)
  return done.status
}

Given(/^タグ `([^`]+)` の Release に、npm パッケージが添付されていない$/, async function (this: CiWorld, tag: string) {
  await createTaggedRelease(this, tag, '1.2.3')
})

Given(/^main に、タグ `[^`]+` より後の、pecot-tools の npm パッケージの README の変更がある$/, function (this: CiWorld) {
  appendFileSync(path.join(stateOf(this).repository, README), '\nタグの後の変更\n')
  git(this, 'commit', '--quiet', '--all', '--message', 'README の変更')
})

Given('タグ `pecot-coordinator-v1.2.3` の Release がある', async function (this: CiWorld) {
  await createTaggedRelease(this, 'pecot-coordinator-v1.2.3', '1.2.3')
})

Given(/^タグ `([^`]+)` の commit で、pecot-tools のバージョンが ([\d.]+) になっている$/, async function (this: CiWorld, tag: string, version: string) {
  await createTaggedRelease(this, tag, version)
})

When(/^開発者が `tag` に `[^`]+` を指定して `attach-mcp-tgz\.yml` を起動する$/, async function (this: CiWorld, input: string) {
  const run = createRun()
  setEvent(run, input)
  const state = stateOf(this)
  run.context.set('github.repository', state.originSlug)
  if (state.isGithubReal) run.context.set('github.token', process.env['GH_TOKEN'] ?? '')
  assert.ok(isEnabled(workflowJob(WORKFLOW, JOB)['if'], run.context))
  const cwd = isSystem(this) ? state.repository : path.join(state.root, 'runner')
  mkdirSync(cwd, { recursive: true })
  await runWorkflowJob(this, run, {
    workflow: WORKFLOW,
    name: JOB,
    cwd,
    runAction: async (step, directory, values, environment) => {
      const inputs = isRecord(step['with']) ? step['with'] : {}
      const action = String(step['uses']).split('@', 1)[0]
      if (action === 'actions/checkout') return checkOut(this, inputs, directory, values)
      assert.equal(action, 'devcontainers/ci')
      return runInContainer(this, run, inputs, directory, environment)
    },
  })
  finishRun(this, run)
})

Then('添付された npm パッケージの README が、タグの commit の npm パッケージの README と一致する', function (this: CiWorld) {
  const attached = execFileSync('tar', ['-xzOf', assetPath(this, 'pecot-tools-mcp-1.2.3.tgz'), 'package/README.md'], { encoding: 'utf8' })
  assert.equal(attached, git(this, 'show', `${TAG}:${README}`))
  assert.notEqual(attached, git(this, 'show', `main:${README}`))
})

Then('失敗として終了する', function (this: CiWorld) {
  assert.equal(resultOf(this).status, 1, failureLog(resultOf(this).output))
})

Then(/^指定できるタグの形式として、(`[^`]+`・`[^`]+`・`[^`]+`) が表示される$/, function (this: CiWorld, forms: string) {
  assert.ok(resultOf(this).output.includes(forms.replaceAll('`', '')), resultOf(this).output)
})

Then('タグと pecot-tools のバージョンの不一致が表示される', function (this: CiWorld) {
  assert.match(resultOf(this).output, /::error::.*tag: pecot-tools-v1\.2\.3, plugin\.json: 1\.2\.2/)
})

Then('Release に npm パッケージが添付されない', function (this: CiWorld) {
  assert.deepEqual(ghCalls(this), [])
})
