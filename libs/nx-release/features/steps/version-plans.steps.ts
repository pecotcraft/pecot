/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

import { Given, Then, When } from '@cucumber/cucumber'

import type { Author, NxReleaseWorld, PullCommit } from './world.ts'
import { commitFiles, git, record, REPOSITORY, writeFile } from './world.ts'

const PLANS = '.nx/version-plans'
const MANIFESTS = new Map([
  ['pecot-tools', 'plugins/pecot-tools/cli/package.json'],
  ['pecot-workflow', 'plugins/pecot-workflow/cli/package.json'],
  ['pecot-visual', 'plugins/pecot-visual/assets/slidev/package.json'],
  ['pecot-actions', 'libs/actions/package.json'],
])
const DIST = 'actions/github-ops/dist/index.js'
const WORKFLOWS = ['actions/workflows/pecot-review.yml', 'plugins/pecot-workflow/cli/workflows/pecot-review.yml']
const ACTION = 'anthropics/claude-code-action'

type Section = 'dependencies' | 'devDependencies'

interface Update {
  readonly name: string
  readonly from: string
  readonly to: string
  readonly type: 'direct:production' | 'direct:development' | 'indirect'
}

function manifestOf(group: string): string {
  const file = MANIFESTS.get(group)
  if (file === undefined) throw new Error(`package.json を決めていないリリースグループ: ${group}`)
  return file
}

function isSection(value: string): value is Section {
  return value === 'dependencies' || value === 'devDependencies'
}

function sectionOf(value: string): Section {
  if (!isSection(value)) throw new Error(`依存の種類ではない: ${value}`)
  return value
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
function message(pullRequest: string, directory: string, updates: readonly Update[]): string {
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
    `Pull-Request: ${pullRequest}`,
    '',
  ].join('\n')
}

function updateOf(name: string, type: Update['type'], from = '1.0.0', to = '1.1.0'): Update {
  return { name, from, to, type }
}

function typeOf(section: Section): Update['type'] {
  return section === 'dependencies' ? 'direct:production' : 'direct:development'
}

// main の package.json に更新の前の指定を記載し、更新の後の指定にする Dependabot の commit を PR に追加する
function bump(world: NxReleaseWorld, pullRequest: string, files: readonly string[], section: Section, updates: readonly Update[], directory: string): void {
  const changed = new Map<string, string>()
  for (const file of files) {
    for (const update of updates) world.base.set(file, declare(world.base.get(file), section, update.name, `^${update.from}`))
    let text = world.latest.get(file) ?? world.base.get(file)
    for (const update of updates) text = declare(text, section, update.name, `^${update.to}`)
    changed.set(file, text ?? '')
  }
  commit(world, { author: 'dependabot', message: message(pullRequest, directory, updates), files: Object.fromEntries(changed) })
}

// pecot-tools の依存 b が、パッケージ c に依存する pnpm-lock.yaml
function lock(group: string, name: string, version: string): string {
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
    `      ${name}: ${version}`,
    `  ${name}@${version}: {}`,
    '',
  ].join('\n')
}

function commit(world: NxReleaseWorld, added: PullCommit): void {
  world.commits.push(added)
  for (const [file, content] of Object.entries(added.files)) world.latest.set(file, content)
}

function workflow(version: string): string {
  return `jobs:\n  review:\n    steps:\n      - uses: ${ACTION}@v${version}\n`
}

function planFile(frontmatter: string, body: string): string {
  return `---\n${frontmatter}\n---\n\n${body}\n`
}

function addPlan(world: NxReleaseWorld, name: string, content: string, author: Author): void {
  const file = path.posix.join(PLANS, path.basename(name))
  commit(world, { author, message: 'chore(repo): version plan を追加する\n', files: Object.fromEntries([[file, content]]) })
}

