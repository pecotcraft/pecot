/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Before, setDefaultTimeout } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

import { HEAD_COMMIT, PARENT_COMMIT, publishGitResponses } from './doubles/publish-git.ts'
import { declaredVersions } from './release-versions.ts'
import { respondGit } from './world.ts'
import type { CiWorld } from './world.ts'

// npm のレジストリで依存を解決し、npm パッケージを install する Scenario があるので、既定の 5 秒では足りない
setDefaultTimeout(900 * 1000)

export type Plugin = 'pecot-tools' | 'pecot-workflow' | 'pecot-visual'

export const PLUGINS: readonly Plugin[] = ['pecot-visual', 'pecot-tools', 'pecot-workflow']

export interface CommandResult {
  readonly status: number
  readonly output: string
}

interface ReleaseState {
  // Scenario が作成するファイルを置く一時ディレクトリ
  readonly root: string
  // リリースの処理を実行する、一時ディレクトリの git のリポジトリ
  repository: string
  // npm パッケージを作成するプラグイン
  plugin: Plugin
  // gh のテストダブルが、呼び出しの引数と添付されたファイルを保存するディレクトリ
  readonly ghDirectory: string
  // npm のテストダブルが、公開したバージョンと dist-tag を保存するディレクトリ
  readonly npmDirectory: string
  isReleaseMissing: boolean
  // origin の owner と名前。gh の -R の値は origin の URL から決まる
  originSlug: string
  // gh と GitHub の実物を使用する Scenario か
  isGithubReal: boolean
  // npm のテストダブルの pack の動作。空なら npm の実物を実行する
  packMode: '' | 'create' | 'missing'
  // git と npm の実物を使用しない Scenario で、git のテストダブルが応答する HEAD のタグと、git status の行
  readonly headTags: string[]
  readonly statusLines: string[]
  // Given が変更したファイルの、git status の行
  changedLine: string
  // pnpm のテストダブルの build が、プラグインのディレクトリに作成するファイル
  buildOutputs: readonly string[]
  // Given が Release に添付したファイルの内容
  attachedBefore: Buffer | undefined
  // pnpm の実物を使用する Scenario で、コマンドに追加する環境変数
  workspaceEnvironment: Readonly<Record<string, string>>
  // npm パッケージを install したディレクトリ
  installDirectory: string
  toolNames: readonly string[]
  // 脆弱性の情報を取得するレジストリの URL。Given が指定しなければ、When が起動する
  registry: string | undefined
  // 脆弱性の確認の時点で解決した依存の指紋
  auditedFingerprint: string
  // Given が書き換えた、脆弱性の確認の記録の指紋。書き換えなければ空
  recordedFingerprint: string
  // Scenario の終了時に実行する後始末
  readonly cleanups: (() => Promise<void>)[]
}

const states = new WeakMap<World, ReleaseState>()

// git と npm の実物を使用しない Scenario
const systemWorlds = new WeakSet<World>()

Before({ tags: '@system' }, function (this: World) {
  systemWorlds.add(this)
})

export function stateOf(world: World): ReleaseState {
  const existing = states.get(world)
  if (existing !== undefined) return existing
  const temporary = mkdtempSync(path.join(tmpdir(), 'ci-features-mcp-release-'))
  const root = realpathSync(temporary)
  const created: ReleaseState = {
    root,
    repository: '',
    plugin: 'pecot-tools',
    ghDirectory: path.join(root, 'gh'),
    npmDirectory: path.join(root, 'npm'),
    isReleaseMissing: false,
    originSlug: ORIGIN_SLUG,
    isGithubReal: false,
    packMode: '',
    headTags: [],
    statusLines: [],
    changedLine: '',
    buildOutputs: ['cli/dist/main.js'],
    attachedBefore: undefined,
    workspaceEnvironment: {},
    installDirectory: '',
    toolNames: [],
    registry: undefined,
    auditedFingerprint: '',
    recordedFingerprint: '',
    cleanups: [],
  }
  mkdirSync(path.join(created.ghDirectory, 'assets'), { recursive: true })
  writeFileSync(path.join(created.ghDirectory, 'calls.log'), '')
  mkdirSync(created.npmDirectory)
  writeFileSync(path.join(created.npmDirectory, 'calls.log'), '')
  writeFileSync(path.join(created.npmDirectory, 'registry.json'), '{}\n')
  const binDirectory = path.join(root, 'bin')
  mkdirSync(binDirectory)
  symlinkSync(path.join(import.meta.dirname, 'doubles/gh-release.sh'), path.join(binDirectory, 'gh'))
  symlinkSync(path.join(import.meta.dirname, 'doubles/npm.mjs'), path.join(binDirectory, 'npm'))
  // build の結果は作業ツリーから写すので、pnpm の install と build は省略する。処理が build の前に削除する dist だけ、写し直す
  writeFileSync(path.join(binDirectory, 'pnpm'), PNPM_TEST_DOUBLE)
  chmodSync(path.join(binDirectory, 'pnpm'), 0o755)
  states.set(world, created)
  return created
}

