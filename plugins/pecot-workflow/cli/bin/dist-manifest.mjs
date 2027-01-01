// pecot-workflow の MCP サーバの npm パッケージの package.json を組み立てる。
// finalize-dist.mjs（publish）と libs/repo/ci/bin/audit-mcp-dist.sh（脆弱性の確認）が、同じ依存を使う。

import { readFileSync } from 'node:fs'
import path from 'node:path'

const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

// cli/dist が bare import する外部パッケージ。版指定は必ず cli/package.json から読む。
const RUNTIME_DEPS = ['@modelcontextprotocol/server', 'libsodium-wrappers', 'yaml', 'zod']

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

export function buildDistManifest(rawWorkflowRoot, version) {
  const WORKFLOW_ROOT = path.resolve(rawWorkflowRoot)
  const cliManifest = readJson(path.join(WORKFLOW_ROOT, 'cli/package.json'))
  const libraryManifest = readJson(path.join(WORKFLOW_ROOT, 'vendor/workflow-core/package.json'))

  // lib の dist が bare import する外部パッケージ。cli と同じ名前は、版指定が同じでなければ止める。
  const libraryDeps = libraryManifest.dependencies ?? {}
  const cliDeps = pick(cliManifest.dependencies, RUNTIME_DEPS, 'cli/package.json dependencies')
  for (const [name, range] of Object.entries(libraryDeps)) {
    if (name in cliDeps && cliDeps[name] !== range) {
      throw new Error(`${name} の版指定が cli/package.json (${cliDeps[name]}) と libs/workflow-core/package.json (${range}) で違います`)
    }
  }

  // engines は node のみ残す。devEngines（pnpm の宣言）を写すと、npm が EBADDEVENGINES で止まり npx が起動しない。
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
    name: '@pecot/workflow-mcp',
    version,
    type: 'module',
    description: 'pecot-workflow MCP server (standalone distribution)',
    license: 'MIT',
    // provenance の検証は、ワークフローのリポとの完全一致を求める。
    repository: {
      type: 'git',
      url: 'git+https://github.com/pecotcraft/pecot.git',
      directory: 'plugins/pecot-workflow'
    },
    bin,
    engines: { node: engineNode },
    dependencies: Object.fromEntries(Object.entries({ ...cliDeps, ...libraryDeps }).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))),
    // npm 12 は依存の npm-shrinkwrap.json を読まないので、公開の時点の依存を同梱して固定する。
    bundleDependencies: true
  }
}
