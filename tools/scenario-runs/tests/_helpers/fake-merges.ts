// PR のマージ・マージキュー・ワークフローの実行の作成のテストダブル。時刻は sleep で進む
import type { GhRunner } from '../../src/infra/github-requests.js'
import { endpointOf, optionOf } from './fake-github.js'

/**
1 つの PR に起こること。値は、マージの操作からの分。省略した項目は起こらない
*/
export interface MergePlan {
  readonly queuedAfter?: number
  readonly mergedAfter?: number
  /**
  マージから、イベントごとの実行の作成までの分
  */
  readonly runsAfter?: Readonly<Record<string, number>>
  /**
  マージキューのチェックの実行の状態
  */
  readonly check?: string
  /**
  timeline とチェックの読み取りが 404 になる
  */
  readonly isUnreadable?: boolean
  /**
  timeline の読み取りにかかる分
  */
  readonly readMinutes?: number
}

export interface FakeMerges {
  readonly run: GhRunner
  readonly now: () => number
  readonly sleep: (milliseconds: number) => Promise<void>
  /**
  PR を作成し、番号を返す
  */
  readonly create: () => Promise<number>
  readonly created: () => number
  readonly isMerged: (number: number) => boolean
  readonly isClosed: (number: number) => boolean
}

interface Pull {
  readonly number: number
  readonly plan: MergePlan
  readonly createdAt: number
  requestedAt: number | undefined
  closedAt: number | undefined
}

export const MERGE_REPOSITORY = 'pecotcraft/pecot-ci-tmp-1-1-1'
export const MERGE_WORKFLOW = 'pecot-handoff'
export const MERGE_TITLE = '[cuj 1-abcd]'
export const FIRST_PULL = 31
const BASE = `repos/${MERGE_REPOSITORY}`
const START = Date.parse('2027-01-01T00:00:00Z')
const MINUTE = 60 * 1000

function iso(time: number): string {
  return new Date(time).toISOString().replace('.000Z', 'Z')
}

function reply(value: unknown): ReturnType<GhRunner> {
  return { status: 0, stdout: Buffer.from(JSON.stringify(value)), stderr: '' }
}

const NOT_FOUND: ReturnType<GhRunner> = { status: 1, stdout: Buffer.from(''), stderr: 'gh: Not Found (HTTP 404)\n' }

function branchOf(pull: Readonly<Pull>): string {
  return `cuj/1-abcd/${String(pull.number)}`
}

/**
plans は、作成した順の PR に起こること。足りない分は、最後の値を使用する
*/
export function fakeMerges(plans: readonly MergePlan[]): FakeMerges {
  const pulls: Pull[] = []
  let time = START

  const after = (pull: Readonly<Pull>, minutes: number | undefined): number | undefined => {
    const at = (pull.requestedAt ?? Infinity) + (minutes ?? Infinity) * MINUTE
    return at > Math.min(time, pull.closedAt ?? time) ? undefined : at
  }
  const mergedAt = (pull: Readonly<Pull>): number | undefined => after(pull, pull.plan.mergedAfter)
  const find = (number: number): Pull => {
    const pull = pulls.find(entry => entry.number === number)
    if (pull === undefined) throw new Error(`PR #${String(number)} はありません`)
    return pull
  }
  const describe = (pull: Readonly<Pull>): unknown => {
    const merged = mergedAt(pull)
    return { number: pull.number, created_at: iso(pull.createdAt), ...merged !== undefined && { merged_at: iso(merged) }, head: { ref: branchOf(pull) } }
  }

  const mergeRuns = (event: string): unknown[] => pulls.flatMap((pull) => {
    const minutes = new Map(Object.entries(pull.plan.runsAfter ?? {})).get(event)
    const created = (mergedAt(pull) ?? Infinity) + (minutes ?? Infinity) * MINUTE
    return created > time ? [] : { id: pull.number * 10, display_title: `${MERGE_TITLE} PR`, event, status: 'in_progress', head_branch: event === 'pull_request' ? branchOf(pull) : 'main', created_at: iso(created) }
  })
  const checkRuns = (event: string): unknown[] => pulls.flatMap((pull) => {
    const head_branch = event === 'merge_group' ? `gh-readonly-queue/main/pr-${String(pull.number)}-0a1b2c` : branchOf(pull)
    const status = event === 'merge_group' ? pull.plan.check : 'completed'
    return status === undefined ? [] : { id: pull.number * 100, display_title: `${MERGE_TITLE} PR`, event, status, head_branch, created_at: iso(pull.createdAt) }
  })

  const read = (endpoint: string, arguments_: readonly string[]): ReturnType<GhRunner> => {
    const number = Number(/\/(?:pulls|issues)\/(\d+)/u.exec(endpoint)?.[1])
    if (endpoint === `${BASE}/pulls/${String(number)}`) return reply(describe(find(number)))
    if (pulls.at(-1)?.plan.isUnreadable === true && !endpoint.includes(MERGE_WORKFLOW)) return NOT_FOUND
    if (endpoint.startsWith(`${BASE}/issues/${String(number)}/timeline`)) {
      const pull = find(number)
      time += (pull.plan.readMinutes ?? 0) * MINUTE
      const queued = after(pull, pull.plan.queuedAfter)
      return reply([{ event: 'committed' }, ...queued === undefined ? [] : [{ event: 'added_to_merge_queue', created_at: iso(queued) }]])
    }
    const event = arguments_.find(argument => argument.startsWith('event='))?.slice('event='.length) ?? ''
    return reply({ workflow_runs: endpoint.includes(MERGE_WORKFLOW) ? mergeRuns(event) : checkRuns(event) })
  }

  return {
    now: () => time,
    sleep: (milliseconds) => {
      time += milliseconds
      return Promise.resolve()
    },
    create: () => {
      const plan = plans.at(pulls.length) ?? plans.at(-1) ?? {}
      const number = FIRST_PULL + pulls.length
      pulls.push({ number, plan, createdAt: time, requestedAt: undefined, closedAt: undefined })
      return Promise.resolve(number)
    },
    created: () => pulls.length,
    isMerged: number => mergedAt(find(number)) !== undefined,
    isClosed: number => find(number).closedAt !== undefined,
    run: (arguments_) => {
      if (arguments_[0] === 'pr') {
        find(Number(arguments_[2])).requestedAt = time
        return reply({})
      }
      const endpoint = endpointOf(arguments_)
      if (optionOf(arguments_, ['-X', '--method']) !== 'PATCH') return read(endpoint, arguments_)
      const pull = find(Number(endpoint.split('/').at(-1)))
      if (mergedAt(pull) === undefined) pull.closedAt = time
      return reply(describe(pull))
    },
  }
}
