// app_create。GitHub App を manifest の作成画面で作り、一時コードを交換して、鍵を REST API で Actions の variable と secret に登録する。
// 秘密鍵を会話に通さないため、交換から登録までをツールの中で行う（.claude/rules/pecot-workflow-tools.md の例外）
import { randomBytes } from 'node:crypto'

import { z } from 'zod'

import { APP_CLIENT_ID_NAME as CLIENT_ID_NAME, APP_PRIVATE_KEY_NAME as PRIVATE_KEY_NAME, buildAppManifest, defaultAppName } from '@pecot/workflow-core/domain/app-manifest.js'
import { formatHinted } from '@pecot/workflow-core/domain/command-hint.js'
import { TransportFailure } from '@pecot/workflow-core/infra/github/client.js'
import { GitHubAPIError } from '@pecot/workflow-core/infra/github/errors.js'
import { GitHubClient } from '@pecot/workflow-core/infra/github/index.js'
import { cancelledBy } from '@pecot/workflow-core/infra/process-run.js'
import { defineTool, InputRequired } from '@pecot/workflow-core/commands-shared/command-definition.js'
import type { CommandInputs, ToolDefinition } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { commandHint, runAgain } from '@pecot/workflow-core/commands-shared/command-hint.js'
import { stopWith } from '@pecot/workflow-core/commands-shared/command-stop.js'
import { AbortedError, createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import type { Output } from '@pecot/workflow-core/commands-shared/output.js'
import { USAGE_EXIT_CODE } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { startAppCallbackServer } from '../infra/app-callback-server.js'
import type { AppCallbackOutcome, AppCallbackServer } from '../infra/app-callback-server.js'
import { convertManifestCode } from '../infra/app-conversion.js'
import type { ConvertedApp } from '../infra/app-conversion.js'
import { readAppManifestTemplate } from '../infra/app-manifest-file.js'
import { planRegistration, readGhToken, registerKeys } from '../infra/repository-settings.js'
import type { RegistrationKind, RegistrationTarget } from '../infra/repository-settings.js'

const CREATE_PATH = ['app', 'create']
// input_required の要求のキー。呼び直しの inputResponses もこのキーで読む
const CREATE_PAGE_KEY = 'create_app'
// app-callback-server の待機の上限と同じ。呼び直しが来ないまま過ぎたら HTTP サーバを止める
const PENDING_LIFETIME_MILLISECONDS = 10 * 60 * 1000
const REPOSITORY_PATTERN = /^(?<owner>[\da-z-]+)\/[\w.-]+$/iu

// eslint-disable-next-line no-restricted-syntax -- 配列から型を作るための as const
const PROBLEM_CODES = ['elicitation-unsupported', 'invalid-repos', 'permission-missing', 'already-registered', 'declined', 'timeout', 'state-mismatch', 'conversion-failed', 'register-failed'] as const
type ProblemCode = typeof PROBLEM_CODES[number]

const APP_CREATE_INPUT = z.strictObject({
  repos: z.array(z.string()).describe('Repositories whose GitHub Actions read the keys of the App, as \'owner/repo\'; one or more, all with the same owner'),
  owner_type: z.enum(['organization', 'user']).describe('Whether the owner of repos is an organization or a personal account; decides the page that creates the App and where the keys go'),
  registration: z.enum(['organization', 'repository']).optional().describe('Where to set the keys: organization (organization secret and variable shared with repos) or repository (each repository). Default: organization for an organization, repository for a personal account'),
  name: z.string().min(1).optional().describe(`Suggested name of the App; it can be changed on the page that creates the App (default: ${defaultAppName('<owner>')})`),
}).refine(input => !(input.owner_type === 'user' && input.registration === 'organization'), { path: ['registration'], error: 'a personal account has no organization secrets; use repository' })

const APP_DATA = z.strictObject({
  slug: z.string().describe('Slug of the created App'),
  html_url: z.string().describe('URL of the App on GitHub'),
})

const REGISTERED_DATA = z.strictObject({
  target: z.enum(['organization', 'repository']).describe('organization: organization secret and variable with repositories as their access; repository: secret and variable of the repository'),
  repositories: z.array(z.string()).describe('Repositories (owner/repo) that read the keys'),
  variables: z.array(z.string()).describe('Names of the Actions variables that were set'),
  secrets: z.array(z.string()).describe('Names of the Actions secrets that were set'),
})

const PROBLEM_DATA = z.strictObject({
  code: z.enum(PROBLEM_CODES).describe('Why app_create stopped'),
  message: z.string().describe('What happened and how to retry'),
})

const APP_CREATE_OUTPUT = z.strictObject({
  app: APP_DATA.describe('The created App'),
  install_url: z.string().describe('URL that installs the App on repositories'),
  registered: z.array(REGISTERED_DATA).describe('Keys that were set, one entry per organization or repository'),
  problems: z.array(PROBLEM_DATA).describe('Why app_create stopped and how to retry; empty on success'),
})

type AppCreateInput = z.output<typeof APP_CREATE_INPUT>
type AppCreateOut = Output<z.input<typeof APP_CREATE_OUTPUT>>

/**
1 回目の呼び出しで起動した HTTP サーバと、呼び直しで使う値
*/
interface PendingCreation {
  readonly server: AppCallbackServer
  readonly owner: string
  readonly ownerType: AppCreateInput['owner_type']
  readonly targets: readonly RegistrationTarget[]
}

// requestState には id だけを入れる（署名だけで暗号化されない）。HTTP サーバはプロセスの中に残す
const pendingCreations = new Map<string, PendingCreation>()
const pendingExpiries = new Map<string, NodeJS.Timeout>()

function again(): string {
  return formatHinted(runAgain(commandHint(CREATE_PATH)))
}

// kind は名前の並びの型にする。FailureKind の全体だと、定義書と比べるテストが名前を集められない
function stopWithProblem(out: AppCreateOut, code: ProblemCode, message: string, kind: 'invalid-input' | 'preflight-failed' | 'github-api' | 'other', exitCode?: number): never {
  out.result({ registered: [], problems: [{ code, message }] })
  return stopWith(out, message, kind, exitCode)
}

/**
repos の持ち主。空・形の誤り・持ち主の違いは invalid-repos で止める
*/
function ownerOf(out: AppCreateOut, repos: readonly string[]): string {
  const owners = repos.map(repository => REPOSITORY_PATTERN.exec(repository)?.groups?.['owner'])
  const [first] = owners
  const isValid = first !== undefined && owners.every(owner => owner?.toLowerCase() === first.toLowerCase())
  if (isValid) return first
  const given = repos.length === 0 ? 'none were given' : `got ${repos.join(', ')}`
  return stopWithProblem(out, 'invalid-repos', `nothing was created: repos must be one or more repositories in the form owner/repo, all with the same owner (${given}); ${again()} with repositories of the same owner`, 'invalid-input', USAGE_EXIT_CODE)
}

function createPageUrl(ownerType: AppCreateInput['owner_type'], owner: string): string {
  return ownerType === 'organization' ? `https://github.com/organizations/${owner}/settings/apps/new` : 'https://github.com/settings/apps/new'
}

function appSettingsUrl(ownerType: AppCreateInput['owner_type'], owner: string, slug?: string): string {
  const base = ownerType === 'organization' ? `https://github.com/organizations/${owner}/settings/apps` : 'https://github.com/settings/apps'
  return slug === undefined ? base : `${base}/${slug}`
}

function describeTarget(target: Readonly<RegistrationTarget>, owner: string): string {
  return target.target === 'organization' ? `the organization ${owner} for ${target.repositories.join(', ')}` : `the repository ${target.repositories.join(', ')}`
}

function describeTargets(targets: readonly RegistrationTarget[], owner: string): string {
  return targets.map(target => describeTarget(target, owner)).join('; ')
}

function pageMessage(name: string, owner: string, targets: readonly RegistrationTarget[]): string {
  return `Create the GitHub App ${name} for ${owner}. Open the page: it forwards you to GitHub. Press "Create GitHub App" there, then come back and continue (in Claude Code, "I'm done, continue"). `
    + `app_create then sets ${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME} in ${describeTargets(targets, owner)}. The page stops working after 10 minutes.`
}

function takePending(id: string): PendingCreation | undefined {
  const pending = pendingCreations.get(id)
  if (pending === undefined) return undefined
  pendingCreations.delete(id)
  clearTimeout(pendingExpiries.get(id))
  pendingExpiries.delete(id)
  return pending
}

function keepPending(id: string, pending: Readonly<PendingCreation>): void {
  const expiry = setTimeout(() => {
    void takePending(id)?.server.stop()
  }, PENDING_LIFETIME_MILLISECONDS)
  expiry.unref()
  pendingCreations.set(id, pending)
  pendingExpiries.set(id, expiry)
}

// 1 回目の呼び出し。事前の確認の後に HTTP サーバを起動し、作成画面の URL を input_required で示す。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型を変えられない
async function begin(out: AppCreateOut, input: AppCreateInput, owner: string, inputs: CommandInputs | undefined, signal: Readonly<AbortSignal> | undefined): Promise<never> {
  if (inputs?.supportsUrl !== true) {
    return stopWithProblem(out, 'elicitation-unsupported', `nothing was created: app_create shows the page that creates the App through an MCP URL elicitation, which this client does not support; ${again()} in a Claude Code session`, 'preflight-failed')
  }
  const registration: RegistrationKind = input.registration ?? (input.owner_type === 'organization' ? 'organization' : 'repository')
  const client = new GitHubClient({ token: await readGhToken(signal), diagnostics: out, signal })
  const plan = await planRegistration(client, { owner, repositories: input.repos, registration })
  if (plan.kind === 'problem') return stopWithProblem(out, plan.code, plan.message, 'preflight-failed')
  const name = input.name ?? defaultAppName(owner)
  const template = readAppManifestTemplate()
  const server = await startAppCallbackServer({ createUrl: createPageUrl(input.owner_type, owner), manifest: port => buildAppManifest(template, { owner, port, name }) })
  const id = randomBytes(16).toString('base64url')
  try {
    keepPending(id, { server, owner, ownerType: input.owner_type, targets: plan.targets })
    throw new InputRequired({ [CREATE_PAGE_KEY]: { url: server.pageUrl, message: pageMessage(name, owner, plan.targets) } }, id)
  }
  catch (error: unknown) {
    if (!(error instanceof InputRequired)) {
      takePending(id)
      await server.stop()
    }
    throw error
  }
}

// stop() の後は waitForCode が決まらないので、取り消しと競わせる
async function waitForCode(wait: () => Promise<AppCallbackOutcome>, signal: Readonly<AbortSignal> | undefined): Promise<AppCallbackOutcome> {
  if (signal === undefined) return await wait()
  if (signal.aborted) throw cancelledBy(signal)
  const cancelled = Promise.withResolvers<never>()
  const onAbort = (): void => {
    cancelled.reject(cancelledBy(signal))
  }
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    return await Promise.race([wait(), cancelled.promise])
  }
  finally {
    signal.removeEventListener('abort', onAbort)
  }
}

