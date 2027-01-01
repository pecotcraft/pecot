// プラグインの MCP サーバの npm パッケージの package.json を stdout に出す。
// 組み立ては、プラグインの cli/bin/dist-manifest.mjs の buildDistManifest が行う。
//
//   node dist-manifest.mjs <plugin> <version> <repo root>
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const [plugin, version, rawRepoRoot] = process.argv.slice(2)
if (!plugin || !version || !rawRepoRoot) {
  console.error('usage: dist-manifest.mjs <plugin> <version> <repo root>')
  process.exit(1)
}
const repoRoot = path.resolve(rawRepoRoot)
const pluginRoot = path.join(repoRoot, 'plugins', plugin)
const { buildDistManifest } = await import(pathToFileURL(path.join(pluginRoot, 'cli/bin/dist-manifest.mjs')).href)
process.stdout.write(`${JSON.stringify(buildDistManifest(pluginRoot, version, repoRoot), null, 2)}\n`)
