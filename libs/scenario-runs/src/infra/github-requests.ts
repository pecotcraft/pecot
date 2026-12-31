// シナリオの step が gh で GitHub に送る要求。一時的なエラーで再送し、処理の後にエラーが返った要求は GET で完了を確認する
import { spawnSync } from 'node:child_process'
import process from 'node:process'

import type { Completed } from './server-error.js'
import { retryOnServerErrorSync } from './server-error.js'

const MAX_BUFFER = 64 * 1024 * 1024

type Json = Readonly<Record<string, unknown>>
type Environment = Readonly<Record<string, string | undefined>>

/**
子のプロセスを動かす口。spawnSync の結果のうち、読むところだけ
*/
export type GhRunner = (arguments_: readonly string[], options: { readonly input: string | undefined, readonly env: Environment }) => { readonly status: number | null, readonly stdout: Buffer, readonly stderr: string, readonly error?: Error }

const spawnGh: GhRunner = (arguments_, options) => {
  const done = spawnSync('gh', arguments_, { ...options, maxBuffer: MAX_BUFFER })
  // gh を起動できないと、標準エラーも無い
  return done.error === undefined ? { status: done.status, stdout: done.stdout, stderr: done.stderr.toString('utf8') } : { status: done.status, stdout: done.stdout, stderr: '', error: done.error }
}

/**
gh の失敗。stderr は、gh の標準エラーか、gh を起動できなかった理由
*/
export class GhError extends Error {
  readonly stderr: string

  constructor(target: string, stderr: string) {
    super(`${target}: ${stderr}`)
    this.name = 'GhError'
    this.stderr = stderr
  }
}

export interface GithubRequestOptions {
  readonly run?: GhRunner
  /**
  要求ごとに読む環境変数。GH_TOKEN は Scenario の途中で替わる
  */
  readonly environment?: () => Environment
  readonly sleep?: (milliseconds: number) => void
  /**
  gh を実行する前に、引数の書き先を確かめる関数
  */
  readonly guard?: (arguments_: readonly string[]) => void
}

export interface GithubRequests {
  /**
  gh を実行し、標準出力を返す
  */
  readonly gh: (arguments_: readonly string[], options?: { readonly input?: string | undefined, readonly completed?: () => Completed<Buffer> | undefined }) => Buffer
  /**
  REST API を呼び出し、応答の JSON を返す。空の応答では undefined を返す
  */
  readonly send: (endpoint: string, method: string, body?: Json) => unknown
  /**
  send と同じ要求を送る。404 では undefined を返す
  */
  readonly request: (endpoint: string, method?: string, body?: Json) => unknown
  /**
  send の要求が完了しているかを、GET で確認する。確認の方法が無い要求では undefined を返す
  */
  readonly completed: (endpoint: string, method: string, body?: Json) => Completed<unknown> | undefined
  /**
  Release にファイルを添付し、添付ファイルの情報を返す
  */
  readonly uploadAsset: (repository: string, releaseId: number, name: string, file: string) => unknown
}

