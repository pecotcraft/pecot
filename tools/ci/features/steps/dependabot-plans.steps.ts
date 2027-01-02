/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import { commitFiles, pullOf } from './dependabot-pull.ts'
import type { Author, Dependency, PullCommit, Section } from './dependabot-pull.ts'
import { resultOf } from './mcp-release-repository.ts'
import type { CiWorld } from './world.ts'
import { clearNxVariables, git, record, REPOSITORY, writeFile } from './world.ts'

const SCRIPT = 'tools/ci/bin/dependabot-plans.cjs'
const PLANS = '.nx/version-plans'
const PREVIEWS = '.pecot/tmp/dependabot-plans'
const PULL_REQUEST = '5'
const MANIFESTS = new Map([
  ['pecot-tools', 'plugins/pecot-tools/cli/package.json'],
  ['pecot-workflow', 'plugins/pecot-workflow/cli/package.json'],
  ['pecot-visual', 'plugins/pecot-visual/assets/slidev/package.json'],
  ['pecot-actions', 'packages/pecot-actions/package.json'],
])
const DIST = 'packages/pecot-actions/github-ops/dist/index.js'
const REPOSITORY_WORKFLOW = '.github/workflows/pecot-review.yml'
const WORKFLOWS = ['packages/pecot-actions/workflows/pecot-review.yml', 'plugins/pecot-workflow/cli/workflows/pecot-review.yml']
const ACTION = 'anthropics/claude-code-action'
const ACTION_UPDATE: Update = { name: ACTION, from: '1.0.278', to: '1.0.290', type: 'direct:production' }
// 利用者に配布する依存 b が使用する、別のパッケージ
const TRANSITIVE_UPDATE: Update = { name: 'c', from: '2.0.0', to: '3.0.0', type: 'indirect' }
const BEFORE = '1.0.0'
const AFTER = '1.1.0'

interface Update {
  readonly name: string
  readonly from: string
  readonly to: string
  readonly type: 'direct:production' | 'direct:development' | 'indirect'
}

function repositoryOf(world: CiWorld): string {
  return path.join(world.directory, 'repository')
}

function manifestOf(group: string): string {
  const file = MANIFESTS.get(group)
  if (file === undefined) throw new Error(`package.json を決めていないリリースグループ: ${group}`)
  return file
}

function names(list: string): string[] {
  return list.matchAll(/`([^`]+)`/g).map(([, name = '']) => name).toArray()
}

// package.json の文に、依存の指定を 1 つ記載する
function declare(text: string | undefined, section: Section, name: string, specifier: string): string {
  const parsed = record(JSON.parse(text ?? '{"name": "package"}'))
  const manifest = new Map(Object.entries(parsed))
  const entries = record(manifest.get(section) ?? {})
  const declared = new Map(Object.entries(entries))
  manifest.set(section, Object.fromEntries(declared.set(name, specifier)))
  return `${JSON.stringify(Object.fromEntries(manifest), undefined, 2)}\n`
}

// Dependabot が作成する commit のメッセージ
function message(directory: string, updates: readonly Update[]): string {
  const [first] = updates
  const subject = first !== undefined && updates.length === 1
    ? `build(deps): bump ${first.name} from ${first.from} to ${first.to} in ${directory}`
    : `build(deps): bump the dependencies group in ${directory} with ${String(updates.length)} updates`
  return [
    subject,
    '',
    ...updates.map(update => `Updates \`${update.name}\` from ${update.from} to ${update.to}`),
    '',
    '---',
    'updated-dependencies:',
    ...updates.flatMap(update => [
      `- dependency-name: ${update.name}`,
      `  dependency-version: ${update.to}`,
      `  dependency-type: ${update.type}`,
    ]),
    '...',
    '',
    'Signed-off-by: dependabot[bot] <support@github.com>',
    `Pull-Request: ${PULL_REQUEST}`,
    '',
  ].join('\n')
}

// main の package.json に、依存を記載する
function depend(world: CiWorld, dependency: Dependency): void {
  pullOf(world).dependencies.push(dependency)
  for (const file of dependency.files) pullOf(world).base.set(file, declare(pullOf(world).base.get(file), dependency.section, dependency.name, `^${dependency.version}`))
}