function plans(world: NxReleaseWorld): string[] {
  const directory = path.join(world.repository, PLANS)
  return existsSync(directory) ? readdirSync(directory).toSorted((a, b) => a.localeCompare(b)) : []
}

// When のコマンドが作成した version plan のファイル名
function created(world: NxReleaseWorld): string[] {
  return plans(world).filter(name => !world.latest.has(path.posix.join(PLANS, name)))
}

function createdPlan(world: NxReleaseWorld): { frontmatter: string, body: string[] } {
  const [name, ...rest] = created(world)
  if (name === undefined || rest.length > 0) throw new Error(`作成された version plan が 1 つではない: ${created(world).join(', ')}\n${world.output}`)
  const text = readFileSync(path.join(world.repository, PLANS, name), 'utf8')
  const [, frontmatter = '', body = ''] = /^---\n([\s\S]*?)\n---\n\n([\s\S]*)$/.exec(text) ?? []
  return { frontmatter, body: body.trimEnd().split('\n') }
}

// main と PR の commit を作成し、commit していない変更を作業ツリーに書き込む
function createRepository(world: NxReleaseWorld): void {
  const { repository } = world
  git(repository, ['init', '-q', '-b', 'main'])
  world.values.set('BASE', commitFiles(repository, Object.fromEntries(world.base), 'chore: main\n'))
  git(repository, ['update-ref', 'refs/remotes/origin/main', 'HEAD'])
  git(repository, ['switch', '-q', '-c', 'pull-request'])
  for (const added of world.commits) {
    const sha = commitFiles(repository, added.files, added.message, added.author)
    if (added.author === 'dependabot') world.values.set('DEPENDABOT', sha)
  }
  world.values.set('HEAD', git(repository, ['rev-parse', 'HEAD']))
  for (const [file, content] of world.pending) writeFile(path.join(repository, file), content)
}

Given(/^Dependabot の PR (\d+) が、(\S+) の `(dependencies|devDependencies)` の (`.+`) (?:を、(\S+) から (\S+) に|だけを)更新している$/, function (this: NxReleaseWorld, pullRequest: string, group: string, section: string, list: string, from?: string, to?: string) {
  const file = manifestOf(group)
  const type = typeOf(sectionOf(section))
  const updates = names(list).map(name => updateOf(name, type, from, to))
  bump(this, pullRequest, [file], sectionOf(section), updates, `/${path.dirname(file)}`)
})

