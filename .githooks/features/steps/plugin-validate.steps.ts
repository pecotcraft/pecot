/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { REPOSITORY } from './world.ts'

const PLUGINS = ['plugins/pecot-workflow', 'plugins/pecot-visual', 'plugins/pecot-tools', 'plugins/pecot-coordinator']
// claude のテストダブルが検証で失敗する対象。`.` はマーケットプレイスの定義
const FAILED = ['plugins/pecot-workflow', '.']

function calls(world: HookWorld): readonly string[] {
  const log = path.join(world.directory, 'claude-calls.log')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(line => line !== '') : []
}

function which(command: string): string {
  return execFileSync('bash', ['-c', `command -v ${command}`], { encoding: 'utf8' }).trim()
}

function skillFile(repository: string, plugin: string): string {
  const name = path.basename(plugin)
  return path.join(repository, plugin, 'skills', `${name}-skill`, 'SKILL.md')
}

// 4 つのプラグインと marketplace.json だけの、最小構成のリポジトリを作成する
function createMarketplace(world: HookWorld): void {
  world.repository = path.join(world.directory, 'repository')
  mkdirSync(path.join(world.repository, '.claude-plugin'), { recursive: true })
  execFileSync('git', ['init', '-q'], { cwd: world.repository })
  const plugins = PLUGINS.map(plugin => ({ name: path.basename(plugin), source: `./${plugin}`, description: 'fixture' }))
  const marketplace = { name: 'fixture', owner: { name: 'fixture' }, metadata: { description: 'fixture' }, plugins }
  writeFileSync(path.join(world.repository, '.claude-plugin', 'marketplace.json'), JSON.stringify(marketplace))
  for (const plugin of PLUGINS) {
    const name = path.basename(plugin)
    mkdirSync(path.join(world.repository, plugin, '.claude-plugin'), { recursive: true })
    const manifest = { name, version: '0.0.1', description: 'fixture', author: { name: 'fixture' } }
    writeFileSync(path.join(world.repository, plugin, '.claude-plugin', 'plugin.json'), JSON.stringify(manifest))
    const skill = skillFile(world.repository, plugin)
    mkdirSync(path.dirname(skill), { recursive: true })
    writeFileSync(skill, `---\nname: ${name}-skill\ndescription: テスト用スキル\n---\n\n# ${name}-skill\n`)
  }
}

// 実物の claude に渡す引数を、1 回の実行ごとに 1 行で記録する
function recordingPath(world: HookWorld): string {
  const bin = path.join(world.directory, 'bin')
  mkdirSync(bin, { recursive: true })
  const log = path.join(world.directory, 'claude-calls.log')
  writeFileSync(path.join(bin, 'claude'), `#!/bin/bash\necho "$*" >> '${log}'\nexec '${which('claude')}' "$@"\n`)
  chmodSync(path.join(bin, 'claude'), 0o755)
  return `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`
}

function runHook(world: HookWorld, command: string): void {
  const hook = path.join(REPOSITORY, command.trim())
  const environment = { ...process.env, PATH: world.path === '' ? recordingPath(world) : world.path }
  const run = spawnSync('bash', [hook], { cwd: world.repository, encoding: 'utf8', env: environment })
  world.status = run.status ?? -1
  world.output = run.stdout + run.stderr
}

function assertEveryDefinitionValidated(world: HookWorld): void {
  assert.deepEqual(calls(world), [...PLUGINS, '.'].map(target => `plugin validate --strict ${target}`))
}

Given('すべてのプラグインとマーケットプレイスの定義が、どれも正しい', function (this: HookWorld) {
  createMarketplace(this)
})

Given('`plugins\\/pecot-visual` の `SKILL.md` の frontmatter が閉じていない', function (this: HookWorld) {
  createMarketplace(this)
  const broken = '---\nname: pecot-visual-skill\ndescription: |\n  不正な frontmatter\n\n# x\n'
  writeFileSync(skillFile(this.repository, 'plugins/pecot-visual'), broken)
})

Given('ほかのプラグインとマーケットプレイスの定義は正しい', function (this: HookWorld) {
  for (const plugin of PLUGINS) {
    if (plugin === 'plugins/pecot-visual') continue
    assert.match(readFileSync(skillFile(this.repository, plugin), 'utf8'), /^---\nname: .+\ndescription: .+\n---\n/u)
  }
})

Given('`claude` コマンドが PATH に無い', function (this: HookWorld) {
  createMarketplace(this)
  const bin = path.join(this.directory, 'only-bash-and-git')
  mkdirSync(bin)
  for (const command of ['bash', 'git']) symlinkSync(which(command), path.join(bin, command))
  this.path = bin
})

Given('`claude plugin validate --strict` が、`plugins\\/pecot-workflow` とマーケットプレイスの定義の検証で失敗する', function (this: HookWorld) {
  this.repository = path.join(this.directory, 'repository')
  mkdirSync(this.repository)
  writeFileSync(path.join(this.directory, 'claude-failures.txt'), `${FAILED.join('\n')}\n`)
  const bin = path.join(this.directory, 'bin')
  mkdirSync(bin)
  for (const command of ['claude', 'git']) symlinkSync(path.join(import.meta.dirname, 'doubles', `${command}.sh`), path.join(bin, command))
  this.path = `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`
})

Given('ほかの 3 つのプラグインの定義の検証は成功する', function (this: HookWorld) {
  const failures = new Set(readFileSync(path.join(this.directory, 'claude-failures.txt'), 'utf8').split('\n'))
  assert.deepEqual(PLUGINS.filter(plugin => !failures.has(plugin)), PLUGINS.slice(1))
})

When('開発者が、プラグインの `SKILL.md` を変更して commit する', function (this: HookWorld, command: string) {
  runHook(this, command)
})

When('開発者が、その `SKILL.md` を commit する', function (this: HookWorld, command: string) {
  runHook(this, command)
})

Then('4 つのプラグインとマーケットプレイスの定義が、すべて検証される', function (this: HookWorld) {
  assertEveryDefinitionValidated(this)
})

Then('失敗した 2 つの検証の結果だけが表示される', function (this: HookWorld) {
  assert.equal(this.output, FAILED.map(target => `plugin-validate: ${target} の検証に失敗しました\n${target} の検証の結果\n`).join(''))
})

Then('plugin-validate が終了コード 1 で終了する', function (this: HookWorld) {
  assert.equal(this.status, 1, this.output)
})

Then('plugin-validate が、すべてのプラグインとマーケットプレイスの定義を `claude plugin validate --strict` で検証する', function (this: HookWorld) {
  assertEveryDefinitionValidated(this)
})

Then('plugin-validate が終了コード 0 で終了する', function (this: HookWorld) {
  assert.equal(this.status, 0, this.output)
})

Then('plugin-validate が 0 以外の終了コードで終了する', function (this: HookWorld) {
  assert.notEqual(this.status, 0, this.output)
})

Then('`plugins\\/pecot-visual` の検証の結果が表示され、`plugins\\/pecot-workflow` の検証の結果は表示されない', function (this: HookWorld) {
  const shown = ['plugins/pecot-visual', 'frontmatter', 'plugins/pecot-workflow'].map(text => this.output.includes(text))
  assert.deepEqual(shown, [true, true, false], this.output)
})

Then('`claude` コマンドの無いことが表示される', function (this: HookWorld) {
  assert.match(this.output, /claude CLI not found/u)
})
