// 今の git remote からリポジトリを読む。
import { isSameRepository, readCurrentGitRemote } from '../domain/repository-resolver.js'
import type { RepositoryReference, ResolvedRepository, UnreadableRemote } from '../domain/repository-resolver.js'
import { gitRunnerFor } from '../infra/git.js'

/**
今の git remote を読む。git の外・remote 無しは undefined、URL から owner/repo を読めなければ UnreadableRemote
*/
export function readCurrentRepository(cwd: string): ResolvedRepository | UnreadableRemote | undefined {
  return readCurrentGitRemote(gitRunnerFor(cwd))
}

/**
今の git remote からリポジトリを解決する。git の外・remote 無し・URL から owner/repo を読めないときは undefined
*/
export function resolveCurrentRepository(cwd: string): ResolvedRepository | undefined {
  const current = readCurrentRepository(cwd)
  return current?.source === 'unreadable-remote' ? undefined : current
}

/**
今の git remote のリポジトリが target と異なれば、そのリポジトリ。同じか、今の git remote からリポジトリを読めなければ undefined
*/
export function otherRepository(cwd: string, target: RepositoryReference): RepositoryReference | undefined {
  const current = resolveCurrentRepository(cwd)
  return current === undefined || isSameRepository(current.repository, target) ? undefined : current.repository
}
