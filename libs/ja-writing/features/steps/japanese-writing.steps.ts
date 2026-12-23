/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { After, Given, Then, When, World, setWorldConstructor } from '@cucumber/cucumber'
import type { TextlintMessage } from '@textlint/types'
import { createTestLinter, createTextlintKernelDescriptor } from 'textlint-tester/lib/src/textlint-tester.js'

import { createRule } from '../../src/rules/heading-terms/rule.ts'
import { openTerms } from '../../src/rules/heading-terms/terms.ts'

const BUILDER = path.resolve(import.meta.dirname, '../../src/resources/heading-terms.mjs')
// ガイドの本文の代わり。ガイドの PDF は IPA のサイトにあり、テストでは取得しない
const GUIDE = path.resolve(import.meta.dirname, '../fixtures/guide.txt')

class JapaneseWritingWorld extends World {
  directory = ''
  document = ''
  messages: readonly TextlintMessage[] = []
}

setWorldConstructor(JapaneseWritingWorld)

After(function (this: JapaneseWritingWorld) {
  if (this.directory !== '') rmSync(this.directory, { recursive: true, force: true })
})

// 項目名の一覧と本文の一覧を、ガイドの本文の代わりのファイルから作成する
function buildTerms(directory: string): string {
  const sha256 = createHash('sha256').update(readFileSync(GUIDE)).digest('hex')
  const sources = { sources: [{ name: 'guide', files: [{ url: pathToFileURL(GUIDE).href, sha256 }], license: 'test' }] }
  const sourcesFile = path.join(directory, 'sources.json')
  writeFileSync(sourcesFile, JSON.stringify(sources))
  const out = path.join(directory, 'out')
  const run = spawnSync(process.execPath, [BUILDER, sourcesFile, path.join(directory, 'work'), out], { encoding: 'utf8' })
  assert.equal(run.status, 0, run.stderr)
  return out
}

Given('文書に、見出しの「取消処理」と「帳票」がある', function (this: JapaneseWritingWorld) {
  this.document = '# 取消処理\n\n本文です。\n\n## 帳票\n\n本文です。\n'
})

When('利用者が次のコマンドを実行する', async function (this: JapaneseWritingWorld, _command: string) {
  this.directory = mkdtempSync(path.join(tmpdir(), 'pecot-ja-writing-feature-'))
  const root = buildTerms(this.directory)
  const descriptor = createTextlintKernelDescriptor({ testName: 'heading-terms', testRuleDefinition: createRule({ root, open: openTerms }) })
  const result = await createTestLinter(descriptor).lintText(this.document, '.md')
  this.messages = result.messages
})

Then('heading-terms の報告が無い', function (this: JapaneseWritingWorld) {
  assert.deepEqual(this.messages.map(message => message.message), [])
})
