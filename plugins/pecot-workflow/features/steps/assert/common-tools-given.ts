// 共通の振る舞いの Scenario の前提
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリ配下のみ */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { mock } from 'node:test'

import { Given, type DataTable, type World } from '@cucumber/cucumber'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'

import { doublesOf, hasDoubles } from './doubles.js'
import {
  CONFIG_FILE, configFiles, configJson, createRepository, fakeGit, git, isolatedEnvironment, pathOf, projectDirectory, PROJECTS,
  sandboxOf, stateOf, temporaryDirectory, useFakeGit, writeTree,
} from './common-tools-world.js'

// Git リポジトリの外で動く git の応答
const OUTSIDE = { 'rev-parse --show-toplevel': { stderr: 'fatal: not a git repository (or any of the parent directories): .git\n', status: 128 } }

function namedConfigFiles(number: number, repository: string): Record<string, string> {
  const name = `github.com_acme_${String(number)}`
  const config = { host: 'github.com', owner: 'acme', project: { number, id: 'PVT_test', fields: {} }, repositories: [{ owner: 'acme', name: repository }] }
  return { [`${PROJECTS}/${name}.json`]: `${JSON.stringify(config)}\n`, [`${PROJECTS}/.active`]: `${name}.json\n` }
}

// 子プロセスのサーバを、cwd と CLAUDE_PROJECT_DIR を決めて起動できるようにする
function serve(world: World, cwd: string, extra: Readonly<Record<string, string>> = {}): void {
  const environment = { ...isolatedEnvironment(temporaryDirectory(world)), ...extra }
  if (hasDoubles(world)) environment['PATH'] = `${doublesOf(world).bin}${path.delimiter}${environment['PATH'] ?? ''}`
  stateOf(world).server = { cwd, environment }
}

function outsideGit(world: World): string {
  const session = temporaryDirectory(world)
  serve(world, session, { CLAUDE_PROJECT_DIR: session, GIT_CEILING_DIRECTORIES: path.dirname(session) })
  stateOf(world).paths.set('session', session)
  if (hasDoubles(world)) doublesOf(world).git.respond(session, OUTSIDE)
  return session
}

function repositoryWith(world: World, directory: string, slug: string): string {
  return createRepository(world, directory, { origin: `git@github.com:${slug}.git` })
}

// directory で対象を選ぶ

Given('セッションのディレクトリの直下に、Git リポジトリ `alpha` と `beta` がある', function (this: World) {
  const session = outsideGit(this)
  for (const name of ['alpha', 'beta']) stateOf(this).paths.set(name, createRepository(this, path.join(session, name)))
})

Given(/^`(alpha|beta)` に、プロジェクトの設定 `github\.com_acme_(\d+)` がある$/u, function (this: World, name: string, number: string) {
  writeTree(pathOf(this, name), namedConfigFiles(Number(number), name))
})

Given('Git リポジトリのルートに、プロジェクトの設定 `github.com_acme_1` がある', function (this: World) {
  const repository = createRepository(this, path.join(temporaryDirectory(this), 'repo'))
  writeTree(repository, namedConfigFiles(1, 'repo'))
  serve(this, repository, { CLAUDE_PROJECT_DIR: repository })
})

Given('そのリポジトリの下に、ディレクトリ `src` がある', function (this: World) {
  const source = path.join(stateOf(this).server?.cwd ?? '', 'src')
  mkdirSync(source)
  stateOf(this).paths.set('src', source)
})

Given('セッションのディレクトリの Git リポジトリに、プロジェクトの設定 `github.com_acme_1` がある', function (this: World) {
  const repository = createRepository(this, path.join(temporaryDirectory(this), 'session'))
  writeTree(repository, namedConfigFiles(1, 'session'))
  serve(this, repository, { CLAUDE_PROJECT_DIR: repository })
})

Given('セッションのディレクトリが、プロジェクトの設定のある Git リポジトリになっている', function (this: World) {
  const repository = createRepository(this, path.join(temporaryDirectory(this), 'session'))
  writeTree(repository, namedConfigFiles(1, 'session'))
  serve(this, repository, { CLAUDE_PROJECT_DIR: repository })
})

