/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリ */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { After, Before, World, setDefaultTimeout, setWorldConstructor } from '@cucumber/cucumber'

// claude plugin validate を 5 つの対象に実行するので、既定の 5 秒では足りない
setDefaultTimeout(120 * 1000)

export const REPOSITORY = path.resolve(import.meta.dirname, '../../..')

export class HookWorld extends World {
  directory = ''
  // hook を実行する、最小構成のリポジトリ
  repository = ''
  // hook に渡す PATH。空なら、呼び出し元の PATH に、引数を記録する claude を重ねる
  path = ''
  // hook のファイルを読むリポジトリ。既定は、このリポ
  hooks = REPOSITORY
  // Given が用意した、Then が表示を確認するパス。文の規則の違反では、パスの後に `:` と行の番号を付ける
  subject = ''
  status = -1
  output = ''
}

// 呼び出し元のリポと利用者の git の設定を読まない環境
function environment(): NodeJS.ProcessEnv {
  // pre-commit と CI が渡す push の範囲の変数も、hook に渡さない
  const dropped = ['GIT_', 'PRE_COMMIT_', 'PECOT_VERSION_PLAN_']
  const kept = Object.entries(process.env).filter(([name]) => dropped.every(prefix => !name.startsWith(prefix)))
  return {
    ...Object.fromEntries(kept),
    GIT_CONFIG_GLOBAL: '/dev/null',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Test',
    GIT_AUTHOR_EMAIL: 'test@example.com',
    GIT_COMMITTER_NAME: 'Test',
    GIT_COMMITTER_EMAIL: 'test@example.com',
    NX_DAEMON: 'false',
  }
}

export function git(world: HookWorld, arguments_: readonly string[]): string {
  return execFileSync('git', arguments_, { cwd: world.repository, encoding: 'utf8', env: environment(), maxBuffer: 64 * 1024 * 1024 }).trim()
}

export function write(world: HookWorld, file: string, content: string): void {
  const target = path.join(world.repository, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, content)
}

// main に commit が 1 件あるリポジトリを作成し、ブランチ `topic` に切り替える
export function createRepository(world: HookWorld, files: Readonly<Record<string, string>> = {}): void {
  world.repository = path.join(world.directory, 'repository')
  mkdirSync(world.repository)
  git(world, ['init', '-q', '-b', 'main'])
  const all = Object.entries({ 'README.md': '# fixture\n', ...files })
  for (const [file, content] of all) write(world, file, content)
  git(world, ['add', '-A'])
  git(world, ['commit', '-q', '-m', 'main'])
  git(world, ['update-ref', 'refs/remotes/origin/main', 'main'])
  git(world, ['symbolic-ref', 'refs/remotes/origin/HEAD', 'refs/remotes/origin/main'])
  git(world, ['switch', '-q', '-c', 'topic'])
}

// リポジトリに、追跡するファイルを 1 つ追加する
export function stage(world: HookWorld, file: string, content: string): void {
  if (world.repository === '') createRepository(world)
  write(world, file, content)
  git(world, ['add', '-f', file])
}

// gitlint の版は、pre-commit の設定の rev と同じにする
function gitlint(): string[] {
  const config = readFileSync(path.join(REPOSITORY, '.pre-commit-config.yaml'), 'utf8')
  const lines = config.split('\n')
  const index = lines.findIndex(line => line.includes('github.com/jorisroovers/gitlint'))
  const version = /rev:\s*"?v?([\d.]+)/.exec(lines.at(index + 1) ?? '')?.[1] ?? ''
  return ['uvx', '--python', '3.12', '--from', `gitlint==${version}`, 'gitlint', '--config', '.gitlint']
}

// このリポの設定と libs を読む hook は、このリポで実行する
const RUN_IN_REPOSITORY = new Set(['gitlint', '.githooks/commit-msg/check-commit-text.sh'])

// doc string の hook を、git が渡す引数で実行する
export function runHook(world: HookWorld, command: string): void {
  const [hook = '', ...rest] = command.trim().split(' ')
  const arguments_ = rest.map(argument => (argument === '.git/COMMIT_EDITMSG' ? path.join(world.repository, argument) : argument))
  const file = path.join(world.hooks, hook)
  const program = hook === 'gitlint' ? gitlint() : (hook.endsWith('.sh') ? ['bash', file] : [file])
  const [executable = '', ...leading] = program
  const cwd = RUN_IN_REPOSITORY.has(hook) ? REPOSITORY : world.repository
  const run = spawnSync(executable, [...leading, ...arguments_], { cwd, encoding: 'utf8', env: environment() })
  world.status = run.status ?? -1
  world.output = run.stdout + run.stderr
}

// doc string の hook を pre-push に登録し、一時ディレクトリの bare リポジトリに push する。hook の入力は、git が渡す
export function pushWithHook(world: HookWorld, command: string): void {
  const remote = path.join(world.directory, 'remote.git')
  git(world, ['init', '-q', '--bare', remote])
  git(world, ['remote', 'add', 'origin', remote])
  const hook = path.join(world.repository, '.git/hooks/pre-push')
  mkdirSync(path.dirname(hook), { recursive: true })
  writeFileSync(hook, `#!/usr/bin/env bash\nexec bash '${path.join(world.hooks, command.trim())}' "$@"\n`, { mode: 0o755 })
  const run = spawnSync('git', ['push', 'origin', 'topic'], { cwd: world.repository, encoding: 'utf8', env: environment() })
  world.status = run.status ?? -1
  world.output = run.stdout + run.stderr
}

// hook を pre-commit に登録し、ステージしたファイルを引数に渡して、実際に commit する
export function commitWithHook(world: HookWorld, command: string): void {
  const hook = path.join(world.repository, '.git/hooks/pre-commit')
  mkdirSync(path.dirname(hook), { recursive: true })
  writeFileSync(hook, `#!/usr/bin/env bash\ngit diff --cached --name-only -z | xargs -0 node '${path.join(world.hooks, command)}'\n`, { mode: 0o755 })
  const run = spawnSync('git', ['commit', '-m', 'feat: 変更'], { cwd: world.repository, encoding: 'utf8', env: environment() })
  world.status = run.status ?? -1
  world.output = run.stdout + run.stderr
}

// Cucumber Expression は `/`・`()`・`{}` を特別に読むので、step の文を正規表現にして、文字どおりに一致させる
export function literal(step: string): RegExp {
  // eslint-disable-next-line security/detect-non-literal-regexp -- 引数は step の文の定数
  return new RegExp(`^${step.replaceAll(/[.*+?^${}()|[\]\\/]/g, String.raw`\$&`)}$`)
}

setWorldConstructor(HookWorld)

Before(function (this: HookWorld) {
  const created = mkdtempSync(path.join(tmpdir(), 'githooks-features-'))
  this.directory = realpathSync(created)
})

After(function (this: HookWorld) {
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
})
