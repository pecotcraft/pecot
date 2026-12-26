/* eslint-disable security/detect-non-literal-fs-filename -- Scenario が作成した一時ファイルだけを読む */
// GitHub の公開スキーマの取得先のテストダブル。`node --import` で読み込み、fetch を差し替える。
// PECOT_FEATURE_SCHEMA_STUB のファイル（{ status, sdl, openapi }）の内容を返す。GitHub サーバのテストダブル（127.0.0.1）への要求はそのまま通す。
import { readFileSync } from 'node:fs'
import process from 'node:process'

const GRAPHQL_SCHEMA_URL = 'https://docs.github.com/public/fpt/schema.docs.graphql'
const REST_DESCRIPTION_PREFIX = 'https://raw.githubusercontent.com/github/rest-api-description/'

const file = process.env['PECOT_FEATURE_SCHEMA_STUB']
if (file !== undefined) {
  const realFetch = fetch
  const stub = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url.startsWith('http://127.0.0.1:')) return realFetch(input, init)
    const { status, sdl, openapi } = JSON.parse(readFileSync(file, 'utf8'))
    if (status !== 200) return new Response('unavailable', { status, statusText: 'Service Unavailable' })
    if (url === GRAPHQL_SCHEMA_URL) return new Response(sdl)
    if (url.startsWith(REST_DESCRIPTION_PREFIX)) return new Response(openapi)
    return new Response('missing', { status: 404, statusText: 'Not Found' })
  }
  Object.defineProperty(globalThis, 'fetch', { value: stub })
}