function dependencyOf(world: CiWorld, name: string): Dependency {
  const found = pullOf(world).dependencies.find(dependency => dependency.name === name)
  if (found === undefined) throw new Error(`Given に無い依存: ${name}`)
  return found
}

// main にある依存を更新する Dependabot の commit を、PR に追加する
function bump(world: CiWorld, updated: readonly string[], to: string): void {
  const dependencies = updated.map(name => dependencyOf(world, name))
  const changed = new Map<string, string>()
  for (const { name, section, files } of dependencies) {
    for (const file of files) changed.set(file, declare(changed.get(file) ?? pullOf(world).latest.get(file) ?? pullOf(world).base.get(file), section, name, `^${to}`))
  }
  const updates = dependencies.map(({ name, version, section }): Update => ({ name, from: version, to, type: section === 'dependencies' ? 'direct:production' : 'direct:development' }))
  const [file = '', ...others] = changed.keys()
  const directory = others.length === 0 ? path.posix.join('/', path.dirname(file)) : '/'
  commit(world, { author: 'dependabot', message: message(directory, updates), files: Object.fromEntries(changed) })
}

// group の依存 b が、別のパッケージを使用する pnpm-lock.yaml
function lock(group: string, version: string): string {
  return [
    'lockfileVersion: \'9.0\'',
    'settings:',
    '  autoInstallPeers: true',
    'importers:',
    `  ${path.dirname(manifestOf(group))}:`,
    '    dependencies:',
    '      b:',
    '        specifier: ^1.0.0',
    '        version: 1.0.0',
    'snapshots:',
    '  b@1.0.0:',
    '    dependencies:',
    `      ${TRANSITIVE_UPDATE.name}: ${version}`,
    `  ${TRANSITIVE_UPDATE.name}@${version}: {}`,
    '',
  ].join('\n')
}

function commit(world: CiWorld, added: PullCommit): void {
  pullOf(world).commits.push(added)
  const { removed = [] } = added
  for (const file of removed) pullOf(world).latest.delete(file)
  for (const [file, content] of Object.entries(added.files)) pullOf(world).latest.set(file, content)
}

function workflow(version: string): string {
  return `jobs:\n  review:\n    steps:\n      - uses: ${ACTION}@v${version}\n`
}

function planFile(frontmatter: string, body: string): string {
  return `---\n${frontmatter}\n---\n\n${body}\n`
}

// dependabot-plans が作成する version plan の名前。リリースグループが 2 つ以上あれば、名前の末尾に付ける
function planName(group?: string): string {
  return `${PULL_REQUEST}-dependabot-deps${group === undefined ? '' : `-${group}`}.md`
}

function addPlan(world: CiWorld, name: string, content: string, author: Author, removed: readonly string[] = []): void {
  const file = path.posix.join(PLANS, name)
  commit(world, { author, message: 'chore(repo): version plan を追加する\n', files: Object.fromEntries([[file, content]]), removed: removed.map(old => path.posix.join(PLANS, old)) })
}

function addAutomaticPlan(world: CiWorld, group: string): void {
  addPlan(world, planName(), planFile(`${group}: patch`, '依存パッケージを更新。'), 'github-actions')
}

function plans(world: CiWorld): string[] {
  const directory = path.join(repositoryOf(world), PLANS)
  return existsSync(directory) ? readdirSync(directory).toSorted((a, b) => a.localeCompare(b)) : []
}

// When の操作で作成された version plan のファイル名
function created(world: CiWorld): string[] {
  return plans(world).filter(name => !pullOf(world).latest.has(path.posix.join(PLANS, name)))
}

function readPlan(world: CiWorld, name: string): { frontmatter: string, body: string[] } {
  const text = readFileSync(path.join(repositoryOf(world), PLANS, name), 'utf8')
  const [, frontmatter = '', body = ''] = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(text) ?? []
  return { frontmatter, body: body.trimEnd().split('\n') }
}

