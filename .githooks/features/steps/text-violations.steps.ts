/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import type { HookWorld } from './world.ts'
import { git, literal, REPOSITORY, stage, useCommitHook, useMessageHook } from './world.ts'

// 違反の文をリテラルで記載すると、このファイルの commit を check-text が中止するので、助詞を補間する
const MO = 'も'
const DOUBLED = `これ${MO}あれ${MO}同じ`

interface Violation {
  // 違反の文のある場所と、ファイルの種類
  readonly place?: string
  readonly kind: string
  readonly file: string
  readonly line: number
  readonly content: string
}

const DOCUMENT: Violation = { kind: '文書', file: 'docs/guide.md', line: 3, content: `# 見出し\n\n${DOUBLED}。\n` }

const VIOLATIONS: readonly Violation[] = [
  {
    place: 'シナリオの名前',
    kind: '`.feature`',
    file: 'plugins/pecot-workflow/features/sample.feature',
    line: 3,
    content: `Feature: 名前\n\n  Scenario: ${DOUBLED}\n    Given 前提がある\n`,
  },
  { place: 'コメント', kind: 'コード', file: 'plugins/pecot-tools/cli/src/sample.ts', line: 2, content: `export {}\n// ${DOUBLED}\n` },
  { place: '値', kind: '設定', file: '.github/sample.yml', line: 2, content: `name: sample\ndescription: ${DOUBLED}\n` },
]

function violation(place: string, kind: string): Violation {
  const found = VIOLATIONS.find(candidate => candidate.place === place && candidate.kind === kind.trim())
  if (found === undefined) throw new Error(`${place}に違反のある${kind}の内容が、step 定義にありません`)
  return found
}

// hook は、リポジトリのルートの libs/text-rules にあるコマンドを実行する。リンクは commit に含めない
function linkTextRules(world: HookWorld): void {
  const libraries = path.join(world.repository, 'libs')
  mkdirSync(libraries, { recursive: true })
  symlinkSync(path.join(REPOSITORY, 'libs/text-rules'), path.join(libraries, 'text-rules'))
}

function stageViolation(world: HookWorld, { file, line, content }: Violation): void {
  stage(world, file, content)
  world.subject = `${file}:${String(line)}`
}

function commitViolation(world: HookWorld, target: Violation): void {
  stageViolation(world, target)
  git(world, ['commit', '-q', '-m', 'docs: guide'])
  linkTextRules(world)
  world.pushHook = '.githooks/pre-push/check-text-push.sh'
}

Given('コミットメッセージに、助詞「も」を 2 回使用した文がある', function (this: HookWorld) {
  useMessageHook(this, '.githooks/commit-msg/check-commit-text.sh', `docs: 表${MO}図${MO}修正する`)
  this.subject = 'COMMIT_EDITMSG:1'
})

Given(/^開発者が、(.+)で助詞「も」を 2 回使用した(.+)を追加している$/, function (this: HookWorld, place: string, kind: string) {
  const target = violation(place, kind)
  stageViolation(this, target)
  linkTextRules(this)
  useCommitHook(this, '.githooks/pre-commit/check-text.sh', target.file)
})

Given(literal('ブランチの commit に、助詞「も」を 2 回使用した文書がある'), function (this: HookWorld) {
  commitViolation(this, DOCUMENT)
})

Given(/^ブランチの commit に、(.+)で助詞「も」を 2 回使用した(.+)がある$/, function (this: HookWorld, place: string, kind: string) {
  commitViolation(this, violation(place, kind))
})

Then('助詞の重複が表示される', function (this: HookWorld) {
  const places = this.output.matchAll(/^(\S+:\d+):\d+ no-doubled-joshi /gm).map(match => match[1] ?? '')
  assert.ok(this.subject !== '' && places.some(place => place.endsWith(this.subject)), this.output)
})
