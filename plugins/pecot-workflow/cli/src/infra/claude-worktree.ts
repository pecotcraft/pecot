// Claude Code が作る worktree（`.claude/worktrees/<name>`）と、そのブランチ `worktree-<name>`。session_finish の戻り先に使う
import path from 'node:path'

import { pythonStrip } from '@pecot/workflow-core/domain/python-format.js'
import { gitToplevel, runGit } from '@pecot/workflow-core/infra/git.js'
import { resolveRealPath } from '@pecot/workflow-core/infra/paths.js'

/**
サブの worktree かどうか。git-dir と git-common-dir を比べ、異なればサブの worktree。
git の外・git の失敗は GitCommandError、git が無ければ OsError
*/
export function isWorktreeEnvironment(cwd: string): boolean {
  const gitDirectory = runGit(['rev-parse', '--git-dir'], { cwd, check: true }).stdout
  const commonDirectory = runGit(['rev-parse', '--git-common-dir'], { cwd, check: true }).stdout
  // 相対パスは、cwd ではなくこのプロセスの作業ディレクトリ基準で解決する（Python の Path.resolve() と同じ）
  return resolveRealPath(pythonStrip(gitDirectory)) !== resolveRealPath(pythonStrip(commonDirectory))
}

/**
cwd が Claude Code の worktree なら、ローカルにある `worktree-<name>` のブランチを返す。それ以外は undefined。
名前の `/` はフォルダ名で `+` になるので、両方の候補から探す
*/
export function claudeWorktreeBranch(cwd: string): string | undefined {
  const toplevel = gitToplevel({ cwd })
  if (toplevel === undefined) return undefined
  const parent = path.dirname(toplevel)
  if (path.basename(parent) !== 'worktrees' || path.basename(path.dirname(parent)) !== '.claude') return undefined
  const folder = path.basename(toplevel)
  const candidates = [...new Set([`worktree-${folder}`, `worktree-${folder.replaceAll('+', '/')}`])]
  return candidates.find(branch => runGit(['show-ref', '--verify', '--quiet', `refs/heads/${branch}`], { cwd }).exitCode === 0)
}
