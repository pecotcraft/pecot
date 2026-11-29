/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはプラグインの中のファイルだけ */
// プラグインのファイルを読む補助。パスはプラグインのルートからの相対で扱う。
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'

export const pluginRoot = path.resolve(import.meta.dirname, '../..')

function compareStrings(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}

export function glob(pattern: string): readonly string[] {
  return globSync(pattern, { cwd: pluginRoot }).toSorted(compareStrings)
}

export function readPluginFile(relative: string): string {
  return readFileSync(path.join(pluginRoot, relative), 'utf8')
}

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function readJson(relative: string): Readonly<Record<string, unknown>> {
  const data: unknown = JSON.parse(readPluginFile(relative))
  if (!isRecord(data)) throw new TypeError(`${relative}: JSON のオブジェクトではありません`)
  return data
}

// skills/<名前>/SKILL.md の一覧
export function skillFiles(): readonly string[] {
  return glob('skills/*/SKILL.md')
}
