/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'

import { Given, Then, When } from '@cucumber/cucumber'

import type { World } from '@cucumber/cucumber'

import { assetPath, createRepository, git, pluginVersion, readJson, REPO_ROOT, runCommandLine, sharedNpmCache, stateOf, TOOLS_PATH } from './mcp-release-repository.ts'

const RESPONSE_TIMEOUT_MS = 120_000
const LIST_REQUEST_ID = 2

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 配列の要素ごとに、keys のキーをたどって、文字列を集める
function stringsOf(list: unknown, keys: readonly string[]): readonly string[] {
  if (!Array.isArray(list)) return []
  const names: string[] = []
  for (const entry of list) {
    let current: unknown = entry
    for (const key of keys) current = isRecord(current) ? new Map(Object.entries(current)).get(key) : undefined
    if (typeof current === 'string') names.push(current)
  }
  return names
}

// MCP サーバを起動し、initialize の後に tools/list を呼び出して、ツールの名前を返す
async function listTools(command: string, cwd: string): Promise<readonly string[]> {
  const child = spawn(command, [], { cwd, stdio: ['pipe', 'pipe', 'pipe'] })
  const errorChunks: string[] = []
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
    errorChunks.push(chunk)
  })
  // 応答が無いときは、サーバを終了して、標準出力の読み取りを終える
  const timer = setTimeout(() => {
    child.kill('SIGKILL')
  }, RESPONSE_TIMEOUT_MS)
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ci-features', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: LIST_REQUEST_ID, method: 'tools/list', params: {} },
  ]
  for (const request of requests) child.stdin.write(`${JSON.stringify(request)}\n`)
  const lines = createInterface({ input: child.stdout })
  try {
    for await (const line of lines) {
      if (line.trim() === '') continue
      const message: unknown = JSON.parse(line)
      if (!isRecord(message) || message['id'] !== LIST_REQUEST_ID) continue
      const result = message['result']
      return stringsOf(isRecord(result) ? result['tools'] : undefined, ['name'])
    }
    throw new Error(`tools/list の応答が無い: ${errorChunks.join('')}`)
  }
  finally {
    clearTimeout(timer)
    child.kill('SIGKILL')
  }
}

Given(/^リリースの処理で作成した pecot-tools の npm パッケージが、空のディレクトリに `npm install` でインストールされている$/, function (this: World) {
  createRepository(this, undefined)
  const version = pluginVersion(this)
  git(this, 'tag', `pecot-tools-v${version}`, 'HEAD')
  const published = runCommandLine(this, `bash ${TOOLS_PATH}/cli/bin/publish-mcp-dist.sh --skip-build`)
  assert.equal(published.status, 0, published.output)
  const state = stateOf(this)
  state.installDirectory = path.join(state.root, 'install')
  mkdirSync(state.installDirectory)
  writeFileSync(path.join(state.installDirectory, 'package.json'), '{"private":true}\n')
  const installed = execFileSync(
    'npm',
    ['install', assetPath(this, `pecot-tools-mcp-${version}.tgz`), '--no-audit', '--no-fund', '--fetch-timeout=30000', '--fetch-retries=1', `--cache=${sharedNpmCache()}`, '--prefer-offline'],
    { cwd: state.installDirectory, encoding: 'utf8' },
  )
  this.attach(installed, 'text/plain')
})

When(/^クライアントが `node_modules\/\.bin\/pecot-tools-mcp` を起動し、`tools\/list` を呼び出す$/, async function (this: World, commandLine: string) {
  const state = stateOf(this)
  state.toolNames = await listTools(path.join(state.installDirectory, commandLine.trim()), state.installDirectory)
  this.attach(JSON.stringify(state.toolNames, undefined, 2), 'application/json')
})

Then('pecot-tools のインタフェース定義書と同じ名前のツールが返る', function (this: World) {
  const definition = readJson(path.join(REPO_ROOT, TOOLS_PATH, 'interface/generated.json'))
  const expected = stringsOf(definition['entries'], ['surfaces', 'mcp', 'tool'])
  assert.ok(expected.length > 0)
  assert.deepEqual(new Set(stateOf(this).toolNames), new Set(expected))
  assert.equal(stateOf(this).toolNames.length, expected.length)
})