function stopWithTimeout(out: AppCreateOut, settingsUrl: string): never {
  return stopWithProblem(out, 'timeout', `no redirect from GitHub arrived within 10 minutes, so no keys were set: if you created the App on GitHub, delete it in ${settingsUrl}, then ${again()}`, 'other')
}

async function convert(out: AppCreateOut, client: Readonly<GitHubClient>, code: string, settingsUrl: string): Promise<ConvertedApp> {
  try {
    return await convertManifestCode(client, code)
  }
  catch (error: unknown) {
    if (!(error instanceof GitHubAPIError) && !(error instanceof TransportFailure)) throw error
    return stopWithProblem(out, 'conversion-failed', `the App was created on GitHub, but its code could not be exchanged for its keys (${error.message}), so no keys were set: delete the App in ${settingsUrl}, then ${again()}`, 'github-api')
  }
}

// 呼び直し。作成画面からのリダイレクトを待ち、一時コードを交換して鍵を登録する
async function finish(out: AppCreateOut, pending: Readonly<PendingCreation>, inputs: CommandInputs, signal: Readonly<AbortSignal> | undefined): Promise<0> {
  const answer = inputs.answer(CREATE_PAGE_KEY)
  if (answer.kind !== 'url' || answer.action !== 'accept') {
    const message = `nothing was created: the page that creates the App was not opened, or the dialog was closed; ${again()} and open the page`
    out.result({ registered: [], problems: [{ code: 'declined', message }] })
    out.error(message)
    throw new AbortedError()
  }
  const { owner, ownerType, targets } = pending
  const outcome = await waitForCode(pending.server.waitForCode, signal)
  if (outcome.kind === 'timeout') return stopWithTimeout(out, appSettingsUrl(ownerType, owner))
  if (outcome.kind === 'state-mismatch') {
    return stopWithProblem(out, 'state-mismatch', `the redirect did not carry the state that app_create sent, so its code was not exchanged and no keys were set: if you created the App on GitHub, delete it in ${appSettingsUrl(ownerType, owner)}, then ${again()}`, 'other')
  }
  const client = new GitHubClient({ token: await readGhToken(signal), diagnostics: out, signal })
  const app = await convert(out, client, outcome.code, appSettingsUrl(ownerType, owner))
  const created = { app: { slug: app.slug, html_url: app.htmlUrl }, install_url: `https://github.com/apps/${app.slug}/installations/new` }
  out.done({ verb: 'create', target: `GitHub App ${app.slug}` })
  const result = await registerKeys(client, targets, owner, { clientId: app.clientId, pem: app.pem })
  for (const entry of result.registered) out.done({ verb: 'set', target: `${CLIENT_ID_NAME} and ${PRIVATE_KEY_NAME} in ${describeTarget(entry, owner)}` })
  const registered = result.registered.map(entry => ({ ...entry, repositories: [...entry.repositories], variables: [...entry.variables], secrets: [...entry.secrets] }))
  if (result.failure !== undefined) {
    const left = targets.slice(result.registered.length)
    const message = `the App ${app.slug} was created, but setting its keys failed (${result.failure}): generate a new private key in ${appSettingsUrl(ownerType, owner, app.slug)}, `
      + `then set it as the secret ${PRIVATE_KEY_NAME} and the client ID ${app.clientId} as the variable ${CLIENT_ID_NAME} in ${describeTargets(left, owner)}`
    out.result({ ...created, registered, problems: [{ code: 'register-failed', message }] })
    return stopWith(out, message, 'partial-failure')
  }
  out.result({ ...created, registered, problems: [] })
  return 0
}

