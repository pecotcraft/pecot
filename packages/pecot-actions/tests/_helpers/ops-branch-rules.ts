// github-ops の pr-attach・markdown-render のテストが共有する、一時ブランチの応答の規則。
import type { ResponseRule } from '../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { restRule } from './github-rules.js'

export const OPS_REPO = '/repos/acme/demo'
const HOUR = 60 * 60 * 1000

type Branches = readonly (readonly [string, string])[]

export function matchingReferences(prefix: string, branches: Branches): ResponseRule {
  return restRule('GET', `${OPS_REPO}/git/matching-refs/heads/${prefix}`, 200, branches.map(([name, sha]) => ({ ref: `refs/heads/${name}`, object: { sha, type: 'commit' } })))
}

/**
掃除が読む 2 つの一覧（`pecot-attach/`・`pecot-render/` の順）。名前と先頭の SHA の組で渡す
*/
export function opsBranches(attach: Branches, render: Branches): readonly ResponseRule[] {
  return [matchingReferences('pecot-attach/', attach), matchingReferences('pecot-render/', render)]
}

export function commitAt(sha: string, hoursAgo: number): ResponseRule {
  return restRule('GET', `${OPS_REPO}/git/commits/${sha}`, 200, { sha, tree: { sha: `tree-${sha.slice(0, 4)}` }, committer: { date: new Date(Date.now() - hoursAgo * HOUR).toISOString() } })
}

export function treeOf(sha: string, entries: readonly Readonly<Record<string, string>>[]): ResponseRule {
  return restRule('GET', `${OPS_REPO}/git/trees/${sha}`, 200, { sha: 't'.repeat(40), tree: entries, truncated: false })
}

export function file(name: string, sha: string): Record<string, string> {
  return { path: name, type: 'blob', mode: '100644', sha }
}

export function blob(sha: string, content: string | readonly number[]): ResponseRule {
  const bytes = typeof content === 'string' ? Buffer.from(content) : Buffer.from(content)
  return restRule('GET', `${OPS_REPO}/git/blobs/${sha}`, 200, { sha, encoding: 'base64', content: `${bytes.toString('base64')}\n` })
}

export function deleted(branch: string): ResponseRule {
  return restRule('DELETE', `${OPS_REPO}/git/refs/heads/${branch}`, 204)
}