// 失敗の表示に使う出力。npm pack と npm publish の中身の一覧を除外する
export function failureLog(output: string): string {
  return output.split('\n').filter(line => !line.startsWith('npm notice')).slice(-120).join('\n')
}

// 最後の When の結果。出力は、標準出力と標準エラー出力をつなげる
export function resultOf(world: CiWorld): CommandResult {
  const { status, stdout, stderr } = world.last
  return { status, output: stdout + stderr }
}

export function saveResult(world: CiWorld, { status, output }: CommandResult): void {
  world.runs.push({ status, stdout: output, stderr: '' })
  world.attach(output, 'text/plain')
}

After(async function (this: World) {
  const state = states.get(this)
  if (state === undefined) return
  for (const cleanup of state.cleanups) await cleanup()
  rmSync(state.root, { recursive: true, force: true })
})

export function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function readJson(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed)) throw new TypeError(`オブジェクトではない: ${file}`)
  return parsed
}

export function writeJson(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(value, undefined, 2)}\n`)
}

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
// GitHub の実物を使用しない Scenario では、実在しない owner と名前にする
const ORIGIN_SLUG = 'acme-labs/example-repo'
const SLIDEV_ESLINT = 'plugins/pecot-visual/assets/slidev/scripts/eslint'

// 脆弱性の確認が、確認の要否と、実行時にインストールするパッケージを決めるために読むファイル
const AUDIT_SOURCES = ['nx.json', 'pnpm-workspace.yaml', 'tools/ci/src/audit-canary', 'tools/ci/src/audit-exceptions.json']

interface Source {
  // git が追跡するファイルを写すパス
  readonly tracked: readonly string[]
  // git が追跡しない build の結果。リリースの処理は、build 済みのディレクトリを npm パッケージに入れる
  readonly built: readonly string[]
  readonly build: string
  // @system の Scenario が写す、このプラグインの npm パッケージの作成だけが読むファイル
  readonly published: readonly string[]
  // npm のテストダブルの install が、依存を探し始めるディレクトリ
  readonly installFrom: string
}

const SOURCES: ReadonlyMap<string, Source> = new Map(Object.entries({
  'pecot-tools': {
    tracked: ['plugins/pecot-tools'],
    built: ['plugins/pecot-tools/cli/dist'],
    build: 'pnpm exec nx run pecot-tools:build-cli',
    published: AUDIT_SOURCES,
    installFrom: 'plugins/pecot-tools/cli',
  },
  'pecot-workflow': {
    tracked: ['plugins/pecot-workflow', 'libs/workflow-core'],
    built: ['plugins/pecot-workflow/cli/dist', 'libs/workflow-core/dist'],
    build: 'pnpm exec nx run pecot-workflow:build-cli',
    published: ['plugins/pecot-workflow/cli/templates', 'plugins/pecot-workflow/cli/workflows', 'plugins/pecot-workflow/cli/assets', 'plugins/pecot-workflow/vendor', 'libs/workflow-core/package.json'],
    // micromark は、リポジトリのルートに古いバージョンがあるので、workflow-core から探す
    installFrom: 'libs/workflow-core',
  },
  'pecot-visual': {
    tracked: ['plugins/pecot-visual', 'libs/text-rules'],
    built: [
      'plugins/pecot-visual/cli/dist',
      ...['_shared', 'slidev-pages-lint', 'text-constraints', 'validate-references'].map(name => `${SLIDEV_ESLINT}/${name}/dist`),
      'libs/text-rules/dist',
    ],
    build: 'pnpm exec nx run-many -t build-cli build-slidev -p pecot-visual',
    published: [
      ...['cli/src/dev-install-lib.sh', 'cli/src/self-exec.mjs', 'assets', 'skills'].map(file => `plugins/pecot-visual/${file}`),
      ...['package.json', 'project.json', 'src/rules.ts'].map(file => `libs/text-rules/${file}`),
      ...AUDIT_SOURCES,
    ],
    installFrom: 'plugins/pecot-visual/cli',
  },
}))

function sourceOf(plugin: Plugin): Source {
  const source = SOURCES.get(plugin)
  if (source === undefined) throw new Error(`写すファイルの一覧が無い: ${plugin}`)
  return source
}

// どのプラグインのリリースでも読むファイルと、リリースのコミットを作成する nx の設定
const COMMON_FILES = [
  'plugins/pecot-coordinator/.claude-plugin',
  'plugins/pecot-coordinator/project.json',
  'tools/ci/bin',
  'tools/ci/src/mcp-publish-common.sh',
  'tools/ci/src/self-exec.mjs',
  'tools/ci/src/audit-exceptions.json',
  'tools/ci/src/audit-canary',
  'tools/ci/src/release',
  'nx.json',
  'pnpm-workspace.yaml',
  'LICENSE',
]

// このリポジトリに無い project の release group は、一時ディレクトリのリポジトリの nx が読めない
// プラグインと一緒に写す、ライブラリの release group
const LIBRARY_GROUPS: ReadonlyMap<string, string> = new Map([['pecot-workflow', 'workflow-core'], ['pecot-visual', 'text-rules']])

// pecot-workflow の MCP サーバの build は、workflow-core の build の結果が無いと、実物と同じく終了コード 1 で失敗する
const PNPM_TEST_DOUBLE = `#!/bin/bash
case "$*" in
    *"@pecot/slidev-assets-dev run build"*)
        for built in "$BUILT_ESLINT_DIR"/*/dist; do
            name="$(basename "$(dirname "$built")")"
            target="../../${SLIDEV_ESLINT}/$name"
            [ -d "$target" ] && cp -a "$built" "$target/dist"
        done
        ;;
    *"@pecot/pecot-tools-cli run build"*)
        for output in $PNPM_TEST_DOUBLE_BUILD; do
            mkdir -p "$(dirname "$output")"
            echo '// build' > "$output"
        done
        ;;
    *"@pecot/workflow-core-src run build"*)
        mkdir -p libs/workflow-core/dist
        echo '// workflow-core build' > libs/workflow-core/dist/index.js
        ;;
    *"@pecot/pecot-workflow-cli run build"*)
        if [ ! -e ../../libs/workflow-core/dist/index.js ]; then
            echo "error TS2307: Cannot find module '@pecot/workflow-core/domain/app-manifest.js' or its corresponding type declarations."
            exit 1
        fi
        mkdir -p cli/dist
        echo '// pecot-workflow build' > cli/dist/main.js
        ;;
    *"@pecot/text-rules-src run build"*)
        mkdir -p libs/text-rules/dist
        echo '// text-rules build' > libs/text-rules/dist/index.js
        ;;
    *"@pecot/pecotv-cli run build"*)
        mkdir -p cli/dist
        echo '// pecot-visual build' > cli/dist/main.js
        ;;
esac
exit 0
`

const GIT_ENVIRONMENT = {
  GIT_CONFIG_GLOBAL: '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}

// hook から実行されたときの GIT_DIR などを、一時ディレクトリのリポジトリの操作に引き継がない
function baseEnvironment(): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const [name, value] of Object.entries(process.env)) {
    if (name === 'NX_DRY_RUN' || name === 'PECOT_RELEASE_TEST_NPM_CACHE' || name.startsWith('GIT_') || name.startsWith('PECOT_AUDIT_')) continue
    Object.assign(environment, { [name]: value })
  }
  return { ...environment, ...GIT_ENVIRONMENT }
}

export function git(world: World, ...arguments_: readonly string[]): string {
  return execFileSync('git', ['-C', stateOf(world).repository, ...arguments_], { env: baseEnvironment(), encoding: 'utf8' })
}

function findCommand(name: string): string {
  const directories = (process.env['PATH'] ?? '').split(path.delimiter)
  for (const directory of directories) {
    const candidate = path.join(directory, name)
    if (directory !== '' && existsSync(candidate)) return candidate
  }
  throw new Error(`${name} が PATH に無い`)
}

// npm パッケージの作成のスクリプトが実行する git のコマンドに、state の内容で応答する
function respondPublishGit(world: CiWorld, plugin: Plugin): void {
  const { repository, originSlug, headTags, statusLines } = stateOf(world)
  respondGit(world, publishGitResponses({
    repository,
    originUrl: `https://github.com/${originSlug}.git`,
    tags: headTags.map(tag => `${tag}\n`).join(''),
    status: statusLines.map(line => `${line}\n`).join(''),
    statusPaths: sourceOf(plugin).tracked,
  }))
}

export function isSystem(world: World): boolean {
  return systemWorlds.has(world)
}

export function tagHead(world: World, tag: string): void {
  if (systemWorlds.has(world)) stateOf(world).headTags.push(tag)
  else git(world, 'tag', tag, 'HEAD')
}

// 脆弱性を確認した commit。リリースの前は HEAD の親で、開発版は HEAD で確認する
export function auditedCommit(world: World, kind: string): string {
  if (systemWorlds.has(world)) return kind === '開発版' ? HEAD_COMMIT : PARENT_COMMIT
  return git(world, 'rev-parse', kind === '開発版' ? 'HEAD' : 'HEAD^').trim()
}

export function pluginManifestPath(world: World, plugin: string): string {
  return path.join(stateOf(world).repository, 'plugins', plugin, '.claude-plugin/plugin.json')
}

export function pluginVersion(world: World, plugin: string): string {
  return String(readJson(pluginManifestPath(world, plugin))['version'])
}

export function setPluginVersion(world: World, plugin: string, version: string): void {
  const manifestPath = pluginManifestPath(world, plugin)
  writeJson(manifestPath, { ...readJson(manifestPath), version })
}

// project.json を、名前とリリースの設定だけにする。ほかの project への依存は、一時ディレクトリのリポジトリに無い project を指定する
function reduceProjects(repository: string, files: readonly string[], plugins: readonly Plugin[]): void {
  const projectFiles = files.filter(name => path.basename(name) === 'project.json')
  for (const file of projectFiles) {
    const project = readJson(path.join(repository, file))
    writeJson(path.join(repository, file), { name: project['name'], release: project['release'], targets: {} })
  }
  const config = readJson(path.join(repository, 'nx.json'))
  const release = config['release']
  if (!isRecord(release) || !isRecord(release['groups'])) throw new TypeError('nx.json に release.groups が無い')
  const kept = new Set(['pecot-coordinator', ...plugins, ...plugins.map(plugin => LIBRARY_GROUPS.get(plugin))])
  const groups = Object.fromEntries(Object.entries(release['groups']).filter(([name]) => kept.has(name)))
  writeJson(path.join(repository, 'nx.json'), { release: { ...release, groups } })
  writeJson(path.join(repository, 'package.json'), { name: 'release-scenario', version: '0.0.0', private: true })
}

// @system の Scenario のリポジトリに写さないディレクトリ
const UNPUBLISHED = new Set(['node_modules', 'dist'])

// npm パッケージの作成のスクリプトが読むファイル。build の結果は、pnpm のテストダブルが作成する
function createPublishSources(world: World, plugin: Plugin, version: string | undefined): void {
  const state = stateOf(world)
  state.repository = path.join(state.root, 'repository')
  state.packMode = 'create'
  const files = ['.claude-plugin', 'package.json', 'cli/package.json', 'cli/bin', 'cli/docs', 'cli/src/pnpm-lib.sh'].map(file => `plugins/${plugin}/${file}`)
  for (const file of [...files, ...sourceOf(plugin).published, 'tools/ci/bin', 'tools/ci/src/mcp-publish-common.sh', 'tools/ci/src/self-exec.mjs', 'LICENSE']) {
    cpSync(path.join(REPO_ROOT, file), path.join(state.repository, file), { recursive: true, verbatimSymlinks: true, filter: source => !UNPUBLISHED.has(path.basename(source)) })
  }
  if (version !== undefined) setPluginVersion(world, plugin, version)
  linkModules(state.repository)
}

// 作業ツリーのファイルのうち、git が無視しないものを、一時ディレクトリに写す
function copySources(repository: string, paths: readonly string[]): readonly string[] {
  const listed = execFileSync('git', ['-C', REPO_ROOT, 'ls-files', '-z', '--cached', '--others', '--exclude-standard', '--', ...paths], { env: baseEnvironment(), encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const files = [...new Set(listed.split('\0'))].filter(file => file !== '' && existsSync(path.join(REPO_ROOT, file)))
  for (const file of files) {
    mkdirSync(path.dirname(path.join(repository, file)), { recursive: true })
    cpSync(path.join(REPO_ROOT, file), path.join(repository, file), { recursive: true, verbatimSymlinks: true })
  }
  return files
}

function commitSources(world: World): void {
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', stateOf(world).repository], { env: baseEnvironment() })
  git(world, 'remote', 'add', 'origin', `https://github.com/${stateOf(world).originSlug}.git`)
  // 脆弱性の確認は、リリースのコミットの親で実行される
  git(world, 'commit', '--quiet', '--allow-empty', '--message', 'リリースの前')
  git(world, 'add', '--all', '--force')
  git(world, 'commit', '--quiet', '--message', 'リリースの対象')
}

// 作業ツリーにあるリリースの処理のファイルを、一時ディレクトリの git のリポジトリに写してコミットする
export function createRepository(world: World, plugins: readonly Plugin[], versions: Readonly<Partial<Record<Plugin, string>>> = {}): void {
  const state = stateOf(world)
  state.repository = path.join(state.root, 'repository')
  const sources = plugins.map(plugin => sourceOf(plugin))
  const files = copySources(state.repository, [...COMMON_FILES, ...PLUGINS.flatMap(plugin => sourceOf(plugin).tracked.map(tracked => `${tracked}/project.json`)), ...sources.flatMap(source => source.tracked)])
  for (const source of sources) {
    for (const directory of source.built) {
      if (!existsSync(path.join(REPO_ROOT, directory))) throw new Error(`${directory} が無い。先に ${source.build} を実行する`)
      cpSync(path.join(REPO_ROOT, directory), path.join(state.repository, directory), { recursive: true })
    }
  }
  rmSync(path.join(state.repository, '.nx'), { recursive: true, force: true })
  // nx release がバージョンの更新の後に実行する、@eval の実行の記録の整理。記録は写していないので、削除が無いと応答する
  mkdirSync(path.join(state.repository, 'tools/scenario-runs/bin'), { recursive: true })
  writeFileSync(path.join(state.repository, 'tools/scenario-runs/bin/scenario-runs.mjs'), 'console.log(JSON.stringify({ deleted: [] }))\n')
  reduceProjects(state.repository, files, plugins)
  for (const plugin of plugins) {
    const version = new Map(Object.entries(versions)).get(plugin)
    if (version !== undefined) setPluginVersion(world, plugin, version)
  }
  commitSources(world)
  linkModules(state.repository)
}

// nx と、pnpm-workspace.yaml を読む yaml の解決元。git のコミットに含めないように、コミットの後に置く
export function linkModules(repository: string): void {
  symlinkSync(path.join(REPO_ROOT, 'node_modules'), path.join(repository, 'node_modules'))
}

// createRepository で作成したリポジトリを、最新の commit だけを取得した clone に置き換える。actions/checkout の既定の動作と同じ
export function keepLatestCommit(world: World): void {
  const state = stateOf(world)
  const clone = path.join(state.root, 'shallow')
  execFileSync('git', ['clone', '--quiet', '--depth', '1', `file://${state.repository}`, clone], { env: baseEnvironment() })
  state.repository = clone
  git(world, 'remote', 'set-url', 'origin', `https://github.com/${state.originSlug}.git`)
  linkModules(clone)
}

// pnpm の install が読む、ワークスペースのすべてのパッケージの定義
const WORKSPACE_FILES = [':(glob)**/package.json', 'pnpm-lock.yaml', '.npmrc', '.gitignore']

