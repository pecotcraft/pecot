/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリの中 */
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { installGh, literal, REPOSITORY, runScript, writeFile } from './world.ts'

// 取り消された実行（run 100）と、実行中の実行（run 200）が作成したリポジトリ
const CANCELLED = 'pecot-ci-tmp-100-1-1'
const RUNNING = 'pecot-ci-tmp-200-1-1'

const responses = new WeakMap<CiWorld, Record<string, unknown>>()

function scene(world: CiWorld): Record<string, unknown> {
  const found = responses.get(world) ?? {
    'orgs/pecotcraft/repos?per_page=100&page=1': [{ name: 'pecot', created_at: new Date().toISOString() }],
    'orgs/pecotcraft/repos?per_page=100&page=2': [],
  }
  responses.set(world, found)
  return found
}

function addRepository(world: CiWorld, name: string, run: string, status: Readonly<Record<string, string>>): void {
  const current = scene(world)
  const page = current['orgs/pecotcraft/repos?per_page=100&page=1']
  if (!Array.isArray(page)) throw new TypeError('リポジトリの一覧が配列ではない')
  page.push({ name, created_at: new Date().toISOString() })
  current[`repos/pecotcraft/pecot/actions/runs/${run}/attempts/1`] = status
}

function deleted(world: CiWorld): string[] {
  const log = path.join(world.environment['GH_DOUBLE'] ?? '', 'calls.log')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(line => line !== '') : []
}

Given('テスト環境に、取り消された実行のリポジトリがある', function (this: CiWorld) {
  addRepository(this, CANCELLED, '100', { status: 'completed', conclusion: 'cancelled' })
})

Given('テスト環境に、実行中の実行のリポジトリがある', function (this: CiWorld) {
  addRepository(this, RUNNING, '200', { status: 'in_progress' })
})

When(literal('`system-integration.yml` が、テスト環境につなぐテストスイートの job を開始する'), function (this: CiWorld, command: string) {
  const directory = installGh(this, scene(this))
  writeFile(path.join(directory, 'calls.log'), '')
  runScript(this, command, REPOSITORY, { PECOT_RUN_TOKEN: 'run-token' })
})

Then(literal('取り消された実行のリポジトリについて、`を削除した` と表示される'), function (this: CiWorld) {
  const isShown = this.last.stderr.split('\n').includes(`pecotcraft/${CANCELLED} を削除した`)
  assert.deepEqual({ status: this.last.status, shown: isShown }, { status: 0, shown: true }, this.last.stderr)
})

Then('実行中の実行のリポジトリは残る', function (this: CiWorld) {
  assert.deepEqual(deleted(this), [`DELETE repos/pecotcraft/${CANCELLED}`])
})
