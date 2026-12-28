// pr_attachment_create。画像を PR の本文に添付する。
import { z } from 'zod'

import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createAuthenticatedGitHubClient } from '@pecot/workflow-core/commands-shared/github-client.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { DEFAULT_OPS_TIMING } from '../infra/github-ops-run.js'
import type { OpsTiming } from '../infra/github-ops-run.js'
import { validatePullRequestContext } from './pr-preflight.js'
import { PULL_REQUEST_DESCRIPTION, parsePullRequestTarget } from './pull-request-target.js'
import { absoluteFiles, FILES_DESCRIPTION, pushAndRun, stopOnApiFailure } from './pr-attachment-ops.js'

const CREATE_INPUT = z.strictObject({
  pr_ref: z.string().describe(PULL_REQUEST_DESCRIPTION),
  files: z.array(z.string()).describe(`${FILES_DESCRIPTION}. The body of the pull request refers to each image as ./<file name>`),
})

const CREATE_OUTPUT = z.strictObject({
  pull_request: z.string().describe('The pull request whose body got the images (owner/repo/N)'),
  attached: z.array(z.string()).describe('File names of the attached images'),
  run_url: z.string().describe('URL of the pecot-github-ops run that attached the images'),
})

type CreateInput = z.output<typeof CREATE_INPUT>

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

export const order = 140

export const tool = defineTool({
  name: 'pr_attachment_create',
  title: 'Attach images to PR',
  writes: { destructive: false, idempotent: false },
  description: 'Put images into the body of a pull request: each ./<file name> reference in the body becomes the URL of the uploaded image. '
    + 'Pushes the files as a temporary branch (pecot-attach/<id>) without changing the working tree, the index or HEAD, starts the pr-attach operation of pecot-github-ops with the GitHub REST API and waits for the run. The repository needs the secret PECOT_ATTACH_TOKEN',
  input: CREATE_INPUT,
  output: CREATE_OUTPUT,
  run: async (input, io) => await runCreate(input, io),
})