function createdBody(world: CiWorld): string[] {
  const [name, ...rest] = created(world)
  if (name === undefined || rest.length > 0) throw new Error(`作成された version plan が 1 つではない: ${created(world).join(', ')}\n${resultOf(world).output}`)
  return readPlan(world, name).body
}

// main と PR の commit を作成し、commit していない変更を作業ツリーに書き込む
function createRepository(world: CiWorld): void {
  const repository = world.subdirectory('repository')
  git(repository, ['init', '-q', '-b', 'main'])
  commitFiles(repository, Object.fromEntries(pullOf(world).base), 'chore: main\n')
  git(repository, ['update-ref', 'refs/remotes/origin/main', 'HEAD'])
  git(repository, ['switch', '-q', '-c', 'pull-request'])
  for (const added of pullOf(world).commits) {
    const { removed = [] } = added
    for (const file of removed) rmSync(path.join(repository, file))
    const sha = commitFiles(repository, added.files, added.message, added.author)
    if (added.author === 'dependabot') world.values.set('DEPENDABOT', sha)
  }
  for (const [file, content] of pullOf(world).pending) writeFile(path.join(repository, file), content)
}

function runPlans(world: CiWorld, arguments_: readonly string[]): void {
  clearNxVariables()
  world.run(process.execPath, [path.join(REPOSITORY, SCRIPT), ...arguments_], repositoryOf(world))
}

// dependabot-commit.yml が、PR の作成と push のたびに実行する処理
function createPlans(world: CiWorld): void {
  createRepository(world)
  runPlans(world, ['--pr', PULL_REQUEST, '--base', 'origin/main'])
}

Given(/^(.+) が、(`.+`) の (\S+) を利用者に配布している$/, function (this: CiWorld, groups: string, list: string, version: string) {
  const files = groups.split(' と ').map(group => manifestOf(group))
  for (const name of names(list)) depend(this, { name, version, section: 'dependencies', files })
})

Given(/^(\S+) が利用者に配布する依存が、別のパッケージを使用している$/, function (this: CiWorld, group: string) {
  depend(this, { name: 'b', version: BEFORE, section: 'dependencies', files: [manifestOf(group)] })
  pullOf(this).base.set('pnpm-lock.yaml', lock(group, TRANSITIVE_UPDATE.from))
  this.values.set('GROUP', group)
})

Given(/^(\S+) の開発用の依存に、`([^`]+)` がある$/, function (this: CiWorld, group: string, name: string) {
  depend(this, { name, version: BEFORE, section: 'devDependencies', files: [manifestOf(group)] })
})

Given(/^リポジトリのルートの依存に、`([^`]+)` がある$/, function (this: CiWorld, name: string) {
  depend(this, { name, version: BEFORE, section: 'devDependencies', files: ['package.json'] })
})

Given(/^pecot-visual の npm パッケージが、`([^`]+)` を利用者の環境にインストールする$/, function (this: CiWorld, name: string) {
  const script = path.join(REPOSITORY, 'plugins/pecot-visual/cli/bin/dist-manifest.mjs')
  const output = execFileSync(process.execPath, [script, path.join(REPOSITORY, 'plugins/pecot-visual'), '0.0.0', REPOSITORY], { encoding: 'utf8' })
  const { dependencies } = record(JSON.parse(output))
  assert.ok(Object.hasOwn(record(dependencies), name))
})

Given(/^`[^`]+` の更新で、利用者に配布する action の `dist` が(変わる|変わらない)$/, function (this: CiWorld, state: string) {
  pullOf(this).base.set(DIST, 'main\n')
  if (state === '変わる') pullOf(this).pending.set(DIST, 'rebuilt\n')
})

Given('pecot-actions と pecot-workflow が利用者に配布するワークフローが、同じ action を使用している', function (this: CiWorld) {
  for (const file of [REPOSITORY_WORKFLOW, ...WORKFLOWS]) pullOf(this).base.set(file, workflow(ACTION_UPDATE.from))
})

Given('リポジトリに、`pnpm-lock.yaml` が無い', function (this: CiWorld) {
  pullOf(this).base.delete('pnpm-lock.yaml')
})

