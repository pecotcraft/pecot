/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { CiWorld } from './world.ts'
import { git, record, REPOSITORY, useReleaseRepository, writeFile } from './world.ts'

const PROJECTS = ['plugins/pecot-workflow', 'plugins/pecot-visual', 'plugins/pecot-tools', 'plugins/pecot-coordinator', 'libs/text-rules', 'libs/workflow-core', 'libs/actions']
const PROJECT_FILES = ['project.json', 'package.json', '.claude-plugin/plugin.json', '.mcp.json']
const WORKSPACE_FILES = ['nx.json', 'package.json', 'pnpm-workspace.yaml']
const WORKFLOW_DIRECTORIES = ['actions/workflows', 'plugins/pecot-workflow/cli/workflows']
const NEXT_WORKFLOW = 'actions/workflows/pecot-next.yml'
const MANIFESTS = new Map([
  ['pecot-workflow', 'plugins/pecot-workflow/.claude-plugin/plugin.json'],
  ['pecot-visual', 'plugins/pecot-visual/.claude-plugin/plugin.json'],
  ['pecot-coordinator', 'plugins/pecot-coordinator/.claude-plugin/plugin.json'],
  ['text-rules', 'libs/text-rules/package.json'],
  ['workflow-core', 'libs/workflow-core/package.json'],
  ['pecot-actions', 'libs/actions/package.json'],
])
const REFERENCE = /@pecot-actions\/v\d[\w.-]*/g

// バージョンを確認するファイルの、リリースの前の内容
const contents = new WeakMap<CiWorld, Map<string, string>>()

function repositoryOf(world: CiWorld): string {
  return path.join(world.directory, 'release-versions')
}

// 実物の nx.json と各 project の設定をコピーしたワークスペースを、一度だけ作成する
function workspace(world: CiWorld): string {
  const repository = repositoryOf(world)
  useReleaseRepository(world, 'versions')
  if (existsSync(path.join(repository, 'nx.json'))) return repository
  for (const file of WORKSPACE_FILES) cpSync(path.join(REPOSITORY, file), path.join(repository, file))
  for (const project of PROJECTS) {
    for (const file of PROJECT_FILES) {
      const source = path.join(REPOSITORY, project, file)
      if (existsSync(source)) cpSync(source, path.join(repository, project, file), { recursive: true })
    }
  }
  for (const directory of WORKFLOW_DIRECTORIES) cpSync(path.join(REPOSITORY, directory), path.join(repository, directory), { recursive: true })
  // nx.json の versionActions が、このリポの libs/repo/nx-release の処理を読み込む
  mkdirSync(path.join(repository, 'libs/repo'), { recursive: true })
  symlinkSync(path.join(REPOSITORY, 'libs/repo/nx-release'), path.join(repository, 'libs/repo/nx-release'))
  symlinkSync(path.join(REPOSITORY, 'node_modules'), path.join(repository, 'node_modules'))
  // npm パッケージの脆弱性の確認は、npm のレジストリに接続するので実行しない
  writeFile(path.join(repository, 'libs/repo/ci/bin/audit-mcp-dist.sh'), 'exit 0\n')
  writeFile(path.join(repository, '.gitignore'), 'node_modules\n.nx/cache\n.nx/workspace-data\n')
  return repository
}

function outputOf(world: CiWorld): string {
  return `${world.last.stdout}\n${world.last.stderr}`
}

function read(world: CiWorld, file: string): string {
  return readFileSync(path.join(workspace(world), file), 'utf8')
}

function versionOf(text: string): unknown {
  return record(JSON.parse(text))['version']
}

function setVersion(world: CiWorld, file: string, version: string): void {
  const text = read(world, file)
  const updated = text.replace(/"version": "[^"]*"/, () => `"version": "${version}"`)
  assert.equal(versionOf(updated), version)
  writeFile(path.join(workspace(world), file), updated)
}

function workflows(world: CiWorld): string[] {
  return WORKFLOW_DIRECTORIES.flatMap(directory => readdirSync(path.join(workspace(world), directory)).filter(name => name.endsWith('.yml')).map(name => path.posix.join(directory, name)))
}

// ディレクトリごとの、ワークフローが参照する action のバージョンの一覧
function references(world: CiWorld): Map<string, string[]> {
  const found = new Map<string, string[]>()
  for (const directory of WORKFLOW_DIRECTORIES) {
    const files = workflows(world).filter(file => file.startsWith(`${directory}/`))
    found.set(directory, [...new Set(files.flatMap(file => read(world, file).match(REFERENCE) ?? []))])
  }
  return found
}

function everyDirectory(reference: string): Map<string, string[]> {
  return new Map(WORKFLOW_DIRECTORIES.map(directory => [directory, [reference]]))
}

function referenceTo(version: string): string {
  return `@pecot-actions/v${version}`
}

// step にマニフェストの名前があれば、バージョンを記載するファイルの名前と比べる
function manifestOf(name: string, manifest?: string): string {
  const file = MANIFESTS.get(name)
  if (file === undefined) throw new Error(`マニフェストを決めていない配布物: ${name}`)
  assert.equal(path.basename(file), manifest ?? path.basename(file))
  return file
}

