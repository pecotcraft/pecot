/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, setDefaultTimeout } from '@cucumber/cucumber'
import type { World } from '@cucumber/cucumber'

// npm のレジストリで依存を解決し、npm パッケージを install する Scenario があるので、既定の 5 秒では足りない
setDefaultTimeout(600 * 1000)

export interface CommandResult {
  readonly status: number
  readonly output: string
}

interface ReleaseState {
  // Scenario が作成するファイルを置く一時ディレクトリ
  readonly root: string
  // リリースの処理を実行する、一時ディレクトリの git のリポジトリ
  repository: string
  // gh のテストダブルが、呼び出しの引数と添付されたファイルを保存するディレクトリ
  ghDirectory: string
  isReleaseMissing: boolean
  // Given が Release に添付したファイルの内容
  attachedBefore: Buffer | undefined
  result: CommandResult | undefined
  // npm パッケージを install したディレクトリ
  installDirectory: string
  toolNames: readonly string[]
}

const states = new WeakMap<World, ReleaseState>()

export function stateOf(world: World): ReleaseState {
  const existing = states.get(world)
  if (existing !== undefined) return existing
  const temporary = mkdtempSync(path.join(tmpdir(), 'ci-features-mcp-release-'))
  const created: ReleaseState = {
    root: realpathSync(temporary),
    repository: '',
    ghDirectory: '',
    isReleaseMissing: false,
    attachedBefore: undefined,
    result: undefined,
    installDirectory: '',
    toolNames: [],
  }
  states.set(world, created)
  return created
}

export function resultOf(world: World): CommandResult {
  const { result } = stateOf(world)
  if (result === undefined) throw new Error('コマンドを実行する When の step が実行されていない')
  return result
}

After(function (this: World) {
  const state = states.get(this)
  if (state !== undefined) rmSync(state.root, { recursive: true, force: true })
})

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function readJson(file: string): Readonly<Record<string, unknown>> {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isRecord(parsed)) throw new TypeError(`オブジェクトではない: ${file}`)
  return parsed
}

export const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..')
export const TOOLS_PATH = 'plugins/pecot-tools'
// gh の -R の値は origin の URL から決まるので、実在しない owner と名前の URL を登録する
export const ORIGIN_SLUG = 'acme-labs/example-repo'

const PLUGIN_FILES = [
  `${TOOLS_PATH}/.claude-plugin`,
  `${TOOLS_PATH}/cli/src/pnpm-lib.sh`,
  `${TOOLS_PATH}/package.json`,
  `${TOOLS_PATH}/cli/package.json`,
  `${TOOLS_PATH}/cli/bin`,
  `${TOOLS_PATH}/cli/docs`,
  `${TOOLS_PATH}/cli/dist`,
  'libs/ci/bin/attach-mcp-tgz.sh',
  'libs/ci/bin/origin-slug.mjs',
  'libs/ci/src/mcp-publish-common.sh',
  'LICENSE',
]

// 引数を calls.log に 1 行ずつ記録する。release upload は、Release の添付ファイルとして assets/ に同じ名前で保存する
const GH_TEST_DOUBLE = `#!/bin/bash
printf '%s\\n' "$*" >> "$GH_TEST_DOUBLE_DIR/calls.log"
case "$1 $2" in
    "release view")
        if [ "\${GH_TEST_DOUBLE_NO_RELEASE:-}" = 1 ]; then
            echo "release not found" >&2
            exit 1
        fi
        ;;
    "release upload")
        cp "$4" "$GH_TEST_DOUBLE_DIR/assets/$(basename "$4")"
        ;;
esac
exit 0
`

