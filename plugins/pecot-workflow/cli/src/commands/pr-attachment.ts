// pr_attachment_render と pr_attachment_create。PR に添付するファイルを一時ブランチとして push し、github-ops の operation を起動して、完了まで待つ。
// push・起動・結果の取得を 1 回の呼び出しにするため、ツールの中で GitHub に読み書きする（.claude/rules/pecot-workflow-tools.md の例外）
import path from 'node:path'

import { z } from 'zod'

import { GitHubAPIError } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo, ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { hinted } from '@pecot/workflow-core/domain/command-hint.js'
import { kindOfFailure } from '@pecot/workflow-core/commands-shared/failure.js'
import { apiFailureMessage, createAuthenticatedGitHubClient } from '@pecot/workflow-core/commands-shared/github-client.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { AttachmentFilesError, fetchRendered, namedFiles, pushOpsBranch, readMarkdownCss, writePages } from '../infra/attachment-files.js'
import { DEFAULT_OPS_TIMING, newOpsId, runOpsOperation } from '../infra/github-ops-run.js'
import type { OpsOperation, OpsOutcome, OpsTiming } from '../infra/github-ops-run.js'
import { validatePullRequestContext } from './pr-preflight.js'
import { PULL_REQUEST_DESCRIPTION, parsePullRequestTarget } from './pull-request-target.js'

const FILES_DESCRIPTION = 'Paths of the files (absolute, or relative to the target Git repository). Each file goes by its file name, so two files cannot share one'

const RENDER_INPUT = z.strictObject({
  files: z.array(z.string()).describe(`${FILES_DESCRIPTION}. Only .md files`),
  destination: z.string().describe('Directory to write the pages to (absolute, or relative to the target Git repository). <name>.md becomes <name>.html'),
})

const RENDER_OUTPUT = z.strictObject({
  pages: z.array(z.string()).describe('Absolute paths of the written pages; open them with a file:// URL to take a screenshot'),
  run_url: z.string().describe('URL of the pecot-github-ops run that rendered the Markdown'),
})

const CREATE_INPUT = z.strictObject({
  pr_ref: z.string().describe(PULL_REQUEST_DESCRIPTION),
  files: z.array(z.string()).describe(`${FILES_DESCRIPTION}. The body of the pull request refers to each image as ./<file name>`),
})

const CREATE_OUTPUT = z.strictObject({
  pull_request: z.string().describe('The pull request whose body got the images (owner/repo/N)'),
  attached: z.array(z.string()).describe('File names of the attached images'),
  run_url: z.string().describe('URL of the pecot-github-ops run that attached the images'),
})

type RenderInput = z.output<typeof RENDER_INPUT>
type CreateInput = z.output<typeof CREATE_INPUT>

interface OpsRequest {
  readonly operation: OpsOperation
  readonly cwd: string
  readonly remote: string
  readonly repository: { readonly owner: string, readonly repository: string }
  readonly files: ReadonlyMap<string, string>
  /**
  一時ブランチの名前から、operation の params を作る
  */
  readonly paramsOf: (branch: string) => Readonly<Record<string, string | number>>
}

interface OpsDone {
  readonly branch: string
  readonly outcome: Extract<OpsOutcome, { readonly kind: 'ok' }>
}

function stopOnFiles(out: Readonly<Output>, error: unknown): never {
  if (!(error instanceof AttachmentFilesError)) throw error
  return stopWith(out, error.message, 'invalid-input', USAGE_EXIT_CODE)
}

function absoluteFiles(out: Readonly<Output>, operation: OpsOperation, cwd: string, files: readonly string[]): ReadonlyMap<string, string> {
  try {
    return namedFiles(operation, files.map(file => path.resolve(cwd, file)))
  }
  catch (error: unknown) {
    return stopOnFiles(out, error)
  }
}

function stopOnOutcome(out: Readonly<Output>, operation: OpsOperation, outcome: Extract<OpsOutcome, { readonly kind: 'stopped' }>, fullName: string): never {
  const install = commandHint(['workflow', 'install'], { name: 'github-ops', repo: fullName })
  if (outcome.code === 'workflow-missing') return stopWith(out, hinted`${outcome.message}\nput it there: ${install}`, 'repo-setting-missing')
  if (outcome.code === 'operation-unknown') return stopWith(out, hinted`${outcome.message}\nthe workflow file is older than this operation; put the current one there: ${install}`, 'repo-setting-missing')
  return stopWith(out, `${operation} stopped: ${outcome.message}`, 'github-api')
}

