/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { DOUBLES, literal, record, REPOSITORY, text, writeFile } from './world.ts'

const SCRIPT = '.devcontainer/cloud-setup.sh'
const YOMIYASU = '.claude/skills/yomiyasu'
// テストダブルの pnpm に渡る版。実物の版と区別できる値にする
const DOUBLE_VERSION = '9.9.9'

function clone(world: CiWorld): string {
  return path.join(world.directory, 'clone')
}

function log(world: CiWorld, name: string): string {
  return path.join(world.directory, `${name}.log`)
}

function readManifest(directory: string): Record<string, unknown> {
  const manifest: unknown = JSON.parse(readFileSync(path.join(directory, 'package.json'), 'utf8'))
  return record(manifest)
}

function realVersion(): string {
  return text(record(readManifest(REPOSITORY)['devDependencies'])['skills'])
}

// スレッドの clone の代わりを作成する。devEngines と packageManager は、npx を拒否するリポの設定をそのまま写す (#1712)
function createClone(world: CiWorld, version: string): void {
  if (existsSync(clone(world))) return
  const { devEngines, packageManager } = readManifest(REPOSITORY)
  const manifest = { devEngines, packageManager, devDependencies: { skills: version } }
  writeFile(path.join(clone(world), 'package.json'), `${JSON.stringify(manifest, undefined, 2)}\n`)
}

function placeDouble(world: CiWorld, name: string, source = name): void {
  const bin = world.subdirectory('bin')
  copyFileSync(path.join(DOUBLES, `${source}.sh`), path.join(bin, name))
  chmodSync(path.join(bin, name), 0o755)
  if (!(world.environment['PATH'] ?? '').startsWith(bin)) world.prependPath(bin)
  world.environment[`${name.toUpperCase()}_DOUBLE_LOG`] = log(world, name)
}

Given(literal('clone に `.claude/skills/yomiyasu/` が無い'), function (this: CiWorld) {
  createClone(this, realVersion())
  const skill = path.join(clone(this), YOMIYASU)
  assert.equal(existsSync(skill), false)
})

Given(literal('clone の `package.json` が、pnpm だけを許可している'), function (this: CiWorld) {
  const engines = record(readManifest(clone(this))['devEngines'])
  assert.equal(record(engines['packageManager'])['name'], 'pnpm')
})

Given('yomiyasu の取得元が、yomiyasu を返す', function (this: CiWorld) {
  placeDouble(this, 'pnpm', 'pnpm-dlx')
})

Given('クラウドの環境から、yomiyasu の取得元に接続できない', function (this: CiWorld) {
  createClone(this, DOUBLE_VERSION)
  placeDouble(this, 'pnpm', 'pnpm-dlx')
  this.environment['PNPM_MODE'] = 'fail'
})

Given('yomiyasu の取得元が応答を返さない', function (this: CiWorld) {
  createClone(this, DOUBLE_VERSION)
  placeDouble(this, 'pnpm', 'pnpm-dlx')
  placeDouble(this, 'timeout')
})

When('クラウドの環境が Setup script を実行する', function (this: CiWorld, command: string) {
  assert.equal(command.trim(), `bash ${SCRIPT}`)
  // 1 つ目の引数は /opt の代わり、2 つ目は clone の代わり。node24 の無い /opt では、Node を切り替えずに先へ進む
  const started = Date.now()
  this.run('bash', [path.join(REPOSITORY, SCRIPT), this.subdirectory('opt'), clone(this)], this.directory)
  this.values.set('ELAPSED', String(Date.now() - started))
})

Then(literal('clone に `.claude/skills/yomiyasu/SKILL.md` がある'), function (this: CiWorld) {
  const called = existsSync(log(this, 'pnpm')) ? readFileSync(log(this, 'pnpm'), 'utf8') : undefined
  const skill = path.join(clone(this), YOMIYASU, 'SKILL.md')
  assert.deepEqual(
    { skill: existsSync(skill), called, warned: this.last.stderr.includes('could not fetch yomiyasu') },
    {
      skill: true,
      // テストダブルの pnpm を配置した Scenario では、clone の中で、japanese-writing スキルと同じ引数を受け取る
      called: called === undefined ? undefined : `${clone(this)} dlx skills@${realVersion()} add nanaism/yomiyasu --skill yomiyasu -a claude-code --copy -y\n`,
      warned: false,
    },
  )
})

Then('Setup script が終了コード 0 で終了する', function (this: CiWorld) {
  assert.equal(this.last.status, 0, this.last.stderr)
})

Then('標準エラー出力に、Setup script が yomiyasu を取得できなかったことが出力される', function (this: CiWorld) {
  assert.match(this.last.stderr, /^warning: could not fetch yomiyasu \(exit code \d+\)/m)
})

Then('Setup script が、取得の開始から 70 秒以内に終了コード 0 で終了する', function (this: CiWorld) {
  // テストダブルの timeout が記録した引数のうち、pnpm の手前の、制限時間の指定を取り出す
  const calls = readFileSync(log(this, 'timeout'), 'utf8').split('\n').filter(line => line.includes(' pnpm '))
  const limits = calls.map(line => line.slice(0, line.indexOf(' pnpm ')))
  assert.deepEqual(
    { status: this.last.status, limits, within: Number(this.value('ELAPSED')) < 70_000 },
    { status: 0, limits: ['--kill-after=10 60'], within: true },
  )
})