// npm の実物に、install のときだけ、Scenario の間で共有するキャッシュを指定する。依存の解決は実物のレジストリで行う
const NPM_WRAPPER = `#!/bin/bash
case "$1" in
    install) exec "$REAL_NPM" "$@" "--cache=$NPM_SHARED_CACHE" --prefer-offline ;;
esac
exec "$REAL_NPM" "$@"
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
    if (name === 'NX_DRY_RUN' || name === 'PECOT_RELEASE_TEST_NPM_CACHE' || name.startsWith('GIT_')) continue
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

// pecot-tools のリリースの処理に必要なファイルだけを持つ git のリポジトリを、一時ディレクトリに作成する
export function createRepository(world: World, version: string | undefined): void {
  const distribution = path.join(REPO_ROOT, TOOLS_PATH, 'cli/dist')
  if (!existsSync(distribution)) throw new Error(`${distribution} が無い。先に pnpm exec nx run pecot-tools:build-cli を実行する`)
  const state = stateOf(world)
  state.repository = path.join(state.root, 'repository')
  state.ghDirectory = path.join(state.root, 'gh')
  mkdirSync(path.join(state.ghDirectory, 'assets'), { recursive: true })
  writeFileSync(path.join(state.ghDirectory, 'calls.log'), '')
  for (const file of PLUGIN_FILES) cpSync(path.join(REPO_ROOT, file), path.join(state.repository, file), { recursive: true })
  const binDirectory = path.join(state.root, 'bin')
  mkdirSync(binDirectory)
  const commands = new Map([['gh', GH_TEST_DOUBLE], ['npm', NPM_WRAPPER]])
  for (const [name, script] of commands) {
    writeFileSync(path.join(binDirectory, name), script)
    chmodSync(path.join(binDirectory, name), 0o755)
  }
  if (version !== undefined) {
    const manifestPath = path.join(state.repository, TOOLS_PATH, '.claude-plugin/plugin.json')
    writeFileSync(manifestPath, `${JSON.stringify({ ...readJson(manifestPath), version }, undefined, 2)}\n`)
  }
  execFileSync('git', ['init', '--quiet', '--initial-branch=main', state.repository], { env: baseEnvironment() })
  git(world, 'remote', 'add', 'origin', `https://github.com/${ORIGIN_SLUG}.git`)
  git(world, 'add', '--all', '--force')
  git(world, 'commit', '--quiet', '--message', 'リリースの対象')
}

export function pluginVersion(world: World): string {
  const manifest = readJson(path.join(stateOf(world).repository, TOOLS_PATH, '.claude-plugin/plugin.json'))
  return String(manifest['version'])
}

// Scenario の間で共有する npm のキャッシュ。同じ依存の tarball の情報を、Scenario ごとに取得し直さない
export function sharedNpmCache(): string {
  return path.join(tmpdir(), 'ci-features-npm-cache')
}

// When の doc string のコマンドの行を、リポジトリのルートで実行する
export function runCommandLine(world: World, commandLine: string): CommandResult {
  const [command, ...arguments_] = commandLine.trim().split(/\s+/)
  if (command === undefined || command === '') throw new Error('doc string にコマンドの行が無い')
  const state = stateOf(world)
  const binDirectory = path.join(state.root, 'bin')
  const environment = baseEnvironment()
  const result = spawnSync(command, arguments_, {
    cwd: state.repository,
    encoding: 'utf8',
    env: {
      ...environment,
      PATH: `${binDirectory}${path.delimiter}${environment['PATH'] ?? ''}`,
      REAL_NPM: findCommand('npm'),
      NPM_SHARED_CACHE: sharedNpmCache(),
      GH_TEST_DOUBLE_DIR: state.ghDirectory,
      GH_TEST_DOUBLE_NO_RELEASE: state.isReleaseMissing ? '1' : '',
    },
  })
  if (result.error !== undefined) throw result.error
  return { status: result.status ?? -1, output: `${result.stdout}${result.stderr}` }
}

export function ghCalls(world: World): readonly string[] {
  return readFileSync(path.join(stateOf(world).ghDirectory, 'calls.log'), 'utf8').split('\n').filter(line => line !== '')
}

export function assetPath(world: World, name: string): string {
  return path.join(stateOf(world).ghDirectory, 'assets', name)
}
