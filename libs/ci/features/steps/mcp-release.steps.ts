/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { Given, Then, When } from '@cucumber/cucumber'

import type { World } from '@cucumber/cucumber'

import { assetPath, createRepository, ghCalls, git, ORIGIN_SLUG, pluginVersion, resultOf, runCommandLine, stateOf, TOOLS_PATH } from './mcp-release-repository.ts'

const INDENT = ' '.repeat(4)
const CHANGED_FILE = `${TOOLS_PATH}/cli/docs/mcp-dist-README.md`

function packageName(world: World): string {
  return `pecot-tools-mcp-${pluginVersion(world)}.tgz`
}

// 出力の「tgz の中身」の見出しの後に、4 個の空白で字下げして並ぶファイルのパス
function listedFiles(world: World): readonly string[] {
  const lines = resultOf(world).output.split('\n')
  const start = lines.findIndex(line => line.startsWith('==> tgz の中身'))
  assert.notEqual(start, -1, resultOf(world).output)
  const files: string[] = []
  const listed = lines.slice(start + 1)
  for (const line of listed) {
    if (!line.startsWith(INDENT)) break
    files.push(line.trim())
  }
  return files
}

function assertNothingPublished(world: World): void {
  const calls = ghCalls(world)
  assert.deepEqual(calls.filter(call => call.startsWith('release upload') || call.startsWith('workflow run')), [], calls.join('\n'))
}

Given(/^pecot-tools の版が、([\d.]+) になっている$/, function (this: World, version: string) {
  createRepository(this, version)
})

Given(/^pecot-tools の版が ([\d.]+) で、HEAD にタグ `([^`]+)` がない$/, function (this: World, version: string, tag: string) {
  createRepository(this, version)
  assert.equal(git(this, 'tag', '--list', tag).trim(), '')
})

Given('HEAD に pecot-tools のリリースのタグがない', function (this: World) {
  createRepository(this, undefined)
  assert.equal(git(this, 'tag', '--points-at', 'HEAD').trim(), '')
})

Given(/^HEAD に、タグ `([^`]+)` と、そのタグの Release がある$/, function (this: World, tag: string) {
  git(this, 'tag', tag, 'HEAD')
})

Given(/^HEAD に、タグ `([^`]+)` があり、そのタグの Release がない$/, function (this: World, tag: string) {
  git(this, 'tag', tag, 'HEAD')
  stateOf(this).isReleaseMissing = true
})

Given(/^HEAD に、タグ `([^`]+)` がある$/, function (this: World, tag: string) {
  git(this, 'tag', tag, 'HEAD')
})

Given(/^`plugins\/pecot-tools` に、コミットしていない変更がある$/, function (this: World) {
  appendFileSync(path.join(stateOf(this).repository, CHANGED_FILE), '\nコミットしていない変更\n')
})

Given(/^そのタグの Release に、`([^`]+)` が添付されている$/, function (this: World, name: string) {
  const state = stateOf(this)
  state.attachedBefore = Buffer.from('前の実行で添付したファイル')
  writeFileSync(assetPath(this, name), state.attachedBefore)
})

When(/^`(?:release|publish-npm)\.yml` が `bash plugins\/pecot-tools\/cli\/bin\/publish-mcp-dist\.sh(?: --dry-run)?` を実行する$/, function (this: World, commandLine: string) {
  const result = runCommandLine(this, commandLine)
  stateOf(this).result = result
  this.attach(result.output, 'text/plain')
})

Then(/^Release に `([^`]+)` が添付される$/, function (this: World, name: string) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  const upload = ghCalls(this).find(call => call.startsWith('release upload'))
  const [tag, file, ...options] = (upload ?? '').split(' ').slice(2)
  assert.equal(tag, `pecot-tools-v${pluginVersion(this)}`)
  assert.ok(file !== undefined && path.isAbsolute(file) && path.basename(file) === name, upload)
  assert.deepEqual(options, ['--clobber', '-R', ORIGIN_SLUG])
  const files = execFileSync('tar', ['-tzf', assetPath(this, name)], { encoding: 'utf8' }).split('\n')
  assert.ok(files.includes('package/package.json'), files.join('\n'))
})

Then(/^タグ `([^`]+)` を指定して、`publish-npm\.yml` が起動される$/, function (this: World, tag: string) {
  const calls = ghCalls(this)
  assert.deepEqual(calls.map(call => call.split(' ').slice(0, 2).join(' ')), ['release view', 'release upload', 'workflow run'], calls.join('\n'))
  assert.equal(calls[0], `release view ${tag} -R ${ORIGIN_SLUG}`)
  assert.equal(calls[2], `workflow run publish-npm.yml -f tag=${tag} --ref ${tag} -R ${ORIGIN_SLUG}`)
})

Then(/^終了コードが (\d+) になる$/, function (this: World, status: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
})

Then(/^Release に npm パッケージが添付されず、`publish-npm\.yml` も起動されない$/, function (this: World) {
  assertNothingPublished(this)
})

Then(/^終了コードが (\d+) になり、`gh release view` のエラーの出力が表示される$/, function (this: World, status: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
  // gh のテストダブルが標準エラーに出力する文
  assert.match(resultOf(this).output, /ERROR: Release \S+ を確認できません: release not found/)
})

Then('npm パッケージのファイル名と、中身のファイルの一覧が表示される', function (this: World) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  assert.ok(resultOf(this).output.includes(`==> tgz: ${packageName(this)}\n`), resultOf(this).output)
  const files = listedFiles(this)
  for (const file of ['package.json', 'cli/dist/main.js', 'npm-shrinkwrap.json', 'LICENSE']) assert.ok(files.includes(file), files.join('\n'))
})

Then(/^`gh release upload` と `gh workflow run publish-npm\.yml` のコマンドが表示される$/, function (this: World) {
  const tag = `pecot-tools-v${pluginVersion(this)}`
  const { output } = resultOf(this)
  assert.ok(output.includes(`    gh release upload ${tag} ${packageName(this)} --clobber -R ${ORIGIN_SLUG}\n`), output)
  assert.ok(output.includes(`    gh workflow run publish-npm.yml -f tag=${tag} --ref ${tag} -R ${ORIGIN_SLUG}\n`), output)
})

Then(/^終了コードが (\d+) になり、変更したファイルのパスが表示される$/, function (this: World, status: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
  assert.ok(resultOf(this).output.includes(` M ${CHANGED_FILE}\n`), resultOf(this).output)
})

Then(/^終了コードが (\d+) になり、Release の `([^`]+)` が置き換えられる$/, function (this: World, status: string, name: string) {
  assert.equal(resultOf(this).status, Number(status), resultOf(this).output)
  const { attachedBefore } = stateOf(this)
  assert.ok(attachedBefore !== undefined && existsSync(assetPath(this, name)))
  assert.notDeepEqual(readFileSync(assetPath(this, name)), attachedBefore)
  const files = execFileSync('tar', ['-tzf', assetPath(this, name)], { encoding: 'utf8' }).split('\n')
  assert.ok(files.includes('package/package.json'), files.join('\n'))
})

Then(/^中身の一覧に、`cli\/src\/` のファイルと、拡張子が `\.map`・`\.pem` のファイルがない$/, function (this: World) {
  assert.equal(resultOf(this).status, 0, resultOf(this).output)
  const files = listedFiles(this)
  assert.ok(files.includes('cli/dist/main.js'), files.join('\n'))
  assert.deepEqual(files.filter(file => file.startsWith('cli/src/') || /\.(?:map|pem)$/.test(file)), [])
})
