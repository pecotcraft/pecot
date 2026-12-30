// テーマの依存をインストールする pnpm のテストダブル。レジストリにあるのは pecotv-test-theme-dep だけで、ほかの依存があると pnpm の実物と同じ文で失敗する
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import process from 'node:process'

const REGISTRY = new Set(['pecotv-test-theme-dep'])

const [command] = process.argv.slice(2)
if (command === 'install') {
  const { dependencies = {} } = JSON.parse(readFileSync('package.json', 'utf8'))
  const missing = Object.keys(dependencies).find(name => !REGISTRY.has(name))
  if (missing === undefined) {
    mkdirSync('node_modules', { recursive: true })
    writeFileSync('node_modules/.modules.yaml', 'layoutVersion: 5\n')
  }
  else {
    process.stderr.write(` ERR_PNPM_FETCH_404  GET https://registry.npmjs.org/${missing}: Not Found - 404\n`)
    process.exitCode = 1
  }
}
else {
  process.stderr.write(`pnpm のテストダブルに応答が無い: ${process.argv.slice(2).join(' ')}\n`)
  process.exitCode = 99
}
