// フックが呼ぶツール（file_*）のテストが共有する、サーバへの接続・Slidev のプロジェクト・応答の取り出し。

/* eslint-disable security/detect-non-literal-fs-filename -- 一時ディレクトリの組み立てだけ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- ToolDefinition は SDK の可変の型を含む */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, expect, vi } from 'vitest'
import { z } from 'zod'

import type { ToolDefinition } from '../../src/mcp/server.js'
import { closeMcp, connectMcp, type ConnectedMcp } from '../../src/mcp/tests/_client.js'
import { resetPluginRoot } from './plugin-root-stub.js'
import { assertTemplatePluginsBuilt, createProjectDirectory } from './project-directory.js'
import { step, stepSync } from './step.js'
import { useTemporaryDirectory } from './temporary-directory.js'

export const THEME_PACKAGE = 'slidev-theme-pecotv-test-declared'
export const RECOVERY_LINE = 'To restore it, call `slide_create`, `slide_sync`, `slide_dev` or `slide_convert` again (they install the missing runtime dependencies).'

const HookOutputSchema = z.strictObject({
  hookSpecificOutput: z.strictObject({
    hookEventName: z.literal('PostToolUse'),
    additionalContext: z.string(),
  }).optional(),
})

interface Shared {
  connected?: ConnectedMcp
  // 多くのケースが共用する Slidev のプロジェクト
  project: string
}

interface FileToolSuite {
  readonly workDirectory: (...segments: readonly string[]) => string
  readonly shared: Readonly<Shared>
  readonly callHook: (name: string, arguments_: Readonly<Record<string, unknown>>) => Promise<string | undefined>
}

/**
tool だけを登録したサーバへ接続し、共用の Slidev のプロジェクトを作る。後片付けも登録する。
*/
export function useFileTool(tool: ToolDefinition): FileToolSuite {
  const workDirectory = useTemporaryDirectory('pecotv-test-file-tools-', { hook: 'all', resolveRealPath: true })
  const shared: Shared = { project: '' }

  beforeAll(async () => {
    assertTemplatePluginsBuilt()
    shared.connected = await connectMcp([tool])
    shared.project = await createProjectDirectory(workDirectory(), 'talk')
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    resetPluginRoot()
  })

  afterAll(async () => {
    if (shared.connected !== undefined) await closeMcp(shared.connected)
    rmSync(workDirectory(), { recursive: true, force: true })
  })

  /**
  ツールを呼び、応答の形を確かめてから additionalContext を返す。知らせが無ければ undefined。
  */
  async function callHook(name: string, arguments_: Readonly<Record<string, unknown>>): Promise<string | undefined> {
    if (shared.connected === undefined) throw new Error('サーバへ接続できていません')
    const { client } = shared.connected
    const result = await step(`${name} のフックの応答を受け取る`, () => client.callTool({ name, arguments: { ...arguments_ } }))
    return stepSync(`${name} の応答が 1 件のテキストで、structuredContent と一致することを比べる`, () => {
      expect(result.isError ?? false).toBe(false)
      expect(result.content).toHaveLength(1)
      const [block] = result.content
      expect(block?.type).toBe('text')
      expect(JSON.parse(block?.type === 'text' ? block.text : '')).toEqual(result.structuredContent)
      return HookOutputSchema.parse(result.structuredContent).hookSpecificOutput?.additionalContext
    })
  }

  return { workDirectory, shared, callHook }
}

export function writePage(projectDirectory: string, name: string, frontmatter: readonly string[]): string {
  const page = path.join(projectDirectory, 'pages', name)
  mkdirSync(path.dirname(page), { recursive: true })
  writeFileSync(page, ['---', ...frontmatter, '---', ''].join('\n'))
  return page
}

export function writeFile(file: string, text: string): string {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, text)
  return file
}

export function referencesDirectory(projectDirectory: string): string {
  return path.join(projectDirectory, 'node_modules', THEME_PACKAGE, 'references')
}
