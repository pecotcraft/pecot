// シナリオが起動する pecot-github-ops.yml の操作。GitHub の一時的なエラーで失敗した操作を、2 回まで再実行する
import type { GithubRequests } from './github-requests.js'
import { isTemporaryOperationError, MAX_RERUNS } from './operation-error.js'
import { jobLog, jobsOfRun } from './run-logs.js'
import type { Completed } from './server-error.js'
import { describeRuns, listRuns } from './workflow-runs.js'
import type { WorkflowRun } from './workflow-runs.js'

type Json = Readonly<Record<string, unknown>>

const WORKFLOW = 'pecot-github-ops.yml'
const MINUTE = 60 * 1000
const POLL = 20 * 1000
const LIMIT = 45 * MINUTE

export interface OpsRun {
  readonly run: WorkflowRun
  readonly result: Json
  /**
  再実行した操作の結果か。前の実行が、書き込みを完了していることがある
  */
  readonly isRerun: boolean
}

export interface OpsRunsOptions {
  readonly github: GithubRequests
  readonly repository: string
  /**
  実行の表示名に入れる ID。操作ごとに、後ろに番号を付ける
  */
  readonly requestId: string
  /**
  シナリオの開始の時刻。前に作成された実行を読まない
  */
  readonly since: number
  /**
  再実行した操作の、失敗した実行の URL とエラーをテストの結果に添付する
  */
  readonly attach: (text: string) => void
  /**
  ボードにある欄の名前を読む
  */
  readonly boardFields: (project: number) => Promise<readonly string[]>
  /**
  結果の行が無い実行の、失敗した箇所の説明
  */
  readonly describeFailure: (run: WorkflowRun) => string
  readonly sleep?: (milliseconds: number) => Promise<void>
  readonly now?: () => number
  /**
  再実行を含めた、待機の上限（ミリ秒）
  */
  readonly limit?: number
}

export interface OpsRuns {
  /**
  操作を起動する。完了は待たない
  */
  readonly start: (name: string, parameters: Json, reference: string) => void
  /**
  起動した操作がすべて完了するまで待ち、結果を起動の順に返す
  */
  readonly finish: () => Promise<readonly OpsRun[]>
}

// 再実行の前に、もう一度実行できる状態に戻し、再実行の入力を返す処理
type Preparation = () => Promise<Json>

interface Operation {
  readonly name: string
  readonly parameters: Json
  readonly ref: string
  readonly firstId: string
  readonly prepare: Preparation
  requestId: string
  reruns: number
  finished: OpsRun | undefined
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function recordOf(value: unknown): Json {
  return isRecord(value) ? value : {}
}

function stringOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

// request_id は、実行の表示名の末尾に入る
function runsOf(runs: readonly WorkflowRun[], id: string): readonly WorkflowRun[] {
  return runs.filter(run => run.displayTitle.endsWith(` ${id}`))
}

interface Outcome {
  readonly result: Json
  readonly log: string
}

// 名前の一覧を読み取れなかった診断は、成功の結果を返す。理由は、結果の installation_error かログにある
function unreadNamesErrors({ result, log }: Outcome): readonly string[] {
  const doctor = recordOf(result['result'])
  const isComplete = ['secrets', 'variables'].every(name => recordOf(new Map(Object.entries(doctor)).get(name))['complete'] !== false)
  return isComplete ? [] : [stringOf(doctor['installation_error']), ...log.split('\n').filter(line => line.includes(' were not read: '))]
}

function temporaryError(name: string, outcome: Outcome): string | undefined {
  const error = recordOf(outcome.result['error'])
  const candidates = name === 'workflow-doctor' && outcome.result['ok'] === true
    ? unreadNamesErrors(outcome)
    : [error['kind'] === 'github-api' ? stringOf(error['message']) : '']
  return candidates.find(message => isTemporaryOperationError(message))
}

/**
成功（isSuccess が false なら失敗）で完了していない操作を返す。実行の結論と、結果の ok を比べる
*/
export function unexpectedOperations(runs: readonly OpsRun[], isSuccess: boolean): readonly OpsRun[] {
  const conclusion = isSuccess ? 'success' : 'failure'
  return runs.filter(({ run, result }) => run.conclusion !== conclusion || result['ok'] !== isSuccess)
}

/**
PR がスタックに登録されたか。再実行では、前の実行が登録を完了していることがある
*/
export function isStackRegistered({ result, isRerun }: Pick<OpsRun, 'result' | 'isRerun'>): boolean {
  const change = recordOf(result['result'])['change']
  return change === 'created' || change === 'added' || (isRerun && change === 'unchanged')
}

/**
ボードがリポに紐づいたか。再実行では、前の実行が紐づけを完了していることがある
*/
export function isProjectLinked({ result, isRerun }: Pick<OpsRun, 'result' | 'isRerun'>): boolean {
  const status = recordOf(result['result'])['status']
  return status === 'linked' || (isRerun && status === 'already_linked')
}

/**
pecot-github-ops.yml の操作を起動し、完了を待つ関数を作る
*/
export function githubOpsRuns(options: OpsRunsOptions): OpsRuns {
  const { github, repository, requestId, since, attach, boardFields, describeFailure, now = Date.now, limit = LIMIT } = options
  const { sleep = async (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds)) } = options
  const operations: Operation[] = []
  const gh = (arguments_: readonly string[]): string => github.gh(arguments_).toString('utf8')
  const currentRuns = (): readonly WorkflowRun[] => listRuns(github, repository, WORKFLOW, 'workflow_dispatch', since)

