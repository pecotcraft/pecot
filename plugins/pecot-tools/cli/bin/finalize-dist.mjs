// pecot-tools MCP 単体配布ツリーの仕上げ (#1056)。publish-mcp-dist.sh からのみ呼ばれる。
//
// 1. 配布用 package.json を、cli/package.json の依存宣言から生成する。
// 2. .claude-plugin/plugin.json を実バージョンで書き出す。

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import path from 'node:path'
import { buildDistManifest } from './dist-manifest.mjs'

const [rawDistRoot, version, rawToolsRoot] = process.argv.slice(2)
if (!rawDistRoot || !version || !rawToolsRoot) {
  console.error('usage: finalize-dist.mjs <dist-root> <version> <pecot-tools-plugin-root>')
  process.exit(1)
}
const DIST_ROOT = path.resolve(rawDistRoot)
const TOOLS_ROOT = path.resolve(rawToolsRoot)

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

// --- 1. 配布用 package.json ---

const distManifest = buildDistManifest(TOOLS_ROOT, version)
writeFileSync(path.join(DIST_ROOT, 'package.json'), `${JSON.stringify(distManifest, null, 2)}\n`)

// --- 2. plugin.json ---

// plugin.json は readVersion() の解決先（cli/dist/version.js から 2 階層上 = 配布ルート）。
// 版だけ差し替えて配布する。
const pluginManifest = readJson(path.join(TOOLS_ROOT, '.claude-plugin/plugin.json'))
pluginManifest.version = version
mkdirSync(path.join(DIST_ROOT, '.claude-plugin'), { recursive: true })
writeFileSync(
  path.join(DIST_ROOT, '.claude-plugin/plugin.json'),
  `${JSON.stringify(pluginManifest, null, 2)}\n`
)

console.log(`manifest 生成: @pecot/tools-mcp@${version} / deps ${Object.keys(distManifest.dependencies).length} 件`)
