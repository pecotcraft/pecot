/* eslint-disable security/detect-non-literal-fs-filename -- パスは、テストが渡す一時ディレクトリと、このリポの中の決まった場所 */
// npm パッケージの作成のスクリプト（publish-mcp-dist.sh）が実行する git のコマンドへの応答。step 定義と bats のテストが使用する
import { execFileSync } from 'node:child_process'
import { existsSync, writeFileSync } from 'node:fs'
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

// git.mjs の responses.json に記載する、引数の行ごとの応答。LICENSE が無いリポジトリでは、git archive に応答しない
export function publishGitResponses({ repository, originUrl, tags, status, statusPaths }: PublishGit): Record<string, readonly { readonly stdout: string }[]> {
  const lines = {
    'tag --points-at HEAD': tags,
    [`status --porcelain -- ${statusPaths.join(' ')}`]: status,
    'rev-parse HEAD': `${HEAD_COMMIT}\n`,
    'rev-parse -q --verify HEAD^': `${PARENT_COMMIT}\n`,
    'remote get-url origin': `${originUrl}\n`,
    ...(existsSync(path.join(repository, 'LICENSE')) && { 'archive HEAD LICENSE': execFileSync('tar', ['-c', '-C', repository, 'LICENSE'], { encoding: 'utf8' }) }),
  }
  return Object.fromEntries(Object.entries(lines).map(([line, stdout]) => [`-C ${repository} ${line}`, [{ stdout }]]))
}

if (process.argv[1] === import.meta.filename) {
  const [file = '', repository = '', originUrl = '', tags = '', status = '', ...statusPaths] = process.argv.slice(2)
  writeFileSync(file, JSON.stringify(publishGitResponses({ repository, originUrl, tags, status, statusPaths })))
}
