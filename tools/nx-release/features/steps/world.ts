/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Before, setDefaultTimeout, setWorldConstructor, World } from '@cucumber/cucumber'

// nx を起動する Scenario があるので、既定の 5 秒では足りない
setDefaultTimeout(300 * 1000)

export const REPOSITORY = path.resolve(import.meta.dirname, '../../../..')

export interface Run {
  readonly status: number
  readonly stdout: string
  readonly stderr: string
}

export type Author = 'dependabot' | 'github-actions' | 'developer'

const AUTHORS = new Map<Author, { readonly name: string, readonly email: string }>([
  ['dependabot', { name: 'dependabot[bot]', email: '49699333+dependabot[bot]@users.noreply.github.com' }],
  ['github-actions', { name: 'github-actions[bot]', email: '41898282+github-actions[bot]@users.noreply.github.com' }],
  ['developer', { name: 'Developer', email: 'developer@example.com' }],
])

export interface PullCommit {
  readonly author: Author
  readonly message: string
  readonly files: Readonly<Record<string, string>>
  readonly removed?: readonly string[]
}

export type Section = 'dependencies' | 'devDependencies'

// main の package.json に記載する依存
export interface Dependency {
  readonly name: string
  readonly version: string
  readonly section: Section
  readonly files: readonly string[]
}

export class NxReleaseWorld extends World {
  directory = ''
  // step の間で引き継ぐ値
  readonly values = new Map<string, string>()
  runs: Run[] = []
  readonly dependencies: Dependency[] = []
  // main にあるファイル
  readonly base = new Map<string, string>()
  commits: PullCommit[] = []
  // PR の commit が最後に書き込んだ、ファイルごとの内容
  readonly latest = new Map<string, string>()
  // commit していない、作業ツリーの変更
  readonly pending = new Map<string, string>()
  // バージョンを確認するファイルの、リリースの前の内容
  readonly before = new Map<string, string>()

  get repository(): string {
    return path.join(this.directory, 'repository')
  }

  get last(): Run {
    const run = this.runs.at(-1)
    if (run === undefined) throw new Error('When の step が実行されていない')
    return run
  }

  get output(): string {
    return `${this.last.stdout}\n${this.last.stderr}`
  }

  value(name: string): string {
    const found = this.values.get(name)
    if (found === undefined) throw new Error(`値が用意されていない: ${name}`)
    return found
  }

  run(command: string, arguments_: readonly string[], environment: NodeJS.ProcessEnv = cleanEnvironment()): Run {
    const done = spawnSync(command, arguments_, { cwd: this.repository, encoding: 'utf8', env: environment, maxBuffer: 64 * 1024 * 1024 })
    const run = { status: done.status ?? -1, stdout: done.stdout, stderr: done.stderr }
    this.runs.push(run)
    return run
  }
}

setWorldConstructor(NxReleaseWorld)

Before(function (this: NxReleaseWorld) {
  const created = mkdtempSync(path.join(tmpdir(), 'nx-release-features-'))
  this.directory = realpathSync(created)
  mkdirSync(this.repository)
})

After(function (this: NxReleaseWorld) {
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
})

// 製品の git と nx が、呼び出し元のリポ・利用者の git の設定・実行中の nx の task を読まないようにする
export function cleanEnvironment(author: Author = 'developer'): NodeJS.ProcessEnv {
  const kept = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && !name.startsWith('NX_'))
  const { name = '', email = '' } = AUTHORS.get(author) ?? {}
  return {
    ...Object.fromEntries(kept),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    NX_DAEMON: 'false',
  }
}

// 準備と確認に使う git
export function git(cwd: string, arguments_: readonly string[], author: Author = 'developer'): string {
  return execFileSync('git', arguments_, { cwd, encoding: 'utf8', env: cleanEnvironment(author), stdio: ['ignore', 'pipe', 'pipe'] }).trim()
}

export function writeFile(file: string, content: string): void {
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
}

export function commitFiles(cwd: string, files: Readonly<Record<string, string>>, message: string, author: Author = 'developer'): string {
  for (const [file, content] of Object.entries(files)) writeFile(path.join(cwd, file), content)
  const messageFile = path.join(cwd, '.git', 'COMMIT_MESSAGE')
  writeFileSync(messageFile, message)
  git(cwd, ['add', '-A'], author)
  git(cwd, ['commit', '-q', '--allow-empty', '--cleanup=verbatim', '-F', messageFile], author)
  return git(cwd, ['rev-parse', 'HEAD'])
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError(`オブジェクトではない: ${JSON.stringify(value)}`)
  return value
}
