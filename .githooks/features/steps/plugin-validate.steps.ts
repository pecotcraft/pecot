/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Given, Then, When, World, setDefaultTimeout, setWorldConstructor } from '@cucumber/cucumber'

// claude plugin validate を 5 つの対象に実行するので、既定の 5 秒では足りない
setDefaultTimeout(120 * 1000)

const REPOSITORY = path.resolve(import.meta.dirname, '../../..')
const PLUGINS = ['plugins/pecot-workflow', 'plugins/pecot-visual', 'plugins/pecot-tools', 'plugins/pecot-coordinator']

class HookWorld extends World {
  directory = ''
  // 最小構成のリポジトリ
  repository = ''
  // hook に渡す PATH。空なら、呼び出し元の PATH に、引数を記録する claude を重ねる
  path = ''
  status = -1
  output = ''

  get calls(): readonly string[] {
    const log = path.join(this.directory, 'claude-calls.log')
    return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(line => line !== '') : []
  }
}

setWorldConstructor(HookWorld)

After(function (this: HookWorld) {
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
})

function which(command: string): string {
  return execFileSync('bash', ['-c', `command -v ${command}`], { encoding: 'utf8' }).trim()
}

function skillFile(repository: string, plugin: string): string {
  const name = path.basename(plugin)
  return path.join(repository, plugin, 'skills', `${name}-skill`, 'SKILL.md')
}

// 4 つのプラグインと marketplace.json だけの、最小構成のリポジトリを作成する
function createMarketplace(world: HookWorld): void {
  const created = mkdtempSync(path.join(tmpdir(), 'githooks-features-'))
  world.directory = realpathSync(created)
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

When('開発者が、プラグインの `SKILL.md` を変更して commit する', function (this: HookWorld, command: string) {
  runHook(this, command)
})

When('開発者が、その `SKILL.md` を commit する', function (this: HookWorld, command: string) {
  runHook(this, command)
})

Then('plugin-validate が、すべてのプラグインとマーケットプレイスの定義を `claude plugin validate --strict` で検証する', function (this: HookWorld) {
  assert.deepEqual(this.calls, [...PLUGINS, '.'].map(target => `plugin validate --strict ${target}`))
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