const appCreateCommand = defineTool({
  name: 'app_create',
  title: 'Create GitHub App',
  writes: { destructive: false, idempotent: false },
  description: `Create the GitHub App that the pecot workflows use, through the page that creates an App from a manifest, and set its client ID and private key as GitHub Actions variable and secret (${CLIENT_ID_NAME}, ${PRIVATE_KEY_NAME}) for repos. `
    + 'The user opens the page from a URL elicitation, presses Create GitHub App on GitHub and continues; the private key never enters the conversation. Needs a client that supports URL elicitation and a gh login that can set the secrets',
  ignoresGlobalRepo: true,
  input: APP_CREATE_INPUT,
  output: APP_CREATE_OUTPUT,
  run: async (input, io) => {
    const out: AppCreateOut = createOutput(false, io)
    const { inputs } = io
    if (inputs?.state === undefined) {
      const owner = ownerOf(out, input.repos)
      return await begin(out, input, owner, inputs, io.signal)
    }
    const pending = takePending(inputs.state)
    // プロセスの再起動か 10 分の経過で、HTTP サーバはもう無い
    if (pending === undefined) return stopWithTimeout(out, appSettingsUrl(input.owner_type, ownerOf(out, input.repos)))
    try {
      return await finish(out, pending, inputs, io.signal)
    }
    finally {
      await pending.server.stop()
    }
  },
})

export const APP_TOOLS: readonly ToolDefinition[] = [appCreateCommand]
