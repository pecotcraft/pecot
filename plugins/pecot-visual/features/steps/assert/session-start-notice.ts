/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario の実行のディレクトリ */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Then, When } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { launchOf, minimumLines } from './node-runtime.js'

const SESSION_START = path.resolve(import.meta.dirname, '../../../hooks/session-start.sh')
const HOOK_TIMEOUT_MS = 60_000
const messages = new WeakMap<AssertWorld, string>()

/**
PATH の先頭に配置する node。実物の node に、process.versions.node を Scenario のバージョンに書き換える preload を付けて起動する
*/
function installNode(directory: string, version: string): string {
  const bin = path.join(directory, 'node-bin')
  mkdirSync(bin, { recursive: true })
  const preload = path.join(bin, 'version.mjs')
  writeFileSync(preload, `Object.defineProperty(process.versions, 'node', { value: ${JSON.stringify(version)} })\n`)
  const node = path.join(bin, 'node')
  writeFileSync(node, `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} --import ${JSON.stringify(preload)} "$@"\n`)
  chmodSync(node, 0o755)
  return bin
}

When('利用者が、Claude Code のセッションを開始する', function (this: AssertWorld) {
  const project = path.join(this.runDirectory, 'project')
  mkdirSync(project, { recursive: true })
  const bin = installNode(this.runDirectory, launchOf(this).version)
  const child = spawnSync('bash', [SESSION_START], {
    encoding: 'utf8',
    input: JSON.stringify({ hook_event_name: 'SessionStart', source: 'startup', cwd: project }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: project, PATH: `${bin}${path.delimiter}${process.env['PATH'] ?? ''}` },
    timeout: HOOK_TIMEOUT_MS,
  })
  assert.equal(child.status, 0, child.stderr)
  const parsed: unknown = child.stdout === '' ? {} : JSON.parse(child.stdout)
  const message = typeof parsed === 'object' && parsed !== null && 'systemMessage' in parsed ? parsed.systemMessage : ''
  messages.set(this, typeof message === 'string' ? message : '')
})

Then('古い Node.js では MCP サーバを起動しないことが、画面に表示される', function (this: AssertWorld) {
  const message = messages.get(this) ?? ''
  assert.ok(message.includes('does not include fixes for known vulnerabilities; not starting'), message)
})

Then('画面に、メジャーバージョンごとの最小バージョンが表示される', function (this: AssertWorld) {
  const message = messages.get(this) ?? ''
  for (const line of minimumLines()) assert.ok(message.includes(line), message)
})
