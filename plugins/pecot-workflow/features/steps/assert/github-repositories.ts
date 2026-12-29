// 実物の GitHub のリポジトリと、その clone を用意する step
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は mutable */
/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import { execFileSync } from 'node:child_process'
import { randomInt } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { Given, type World } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { organizationToken, sandboxTokenSource } from '../../../../../libs/scenario-runs/src/infra/sandbox-token.js'

import { stateOf, temporaryDirectory } from './common-tools-world.js'
import { temporaryRepository } from './github-relay.js'

const OWNER = 'pecotcraft'
const WORKFLOW = '.github/workflows/pecot-github-ops.yml'
const CURRENT_WORKFLOW = path.resolve(import.meta.dirname, '../../../../../actions/workflows/pecot-github-ops.yml')
const OPERATION = '          - markdown-render\n'
// 「# テスト」の Shift_JIS のバイト列
const SHIFT_JIS = Buffer.from('23208365835883670a', 'hex')
const INSTALLATION_ATTEMPTS = 30
const REGISTRATION_ATTEMPTS = 30
const TWO_SECONDS = 2000
const FIVE_MINUTES = 5 * 60_000

function gh(token: string, arguments_: readonly string[]): string {
  return execFileSync('gh', ['api', ...arguments_], { env: { ...process.env, GH_TOKEN: token }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
}

function definedEnvironment(token?: string): Record<string, string> {
  const values: NodeJS.ProcessEnv = { ...process.env, NODE_USE_ENV_PROXY: '1', ...token !== undefined && { GH_TOKEN: token } }
  return Object.fromEntries(Object.entries(values).flatMap(([name, value]) => value === undefined ? [] : [[name, value]]))
}

function useClone(world: World, directory: string, token?: string): void {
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

// GitHub が、作成したリポを App の対象に加えるまで、App の installation は 404 になる
async function repositoryToken(source: () => string | undefined): Promise<string> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return source() ?? ''
    }
    catch (error) {
      if (attempt === INSTALLATION_ATTEMPTS || !String(error).includes('HTTP 404')) throw error
    }
    await sleep(TWO_SECONDS)
  }
}

// README だけがあるリポを作成し、そのリポだけに書けるトークンで clone する
async function createRepository(world: World): Promise<{ readonly fullName: string, readonly token: string }> {
  const key = { clientId: process.env['PECOT_CI_SANDBOX_WRITER_APP_CLIENT_ID'] ?? '', privateKey: process.env['PECOT_CI_SANDBOX_WRITER_APP_PRIVATE_KEY'] ?? '' }
  if (key.clientId === '' || key.privateKey === '') throw new Error('App pecot-ci-sandbox-writer の鍵がありません')
  const repositoryName = newRepositoryName()
  const fullName = `${OWNER}/${repositoryName}`
  const creator = organizationToken(key, { administration: 'write', contents: 'write' })
  gh(creator, ['-X', 'POST', `orgs/${OWNER}/repos`, '-f', `name=${repositoryName}`, '-f', 'visibility=public', '-F', 'auto_init=true'])
  stateOf(world).closers.push(() => {
    gh(creator, ['-X', 'DELETE', `repos/${fullName}`])
  })
  const token = await repositoryToken(sandboxTokenSource(key, { repositoryName }))
  const directory = path.join(temporaryDirectory(world), 'clone')
  const environment = definedEnvironment(token)
  const helper = 'credential.https://github.com.helper=!gh auth git-credential'
  execFileSync('git', ['clone', '--quiet', '--config', helper, '--config', 'user.name=pecot-ci', '--config', 'user.email=pecot-ci@users.noreply.github.com', `https://github.com/${fullName}.git`, directory], { env: environment, stdio: 'pipe' })
  useClone(world, directory, token)
  return { fullName, token }
}

Given('リポジトリに、文字コードが Shift_JIS の `report.md` がある', function (this: AssertWorld) {
  writeFileSync(path.join(this.childCwd, 'report.md'), SHIFT_JIS)
  useClone(this, this.childCwd)
})

Given('GitHub のリポジトリの既定のブランチに、`pecot-github-ops.yml` が無い', { timeout: FIVE_MINUTES }, async function (this: World) {
  await createRepository(this)
})

Given('GitHub のリポジトリの `pecot-github-ops.yml` が、`operation` の選択肢に `markdown-render` の無い古い内容になっている', { timeout: FIVE_MINUTES }, async function (this: World) {
  const { fullName, token } = await createRepository(this)
  const current = readFileSync(CURRENT_WORKFLOW, 'utf8')
  if (!current.includes(OPERATION)) throw new Error(`${WORKFLOW} の operation の選択肢に markdown-render がありません`)
  const content = Buffer.from(current.replace(OPERATION, '')).toString('base64')
  gh(token, ['-X', 'PUT', `repos/${fullName}/contents/${WORKFLOW}`, '-f', 'message=chore: add an old workflow', '-f', `content=${content}`])
  // GitHub がワークフローを登録するまで、起動は 404 になる
  for (let attempt = 0; attempt < REGISTRATION_ATTEMPTS; attempt += 1) {
    const paths = gh(token, [`repos/${fullName}/actions/workflows`, '--jq', '.workflows[] | select(.state == "active") | .path'])
    if (paths.split('\n').includes(WORKFLOW)) return
    await sleep(TWO_SECONDS)
  }
  throw new Error(`GitHub が ${WORKFLOW} を登録しません`)
})

Given('そのリポジトリの clone に、Markdown のファイル `report.md` がある', function (this: World) {
  writeFileSync(path.join(cloneDirectory(this), 'report.md'), '# 報告\n')
})