// pnpm の実物で依存のインストールと build を実行できるリポジトリを作成する。build の結果と node_modules は写さない
export function createWorkspace(world: World, plugin: Plugin, version?: string): void {
  const state = stateOf(world)
  state.plugin = plugin
  state.repository = path.join(state.root, 'repository')
  copySources(state.repository, [...COMMON_FILES, ...WORKSPACE_FILES, ...sourceOf(plugin).tracked])
  if (version !== undefined) setPluginVersion(world, plugin, version)
  rmSync(path.join(state.root, 'bin/pnpm'))
  state.workspaceEnvironment = {
    // 一時ディレクトリのファイルシステムが異なっても、このリポジトリの install が取得したパッケージを使用する
    pnpm_config_store_dir: path.dirname(execFileSync('pnpm', ['store', 'path'], { cwd: REPO_ROOT, encoding: 'utf8' }).trim()),
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: '1',
  }
  commitSources(world)
}

// Scenario の間で共有する npm のキャッシュ。同じ依存の tarball の情報を、Scenario ごとに取得し直さない
export function sharedNpmCache(): string {
  return path.join(tmpdir(), 'ci-features-npm-cache')
}

export function commandEnvironment(world: World): NodeJS.ProcessEnv {
  const state = stateOf(world)
  const environment = baseEnvironment()
  return {
    ...environment,
    PATH: `${path.join(state.root, 'bin')}${path.delimiter}${environment['PATH'] ?? ''}`,
    REAL_NPM: findCommand('npm'),
    NPM_SHARED_CACHE: sharedNpmCache(),
    NPM_TEST_DOUBLE_DIR: state.npmDirectory,
    NPM_TEST_DOUBLE_PACK: state.packMode,
    GH_TEST_DOUBLE_DIR: state.ghDirectory,
    GH_TEST_DOUBLE_NO_RELEASE: state.isReleaseMissing ? '1' : '',
    PNPM_TEST_DOUBLE_BUILD: state.buildOutputs.join(' '),
    BUILT_ESLINT_DIR: path.join(REPO_ROOT, SLIDEV_ESLINT),
    NX_DAEMON: 'false',
    ...state.workspaceEnvironment,
  }
}

