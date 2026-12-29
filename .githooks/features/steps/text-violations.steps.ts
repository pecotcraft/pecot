/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { createRepository, git, literal, REPOSITORY, stage } from './world.ts'

// 違反の文をリテラルで記載すると、このファイルの commit を check-text が中止するので、助詞を補間する
const MO = 'も'
const DOUBLED = `これ${MO}あれ${MO}同じ`

// hook は、リポジトリのルートの libs/text-rules にあるコマンドを実行する。リンクは commit に含めない
function linkTextRules(world: HookWorld): void {
  const libraries = path.join(world.repository, 'libs')
  mkdirSync(libraries, { recursive: true })
  symlinkSync(path.join(REPOSITORY, 'libs/text-rules'), path.join(libraries, 'text-rules'))
}

Given(literal('`sample.feature` の Scenario の名前に、助詞「も」を 2 回使用した文がある'), function (this: HookWorld) {
  const file = 'plugins/pecot-workflow/features/sample.feature'
  stage(this, file, `Feature: 名前\n\n  Scenario: ${DOUBLED}\n    Given 前提がある\n`)
  linkTextRules(this)
  this.subject = `${file}:3`
})

Given(/^ブランチの commit に、`([^`]+)` の追加がある$/, function (this: HookWorld, file: string) {
  createRepository(this)
  stage(this, file, '# 見出し\n')
  git(this, ['commit', '-q', '-m', 'docs: guide'])
})

Given(literal('`docs/guide.md` に、助詞「も」を 2 回使用した文がある'), function (this: HookWorld) {
  const file = 'docs/guide.md'
  stage(this, file, `# 見出し\n\n${DOUBLED}。\n`)
  git(this, ['commit', '-q', '--amend', '--no-edit'])
  linkTextRules(this)
  this.subject = `${file}:3`
})

// ファイルの 2 行目に、違反の文を記載する
const PLACES = new Map([
  ['コメント', `export {}\n// ${DOUBLED}\n`],
  ['値', `name: sample\ndescription: ${DOUBLED}\n`],
])

Given(/^`([^`]+)` の(コメント|値)に、助詞「も」を 2 回使用した文がある$/, function (this: HookWorld, file: string, place: string) {
  const isCommitted = git(this, ['ls-tree', '--name-only', 'HEAD', file]) !== ''
  stage(this, file, PLACES.get(place) ?? '')
  if (isCommitted) git(this, ['commit', '-q', '--amend', '--no-edit'])
  linkTextRules(this)
  this.subject = `${file}:2`
})

Then('違反の行の番号と桁の番号と、規則の名前 `no-doubled-joshi` が表示される', function (this: HookWorld) {
  const place = /^(\S+:\d+):\d+ no-doubled-joshi /m.exec(this.output)?.[1] ?? ''
  assert.ok(this.subject !== '' && place.endsWith(this.subject), this.output)
})
