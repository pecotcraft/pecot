// MCP のツールの一覧。このディレクトリの `<グループ>-<動詞>.ts` を起動時に読み込む。
// ツールを追加・削除する PR が同じ行を変更しないよう、ファイル名を手で並べない。
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import type { ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { registerToolHints } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { isToolFile, sortToolModules, toolModuleOf } from './tool-module.js'
import type { ToolModule } from './tool-module.js'

export { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
export type { CommandIo, PreparedCommand, ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'

async function loadToolModule(file: string): Promise<ToolModule> {
  const loaded: unknown = await import(pathToFileURL(path.join(import.meta.dirname, file)).href)
  return toolModuleOf(file, loaded)
}

const files = readdirSync(import.meta.dirname).filter(file => isToolFile(file))

export const TOOLS: readonly ToolDefinition[] = sortToolModules(await Promise.all(files.map(async file => await loadToolModule(file)))).map(module => module.tool)

registerToolHints(TOOLS)
