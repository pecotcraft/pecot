// issue 系のコマンドが共有する関数と定数。I/O を持たない起票の決まりは domain/issue-rules.ts にある。
// error の行を出して止めるのは stopWith(output, 文, n)。
import { formatHinted } from '../domain/command-hint.js'
import { BaseError } from '../domain/errors.js'
import { parseIssueReference, ReferenceParseError } from '../domain/reference-parser.js'
import { resolveShortReferenceBase, withUnreadableReason } from '../domain/repository-resolver.js'
import { gitRunnerFor } from '../infra/git.js'
import type { HintedText } from './command-hint.js'
import { stopWith } from './command-stop.js'
import type { Output } from './output.js'
import { USAGE_EXIT_CODE } from './usage-error.js'

export { VALID_STATUSES } from '../domain/issue-rules.js'

// --- 終了の表し方 ---

/**
Issue 参照が不正。parseIssueReferenceOrExit が終了コード 2 にする
*/
class BadParameterError extends BaseError {
  readonly text: string | HintedText

  // message は描いた文。text は、案内を他の文へ埋め込む用途で持つ
  constructor(text: string | HintedText) {
    super(formatHinted(text))
    this.text = text
  }
}

/**
run の本体を包む。終わったら 0 を返す。例外はそのまま伝える。CommandExit は defineTool が受けて終了コードにする
*/
export async function runWithExit(body: () => Promise<void>): Promise<0> {
  await body()
  return 0
}

// --- Issue 参照 ---

/**
`owner/repo/N` の表記。エラー文と done の行の対象、MCP の data の参照に使う
*/
export function issuePath(owner: string, repository: string, number: number): string {
  return `${owner}/${repository}/${String(number)}`
}

export interface IssueTarget {
  readonly owner: string
  readonly repository: string
  readonly number: number
}

/**
Issue 参照（`owner/repo/N` または短縮形 `N`）を分ける。不正、または base が決まらない短縮形なら BadParameterError
*/
function parseIssueReferenceFromContext(repository: string | undefined, raw: string): IssueTarget {
  const { base, unreadable } = resolveShortReferenceBase(repository, gitRunnerFor())
  try {
    const reference = parseIssueReference(raw, base, { repositoryFlag: true })
    return { owner: reference.repository.owner, repository: reference.repository.repository, number: reference.number }
  }
  catch (error: unknown) {
    if (error instanceof ReferenceParseError) throw new BadParameterError(withUnreadableReason(error.hintedText ?? error.message, unreadable))
    throw error
  }
}

/**
parseIssueReferenceFromContext の失敗を、error の行と終了コード 2 にしたもの
*/
export function parseIssueReferenceOrExit(output: Output, repository: string | undefined, raw: string): IssueTarget {
  try {
    return parseIssueReferenceFromContext(repository, raw)
  }
  catch (error: unknown) {
    if (!(error instanceof BadParameterError)) throw error
    return stopWith(output, error.text, 'invalid-input', USAGE_EXIT_CODE)
  }
}