export function setReleaseVersion(world: CiWorld, name: string, version: string): void {
  setVersion(world, manifestOf(name), version)
}

export function assertReleaseVersion(world: CiWorld, name: string, version: string): void {
  const text = read(world, manifestOf(name))
  assert.equal(versionOf(text), version, outputOf(world))
}

// MCP サーバのあるプラグインのバージョンは、mcp-release.steps.ts の step で設定・確認する
Given(/^(text-rules|workflow-core|pecot-actions) のバージョンが、(\S+) になっている$/, function (this: CiWorld, name: string, version: string) {
  setReleaseVersion(this, name, version)
})

Given(/^(\S+) の `([^`]+)` のバージョンが、(\S+) になっている$/, function (this: CiWorld, name: string, manifest: string, version: string) {
  setVersion(this, manifestOf(name, manifest), version)
})

Given(/^リリースの設定で、(\S+) の順番が (\S+) より前になっている$/, function (this: CiWorld, first: string, second: string) {
  const nx = record(JSON.parse(read(this, 'nx.json')))
  const release = record(nx['release'])
  const groups = Object.entries(record(release['groups']))
  const moved = groups.filter(([name]) => name === first)
  const rest = groups.filter(([name]) => name !== first)
  const index = rest.findIndex(([name]) => name === second)
  assert.ok(moved.length === 1 && index !== -1, `リリースグループが無い: ${first}・${second}`)
  release['groups'] = Object.fromEntries([...rest.slice(0, index), ...moved, ...rest.slice(index)])
  writeFile(path.join(workspace(this), 'nx.json'), `${JSON.stringify(nx, undefined, 2)}\n`)
})

Given(/^main に、(\S+) を (minor|patch) に指定した version plan (?:だけ)?がある$/, function (this: CiWorld, group: string, bump: string) {
  writeFile(path.join(workspace(this), '.nx/version-plans', `${group}.md`), `---\n${group}: ${bump}\n---\n\n変更を記載。\n`)
})

Given(/^利用者に配布するワークフローが、action の (\S+) を参照している$/, function (this: CiWorld, version: string) {
  const reference = referenceTo(version)
  for (const file of workflows(this)) writeFile(path.join(workspace(this), file), read(this, file).replaceAll(REFERENCE, () => reference))
  assert.deepEqual(references(this), everyDirectory(reference))
})

Given(/^別のワークフローが、action の (\S+) を参照している$/, function (this: CiWorld, version: string) {
  const text = `jobs:\n  next:\n    steps:\n      - uses: pecotcraft/pecot/actions/github-ops${referenceTo(version)}\n`
  writeFile(path.join(workspace(this), NEXT_WORKFLOW), text)
  this.values.set('NEXT', text)
})

When('開発者が、本番のリリースを開始する', function (this: CiWorld) {
  const repository = workspace(this)
  git(repository, ['init', '-q', '-b', 'main'])
  git(repository, ['add', '-A'])
  git(repository, ['commit', '-q', '-m', 'chore: main'])
  git(repository, ['checkout', '-q', '--detach'])
  contents.set(this, new Map(git(repository, ['ls-files', '*.json']).split('\n').map(file => [file, read(this, file)])))
  // 実行中の nx の task の環境変数を、一時のワークスペースの nx に渡さない
  const inherited = Object.keys(process.env).flatMap(name => name.startsWith('NX_') ? ['-u', name] : [])
  const nx = path.join(REPOSITORY, 'node_modules/nx/dist/bin/nx.js')
  const { status } = this.run('env', [...inherited, 'NX_DAEMON=false', process.execPath, nx, 'release', 'version', '--verbose'], repository)
  assert.equal(status, 0, outputOf(this))
})

Then(/^(text-rules|workflow-core|pecot-actions) のバージョンが、(\S+) になる$/, function (this: CiWorld, name: string, version: string) {
  assertReleaseVersion(this, name, version)
})

Then(/^(\S+) の `([^`]+)` のバージョンが、(\S+) になる$/, function (this: CiWorld, name: string, manifest: string, version: string) {
  const text = read(this, manifestOf(name, manifest))
  assert.equal(versionOf(text), version, outputOf(this))
})

Then(/^(\S+) の `([^`]+)` のほかの項目が変わらない$/, function (this: CiWorld, name: string, manifest: string) {
  const file = manifestOf(name, manifest)
  const { version: _before, ...before } = record(JSON.parse(contents.get(this)?.get(file) ?? '{}'))
  const { version: _after, ...after } = record(JSON.parse(read(this, file)))
  assert.deepEqual(after, before)
})

Then(/^利用者に配布するワークフローが、action の (\S+) を参照する$/, function (this: CiWorld, version: string) {
  assert.deepEqual(references(this), everyDirectory(referenceTo(version)), outputOf(this))
})

Then(/^別のワークフローが、action の (\S+) を参照したままになる$/, function (this: CiWorld, version: string) {
  const text = read(this, NEXT_WORKFLOW)
  assert.ok(text.includes(referenceTo(version)) && text === this.value('NEXT'), outputOf(this))
})
