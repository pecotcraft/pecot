// 共通の振る舞いの Scenario の前提
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリ配下のみ */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { mock } from 'node:test'

import { Given, type World } from '@cucumber/cucumber'

import { repositoryReads } from '../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { doublesOf, hasDoubles } from './doubles.js'
import {
  CONFIG_FILE, configFiles, configJson, createRepository, fakeGit, git, isolatedEnvironment, projectDirectory, PROJECTS,
  readIfExists, sandboxOf, stateOf, temporaryDirectory, useFakeGit, writeTree,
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
  stateOf(world).names.set('<セッションのディレクトリ>', session)
  if (hasDoubles(world)) doublesOf(world).git.respond(session, OUTSIDE)
  return session
}

function repositoryWith(world: World, directory: string, slug: string): string {
  return createRepository(world, directory, { origin: `git@github.com:${slug}.git` })
}

// directory で対象を選ぶ

Given('セッションのディレクトリの直下に、Git リポジトリ `alpha` と `beta` がある', function (this: World) {
  const session = outsideGit(this)
  for (const name of ['alpha', 'beta']) createRepository(this, path.join(session, name))
  stateOf(this).names.set('<alpha の絶対パス>', path.join(session, 'alpha'))
})

Given('`alpha` にプロジェクトの設定 `github.com_acme_1` が、`beta` にプロジェクトの設定 `github.com_acme_2` があり、どちらもアクティブになっている', function (this: World) {
  const session = stateOf(this).server?.cwd ?? ''
  writeTree(path.join(session, 'alpha'), namedConfigFiles(1, 'alpha'))
  writeTree(path.join(session, 'beta'), namedConfigFiles(2, 'beta'))
})

Given('Git リポジトリのルートに、プロジェクトの設定 `github.com_acme_1` がある', function (this: World) {
  const repository = createRepository(this, path.join(temporaryDirectory(this), 'repo'))
  writeTree(repository, namedConfigFiles(1, 'repo'))
  serve(this, repository, { CLAUDE_PROJECT_DIR: repository })
})

Given('そのリポジトリの下に、ディレクトリ `src` がある', function (this: World) {
  const source = path.join(stateOf(this).server?.cwd ?? '', 'src')
  mkdirSync(source)
  stateOf(this).names.set('<src の絶対パス>', source)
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
  stateOf(this).names.set('<別のリポジトリ>', other)
})

Given('サーバが `CLAUDE_PROJECT_DIR` の無い状態で、プラグインのディレクトリで起動している', function (this: World) {
  const plugin = temporaryDirectory(this)
  serve(this, plugin, { CLAUDE_PLUGIN_ROOT: plugin })
})

Given('remote が `acme\\/project-repo` の Git リポジトリがある', function (this: World) {
  const repository = repositoryWith(this, path.join(temporaryDirectory(this), 'project'), 'acme/project-repo')
  stateOf(this).names.set('<そのリポジトリの絶対パス>', repository)
})

Given('存在しないパスと、ファイルのパスがある', function (this: World) {
  const session = temporaryDirectory(this)
  writeFileSync(path.join(session, 'file.txt'), 'x')
  serve(this, session, { CLAUDE_PROJECT_DIR: session })
  const { names } = stateOf(this)
  names.set('<存在しないパス>', path.join(session, 'missing'))
  names.set('<ファイルのパス>', path.join(session, 'file.txt'))
})

Given('Git リポジトリの外に、ディレクトリがある', function (this: World) {
  const parent = stateOf(this).server === undefined ? outsideGit(this) : temporaryDirectory(this)
  const directory = path.join(parent, 'plain')
  mkdirSync(directory)
  if (hasDoubles(this)) doublesOf(this).git.respond(directory, OUTSIDE)
  stateOf(this).names.set('<指定したパス>', directory)
})

// サーバの起動時の対象の決定

Given('プラグインのディレクトリが、remote が `acme\\/plugin-root` の Git リポジトリになっている', function (this: World) {
  const plugin = repositoryWith(this, path.join(temporaryDirectory(this), 'plugin'), 'acme/plugin-root')
  serve(this, plugin, { CLAUDE_PLUGIN_ROOT: plugin })
})

