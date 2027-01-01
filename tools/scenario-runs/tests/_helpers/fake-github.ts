// gh api の要求に、メモリの上の GitHub の状態から答えるテストダブル
import type { GhRunner } from '../../src/infra/github-requests.js'

type Json = Readonly<Record<string, unknown>>

/**
要求に返すエラー。before は処理の前、after は処理の完了の後、starter は空の添付ファイルを残した後に返す
*/
export interface Fault {
  readonly when: 'before' | 'after' | 'starter'
  readonly stderr: string
}

export interface FakeGithub {
  readonly run: GhRunner
  /**
  「メソッド 送信先」の要求が届いた回数
  */
  readonly count: (request: string) => number
  /**
  届いた要求の「メソッド 送信先」を、届いた順に返す
  */
  readonly requests: () => readonly string[]
  /**
  GET の応答を、value に変更する。value が undefined なら、404 に変更する
  */
  readonly change: (endpoint: string, value: unknown) => void
}

interface Reply {
  readonly status: number
  readonly body?: unknown
}

const OWNER = 'pecotcraft'
const REPOSITORY = `repos/${OWNER}/pecot-ci-tmp-1-1-1`
const DUPLICATE: Reply = { status: 422 }

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
gh の引数から、names のどれかのフラグの値を返す
*/
export function optionOf(arguments_: readonly string[], names: readonly string[]): string | undefined {
  const index = arguments_.findIndex(argument => names.includes(argument))
  return index === -1 ? undefined : arguments_.at(index + 1)
}

/**
gh api の送信先。値を取るフラグと値を除いた、最初の引数
*/
export function endpointOf(arguments_: readonly string[]): string {
  const rest = arguments_.slice(1)
  return rest.find((argument, index) => !argument.startsWith('-') && !(index > 0 && rest.at(index - 1)?.startsWith('-') === true)) ?? ''
}

