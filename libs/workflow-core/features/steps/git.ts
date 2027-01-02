import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

// 準備と確認に使う git。環境変数は world.ts の Before が設定する
export function git(cwd: string, arguments_: readonly string[], environment: Readonly<Record<string, string>> = {}): string {
  return execFileSync('git', arguments_, { cwd, env: { ...process.env, ...environment }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

export function sha(cwd: string, reference: string): string {
  return git(cwd, ['rev-parse', '--verify', reference]).trim()
}

export function currentBranch(cwd: string): string {
  return git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']).trim()
}

// 新しい順のコミットの件名
export function subjects(cwd: string, range: string): readonly string[] {
  return git(cwd, ['log', '--format=%s', range]).split('\n').filter(line => line !== '')
}

export function commitFile(cwd: string, file: string, content: string, message: string): string {
  writeFileSync(path.join(cwd, file), content)
  git(cwd, ['add', file])
  git(cwd, ['commit', '-q', '-m', message])
  return sha(cwd, 'HEAD')
}

export function createRepository(directory: string): string {
  mkdirSync(directory, { recursive: true })
  git(directory, ['init', '-q', '-b', 'main'])
  commitFile(directory, 'base.txt', 'base\n', 'init')
  return directory
}
