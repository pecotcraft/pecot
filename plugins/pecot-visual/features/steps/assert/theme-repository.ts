/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// テストダブルの git と、認証を要求する HTTPS のサーバが返す、テーマの git のリポジトリ
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync } from 'node:fs'
import { createServer } from 'node:https'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../tools/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { FIXTURE_THEME_NAME } from '../../../cli/tests/_helpers/theme-repository.js'
import { inWork } from './in-process-server.js'
import { layoutsNamed } from './layout-names.js'
import { create, DIRECT_CONNECTION, edit, placeRepository, projectNamed, setThemeUrl, useBuiltServer } from './slidev-project.js'
import { isSystem, respondGit } from './system-doubles.js'
import { isRecord, structuredOf } from './tool-call.js'
import { setupServer } from './visual.js'

const FIXTURE_THEME = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')
const DOUBLED_URL = 'https://git.example.com/team/theme.git'
const TAGS = ['v1.0.0', 'v1.0.1', 'v2.0.0']
export const USERNAME = 'octocat'
export const PASSWORD = 'correct-password'

function fetchOf(tag: string): string {
  return `-c advice.detachedHead=false fetch -q --depth 1 ${DOUBLED_URL} refs/tags/${tag}`
}

/**
タグの fetch が失敗する git を配置する。エラーの文は git 2.43 の出力と同じ
*/
function failFetch(world: AssertWorld, message: string): void {
  setThemeUrl(world, DOUBLED_URL)
  respondGit(world, {
    'init -q': [{}],
    ...Object.fromEntries(TAGS.map(tag => [fetchOf(tag), [{ status: 128, stderr: `fatal: ${message.replace('<tag>', () => tag)}\n` }]])),
  })
  useBuiltServer(world)
}

/**
タグごとに異なるバージョンのテーマを返す git を配置する。テーマの見本は cover と end だけ
*/
function placeTags(world: AssertWorld, tags: readonly string[], change?: (theme: string) => void): void {
  failFetch(world, 'couldn\'t find remote ref refs/tags/<tag>')
  for (const tag of tags) {
    const theme = path.join(world.runDirectory, 'theme-tags', tag)
    cpSync(FIXTURE_THEME, theme, { recursive: true })
    for (const file of ['references/section.yaml', 'layouts/section.vue']) rmSync(path.join(theme, file))
    edit(path.join(theme, 'package.json'), text => text.replace('"version": "0.0.0"', () => `"version": "${tag.slice(1)}"`))
    change?.(theme)
    respondGit(world, { [fetchOf(tag)]: [{ fetched: theme }] })
  }
  respondGit(world, { '-c advice.detachedHead=false checkout -q --detach FETCH_HEAD': [{ checksOut: true }] })
}

function themeVersionOf(world: AssertWorld, project: string): unknown {
  const manifest: unknown = JSON.parse(readFileSync(inWork(world, `${project}/node_modules/${FIXTURE_THEME_NAME}/package.json`), 'utf8'))
  return isRecord(manifest) ? manifest['version'] : undefined
}

// @system の Scenario では git のテストダブルが、ほかの Scenario では実物の git が、テーマを返す
function placeThemeTags(world: AssertWorld, tags: readonly string[], change?: (theme: string) => void): void {
  if (isSystem(world)) {
    placeTags(world, tags, change)
    return
  }
  placeRepository(world, tags, change)
  useBuiltServer(world)
}

function themeSourceOf(world: AssertWorld, tag: string): string {
  return isSystem(world) ? path.join(world.runDirectory, 'theme-tags', tag) : path.join(world.runDirectory, 'theme-src')
}

Given(/^テーマのリポジトリのタグ (v[\d.]+) に、(.+)のレイアウトの見本がある$/, function (this: AssertWorld, tag: string, names: string) {
  placeThemeTags(this, [tag])
  const references = path.join(themeSourceOf(this, tag), 'references')
  assert.deepEqual(layoutsNamed(names).filter(layout => !existsSync(path.join(references, `${layout}.yaml`))), [])
})

Given(/^テーマのリポジトリに、タグ (v[\d.]+) と (v[\d.]+) がある$/, function (this: AssertWorld, first: string, second: string) {
  placeThemeTags(this, [first, second])
})

Given(/^テーマのリポジトリに、タグ (v[\d.]+) だけがある$/, function (this: AssertWorld, tag: string) {
  placeThemeTags(this, [tag])
})

Given(/^テーマのリポジトリに、タグ (v[\d.]+) が無い$/, function (this: AssertWorld, tag: string) {
  assert.notEqual(tag, 'v1.0.0')
  placeThemeTags(this, ['v1.0.0'])
})

