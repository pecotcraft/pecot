/**
@module-tag component-integration
*/
// Claude Code の manifest（.claude-plugin/plugin.json）と MCP の登録（.mcp.json）を確かめる。
/* eslint-disable security/detect-non-literal-fs-filename -- プラグインの直下の固定のファイルだけを読む */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { z } from 'zod'

import { MCP_SERVER_NAME } from '../src/mcp/server.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './_helpers/step.js'

testFeature('CI-WORKFLOW-RELEASE')

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '../..')
const PACKAGE_NAME = '@pecot/workflow-mcp'
// 利用者が入力する層の名前。ツールの名前空間になる。
const PLUGIN_NAME = 'pecot-w'
const PLAYWRIGHT_SERVER_NAME = 'pecot-workflow-playwright'
const REMOTE_SERVER_NAME = 'context7'

// 起動するサーバは command・args、リモートのサーバは url を持つ。
const ServerSchema = z.strictObject({
  type: z.string().optional(),
  command: z.string().optional(),
  args: z.array(z.string()).optional(),
  url: z.string().optional(),
  headers: z.unknown().optional(),
  env: z.unknown().optional(),
  timeout: z.number().optional(),
})
const McpSchema = z.object({ mcpServers: z.record(z.string(), ServerSchema) })
const ManifestSchema = z.looseObject({ name: z.string(), version: z.string(), description: z.string().optional() })

function readJson(file: string): unknown {
  return JSON.parse(readFileSync(path.join(PLUGIN_ROOT, file), 'utf8'))
}

const claudeManifest = ManifestSchema.parse(readJson('.claude-plugin/plugin.json'))
const claudeMcp = McpSchema.parse(readJson('.mcp.json'))
const claudeServers = new Map(Object.entries(claudeMcp.mcpServers))

// npx が取る package は版まで固定する。@latest だと起動のたびに最新を取りに行く。
const PINNED_VERSION = /^\d+\.\d+\.\d+$/
const pinnedVersion = (spec: string): string => spec.slice(spec.lastIndexOf('@') + 1)

const hasPluginFile = (file: string): boolean => existsSync(path.join(PLUGIN_ROOT, file))
const byCodePoint = (a: string, b: string): number => (a < b ? -1 : Number(a > b))

describe('プラグインの manifest', () => {
  it('.claude-plugin/plugin.json の name は pecot-w', async () => {
    await explains('Claude Code 向けの manifest（`.claude-plugin/plugin.json`）のテストです。`name` がプラグインの名前 `pecot-w` であることを確認します。')
    const expected = givenStepSync('プラグインの名前が pecot-w と決まっている', () => PLUGIN_NAME)
    const name = whenStepSync('Claude Code 向けの manifest の name を読む', () => claudeManifest.name)
    thenStepSync('name がプラグインの名前になっている', () => {
      expect(name).toBe(expected)
    })
  })

  it('.mcp.json の MCP のサーバは MCP_SERVER_NAME・playwright・context7 の 3 つ', async () => {
    await explains('MCP のサーバーの定義のテストです。`.mcp.json` のサーバーが、`MCP_SERVER_NAME`・playwright・context7 の 3 つだけであることを確認します。')
    const expected = givenStepSync('サーバーが MCP_SERVER_NAME・playwright・context7 の 3 つと決まっている', () => [MCP_SERVER_NAME, PLAYWRIGHT_SERVER_NAME, REMOTE_SERVER_NAME].toSorted(byCodePoint))
    const names = whenStepSync('.mcp.json のサーバーの名前を集める', () => Object.keys(claudeMcp.mcpServers).toSorted(byCodePoint))
    thenStepSync('3 つのサーバーだけになっている', () => {
      expect(names).toEqual(expected)
    })
  })
})

describe('MCP のサーバの起動', () => {
  const pinned = `${PACKAGE_NAME}@${claudeManifest.version}`

  it('.mcp.json は npx で、plugin.json と同じ版の npm の package を、15 分の打ち切りで起動する', async () => {
    await explains('Claude Code 向けの `.mcp.json` の起動の定義のテストです。`npx` で、`plugin.json` と同じ版の npm の package を起動することを確認します。ツールの打ち切りは `app_create` の待機より長い 15 分で、Node の fetch は環境変数のプロキシを使います。')
    const expected = givenStepSync('plugin.json と同じ版の npm の package が決まっている', () => ({ command: 'npx', args: ['--prefix=${CLAUDE_PLUGIN_DATA}', '-y', pinned], timeout: 900_000, env: { NODE_USE_ENV_PROXY: '1' } }))
    const server = whenStepSync('.mcp.json のサーバーの定義を読む', () => claudeServers.get(MCP_SERVER_NAME))
    thenStepSync('npx で同じ版の package を 15 分の打ち切りで起動する定義になっている', () => {
      expect(server).toEqual(expected)
    })
  })

  it('playwright のサーバは、データ置き場を --prefix にした npx で版を固定した package を起動する', async () => {
    await explains('playwright のサーバーの起動の定義のテストです。データ置き場を `--prefix` にした `npx` で、版を固定した package を起動することを確認します。')
    const serverName = givenStepSync('サーバーの名前が playwright になっている', () => PLAYWRIGHT_SERVER_NAME)
    const server = whenStepSync('playwright のサーバーの定義を読む', () => claudeServers.get(serverName))
    thenStepSync('--prefix を付けた npx が、版を固定した package を起動する', () => {
      const packageSpec = server?.args?.find(argument => !argument.startsWith('-'))
      expect([server?.command, server?.args?.[0], server?.env]).toEqual(['npx', '--prefix=${CLAUDE_PLUGIN_DATA}', undefined])
      expect(pinnedVersion(packageSpec ?? '')).toMatch(PINNED_VERSION)
    })
  })

  it('context7 を、キーを Bearer で渡す /mcp の http のサーバとして定義する', async () => {
    await explains('リモートの MCP サーバー（context7）の定義のテストです。`.mcp.json` が `/mcp` に `CONTEXT7_API_KEY` を空の既定付きの `Authorization` で渡すことを確認します。')
    const serverName = givenStepSync('サーバーの名前が context7 になっている', () => REMOTE_SERVER_NAME)
    const server = whenStepSync('context7 の定義を読む', () => claudeServers.get(serverName))
    thenStepSync('接続の種類・url・headers・env が決まった形になっている', () => {
      expect([server?.type, server?.url]).toEqual(['http', 'https://mcp.context7.com/mcp'])
      expect(server?.headers).toEqual({ Authorization: 'Bearer ${CONTEXT7_API_KEY:-}' })
      expect(server?.env).toBeUndefined()
    })
  })

  it('プラグインの直下に bin/ を持たない', async () => {
    await explains('プラグインの構成のテストです。プラグインの直下に `bin/` が存在しないことを確認します。')
    const directory = givenStepSync('プラグインの直下の bin/ のパスがある', () => 'bin')
    const isExisting = whenStepSync('bin/ の有無を調べる', () => hasPluginFile(directory))
    thenStepSync('bin/ が無い', () => {
      expect(isExisting).toBe(false)
    })
  })
})