class State {
  readonly #resources = new Map<string, unknown>([
    [`${REPOSITORY}/git/ref/tags/old`, { ref: 'refs/tags/old', object: { sha: 'old-sha' } }],
    [`${REPOSITORY}/contents/old.txt?ref=main`, { content: 'b2xk', sha: 'old' }],
    [`${REPOSITORY}/actions/secrets/KEY`, { name: 'KEY' }],
  ])

  readonly #pulls: Json[] = []
  #assets: Json[] = []

  #read(encoded: string): Reply {
    const endpoint = decodeURIComponent(encoded)
    if (endpoint.startsWith(`${REPOSITORY}/pulls?`)) {
      const head = new URLSearchParams(encoded.split('?', 2)[1]).get('head')
      return { status: 200, body: this.#pulls.filter(pull => `${OWNER}:${String(pull['head'])}` === head) }
    }
    if (endpoint.startsWith(`${REPOSITORY}/releases/10/assets`)) return { status: 200, body: this.#assets }
    if (endpoint.startsWith(`${REPOSITORY}/commits?`)) return { status: 200, body: [{ sha: 'commit-1' }] }
    return this.#resources.has(endpoint) ? { status: 200, body: this.#resources.get(endpoint) } : { status: 404 }
  }

  #remove(endpoint: string, body: Json): Reply {
    const asset = /releases\/assets\/(\d+)$/u.exec(endpoint)?.[1]
    if (asset !== undefined) {
      this.#assets = this.#assets.filter(entry => String(entry['id']) !== asset)
      return { status: 204 }
    }
    const resource = endpoint.includes('/contents/') ? `${endpoint}?ref=${String(body['branch'])}` : endpoint.replace('/git/refs/', '/git/ref/')
    return { status: this.#resources.delete(resource) ? 204 : 422 }
  }

  #create(resource: string, value: unknown): Reply {
    if (this.#resources.has(resource)) return DUPLICATE
    this.#resources.set(resource, value)
    return { status: 201, body: value }
  }

  #write(endpoint: string, body: Json): Reply {
    if (endpoint === `orgs/${OWNER}/repos`) return this.#create(`repos/${OWNER}/${String(body['name'])}`, { full_name: `${OWNER}/${String(body['name'])}` })
    if (endpoint === `${REPOSITORY}/git/refs`) return this.#create(`${REPOSITORY}/${String(body['ref']).replace('refs/', 'git/ref/')}`, { ref: body['ref'], object: { sha: body['sha'] } })
    if (endpoint === `${REPOSITORY}/releases`) return this.#create(`${REPOSITORY}/releases/tags/${String(body['tag_name'])}`, { id: 20, tag_name: body['tag_name'] })
    if (endpoint === `${REPOSITORY}/pulls`) return this.#add(this.#pulls, 'head', { number: 30, head: body['head'] })
    if (endpoint.startsWith('https://uploads.github.com/')) return this.#add(this.#assets, 'name', { id: 40, name: new URL(endpoint).searchParams.get('name'), state: 'uploaded' })
    if (endpoint.startsWith(`${REPOSITORY}/contents/`)) {
      const created = this.#create(`${endpoint}?ref=${String(body['branch'])}`, { content: body['content'], sha: 'blob-1' })
      return created.status === 201 ? { status: 201, body: { commit: { sha: 'commit-1' } } } : created
    }
    return { status: 404 }
  }

  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 状態の配列に追加する
  #add(entries: Json[], key: 'head' | 'name', entry: Json): Reply {
    const added = new Map(Object.entries(entry)).get(key)
    if (entries.some(existing => new Map(Object.entries(existing)).get(key) === added)) return DUPLICATE
    entries.push(entry)
    return { status: 201, body: entry }
  }

  change(endpoint: string, value: unknown): void {
    if (value === undefined) this.#resources.delete(endpoint)
    else this.#resources.set(endpoint, value)
  }

  leaveStarter(): void {
    this.#assets.push({ id: 39, name: 'a.tgz', state: 'starter' })
  }

  reply(method: string, endpoint: string, body: Json): Reply {
    if (method === 'GET') return this.#read(endpoint)
    if (method === 'DELETE') return this.#remove(endpoint, body)
    return this.#write(endpoint, body)
  }
}

const ERRORS: ReadonlyMap<number, string> = new Map([[404, 'gh: Not Found (HTTP 404)\n'], [422, 'gh: Validation Failed (HTTP 422)\n']])

/**
GitHub のテストダブル。faults は「メソッド 送信先」ごとに、届いた順に返すエラー
*/
export function fakeGithub(faults: ReadonlyMap<string, readonly Fault[]>): FakeGithub {
  const state = new State()
  const remaining = new Map([...faults].map(([request, list]) => [request, [...list]]))
  const received: string[] = []
  return {
    count: request => received.filter(entry => entry === request).length,
    requests: () => [...received],
    change: (endpoint, value) => {
      state.change(endpoint, value)
    },
    run: (arguments_, { input = '{}' }) => {
      const request = `${optionOf(arguments_, ['-X', '--method']) ?? 'GET'} ${endpointOf(arguments_)}`
      received.push(request)
      const fault = remaining.get(request)?.shift()
      const failed = (stderr: string): ReturnType<GhRunner> => ({ status: 1, stdout: Buffer.from(''), stderr })
      if (fault?.when === 'starter') state.leaveStarter()
      if (fault !== undefined && fault.when !== 'after') return failed(fault.stderr)
      const [method = '', endpoint = ''] = request.split(' ', 2)
      const body: unknown = JSON.parse(input)
      const reply = state.reply(method, endpoint, isRecord(body) ? body : {})
      const stderr = fault?.stderr ?? ERRORS.get(reply.status)
      if (stderr !== undefined) return failed(stderr)
      return { status: 0, stdout: Buffer.from(reply.body === undefined ? '' : JSON.stringify(reply.body)), stderr: '' }
    },
  }
}