// シェルの手順をファイルに保存して実行する。レジストリのテストダブルがこのプロセスで応答するので、終了を待つ間もイベントループを止めない
export async function runShell(world: World, script: string, cwd: string, environment: Readonly<Record<string, string>> = {}, options: readonly string[] = []): Promise<CommandResult> {
  const state = stateOf(world)
  const file = path.join(mkdtempSync(path.join(state.root, 'command-')), 'command.sh')
  writeFileSync(file, `${script.trim()}\n`)
  const child = spawn('bash', [...options, file], { cwd, env: { ...commandEnvironment(world), ...environment }, stdio: ['ignore', 'pipe', 'pipe'] })
  const chunks: string[] = []
  const collect = (chunk: string): void => {
    chunks.push(chunk)
  }
  child.stdout.setEncoding('utf8').on('data', collect)
  child.stderr.setEncoding('utf8').on('data', collect)
  const status = await new Promise<number>((resolve, reject) => {
    child.on('error', reject)
    child.on('close', (code) => {
      resolve(code ?? -1)
    })
  })
  return { status, output: chunks.join('') }
}

// コマンドの行を、一時ディレクトリのリポジトリのルートで実行し、結果を保存する
export async function runCommandLine(world: CiWorld, commandLine: string, environment: Readonly<Record<string, string>> = {}): Promise<void> {
  const result = await runShell(world, commandLine, stateOf(world).repository, environment)
  saveResult(world, result)
}

