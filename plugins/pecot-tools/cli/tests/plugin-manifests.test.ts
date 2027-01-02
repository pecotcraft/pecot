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

testFeature('PT-ALL-RUNTIME_ENVIRONMENT')

const PLUGIN_ROOT = path.resolve(import.meta.dirname, '../..')
const PACKAGE_NAME = '@pecot/tools-mcp'
// 利用者が入力する層の名前。ツールの名前空間になる。
const PLUGIN_NAME = 'pecot-t'

const ServerSchema = z.strictObject({
  type: z.string().optional(),
  command: z.string(),
  args: z.array(z.string()),
  env: z.unknown().optional(),
})
const McpSchema = z.object({ mcpServers: z.record(z.string(), ServerSchema) })
const ManifestSchema = z.looseObject({ name: z.string(), version: z.string(), description: z.string().optional() })

function readJson(file: string): unknown {
  const text = readFileSync(path.join(PLUGIN_ROOT, file), 'utf8')
  return JSON.parse(text)
}

const claudeManifest = ManifestSchema.parse(readJson('.claude-plugin/plugin.json'))
const claudeMcp = McpSchema.parse(readJson('.mcp.json'))
const claudeServer = new Map(Object.entries(claudeMcp.mcpServers)).get(MCP_SERVER_NAME)

const hasPluginFile = (file: string): boolean => existsSync(path.join(PLUGIN_ROOT, file))

describe('プラグインの manifest', () => {
  it('.claude-plugin/plugin.json の name は pecot-t', async () => {
    await explains('Claude Code 向けの `.claude-plugin/plugin.json` のテストです。`name` がプラグインの名前 `pecot-t` であることを確認します。')
    const manifestName = givenStepSync('Claude Code 向けの plugin.json がある', () => claudeManifest)
    const name = whenStepSync('name を取り出す', () => manifestName.name)
    thenStepSync('name がプラグインの名前 pecot-t と一致する', () => {
      expect(name).toBe(PLUGIN_NAME)
    })
  })

  it('.mcp.json の MCP のサーバは MCP_SERVER_NAME の 1 つだけ', async () => {
    await explains('MCP のサーバの登録のテストです。`.mcp.json` に、`MCP_SERVER_NAME` のサーバだけが登録されていることを確認します。')
    const servers = givenStepSync('.mcp.json がある', () => claudeMcp.mcpServers)
    const names = whenStepSync('登録されたサーバの名前を集める', () => Object.keys(servers))
    thenStepSync('MCP_SERVER_NAME のサーバだけを登録している', () => {
      expect(names).toEqual([MCP_SERVER_NAME])
    })
  })
})

describe('MCP のサーバの起動', () => {
  const pinned = `${PACKAGE_NAME}@${claudeManifest.version}`

  it('.mcp.json は npx で、plugin.json と同じ版の npm の package を起動する', async () => {
    await explains('Claude Code 向けの `.mcp.json` のテストです。`npx` で、`plugin.json` と同じ版の npm のパッケージを起動する設定になっていることを確認します。')
    const server = givenStepSync('Claude Code 向けの .mcp.json にサーバの設定がある', () => claudeServer)
    const actual = whenStepSync('起動の設定を取り出す', () => server)
    thenStepSync('npx で plugin.json と同じ版のパッケージを起動する設定になっている', () => {
      expect(actual).toEqual({ command: 'npx', args: ['--prefix=${CLAUDE_PLUGIN_DATA}', '-y', pinned] })
    })
  })

  it('プラグインの直下に bin/ を持たない', async () => {
    await explains('CLI の廃止後のプラグインの構成のテストです。プラグインの直下に `bin` ディレクトリが存在しないことを確認します。')
    const directory = givenStepSync('CLI を廃止したプラグインがある', () => 'bin')
    const isExists = whenStepSync('bin の有無を調べる', () => hasPluginFile(directory))
    thenStepSync('bin が存在しない', () => {
      expect(isExists).toBe(false)
    })
  })
})
