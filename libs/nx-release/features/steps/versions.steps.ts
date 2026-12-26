/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { cpSync, existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { NxReleaseWorld } from './world.ts'
import { commitFiles, git, record, REPOSITORY, writeFile } from './world.ts'

const PROJECTS = ['plugins/pecot-workflow', 'plugins/pecot-visual', 'plugins/pecot-tools', 'plugins/pecot-coordinator', 'libs/text-rules', 'libs/workflow-core', 'libs/actions']
const PROJECT_FILES = ['project.json', 'package.json', '.claude-plugin/plugin.json', '.mcp.json']
const WORKSPACE_FILES = ['nx.json', 'package.json', 'pnpm-workspace.yaml']
const WORKFLOW_DIRECTORIES = ['actions/workflows', 'plugins/pecot-workflow/cli/workflows']
const ACTIONS_MANIFEST = 'libs/actions/package.json'
const REFERENCE = /@pecot-actions\/v\d[\w.-]*/g

// 実物の nx.json と各 project の設定をコピーしたワークスペースを、一度だけ作成する
function workspace(world: NxReleaseWorld): string {
  const { repository } = world
  if (existsSync(path.join(repository, 'nx.json'))) return repository
  for (const file of WORKSPACE_FILES) cpSync(path.join(REPOSITORY, file), path.join(repository, file))
  for (const project of PROJECTS) {
    for (const file of PROJECT_FILES) {
      const source = path.join(REPOSITORY, project, file)
      if (existsSync(source)) cpSync(source, path.join(repository, project, file), { recursive: true })
    }
  }
  for (const directory of WORKFLOW_DIRECTORIES) cpSync(path.join(REPOSITORY, directory), path.join(repository, directory), { recursive: true })
  // nx.json の versionActions が、このリポの libs/nx-release の処理を読み込む
  symlinkSync(path.join(REPOSITORY, 'libs/nx-release'), path.join(repository, 'libs/nx-release'))
  symlinkSync(path.join(REPOSITORY, 'node_modules'), path.join(repository, 'node_modules'))
  // npm パッケージの脆弱性の確認は、npm のレジストリに接続するので実行しない
  writeFile(path.join(repository, 'libs/ci/bin/audit-mcp-dist.sh'), 'exit 0\n')
  writeFile(path.join(repository, '.gitignore'), 'node_modules\n.nx/cache\n.nx/workspace-data\n')
  return repository
}

function read(world: NxReleaseWorld, file: string): string {
  return readFileSync(path.join(workspace(world), file), 'utf8')
}

function versionOf(text: string): unknown {
  return record(JSON.parse(text))['version']
}

function setVersion(world: NxReleaseWorld, file: string, version: string): void {
  const text = read(world, file)
  const updated = text.replace(/"version": "[^"]*"/, () => `"version": "${version}"`)
  assert.equal(versionOf(updated), version)
  writeFile(path.join(world.repository, file), updated)
}

function workflows(world: NxReleaseWorld): string[] {
  return WORKFLOW_DIRECTORIES.flatMap(directory => readdirSync(path.join(workspace(world), directory)).filter(name => name.endsWith('.yml')).map(name => path.posix.join(directory, name)))
}

// ディレクトリごとの、ワークフローが参照する action のバージョンの一覧
function references(world: NxReleaseWorld): Map<string, string[]> {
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

Given(/^`([^`]+)` のバージョンが (\S+) になっている$/, function (this: NxReleaseWorld, file: string, version: string) {
  setVersion(this, file, version)
})

Given(/^`nx\.json` のリリースグループの並びで、(\S+) が (\S+) より前にある$/, function (this: NxReleaseWorld, first: string, second: string) {
  const nx = record(JSON.parse(read(this, 'nx.json')))
  const release = record(nx['release'])
  const groups = Object.entries(record(release['groups']))
  const moved = groups.filter(([name]) => name === first)
  const rest = groups.filter(([name]) => name !== first)
  const index = rest.findIndex(([name]) => name === second)
  assert.ok(moved.length === 1 && index !== -1, `リリースグループが無い: ${first}・${second}`)
  release['groups'] = Object.fromEntries([...rest.slice(0, index), ...moved, ...rest.slice(index)])
  writeFile(path.join(this.repository, 'nx.json'), `${JSON.stringify(nx, undefined, 2)}\n`)
})

Given(/^main に、(\S+) を (minor|patch) に指定した version plan (?:だけ)?がある$/, function (this: NxReleaseWorld, group: string, bump: string) {
  writeFile(path.join(workspace(this), '.nx/version-plans', `${group}.md`), `---\n${group}: ${bump}\n---\n\n変更を記載。\n`)
})

Given(/^利用者に配布するワークフローが、`@pecot-actions\/v(\S+)` を参照している$/, function (this: NxReleaseWorld, version: string) {
  setVersion(this, ACTIONS_MANIFEST, version)
  const reference = `@pecot-actions/v${version}`
  for (const file of workflows(this)) writeFile(path.join(this.repository, file), read(this, file).replaceAll(REFERENCE, () => reference))
  assert.deepEqual(references(this), everyDirectory(reference))
})

Given(/^`actions\/workflows\/` のワークフローに、`(@pecot-actions\/v\S+)` への参照がある$/, function (this: NxReleaseWorld, reference: string) {
  const file = path.join(workspace(this), 'actions/workflows/pecot-next.yml')
  writeFile(file, `jobs:\n  next:\n    steps:\n      - uses: pecotcraft/pecot/actions/github-ops${reference}\n`)
  this.values.set('NEXT', readFileSync(file, 'utf8'))
})

When('開発者が、`release.yml` を本番で実行する', function (this: NxReleaseWorld, input: string) {
  const repository = workspace(this)
  git(repository, ['init', '-q', '-b', 'main'])
  this.values.set('SHA', commitFiles(repository, {}, 'chore: main\n'))
  const inputs = record(JSON.parse(this.fill(input)))
  assert.equal(inputs['dry-run'], false)
  git(repository, ['checkout', '-q', '--detach', String(inputs['sha'])])
  for (const file of git(repository, ['ls-files', '*.json']).split('\n')) this.before.set(file, read(this, file))
  this.run(process.execPath, [path.join(REPOSITORY, 'node_modules/nx/dist/bin/nx.js'), 'release', 'version', '--verbose'])
})

Then(/^(?:リリースのコミット|同じコミット)で、`([^`]+)` のバージョンが (\S+) になる$/, function (this: NxReleaseWorld, file: string, version: string) {
  assert.equal(versionOf(read(this, file)), version, this.output)
})

Then(/^`([^`]+)` のほかの項目が変更されない$/, function (this: NxReleaseWorld, file: string) {
  const { version: _before, ...before } = record(JSON.parse(this.before.get(file) ?? '{}'))
  const { version: _after, ...after } = record(JSON.parse(read(this, file)))
  assert.deepEqual(after, before)
})

Then(/^(?:リリースのコミット|同じコミット)で、利用者に配布するワークフローが、`(@pecot-actions\/v\S+)` を参照する$/, function (this: NxReleaseWorld, reference: string) {
  assert.deepEqual(references(this), everyDirectory(reference), this.output)
})

Then(/^`actions\/workflows\/` のワークフローの `(@pecot-actions\/v\S+)` への参照が変更されない$/, function (this: NxReleaseWorld, reference: string) {
  const text = read(this, 'actions/workflows/pecot-next.yml')
  assert.ok(text.includes(reference) && text === this.value('NEXT'), this.output)
})
