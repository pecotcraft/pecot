// シナリオの PR のマージ。マージの後の実行が作成されないと、新しい PR でマージを 1 回だけやり直す
import { unmetCreationConditions } from '../domain/merge-runs.js'
import type { GithubRequests } from './github-requests.js'
import { describeRuns, listRuns } from './workflow-runs.js'
import type { WorkflowRun } from './workflow-runs.js'

const MINUTE = 60 * 1000
const POLL = 20 * 1000
const MERGE_LIMIT = 15 * MINUTE
const RUN_LIMIT = 5 * MINUTE
// テスト環境の ruleset の必須のチェックを実行するワークフロー
const CHECK_WORKFLOWS: readonly string[] = ['ci.yml', 'codeql.yml']

export interface PullMergeOptions {
  readonly github: GithubRequests
  readonly repository: string
  /**
  マージで開始するワークフローの、拡張子を除いたファイル名
  */
  readonly workflow: string
  /**
  マージの後に、実行が作成されるイベント
  */
  readonly events: readonly string[]
  /**
  シナリオの Issue と PR の題に含まれる文字列
  */
  readonly titlePrefix: string
  /**
  1 つ目の PR と同じ状態の、新しい PR を作成し、番号を返す
  */
  readonly prepare: () => Promise<number>
  /**
  テストの結果に添付する
  */
  readonly attach: (text: string) => void
  /**
  CI のログに出力する
  */
  readonly log: (text: string) => void
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly now?: () => number
}

interface PullState {
  readonly mergedAt: string | undefined
  readonly createdAt: number
  readonly headBranch: string
}

interface FailedAttempt {
  readonly text: string
  readonly isLogged: boolean
}

type Json = Readonly<Record<string, unknown>>

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function recordOf(value: unknown): Json {
  return isRecord(value) ? value : {}
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function pullStateOf(value: unknown): PullState {
  const pull = recordOf(value)
  return {
    mergedAt: typeof pull['merged_at'] === 'string' ? pull['merged_at'] : undefined,
    createdAt: Date.parse(stringOf(pull['created_at'])),
    headBranch: stringOf(recordOf(pull['head'])['ref']),
  }
}

// 状態の読み取りに失敗しても、マージのやり直しは続行する
function described(read: () => string): string {
  try {
    return read()
  }
  catch (error) {
    return `取得できません（${String(error)}）`
  }
}

/**
PR のブランチの pull_request の実行か、PR のマージキューの merge_group の実行か
*/
function isRunOfPull(run: WorkflowRun, pull: number, headBranch: string): boolean {
  return run.event === 'merge_group' ? run.headBranch.includes(`/pr-${String(pull)}-`) : run.headBranch === headBranch
}

/**
PR をマージし、マージの後の実行が作成されるまで待つ。作成されなければ、新しい PR で 1 回だけやり直す
*/
export async function mergePull(options: PullMergeOptions, firstPull: number): Promise<void> {
  const { github, repository, workflow, events, titlePrefix, prepare, attach, log, now = Date.now } = options
  const { sleep = async (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds)) } = options

  const endpointOf = (pull: number): string => `repos/${repository}/pulls/${String(pull)}`
  const readPull = (pull: number): PullState => pullStateOf(github.send(endpointOf(pull), 'GET'))

  const queuedAt = (pull: number): string => {
    const timeline = github.send(`repos/${repository}/issues/${String(pull)}/timeline?per_page=100`, 'GET')
    const queued = (Array.isArray(timeline) ? timeline : []).map(event => recordOf(event)).findLast(event => event['event'] === 'added_to_merge_queue')
    return queued === undefined ? 'なし' : stringOf(queued['created_at'])
  }

  const describeQueue = (pull: number, { createdAt, headBranch }: PullState): string => [
    `マージキューへの追加: ${described(() => queuedAt(pull))}`,
    ...CHECK_WORKFLOWS.map(file => `${file} の実行: ${described(() => describeRuns(['pull_request', 'merge_group']
      .flatMap(event => listRuns(github, repository, file, event, createdAt))
      .filter(run => isRunOfPull(run, pull, headBranch))))}`),
  ].join('\n')

  const waitMerged = async (pull: number): Promise<PullState> => {
    const deadline = now() + MERGE_LIMIT
    for (;;) {
      const state = readPull(pull)
      if (state.mergedAt !== undefined || now() >= deadline) return state
      await sleep(POLL)
    }
  }

  const waitCreated = async ({ mergedAt, headBranch }: PullState): Promise<readonly string[]> => {
    if (mergedAt === undefined) return unmetCreationConditions([], { mergedAt, headBranch, events })
    const merged = Date.parse(mergedAt)
    for (;;) {
      const runs = events.flatMap(event => listRuns(github, repository, `${workflow}.yml`, event, merged)).filter(run => run.displayTitle.includes(titlePrefix))
      const unmet = unmetCreationConditions(runs, { mergedAt, headBranch, events })
      if (unmet.length === 0 || now() >= merged + RUN_LIMIT) return unmet
      await sleep(POLL)
    }
  }

  // 実行が作成されれば undefined を、作成されなければ PR の状態の説明を返す
  const attempt = async (pull: number): Promise<FailedAttempt | undefined> => {
    github.gh(['pr', 'merge', String(pull), '-R', repository])
    let state = await waitMerged(pull)
    let queue = ''
    if (state.mergedAt === undefined) {
      queue = describeQueue(pull, state)
      // 1 つ目の PR がキューに残ると、2 つ目の PR がマージされない。閉じる前にマージされた PR は閉じない
      state = readPull(pull)
      if (state.mergedAt === undefined) state = pullStateOf(github.send(endpointOf(pull), 'PATCH', { state: 'closed' }))
    }
    const unmet = await waitCreated(state)
    if (unmet.length === 0) return undefined
    const text = `PR #${String(pull)}（https://github.com/${repository}/pull/${String(pull)}）: ${unmet.join('、')}${queue === '' ? '' : `\n${queue}`}`
    // マージされない PR の状態は、やり直しが成功しても CI のログに出力する
    const isLogged = queue !== ''
    if (isLogged) log(text)
    return { text, isLogged }
  }

  const first = await attempt(firstPull)
  if (first === undefined) return
  attach(`${first.text}\n新しい PR で、マージをやり直します。`)
  const second = await attempt(await prepare())
  if (second === undefined) return
  for (const { text, isLogged } of [first, second]) {
    if (!isLogged) log(text)
  }
  throw new Error(`2 つの PR のどちらでも、マージと実行の作成が完了しませんでした（${workflow}.yml）。\n${first.text}\n${second.text}`)
}
