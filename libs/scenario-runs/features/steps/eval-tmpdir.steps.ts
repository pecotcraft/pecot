/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
import { existsSync, mkdirSync, utimesSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { evalLogOf, evalRunOf } from './plugin-eval-run.js'
import type { EvalRun } from './plugin-eval-run.js'
import type { FeatureRunWorld } from './world.js'

// eval の一時ディレクトリの保存先
function evalRoot(state: EvalRun): string {
  return path.join(state.xdgCacheHome ?? path.join(state.home, '.cache'), 'pecot', 'eval')
}

function staleDirectory(world: FeatureRunWorld, hours: number): string {
  return path.join(evalRoot(evalRunOf(world)), `updated-${String(hours)}-hours-ago`)
}

function requireTemporaryDirectory(world: FeatureRunWorld): void {
  const { tmpdir, tmpdirExists } = evalLogOf(world)
  if (!tmpdirExists) throw new Error(`評価の実行中に、一時ディレクトリがありませんでした: ${tmpdir}`)
  const parent = evalRoot(evalRunOf(world))
  if (path.dirname(tmpdir) !== path.resolve(parent)) throw new Error(`一時ディレクトリが ${parent} の直下にありません: ${tmpdir}`)
}

Given('開発者が、キャッシュのディレクトリを指定していない', function (this: FeatureRunWorld) {
  delete evalRunOf(this).xdgCacheHome
})

// 実行のディレクトリの下の絶対パスにする。テスト環境の /var を書き換えないため
Given('開発者が、キャッシュのディレクトリを絶対パスで指定している', function (this: FeatureRunWorld) {
  evalRunOf(this).xdgCacheHome = path.join(this.runDirectory, 'root/var/cache/dev')
})

Given('キャッシュのディレクトリに、eval の一時ディレクトリの保存先が無い', function (this: FeatureRunWorld) {
  const root = evalRoot(evalRunOf(this))
  if (existsSync(root)) throw new Error(`${root} があります`)
})

Given('{int} 時間前に更新した eval の一時ディレクトリが残っている', function (this: FeatureRunWorld, hours: number) {
  const directory = staleDirectory(this, hours)
  mkdirSync(directory, { recursive: true })
  const time = new Date(Date.now() - hours * 60 * 60 * 1000)
  utimesSync(directory, time, time)
})

Then('評価されるスキルの一時ディレクトリが、既定のキャッシュのディレクトリの下に作成される', function (this: FeatureRunWorld) {
  requireTemporaryDirectory(this)
})

Then('評価されるスキルの一時ディレクトリが、指定したキャッシュのディレクトリの下に作成される', function (this: FeatureRunWorld) {
  requireTemporaryDirectory(this)
})

Then('実行の後に、その一時ディレクトリが削除されている', function (this: FeatureRunWorld) {
  const { tmpdir } = evalLogOf(this)
  if (existsSync(tmpdir)) throw new Error(`一時ディレクトリが残っています: ${tmpdir}`)
})

Then('eval の一時ディレクトリの保存先が作成される', function (this: FeatureRunWorld) {
  const root = evalRoot(evalRunOf(this))
  if (!existsSync(root)) throw new Error(`${root} がありません`)
})

Then('Claude による評価が開始される', function (this: FeatureRunWorld) {
  evalLogOf(this)
})

Then(/^(\d+) 時間前に更新した一時ディレクトリが削除され(る|ない)$/u, function (this: FeatureRunWorld, hours: string, deleted: string) {
  const directory = staleDirectory(this, Number(hours))
  if (existsSync(directory) === (deleted === 'る')) throw new Error(`${hours} 時間前に更新した一時ディレクトリが${deleted === 'る' ? '残っています' : '削除されました'}: ${directory}`)
})