Given(/^Dependabot の PR が、(\S+) が利用者に配布する `([^`]+)` を更新している$/, function (this: CiWorld, group: string, name: string) {
  depend(this, { name, version: BEFORE, section: 'dependencies', files: [manifestOf(group)] })
  bump(this, [name], AFTER)
})

Given(/^Dependabot の PR が、(\S+) が利用者に配布する `([^`]+)` を、(\S+) から (\S+) に更新している$/, function (this: CiWorld, group: string, name: string, from: string, to: string) {
  depend(this, { name, version: from, section: 'dependencies', files: [manifestOf(group)] })
  bump(this, [name], to)
})

Given(/^Dependabot の PR が、(\S+) の開発用の `([^`]+)` を更新している$/, function (this: CiWorld, group: string, name: string) {
  depend(this, { name, version: BEFORE, section: 'devDependencies', files: [manifestOf(group)] })
  bump(this, [name], AFTER)
})

Given('Dependabot の PR に、自動で作成した version plan がある', function (this: CiWorld) {
  depend(this, { name: 'commander', version: BEFORE, section: 'dependencies', files: [manifestOf('pecot-tools')] })
  bump(this, ['commander'], AFTER)
  addAutomaticPlan(this, 'pecot-tools')
})

Given(/^PR に、自動で作成した (\S+) の version plan がある$/, function (this: CiWorld, group: string) {
  addAutomaticPlan(this, group)
})

Given(/^開発者が、(\S+) の version plan のファイル名を `([^`]+)` に変更した$/, function (this: CiWorld, group: string, name: string) {
  addAutomaticPlan(this, group)
  const automatic = path.posix.join(PLANS, planName())
  addPlan(this, name, pullOf(this).latest.get(automatic) ?? '', 'developer', [planName()])
})

Given('PR に、build し直した action の `dist` がある', function (this: CiWorld) {
  pullOf(this).base.set(DIST, 'main\n')
  commit(this, { author: 'github-actions', message: 'chore(repo): dist を build し直す\n', files: { [DIST]: 'rebuilt\n' } })
})

Given('PR に、開発者の commit が無い', function (this: CiWorld) {
  assert.ok(pullOf(this).commits.every(({ author }) => author !== 'developer'))
})

When(/^Dependabot が、(`[^`]+`) を (\S+) に更新する PR を作成する$/, function (this: CiWorld, list: string, version: string) {
  bump(this, names(list), version)
  createPlans(this)
})

When(/^Dependabot が、(`.+`) を別々の commit で (\S+) に更新する PR を作成する$/, function (this: CiWorld, list: string, version: string) {
  for (const name of names(list)) bump(this, [name], version)
  createPlans(this)
})

When(/^Dependabot が、(\d+) 件の依存を (\S+) に更新する PR を作成する$/, function (this: CiWorld, count: string, version: string) {
  assert.equal(pullOf(this).dependencies.length, Number(count))
  bump(this, pullOf(this).dependencies.map(({ name }) => name), version)
  createPlans(this)
})

When(/^Dependabot が、(`[^`]+`) だけを更新する PR を作成する$/, function (this: CiWorld, list: string) {
  bump(this, names(list), AFTER)
  createPlans(this)
})

When('Dependabot が、その別のパッケージだけを更新する PR を作成する', function (this: CiWorld) {
  const files = pullOf(this).base.has('pnpm-lock.yaml') ? { 'pnpm-lock.yaml': lock(this.value('GROUP'), TRANSITIVE_UPDATE.to) } : {}
  commit(this, { author: 'dependabot', message: message('/', [TRANSITIVE_UPDATE]), files })
  createPlans(this)
})

When('Dependabot が、その action を更新する PR を作成する', function (this: CiWorld) {
  const updated = workflow(ACTION_UPDATE.to)
  commit(this, { author: 'dependabot', message: message('/', [ACTION_UPDATE]), files: { [REPOSITORY_WORKFLOW]: updated } })
  // dependabot-commit.yml は、version plan を作成する前に、利用者に配布するワークフローを同じバージョンに書き換える
  for (const file of WORKFLOWS) pullOf(this).pending.set(file, updated)
  createPlans(this)
})

When('開発者が、version plan の本文を修正して PR に push する', function (this: CiWorld) {
  this.values.set('DEVELOPER_PLAN', planFile('pecot-tools: patch', '開発者が修正した本文。'))
  addPlan(this, planName(), this.value('DEVELOPER_PLAN'), 'developer')
  createPlans(this)
})

When(/^(?:PR の必須のチェック|開発者)が、version plan の不足を確認する$/, function (this: CiWorld) {
  createRepository(this)
  const [base = '', head = ''] = ['main', 'pull-request'].map(branch => git(repositoryOf(this), ['rev-parse', branch]))
  runPlans(this, ['--check', '--base', base, '--head', head])
})

When('開発者が、version plan の内容を追加の前に確認する', function (this: CiWorld) {
  createRepository(this)
  runPlans(this, ['--pr', PULL_REQUEST, '--base', 'origin/main', '--dry-run'])
})

When('開発者が、比較の基準にするブランチを指定せずに、version plan を作成する', function (this: CiWorld) {
  createRepository(this)
  runPlans(this, ['--pr', PULL_REQUEST])
})

Then(/^(\S+) を (\S+) に指定した version plan が、1 つだけ作成される$/, function (this: CiWorld, group: string, level: string) {
  assert.deepEqual(created(this), [planName()], resultOf(this).output)
  assert.equal(readPlan(this, planName()).frontmatter, `${group}: ${level}`)
})

Then(/^(\S+) と (\S+) の version plan が、1 つずつ作成される$/, function (this: CiWorld, first: string, second: string) {
  const groups = [first, second]
  const expected = groups.map(group => planName(group))
  assert.deepEqual(created(this), expected, resultOf(this).output)
  for (const group of groups) assert.equal(readPlan(this, planName(group)).frontmatter, `${group}: patch`)
})

Then(/^version plan が(?:作成|、PR に追加)されない$/, function (this: CiWorld) {
  assert.deepEqual(created(this), [], resultOf(this).output)
})

Then(/^version plan の本文が「(.+)」になる$/, function (this: CiWorld, body: string) {
  assert.deepEqual(createdBody(this), [body])
})

Then(/^version plan の本文の (\d) 行目が「(.+)」になる$/, function (this: CiWorld, line: string, text: string) {
  assert.equal(createdBody(this).at(Number(line) - 1), text)
})

Then(/^version plan の本文が (\d) 行になる$/, function (this: CiWorld, lines: string) {
  assert.equal(createdBody(this).length, Number(lines))
})

Then('version plan の本文が、開発者が修正した内容のままになる', function (this: CiWorld) {
  const text = readFileSync(path.join(repositoryOf(this), PLANS, planName()), 'utf8')
  assert.equal(text, this.value('DEVELOPER_PLAN'))
})

Then('version plan のパスが表示される', function (this: CiWorld) {
  const file = path.join(repositoryOf(this), PREVIEWS, planName())
  assert.ok(resultOf(this).output.split('\n').includes(file), resultOf(this).output)
})

Then('使い方が表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('使い方: dependabot-plans.cjs --pr <N> --base <ref>'), resultOf(this).output)
})

Then('不足の原因として、action の `dist` の変更が表示される', function (this: CiWorld) {
  assert.ok(resultOf(this).output.includes('pecot-actions の version plan がありません（packages/pecot-actions/*/dist が変わっています）'), resultOf(this).output)
})

Then(/^Dependabot の commit と一緒に、「(.+)」が表示される$/, function (this: CiWorld, text: string) {
  assert.ok(resultOf(this).output.split('\n').includes(`${this.value('DEPENDABOT').slice(0, 7)}: ${text}`), resultOf(this).output)
})

Then('確認が成功する', function (this: CiWorld) {
  assert.equal(this.last.status, 0, resultOf(this).output)
})

Then(/^(?:version plan の作成|確認)が、終了コード (\d) で終了する$/, function (this: CiWorld, status: string) {
  assert.equal(this.last.status, Number(status), resultOf(this).output)
})
