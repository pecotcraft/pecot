import { writeFileSync } from 'node:fs'
import path from 'node:path'

import type { CiWorld } from './world.ts'
import { git, writeFile } from './world.ts'

export type Author = 'dependabot' | 'github-actions' | 'developer'

const AUTHORS = new Map<Author, string>([
  ['dependabot', 'dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>'],
  ['github-actions', 'github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>'],
  ['developer', 'Developer <developer@example.com>'],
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

// Given が決める、Dependabot の PR の状態。When が、リポジトリに書き込む
export interface DependabotPull {
  readonly dependencies: Dependency[]
  // main にあるファイル
  readonly base: Map<string, string>
  readonly commits: PullCommit[]
  // PR の commit が最後に書き込んだ、ファイルごとの内容
  readonly latest: Map<string, string>
  // commit していない、作業ツリーの変更
  readonly pending: Map<string, string>
}

const pulls = new WeakMap<CiWorld, DependabotPull>()

export function findPull(world: CiWorld): DependabotPull | undefined {
  return pulls.get(world)
}

export function pullOf(world: CiWorld): DependabotPull {
  const found = pulls.get(world)
  if (found !== undefined) return found
  const created: DependabotPull = { dependencies: [], base: new Map(), commits: [], latest: new Map(), pending: new Map() }
  pulls.set(world, created)
  return created
}

export function commitFiles(cwd: string, files: Readonly<Record<string, string>>, message: string, author: Author = 'developer'): string {
  for (const [file, content] of Object.entries(files)) writeFile(path.join(cwd, file), content)
  const messageFile = path.join(cwd, '.git', 'COMMIT_MESSAGE')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- パスは一時ディレクトリの中
  writeFileSync(messageFile, message)
  git(cwd, ['add', '-A'])
  git(cwd, ['commit', '-q', '--allow-empty', '--cleanup=verbatim', `--author=${AUTHORS.get(author) ?? ''}`, '-F', messageFile])
  return git(cwd, ['rev-parse', 'HEAD'])
}
