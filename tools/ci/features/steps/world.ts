/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import { execFileSync, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Before, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber'
import { parse } from 'yaml'

// nx を数回起動する Scenario があるので、既定の 5 秒では足りない
setDefaultTimeout(600 * 1000)

export const REPOSITORY = path.resolve(import.meta.dirname, '../../../..')
export const DOUBLES = path.join(import.meta.dirname, 'doubles')

export interface Run {
  readonly status: number
  readonly stdout: string
  readonly stderr: string
}

export class CiWorld extends World {
  directory = ''
  // step の間で受け渡す値と、コマンドの `$名前` に入れる値
  readonly values = new Map<string, string>()
  environment: Record<string, string> = {}
  runs: Run[] = []
  // Before が保存し、After が元に戻す環境変数
  savedEnvironment: NodeJS.ProcessEnv = {}

  get last(): Run {
    const run = this.runs.at(-1)
    if (run === undefined) throw new Error('When の step が実行されていない')
    return run
  }

  value(name: string): string {
    const found = this.values.get(name)
    if (found === undefined) throw new Error(`値が用意されていない: ${name}`)
    return found
  }

  fill(text: string): string {
    return text.replaceAll(/\$([A-Z][A-Z0-9_]*)/g, (_, name: string) => this.value(name))
  }

  subdirectory(name: string): string {
    const directory = path.join(this.directory, name)
    mkdirSync(directory, { recursive: true })
    return directory
  }

  // 実行ファイルの手前に置くディレクトリを PATH の先頭に追加する
  prependPath(directory: string): void {
    this.environment['PATH'] = `${directory}${path.delimiter}${this.environment['PATH'] ?? process.env['PATH'] ?? ''}`
  }

  run(command: string, arguments_: readonly string[], cwd: string, environment: Readonly<Record<string, string>> = {}): Run {
    const done = spawnSync(command, arguments_, { cwd, encoding: 'utf8', env: { ...process.env, ...this.environment, ...environment }, maxBuffer: 64 * 1024 * 1024 })
    const run = { status: done.status ?? -1, stdout: done.stdout, stderr: done.stderr }
    this.runs.push(run)
    return run
  }
}

setWorldConstructor(CiWorld)

// 製品の git が、呼び出し元のリポと利用者の git の設定を読まないようにする
Before(function (this: CiWorld) {
  this.savedEnvironment = { ...process.env }
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('GIT_')) Reflect.deleteProperty(process.env, name)
  }
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
  })
  const created = mkdtempSync(path.join(tmpdir(), 'ci-features-'))
  this.directory = realpathSync(created)
})

After(function (this: CiWorld) {
  for (const name of Object.keys(process.env)) Reflect.deleteProperty(process.env, name)
  Object.assign(process.env, this.savedEnvironment)
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
})

// 製品の nx が、実行中の nx の task の変数を読まないようにする。After が元に戻す
export function clearNxVariables(): void {
  for (const name of Object.keys(process.env)) {
    if (name.startsWith('NX_')) Reflect.deleteProperty(process.env, name)
  }
  process.env['NX_DAEMON'] = 'false'
}

