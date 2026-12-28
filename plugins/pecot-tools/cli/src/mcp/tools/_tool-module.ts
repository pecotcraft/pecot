// ツールのファイルが export する tool の形と、その検証・並べ替え。読み込みは index.ts が行う。

import path from 'node:path'

import type { AllowlistEntry } from '../../domain/allowlist.js'
import type { ToolDefinition } from '../server.js'
import type { ToolOptions } from './_shared.js'

export interface ToolModule {
  readonly name: string
  /**
  tools/list の並びを決める番号。小さい順に並べ、同じ番号は名前の順にする。
  */
  readonly order: number
  /**
  awscli の操作を呼び出すツールだけが持つ、許可リストのエントリ。
  */
  readonly entry?: AllowlistEntry
  readonly create: (options: Readonly<ToolOptions>) => ToolDefinition
}

const REQUIRED_TYPES = { name: 'string', order: 'number', create: 'function' }

/**
tool に不足している項目の名前。型が違う項目も、不足している項目として数える。
*/
function missingItems(value: unknown): readonly string[] {
  if (typeof value !== 'object' || value === null) return ['tool']
  const items = new Map(Object.entries(value))
  return Object.entries(REQUIRED_TYPES).filter(([key, type]) => typeof items.get(key) !== type).map(([key]) => `tool.${key}`)
}

function isToolModule(value: unknown): value is ToolModule {
  return missingItems(value).length === 0
}

/**
ディレクトリのファイルのうち、ツールを定義するファイルか。`.d.ts`・`.js.map` と、`_` で始まる共通のファイルは含めない。
*/
export function isToolFile(file: string): boolean {
  return /^aws-[\da-z-]+\.[jt]s$/u.test(file)
}

/**
読み込んだモジュールの tool を返す。形が違うか、ファイル名がツール名と違えば、起動を止めるために例外を投げる。
*/
export function toolModuleOf(file: string, loaded: unknown): ToolModule {
  const tool = typeof loaded === 'object' && loaded !== null && 'tool' in loaded ? loaded.tool : undefined
  if (!isToolModule(tool)) {
    throw new TypeError(`${file} does not export ${missingItems(tool).join(', ')}`)
  }
  const expected = tool.name.replaceAll('_', '-')
  if (path.parse(file).name !== expected) {
    throw new TypeError(`${file} defines ${tool.name}. Rename the file to ${expected}${path.extname(file)}`)
  }
  return tool
}

export function sortToolModules(modules: readonly ToolModule[]): readonly ToolModule[] {
  return modules.toSorted((a, b) => a.order - b.order || (a.name < b.name ? -1 : 1))
}
