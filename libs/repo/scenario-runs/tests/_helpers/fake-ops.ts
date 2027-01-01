// pecot-github-ops.yml の起動・実行・ログと、操作が書き込む GitHub の状態のテストダブル
import type { GhRunner } from '../../src/infra/github-requests.js'
import { endpointOf, optionOf } from './fake-github.js'

type Json = Readonly<Record<string, unknown>>

/**
操作の 1 回の実行に起こす失敗。before は書き込みの前、after は書き込みの完了の後に失敗する。
names は、名前の一覧を読み取れなかった診断の結果を返す。running は、実行を完了しない
*/
export interface OpsFault {
  readonly when: 'before' | 'after' | 'names' | 'running'
  readonly message: string
  readonly kind?: string
}

export interface FakeOps {
  readonly run: GhRunner
  /**
  操作が実行された回数
  */
  readonly count: (operation: string) => number
  readonly stacks: () => number
  /**
  ボードにある欄の名前
  */
  readonly fields: () => readonly string[]
  /**
  ブランチの先頭の SHA。無ければ undefined
  */
  readonly branch: (name: string) => string | undefined
}

interface Run {
  readonly id: number
  readonly title: string
  readonly status: string
  readonly conclusion: string | undefined
  readonly log: string
}

export const OPS_REPOSITORY = 'pecotcraft/pecot-ci-tmp-1-1-1'
export const PUSHED_SHA = 'pushed-sha'
const RENDERED_SHA = 'rendered-sha'
const BASE = `repos/${OPS_REPOSITORY}`
const FIRST_RUN = 101

class Refused extends Error {
  constructor(readonly kind: string, message: string) {
    super(message)
  }
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function recordOf(text: string): Json {
  const value: unknown = JSON.parse(text)
  return isRecord(value) ? value : {}
}

function inputsOf(arguments_: readonly string[]): ReadonlyMap<string, string> {
  return new Map(arguments_.flatMap((argument): readonly (readonly [string, string])[] => {
    const [, name, value] = /^inputs\[(\w+)\]=(.*)$/su.exec(argument) ?? []
    return name === undefined || value === undefined ? [] : [[name, value]]
  }))
}

// github-ops の操作のうち、書き込みと結果の値だけを同じにする
class Repository {
  #isLinked = false
  readonly branches = new Map([['pecot-render/1', PUSHED_SHA], ['pecot-attach/1', PUSHED_SHA]])
  readonly stacks: number[] = []
  readonly fields = new Set(['Status'])

  #register(): Json {
    const change = this.stacks.length === 0 ? 'created' : 'unchanged'
    if (change === 'created') this.stacks.push(1)
    return { change, number: 1, pull_requests: [1, 2] }
  }

  #changeFields(changes: unknown): Json {
    const entries = Array.isArray(changes) ? changes.filter(entry => isRecord(entry)) : []
    for (const change of entries) {
      const name = String(change['name'])
      const isExisting = this.fields.has(name)
      if (isExisting && change['action'] === 'create') throw new Refused('already-exists', `field already exists on the board: ${name}`)
      if (!isExisting && change['action'] === 'set-options') throw new Refused('github-not-found', `field not found on the board: ${name}`)
      this.fields.add(name)
    }
    return { fields: [...this.fields].map(name => ({ name })) }
  }

  #head(branch: string): string {
    const head = this.branches.get(branch)
    if (head === undefined) throw new Refused('github-not-found', `branch not found: ${branch}`)
    return head
  }

  #render(branch: string): Json {
    if (this.#head(branch) === RENDERED_SHA) throw new Refused('invalid-input', `${branch} has entries that cannot be rendered: render.html is not a .md file`)
    this.branches.set(branch, RENDERED_SHA)
    return { branch, sha: RENDERED_SHA }
  }

  perform(operation: string, parameters: Json): Json {
    switch (operation) {
      case 'stack-register': {
        return this.#register()
      }
      case 'project-link': {
        const status = this.#isLinked ? 'already_linked' : 'linked'
        this.#isLinked = true
        return { status }
      }
      case 'project-fields': {
        return this.#changeFields(parameters['changes'])
      }
      case 'markdown-render': {
        return this.#render(String(parameters['branch']))
      }
      case 'pr-attach': {
        this.#head(String(parameters['branch']))
        this.branches.delete(String(parameters['branch']))
        return {}
      }
      default: {
        return { secrets: { names: ['KEY'], complete: true }, variables: { names: [], complete: true } }
      }
    }
  }
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 操作が、リポの状態を変更する
function outcomeOf(repository: Repository, operation: string, parameters: Json, fault: OpsFault | undefined): Json {
  const failed = { ok: false, error: { kind: fault?.kind ?? 'github-api', message: fault?.message } }
  if (fault?.when === 'before') {
    // 操作が失敗しても、一時ブランチは削除される
    if (operation === 'pr-attach') repository.branches.delete(String(parameters['branch']))
    return failed
  }
  if (fault?.when === 'names') return { ok: true, result: { secrets: { names: [], complete: false }, variables: { names: [], complete: false } } }
  try {
    const result = repository.perform(operation, parameters)
    return fault?.when === 'after' ? failed : { ok: true, result }
  }
  catch (error) {
    if (!(error instanceof Refused)) throw error
    return { ok: false, error: { kind: error.kind, message: error.message } }
  }
}

