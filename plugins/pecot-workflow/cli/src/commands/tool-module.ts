// ツールのファイルが export する order と tool の検証・並べ替え。読み込みは registry.ts が行う。
import path from 'node:path'

import type { ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { byName, toolNameViolations } from '@pecot/workflow-core/commands-shared/names.js'

export interface ToolModule {
  /**
  tools/list の並びを決める番号。小さい順に並べ、同じ番号は名前の順にする
  */
  readonly order: number
  readonly tool: ToolDefinition
}

/**
ファイル名が `<グループ>-<動詞>` の、ツールを定義するファイルか。語は COMMAND_GROUPS と COMMAND_VERBS から取る
*/
export function isToolFile(file: string): boolean {
  const base = /^([a-z-]+)\.[jt]s$/u.exec(file)?.[1]
  return base !== undefined && toolNameViolations([base.replaceAll('-', '_')]).length === 0
}

function isToolDefinition(value: unknown): value is ToolDefinition {
  return typeof value === 'object' && value !== null
    && 'name' in value && typeof value.name === 'string'
    && 'input' in value && 'output' in value
}

/**
読み込んだファイルの order と tool を返す。不足しているか、ファイル名がツール名と違えば、起動を止めるために例外を投げる
*/
export function toolModuleOf(file: string, loaded: unknown): ToolModule {
  const exported = typeof loaded === 'object' && loaded !== null ? loaded : {}
  const order = 'order' in exported ? exported.order : undefined
  const tool = 'tool' in exported ? exported.tool : undefined
  if (typeof order !== 'number' || !isToolDefinition(tool)) {
    const missing = [...typeof order === 'number' ? [] : ['order'], ...isToolDefinition(tool) ? [] : ['tool']]
    throw new TypeError(`${file} does not export ${missing.join(', ')}`)
  }
  const expected = tool.name.replaceAll('_', '-')
  if (path.parse(file).name !== expected) throw new TypeError(`${file} defines ${tool.name}. Rename the file to ${expected}${path.extname(file)}`)
  return { order, tool }
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型は変えられない
export function sortToolModules(modules: readonly ToolModule[]): readonly ToolModule[] {
  return modules.toSorted((left, right) => left.order - right.order || byName(left.tool.name, right.tool.name))
}