  const branchHead = (branch: string): string | undefined => {
    const reference = github.request(`repos/${repository}/git/ref/heads/${branch}`)
    return reference === undefined ? undefined : stringOf(recordOf(recordOf(reference)['object'])['sha'])
  }

  // 書き込みの完了の後に失敗した操作を、もう一度実行できるようにする。ほかの操作は、同じ入力で同じ結果を返す
  const preparationOf = (name: string, parameters: Json): Preparation => {
    const branch = stringOf(parameters['branch'])
    if (name === 'markdown-render' || name === 'pr-attach') {
      const pushed = branchHead(branch)
      return async () => {
        await Promise.resolve()
        const current = branchHead(branch)
        if (pushed === undefined || current === pushed) return parameters
        if (current === undefined) github.send(`repos/${repository}/git/refs`, 'POST', { ref: `refs/heads/${branch}`, sha: pushed })
        // 描画の実行は、HTML のファイルの commit をブランチに追加する
        else github.send(`repos/${repository}/git/refs/heads/${branch}`, 'PATCH', { sha: pushed, force: true })
        return parameters
      }
    }
    if (name === 'project-fields') {
      return async () => {
        const existing = new Set(await boardFields(Number(parameters['project'])))
        const changes = Array.isArray(parameters['changes']) ? parameters['changes'].map(change => recordOf(change)) : []
        return { ...parameters, changes: changes.map(change => change['action'] === 'create' && existing.has(stringOf(change['name'])) ? { ...change, action: 'set-options' } : change) }
      }
    }
    return async () => {
      await Promise.resolve()
      return parameters
    }
  }

  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 再実行のたびに、同じ操作の状態を更新する
  const dispatch = (operation: Operation, parameters: Json): void => {
    const inputs = { operation: operation.name, request_id: operation.requestId, params: JSON.stringify(parameters) }
    const started = (): Completed<Buffer> | undefined => runsOf(currentRuns(), operation.requestId).length > 0 ? { value: Buffer.from('') } : undefined
    const fields = Object.entries(inputs).flatMap(([name, value]) => ['-f', `inputs[${name}]=${value}`])
    github.gh(['api', '-X', 'POST', `repos/${repository}/actions/workflows/${WORKFLOW}/dispatches`, '-f', `ref=${operation.ref}`, ...fields], { completed: started })
  }

  const outcomeOf = (run: WorkflowRun): Outcome => {
    // 開始しなかった job（skipped と、開始の前の cancelled）には step とログが無い
    const jobs = jobsOfRun(gh, repository, run.id).filter(job => job.steps.length > 0)
    const log = jobs.map(job => jobLog(gh, repository, job.id)).join('\n')
    const last = log.split('\n').map(line => /PECOT_RESULT (\{.*\})\s*$/.exec(line)?.[1]).findLast(line => line !== undefined)
    if (last === undefined) throw new Error(`${WORKFLOW} の実行 ${String(run.id)} のログに PECOT_RESULT の行がありません${describeFailure(run)}`)
    return { result: recordOf(JSON.parse(last)), log }
  }

  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 完了した操作の状態を更新する
  const settle = async (operation: Operation, runs: readonly WorkflowRun[]): Promise<void> => {
    const [run, ...others] = runsOf(runs, operation.requestId)
    if (others.length > 0) throw new Error(`${WORKFLOW} の同じ操作の実行が 2 つ以上あります: ${describeRuns(runs)}`)
    if (run?.status !== 'completed') return
    const outcome = outcomeOf(run)
    const error = temporaryError(operation.name, outcome)
    if (error === undefined || operation.reruns === MAX_RERUNS) {
      operation.finished = { run, result: outcome.result, isRerun: operation.reruns > 0 }
      return
    }
    operation.reruns += 1
    operation.requestId = `${operation.firstId}-${String(operation.reruns)}`
    attach(`${operation.name} の ${String(operation.reruns)} 回目の実行が GitHub の一時的なエラーで失敗したので、再実行します。\nhttps://github.com/${repository}/actions/runs/${String(run.id)}\n${error}`)
    dispatch(operation, await operation.prepare())
  }

  const pending = (): readonly Operation[] => operations.filter(({ finished }) => finished === undefined)

  return {
    start: (name, parameters, reference) => {
      const firstId = `${requestId}-${String(operations.length + 1)}`
      const operation: Operation = { name, parameters, ref: reference, firstId, prepare: preparationOf(name, parameters), requestId: firstId, reruns: 0, finished: undefined }
      operations.push(operation)
      dispatch(operation, parameters)
    },
    finish: async () => {
      const deadline = now() + limit
      while (pending().length > 0) {
        const runs = currentRuns()
        for (const operation of pending()) await settle(operation, runs)
        if (pending().length === 0) break
        if (now() >= deadline) {
          const ids = pending().map(operation => operation.requestId)
          throw new Error(`${WORKFLOW} の実行が ${String(limit / MINUTE)} 分のうちに終わりません: ${ids.join('、')}。実行: ${describeRuns(runs.filter(run => run.displayTitle.includes(requestId)))}`)
        }
        await sleep(POLL)
      }
      return operations.flatMap(({ finished }) => finished === undefined ? [] : [finished])
    },
  }
}