// npm パッケージの作成のスクリプトを実行する。@system の Scenario では、git と npm の実物を PATH と環境変数で渡さない
export async function runPublish(world: CiWorld, plugin: Plugin, commandLine: string): Promise<void> {
  await runCommandLine(world, commandLine, publishEnvironment(world, plugin))
}

export function publishEnvironment(world: CiWorld, plugin: Plugin): Readonly<Record<string, string>> {
  if (!systemWorlds.has(world)) return {}
  respondPublishGit(world, plugin)
  const { GIT_DOUBLE = '', PATH = '' } = world.environment
  return {
    GIT_DOUBLE,
    PATH: `${path.join(stateOf(world).root, 'bin')}${path.delimiter}${PATH}`,
    REAL_NPM: '',
    NPM_TEST_DOUBLE_INSTALL: path.join(REPO_ROOT, sourceOf(plugin).installFrom),
  }
}

// npm のテストダブルで、パッケージの最新のバージョンを指定する
export function setLatestVersion(world: World, name: string, version: string): void {
  const file = path.join(stateOf(world).npmDirectory, 'registry.json')
  writeJson(file, { ...readJson(file), [name]: { versions: [version], tags: { latest: version } } })
}

export function ghCalls(world: World): readonly string[] {
  return readFileSync(path.join(stateOf(world).ghDirectory, 'calls.log'), 'utf8').split('\n').filter(line => line !== '')
}

