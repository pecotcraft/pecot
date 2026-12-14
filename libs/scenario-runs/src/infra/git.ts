/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポのルートの下の、git の追跡するファイル */
import { execFileSync } from 'node:child_process'
import { lstatSync } from 'node:fs'
import path from 'node:path'

function git(cwd: string, arguments_: readonly string[], input?: string): string {
  return execFileSync('git', arguments_, { cwd, encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 })
}

function splitNul(output: string): string[] {
  return output.split('\0').filter(entry => entry !== '')
}

export function findRepositoryRoot(cwd: string): string {
  return git(cwd, ['rev-parse', '--show-toplevel']).trim()
}

export function currentBranch(repositoryRoot: string): string {
  return git(repositoryRoot, ['branch', '--show-current']).trim()
}

export function headCommit(repositoryRoot: string): string {
  return git(repositoryRoot, ['rev-parse', 'HEAD']).trim()
}

/**
HEAD のファイルの blob の SHA
*/
export function headBlobs(repositoryRoot: string): Map<string, string> {
  const blobs = new Map<string, string>()
  const entries = splitNul(git(repositoryRoot, ['ls-tree', '-r', '-z', 'HEAD']))
  for (const entry of entries) {
    const match = /^\d+ blob ([\da-f]+)\t(.+)$/s.exec(entry)
    if (match?.[1] !== undefined && match[2] !== undefined) blobs.set(match[2], match[1])
  }
  return blobs
}

function isRegularFile(file: string): boolean {
  try {
    return lstatSync(file).isFile()
  }
  catch {
    return false
  }
}

/**
作業ツリーのファイルの blob の SHA（git hash-object）。無いファイルは持たない
*/
export function workingTreeBlobs(repositoryRoot: string, files: readonly string[]): Map<string, string> {
  const existing = files.filter(file => isRegularFile(path.join(repositoryRoot, file)))
  const blobs = new Map<string, string>()
  if (existing.length === 0) return blobs
  const objects = git(repositoryRoot, ['hash-object', '--stdin-paths'], `${existing.join('\n')}\n`).trim().split('\n')
  for (const [index, object] of objects.entries()) {
    const file = existing.at(index)
    if (file !== undefined) blobs.set(file, object)
  }
  return blobs
}

/**
追跡しているファイルと、無視されていない未追跡のファイル。シンボリックリンクとディレクトリ（submodule）を除く
*/
export function repositoryFiles(repositoryRoot: string): string[] {
  const files = splitNul(git(repositoryRoot, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']))
  return [...new Set(files)].filter((file) => {
    try {
      return lstatSync(path.join(repositoryRoot, file)).isFile()
    }
    catch {
      // 作業ツリーで消したファイルも、HEAD との違いとして数えるために残す
      return true
    }
  })
}

/**
作業ツリーで HEAD と違うファイル。HEAD に無いファイルと、作業ツリーに無いファイルを含む
*/
export function filesDifferingFromHead(repositoryRoot: string, files: readonly string[]): string[] {
  const head = headBlobs(repositoryRoot)
  const current = workingTreeBlobs(repositoryRoot, files)
  return files.filter(file => !head.has(file) || head.get(file) !== current.get(file))
}

const MAIN_REFS: readonly string[] = ['origin/main', 'main']

function mainReference(repositoryRoot: string): string {
  for (const reference of MAIN_REFS) {
    try {
      git(repositoryRoot, ['rev-parse', '--verify', '--quiet', `${reference}^0`])
      return reference
    }
    catch {
      continue
    }
  }
  throw new Error(`main のブランチが見つかりません: ${MAIN_REFS.join('・')}`)
}

/**
main との分岐点から作業ツリーまでに変わったファイル。無視されていない未追跡のファイルを含む
*/
export function filesChangedFromMain(repositoryRoot: string): string[] {
  const base = git(repositoryRoot, ['merge-base', mainReference(repositoryRoot), 'HEAD']).trim()
  const changed = splitNul(git(repositoryRoot, ['diff', '--name-only', '-z', base]))
  const untracked = splitNul(git(repositoryRoot, ['ls-files', '-z', '--others', '--exclude-standard']))
  return [...new Set([...changed, ...untracked])]
}

function isAncestor(repositoryRoot: string, commit: string, reference: string): boolean {
  try {
    git(repositoryRoot, ['merge-base', '--is-ancestor', commit, reference])
    return true
  }
  catch {
    return false
  }
}

/**
commit が main に含まれず、HEAD から辿れるか
*/
export function isOnBranch(repositoryRoot: string, commit: string): boolean {
  return !isAncestor(repositoryRoot, commit, mainReference(repositoryRoot)) && isAncestor(repositoryRoot, commit, 'HEAD')
}
