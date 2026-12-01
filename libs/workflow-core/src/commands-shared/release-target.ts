// リリースの対象のリポジトリを決める。actions/ の release-check が使う
import { pythonStringRepr } from '../domain/python-format.js'
import { splitOwnerRepository } from '../domain/repository-resolver.js'
import type { RepositoryReference } from '../domain/repository-resolver.js'
import { primaryRemoteRepository } from '../infra/git.js'
import { stopWith } from './command-stop.js'
import type { Output } from './output.js'

export const CHECK_PATH = ['release', 'check']

/**
順は採用済みの repo、明示の repo、主の remote。決められないと error の行を出して終了コード 1 で止める。
remote は process.cwd() から読む
*/
export function requireReleaseTargetRepository(adopted: RepositoryReference | undefined, explicit: string | undefined, out: Readonly<Output>): RepositoryReference {
  if (adopted !== undefined) return adopted
  if (explicit !== undefined) {
    return splitOwnerRepository(explicit) ?? stopWith(out, `invalid repo format: ${pythonStringRepr(explicit)}\nspecify it as owner/repo`, 'invalid-input')
  }
  const remote = primaryRemoteRepository(process.cwd()) ?? stopWith(out, 'could not read the repository from the git remote', 'git-unresolved')
  return { owner: remote.owner, repository: remote.repository }
}
