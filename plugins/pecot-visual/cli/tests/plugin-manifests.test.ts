/**
@module-tag component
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

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '../..')
const PACKAGE_NAME = '@pecot/visual-mcp'
// 利用者が入力する層の名前。ツールの名前空間になる。
const PLUGIN_NAME = 'pecot-v'
const PLAYWRIGHT_SERVER_NAME = 'pecot-visual-playwright'

const ServerSchema = z.strictObject({
  type: z.string().optional(),
  command: z.string(),
  args: z.array(z.string()),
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
  it('.claude-plugin/plugin.json の name は pecot-v', async () => {
    await explains('Claude Code 向けの manifest（`.claude-plugin/plugin.json`）のテストです。`name` がプラグインの名前 `pecot-v` であることを確認します。')
    const loaded = givenStepSync('Claude Code の manifest がある', () => claudeManifest)
    const name = whenStepSync('manifest の name を読む', () => loaded.name)
    thenStepSync('name がプラグインの名前 pecot-v になる', () => {
      expect(name).toBe(PLUGIN_NAME)
    })
  })

  it('.mcp.json の MCP のサーバは MCP_SERVER_NAME と playwright の 2 つ', async () => {
    await explains('MCP のサーバーの定義のテストです。`.mcp.json` のサーバーが、`MCP_SERVER_NAME` と playwright の 2 つだけであることを確認します。')
    const definitions = givenStepSync('.mcp.json の MCP の定義がある', () => claudeMcp.mcpServers)
    const names = whenStepSync('サーバ名を並べる', () => Object.keys(definitions).toSorted(byCodePoint))
    thenStepSync('サーバ名が MCP_SERVER_NAME と playwright の 2 つになる', () => {
      expect(names).toEqual([MCP_SERVER_NAME, PLAYWRIGHT_SERVER_NAME].toSorted(byCodePoint))
    })
  })
})

describe('MCP のサーバの起動', () => {
  const pinned = `${PACKAGE_NAME}@${claudeManifest.version}`

  it('.mcp.json は npx で、plugin.json と同じ版の npm の package を起動する', async () => {
    await explains('Claude Code 向けの `.mcp.json` の起動の定義のテストです。`npx` で、`plugin.json` と同じ版の npm の package を起動し、制限時間が 30 分で、スキルの提供を無効にすることを確認します。')
    const servers = givenStepSync('Claude Code 向けの .mcp.json のサーバの定義がある', () => claudeServers)
    const server = whenStepSync('MCP_SERVER_NAME のサーバの定義を取り出す', () => servers.get(MCP_SERVER_NAME))
    thenStepSync('npx で、plugin.json と同じ版の package を起動し、制限時間が 30 分で、スキルの提供が無効になる', () => {
      expect(server).toEqual({ command: 'npx', args: ['--prefix=${CLAUDE_PLUGIN_DATA}', '-y', pinned], env: { PECOTV_SKILLS: 'off' }, timeout: 1_800_000 })
    })
  })

  it('playwright のサーバは、データ置き場を --prefix にした npx で版を固定した package を起動する', async () => {
    await explains('playwright のサーバーの起動の定義のテストです。データ置き場を `--prefix` にした `npx` で、版を固定した package を起動することを確認します。')
    const servers = givenStepSync('playwright のサーバの定義がある', () => claudeServers)
    const server = whenStepSync('playwright のサーバの定義を取り出す', () => servers.get(PLAYWRIGHT_SERVER_NAME))
    const packageSpec = whenStepSync('起動する package の指定を取り出す', () => server?.args.find(argument => !argument.startsWith('-')))
    thenStepSync('npx の指定が版を固定する', () => {
      expect([server?.command, server?.args[0], server?.env]).toEqual(['npx', '--prefix=${CLAUDE_PLUGIN_DATA}', undefined])
      expect(pinnedVersion(packageSpec ?? '')).toMatch(PINNED_VERSION)
    })
  })

  it('プラグインの直下に bin/ を持たない', async () => {
    await explains('プラグインの構成のテストです。プラグインの直下に `bin/` が存在しないことを確認します。')
    const directory = givenStepSync('プラグインの直下の bin/ のパスがある', () => 'bin')
    const isPresent = whenStepSync('bin/ の有無を調べる', () => hasPluginFile(directory))
    thenStepSync('bin/ が存在しない', () => {
      expect(isPresent).toBe(false)
    })
  })
})
