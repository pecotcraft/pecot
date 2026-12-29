// 公開するツールの一覧。このディレクトリの aws-*.ts を起動時に読み込む。
// ツールを追加・削除する PR が同じ行を変更しないよう、ファイル名を手で並べない。

import { readdirSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import type { AllowlistEntry } from '../../domain/allowlist.js'
import type { ToolDefinition } from '../server.js'
import type { ToolOptions } from './_shared.js'
import { isToolFile, sortToolModules, toolModuleOf, type ToolModule } from './_tool-module.js'

async function loadToolModule(file: string): Promise<ToolModule> {
  const loaded: unknown = await import(pathToFileURL(path.join(import.meta.dirname, file)).href)
  return toolModuleOf(file, loaded)
}

const TOOL_MODULES = sortToolModules(
  await Promise.all(readdirSync(import.meta.dirname).filter(file => isToolFile(file)).map(async file => await loadToolModule(file))),
)

/**
許可リスト。awscli の操作を呼び出すツールのエントリを、tools/list と同じ並びで持つ。
*/
export const ALLOWLIST: readonly AllowlistEntry[] = TOOL_MODULES.flatMap(module => module.entry === undefined ? [] : [module.entry])

/**
tools/list に公開するツール。並びはそのまま tools/list の並びになる。
*/
export function allTools(options: Readonly<ToolOptions> = {}): readonly ToolDefinition[] {
  return TOOL_MODULES.map(module => module.create(options))
}
