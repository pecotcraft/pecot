// step の completed_at は秒の単位なので、同じ秒の行まで含める
const SECOND_MS = 1000
const ALLOW_ESCAPE_SEQUENCES = '--allow-escape-sequences'
const TIMESTAMP = /^\d{4}-\d\d-\d\dT[\d:.]+Z(?= |$)/

/**
gh を引数で実行し、標準出力を返す処理。失敗すると例外を送出する
*/
export type GhCall = (arguments_: readonly string[]) => string

export interface JobStep {
  readonly name: string
  readonly conclusion: string
  readonly startedAt: string
  readonly completedAt: string
}

export interface Job {
  readonly id: number
  readonly name: string
  readonly status: string
  readonly conclusion: string
  readonly createdAt: string
  readonly startedAt: string
  readonly completedAt: string
  readonly steps: readonly JobStep[]
}

export interface FailedStepLog {
  readonly title: string
  /**
  step のログ。取得できなければ、その理由
  */
  readonly text: string
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function recordsOf(value: unknown): readonly Readonly<Record<string, unknown>>[] {
  return Array.isArray(value) ? value.filter(entry => isRecord(entry)) : []
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

/**
GitHub Actions の実行の job と、job の step を返す
*/
export function jobsOfRun(gh: GhCall, repository: string, runId: number): Job[] {
  const result: unknown = JSON.parse(gh(['api', `repos/${repository}/actions/runs/${String(runId)}/jobs?per_page=100`]))
  return recordsOf(isRecord(result) ? result['jobs'] : undefined).map(job => ({
    id: Number(job['id']),
    name: textOf(job['name']),
    status: textOf(job['status']),
    conclusion: textOf(job['conclusion']),
    createdAt: textOf(job['created_at']),
    startedAt: textOf(job['started_at']),
    completedAt: textOf(job['completed_at']),
    steps: recordsOf(job['steps']).map(step => ({
      name: textOf(step['name']),
      conclusion: textOf(step['conclusion']),
      startedAt: textOf(step['started_at']),
      completedAt: textOf(step['completed_at']),
    })),
  }))
}

// gh 2.97.0 以降は、色などの制御文字を含むログの出力を拒否する。それより前の gh には引数が無いので、拒否されたときだけ指定する
function readLog(gh: GhCall, arguments_: readonly string[]): string {
  try {
    return gh(arguments_)
  }
  catch (error) {
    if (error instanceof Error && error.message.includes(ALLOW_ESCAPE_SEQUENCES)) return gh([...arguments_, ALLOW_ESCAPE_SEQUENCES])
    throw error
  }
}

export function jobLog(gh: GhCall, repository: string, jobId: number): string {
  const arguments_ = ['api', `repos/${repository}/actions/jobs/${String(jobId)}/logs`]
  return readLog(gh, arguments_).replace(/^\u{FEFF}/u, '')
}

/**
job のログから、step の開始から終了までの時刻の行を返す。時刻の無い行は、直前の行と同じ step に含める
*/
export function stepLog(log: string, step: JobStep): string {
  const from = Date.parse(step.startedAt)
  const to = Date.parse(step.completedAt) + SECOND_MS
  let isInStep = false
  return log.split(/\r?\n/).filter((line) => {
    const timestamp = TIMESTAMP.exec(line)?.[0]
    if (timestamp !== undefined) {
      const time = Date.parse(timestamp)
      isInStep = time >= from && time < to
    }
    return isInStep
  }).join('\n').trimEnd()
}

function unavailable(error: unknown): string {
  return `取得できません: ${error instanceof Error ? error.message : String(error)}`
}

function failedStepText(gh: GhCall, repository: string, job: Job, step: JobStep): string {
  try {
    const text = stepLog(jobLog(gh, repository, job.id), step)
    return text === '' ? unavailable('job のログに、step の開始から終了までの時刻の行がありません') : text
  }
  catch (error) {
    return unavailable(error)
  }
}

/**
実行の失敗した step ごとに、job と step の名前と、ログを返す。取得に失敗しても例外を送出しない
*/
export function failedStepLogs(gh: GhCall, repository: string, runId: number): FailedStepLog[] {
  const run = `実行 ${String(runId)} の`
  let jobs: Job[]
  try {
    jobs = jobsOfRun(gh, repository, runId)
  }
  catch (error) {
    return [{ title: `${run} job の一覧`, text: unavailable(error) }]
  }
  return jobs.flatMap(job => job.steps.filter(step => step.conclusion === 'failure').map(step => ({
    title: `${run} ${job.name} の job の「${step.name}」の step`,
    text: failedStepText(gh, repository, job, step),
  })))
}

/**
ログの中の記法を、CI の runner がコマンドとして実行しない形にする。前後の空行は、Cucumber が最初と最後の行に付ける色の文字を、コマンドの行に含めないため
*/
export function withoutRunnerCommands(text: string, token: string): string {
  return ['', `::stop-commands::${token}`, text, `::${token}::`, ''].join('\n')
}