function reply(value?: unknown): ReturnType<GhRunner> {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  return { status: 0, stdout: Buffer.from(value === undefined ? '' : text), stderr: '' }
}

const NOT_FOUND: ReturnType<GhRunner> = { status: 1, stdout: Buffer.from(''), stderr: 'gh: Not Found (HTTP 404)\n' }

/**
pecot-github-ops.yml のテストダブル。faults は操作ごとに、実行された順に起こす失敗。操作は起動と同時に完了する
*/
export function fakeOps(faults: ReadonlyMap<string, readonly OpsFault[]> = new Map()): FakeOps {
  const repository = new Repository()
  const remaining = new Map([...faults].map(([operation, list]) => [operation, [...list]]))
  const runs: Run[] = []
  const operations: string[] = []

  const dispatch = (inputs: ReadonlyMap<string, string>): void => {
    const operation = inputs.get('operation') ?? ''
    const fault = remaining.get(operation)?.shift()
    const outcome = outcomeOf(repository, operation, recordOf(inputs.get('params') ?? '{}'), fault)
    operations.push(operation)
    const unread = fault?.when === 'names' ? `workflow-doctor: the names of the secrets and variables were not read: ${fault.message}\n` : ''
    const isRunning = fault?.when === 'running'
    const conclusion = outcome['ok'] === true ? 'success' : 'failure'
    // GitHub は、新しい実行から順に返す
    runs.unshift({
      id: FIRST_RUN + runs.length,
      title: `pecot github-ops ${operation} ${inputs.get('request_id') ?? ''}`,
      status: isRunning ? 'in_progress' : 'completed',
      conclusion: isRunning ? undefined : conclusion,
      log: `${unread}2026-12-31T15:55:06.0193914Z PECOT_RESULT ${JSON.stringify(outcome)}\n`,
    })
  }

  const read = (endpoint: string): ReturnType<GhRunner> => {
    if (endpoint === `${BASE}/actions/workflows/pecot-github-ops.yml/runs`) {
      return reply({ workflow_runs: runs.map(run => ({ id: run.id, display_title: run.title, event: 'workflow_dispatch', status: run.status, conclusion: run.conclusion })) })
    }
    const [, kind, id] = /\/actions\/(runs|jobs)\/(\d+)\//u.exec(endpoint) ?? []
    if (kind === 'runs') return reply({ jobs: [{ id: Number(id), name: 'run', conclusion: 'success', steps: [{ name: 'Run' }] }] })
    if (kind === 'jobs') return reply(runs.find(run => String(run.id) === id)?.log)
    const branch = endpoint.replace(`${BASE}/git/ref/heads/`, '')
    const sha = repository.branches.get(branch)
    return sha === undefined ? NOT_FOUND : reply({ ref: `refs/heads/${branch}`, object: { sha } })
  }

  const setBranch = (reference: string, sha: unknown): ReturnType<GhRunner> => {
    repository.branches.set(reference.replace(/^.*?heads\//u, ''), String(sha))
    return reply({})
  }

  return {
    count: operation => operations.filter(entry => entry === operation).length,
    stacks: () => repository.stacks.length,
    fields: () => [...repository.fields],
    branch: name => repository.branches.get(name),
    run: (arguments_, { input = '{}' }) => {
      const method = optionOf(arguments_, ['-X', '--method']) ?? 'GET'
      const endpoint = endpointOf(arguments_)
      if (method === 'GET') return read(endpoint)
      if (endpoint.endsWith('/dispatches')) {
        dispatch(inputsOf(arguments_))
        return reply()
      }
      const body = recordOf(input)
      return setBranch(method === 'POST' ? String(body['ref']) : endpoint, body['sha'])
    },
  }
}