Given('`CLAUDE_PROJECT_DIR` が、remote が `acme\\/project-repo` の Git リポジトリを指している', function (this: World) {
  const repository = repositoryWith(this, path.join(temporaryDirectory(this), 'project'), 'acme/project-repo')
  const { server } = stateOf(this)
  if (server !== undefined) server.environment['CLAUDE_PROJECT_DIR'] = repository
})

Given('`CLAUDE_PROJECT_DIR` が、Git リポジトリのサブディレクトリを指している', function (this: World) {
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

Given('`CLAUDE_PROJECT_DIR` が設定されていない', function (this: World) {
  delete stateOf(this).server?.environment['CLAUDE_PROJECT_DIR']
})

Given('`CLAUDE_PROJECT_DIR` が存在しないディレクトリを指している', function (this: World) {
  const plugin = temporaryDirectory(this)
  const missing = path.join(plugin, 'missing')
  serve(this, plugin, { CLAUDE_PLUGIN_ROOT: plugin, CLAUDE_PROJECT_DIR: missing })
  stateOf(this).names.set('<CLAUDE_PROJECT_DIR の値>', missing)
})

Given('セッションのディレクトリが Git リポジトリの外にある', function (this: World) {
  outsideGit(this)
})

Given('セッションのディレクトリの直下に、remote が `acme\\/alpha` の `alpha` と、remote が `acme\\/beta` の `beta` がある', function (this: World) {
  const session = stateOf(this).server?.cwd ?? ''
  for (const name of ['alpha', 'beta']) stateOf(this).names.set(`<${name} のパス>`, repositoryWith(this, path.join(session, name), `acme/${name}`))
})

Given('セッションのディレクトリの直下に、remote が `acme\\/alpha` の `alpha` がある', function (this: World) {
  const session = stateOf(this).server?.cwd ?? ''
  stateOf(this).names.set('<alpha のパス>', repositoryWith(this, path.join(session, 'alpha'), 'acme/alpha'))
})

Given('セッションのディレクトリの直下に、remote の無い Git リポジトリ `alpha` がある', function (this: World) {
  const directory = path.join(stateOf(this).server?.cwd ?? '', 'alpha')
  stateOf(this).names.set('<alpha のパス>', createRepository(this, directory))
})

// git の remote

function remoteRepository(world: World, remotes: Readonly<Record<string, string>>): string {
  const repository = createRepository(world, path.join(temporaryDirectory(world), 'repo'), remotes)
  serve(world, repository, { CLAUDE_PROJECT_DIR: repository })
  return repository
}

Given(/^Git リポジトリの remote に、`upstream`（`git@github\.com:acme\/up\.git`）と `origin`（`git@github\.com:acme\/demo\.git`）がある$/u, function (this: World) {
  remoteRepository(this, { upstream: 'git@github.com:acme/up.git', origin: 'git@github.com:acme/demo.git' })
})

Given('Git リポジトリの remote に、`upstream`・`mirror`・`fork` の順に追加した 3 つがあり、`origin` が無い', function (this: World) {
  remoteRepository(this, { upstream: 'git@github.com:acme/up.git', mirror: 'git@github.com:acme/mirror.git', fork: 'git@github.com:acme/other.git' })
})

Given('`fork` の URL が `https:\\/\\/github.com\\/acme\\/fork.git` になっている', function (this: World) {
  git(stateOf(this).server?.cwd ?? '', ['remote', 'set-url', 'fork', 'https://github.com/acme/fork.git'])
})

Given('Git リポジトリの `origin` の URL が次のどれかになっている', function (this: World, urls: string) {
  const repository = remoteRepository(this, { origin: 'git@github.com:acme/demo.git' })
  stateOf(this).variants = urls.split('\n').map(url => () => {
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

Given('Git リポジトリの `origin` の URL が `git@github.com:acme\\/demo.git` になっている', function (this: World) {
  finishRepository(this, undefined)
})

Given('Git リポジトリの `origin` の URL が `\\/srv\\/git\\/demo.git` になっている', function (this: World) {
  finishRepository(this, '/srv/git/demo.git')
})

function branchOf(reference: string): Record<string, unknown> {
  return { ref: reference, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/demo' } }
}

Given('マージ済みの PR `acme\\/demo#21` を、公式の MCP で読み取った結果がある', function (this: World) {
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
  stateOf(this).names.set('<読み取りの結果>', { pull_request: pullRequest, blocking: [{ issue: 'acme/demo/12', result: { issues: [] } }], children: [] })
})

// 同じプロセスのサーバ

Given('MCP のクライアントが pecot-workflow のサーバに接続している', function (this: World) {
  projectDirectory(this, configFiles())
})

Given('アクティブなプロジェクトの設定ファイルがある', function (this: World) {
  projectDirectory(this, configFiles())
})

Given('リポジトリに、プロジェクトの設定ファイルが無い', function (this: World) {
  projectDirectory(this)
  stateOf(this).names.set('<ボードの読み取りの結果>', boardReads())
  stateOf(this).names.set('<projects_get の読み取りの結果>', boardReads()['project'])
})

Given('アクティブなプロジェクトの設定ファイルの内容が `\\{"host":"github.com"}` になっている', function (this: World) {
  const directory = projectDirectory(this, configFiles('{"host":"github.com"}'))
  stateOf(this).names.set('<設定ファイルの絶対パス>', path.join(directory, CONFIG_FILE))
})

Given(/^アクティブなプロジェクトの設定ファイルがあり、`aggregation_repo` の値は「(無い|`[^`]+`)」になっている$/u, function (this: World, value: string) {
  const extra = value === '無い' ? {} : { aggregation_repo: value.slice(1, -1) }
  const config = configJson(extra)
  projectDirectory(this, configFiles(config))
})

Given('アクティブなプロジェクトの設定ファイル `ghes.example.com_acme_1` の host が `ghes.example.com` になっている', function (this: World) {
  const file = `${PROJECTS}/ghes.example.com_acme_1.json`
  const directory = projectDirectory(this, { [file]: configJson(), [`${PROJECTS}/.active`]: 'ghes.example.com_acme_1.json\n' })
  stateOf(this).names.set('<設定ファイルの絶対パス>', path.join(directory, file))
  stateOf(this).names.set('<ボードの読み取りの結果>', boardReads())
})

Given('リポジトリに、プロジェクトの設定ファイルが 2 つあり、1 つがアクティブになっている', function (this: World) {
  const repository = temporaryDirectory(this)
  writeTree(repository, { ...configFiles(), [`${PROJECTS}/ghes.example.com_acme_other_acme.json`]: configJson() })
  const bin = fakeGit(this, repository)
  serve(this, repository, { CLAUDE_PROJECT_DIR: repository })
  const { server } = stateOf(this)
  if (server !== undefined) server.environment['PATH'] = `${bin}:${server.environment['PATH'] ?? ''}`
})

Given(/^(?:プロジェクトの設定で、`acme\/demo` の開発ブランチが `main` になっている|プロジェクトの設定 `ghes\.example\.com_acme_board_acme` に、`acme\/demo` だけが登録されている)$/u, function (this: World) {
  projectDirectory(this, configFiles())
  useFakeGit(this)
})

Given('設定ファイルに `acme\\/demo` が登録されていて、`develop_branch` が無い', function (this: World) {
  const directory = projectDirectory(this, configFiles(configJson({ repositories: [{ owner: 'acme', name: 'demo' }] })))
  useFakeGit(this)
  stateOf(this).names.set('<設定ファイルの絶対パス>', path.join(directory, CONFIG_FILE))
})

Given('使用中の設定ファイルが `.pecot\\/config\\/projects\\/example-org-1.json` になっている', function (this: World) {
  const file = `${PROJECTS}/example-org-1.json`
  const directory = projectDirectory(this, { [file]: configJson(), [`${PROJECTS}/.active`]: 'example-org-1.json\n' })
  stateOf(this).names.set('<設定ファイルの絶対パス>', path.join(directory, file))
})

Given('作業ディレクトリの git の remote が `acme\\/other` を指している', function (this: World) {
  useFakeGit(this, 'acme/other')
})

Given('GitHub に接続できない', function (this: World) {
  const blocked = mock.method(globalThis, 'fetch', () => Promise.reject(new Error('GitHub に接続した')))
  stateOf(this).closers.push(() => {
    blocked.mock.restore()
  })
})

// pr_restack と session_show

function pullBranch(name: string): Record<string, unknown> {
  return { ref: name, repo: { full_name: 'acme/demo' } }
}

const LOWER = 'feat/demo/11'
const UPPER = 'feat/demo/12'

function commitUpper(sandbox: Sandbox, content: string): void {
  const file = 'upper.txt'
  writeFileSync(path.join(sandbox.repositoryDirectory, file), content)
  git(sandbox.repositoryDirectory, ['add', file], baseEnvironment(sandbox))
  git(sandbox.repositoryDirectory, ['commit', '-q', '-m', `change ${file}`], baseEnvironment(sandbox))
}

Given('スタックしたブランチ `feat\\/demo\\/12` の `upper.txt` の変更が、親ブランチ `feat\\/demo\\/11` の新しいコミットとコンフリクトする', function (this: World) {
  const sandbox = sandboxOf(this, 'ghes.example.com', [{ name: LOWER, commits: [{ message: 'lower', files: { 'lower.txt': '1\n' } }] }])
  const run = (arguments_: readonly string[]): string => git(sandbox.repositoryDirectory, arguments_, baseEnvironment(sandbox))
  writeTree(sandbox.repositoryDirectory, configFiles())
  run(['checkout', '-q', '-b', UPPER, `origin/${LOWER}`])
  commitUpper(sandbox, 'upper\n')
  run(['push', '-q', '-u', 'origin', UPPER])
  const base = run(['rev-parse', `origin/${LOWER}`]).trim()
  writeTree(sandbox.repositoryDirectory, { '.pecot/state/.pecot-base': `${LOWER} ${base} acme/demo#11\n` })
  run(['checkout', '-q', '-b', 'work', `origin/${LOWER}`])
  commitUpper(sandbox, 'lower\n')
  run(['push', '-q', '--force', 'origin', `HEAD:refs/heads/${LOWER}`])
  run(['checkout', '-q', UPPER])
  const lower = { number: 20, state: 'open', html_url: 'https://ghes.example.com/acme/demo/pull/20', head: pullBranch(LOWER), base: pullBranch('main') }
  stateOf(this).names.set('<読み取りの結果>', { pull_requests: [lower] })
})

Given('remote が `acme\\/demo` の Git リポジトリに、`acme\\/demo` を含むプロジェクトの設定があり、開発ブランチが `main` になっている', function (this: World) {
  const sandbox = sandboxOf(this, 'ghes.example.com')
  writeTree(sandbox.repositoryDirectory, configFiles())
})

Given('remote が `acme\\/demo` の Git リポジトリに、アクティブなプロジェクトの設定ファイルがあり、ブランチ `feat\\/demo\\/7` にいる', function (this: World) {
  const sandbox = sandboxOf(this, 'ghes.example.com')
  const files = configFiles()
  writeTree(sandbox.repositoryDirectory, files)
  git(sandbox.repositoryDirectory, ['checkout', '-q', '-b', 'feat/demo/7'], baseEnvironment(sandbox))
  const state = stateOf(this)
  state.names.set('<main の先頭の commit>', git(sandbox.repositoryDirectory, ['rev-parse', 'origin/main'], baseEnvironment(sandbox)).trim())
  state.saved.push(JSON.stringify(files))
})

Given('そのリポジトリに、開発ブランチの追跡参照 `origin\\/main` が無い', function (this: World) {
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
const STRUCTURED_FIELDS = { fields: { fields: FIELDS, pageInfo: { hasNextPage: false } } }

function boardReads(fields: unknown = STRUCTURED_FIELDS): Record<string, unknown> {
  const project = { id: 1, node_id: 'PVT_1', number: 1, title: 'board', owner: { login: 'acme' } }
  return { project: { project }, fields, views: { views: { views: [{ number: 1, name: 'View 1' }] } } }
}

// content の text の形は、欄に project_url が付き、pageInfo が最上位に並ぶ
const TEXT_FIELDS = { fields: FIELDS.map(item => ({ ...item, project_url: 'https://github.com/users/acme/projects/1' })), pageInfo: { hasNextPage: false } }

Given('`list_project_fields` の結果が structuredContent の形式と、content の text の形式の 2 つある', function (this: World) {
  const directory = projectDirectory(this)
  const state = stateOf(this)
  state.names.set('<structuredContent の形式の結果>', boardReads())
  state.names.set('<text の形式の結果>', boardReads(TEXT_FIELDS))
  // 回ごとに作り直すので、作った設定ファイルを読み取ってから消す
  state.afterCall = () => {
    const file = path.join(directory, PROJECTS, 'ghes.example.com_acme_1.json')
    state.saved.push(readIfExists(file) ?? '')
    rmSync(path.join(directory, '.pecot'), { recursive: true, force: true })
  }
})
