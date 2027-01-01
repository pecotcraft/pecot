/* eslint-disable security/detect-non-literal-fs-filename -- パスは、利用者が渡したファイルと保存先から決まる */
// pr_attachment のツールが、github-ops に渡すファイルを一時ブランチとして push し、描画の結果を取得してページにする。
// 一時の index で commit を作るので、作業ツリー・index・HEAD は変えない
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { ATTACH_LIMIT, attachNameProblem, attachSizeProblem } from '@pecot/workflow-core/domain/attachments.js'
import { PecotError } from '@pecot/workflow-core/domain/errors.js'
import { NON_INTERACTIVE_GIT, PUSH_TIMEOUT_MILLISECONDS, REMOTE_TIMEOUT_MILLISECONDS, runGit, runGitAsync } from '@pecot/workflow-core/infra/git.js'
import { readTextFile } from '@pecot/workflow-core/infra/text-file.js'
import { pluginRoot } from '../version.js'
import type { OpsOperation } from './github-ops-run.js'

function branchPrefix(operation: OpsOperation): string {
  return operation === 'pr-attach' ? 'pecot-attach' : 'pecot-render'
}
const MARKDOWN_EXTENSION = '.md'
const HTML_EXTENSION = '.html'

/**
ファイルの指定か git の失敗で、先へ進めない。message は英語の文
*/
export class AttachmentFilesError extends PecotError {}

/**
一時ブランチの名前。`pecot-attach/<ID>` か `pecot-render/<ID>`
*/
export function opsBranchName(operation: OpsOperation, id: string): string {
  return `${branchPrefix(operation)}/${id}`
}

function git(cwd: string, arguments_: readonly string[], environment?: Readonly<Record<string, string>>): string {
  const result = runGit(arguments_, { cwd, env: environment })
  if (result.exitCode !== 0) throw new AttachmentFilesError(`git ${arguments_[0] ?? ''} failed: ${result.stderr.trim()}`)
  return result.stdout.trim()
}

/**
渡されたファイルを、commit に入れる名前（ファイル名）と対にする。ファイルでないもの・同じ名前・operation が受けないファイルは止める
*/
export function namedFiles(operation: OpsOperation, files: readonly string[]): ReadonlyMap<string, string> {
  if (files.length === 0) throw new AttachmentFilesError('files is empty: pass one or more file paths')
  if (operation === 'pr-attach' && files.length > ATTACH_LIMIT) throw new AttachmentFilesError(`files has ${String(files.length)} paths: at most ${String(ATTACH_LIMIT)} files can be attached at once`)
  const names = new Map<string, string>()
  for (const file of files) {
    const stats = statSync(file, { throwIfNoEntry: false })
    if (stats?.isFile() !== true) throw new AttachmentFilesError(`not a file: ${file}`)
    if (operation === 'markdown-render' && path.extname(file) !== MARKDOWN_EXTENSION) throw new AttachmentFilesError(`only ${MARKDOWN_EXTENSION} files can be rendered: ${file}`)
    const name = path.basename(file)
    const same = names.get(name)
    if (same !== undefined) throw new AttachmentFilesError(`two files have the same name: ${same} and ${file}`)
    const problem = operation === 'pr-attach' ? attachNameProblem(name) ?? attachSizeProblem(name, stats.size) : undefined
    if (problem !== undefined) throw new AttachmentFilesError(`the file cannot be attached: ${problem}`)
    names.set(name, file)
  }
  return names
}

// 一時の index で、ファイルだけを含む親の無い commit を作る
function buildCommit(cwd: string, files: ReadonlyMap<string, string>, message: string, indexName: string): string {
  const index = path.join(git(cwd, ['rev-parse', '--absolute-git-dir']), indexName)
  const environment = { GIT_INDEX_FILE: index }
  try {
    for (const [name, file] of files) {
      const blob = git(cwd, ['hash-object', '-w', '--no-filters', '--', path.resolve(cwd, file)])
      git(cwd, ['update-index', '--add', '--cacheinfo', `100644,${blob},${name}`], environment)
    }
    return git(cwd, ['commit-tree', git(cwd, ['write-tree'], environment), '-m', message])
  }
  finally {
    rmSync(index, { force: true })
    rmSync(`${index}.lock`, { force: true })
  }
}

export interface PushedBranch {
  readonly branch: string
  readonly sha: string
}