Given(/^タグ (v[\d.]+) のテーマに、npm のレジストリに無いパッケージへの依存がある$/, function (this: AssertWorld, tag: string) {
  placeThemeTags(this, [tag], (theme) => {
    edit(path.join(theme, 'package.json'), text => text.replace('"dependencies": {', '"dependencies": {\n    "pecot-test-package-that-does-not-exist": "1.0.0",'))
  })
})

Given(/^(1 つ目の )?Slidev のプロジェクトが、タグ (v[\d.]+) のテーマで作成されている$/, async function (this: AssertWorld, order: string | undefined, tag: string) {
  const project = projectNamed(order ?? '')
  if (!existsSync(themeSourceOf(this, tag))) placeThemeTags(this, [tag])
  await create(this, project, `git+<リポジトリの URL>#${tag}`)
  if (isSystem(this)) assert.equal(themeVersionOf(this, project), tag.slice(1))
})

Given('テーマのリポジトリに、作成の後に接続できなくなっている', function (this: AssertWorld) {
  renameSync(path.join(this.runDirectory, 'theme.git'), path.join(this.runDirectory, 'moved.git'))
})

Given('テーマのリポジトリのホストの名前を、解決できなくなっている', function (this: AssertWorld) {
  failFetch(this, `unable to access '${DOUBLED_URL}/': Could not resolve host: git.example.com`)
})

Given('テーマのリポジトリが接続を拒否する', function (this: AssertWorld) {
  failFetch(this, `unable to access '${DOUBLED_URL}/': Failed to connect to git.example.com port 443 after 1 ms: Couldn't connect to server`)
})

Given('テーマのリポジトリが認証を要求する', function (this: AssertWorld) {
  failFetch(this, 'could not read Username for \'https://git.example.com\': terminal prompts disabled')
})

/**
ユーザー名とパスワードを要求する HTTPS のサーバを起動し、サーバの URL を返す。正しい認証の情報を受信すると、ブランチの無いリポジトリとして応答する。
git は実物を使う
*/
async function startCredentialServer(world: AssertWorld): Promise<string> {
  mkdirSync(world.childCwd, { recursive: true })
  const key = path.join(world.runDirectory, 'server-key.pem')
  const certificate = path.join(world.runDirectory, 'server-certificate.pem')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', certificate], { stdio: 'pipe' })
  const expected = `Basic ${Buffer.from(`${USERNAME}:${PASSWORD}`).toString('base64')}`
  const server = createServer({ key: readFileSync(key), cert: readFileSync(certificate) }, (request, response) => {
    if (request.headers.authorization === expected) response.writeHead(200, { 'Content-Type': 'text/plain' }).end()
    else response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="theme"' }).end()
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  world.afterScenario.push(() => {
    server.closeAllConnections()
    server.close()
    return Promise.resolve()
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('HTTPS のサーバのポートを取得できませんでした')
  setupServer(world, { environment: { ...DIRECT_CONNECTION, GIT_SSL_CAINFO: certificate } })
  return `https://localhost:${String(address.port)}`
}

/**
認証情報の無い要求に 401 を返す HTTPS のサーバを、テーマのリポジトリにする。リポジトリの URL を返す
*/
export async function placeUnauthorizedRepository(world: AssertWorld): Promise<string> {
  const url = `${await startCredentialServer(world)}/team/theme.git`
  setThemeUrl(world, url)
  return url
}

/**
認証情報の無い要求に 401 を返す HTTPS のサーバの git のリポジトリを、テーマの依存にする。依存のリポジトリの URL を返す
*/
export async function placeUnauthorizedDependency(world: AssertWorld, tag: string): Promise<string> {
  const url = `${await startCredentialServer(world)}/team/dependency.git`
  placeThemeTags(world, [tag], (theme) => {
    edit(path.join(theme, 'package.json'), text => text.replace('"dependencies": {', () => `"dependencies": {\n    "pecot-test-private-dependency": "git+${url}#v1.0.0",`))
  })
  return url
}

Given('テーマのリポジトリの HTTPS のサーバが、認証情報の無い要求に 401 を返す', async function (this: AssertWorld) {
  await placeUnauthorizedRepository(this)
})

Given('利用者の環境に、そのリポジトリの git の認証情報が無い', function (this: AssertWorld) {
  const home = path.join(this.runDirectory, 'home')
  mkdirSync(home)
  useBuiltServer(this, { HOME: home, GIT_CONFIG_NOSYSTEM: '1' })
})

Then(/^((?:[12] つ目の )?)Slidev のプロジェクトのテーマのバージョンが (\d+\.\d+\.\d+) (?:に|のままに)なる$/, function (this: AssertWorld, order: string, version: string) {
  assert.equal(themeVersionOf(this, projectNamed(order)), version, JSON.stringify(structuredOf(this)))
})
