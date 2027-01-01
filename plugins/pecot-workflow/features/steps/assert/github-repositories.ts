// 実物の GitHub のリポジトリと、その clone を用意する step
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, type World } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/repo/scenario-runs/src/cucumber/assert/world.js'
import { retryGitRemote } from '../../../../../libs/repo/scenario-runs/src/infra/git-remote.js'
import { githubRequests, type GithubRequests } from '../../../../../libs/repo/scenario-runs/src/infra/github-requests.js'
import { organizationToken, sandboxTokenSource } from '../../../../../libs/repo/scenario-runs/src/infra/sandbox-token.js'

import { attachmentsOf } from './attachment-target.js'
import type { NewRepository } from './attachment-target.js'
import { stateOf, temporaryDirectory } from './common-tools-world.js'
import { temporaryRepository } from './github-relay.js'

const OWNER = 'pecotcraft'
const WORKFLOW = '.github/workflows/pecot-github-ops.yml'
const CURRENT_WORKFLOW = path.resolve(import.meta.dirname, '../../../../../actions/workflows/pecot-github-ops.yml')
const OPERATION = '          - markdown-render\n'
// 「# テスト」の Shift_JIS のバイト列
const SHIFT_JIS = Buffer.from('23208365835883670a', 'hex')
const REGISTRATION_ATTEMPTS = 30
const TWO_SECONDS = 2000
const FIVE_MINUTES = 5 * 60_000

/**
token で GitHub に要求を送信する
*/
export function requestsWith(token: string): GithubRequests {
  return githubRequests({ environment: () => ({ ...process.env, GH_TOKEN: token }) })
}

function definedEnvironment(token?: string): Record<string, string> {
  const values: NodeJS.ProcessEnv = { ...process.env, NODE_USE_ENV_PROXY: '1', ...token !== undefined && { GH_TOKEN: token } }
  return Object.fromEntries(Object.entries(values).flatMap(([name, value]) => value === undefined ? [] : [[name, value]]))
}

/**
clone で動く子プロセスのサーバを使う
*/
export function useClone(world: World, directory: string, token?: string): void {
  stateOf(world).server = { cwd: directory, environment: definedEnvironment(token) }
}

function cloneDirectory(world: World): string {
  const { server } = stateOf(world)
  if (server === undefined) throw new Error('GitHub のリポジトリを用意する step が実行されていません')
  return server.cwd
}

// 終了した run のリポとして CI が削除できるよう、名前の run と attempt は、CI が作成したリポと同じにする
function newRepositoryName(): string {
  const [, prefix = ''] = /^pecotcraft\/(pecot-ci-tmp-\d+-\d+-)\d+$/u.exec(temporaryRepository()) ?? []
  if (prefix === '') throw new Error(`CI の run が作成したリポの名前ではありません: ${temporaryRepository()}`)
  return `${prefix}${String(randomInt(1000, 1_000_000_000))}`
}

/**
README だけがあるリポを作成し、そのリポだけに書けるトークンで clone する
*/
export function createRepository(world: World): NewRepository {
  const key = { clientId: process.env['PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID'] ?? '', privateKey: process.env['PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY'] ?? '' }
  if (key.clientId === '' || key.privateKey === '') throw new Error('App pecot-ci-sandbox-writer の鍵がありません')
  const repositoryName = newRepositoryName()
  const fullName = `${OWNER}/${repositoryName}`
  const creator = requestsWith(organizationToken(key))
  creator.send(`orgs/${OWNER}/repos`, 'POST', { name: repositoryName, visibility: 'public', auto_init: true })
  stateOf(world).closers.push(() => {
    creator.send(`repos/${fullName}`, 'DELETE')
  })
  const token = sandboxTokenSource(key, { repositoryName })() ?? ''
  const directory = path.join(temporaryDirectory(world), 'clone')
  const environment = definedEnvironment(token)
  const helper = 'credential.https://github.com.helper=!gh auth git-credential'
  retryGitRemote(() => execFileSync('git', ['clone', '--quiet', '--config', helper, '--config', 'user.name=pecot-ci', '--config', 'user.email=pecot-ci@users.noreply.github.com', `https://github.com/${fullName}.git`, directory], { env: environment, stdio: 'pipe' }))
  useClone(world, directory, token)
  return { fullName, token }
}

Given('リポジトリに、文字コードが Shift_JIS の `report.md` がある', function (this: AssertWorld) {
  writeFileSync(path.join(this.childCwd, 'report.md'), SHIFT_JIS)
  useClone(this, this.childCwd)
})

// `@github` でない Scenario では、GitHub のテストダブルを使う
Given('GitHub のリポジトリの既定のブランチに、`pecot-github-ops.yml` が無い', { timeout: FIVE_MINUTES }, function (this: AssertWorld) {
  if (this.sandbox === undefined) attachmentsOf(this).workflow = 'missing'
  else attachmentsOf(this).repository = createRepository(this)
})

Given('GitHub のリポジトリの `pecot-github-ops.yml` が、Markdown の変換に対応していない古い内容になっている', { timeout: FIVE_MINUTES }, async function (this: World) {
  const { fullName, token } = createRepository(this)
  const current = readFileSync(CURRENT_WORKFLOW, 'utf8')
  if (!current.includes(OPERATION)) throw new Error(`${WORKFLOW} の operation の選択肢に markdown-render がありません`)
  const content = Buffer.from(current.replace(OPERATION, '')).toString('base64')
  const requests = requestsWith(token)
  requests.send(`repos/${fullName}/contents/${WORKFLOW}`, 'PUT', { message: 'chore: add an old workflow', content })
  // GitHub がワークフローを登録するまで、起動は 404 になる
  for (let attempt = 0; attempt < REGISTRATION_ATTEMPTS; attempt += 1) {
    const paths = requests.gh(['api', `repos/${fullName}/actions/workflows`, '--jq', '.workflows[] | select(.state == "active") | .path']).toString('utf8')
    if (paths.split('\n').includes(WORKFLOW)) return
    await sleep(TWO_SECONDS)
  }
  throw new Error(`GitHub が ${WORKFLOW} を登録しません`)
})

Given('そのリポジトリの clone に、`report.md` がある', function (this: World) {
  writeFileSync(path.join(cloneDirectory(this), 'report.md'), '# 報告\n')
})
