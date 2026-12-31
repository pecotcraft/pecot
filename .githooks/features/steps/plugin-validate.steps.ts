/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { REPOSITORY, shown } from './world.ts'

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

// plugin-validate は、引数を受け取らず、PATH の claude を実行する
function usePluginValidate(world: HookWorld, searchPath: string): void {
  world.commitHook = {
    command: ['bash', path.join(REPOSITORY, '.githooks/pre-commit/plugin-validate.sh')],
    cwd: world.repository,
    environment: { ...process.env, PATH: searchPath },
  }
}

Given('すべてのプラグインとマーケットプレイスの定義が正しい', function (this: HookWorld) {
  createMarketplace(this)
  usePluginValidate(this, recordingPath(this))
})

Given('pecot-visual の SKILL.md の frontmatter が閉じていない', function (this: HookWorld) {
  createMarketplace(this)
  const broken = '---\nname: pecot-visual-skill\ndescription: |\n  不正な frontmatter\n\n# x\n'
  writeFileSync(skillFile(this.repository, 'plugins/pecot-visual'), broken)
  usePluginValidate(this, recordingPath(this))
})

Given('ほかのプラグインとマーケットプレイスの定義は正しい', function (this: HookWorld) {
  for (const plugin of PLUGINS) {
    if (plugin === 'plugins/pecot-visual') continue
    assert.match(readFileSync(skillFile(this.repository, plugin), 'utf8'), /^---\nname: .+\ndescription: .+\n---\n/u)
  }
})

Given('開発者の環境に、定義の検証に使用する Claude Code が無い', function (this: HookWorld) {
  createMarketplace(this)
  const bin = path.join(this.directory, 'only-bash-and-git')
  mkdirSync(bin)
  for (const command of ['bash', 'git']) symlinkSync(which(command), path.join(bin, command))
  usePluginValidate(this, bin)
})

Given('pecot-workflow とマーケットプレイスの定義に、誤りがある', function (this: HookWorld) {
  this.repository = path.join(this.directory, 'repository')
  mkdirSync(this.repository)
  writeFileSync(path.join(this.directory, 'claude-failures.txt'), `${FAILED.join('\n')}\n`)
  const bin = path.join(this.directory, 'bin')
  mkdirSync(bin)
  for (const command of ['claude', 'git']) symlinkSync(path.join(import.meta.dirname, 'doubles', `${command}.sh`), path.join(bin, command))
  usePluginValidate(this, `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`)
})

Given('ほかの 3 つのプラグインの定義は正しい', function (this: HookWorld) {
  const failures = new Set(readFileSync(path.join(this.directory, 'claude-failures.txt'), 'utf8').split('\n'))
  assert.deepEqual(PLUGINS.filter(plugin => !failures.has(plugin)), PLUGINS.slice(1))
})

// claude の呼び出しの記録から、5 つの定義をすべて検証したことを確認する
const EVERY_VALIDATION = [...PLUGINS, '.'].map(target => `plugin validate --strict ${target}`)

Then('検証の失敗が 1 件も表示されない', function (this: HookWorld) {
  const result = { calls: calls(this), output: this.output }
  assert.deepEqual(result, { calls: EVERY_VALIDATION, output: '' })
})

Then('誤りのある 2 つの検証の結果だけが表示される', function (this: HookWorld) {
  const result = { calls: calls(this), output: this.output }
  const output = FAILED.map(target => `plugin-validate: ${target} の検証に失敗しました\n${target} の検証の結果\n`).join('')
  assert.deepEqual(result, { calls: EVERY_VALIDATION, output })
})

Then('pecot-visual の検証の結果が表示される', function (this: HookWorld) {
  shown(this, ['plugins/pecot-visual', 'frontmatter'])
})

Then('pecot-workflow の検証の結果が表示されない', function (this: HookWorld) {
  assert.ok(!this.output.includes('plugins/pecot-workflow'), this.output)
})

Then('Claude Code の不足が表示される', function (this: HookWorld) {
  shown(this, ['claude CLI not found'])
})
