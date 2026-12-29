/* eslint-disable security/detect-non-literal-fs-filename -- ghe-relay.ts が指定した一時ファイルだけに書く */
// GHE.com の API への要求を、GitHub サーバのテストダブルに転送する。`node --import` で読み込み、fetch を差し替える。
// ほかの URL への要求には、接続せずに 404 を返す。どちらの要求も、`log` のファイルに記録する。
import { appendFileSync } from 'node:fs'

const parameters = new URL(import.meta.url).searchParams
const [api, target, log] = ['api', 'target', 'log'].map(name => parameters.get(name) ?? '')
if (log !== '') {
  const realFetch = fetch
  const relay = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    appendFileSync(log, `${JSON.stringify({ url })}\n`)
    if (!url.startsWith(`${api}/`)) return Response.json({ message: `GHE.com の API でない URL です: ${url}` }, { status: 404 })
    const relayed = `${target}${url.slice(api.length)}`
    return await realFetch(input instanceof Request ? new Request(relayed, input) : relayed, init)
  }
  Object.defineProperty(globalThis, 'fetch', { value: relay })
}