Given('別の Git リポジトリに、プロジェクトの設定 `github.com_acme_2` がある', function (this: World) {
  const other = createRepository(this, path.join(temporaryDirectory(this), 'other'))
  writeTree(other, namedConfigFiles(2, 'other'))
  stateOf(this).paths.set('other', other)
})

Given('サーバが、対象のリポジトリを決定できないディレクトリで起動している', function (this: World) {
  const plugin = temporaryDirectory(this)
  serve(this, plugin, { CLAUDE_PLUGIN_ROOT: plugin })
})

Given('remote が `acme\\/project-repo` の Git リポジトリがある', function (this: World) {
  const repository = repositoryWith(this, path.join(temporaryDirectory(this), 'project'), 'acme/project-repo')
  stateOf(this).paths.set('repository', repository)
})

Given('セッションのディレクトリに、ファイル `file.txt` だけがある', function (this: World) {
  const session = temporaryDirectory(this)
  writeFileSync(path.join(session, 'file.txt'), 'x')
  serve(this, session, { CLAUDE_PROJECT_DIR: session })
  stateOf(this).paths.set('session', session)
})

Given('Git リポジトリの外に、ディレクトリ `plain` がある', function (this: World) {
  const parent = stateOf(this).server === undefined ? outsideGit(this) : temporaryDirectory(this)
  const directory = path.join(parent, 'plain')
  mkdirSync(directory)
  if (hasDoubles(this)) doublesOf(this).git.respond(directory, OUTSIDE)
  stateOf(this).paths.set('plain', directory)
})

// サーバの起動時の対象の決定

Given('サーバが、remote が `acme\\/plugin-root` の Git リポジトリのプラグインのディレクトリで起動している', function (this: World) {
  const plugin = repositoryWith(this, path.join(temporaryDirectory(this), 'plugin'), 'acme/plugin-root')
  serve(this, plugin, { CLAUDE_PLUGIN_ROOT: plugin })
})

Given('セッションのディレクトリが、remote が `acme\\/project-repo` の Git リポジトリになっている', function (this: World) {
  const repository = repositoryWith(this, path.join(temporaryDirectory(this), 'project'), 'acme/project-repo')
  const { server } = stateOf(this)
  if (server !== undefined) server.environment['CLAUDE_PROJECT_DIR'] = repository
})

Given('セッションのディレクトリが、Git リポジトリのサブディレクトリになっている', function (this: World) {
  const repository = createRepository(this, path.join(temporaryDirectory(this), 'project'))
  const directory = path.join(repository, 'sub')
  mkdirSync(directory)
  if (hasDoubles(this)) doublesOf(this).git.respond(directory, repositoryReads(repository))
  const plugin = temporaryDirectory(this)
  serve(this, plugin, { CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: directory })
  stateOf(this).project = repository
})

Given('そのリポジトリのルートに、プロジェクトの設定 `github.com_acme_1` がある', function (this: World) {
  writeTree(stateOf(this).project, namedConfigFiles(1, 'project'))
})

Given('セッションのディレクトリが、サーバに通知されていない', function (this: World) {
  delete stateOf(this).server?.environment['CLAUDE_PROJECT_DIR']
})

Given('セッションのディレクトリが存在しない', function (this: World) {
  const plugin = temporaryDirectory(this)
  const missing = path.join(plugin, 'missing')
  serve(this, plugin, { CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: missing })
  stateOf(this).paths.set('session', missing)
})

Given('セッションのディレクトリが、Git リポジトリの外にある', function (this: World) {
  outsideGit(this)
})

Given(/^セッションのディレクトリの直下に、remote が `(acme\/\w+)` の Git リポジトリ `(\w+)` がある$/u, function (this: World, slug: string, name: string) {
  const directory = path.join(pathOf(this, 'session'), name)
  stateOf(this).paths.set(name, repositoryWith(this, directory, slug))
})

Given('セッションのディレクトリの直下に、remote の無い Git リポジトリ `alpha` がある', function (this: World) {
  const directory = path.join(pathOf(this, 'session'), 'alpha')
  stateOf(this).paths.set('alpha', createRepository(this, directory))
})

// git の remote

function remoteRepository(world: World, remotes: Readonly<Record<string, string>>): string {
  const repository = createRepository(world, path.join(temporaryDirectory(world), 'repo'), remotes)
  serve(world, repository, { CLAUDE_PROJECT_DIR: repository })
  return repository
}