function isRecord(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function recordsOf(value: unknown): readonly Json[] {
  return Array.isArray(value) ? value.filter(entry => isRecord(entry)) : []
}

function isNotFound(error: unknown): boolean {
  return error instanceof GhError && error.stderr.includes('HTTP 404')
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Buffer のため
function parsed(output: Buffer): unknown {
  if (output.length === 0) return undefined
  const value: unknown = JSON.parse(output.toString('utf8'))
  return value
}

// 失敗の文に出す、gh のサブコマンド・メソッド・送信先。ヘッダと本文の値は含めない
function targetOf(arguments_: readonly string[]): string {
  if (arguments_[0] !== 'api') return ['gh', ...arguments_.slice(0, 2)].join(' ')
  const method = arguments_.findIndex(argument => argument === '-X' || argument === '--method')
  const endpoint = arguments_.find(argument => /^(?:repos|orgs|app)\/|^https:\/\//u.test(argument))
  return ['gh api', method === -1 ? undefined : arguments_[method + 1], endpoint].filter(part => part !== undefined).join(' ')
}

function apiArguments(endpoint: string, method: string, body?: Json): readonly string[] {
  return ['api', endpoint, '--method', method, ...(body === undefined ? [] : ['--input', '-'])]
}

// 送信先のリポ（repos/<owner>/<名前>）と、その後ろのパス
function splitEndpoint(endpoint: string): { readonly repository: string, readonly owner: string, readonly path: string } {
  const [, repository = '', owner = '', path = ''] = /^(repos\/([^/]+)\/[^/]+)\/(.+)$/u.exec(endpoint) ?? []
  return { repository, owner, path }
}

type Read = (endpoint: string) => unknown

function whenFound(value: unknown): Completed<unknown> | undefined {
  return value === undefined ? undefined : { value }
}

function createdReference(read: Read, repository: string, body: Json): Completed<unknown> | undefined {
  const found = read(`${repository}/git/${String(body['ref']).replace(/^refs\//u, 'ref/')}`)
  if (body['sha'] === undefined) return whenFound(found)
  const target = isRecord(found) ? found['object'] : undefined
  return isRecord(target) && target['sha'] === body['sha'] ? { value: found } : undefined
}

function writtenFile(read: Read, endpoint: string, body: Json): Completed<unknown> | undefined {
  const { repository, path } = splitEndpoint(endpoint)
  // ブランチを指定しない要求は、既定のブランチに書き込む
  const branch = typeof body['branch'] === 'string' ? encodeURIComponent(body['branch']) : undefined
  const found = read(branch === undefined ? endpoint : `${endpoint}?ref=${branch}`)
  // GitHub は、base64 の本文を 60 字ごとに改行して返す
  if (!isRecord(found) || typeof found['content'] !== 'string' || found['content'].replaceAll('\n', '') !== body['content']) return undefined
  const file = encodeURIComponent(path.slice('contents/'.length))
  const [commit] = recordsOf(read(`${repository}/commits?path=${file}${branch === undefined ? '' : `&sha=${branch}`}&per_page=1`))
  return commit === undefined ? undefined : { value: { commit: { sha: commit['sha'] } } }
}

function removed(read: Read, endpoint: string, body: Json): Completed<unknown> | undefined {
  const reference = endpoint.replace('/git/refs/', '/git/ref/')
  const target = typeof body['branch'] === 'string' ? `${reference}?ref=${encodeURIComponent(body['branch'])}` : reference
  return read(target) === undefined ? { value: undefined } : undefined
}

// エラーを返した要求が完了しているかを、要求の種類ごとに GET で確認する
function completedRequest(read: Read, endpoint: string, method: string, body: Json): Completed<unknown> | undefined {
  if (method === 'DELETE') return removed(read, endpoint, body)
  const organization = /^orgs\/([^/]+)\/repos$/u.exec(endpoint)?.[1]
  if (organization !== undefined) return whenFound(read(`repos/${organization}/${String(body['name'])}`))
  const { repository, owner, path } = splitEndpoint(endpoint)
  switch (`${method} ${path.split('/', 1).join('')}`) {
    case 'POST git': {
      return createdReference(read, repository, body)
    }
    case 'POST releases': {
      return whenFound(read(`${repository}/releases/tags/${String(body['tag_name'])}`))
    }
    case 'POST pulls': {
      const head = encodeURIComponent(`${owner}:${String(body['head'])}`)
      const pulls = recordsOf(read(`${repository}/pulls?head=${head}&state=open`))
      return whenFound(pulls.at(0))
    }
    case 'PUT contents': {
      return writtenFile(read, endpoint, body)
    }
    default: {
      return undefined
    }
  }
}

/**
GitHub に要求を送る関数を作る
*/
export function githubRequests(options: GithubRequestOptions = {}): GithubRequests {
  const { run = spawnGh, environment = () => process.env, sleep, guard } = options

  const execute = (arguments_: readonly string[], input?: string): Buffer => {
    const done = run(arguments_, { input, env: environment() })
    if (done.status === 0) return done.stdout
    throw new GhError(targetOf(arguments_), done.error?.message ?? done.stderr.trim())
  }
  // 完了の確認の GET。再送せずに 1 回だけ送る
  const read: Read = (endpoint) => {
    try {
      return parsed(execute(apiArguments(endpoint, 'GET')))
    }
    catch (error) {
      if (isNotFound(error)) return
      throw error
    }
  }
  const completed: GithubRequests['completed'] = (endpoint, method, body = {}) => completedRequest(read, endpoint, method, body)
  const send: GithubRequests['send'] = (endpoint, method, body) => {
    const arguments_ = apiArguments(endpoint, method, body)
    guard?.(arguments_)
    return retryOnServerErrorSync<unknown>(() => parsed(execute(arguments_, body === undefined ? undefined : JSON.stringify(body))), sleep, undefined, () => completed(endpoint, method, body))
  }

  return {
    completed,
    send,
    gh: (arguments_, { input, completed: confirm } = {}) => {
      guard?.(arguments_)
      return retryOnServerErrorSync(() => execute(arguments_, input), sleep, undefined, confirm)
    },
    request: (endpoint, method = 'GET', body) => {
      try {
        return send(endpoint, method, body)
      }
      catch (error) {
        if (isNotFound(error)) return
        throw error
      }
    },
    uploadAsset: (repository, releaseId, name, file) => {
      const endpoint = `repos/${repository}/releases/${String(releaseId)}/assets`
      const arguments_ = ['api', `https://uploads.github.com/${endpoint}?name=${encodeURIComponent(name)}`, '--method', 'POST', '--header', 'Content-Type: application/octet-stream', '--input', file]
      guard?.(arguments_)
      return retryOnServerErrorSync<unknown>(() => parsed(execute(arguments_)), sleep, undefined, () => {
        const found = recordsOf(read(`${endpoint}?per_page=100`)).find(asset => asset['name'] === name)
        if (found?.['state'] === 'uploaded') return { value: found }
        // 添付の失敗で残った空のファイルがあると、同じ名前のファイルを添付できない
        if (found?.['state'] === 'starter') execute(apiArguments(`repos/${repository}/releases/assets/${String(found['id'])}`, 'DELETE'))
        return
      })
    },
  }
}
