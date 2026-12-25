/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import type { JaWritingWorld, Report } from './world.ts'

const BUILDER = path.resolve(import.meta.dirname, '../../src/resources/heading-terms.mjs')
// ガイドの本文の代わり。ガイドの PDF は IPA のサイトにあり、テストでは取得しない
const GUIDE = path.resolve(import.meta.dirname, '../fixtures/guide.txt')
// textlint は、リポのルートの .textlintrc.json を読む
const REPOSITORY = path.resolve(import.meta.dirname, '../../../..')
const RULE = '@pecot/ja-writing/heading-terms'
const SETUP = 'bash libs/ja-writing/bin/setup-resources.sh'
// 辞書と一覧の、報告の文での呼び名と、導入のコマンドに渡す名前
const INSTALLED = [['KNP', 'knp'], ['Japanese WordNet', 'wordnet'], ['The reference list for item names', 'heading-terms']] satisfies readonly (readonly [string, string])[]

// 項目名の一覧と本文の一覧を、ガイドの本文の代わりのファイルから、資源の導入先に作成する
function buildTerms(directory: string, cache: string): void {
  const sha256 = createHash('sha256').update(readFileSync(GUIDE)).digest('hex')
  const sources = { sources: [{ name: 'guide', files: [{ url: pathToFileURL(GUIDE).href, sha256 }], license: 'test' }] }
  const sourcesFile = path.join(directory, 'sources.json')
  writeFileSync(sourcesFile, JSON.stringify(sources))
  const out = path.join(cache, 'pecot', 'ja-writing', 'heading-terms')
  const run = spawnSync(process.execPath, [BUILDER, sourcesFile, path.join(directory, 'work'), out], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  writeFileSync(path.join(out, '.version'), 'test\n')
}

function isReport(value: unknown): value is Report {
  return typeof value === 'object' && value !== null && 'ruleId' in value && typeof value.ruleId === 'string'
    && 'message' in value && typeof value.message === 'string'
}

// textlint の JSON の出力から、報告を取り出す
function parseReports(stdout: string): readonly Report[] {
  const results: unknown = JSON.parse(stdout)
  assert.ok(Array.isArray(results), stdout)
  return results.flatMap((result: unknown) => {
    assert.ok(typeof result === 'object' && result !== null && 'messages' in result && Array.isArray(result.messages), stdout)
    return result.messages.filter(message => isReport(message))
  })
}

Given('文書に、見出しの「取消処理」と「帳票」がある', function (this: JaWritingWorld) {
  this.document = path.join(this.directory, 'document.md')
  writeFileSync(this.document, '# 取消処理\n\n本文です。\n\n## 帳票\n\n本文です。\n')
})

When('利用者が次のコマンドを実行する', function (this: JaWritingWorld, command: string) {
  const cache = this.cache
  if (this.installTerms) buildTerms(this.directory, cache)
  const [program, ...rest] = command.trim().split(' ')
  assert.ok(program !== undefined, command)
  const commandArguments = [...rest.map(argument => (argument === '<文書>' ? this.document : argument)), '--format', 'json']
  const run = spawnSync(program, commandArguments, { cwd: REPOSITORY, encoding: 'utf8', env: { ...process.env, XDG_CACHE_HOME: cache } })
  assert.ok(run.status === 0 || run.status === 1, run.stderr)
  this.reports = parseReports(run.stdout)
})

Then('heading-terms の報告が無い', function (this: JaWritingWorld) {
  assert.deepEqual(this.reports.filter(report => report.ruleId === RULE), [])
})

Given('辞書と一覧が 1 つも導入されていない', function (this: JaWritingWorld) {
  this.installTerms = false
})

Given('文書に、見出しと、動詞を含む文がある', function (this: JaWritingWorld) {
  this.document = path.join(this.directory, 'document.md')
  writeFileSync(this.document, '# 取消処理\n\n利用者がファイルを開く。\n')
})

Then('KNP・日本語 WordNet・一覧のそれぞれが導入されていないことが報告される', function (this: JaWritingWorld) {
  const messages = this.reports.map(report => report.message)
  const missing = INSTALLED.filter(([label]) => messages.every(message => !message.startsWith(`${label} is not installed`)))
  assert.deepEqual(missing, [], messages.join('\n'))
})

Then('それぞれの `bash libs\\/ja-writing\\/bin\\/setup-resources.sh <名前>` の形のコマンドが報告される', function (this: JaWritingWorld) {
  const messages = this.reports.map(report => report.message)
  const missing = INSTALLED.filter(([, name]) => messages.every(message => !message.includes(`\`${SETUP} ${name}\``)))
  assert.deepEqual(missing, [], messages.join('\n'))
})