export function assetPath(world: World, name: string): string {
  return path.join(stateOf(world).ghDirectory, 'assets', name)
}

export function auditRecordPath(world: World, plugin: string): string {
  return path.join(stateOf(world).repository, '.nx/release-audit', `${plugin}-audit.json`)
}

// npm パッケージの作成のスクリプトを実行するリポジトリを作成する。@system の Scenario では、git の実物を使用せず、読むファイルだけを写す
export function createPublishRepository(world: World, plugin: Plugin, version?: string): void {
  stateOf(world).plugin = plugin
  if (systemWorlds.has(world)) createPublishSources(world, plugin, version)
  else createRepository(world, [plugin], version === undefined ? {} : { [plugin]: version })
}

function publishedPlugin(name: string): Plugin {
  const plugin = PLUGINS.find(candidate => candidate === name)
  if (plugin === undefined) throw new Error(`npm パッケージの無い配布物: ${name}`)
  return plugin
}

// リポジトリが無ければ作成する。Given がプラグインのバージョンを指定していれば、引数より優先する
export function ensurePublishRepository(world: World, plugin: Plugin, version?: string): void {
  if (stateOf(world).repository !== '') return
  const [declared, ...others] = declaredVersions(world)
  if (others.length > 0) throw new Error('npm パッケージを公開するリポジトリには、1 つのプラグインのバージョンだけを指定する')
  if (declared === undefined) createPublishRepository(world, plugin, version)
  else createPublishRepository(world, publishedPlugin(declared[0]), declared[1])
}

