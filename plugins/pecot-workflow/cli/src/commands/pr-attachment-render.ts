// pr_attachment_render。Markdown を GitHub の描画で HTML のページにする。
import path from 'node:path'
import { z } from 'zod'

import { defineTool } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { createAuthenticatedGitHubClient } from '@pecot/workflow-core/commands-shared/github-client.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { AttachmentFilesError, fetchRendered, readMarkdownCss, writePages } from '../infra/attachment-files.js'
import { DEFAULT_OPS_TIMING } from '../infra/github-ops-run.js'
import type { OpsTiming } from '../infra/github-ops-run.js'
import { validatePullRequestContext } from './pr-preflight.js'
import { absoluteFiles, FILES_DESCRIPTION, pushAndRun, stopOnApiFailure } from './pr-attachment-ops.js'

const RENDER_INPUT = z.strictObject({
  files: z.array(z.string()).describe(`${FILES_DESCRIPTION}. Only .md files`),
  destination: z.string().describe('Directory to write the pages to (absolute, or relative to the target Git repository). <name>.md becomes <name>.html'),
})

const RENDER_OUTPUT = z.strictObject({
  pages: z.array(z.string()).describe('Absolute paths of the written pages; open them with a file:// URL to take a screenshot'),
  run_url: z.string().describe('URL of the pecot-github-ops run that rendered the Markdown'),
})

type RenderInput = z.output<typeof RENDER_INPUT>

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
    const client = await createAuthenticatedGitHubClient(out, context.location.host, { usesConditionalRequests: true })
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

export const order = 130

export const tool = defineTool({
  name: 'pr_attachment_render',
  title: 'Render Markdown',
  writes: { destructive: false, idempotent: false },
  description: 'Render Markdown files the way GitHub shows them and write each as an HTML page with github-markdown-css, to take a screenshot for a pull request. '
    + 'Pushes the files as a temporary branch (pecot-render/<id>) without changing the working tree, the index or HEAD, starts the markdown-render operation of pecot-github-ops with the GitHub REST API and waits for the run',
  input: RENDER_INPUT,
  output: RENDER_OUTPUT,
  run: async (input, io) => await runRender(input, io),
})