/**
ファイルだけを含む commit を、remote の一時ブランチとして push する。CI が動かないよう、commit の題に [skip ci] を付ける
*/
export async function pushOpsBranch(cwd: string, remote: string, operation: OpsOperation, id: string, files: ReadonlyMap<string, string>, signal?: Readonly<AbortSignal>): Promise<PushedBranch> {
  const branch = opsBranchName(operation, id)
  const sha = buildCommit(cwd, files, `${operation} ${id} [skip ci]`, `${branchPrefix(operation)}-${id}.index`)
  const pushed = await runGitAsync(['push', remote, `${sha}:refs/heads/${branch}`], { cwd, env: NON_INTERACTIVE_GIT, timeoutMilliseconds: PUSH_TIMEOUT_MILLISECONDS, signal })
  if (pushed.exitCode !== 0) throw new AttachmentFilesError(`git push failed: ${pushed.stderr.trim()}`)
  // push が作る remote-tracking のブランチは、一時ブランチが消えた後も手元に残るので消す
  runGit(['update-ref', '-d', `refs/remotes/${remote}/${branch}`], { cwd })
  return { branch, sha }
}

export interface RenderedFile {
  readonly name: string
  readonly body: string
}

/**
markdown-render が一時ブランチに積んだ commit を取得し、描画された HTML を読む。remote-tracking のブランチ・作業ツリー・index・HEAD は変えない。
ブランチの先頭が sha と違うとき、.md に対応する .html が無いときは止める
*/
export async function fetchRendered(cwd: string, remote: string, branch: string, sha: string, signal?: Readonly<AbortSignal>): Promise<readonly RenderedFile[]> {
  // FETCH_HEAD は、待ちの間に動くほかの git fetch が書き換えるので、専用の ref に取得して読む
  const reference = `refs/pecot-tmp/${branch}`
  const fetched = await runGitAsync(['fetch', '--no-tags', '--refmap=', remote, `+refs/heads/${branch}:${reference}`], { cwd, env: NON_INTERACTIVE_GIT, timeoutMilliseconds: REMOTE_TIMEOUT_MILLISECONDS, signal })
  if (fetched.exitCode !== 0) throw new AttachmentFilesError(`git fetch failed: ${fetched.stderr.trim()}`)
  const head = git(cwd, ['rev-parse', reference])
  runGit(['update-ref', '-d', reference], { cwd })
  if (head !== sha) throw new AttachmentFilesError(`the head of ${branch} (${head}) is not the commit that markdown-render reported (${sha})`)
  const names = git(cwd, ['ls-tree', '--name-only', '-z', sha]).split('\0').filter(name => name !== '')
  const missing = names.filter(name => name.endsWith(MARKDOWN_EXTENSION)).map(name => `${name.slice(0, -MARKDOWN_EXTENSION.length)}${HTML_EXTENSION}`).filter(name => !names.includes(name))
  if (missing.length > 0) throw new AttachmentFilesError(`${branch} has no rendered HTML for ${missing.join(', ')}`)
  return names.filter(name => name.endsWith(HTML_EXTENSION)).map(name => ({ name, body: runGit(['cat-file', 'blob', `${sha}:${name}`], { cwd, check: true }).stdout }))
}

function escapeHtml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/**
同梱の github-markdown-css（MIT、cli/assets/github-markdown-css.LICENSE）
*/
export function readMarkdownCss(): string {
  return readTextFile(path.join(pluginRoot(), 'cli', 'assets', 'github-markdown-light.css')).trimEnd()
}

/**
描画された HTML を、github-markdown-css を適用した 1 枚のページにする。余白は github-markdown-css の README の例と同じ
*/
export function renderedPage(name: string, css: string, body: string): string {
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(name)}</title>
<style>
${css}
.markdown-body {
  box-sizing: border-box;
  min-width: 200px;
  max-width: 980px;
  margin: 0 auto;
  padding: 45px;
}

@media (max-width: 767px) {
  .markdown-body {
    padding: 15px;
  }
}
</style>
</head>
<body>
<article class="markdown-body">${body}</article>
</body>
</html>
`
}

/**
ページを destination に保存し、保存したパスを返す
*/
export function writePages(destination: string, css: string, rendered: readonly RenderedFile[]): readonly string[] {
  mkdirSync(destination, { recursive: true })
  return rendered.map(({ name, body }) => {
    const file = path.join(destination, name)
    writeFileSync(file, renderedPage(name, css, body))
    return file
  })
}
