/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { World } from '@cucumber/cucumber'

import { assetPath, createRepository, git, pluginVersion, readJson, REPO_ROOT, runCommandLine, sharedNpmCache, stateOf, TOOLS_PATH } from './mcp-release-repository.ts'

const RESPONSE_TIMEOUT_MS = 120_000
const LIST_REQUEST_ID = 2

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// 配列の要素ごとに、keys の残りのキーをたどって、文字列を集める。keys の先頭は配列のキー
function toolNamesOf(container: unknown, keys: readonly string[]): readonly string[] {
  const [listKey, ...rest] = keys
  const list = isRecord(container) && listKey !== undefined ? container[listKey] : undefined
  if (!Array.isArray(list)) return []
  const names: string[] = []
  for (const entry of list) {
    let current: unknown = entry
    for (const key of rest) current = isRecord(current) ? current[key] : undefined
    if (typeof current === 'string') names.push(current)
  }
  return names
}

// MCP サーバを起動し、initialize の後に tools/list を呼び出して、ツールの名前を返す
async function listTools(command: string, cwd: string): Promise<readonly string[]> {
  const child = spawn(command, [], { cwd, stdio: ['pipe', 'pipe', 'pipe'] })
  let buffer = ''
  let errorOutput = ''
  child.stderr.setEncoding('utf8').on('data', (chunk: string) => { errorOutput += chunk })
  const listed = new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => { reject(new Error(`tools/list の応答が無い: ${errorOutput}`)) }, RESPONSE_TIMEOUT_MS)
    child.on('error', reject)
    child.on('exit', (code) => { reject(new Error(`応答の前に終了した (code=${String(code)}): ${errorOutput}`)) })
    child.stdout.setEncoding('utf8').on('data', (chunk: string) => {
      buffer += chunk
      for (;;) {
        const index = buffer.indexOf('\n')
        if (index === -1) return
        const line = buffer.slice(0, index).trim()
        buffer = buffer.slice(index + 1)
        if (line === '') continue
        const message: unknown = JSON.parse(line)
        if (isRecord(message) && message['id'] === LIST_REQUEST_ID) {
          clearTimeout(timer)
          resolve(message)
        }
      }
    })
  })
  const requests = [
    { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'ci-features', version: '0' } } },
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    { jsonrpc: '2.0', id: LIST_REQUEST_ID, method: 'tools/list', params: {} },
  ]
  for (const request of requests) child.stdin.write(`${JSON.stringify(request)}\n`)
  try {
    const response = await listed
    return toolNamesOf(isRecord(response) ? response['result'] : undefined, ['tools', 'name'])
  }
  finally {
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
  const definition: unknown = readJson(path.join(REPO_ROOT, TOOLS_PATH, 'interface/generated.json'))
  const expected = toolNamesOf(definition, ['entries', 'surfaces', 'mcp', 'tool'])
  assert.ok(expected.length > 0)
  assert.deepEqual(new Set(stateOf(this).toolNames), new Set(expected))
  assert.equal(stateOf(this).toolNames.length, expected.length)
})
