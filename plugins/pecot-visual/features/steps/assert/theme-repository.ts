/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- World は可変のクラスで、step が状態を書く */
// テストダブルの git と、認証を要求する HTTPS のサーバが返す、テーマの git のリポジトリ
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:https'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { AssertWorld } from '../../../../../libs/scenario-runs/src/cucumber/assert/world.js'
import { CLI_ROOT } from '../../../cli/tests/_helpers/mcp-stdio.js'
import { FIXTURE_THEME_NAME } from '../../../cli/tests/_helpers/theme-repository.js'
import { inWork } from './in-process-server.js'
import { create, DIRECT_CONNECTION, edit, setThemeUrl, useBuiltServer } from './slidev-project.js'
import { respondGit } from './system-doubles.js'
import { isRecord, structuredOf } from './tool-call.js'

const FIXTURE_THEME = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'with-declaration')
const DOUBLED_URL = 'https://git.example.com/team/theme.git'
const TAGS = ['v1.0.0', 'v1.0.1', 'v2.0.0']

const environments = new WeakMap<AssertWorld, Readonly<Record<string, string>>>()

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

Given('テーマのリポジトリのタグ `v2.0.0` に、`cover` と `end` のレイアウトの見本がある', function (this: AssertWorld) {
  placeTags(this, ['v2.0.0'])
})

Given('テーマのリポジトリに、タグ `v1.0.0` と `v2.0.0` がある', function (this: AssertWorld) {
  placeTags(this, ['v1.0.0', 'v2.0.0'])
})

Given('テーマのリポジトリに、タグ `v1.0.0` だけがある', function (this: AssertWorld) {
  placeTags(this, ['v1.0.0'])
})

Given('テーマのリポジトリのタグ `v1.0.0` のテーマに、npm のレジストリに無いパッケージへの依存がある', function (this: AssertWorld) {
  placeTags(this, ['v1.0.0'], (theme) => {
    edit(path.join(theme, 'package.json'), text => text.replace('"dependencies": {', '"dependencies": {\n    "pecot-test-package-that-does-not-exist": "1.0.0",'))
  })
})

Given(/^(?:Slidev のプロジェクト )?`(\/work\/[^`]+)` は `(v[^`]+)` のテーマで作成されている$/, async function (this: AssertWorld, directory: string, tag: string) {
  if (!existsSync(path.join(this.runDirectory, 'theme-tags', tag))) placeTags(this, [tag])
  await create(this, directory, `git+<リポジトリの URL>#${tag}`)
  assert.equal(themeVersionOf(this, directory), tag.slice(1))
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

// git は実物を使う
Given('テーマのリポジトリの HTTPS のサーバが、認証情報の無い要求に 401 を返す', async function (this: AssertWorld) {
  mkdirSync(this.childCwd, { recursive: true })
  const key = path.join(this.runDirectory, 'server-key.pem')
  const certificate = path.join(this.runDirectory, 'server-certificate.pem')
  execFileSync('openssl', ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost', '-keyout', key, '-out', certificate], { stdio: 'pipe' })
  const server = createServer({ key: readFileSync(key), cert: readFileSync(certificate) }, (_request, response) => {
    response.writeHead(401, { 'WWW-Authenticate': 'Basic realm="theme"' }).end()
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  this.afterScenario.push(() => {
    server.closeAllConnections()
    server.close()
    return Promise.resolve()
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('HTTPS のサーバのポートを取得できませんでした')
  setThemeUrl(this, `https://localhost:${String(address.port)}/team/theme.git`)
  environments.set(this, { ...DIRECT_CONNECTION, GIT_SSL_CAINFO: certificate })
})

Given('利用者の環境に、そのリポジトリの git の認証情報が無い', function (this: AssertWorld) {
  const home = path.join(this.runDirectory, 'home')
  mkdirSync(home)
  useBuiltServer(this, { ...environments.get(this), HOME: home, GIT_CONFIG_NOSYSTEM: '1' })
})

Then(/^`(\/work\/[^`]+)\/node_modules` のテーマのバージョンが (\d+\.\d+\.\d+) (?:に|のままに)なる$/, function (this: AssertWorld, project: string, version: string) {
  assert.equal(themeVersionOf(this, project), version, JSON.stringify(structuredOf(this)))
})

Then('結果の `theme` の `spec` が `git+<リポジトリの URL>#v2.0.0` になる', function (this: AssertWorld) {
  const { theme } = structuredOf(this)
  assert.equal(isRecord(theme) ? theme['spec'] : undefined, `git+${DOUBLED_URL}#v2.0.0`)
})
