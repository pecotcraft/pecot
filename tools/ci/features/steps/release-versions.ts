import assert from 'node:assert/strict'

import type { World } from '@cucumber/cucumber'

// Given が指定した、リリースの前の配布物のバージョン。リポジトリには、リポジトリを作成する step が書き込む
const declarations = new WeakMap<World, Map<string, string>>()
// リリースを開始した When が指定する、リリースの後の配布物のバージョンを読む処理
const readers = new WeakMap<World, (name: string) => unknown>()

export function declareVersion(world: World, name: string, version: string): void {
  declarations.set(world, new Map(declarations.get(world)).set(name, version))
}

export function declaredVersions(world: World): readonly (readonly [string, string])[] {
  return [...declarations.get(world) ?? []]
}

export function readReleasedVersionsWith(world: World, reader: (name: string) => unknown): void {
  readers.set(world, reader)
}

export function releasedVersion(world: World, name: string): unknown {
  const reader = readers.get(world)
  assert.ok(reader !== undefined, 'リリースを開始していない')
  return reader(name)
}
