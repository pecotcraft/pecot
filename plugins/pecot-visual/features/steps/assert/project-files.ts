/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import path from 'node:path'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { inWork } from './in-process-server.js'

const DIRECTORIES = ['/work/talk', '/work/talk/dist', '/work/old']

const snapshots = new WeakMap<AssertWorld, ReadonlyMap<string, ReadonlyMap<string, string>>>()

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
  snapshots.set(world, new Map(DIRECTORIES.map(directory => [directory, snapshot(inWork(world, directory))])))
}

/**
利用者が作成・編集するファイルだけの記録
*/
function userFiles(files: ReadonlyMap<string, string>): ReadonlyMap<string, string> {
  const entries = [...files].filter(([name]) => /^(?:slides\.md|package\.json|pages|layouts)(?:\/|$)/.test(name))
  return new Map(entries)
}

function snapshotBeforeCall(world: AssertWorld, directory: string): ReadonlyMap<string, string> {
  const before = snapshots.get(world)?.get(directory)
  assert.ok(before !== undefined && before.size > 0)
  return before
}

Then(/^`(\/work\/[^`]+)` のファイルは、(?:`\/work\/talk\/theme` のテーマも含めて、|`node_modules` も含めて、)?呼び出しの前と同じ内容になる$/, function (this: AssertWorld, directory: string) {
  assert.deepEqual(snapshot(inWork(this, directory)), snapshotBeforeCall(this, directory))
})

Then(/^`\/work\/talk` の `slides\.md`・`package\.json`・`pages\/`・`layouts\/` は、呼び出しの前と同じ内容になる$/, function (this: AssertWorld) {
  const after = snapshot(inWork(this, '/work/talk'))
  assert.deepEqual(userFiles(after), userFiles(snapshotBeforeCall(this, '/work/talk')))
})

Then(/^`\/work\/talk\/index\.html` の内容が呼び出しの前と同じになる$/, function (this: AssertWorld) {
  const before = snapshotBeforeCall(this, '/work/talk').get('index.html')
  assert.notEqual(before, undefined)
  assert.equal(snapshot(inWork(this, '/work/talk')).get('index.html'), before)
})

function assertUnchangedByPreview(world: AssertWorld, name: string): void {
  const before = snapshotBeforeCall(world, '/work/talk').get(name)
  assert.notEqual(before, undefined)
  assert.equal(snapshot(inWork(world, '/work/talk')).get(name), before)
}

Then('スライドのファイルの内容が、プレビューの起動の前と同じになる', function (this: AssertWorld) {
  assertUnchangedByPreview(this, 'pages/cover.md')
})

Then('コードのファイルの内容が、プレビューの起動の前と同じになる', function (this: AssertWorld) {
  assertUnchangedByPreview(this, 'snippets/sample.ts')
})

Then('描き込みのファイルは作成されない', function (this: AssertWorld) {
  const drawings = snapshot(inWork(this, '/work/talk/.slidev/drawings'))
  assert.deepEqual(drawings.keys().toArray(), [])
})

Then(/^`\/work\/talk\/dist` のファイルが `keep\.txt` だけになる$/, function (this: AssertWorld) {
  assert.deepEqual(snapshot(inWork(this, '/work/talk/dist')).keys().toArray(), ['keep.txt'])
})
