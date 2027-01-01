/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, readlinkSync } from 'node:fs'
import path from 'node:path'

import { Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { inWork } from './in-process-server.js'
import { targetOf } from './slide-operation.js'

const DIST = '/work/talk/dist'
const DIRECTORIES = ['/work/talk', DIST, '/work/old']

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

function assertUnchanged(world: AssertWorld, directory: string): void {
  assert.deepEqual(snapshot(inWork(world, directory)), snapshotBeforeCall(world, directory))
}

Then('Slidev のプロジェクトのファイルは変更されない', function (this: AssertWorld) {
  assertUnchanged(this, targetOf(this).project)
})

Then(/^Slidev のプロジェクトのファイルは、(テーマ|node_modules) ?も含めて変更されない$/, function (this: AssertWorld, included: string) {
  const { project } = targetOf(this)
  assert.ok(snapshotBeforeCall(this, project).has(included === 'テーマ' ? 'theme' : included))
  assertUnchanged(this, project)
})

Then('slides.md・package.json・pages\\/・layouts\\/ の内容は変更されない', function (this: AssertWorld) {
  const { project } = targetOf(this)
  const after = snapshot(inWork(this, project))
  assert.deepEqual(userFiles(after), userFiles(snapshotBeforeCall(this, project)))
})

Then('index.html の内容は変更されない', function (this: AssertWorld) {
  const { project } = targetOf(this)
  const before = snapshotBeforeCall(this, project).get('index.html')
  assert.notEqual(before, undefined)
  assert.equal(snapshot(inWork(this, project)).get('index.html'), before)
})

Then('dist のファイルは変更されない', function (this: AssertWorld) {
  assertUnchanged(this, DIST)
})

Then('dist のファイルが、利用者が作成したファイルだけになる', function (this: AssertWorld) {
  assert.deepEqual(snapshot(inWork(this, DIST)).keys().toArray(), ['keep.txt'])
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