// 脆弱性の確認が、指紋の依存に high 以上の脆弱性が無いと記録した状態にする。指紋は、確認を省略した記録で dry-run を実行して求める
export async function recordPassedAudit(world: CiWorld, plugin: Plugin, head: string): Promise<void> {
  const state = stateOf(world)
  const recordPath = auditRecordPath(world, plugin)
  execFileSync('node', [path.join(REPO_ROOT, 'tools/ci/bin/audit-record.mjs'), 'write', recordPath, 'skipped', head], { env: baseEnvironment() })
  // build の結果を写していない @system の Scenario では、pnpm のテストダブルの build を実行する
  const options = systemWorlds.has(world) ? '--dry-run' : '--dry-run --skip-build'
  const resolved = await runShell(world, `bash plugins/${plugin}/cli/bin/publish-mcp-dist.sh ${options}`, state.repository, publishEnvironment(world, plugin))
  const fingerprint = /^==> 配布ツリーの指紋: ([0-9a-f]{64})$/m.exec(resolved.output)?.[1]
  if (fingerprint === undefined) throw new Error(`依存の指紋が表示されない\n${resolved.output}`)
  state.auditedFingerprint = fingerprint
  const section = { fingerprint, total: 1, vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0, info: 0 }, excepted: [] }
  // 永続層を持つプラグインの記録は、永続層の結果も持つ
  const runtime = existsSync(path.join(REPO_ROOT, 'plugins', plugin, 'cli/bin/runtime-manifest.mjs')) ? { runtime: section } : {}
  writeJson(recordPath, { head, registry: 'https://registry.npmjs.org/', createdAt: new Date().toISOString(), dist: section, ...runtime })
}