Given(/^Dependabot の PR (\d+) が、(\S+) と (\S+) の `dependencies` の `([^`]+)` を更新している$/, function (this: NxReleaseWorld, pullRequest: string, first: string, second: string, name: string) {
  bump(this, pullRequest, [manifestOf(first), manifestOf(second)], 'dependencies', [{ name, from: '1.0.0', to: '1.1.0', type: 'direct:production' }], '/')
})

Given(/^Dependabot の PR (\d+) の 2 つの commit が、(\S+) の `dependencies` の `([^`]+)` と `([^`]+)` を、1 つずつ更新している$/, function (this: NxReleaseWorld, pullRequest: string, group: string, first: string, second: string) {
  const file = manifestOf(group)
  for (const name of [first, second]) this.base.set(file, declare(this.base.get(file), 'dependencies', name, '^1.0.0'))
  for (const name of [first, second]) bump(this, pullRequest, [file], 'dependencies', [{ name, from: '1.0.0', to: '1.1.0', type: 'direct:production' }], `/${path.dirname(file)}`)
})

Given(/^(\S+) の `dependencies` のパッケージが、パッケージ `([^`]+)` に依存している$/, function (this: NxReleaseWorld, group: string, name: string) {
  const file = manifestOf(group)
  this.base.set(file, declare(this.base.get(file), 'dependencies', 'b', '^1.0.0'))
  this.base.set('pnpm-lock.yaml', lock(group, name, '2.0.0'))
  this.values.set('GROUP', group)
})

Given(/^Dependabot の PR (\d+) が、`pnpm-lock.yaml` の `([^`]+)` のバージョンだけを更新している$/, function (this: NxReleaseWorld, pullRequest: string, name: string) {
  const updates: Update[] = [{ name, from: '2.0.0', to: '3.0.0', type: 'indirect' }]
  commit(this, { author: 'dependabot', message: message(pullRequest, '/', updates), files: { 'pnpm-lock.yaml': lock(this.value('GROUP'), name, '3.0.0') } })
})

Given(/^Dependabot の PR (\d+) が、リポジトリのルートの `package.json` の依存だけを更新している$/, function (this: NxReleaseWorld, pullRequest: string) {
  bump(this, pullRequest, ['package.json'], 'devDependencies', [{ name: 'nx', from: '1.0.0', to: '1.1.0', type: 'direct:development' }], '/')
})

Given(/^pecot-visual の MCP サーバの npm パッケージが、`([^`]+)` を利用者の環境にインストールする$/, function (this: NxReleaseWorld, name: string) {
  const script = path.join(REPOSITORY, 'plugins/pecot-visual/cli/bin/dist-manifest.mjs')
  const output = execFileSync(process.execPath, [script, path.join(REPOSITORY, 'plugins/pecot-visual'), '0.0.0', REPOSITORY], { encoding: 'utf8' })
  const manifest = record(JSON.parse(output))
  assert.ok(Object.keys(record(manifest['dependencies'])).includes(name))
})

Given(/^`dependabot-commit.yml` の build の後の `actions\/github-ops\/dist` が、main と(異なっている|同じになっている)$/, function (this: NxReleaseWorld, state: string) {
  this.base.set(DIST, 'main\n')
  if (state === '異なっている') this.pending.set(DIST, 'rebuilt\n')
})

Given(/^Dependabot の PR (\d+) が、`.github\/workflows\/` の action のバージョンを更新している$/, function (this: NxReleaseWorld, pullRequest: string) {
  for (const file of ['.github/workflows/pecot-review.yml', ...WORKFLOWS]) this.base.set(file, workflow('1.0.278'))
  const updates: Update[] = [{ name: ACTION, from: '1.0.278', to: '1.0.290', type: 'direct:production' }]
  commit(this, { author: 'dependabot', message: message(pullRequest, '/', updates), files: { '.github/workflows/pecot-review.yml': workflow('1.0.290') } })
})

Given('`dependabot-commit.yml` が、利用者に配布する 2 つのディレクトリのワークフローに、同じバージョンを書き込んでいる', function (this: NxReleaseWorld) {
  for (const file of WORKFLOWS) this.pending.set(file, workflow('1.0.290'))
})

Given(/^PR に、開発者が本文を修正した `([^`]+)` がある$/, function (this: NxReleaseWorld, name: string) {
  this.values.set('DEVELOPER_PLAN', planFile('pecot-tools: minor', '開発者が修正した本文。'))
  addPlan(this, name, this.value('DEVELOPER_PLAN'), 'developer')
})

Given('リポジトリに `pnpm-lock.yaml` が存在しない', function (this: NxReleaseWorld) {
  this.base.delete('pnpm-lock.yaml')
})

Given(/^Dependabot の PR (\d+) が、`package.json` に記載していない依存 `([^`]+)` を更新している$/, function (this: NxReleaseWorld, pullRequest: string, name: string) {
  const file = manifestOf('pecot-tools')
  this.base.set(file, declare(this.base.get(file), 'dependencies', 'b', '^1.0.0'))
  commit(this, { author: 'dependabot', message: message(pullRequest, '/', [{ name, from: '2.0.0', to: '3.0.0', type: 'indirect' }]), files: {} })
})

Given('PR の commit が、Dependabot と `github-actions[bot]` の commit だけになっている', function (this: NxReleaseWorld) {
  this.author = 'github-actions'
})

Given('PR に version plan が無い', function (this: NxReleaseWorld) {
  this.commits = this.commits.filter(added => Object.keys(added.files).every(file => !file.startsWith(`${PLANS}/`)))
  for (const file of this.latest.keys()) if (file.startsWith(`${PLANS}/`)) this.latest.delete(file)
})

Given(/^PR に、frontmatter が `([^`]+)` の `([^`]+)` が追加されている$/, function (this: NxReleaseWorld, frontmatter: string, name: string) {
  addPlan(this, name, planFile(frontmatter, '依存パッケージを更新。'), this.author)
})

Given(/^PR の commit が、`actions\/github-ops\/dist` を変更している$/, function (this: NxReleaseWorld) {
  this.base.set(DIST, 'main\n')
  commit(this, { author: this.author, message: 'chore(repo): dist を build し直す\n', files: { [DIST]: 'rebuilt\n' } })
})

When(/^(?:`dependabot-commit.yml` が、次のコマンドを(?:もう一度)?|必須のチェック `version-plan` が、次のコマンドを|開発者が、次のコマンドを)実行する$/, function (this: NxReleaseWorld, command: string) {
  createRepository(this)
  const [program = '', script = '', ...arguments_] = this.fill(command).trim().split(' ')
  assert.equal(program, 'node')
  this.run(process.execPath, [path.join(REPOSITORY, script), ...arguments_])
})

Then(/^`([^`]+)` が作成される$/, function (this: NxReleaseWorld, name: string) {
  assert.ok(created(this).includes(path.basename(name)), this.output)
})

Then(/^`([^`]+)` と `([^`]+)` が作成される$/, function (this: NxReleaseWorld, first: string, second: string) {
  assert.deepEqual(created(this), [first, second], this.output)
})

Then(/^`([^`]+)` だけが作成される$/, function (this: NxReleaseWorld, name: string) {
  assert.deepEqual(created(this), [name], this.output)
})

Then('version plan が作成されない', function (this: NxReleaseWorld) {
  assert.deepEqual(created(this), [], this.output)
})

Then(/^version plan の frontmatter が `([^`]+)` になる$/, function (this: NxReleaseWorld, frontmatter: string) {
  assert.equal(createdPlan(this).frontmatter, frontmatter)
})

Then(/^version plan の本文が「(.+)」になる$/, function (this: NxReleaseWorld, body: string) {
  assert.deepEqual(createdPlan(this).body, [body])
})

Then(/^version plan の本文の (\d) 行目が「(.+)」になる$/, function (this: NxReleaseWorld, line: string, text: string) {
  assert.equal(createdPlan(this).body.at(Number(line) - 1), text)
})

Then(/^version plan の本文が (\d) 行になる$/, function (this: NxReleaseWorld, lines: string) {
  assert.equal(createdPlan(this).body.length, Number(lines))
})

Then(/^`([^`]+)` の本文が、開発者が修正した内容のままになる$/, function (this: NxReleaseWorld, name: string) {
  assert.equal(readFileSync(path.join(this.repository, PLANS, name), 'utf8'), this.value('DEVELOPER_PLAN'))
})

Then(/^「(.+)」と表示される$/, function (this: NxReleaseWorld, text: string) {
  assert.ok(this.output.includes(text), this.output)
})

Then(/^「(.+)」を含む行が表示される$/, function (this: NxReleaseWorld, text: string) {
  assert.ok(this.output.split('\n').some(line => line.includes(text)), this.output)
})

Then(/^Dependabot の commit の SHA の先頭 7 桁に続けて、「(.+)」と表示される$/, function (this: NxReleaseWorld, text: string) {
  assert.ok(this.output.split('\n').includes(`${this.value('DEPENDABOT').slice(0, 7)}${text}`), this.output)
})

Then(/^終了コード (\d) で終了する$/, function (this: NxReleaseWorld, status: string) {
  assert.equal(this.last.status, Number(status), this.output)
})
