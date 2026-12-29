/* eslint-disable security/detect-non-literal-fs-filename -- 呼び出し元の一時ディレクトリのファイルだけを読み書きする */
// GHE.com に接続する子プロセスのテスト。GHE.com のテスト環境は無いので、fetch の要求を GitHub サーバのテストダブルに転送する。
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const MODULE = path.join(import.meta.dirname, 'ghe-relay.mjs')

/**
GHE.com の公式文書の例のホスト
*/
export const GHE_HOST = 'octocorp.ghe.com'
const GHE_API_URL = 'https://api.octocorp.ghe.com'

export interface GheRelay {
  /**
  子プロセスに渡す NODE_OPTIONS の値
  */
  readonly nodeOptions: string
  /**
  子プロセスが送信した要求の URL。送信した順
  */
  readonly urls: () => readonly string[]
}

/**
GHE.com の API への要求を target に転送する設定を作成する。要求の URL は、directory のファイルに記録する
*/
export function createGheRelay(target: string, directory: string): GheRelay {
  const log = path.join(directory, 'ghe-requests.jsonl')
  writeFileSync(log, '')
  const module = pathToFileURL(MODULE)
  const parameters = Object.entries({ api: GHE_API_URL, target, log })
  for (const [name, value] of parameters) module.searchParams.set(name, value)
  return {
    nodeOptions: `--import ${module.href}`,
    urls: () => readFileSync(log, 'utf8').split('\n').filter(line => line !== '').map((line) => {
      const record: unknown = JSON.parse(line)
      return typeof record === 'object' && record !== null ? String(Reflect.get(record, 'url')) : ''
    }),
  }
}

function isGraphql(url: string): boolean {
  return new URL(url).pathname.endsWith('/graphql')
}

/**
urls のうち kind の要求が、1 件以上あり、すべて expected の URL（REST API では、その下のパス）に送信されたことを確認する
*/
export function requireRequestsTo(expected: string, urls: readonly string[], kind: 'rest' | 'graphql' | 'all'): void {
  const targets = urls.filter(url => kind === 'all' || isGraphql(url) === (kind === 'graphql'))
  const unexpected = targets.filter(url => kind === 'graphql' ? url !== expected : !url.startsWith(`${expected}/`))
  if (targets.length === 0) throw new Error(`${expected} に届くはずの要求がありません。送信した要求: ${urls.join(', ')}`)
  if (unexpected.length > 0) throw new Error(`${expected} でない URL に要求を送信しています: ${unexpected.join(', ')}`)
}
