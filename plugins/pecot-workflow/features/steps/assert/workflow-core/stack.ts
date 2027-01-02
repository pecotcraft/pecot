import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { rebaseOnto } from '../../../../../../libs/workflow-core/src/infra/git.js'
import { commitFile, createRepository, git, sha } from './git.js'
import type { CoreState } from './state.js'

// どの Given も作成しないブランチと remote の名前
export const MISSING_BRANCH = 'no-such-branch'
export const MISSING_REMOTE = 'no-such-remote'

export interface Stack {
  readonly origin: string
  /**
  親ブランチ（lower）をチェックアウトした作業ディレクトリ
  */
  readonly lower: string
  /**
  子ブランチ（upper）をチェックアウトした linked worktree
  */
  readonly upper: string
  /**
  子ブランチを作成したときの、親ブランチの先頭
  */
  readonly recordedBase: string
}

export interface Snapshot {
  readonly lower: string
  readonly upper: string
  readonly marker: string
  readonly remoteUpper: string
  readonly lowerFiles: string
}

/**
main ← lower ← upper のスタックしたブランチを作成し、どれも origin に push する
*/
export function createStack(core: CoreState): Stack {
  const root = core.temporaryDirectory()
  const origin = path.join(root, 'origin.git')
  git(root, ['init', '--bare', '-q', '-b', 'main', origin])
  const lower = createRepository(path.join(root, 'lower'))
  git(lower, ['remote', 'add', 'origin', origin])
  git(lower, ['switch', '-q', '-c', 'lower'])
  const recordedBase = commitFile(lower, 'lower.txt', 'l1\n', 'L1')
  const upper = path.join(root, 'upper')
  git(lower, ['worktree', 'add', '-q', '-b', 'upper', upper, 'lower'])
  commitFile(upper, 'upper.txt', 'u1\n', 'U1')
  commitFile(upper, 'upper2.txt', 'u2\n', 'U2')
  git(upper, ['push', '-q', 'origin', 'main', 'lower', 'upper'])
  core.currentStack = { origin, lower, upper, recordedBase }
  return core.currentStack
}

/**
子ブランチのリポジトリを、ファイルの中身を省いた clone に替える。親ブランチの新しいコミットのファイルの中身は、remote だけにある
*/
export function replaceUpperWithPartialClone(core: CoreState): void {
  const stack = createStack(core)
  addLowerCommit(stack)
  git(stack.lower, ['push', '-q', 'origin', 'lower'])
  git(stack.origin, ['config', 'uploadpack.allowFilter', 'true'])
  git(stack.origin, ['config', 'uploadpack.allowAnySHA1InWant', 'true'])
  const upper = path.join(core.temporaryDirectory(), 'partial')
  git(path.dirname(upper), ['clone', '-q', '--filter=blob:none', '--branch', 'upper', `file://${stack.origin}`, upper])
  git(upper, ['branch', '-q', 'lower', 'origin/lower'])
  core.currentStack = { ...stack, upper }
}

export function addLowerCommit(stack: Stack): void {
  commitFile(stack.lower, 'lower2.txt', 'l2\n', 'L2')
}

/**
親ブランチを squash で main にマージする。main には先に別のコミットも追加する
*/
export function squashLowerIntoMain(stack: Stack): void {
  git(stack.lower, ['switch', '-q', 'main'])
  commitFile(stack.lower, 'develop.txt', 'd\n', 'develop work')
  git(stack.lower, ['merge', '-q', '--squash', 'lower'])
  git(stack.lower, ['commit', '-q', '-m', 'squash lower'])
  git(stack.lower, ['push', '-q', 'origin', 'main'])
  git(stack.lower, ['switch', '-q', 'lower'])
}

/**
GitHub と同じく、remote の子ブランチを main の上に書き換える。コミットの日時を変えて、手元のスタックし直しと SHA が異なるようにする
*/
export function rewriteRemoteUpper(core: CoreState): void {
  const { origin, recordedBase } = core.stack
  const clone = core.temporaryDirectory()
  git(clone, ['clone', '-q', origin, '.'])
  git(clone, ['switch', '-q', '-c', 'rewritten', 'origin/main'])
  git(clone, ['cherry-pick', `${recordedBase}..origin/upper`], { GIT_COMMITTER_DATE: '2001-01-01T00:00:00Z' })
  git(clone, ['push', '-q', '-f', 'origin', 'rewritten:upper'])
}

export function rebaseUpper(stack: Stack, newBase: string): void {
  git(stack.upper, ['rebase', '-q', '--onto', newBase, stack.recordedBase])
}

/**
親ブランチと子ブランチで、base.txt の同じ行を別の内容に変更する
*/
export function editSameLine(stack: Stack): void {
  commitFile(stack.upper, 'base.txt', 'upper\n', 'U3 edits base')
  commitFile(stack.lower, 'base.txt', 'lower\n', 'L2 edits base')
}

export function stopWithConflict(core: CoreState): void {
  const stack = createStack(core)
  editSameLine(stack)
  core.before = snapshot(stack)
  const outcome = rebaseOnto(stack.upper, 'lower', stack.recordedBase)
  if (outcome !== 'conflict') throw new Error(`スタックし直しがコンフリクトしない: ${outcome}`)
}

function readIfExists(file: string): string {
  return existsSync(file) ? readFileSync(file, 'utf8') : ''
}

export function snapshot(stack: Stack): Snapshot {
  return {
    lower: sha(stack.lower, 'refs/heads/lower'),
    upper: sha(stack.upper, 'refs/heads/upper'),
    marker: git(stack.upper, ['for-each-ref', '--format=%(objectname)', 'refs/heads/marker']).trim(),
    remoteUpper: sha(stack.origin, 'refs/heads/upper'),
    lowerFiles: [
      git(stack.lower, ['status', '--porcelain']),
      git(stack.lower, ['diff', 'HEAD']),
      readIfExists(path.join(stack.lower, 'untracked.txt')),
    ].join('\n'),
  }
}
