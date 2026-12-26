// publish-mcp-dist.sh のテストが使う、脆弱性の確認が正常終了した記録を書く。
import { writeFileSync } from 'node:fs'

const [out, head, fingerprint] = process.argv.slice(2)
const record = {
  head,
  registry: 'https://registry.npmjs.org/',
  createdAt: new Date().toISOString(),
  dist: { fingerprint, total: 1, vulnerabilities: { critical: 0, high: 0, moderate: 0, low: 0, info: 0 }, excepted: [] }
}
writeFileSync(out, `${JSON.stringify(record, null, 2)}\n`)
