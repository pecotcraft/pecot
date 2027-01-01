// PR の決まりのうち、入出力を持たない関数。閉じる Issue の抽出、base の判断、preflight の警告の判定。

import { commandHint, hinted, joinHinted } from './command-hint.js'
import type { HintedText } from './command-hint.js'
import type { PullRequestReadout } from './issue-readout.js'
import { pythonStrip } from './python-format.js'
import { maskCodeAndComments } from './sections.js'
import { isSameRepository } from './repository-resolver.js'
import type { RepositoryReference } from './repository-resolver.js'
import type { BaseReading } from './state.js'
import { PR_RESTACK_PATH } from './tool-hints/pr-restack.js'
import type { RestackDecision } from './restack.js'

// 閉じる語と Issue の参照の間の空白。GitHub は、改行を挟んだ参照を読み取らない
const BLANK = String.raw`[\t\p{Zs}]`
const WORD_CHARACTER = String.raw`[\p{L}\p{N}_]`
// `#12`・`owner/repo#12`・`GH-12`
const SHORT_REFERENCE = String.raw`(?:(?:(?<owner>[\w-]+)/(?<name>[\w.-]+))?#|GH-)(?<number>\d+)(?!${WORD_CHARACTER})`
// Issue か PR の URL。`<URL>` と `[文字](URL)` の形も受ける。
const URL_REFERENCE = String.raw`(?:\[[^[\]\n]*\]\()?<?(?<origin>https://[^/\s]+)/(?<urlOwner>[\w-]+)/(?<urlName>[\w.-]+)/(?:issues|pull)/(?<urlNumber>\d+)`

// GitHub が認識する close・fix・resolve と、それぞれの -s / -es / -d 付きの形。
// 語の後のコロンは、半角の 1 つだけを受ける。コロンの後には空白が要る。
// eslint-disable-next-line security/detect-non-literal-regexp -- 固定の文字列から組み立てる
const CLOSING_KEYWORDS_PATTERN = new RegExp(`(?<!${WORD_CHARACTER})(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?:${BLANK}*:)?${BLANK}+(?:${SHORT_REFERENCE}|${URL_REFERENCE})`, 'giu')

/**
本文のコードと HTML コメントの外の Closes / Fixes / Resolves に続く、repository の Issue 番号を、出てきた順に重複なしで返す。
GitHub が既定ブランチ宛ての PR で数えない所は数えない。host は、Issue の URL を照合する GitHub のホスト
*/
export function extractClosingIssueNumbers(body: string, repository: Readonly<RepositoryReference>, host: string): readonly number[] {
  const numbers: number[] = []
  for (const { groups = {} } of maskCodeAndComments(body).matchAll(CLOSING_KEYWORDS_PATTERN)) {
    const { origin, number = groups['urlNumber'], owner = groups['urlOwner'], name = groups['urlName'] ?? '' } = groups
    // GitHub は、大文字で書いた https とホストを URL として読み取らない
    if (origin !== undefined && origin !== `https://${host.toLowerCase()}`) continue
    if (owner === undefined || isSameRepository({ owner, repository: name }, repository)) numbers.push(Number(number))
  }
  return [...new Set(numbers)]
}

/**
リリース PR か。develop から release への PR
*/
export function isReleasePullRequest(base: string, head: string | undefined, developBranch: string | undefined, releaseBranch: string | undefined): boolean {
  return releaseBranch !== undefined && releaseBranch !== '' && base === releaseBranch && head === developBranch
}

export interface PullRequestBaseInput {
  readonly reading: BaseReading
  /**
  渡された base（テンプレートの base か --base）
  */
  readonly base: string
  readonly developBranch: string
  /**
  記録のブランチを head に持つ PR。スタックの記録なら pickLowerPullRequest で選んだもの、
  スタック先の Issue の無い記録なら、記録のブランチが remote から削除されているときだけ渡す
  */
  readonly lowerPullRequest?: Readonly<PullRequestReadout> | undefined
}

export type PullRequestBaseStop
  = | { readonly kind: 'stop', readonly reason: 'malformed', readonly content: string }
    | { readonly kind: 'stop', readonly reason: 'no-open-pr', readonly branch: string }
    | { readonly kind: 'stop', readonly reason: 'lower-open', readonly branch: string, readonly pullRequest: number, readonly base: string }

