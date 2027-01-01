// pecot-tools の MCP サーバの npm パッケージの package.json を組み立てる。
// finalize-dist.mjs（publish）と libs/repo/ci/bin/audit-mcp-dist.sh（脆弱性の確認）が、同じ依存を使う。

import { readFileSync } from 'node:fs'
import path from 'node:path'

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

// cli/dist が bare import する外部パッケージ。バージョン指定は必ず cli/package.json から読む
// （配布物だけが古いバージョンに取り残されるのを防ぐ）。
const RUNTIME_DEPS = ['@modelcontextprotocol/server', 'zod']

const pick = (source, names, origin) =>
  Object.fromEntries(
    names.map((name) => {
      const range = source?.[name]
      if (typeof range !== 'string') {
        throw new Error(`${origin} に ${name} の版指定がありません（依存の改名・削除の疑い）`)
      }
      return [name, range]
    })
  )

export function buildDistManifest(rawToolsRoot, version) {
  const TOOLS_ROOT = path.resolve(rawToolsRoot)
  const cliManifest = readJson(path.join(TOOLS_ROOT, 'cli/package.json'))

  // engines は node のみ残す。devEngines は写さない。
  // cli の manifest は devEngines.packageManager に pnpm を宣言している（パッケージマネージャガード）。
  // これを配布物へ写すと、npm が EBADDEVENGINES で止まり、npx 自身が起動しない。
  const engineNode = cliManifest.engines?.node
  if (typeof engineNode !== 'string') {
    throw new Error('cli/package.json に engines.node がありません')
  }

  // 配布ツリーは cli/ の下に cli/dist を置くので、cli/package.json の bin の各値に cli/ を付ける。
  const cliBin = cliManifest.bin
  if (cliBin === null || typeof cliBin !== 'object' || Object.keys(cliBin).length === 0) {
    throw new Error('cli/package.json に bin がありません')
  }
  const bin = Object.fromEntries(Object.entries(cliBin).map(([name, target]) => [name, path.posix.join('cli', target)]))

  // 配布物は npx が展開して bin を起動するだけで、build / test の script は持たない。
  return {
    name: '@pecot/tools-mcp',
    version,
    type: 'module',
    description: 'pecot-tools MCP server (standalone distribution)',
    license: 'MIT',
    // provenance の検証は、ワークフローのリポとの完全一致を求める。
    repository: {
      type: 'git',
      url: 'git+https://github.com/pecotcraft/pecot.git',
      directory: 'plugins/pecot-tools'
    },
    bin,
    engines: { node: engineNode },
    dependencies: pick(cliManifest.dependencies, RUNTIME_DEPS, 'cli/package.json dependencies'),
    // npm 12 は依存の npm-shrinkwrap.json を読まないので、公開の時点の依存を同梱して固定する。
    bundleDependencies: true
  }
}
