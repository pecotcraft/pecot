/* eslint-disable security/detect-non-literal-fs-filename -- Scenario が作成した一時ファイルだけを読む */
// GitHub の公開スキーマの取得先のテストダブル。`node --import` で読み込み、fetch を差し替える。
// `--import` の URL の `file` に指定したファイル（{ status, sdl, openapi }）の内容を返す。GitHub サーバのテストダブル（127.0.0.1）への要求はそのまま通す。
// `delay` は応答するまでの時間（ミリ秒）、`log` は要求の URL と時刻を 1 行ずつ追記するファイル。時刻は、別のプロセスの時刻と比べるため、UNIX 時間のミリ秒にする。
import { appendFileSync, readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

const GRAPHQL_SCHEMA_URL = 'https://docs.github.com/public/fpt/schema.docs.graphql'
const REST_DESCRIPTION_PREFIX = 'https://raw.githubusercontent.com/github/rest-api-description/'

const { searchParams } = new URL(import.meta.url)
const file = searchParams.get('file')
const log = searchParams.get('log')
const responseDelay = Number(searchParams.get('delay') ?? 0)

function now() {
  return performance.timeOrigin + performance.now()
}

function answer(url) {
  const { status, sdl, openapi } = JSON.parse(readFileSync(file, 'utf8'))
  if (status !== 200) return new Response('unavailable', { status, statusText: 'Service Unavailable' })
  if (url === GRAPHQL_SCHEMA_URL) return new Response(sdl)
  if (url.startsWith(REST_DESCRIPTION_PREFIX)) return new Response(openapi)
  return new Response('missing', { status: 404, statusText: 'Not Found' })
}

if (file !== null) {
  const realFetch = fetch
  const stub = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init)
    const receivedAt = now()
    if (responseDelay > 0) await delay(responseDelay)
    if (log !== null) appendFileSync(log, `${JSON.stringify({ url, receivedAt, respondedAt: now() })}\n`)
    return answer(url)
  }
  Object.defineProperty(globalThis, 'fetch', { value: stub })
}