export interface PullRequestBaseUse {
  readonly kind: 'use'
  /**
  PR の base にするブランチ。渡された base と違えば、呼び出し側が誤りとして返す
  */
  readonly base: string
  /**
  新しい PR と一緒にスタックへ登録する、親 PR の番号。登録しなければ undefined
  */
  readonly stackOn: number | undefined
  /**
  スタックの記録の base。スタックしていなければ undefined
  */
  readonly stackedBase: string | undefined
}

export type PullRequestBaseDecision = PullRequestBaseStop | PullRequestBaseUse

/**
base の記録と親 PR の状態から、PR の base にするブランチとスタックへの登録を決める。
スタックしていなければ記録のブランチ（その PR がマージ済みならマージ先、記録が無ければ開発ブランチ）、親 PR が開いていれば親ブランチ、マージ済みなら親 PR のマージ先
*/
export function decidePullRequestBase(input: Readonly<PullRequestBaseInput>): PullRequestBaseDecision {
  const { reading, base, developBranch } = input
  if (reading.kind === 'malformed') return { kind: 'stop', reason: 'malformed', content: reading.content }
  const lower = input.lowerPullRequest
  if (reading.kind === 'development') {
    const recorded = lower?.state === 'MERGED' ? lower.baseRefName : reading.record?.branch
    return { kind: 'use', base: recorded ?? developBranch, stackOn: undefined, stackedBase: undefined }
  }
  const { branch } = reading.record
  if (lower === undefined || lower.state === 'CLOSED') return { kind: 'stop', reason: 'no-open-pr', branch }
  if (lower.state === 'MERGED') return { kind: 'use', base: lower.baseRefName, stackOn: undefined, stackedBase: branch }
  if (base === developBranch) return { kind: 'stop', reason: 'lower-open', branch, pullRequest: lower.number, base }
  return { kind: 'use', base: branch, stackOn: base === branch ? lower.number : undefined, stackedBase: branch }
}

const LOWER_STATE_ORDER: readonly PullRequestReadout['state'][] = ['OPEN', 'MERGED', 'CLOSED']

/**
親ブランチを head に持つ PR から、base を決める 1 本を選ぶ。fork でないもののうち、開いている・マージ済み・閉じた の順（同じ状態なら渡した順の先頭）
*/
export function pickLowerPullRequest(pullRequests: readonly PullRequestReadout[]): PullRequestReadout | undefined {
  const own = pullRequests.filter(pullRequest => !pullRequest.isCrossRepository)
  return LOWER_STATE_ORDER.map(state => own.find(pullRequest => pullRequest.state === state)).find(found => found !== undefined)
}

/**
止めた理由の文（`error: ` の前置きを含まない）。親 PR が無いときは、直し方の行を続ける
*/
export function describeBaseStop(stop: Readonly<PullRequestBaseStop>): readonly (string | HintedText)[] {
  switch (stop.reason) {
    case 'malformed': {
      return [`.pecot-base is malformed: ${stop.content}`]
    }
    case 'no-open-pr': {
      return [`base branch ${stop.branch} has no open PR`, hinted`reopen the PR of ${stop.branch}, or create a new one, then call pr_check again`]
    }
    case 'lower-open': {
      return [`base branch must be ${stop.branch} while its PR #${String(stop.pullRequest)} is open (given: ${stop.base})`]
    }
  }
}

// preflight

export interface PreflightWarning {
  readonly label: string
  readonly message: string
  readonly fixHint: HintedText
}

/**
`git status` の出力に変更があるか。空・取得失敗の印・「nothing to commit」かつ「working tree clean」は無し
*/
export function hasStatusChanges(gitStatus: string): boolean {
  const stripped = pythonStrip(gitStatus)
  return stripped !== '' && stripped !== '(git status failed)' && !(gitStatus.includes('nothing to commit') && gitStatus.includes('working tree clean'))
}

export interface PushStatus {
  readonly isPushed: boolean
  readonly message: string
  /**
  手元と remote の両方に、相手に無いコミットがあるか
  */
  readonly isDiverged: boolean
}

