// 対象のリポジトリと、そのボードを決定できないときの理由。project_list と project_get が共有する。
import { AmbiguousRepositoryError, repositoryFullName, resolveRepository, UnreadableRemoteError } from '@pecot/workflow-core/domain/repository-resolver.js'
import type { RepositoryReference } from '@pecot/workflow-core/domain/repository-resolver.js'
import { PROJECT_ACTIVATE_PATH } from '@pecot/workflow-core/domain/tool-hints/project-activate.js'
import { registrationHint } from '@pecot/workflow-core/infra/config-store.js'
import type { ConfigLookup } from '@pecot/workflow-core/infra/config-store.js'
import { gitRunnerFor } from '@pecot/workflow-core/infra/git.js'
import { commandHint, globalRepositoryHint, hinted, placeholder, RUN_COLON } from '@pecot/workflow-core/commands-shared/command-hint.js'
import type { HintedText } from '@pecot/workflow-core/commands-shared/command-hint.js'

/**
決定できない理由と対処方法
*/
export interface Undecided {
  readonly reason: string | HintedText
}

/**
対象のリポジトリ。explicit が無ければ、今のディレクトリの git の remote から決定する
*/
export function targetRepository(explicit: string | undefined): RepositoryReference | Undecided {
  try {
    return resolveRepository(explicit, gitRunnerFor()).repository
  }
  catch (error: unknown) {
    if (error instanceof AmbiguousRepositoryError) return { reason: error.message }
    if (error instanceof UnreadableRemoteError) return { reason: hinted`${error.message}\npass ${globalRepositoryHint(placeholder('owner/repo'))}` }
    throw error
  }
}

/**
repository のボードが 1 つに決まらない理由。どの設定ファイルにも無ければ登録を、2 つ以上にあれば project_activate を案内する
*/
export function undecidedBoardReason(repository: RepositoryReference, lookup: Exclude<ConfigLookup, { readonly kind: 'found' }>): string | HintedText {
  const name = repositoryFullName(repository)
  if (lookup.kind !== 'ambiguous') return `${name} is not in any project config\n${registrationHint(repository)}`
  const candidates = lookup.candidates.map(found => found.name)
  return hinted`${name} is in ${candidates.length} project configs, and none of them is active\n${RUN_COLON}${commandHint(PROJECT_ACTIVATE_PATH, { project: placeholder('NAME') })}\navailable: ${candidates.join(', ')}`
}
