/* eslint-disable security/detect-non-literal-fs-filename -- パスは、テストが渡す一時ディレクトリと、このリポの中の決まった場所 */
// npm パッケージの作成のスクリプト（publish-mcp-dist.sh）が実行する git のコマンドへの応答。step 定義と bats のテストが使用する
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

export const HEAD_COMMIT = 'a'.repeat(40)
export const PARENT_COMMIT = 'b'.repeat(40)

export interface PublishGit {
  readonly repository: string
  readonly originUrl: string
  // git tag --points-at HEAD の出力
  readonly tags: string
  // git status --porcelain の出力と、対象のパス
  readonly status: string
  readonly statusPaths: readonly string[]
}

interface PublishGitResponse {
  readonly stdout?: string
  readonly archived?: { readonly directory: string, readonly paths: readonly string[] }
}

const VISUAL_ASSETS = 'plugins/pecot-visual/assets'
const VISUAL_SLIDEV = `${VISUAL_ASSETS}/slidev`

// git archive HEAD に渡すパスの組ごとに、リポジトリに最初のパスがあれば応答する
const ARCHIVES = [
  ['LICENSE'],
  [
    `${VISUAL_ASSETS}/drawio-icons`,
    `${VISUAL_ASSETS}/drawio-shapes`,
    `${VISUAL_SLIDEV}/runtime`,
    `${VISUAL_SLIDEV}/package.json`,
    `${VISUAL_SLIDEV}/deck-lint.config.js`,
    `${VISUAL_SLIDEV}/deck-lint.env.config.js`,
    ...['_shared', 'slidev-pages-lint', 'text-constraints', 'validate-references'].map(name => `${VISUAL_SLIDEV}/scripts/eslint/${name}`),
    'plugins/pecot-visual/skills',
  ],
]

// git.mjs の responses.json に記載する、引数の行ごとの応答
export function publishGitResponses({ repository, originUrl, tags, status, statusPaths }: PublishGit): Record<string, readonly PublishGitResponse[]> {
  const workspace = path.join(repository, 'pnpm-workspace.yaml')
  const lines: Record<string, PublishGitResponse> = {
    'tag --points-at HEAD': { stdout: tags },
    [`status --porcelain -- ${statusPaths.join(' ')}`]: { stdout: status },
    'rev-parse HEAD': { stdout: `${HEAD_COMMIT}\n` },
    'rev-parse -q --verify HEAD^': { stdout: `${PARENT_COMMIT}\n` },
    'remote get-url origin': { stdout: `${originUrl}\n` },
    ...(existsSync(workspace) && { 'show HEAD:pnpm-workspace.yaml': { stdout: readFileSync(workspace, 'utf8') } }),
  }
  for (const paths of ARCHIVES) {
    if (existsSync(path.join(repository, paths[0] ?? ''))) Object.assign(lines, { [`archive HEAD ${paths.join(' ')}`]: { archived: { directory: repository, paths } } })
  }
  return Object.fromEntries(Object.entries(lines).map(([line, response]) => [`-C ${repository} ${line}`, [response]]))
}

if (process.argv[1] === import.meta.filename) {
  const [file = '', repository = '', originUrl = '', tags = '', status = '', ...statusPaths] = process.argv.slice(2)
  writeFileSync(file, JSON.stringify(publishGitResponses({ repository, originUrl, tags, status, statusPaths })))
}