/**
ahead と behind のコミット数から、push の状態の文を作る
*/
export function describePushStatus(remote: string, branch: string, ahead: number, behind: number): PushStatus {
  if (ahead === 0 && behind === 0) return { isPushed: true, message: `in sync with ${remote}/${branch}`, isDiverged: false }
  if (behind === 0) return { isPushed: false, message: `${String(ahead)} unpushed commits`, isDiverged: false }
  if (ahead === 0) return { isPushed: true, message: `${remote}/${branch} is ${String(behind)} commits ahead (pull recommended)`, isDiverged: false }
  return { isPushed: false, message: `diverged: local is ${String(ahead)} commits ahead, ${remote}/${branch} is ${String(behind)} ahead`, isDiverged: true }
}

// 文の中にロングオプションを書けない（lint）ので、git の引数から組む
const PULL_REBASE_COMMAND = ['git', 'pull', '--rebase'].join(' ')
export const FORCE_PUSH_COMMAND = ['git', 'push', '--force-with-lease'].join(' ')

/**
diverged の直し方。fast-forward でない push は拒まれるので、取り込むか、書き換えたなら lease 付きで上書きする
*/
export const DIVERGED_FIX_HINT: HintedText = hinted`${PULL_REBASE_COMMAND}, or ${FORCE_PUSH_COMMAND} if you rewrote pushed commits`

/**
PR の head。`owner:branch` は、同じネットワークの別のリポ（fork）のブランチ（GitHub の Pulls API の head の形）
*/
export interface HeadReference {
  /**
  fork の owner。`:` の無い head では undefined
  */
  readonly owner: string | undefined
  readonly branch: string
}

/**
head を owner とブランチ名に分ける。git のブランチ名に `:` は使えないので、最初の `:` で分ける。
owner かブランチ名が空なら undefined
*/
export function parseHeadReference(head: string): HeadReference | undefined {
  const index = head.indexOf(':')
  if (index === -1) return head === '' ? undefined : { owner: undefined, branch: head }
  const owner = head.slice(0, index)
  const branch = head.slice(index + 1)
  return owner === '' || branch === '' ? undefined : { owner, branch }
}

/**
fork のブランチの push の直し方。上流の無いブランチでも fork へ向くよう、remote とブランチ名を明示する
*/
export function forkPushFixHint(remote: string, branch: string, isDiverged: boolean): HintedText {
  return isDiverged
    ? hinted`${PULL_REBASE_COMMAND} ${remote} ${branch}, or ${FORCE_PUSH_COMMAND} ${remote} ${branch} if you rewrote pushed commits`
    : hinted`git push ${remote} ${branch}`
}

/**
スタックしたブランチが diverged のときの直し方。スタックし直しが要らないか、親ブランチが削除されていて pr restack が失敗するなら diverged の直し方、ほかは pr restack
*/
export function pushFixHintOf(decision: Readonly<RestackDecision> | undefined): HintedText {
  return decision?.kind === 'up-to-date' || decision?.kind === 'gone' ? DIVERGED_FIX_HINT : hinted`${commandHint(PR_RESTACK_PATH)}`
}

export interface PreflightFacts {
  readonly gitStatus: string
  readonly isPushed: boolean
  readonly pushMessage: string
  /**
  Push Status の直し方。省くと git push
  */
  readonly pushFixHint?: HintedText | undefined
}

/**
警告を、未 push・変更ありの順で返す
*/
export function collectPreflightWarnings(facts: Readonly<PreflightFacts>): readonly PreflightWarning[] {
  const warnings: PreflightWarning[] = []
  if (!facts.isPushed) warnings.push({ label: 'Push Status', message: facts.pushMessage, fixHint: facts.pushFixHint ?? hinted`git push` })
  if (hasStatusChanges(facts.gitStatus)) warnings.push({ label: 'Git Status', message: 'modified or untracked files', fixHint: hinted`commit` })
  return warnings
}

/**
警告 1 行の文
*/
export function formatPreflightWarning(warning: PreflightWarning): HintedText {
  return joinHinted([`${warning.label}: ${warning.message} (fix: `, warning.fixHint, ')'], '')
}
