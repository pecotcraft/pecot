import assert from 'node:assert/strict'

const REFERENCE = 'reference/tools'
const DEVELOPERS = '_generated/developers'
const LIBRARIES = '_generated/libraries'
const LIBRARY_NAMES = new Set(['text-rules', 'workflow-core'])

// 利用者が開くページの名前と、サイトの中のパス
const OPENED_PAGES: Readonly<Record<string, string>> = {
  'トップページ': 'index.html',
  'リファレンスのページ': 'reference/index.html',
  '「開発者向け」のページ': 'developers/index.html',
  '「開発者向け」にある text-rules のページ': `${LIBRARIES}/text-rules.html`,
  'MCP のツール `issue_check` のページ': '_generated/pecot-workflow/issue_check.html',
  'MCP のツール `aws_s3_ls` のページ': '_generated/pecot-tools/aws_s3_ls.html',
  'action `board sync` のページ': '_generated/pecot-actions/board-sync.html',
  'action `github ops` のページ': '_generated/pecot-actions/github-ops.html',
  'ワークフロー `pecot-review` のページ': '_generated/pecot-actions-workflows/pecot-review.html',
  'スキル `w-active` のページ': '_generated/pecot-workflow-skills/w-active.html',
  'スキル `w-breakdown` のページ': '_generated/pecot-workflow-skills/w-breakdown.html',
  'pecot-tools のページ': `${REFERENCE}/pecot-tools.html`,
  'pecot-visual のページ': `${REFERENCE}/pecot-visual.html`,
  'pecot-workflow のページ': `${REFERENCE}/pecot-workflow.html`,
  'pecot-coordinator のページ': `${REFERENCE}/pecot-coordinator.html`,
  'pecot-tools の共通仕様のページ': `${REFERENCE}/pecot-tools-common.html`,
  'pecot-visual の共通仕様のページ': `${REFERENCE}/pecot-visual-common.html`,
  'pecot-tools の「コネクタ」のページ': `${REFERENCE}/pecot-tools-mcp.html`,
  'pecot-workflow の「コネクタ」のページ': `${REFERENCE}/pecot-workflow-mcp.html`,
  'pecot-workflow の「ツール」のページ': `${REFERENCE}/pecot-workflow-tools.html`,
  'pecot-workflow の「スキル」のページ': `${REFERENCE}/pecot-workflow-skills.html`,
  'pecot-visual の「スキル」のページ': `${REFERENCE}/pecot-visual-skills.html`,
  'pecot-visual の「ファイル形式」のページ': `${REFERENCE}/pecot-visual-file-formats.html`,
  'pecot-actions の「ワークフロー」のページ': `${REFERENCE}/pecot-actions-workflows.html`,
}

// 利用者は開かず、Then が内容かリンクを確認するページの名前と、サイトの中のパス
const OTHER_PAGES: Readonly<Record<string, string>> = {
  '「開発者向け」にある githooks のページ': `${DEVELOPERS}/githooks.html`,
  '「開発者向け」にある repo のページ': `${DEVELOPERS}/repo.html`,
  'pecot-coordinator の共通仕様のページ': `${REFERENCE}/pecot-coordinator-common.html`,
  'pecot-actions の共通仕様のページ': `${REFERENCE}/pecot-actions-common.html`,
  'EvidenceSpec のページ': `${REFERENCE}/pecot-visual-evidence-spec.html`,
}

export const SEARCH_PAGE = 'search.html'
export const INDEX_PAGE = 'genindex.html'

export const TOOL_LISTS = ['pecot-actions', 'pecot-tools', 'pecot-visual', 'pecot-workflow'].map(product => `${REFERENCE}/${product}-tools.html`)

export const OPENED_PAGE_NAMES = Object.keys(OPENED_PAGES)

// リファレンスのページか「開発者向け」のページの一覧に載る、project のページ
export function projectPage(project: string): string {
  if (project.startsWith('pecot-')) return `${REFERENCE}/${project}.html`
  return `${LIBRARY_NAMES.has(project) ? LIBRARIES : DEVELOPERS}/${project}.html`
}

export function pagePath(name: string): string {
  const page = OPENED_PAGES[name] ?? OTHER_PAGES[name]
  assert.ok(page, `「${name}」のパスが pages.ts に無い`)
  return page
}