Given('Git リポジトリに、次の remote がこの順に追加されている', function (this: World, table: DataTable) {
  remoteRepository(this, Object.fromEntries(table.hashes().map(({ 名前: name = '', URL: url = '' }) => [name, url])))
})

Given('Git リポジトリの `origin` の URL が、次のどれかになっている', function (this: World, table: DataTable) {
  const repository = remoteRepository(this, { origin: 'git@github.com:acme/demo.git' })
  stateOf(this).variants = table.hashes().map(({ URL: url = '' }) => () => {
    git(repository, ['remote', 'set-url', 'origin', url])
  })
})

// session_finish は origin から pull するので、origin を bare リポにつないだ作業リポを使う
function finishRepository(world: World, url: string | undefined): void {
  const sandbox = sandboxOf(world, 'github.com', [{ name: 'feat/demo/12', commits: [{ message: 'feature', files: { 'feature.txt': 'x\n' } }] }])
  writeTree(sandbox.repositoryDirectory, configFiles(configJson({}, 'github.com')))
  if (url !== undefined) git(sandbox.repositoryDirectory, ['remote', 'set-url', 'origin', url], baseEnvironment(sandbox))
  git(sandbox.repositoryDirectory, ['checkout', '-q', 'feat/demo/12'], baseEnvironment(sandbox))
}

Given('Git リポジトリの `origin` の URL が、`git@github.com:acme\\/demo.git` になっている', function (this: World) {
  finishRepository(this, undefined)
})

Given('Git リポジトリの `origin` の URL が、`\\/srv\\/git\\/demo.git` になっている', function (this: World) {
  finishRepository(this, '/srv/git/demo.git')
})

