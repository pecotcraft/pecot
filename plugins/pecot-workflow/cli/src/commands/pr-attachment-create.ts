// pr_attachment_create。画像を PR の本文に添付する。
import { z } from 'zod'

import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { toolFailureMessage, createAuthenticatedGitHubClient } from '@pecot/workflow-core/commands-shared/github-client.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { referencedFiles } from '@pecot/workflow-core/domain/attachments.js'
import { GitHubNotFoundError, RateLimitStop } from '@pecot/workflow-core/infra/github/errors.js'
import type { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { hasOpsBranch, readOpsSupport, readPullBody } from '../infra/attachment-target.js'
import { DEFAULT_OPS_TIMING, WORKFLOW_FILE } from '../infra/github-ops-run.js'
import type { OpsRepository, OpsTiming } from '../infra/github-ops-run.js'
import { validatePullRequestContext } from './pr-preflight.js'
import { PULL_REQUEST_DESCRIPTION, parsePullRequestTarget } from './pull-request-target.js'
import { absoluteFiles, FILES_DESCRIPTION, pushAndRun, stopOnApiFailure, stopOnWorkflow } from './pr-attachment-ops.js'

const CREATE_INPUT = z.strictObject({
  pr_ref: z.string().describe(PULL_REQUEST_DESCRIPTION),
  files: z.array(z.string()).describe(`${FILES_DESCRIPTION}. The body of the pull request refers to each image as ./<file name>`),
})

const CREATE_OUTPUT = z.strictObject({
  pull_request: z.string().describe('The pull request whose body got the images (owner/repo/N)'),
  attached: z.array(z.string()).describe('File names of the attached images. On a failure after the images were sent, the images attached before the failure (omitted after a rate limit or when the body cannot be read). Omitted when the tool stops before sending'),
  run_url: z.string().describe('URL of the pecot-github-ops run that attached the images'),
  branch: z.string().optional().describe('Temporary branch that is still on the remote (failure only). A later run of pecot-github-ops deletes it 24 hours after its commit'),
})

type CreateInput = z.output<typeof CREATE_INPUT>
type CreateOutput = Output<z.input<typeof CREATE_OUTPUT>>

interface AttachTarget {
  readonly client: GitHubClient
  readonly repository: OpsRepository
  readonly number: number
  readonly reference: string
  readonly names: readonly string[]
}

// Markdown の画像の記法の先頭の文字
const IMAGE_MARK = String.fromCodePoint(0x21)

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は状態を持つ
async function readTargetBody(out: Readonly<CreateOutput>, { client, repository, number, reference }: AttachTarget): Promise<string> {
  try {
    return await readPullBody(client, repository, number)
  }
  catch (error: unknown) {
    if (error instanceof GitHubNotFoundError) return stopWith(out, `the pull request ${reference} is not found: ${error.message}`, 'github-not-found')
    throw error
  }
}

// 画像を送る前に、PR の本文の参照と、ワークフローが pr-attach を受けることを確かめる。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は状態を持つ
async function validateTarget(out: Readonly<CreateOutput>, target: AttachTarget): Promise<void> {
  const { client, repository, reference, names } = target
  const referenced = referencedFiles(await readTargetBody(out, target), names)
  const missing = names.filter(name => !referenced.includes(name))
  if (missing.length > 0) {
    const examples = missing.map(name => `${IMAGE_MARK}[説明](./${name})`).join(' ')
    return stopWith(out, [
      `the body of ${reference} has no reference to ${missing.join(', ')}`,
      'no image was attached; write each reference in the body, outside code, and attach again',
      examples,
    ].join('\n'), 'invalid-input')
  }
  const fullName = `${repository.owner}/${repository.repository}`
  const support = await readOpsSupport(client, repository, 'pr-attach')
  if (support === 'missing') return stopOnWorkflow(out, 'workflow-missing', `${fullName} has no ${WORKFLOW_FILE} on its default branch`, fullName)
  if (support === 'unsupported') return stopOnWorkflow(out, 'operation-unknown', `the ${WORKFLOW_FILE} of ${fullName} has no operation pr-attach`, fullName)
  return undefined
}

// 失敗の後に、添付できた画像と、リモートに残った一時ブランチを結果に入れる。レート制限の後は要求を送らない。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- GitHubClient は状態を持つ
async function reportFailure(out: Readonly<CreateOutput>, { client, repository, number, reference, names }: AttachTarget, branch: string, cause: unknown): Promise<void> {
  if (cause instanceof RateLimitStop) {
    out.warning(`GitHub was not read after the rate limit: check the body of ${reference} for the images that were attached`)
    out.warning(`the temporary branch ${branch} may remain`)
    return
  }
  try {
    const referenced = referencedFiles(await readPullBody(client, repository, number), names)
    out.result({ attached: names.filter(name => !referenced.includes(name)) })
  }
  catch (error: unknown) {
    out.warning(`cannot read the body of ${reference} after the failure (${toolFailureMessage(error)}): check it for the images that were attached`)
    if (error instanceof RateLimitStop) {
      out.warning(`the temporary branch ${branch} may remain`)
      return
    }
  }
  try {
    if (await hasOpsBranch(client, repository, branch)) out.result({ branch })
  }
  catch (error: unknown) {
    out.warning(`cannot read the branches of ${repository.owner}/${repository.repository} (${toolFailureMessage(error)}): the temporary branch ${branch} may remain`)
  }
}

/**
pr_attachment_create の本体。timing はテストが短くする
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型を変えられない
export async function runCreate(input: CreateInput & { readonly repo?: string | undefined }, io: CommandIo, timing: Readonly<OpsTiming> = DEFAULT_OPS_TIMING): Promise<0> {
  const out: CreateOutput = createOutput(false, io)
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
    const client = await createAuthenticatedGitHubClient(out, context.location.host, { usesConditionalRequests: true })
    const attached = [...files].map(([name]) => name)
    const attachTarget: AttachTarget = { client, repository, number: target.number, reference, names: attached }
    await validateTarget(out, attachTarget)
    const { outcome } = await pushAndRun(out, io, client, {
      operation: 'pr-attach',
      cwd,
      remote: context.remoteName,
      repository,
      files,
      paramsOf: pushed => ({ pr: target.number, branch: pushed }),
      reportFailure: async (branch, error) => {
        await reportFailure(out, attachTarget, branch, error)
      },
    }, timing)
    out.done({ verb: 'add', target: `${attached.join(', ')} to ${reference}` })
    out.result({ pull_request: reference, attached, run_url: outcome.runUrl })
    return 0
  }
  catch (error: unknown) {
    return stopOnApiFailure(out, 'pr-attach', error)
  }
}

export const order = 140

export const tool = defineTool({
  name: 'pr_attachment_create',
  title: 'Attach images to PR',
  writes: { destructive: false, idempotent: false },
  description: 'Put images into the body of a pull request: each ./<file name> reference in the body becomes the URL of the uploaded image. '
    + 'Attaches nothing when the body has no reference to one of the images. '
    + 'Pushes the files as a temporary branch (pecot-attach/<id>) without changing the working tree, the index or HEAD, starts the pr-attach operation of pecot-github-ops with the GitHub REST API and waits for the run. The repository needs the secret PECOT_ATTACH_TOKEN',
  input: CREATE_INPUT,
  output: CREATE_OUTPUT,
  run: async (input, io) => await runCreate(input, io),
})