// 準備と確認に使う git
export function git(cwd: string, arguments_: readonly string[]): string {
  return execFileSync('git', arguments_, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export function doesGitSucceed(cwd: string, arguments_: readonly string[]): boolean {
  return spawnSync('git', arguments_, { cwd, stdio: 'ignore' }).status === 0
}

export function commitFile(cwd: string, file: string, content: string, message: string): string {
  writeFile(path.join(cwd, file), content)
  git(cwd, ['add', file])
  git(cwd, ['commit', '-q', '-m', message])
  return git(cwd, ['rev-parse', 'HEAD'])
}

export function writeFile(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

export function writeExecutable(file: string, content: string): void {
  writeFile(file, content)
  chmodSync(file, 0o755)
}

// gh のテストダブルを PATH の先頭に置き、応答を読むディレクトリを返す
export function installGh(world: CiWorld, responses: Readonly<Record<string, unknown>>): string {
  const directory = world.subdirectory('gh')
  const bin = world.subdirectory('gh-bin')
  symlinkSync(path.join(DOUBLES, 'gh.mjs'), path.join(bin, 'gh'))
  world.prependPath(bin)
  world.environment['GH_DOUBLE'] = directory
  world.environment['GH_TOKEN'] = 'token'
  writeFile(path.join(directory, 'api.json'), JSON.stringify(responses))
  return directory
}

// step が GITHUB_PATH に出力したディレクトリを、後の step の PATH に追加する
export function addPaths(world: CiWorld, file: string): void {
  const added = readFileSync(file, 'utf8').split('\n').filter(line => line !== '')
  for (const directory of added) world.prependPath(directory)
  writeFile(file, '')
}

// gh のテストダブルに、指定した回数だけ返すエラーを用意する。キーは `<メソッド> <route>`
export function failGh(directory: string, failures: Readonly<Record<string, { readonly status: number, readonly message: string, readonly times: number }>>): void {
  writeFile(path.join(directory, 'failures.json'), JSON.stringify(failures))
}

// gh のテストダブルが受けた要求の一覧。`<メソッド> <route>` の形
export function ghRequests(directory: string): readonly string[] {
  const log = path.join(directory, 'requests.log')
  return existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(line => line !== '') : []
}

// 参照を commit に解決する、git の引数の接尾辞
export const PEELED = '^{commit}'

export interface GitResponse {
  readonly stdout?: string
  readonly stderr?: string
  readonly status?: number
  readonly archived?: { readonly directory: string, readonly paths: readonly string[] }
}

// git のテストダブルを PATH の先頭に置き、引数の行ごとの応答を追加する。同じ引数の行には、呼び出しの回数の順に応答する
export function respondGit(world: CiWorld, responses: Readonly<Record<string, readonly GitResponse[]>>): void {
  const directory = world.subdirectory('git')
  const bin = path.join(world.directory, 'git-bin')
  const file = path.join(directory, 'responses.json')
  if (!existsSync(bin)) {
    mkdirSync(bin)
    symlinkSync(path.join(DOUBLES, 'git.mjs'), path.join(bin, 'git'))
    world.prependPath(bin)
    world.environment['GIT_DOUBLE'] = directory
    writeFile(file, '{}')
    writeFile(path.join(directory, 'calls.log'), '')
  }
  const added = record(JSON.parse(readFileSync(file, 'utf8')))
  writeFile(file, JSON.stringify({ ...added, ...responses }))
}

// git のテストダブルが受けた、引数の行の一覧
export function gitCalls(world: CiWorld): readonly string[] {
  return readFileSync(path.join(world.directory, 'git/calls.log'), 'utf8').split('\n').filter(line => line !== '')
}

// コマンドのスクリプトを、このリポの中のパスに直して実行する
export function runScript(world: CiWorld, command: string, cwd: string, environment: Readonly<Record<string, string>> = {}): Run {
  const [program = '', script = '', ...arguments_] = world.fill(command).trim().split(' ')
  return world.run(program, [path.join(REPOSITORY, script), ...arguments_], cwd, environment)
}

export function commandPath(command: string): string {
  const directories = (process.env['PATH'] ?? '').split(path.delimiter)
  for (const directory of directories) {
    const candidate = path.join(directory, command)
    if (directory !== '' && spawnSync('test', ['-x', candidate]).status === 0) return candidate
  }
  throw new Error(`PATH に無い: ${command}`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError(`オブジェクトではない: ${JSON.stringify(value)}`)
  return value
}

export function list(value: unknown): readonly unknown[] {
  if (!Array.isArray(value)) throw new TypeError(`配列ではない: ${JSON.stringify(value)}`)
  return value
}

export function text(value: unknown): string {
  if (typeof value !== 'string') throw new TypeError(`文字列ではない: ${JSON.stringify(value)}`)
  return value
}

// 文章に含まれる URL を、先頭から順に返す
export function linksIn(value: string): readonly string[] {
  return value.match(/https:\/\/\S+/g) ?? []
}

export function workflowJob(workflow: string, job: string): Record<string, unknown> {
  const source: unknown = parse(readFileSync(path.join(REPOSITORY, '.github/workflows', workflow), 'utf8'))
  const defined = record(record(source)['jobs'])
  const jobs = new Map(Object.entries(defined))
  return record(jobs.get(job))
}

// ワークフローの job の step を、名前で取り出す
export function workflowStep(workflow: string, job: string, name: string): Record<string, unknown> {
  const { steps } = workflowJob(workflow, job)
  if (!Array.isArray(steps)) throw new TypeError(`steps が無い: ${workflow} ${job}`)
  const names = steps.map(step => record(step)['name'])
  const index = names.indexOf(name)
  if (index === -1) throw new Error(`step が無い: ${workflow} ${job} ${name}`)
  return { ...record(steps.at(index)), index, names }
}

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(step: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${step.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}
