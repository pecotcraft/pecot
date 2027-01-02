/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World・Buffer の型は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario が作成した一時ディレクトリの中と、このリポの決まった場所 */
// pr_attachment_create を呼び出す PR と作業リポ。GitHub はテストダブルに替え、起動された github-ops は、build した action を実行する
import { execFile, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import type { World } from '@cucumber/cucumber'
import { z } from 'zod'

import { getEnvironmentVariableName } from '../../../../../libs/workflow-core/src/infra/github/auth.js'
import { installFakeExecutable, shellQuote } from '../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { startFakeGithub } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import type { FakeGithub, RecordedRequest, ResponseRule, ResponseSpec } from '../../../../../libs/workflow-core/tests/_helpers/fake-github/server.js'
import { baseEnvironment } from '../../../cli/tests/parity/setup.js'
import type { Sandbox } from '../../../cli/tests/parity/setup.js'

import { sandboxOf, stateOf, temporaryDirectory } from './common-tools-world.js'
import { doublesOf, hasDoubles, respondToPush } from './doubles.js'

const REPOSITORY = '/repos/acme/demo'
const WORKFLOW_FILE = '.github/workflows/pecot-github-ops.yml'
const WORKFLOW = `${REPOSITORY}/actions/workflows/pecot-github-ops.yml`
const ROOT = path.resolve(import.meta.dirname, '../../../../..')
const CURRENT_WORKFLOW = path.join(ROOT, 'packages/pecot-actions/workflows/pecot-github-ops.yml')
const GITHUB_OPS = path.join(ROOT, 'packages/pecot-actions/github-ops/dist/index.mjs')
const GH = path.resolve(import.meta.dirname, '../doubles/gh-attach.mjs')
const OPERATION = '          - pr-attach\n'
/**
実行の状態の取得の要求のパス
*/
export const RUN = `${REPOSITORY}/actions/runs/5`
const RUN_URL = 'https://github.com/acme/demo/actions/runs/5'
const COMPLETED_RUN = { id: 5, status: 'completed', html_url: RUN_URL }
const NUMBER = 21
const MAX_BUFFER = 64 * 1024 * 1024
const PREFIXES = ['pecot-attach/', 'pecot-render/']
const DISPATCH = z.looseObject({ inputs: z.looseObject({ operation: z.string(), request_id: z.string(), params: z.string() }) })

/**
Scenario が GitHub に作成したリポ。token は、そのリポだけに書ける
*/
export interface NewRepository {
  readonly fullName: string
  readonly token: string
}

export interface AttachmentSetup {
  /**
  PR の本文。PR が無ければ undefined
  */
  body: string | undefined
  workflow: 'current' | 'old' | 'missing'
  /**
  gh のテストダブルの応答の種類。unregistered は、PAT が登録されていない状態
  */
  upload: 'ok' | 'expired' | 'forbidden' | 'unregistered' | `${string}.png`
  rejectsDispatch: boolean
  /**
  ワークフローを実行した後に、起動の要求へ 502 のエラーを返すか
  */
  failsAfterDispatch: boolean
  /**
  実行の状態の read 回目の取得の応答。undefined を返すと、完了した実行を返す
  */
  runAnswer: ((read: number) => ResponseSpec | undefined) | undefined
}

/**
Given が決めた、画像を添付する PR の状態
*/
export interface Attachments extends AttachmentSetup {
  /**
  本文と PR の有無を、Given で決めたか。決めていなければ、添付する画像の参照がある PR を用意する
  */
  isPrepared: boolean
  /**
  PR が 1 件も無いリポか、ワークフローの無いリポ。無ければ、テスト環境のリポを使う
  */
  repository: NewRepository | undefined
  target: AttachmentTarget | undefined
  /**
  最後の呼び出しの前の PR の本文
  */
  bodyBefore: string | undefined
}

const STATES = new WeakMap<World, Attachments>()

export function attachmentsOf(world: World): Attachments {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: Attachments = { body: undefined, workflow: 'current', upload: 'ok', rejectsDispatch: false, failsAfterDispatch: false, runAnswer: undefined, isPrepared: false, repository: undefined, target: undefined, bodyBefore: undefined }
  STATES.set(world, created)
  return created
}

/**
画像を添付する PR
*/
export interface AttachmentTarget {
  readonly reference: string
  /**
  ツールに渡す directory。省略すると、サーバのディレクトリのリポになる
  */
  readonly directory?: string
  readonly pathOf: (name: string) => string
  readonly readBody: () => string | undefined
  /**
  url が、アップロードした画像 name の URL か
  */
  readonly isUploadedUrl: (url: string, name: string) => boolean
  /**
  GitHub に送信されたファイルの名前
  */
  readonly sentFiles: () => readonly string[]
  /**
  GitHub に残っている一時的なブランチの名前
  */
  readonly branches: () => readonly string[]
  /**
  GitHub のテストダブル。GitHub の PR では無い
  */
  readonly github?: FakeGithub
}

interface Branch {
  readonly name: string
  readonly sha: string
}

// 一時的なブランチの push 先
interface Remote {
  readonly pushed: () => readonly Branch[]
  readonly filesOf: (sha: string) => ReadonlyMap<string, Buffer>
}

function linesOf(output: Buffer): readonly string[] {
  return output.toString('utf8').split('\n').filter(line => line !== '')
}

function bareRemote(sandbox: Sandbox): Remote {
  const cwd = path.join(sandbox.root, 'remotes', 'acme', 'demo.git')
  const git = (...arguments_: readonly string[]): Buffer => execFileSync('git', arguments_, { cwd, env: baseEnvironment(sandbox), maxBuffer: MAX_BUFFER })
  return {
    pushed: () => linesOf(git('for-each-ref', '--format=%(refname:lstrip=2) %(objectname)', ...PREFIXES.map(prefix => `refs/heads/${prefix}`))).map((line) => {
      const [name = '', sha = ''] = line.split(' ', 2)
      return { name, sha }
    }),
    filesOf: sha => new Map(git('ls-tree', '--name-only', '-z', sha).toString('utf8').split('\0').filter(name => name !== '').map(name => [name, git('cat-file', 'blob', `${sha}:${name}`)])),
  }
}

function doubleRemote(world: World, sandbox: Sandbox): Remote {
  const calls = (command: string): readonly string[] => doublesOf(world).git.calls().filter(call => call.arguments[0] === command).map(call => call.arguments.at(-1) ?? '')
  return {
    pushed: () => calls('push').map((refspec) => {
      const [sha = '', reference = ''] = refspec.split(':', 2)
      return { name: reference.replace(/^refs\/heads\//u, ''), sha }
    }),
    filesOf: () => new Map(calls('update-index').map(entry => entry.split(',').at(-1) ?? '').map(name => [name, readFileSync(path.join(sandbox.repositoryDirectory, name))])),
  }
}

function sha1(content: Buffer): string {
  return createHash('sha1').update(content).digest('hex')
}

interface GithubState {
  readonly world: World
  readonly setup: Readonly<AttachmentSetup>
  readonly remote: Remote
  readonly bodyFile: string
  readonly runnerTemporary: string
  readonly removed: Set<string>
  url: string
  log: string
  // pr-attach の実行の一覧。起動のたびに 1 件追加する
  readonly runs: Record<string, unknown>[]
}

function remaining(state: GithubState): readonly Branch[] {
  return state.remote.pushed().filter(({ name }) => !state.removed.has(name))
}

// pr-attach の job。build した github-ops を実行し、標準出力を job のログにする
async function runGithubOps(state: GithubState, inputs: z.output<typeof DISPATCH>['inputs']): Promise<void> {
  const { upload } = state.setup
  const bin = path.join(state.runnerTemporary, 'bin')
  const environment = {
    'PATH': `${bin}${path.delimiter}/usr/bin${path.delimiter}/bin`,
    'RUNNER_TEMP': state.runnerTemporary,
    'CLAUDE_PROJECT_DIR': state.runnerTemporary,
    'GITHUB_REPOSITORY': 'acme/demo',
    'GITHUB_SERVER_URL': 'https://github.com',
    'PECOT_GITHUB_API_URL': state.url,
    'INPUT_TOKEN': 'github-token-of-the-run',
    'INPUT_ATTACH-TOKEN': upload === 'unregistered' ? '' : 'github_pat_attach',
    'INPUT_OPERATION': inputs.operation,
    'INPUT_REQUEST-ID': inputs.request_id,
    'INPUT_PARAMS': inputs.params,
  }
  state.log = await new Promise<string>((resolve) => {
    execFile(process.execPath, [GITHUB_OPS], { env: environment, cwd: state.runnerTemporary }, (_error, stdout, stderr) => {
      resolve(`${stdout}${stderr}`)
    })
  })
  state.world.attach(state.log, { mediaType: 'text/plain', fileName: 'github-ops の job のログ' })
}

function treeOf(state: GithubState, sha: string): ResponseSpec {
  const tree = [...state.remote.filesOf(sha)].map(([name, content]) => ({ path: name, type: 'blob', mode: '100644', sha: sha1(content) }))
  return { status: 200, body: { sha, tree, truncated: false } }
}

function blobOf(state: GithubState, sha: string): ResponseSpec {
  const content = state.remote.pushed().flatMap(branch => Array.from(state.remote.filesOf(branch.sha), ([, content]) => content)).find(candidate => sha1(candidate) === sha)
  return content === undefined ? { status: 404, body: { message: 'Not Found' } } : { status: 200, body: { sha, encoding: 'base64', content: content.toString('base64') } }
}

// 名前が呼び出しごとに変わるブランチ・commit・blob への要求
function gitData(state: GithubState, requests: readonly RecordedRequest[]): ResponseSpec {
  const request = requests.at(-1)
  if (request?.type !== 'rest') throw new Error('REST の要求ではありません')
  const [, kind, value = ''] = /^\/repos\/acme\/demo\/git\/(trees|blobs|refs\/heads)\/(.+)$/u.exec(request.path) ?? []
  if (kind === 'trees' && request.method === 'GET') return treeOf(state, value)
  if (kind === 'blobs' && request.method === 'GET') return blobOf(state, value)
  if (kind === 'refs/heads' && request.method === 'DELETE') {
    state.removed.add(value)
    return { status: 204 }
  }
  throw new Error(`応答の無い要求です: ${request.method} ${request.path}`)
}

function get(path_: string, respond: ResponseRule['respond']): ResponseRule {
  return { match: { method: 'GET', path: path_ }, respond, times: 1000 }
}

const NOT_FOUND: ResponseSpec = { status: 404, body: { message: 'Not Found' } }

function workflowFile({ workflow }: Readonly<AttachmentSetup>): ResponseSpec {
  if (workflow === 'missing') return NOT_FOUND
  const current = readFileSync(CURRENT_WORKFLOW, 'utf8')
  if (!current.includes(OPERATION)) throw new Error(`${CURRENT_WORKFLOW} の operation の選択肢に pr-attach がありません`)
  const content = workflow === 'old' ? current.replace(OPERATION, '') : current
  return { status: 200, body: { type: 'file', encoding: 'base64', content: Buffer.from(content).toString('base64') } }
}

// 起動の応答は、github-ops の実行の完了の後に返す。ツールが完了を待つ間隔（5 秒）を待たずに、結果を読み取る
async function dispatch(state: GithubState, requests: readonly RecordedRequest[]): Promise<ResponseSpec> {
  const request = requests.at(-1)
  const { inputs } = DISPATCH.parse(request?.type === 'rest' ? request.body : undefined)
  if (state.setup.workflow === 'missing') return NOT_FOUND
  if (state.setup.workflow === 'old') return { status: 422, body: { message: `Provided value '${inputs.operation}' for input 'operation' not in the list of allowed values` } }
  if (state.setup.rejectsDispatch) return { status: 403, body: { message: 'Resource not accessible by integration' } }
  state.runs.push({ ...COMPLETED_RUN, name: `pecot github-ops ${inputs.operation} ${inputs.request_id}`, created_at: new Date().toISOString() })
  await runGithubOps(state, inputs)
  return state.setup.failsAfterDispatch ? { status: 502, body: { message: 'Server Error' } } : { status: 200, body: { workflow_run_id: 5, html_url: RUN_URL } }
}

function runAnswerOf({ setup }: GithubState, requests: readonly RecordedRequest[]): ResponseSpec {
  const reads = requests.filter(request => request.type === 'rest' && request.path === RUN)
  return setup.runAnswer?.(reads.length) ?? { status: 200, body: COMPLETED_RUN }
}

function rulesOf(state: GithubState): readonly ResponseRule[] {
  const readBody = (): ResponseSpec => existsSync(state.bodyFile) ? { status: 200, body: { number: NUMBER, state: 'open', body: readFileSync(state.bodyFile, 'utf8') } } : NOT_FOUND
  return [
    get(REPOSITORY, { status: 200, body: { full_name: 'acme/demo', default_branch: 'main' } }),
    get(`${REPOSITORY}/pulls/${String(NUMBER)}`, readBody),
    get(`${REPOSITORY}/contents/${WORKFLOW_FILE}`, () => workflowFile(state.setup)),
    { match: { method: 'POST', path: `${WORKFLOW}/dispatches` }, respond: async requests => await dispatch(state, requests), times: 3 },
    get(`${WORKFLOW}/runs`, () => ({ status: 200, body: { workflow_runs: state.runs } })),
    get(RUN, requests => runAnswerOf(state, requests)),
    get(`${RUN}/jobs`, { status: 200, body: { jobs: [{ id: 9, conclusion: 'success' }] } }),
    get(`${REPOSITORY}/actions/jobs/9/logs`, () => ({ status: 200, text: state.log })),
    ...PREFIXES.map(prefix => get(`${REPOSITORY}/git/matching-refs/heads/${prefix}`, () => ({ status: 200, body: remaining(state).filter(({ name }) => name.startsWith(prefix)).map(({ name, sha }) => ({ ref: `refs/heads/${name}`, object: { sha, type: 'commit' } })) }))),
    { match: {}, respond: requests => gitData(state, requests), times: 1000 },
  ]
}

// 同じプロセスのサーバに、作業リポと同じ環境変数を読み取らせる
function useEnvironment(world: World, environment: Readonly<Record<string, string>>): void {
  const names = Object.keys(environment)
  const saved = new Map<string, unknown>(names.map(name => [name, Reflect.get(process.env, name)]))
  Object.assign(process.env, environment)
  stateOf(world).closers.push(() => {
    for (const [name, value] of saved) {
      if (value === undefined) Reflect.deleteProperty(process.env, name)
      else Reflect.set(process.env, name, value)
    }
  })
}

/**
acme/demo の clone を作成する。`@system` の Scenario では、git もテストダブルにする
*/
export function createClone(world: World): Sandbox {
  const sandbox = sandboxOf(world, 'github.com')
  stateOf(world).project = sandbox.repositoryDirectory
  return sandbox
}

/**
GitHub のテストダブルに PR を用意し、sandbox から画像を添付できるようにする
*/
export async function openTarget(world: World, sandbox: Sandbox, names: readonly string[], setup: Readonly<AttachmentSetup>): Promise<AttachmentTarget> {
  const common = stateOf(world)
  const runnerTemporary = temporaryDirectory(world)
  const bodyFile = path.join(runnerTemporary, 'body.md')
  if (setup.body !== undefined) writeFileSync(bodyFile, setup.body)
  const bin = path.join(runnerTemporary, 'bin')
  mkdirSync(bin)
  installFakeExecutable(bin, 'gh', `exec ${[process.execPath, GH, bodyFile, setup.upload].map(part => shellQuote(part)).join(' ')} "$@"\n`)
  if (hasDoubles(world)) respondToPush(world, sandbox.repositoryDirectory, 'pr-attach', names, true)
  const remote = hasDoubles(world) ? doubleRemote(world, sandbox) : bareRemote(sandbox)
  const state: GithubState = { world, setup, remote, bodyFile, runnerTemporary, removed: new Set(), url: '', log: '', runs: [] }
  const github = await startFakeGithub(rulesOf(state))
  state.url = github.url
  common.closers.push(async () => {
    await github.close()
  })
  const environment = { PECOT_GITHUB_API_URL: github.url, [getEnvironmentVariableName('github.com')]: 'ghs_faketoken' }
  if (hasDoubles(world)) {
    common.server = { cwd: sandbox.repositoryDirectory, environment: { ...baseEnvironment(sandbox), ...environment } }
  }
  else {
    const base = baseEnvironment(sandbox)
    common.server = undefined
    // 開発環境が GIT_CONFIG_COUNT で渡す url.<base>.insteadOf は、origin を一時のリポでなく GitHub に向ける
    useEnvironment(world, { ...base, GIT_CONFIG_COUNT: '0', PATH: `${sandbox.stubDir}${path.delimiter}${process.env['PATH'] ?? ''}`, ...environment })
  }
  return {
    reference: `acme/demo/${String(NUMBER)}`,
    ...common.server === undefined && { directory: sandbox.repositoryDirectory },
    pathOf: name => path.join(sandbox.repositoryDirectory, name),
    readBody: () => existsSync(bodyFile) ? readFileSync(bodyFile, 'utf8') : undefined,
    isUploadedUrl: (url, name) => url === `https://github.com/user-attachments/assets/${name}`,
    sentFiles: () => remote.pushed().flatMap(({ sha }) => Array.from(remote.filesOf(sha), ([name]) => name)),
    branches: () => remaining(state).map(({ name }) => name),
    github,
  }
}