function branchOf(reference: string): Record<string, unknown> {
  return { ref: reference, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/demo' } }
}

// マージの後の片付けに指定する、公式の MCP の読み取りの結果
const MERGED_READS = new WeakMap<World, Readonly<Record<string, unknown>>>()

export function mergedReadsOf(world: World): Readonly<Record<string, unknown>> {
  const reads = MERGED_READS.get(world)
  if (reads === undefined) throw new Error('マージ済みの PR がありません')
  return reads
}

Given('`acme\\/demo` に、マージ済みの PR `#21` がある', function (this: World) {
  const pullRequest = {
    number: 21,
    title: 'PR 21',
    body: 'Closes #12\n',
    state: 'closed',
    draft: false,
    merged: true,
    html_url: 'https://github.com/acme/demo/pull/21',
    head: branchOf('feat/demo/12'),
    base: branchOf('main'),
  }
  MERGED_READS.set(this, { pull_request: pullRequest, blocking: [{ issue: 'acme/demo/12', result: { issues: [] } }], children: [] })
})

// 同じプロセスのサーバ

Given('アクティブなプロジェクトがある', function (this: World) {
  projectDirectory(this, configFiles())
})

Given('リポジトリに、プロジェクトの設定ファイルが無い', function (this: World) {
  projectDirectory(this)
})

Given('アクティブなプロジェクトの設定ファイルに、必須の項目の `owner` と `project` が無い', function (this: World) {
  const directory = projectDirectory(this, configFiles('{"host":"github.com"}'))
  stateOf(this).paths.set('config', path.join(directory, CONFIG_FILE))
})

Given(/^Epic を作成するリポジトリの設定が、(未設定|`[^`]+`)になっている$/u, function (this: World, value: string) {
  const extra = value === '未設定' ? {} : { aggregation_repo: value.slice(1, -1) }
  const config = configJson(extra)
  projectDirectory(this, configFiles(config))
})

Given('アクティブなプロジェクトの設定ファイルの host が、`ghes.example.com` になっている', function (this: World) {
  const file = `${PROJECTS}/ghes.example.com_acme_1.json`
  const directory = projectDirectory(this, { [file]: configJson(), [`${PROJECTS}/.active`]: 'ghes.example.com_acme_1.json\n' })
  stateOf(this).paths.set('config', path.join(directory, file))
})

Given('リポジトリに、プロジェクトの設定ファイルが 2 つある', function (this: World) {
  const repository = temporaryDirectory(this)
  writeTree(repository, { ...configFiles(), [`${PROJECTS}/ghes.example.com_acme_other_acme.json`]: configJson() })
  const bin = fakeGit(this, repository)
  serve(this, repository, { CLAUDE_PROJECT_DIR: repository })
  const { server } = stateOf(this)
  if (server !== undefined) server.environment['PATH'] = `${bin}:${server.environment['PATH'] ?? ''}`
})

Given(/^(?:`acme\/demo` の開発ブランチが `main` に設定されている|プロジェクトの設定 `ghes\.example\.com_acme_board_acme` に、`acme\/demo` だけが登録されている)$/u, function (this: World) {
  projectDirectory(this, configFiles())
  useFakeGit(this)
})

Given('`acme\\/demo` の設定に、開発ブランチが無い', function (this: World) {
  const directory = projectDirectory(this, configFiles(configJson({ repositories: [{ owner: 'acme', name: 'demo' }] })))
  useFakeGit(this)
  stateOf(this).paths.set('config', path.join(directory, CONFIG_FILE))
})

Given('使用中の設定ファイルが、`.pecot\\/config\\/projects\\/example-org-1.json` になっている', function (this: World) {
  const file = `${PROJECTS}/example-org-1.json`
  const directory = projectDirectory(this, { [file]: configJson(), [`${PROJECTS}/.active`]: 'example-org-1.json\n' })
  stateOf(this).paths.set('config', path.join(directory, file))
})

Given('作業ディレクトリが、`acme\\/other` のクローンになっている', function (this: World) {
  useFakeGit(this, 'acme/other')
})

Given('GitHub に接続できない', function (this: World) {
  const blocked = mock.method(globalThis, 'fetch', () => Promise.reject(new Error('GitHub に接続した')))
  stateOf(this).closers.push(() => {
    blocked.mock.restore()
  })
})

// 作業の状態と、作業の開始

Given('セッションのディレクトリが、開発ブランチを `main` に設定した `acme\\/demo` の clone になっている', function (this: World) {
  const sandbox = sandboxOf(this, 'ghes.example.com')
  writeTree(sandbox.repositoryDirectory, configFiles())
})

Given('ブランチ `feat\\/demo\\/7` がチェックアウトされている', function (this: World) {
  git(stateOf(this).server?.cwd ?? '', ['checkout', '-q', '-b', 'feat/demo/7'])
})

Given('clone に、開発ブランチの追跡参照 `origin\\/main` が無い', function (this: World) {
  const repository = stateOf(this).server?.cwd ?? ''
  git(repository, ['remote', 'set-head', 'origin', '--delete'])
  rmSync(path.join(repository, '.git/refs/remotes/origin/main'), { force: true })
  git(repository, ['update-ref', '-d', 'refs/remotes/origin/main'])
})

// reads

function field(id: number, nodeId: string, name: string, options?: readonly string[]): Record<string, unknown> {
  return {
    id,
    node_id: nodeId,
    name,
    data_type: options === undefined ? 'title' : 'single_select',
    ...options !== undefined && { options: options.map((option, index) => ({ id: `o${String(index + 1)}`, name: { raw: option } })) },
  }
}

const FIELDS = [
  field(1, 'PVTF_title', 'Title'),
  field(456, 'PVTSSF_workflow', 'pecot-status', ['Backlog', 'Pending', 'Ready', 'Active', 'In Review', 'Archived']),
  field(789, 'PVTSSF_status', 'Status', ['Triage', 'Todo', 'In Progress', 'Needs Attention', 'Done']),
]

// list_project_fields の結果を、structuredContent の形で渡すボードの読み取り
export const STRUCTURED_FIELDS = { fields: { fields: FIELDS, pageInfo: { hasNextPage: false } } }

export function boardReads(fields: unknown = STRUCTURED_FIELDS): Record<string, unknown> {
  const project = { id: 1, node_id: 'PVT_1', number: 1, title: 'board', owner: { login: 'acme' } }
  return { project: { project }, fields, views: { views: { views: [{ number: 1, name: 'View 1' }] } } }
}

// content の text の形は、欄に project_url が付き、pageInfo が最上位に並ぶ
export const TEXT_FIELDS = { fields: FIELDS.map(item => ({ ...item, project_url: 'https://github.com/users/acme/projects/1' })), pageInfo: { hasNextPage: false } }
