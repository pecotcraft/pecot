// デプロイパッケージの handler.js に、GitHub の webhook の要求を 1 回渡し、応答と、使用した AWS SDK のバージョンを出力する
import { createHmac } from 'node:crypto'
import { createRequire } from 'node:module'
import process from 'node:process'

const [file] = process.argv.slice(2)
const body = JSON.stringify({ action: 'created', alert: { number: 12 }, repository: { id: 4242 } })
const signature = createHmac('sha256', 'secret').update(body).digest('hex')
const sdkVersions = []
process.on('sdk-used', (version) => {
  sdkVersions.push(version)
})
const { handler } = createRequire(import.meta.url)(file)
const { statusCode, body: response } = await handler({
  rawPath: '/security-alerts',
  requestContext: { http: { method: 'POST' } },
  headers: { 'X-GitHub-Event': 'dependabot_alert', 'X-GitHub-Delivery': 'delivery', 'X-Hub-Signature-256': `sha256=${signature}` },
  body,
  isBase64Encoded: false,
})
// handler のログの後の、最後の行に出力する
process.stdout.write(`${JSON.stringify({ statusCode, response, sdkVersions })}\n`)