/**
ファイルを push し、operation を起動して完了まで待つ。push の後の待ちは、作業ディレクトリと呼び出しの順番を手放して行う
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は状態を持つ
async function pushAndRun(out: Readonly<Output>, io: CommandIo, client: GitHubClient, request: Readonly<OpsRequest>, timing: Readonly<OpsTiming>): Promise<OpsDone> {
  const id = newOpsId()
  let branch: string
  try {
    ({ branch } = await pushOpsBranch(request.cwd, request.remote, request.operation, id, request.files, io.signal))
  }
  catch (error: unknown) {
    if (!(error instanceof AttachmentFilesError)) throw error
    return stopWith(out, error.message, 'git-unresolved')
  }
  const run = async (): Promise<OpsOutcome> => await runOpsOperation(client, request.repository, { operation: request.operation, requestId: id, params: request.paramsOf(branch) }, timing, io.signal)
  const outcome = io.background === undefined ? await run() : await io.background(run)
  return outcome.kind === 'stopped' ? stopOnOutcome(out, request.operation, outcome, `${request.repository.owner}/${request.repository.repository}`) : { branch, outcome }
}

function stopOnApiFailure(out: Readonly<Output>, operation: OpsOperation, error: unknown): never {
  const message = apiFailureMessage(error)
  return stopWith(out, `${operation} stopped: ${message}`, error instanceof GitHubAPIError ? kindOfFailure(error) : 'github-api')
}

/**
pr_attachment_render の本体。timing はテストが短くする
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型を変えられない
export async function runRender(input: RenderInput, io: CommandIo, timing: Readonly<OpsTiming> = DEFAULT_OPS_TIMING): Promise<0> {
  const out: Output<z.input<typeof RENDER_OUTPUT>> = createOutput(false, io)
  const cwd = process.cwd()
  const context = validatePullRequestContext(cwd, out)
  const files = absoluteFiles(out, 'markdown-render', cwd, input.files)
  const destination = path.resolve(cwd, input.destination)
  const css = readMarkdownCss()
  const repository = { owner: context.location.owner, repository: context.location.repository }
  try {
    const client = await createAuthenticatedGitHubClient(out, context.location.host)
    const { branch, outcome } = await pushAndRun(out, io, client, { operation: 'markdown-render', cwd, remote: context.remoteName, repository, files, paramsOf: pushed => ({ branch: pushed }) }, timing)
    const sha = outcome.result['sha']
    if (typeof sha !== 'string') return stopWith(out, `markdown-render reported no sha: ${outcome.runUrl}`, 'github-api')
    const pages = writePages(destination, css, await fetchRendered(cwd, context.remoteName, branch, sha, io.signal))
    for (const page of pages) out.done({ verb: 'create', target: page })
    out.result({ pages: [...pages], run_url: outcome.runUrl })
    return 0
  }
  catch (error: unknown) {
    return error instanceof AttachmentFilesError ? stopWith(out, error.message, 'git-unresolved') : stopOnApiFailure(out, 'markdown-render', error)
  }
}

/**
pr_attachment_create の本体。timing はテストが短くする
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型を変えられない
export async function runCreate(input: CreateInput & { readonly repo?: string | undefined }, io: CommandIo, timing: Readonly<OpsTiming> = DEFAULT_OPS_TIMING): Promise<0> {
  const out: Output<z.input<typeof CREATE_OUTPUT>> = createOutput(false, io)
  const cwd = process.cwd()
  const context = validatePullRequestContext(cwd, out)
  const target = parsePullRequestTarget(input.pr_ref, input.repo, out)
  const reference = `${target.owner}/${target.repository}/${String(target.number)}`
  const isSameRepository = target.owner.toLowerCase() === context.location.owner.toLowerCase() && target.repository.toLowerCase() === context.location.repository.toLowerCase()
  if (!isSameRepository) {
    return stopWith(out, `the pull request ${reference} is not in ${context.location.owner}/${context.location.repository}, the repository of the remote ${context.remoteName}: the images are pushed to the repository of the pull request`, 'invalid-input', USAGE_EXIT_CODE)
  }
  const files = absoluteFiles(out, 'pr-attach', cwd, input.files)
  const repository = { owner: target.owner, repository: target.repository }
  try {
    const client = await createAuthenticatedGitHubClient(out, context.location.host)
    const attached = [...files].map(([name]) => name)
    const { outcome } = await pushAndRun(out, io, client, { operation: 'pr-attach', cwd, remote: context.remoteName, repository, files, paramsOf: pushed => ({ pr: target.number, branch: pushed }) }, timing)
    out.done({ verb: 'add', target: `${attached.join(', ')} to ${reference}` })
    out.result({ pull_request: reference, attached, run_url: outcome.runUrl })
    return 0
  }
  catch (error: unknown) {
    return stopOnApiFailure(out, 'pr-attach', error)
  }
}

const prAttachmentRender = defineTool({
  name: 'pr_attachment_render',
  title: 'Render Markdown',
  writes: { destructive: false, idempotent: false },
  description: 'Render Markdown files the way GitHub shows them and write each as an HTML page with github-markdown-css, to take a screenshot for a pull request. '
    + 'Pushes the files as a temporary branch (pecot-render/<id>) without changing the working tree, the index or HEAD, starts the markdown-render operation of pecot-github-ops with the GitHub REST API and waits for the run',
  input: RENDER_INPUT,
  output: RENDER_OUTPUT,
  run: async (input, io) => await runRender(input, io),
})

const prAttachmentCreate = defineTool({
  name: 'pr_attachment_create',
  title: 'Attach images to PR',
  writes: { destructive: false, idempotent: false },
  description: 'Put images into the body of a pull request: each ./<file name> reference in the body becomes the URL of the uploaded image. '
    + 'Pushes the files as a temporary branch (pecot-attach/<id>) without changing the working tree, the index or HEAD, starts the pr-attach operation of pecot-github-ops with the GitHub REST API and waits for the run. The repository needs the secret PECOT_ATTACH_TOKEN',
  input: CREATE_INPUT,
  output: CREATE_OUTPUT,
  run: async (input, io) => await runCreate(input, io),
})

/**
pr_attachment のグループ。pr のグループの後に並ぶ
*/
export const PR_ATTACHMENT_TOOLS: readonly ToolDefinition[] = [prAttachmentRender, prAttachmentCreate]
