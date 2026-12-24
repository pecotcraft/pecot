/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import path from 'node:path'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { inWork } from './in-process-server.js'

const PROJECT = '/work/talk'

const snapshots = new WeakMap<AssertWorld, ReadonlyMap<string, string>>()

/**
ディレクトリの中のすべてのファイルとリンクの、相対パスと内容。リンクの先はたどらない
*/
function snapshot(directory: string, prefix = ''): ReadonlyMap<string, string> {
  const found = new Map<string, string>()
  if (!existsSync(directory)) return found
  const entries = readdirSync(directory, { withFileTypes: true })
  for (const entry of entries) {
    const target = path.join(directory, entry.name)
    const name = path.join(prefix, entry.name)
    if (entry.isSymbolicLink()) found.set(name, `-> ${readlinkSync(target)}`)
    else if (entry.isDirectory()) {
      found.set(name, 'directory')
      const children = snapshot(target, name)
      for (const [child, content] of children) found.set(child, content)
    }
    else found.set(name, readFileSync(target, 'base64'))
  }
  return found
}

/**
ツールを呼び出す直前の、Slidev のプロジェクトのファイルの内容を記録する
*/
export function recordProjectFiles(world: AssertWorld): void {
  snapshots.set(world, snapshot(inWork(world, PROJECT)))
}

Then(/^`\/work\/talk` のファイルは、(?:`\/work\/talk\/theme` のテーマも含めて、)?呼び出しの前と同じ内容になる$/, function (this: AssertWorld) {
  const before = snapshots.get(this)
  assert.ok(before !== undefined && before.size > 0)
  assert.deepEqual(snapshot(inWork(this, PROJECT)), before)
})
