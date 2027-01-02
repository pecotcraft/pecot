import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { addSourceGlob, addTestGlob, copyValid, track } from './validate-cli.steps.js'
import { literal, REPO_ROOT, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

const FIXTURES = path.join(REPO_ROOT, 'tools/docs-site/tests/fixtures')
const WORKFLOW = 'plugins/pecot-workflow/interface'
const TOOLS = 'plugins/pecot-tools/interface'
const TARGETS = 'tools/docs-site/targets.json'

const WORKFLOW_AUTHORED = `${WORKFLOW}/authored.yaml`
const WORKFLOW_GENERATED = `${WORKFLOW}/generated.json`
const TOOLS_AUTHORED = `${TOOLS}/authored.yaml`
const TOOLS_GENERATED = `${TOOLS}/generated.json`
const TOOLS_SOURCE = 'plugins/pecot-tools/cli/src/aws.ts'
const TOOLS_TEST = 'plugins/pecot-tools/cli/tests/a.txt'
const WORKFLOW_TEST = 'plugins/pecot-workflow/cli/tests/b.txt'

// Given の文と、その事前条件を持つ tests/fixtures/ のリポジトリ。ファイルと文字列の組は、リポジトリがその事前条件を持つことの確認に使用する
interface Precondition {
  readonly fixture?: string
  readonly file: string
  readonly has?: readonly string[]
  readonly lacks?: readonly string[]
}

const PRECONDITIONS: Readonly<Record<string, Precondition>> = {
  '2 つの製品のインタフェース定義書に、誤りが無い': { fixture: 'valid', file: TARGETS, has: ['"pecot-tools"', '"pecot-workflow"'] },
  '`issue create` の項目で、1 番目の前提条件が空になっている': { fixture: 'field-empty', file: WORKFLOW_AUTHORED, has: ['  PW-ISSUE-CREATE:\n', '    prerequisites:\n      - ""\n'] },
  '`issue create` の項目で、エラーのときの対処が空になっている': { file: WORKFLOW_AUTHORED, has: ['  PW-ISSUE-CREATE:\n', '    on_error: ""\n'] },
  '`issue create` の要件 `PW-ISSUE-CREATE-02` の文が、空になっている': { file: WORKFLOW_AUTHORED, has: ['      - id: PW-ISSUE-CREATE-02\n', '        statement: ""\n'] },
  'コードから書き出した項目の一覧に、`PW-ISSUE-QUICK` がある': { fixture: 'entry-missing', file: WORKFLOW_GENERATED, has: ['"PW-ISSUE-QUICK"'] },
  '開発者が記述する定義書に、`PW-ISSUE-QUICK` が無い': { file: WORKFLOW_AUTHORED, lacks: ['PW-ISSUE-QUICK:'] },
  '開発者が記述する定義書に、`PW-ISSUE-OLD` がある': { fixture: 'entry-extra', file: WORKFLOW_AUTHORED, has: ['  PW-ISSUE-OLD:\n'] },
  'コードから書き出した項目の一覧に、`PW-ISSUE-OLD` が無い': { file: WORKFLOW_GENERATED, lacks: ['PW-ISSUE-OLD'] },
  '製品で、項目の不足の報告が無効になっている': { fixture: 'entry-missing-partial', file: TARGETS, has: ['"entries": "partial"'] },
  'pecot-tools のソースのファイルが、環境変数 `AWS_REGION` を読み取っている': { fixture: 'env-unlisted', file: TOOLS_SOURCE, has: ['process.env.AWS_REGION'] },
  'pecot-tools のインタフェース定義書に、環境変数 `AWS_REGION` が無い': { file: TOOLS_AUTHORED, lacks: ['AWS_REGION'] },
  'pecot-tools のソースの 1 行目が、名前を変数で指定して環境変数を読み取っている': { fixture: 'env-no-comment', file: TOOLS_SOURCE, has: ['process.env[name]'] },
  'pecot-tools のソースに、読み取る環境変数の名前を示すコメントが無い': { file: TOOLS_SOURCE, lacks: ['interface-env:'] },
  'ツールの名前の語の並びに、3 語以上の指定がある': { fixture: 'names', file: TOOLS_GENERATED, has: ['"names"', '"positions"'] },
  'ツールの名前の語の並びに、2 語目に使用できる語の指定がある': { file: TOOLS_GENERATED, has: ['"word": "s3"'] },
  'pecot-tools に、2 語の名前のツール `aws_s3` がある': { file: TOOLS_GENERATED, has: ['"name": "aws_s3"'] },
  'pecot-tools に、2 語目が指定に無い `s4` のツール `aws_s4_ls` がある': { file: TOOLS_GENERATED, has: ['"name": "aws_s4_ls"'], lacks: ['"word": "s4"'] },
  '`aws_s3_cp` の項目に、環境を変更する記載がある': { fixture: 'annotations', file: TOOLS_AUTHORED, has: ['PT-AWS-S3-CP:', 'kind: write'] },
  '`aws_s3_cp` の項目に、読み取り専用の記載がある': { file: TOOLS_GENERATED, has: ['"name": "aws_s3_cp"', '"readOnlyHint": true'] },
  'ツールの名前の語の並びに、`create` を読み取りだけの語にする指定がある': { fixture: 'names', file: WORKFLOW_GENERATED, has: ['"word": "create"'] },
  '`issue create` の項目に、環境を変更する記載がある': { file: WORKFLOW_AUTHORED, has: ['PW-ISSUE-CREATE:', 'kind: write'] },
  'pecot-tools のテストの 4 行目に、インタフェース定義書に無い ID `PT-AWS-S3-LS-99` がある': { fixture: 'links-coverage-off', file: TOOLS_TEST, has: ['PT-AWS-S3-LS-99'] },
  'pecot-workflow のテストの 2 行目に、pecot-tools の ID `PT-COMMON-01` がある': { file: WORKFLOW_TEST, has: ['\nPT-COMMON-01'] },
  'pecot-workflow で、テストに記載の無い ID の報告が有効になっている': { fixture: 'links', file: TARGETS, has: ['"coverage": "on"'], lacks: ['"coverage": "off"'] },
  'pecot-workflow で、テストに記載の無い ID の報告が無効になっている': { fixture: 'links-coverage-off', file: TARGETS, has: ['"coverage": "off"'], lacks: ['"coverage": "on"'] },
  'インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い': { file: WORKFLOW_TEST, lacks: ['PW-COMMON-01'] },
}

for (const [sentence, precondition] of Object.entries(PRECONDITIONS)) {
  Given(literal(sentence), function (this: RequirementsWorld) {
    // 先の Given が一時のリポジトリを作成していれば、そのリポジトリが事前条件を持つことを確認する
    if (precondition.fixture !== undefined && this.directory === '') copyValid(this, true, path.join(FIXTURES, precondition.fixture))
    assert.notEqual(this.directory, '', '事前条件のリポジトリを決める Given が、先に実行されていない')
    const text = readFileSync(path.join(this.directory, precondition.file), 'utf8')
    const { has = [], lacks = [] } = precondition
    for (const expected of has) assert.ok(text.includes(expected), `${precondition.file} に ${expected} が無い`)
    for (const unexpected of lacks) assert.ok(!text.includes(unexpected), `${precondition.file} に ${unexpected} がある`)
  })
}

Given(literal('製品のソースが、定義書に記載の無い環境変数を読み取っている'), function (this: RequirementsWorld) {
  addSourceGlob(this, 'cli/**/*.py')
  writeText(this.directory, 'plugins/pecot-workflow/cli/core/unlisted.py', 'import os\nx = os.environ["UNLISTED"]\n')
  track(this)
})

Given(literal('pecot-workflow のテストに、インタフェース定義書にある ID `PW-ISSUE-CREATE-01` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addTestGlob(this, true, 'cli/tests/*.txt')
  writeText(this.directory, 'plugins/pecot-workflow/cli/tests/c.txt', 'PW-ISSUE-CREATE-01\n')
  track(this)
  assert.ok(readFileSync(path.join(this.directory, WORKFLOW_AUTHORED), 'utf8').includes('id: PW-ISSUE-CREATE-01\n'))
})

Given(literal('どのテストにも、ほかの ID が無い'), function (this: RequirementsWorld) {
  assert.ok(readFileSync(path.join(this.directory, TARGETS), 'utf8').includes('"tests": []'), 'テストを指定していない製品が無い')
})

Given(literal('`issue create` の項目に、廃止した概要がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  const text = readFileSync(path.join(this.directory, WORKFLOW_AUTHORED), 'utf8')
  assert.ok(text.includes('  PW-ISSUE-CREATE:\n'))
  writeText(this.directory, WORKFLOW_AUTHORED, text.replace('  PW-ISSUE-CREATE:\n', '  PW-ISSUE-CREATE:\n    summary: Issue を作成するツールです。\n'))
})

Given(literal('pecot-workflow に、ツール `issue_quick` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  // 見本の項目の名前 `issue quick` を、MCP のツールの名前の形にする
  const generated = readFileSync(path.join(this.directory, WORKFLOW_GENERATED), 'utf8').replace('"name": "issue quick"', '"name": "issue_quick"')
  writeText(this.directory, WORKFLOW_GENERATED, generated)
  const authored = readFileSync(path.join(this.directory, WORKFLOW_AUTHORED), 'utf8')
  assert.ok(generated.includes('"name": "issue_quick"') && authored.includes('  PW-ISSUE-QUICK:\n'))
})

Given(literal('`issue_quick` の `.feature` に、説明文が無い'), function (this: RequirementsWorld) {
  rmSync(path.join(this.directory, 'plugins/pecot-workflow/features/issue-quick.feature'))
  writeText(this.directory, 'plugins/pecot-workflow/features/issue_quick.feature', 'Feature: issue_quick\n')
  track(this)
})

Given(literal('pecot-actions に、ワークフロー `pecot-sample` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, 'packages/pecot-actions/workflows/pecot-sample.yml', 'name: pecot-sample\n')
  track(this)
})

Given(literal('pecot-actions に、`pecot-sample` の `.feature` が無い'), function (this: RequirementsWorld) {
  assert.ok(!existsSync(path.join(this.directory, 'packages/pecot-actions/features/pecot-sample.feature')))
})

const SAMPLE_SKILL = 'plugins/pecot-workflow/skills/w-sample/SKILL.md'
const SAMPLE_FEATURE = 'plugins/pecot-workflow/features/w-sample.feature'
const REPEATED = 'Epic を作成します。'

Given(literal('pecot-workflow に、スキル `w-sample` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, SAMPLE_SKILL, '---\nname: w-sample\ndescription: スキルの見本です。\n---\n')
  track(this)
})

Given(literal('`w-sample` の `.feature` に、説明文が無い'), function (this: RequirementsWorld) {
  writeText(this.directory, SAMPLE_FEATURE, 'Feature: w-sample\n')
  track(this)
})

Given(literal('`w-sample` の `SKILL.md` の `description` に、「Epic を作成します。」がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, SAMPLE_SKILL, `---\nname: w-sample\ndescription: |\n  ${REPEATED}\n  Use when the user asks for an Epic.\n---\n`)
  track(this)
})

Given(literal('`w-sample` の説明文に、「Epic を作成します。」がある'), function (this: RequirementsWorld) {
  writeText(this.directory, SAMPLE_FEATURE, `Feature: w-sample\n\n  ${REPEATED}計画を始めるときに使用します。\n`)
  track(this)
})

// Then の文と、標準エラーの 1 行に含まれる文
const FINDINGS: Readonly<Record<string, string>> = {
  '`issue create` の項目の場所とともに、1 番目の前提条件の空欄が報告される': `${WORKFLOW_AUTHORED}: PW-ISSUE-CREATE: prerequisites[0]: is empty`,
  '`issue create` の項目の場所とともに、エラーのときの対処の空欄が報告される': `${WORKFLOW_AUTHORED}: PW-ISSUE-CREATE: on_error: is empty`,
  '`PW-ISSUE-CREATE-02` の場所とともに、要件の文の空欄が報告される': `${WORKFLOW_AUTHORED}: PW-ISSUE-CREATE-02: statement: is empty`,
  '`issue create` の項目の場所とともに、廃止した概要の記載が報告される': `${WORKFLOW_AUTHORED}: PW-ISSUE-CREATE: summary: unknown field`,
  '開発者が記述する定義書に `PW-ISSUE-QUICK` が不足していることが報告される': `${WORKFLOW_AUTHORED}: PW-ISSUE-QUICK: entry is missing (present in generated.json)`,
  '開発者が記述する定義書からの `PW-ISSUE-OLD` の削除が求められる': `${WORKFLOW_AUTHORED}: PW-ISSUE-OLD: entry is not in generated.json (remove it)`,
  '`AWS_REGION` の記載の不足が、`AWS_REGION` を読み取るソースのファイルとともに報告される': `${TOOLS_AUTHORED}: environment: AWS_REGION is read by cli/src/aws.ts but not listed`,
  '環境変数の名前を確認できないことが、ソースのファイルと行番号 1 とともに報告される': `${TOOLS_SOURCE}:1: environment: reads an environment variable by a name`,
  '`aws_s3` の語の数の不足が報告される': 'name: "aws_s3" has 2 word(s) but names expects 3 or more',
  '2 語目の `s4` が指定に無いことが報告される': 'name: word 2 "s4" is not in names.positions[1]',
  '`aws_s3_cp` の項目で、環境を変更する記載と読み取り専用の記載の食い違いが報告される': 'PT-AWS-S3-CP: effects has kind "write" but annotations.readOnlyHint is true',
  '`issue create` の項目で、環境を変更する記載と読み取りだけの語 `create` の食い違いが報告される': 'PW-ISSUE-CREATE: effects[0]: has kind "write" but "create" is a read-only word in names',
  '`issue_quick` の説明文の不足が報告される': 'Feature \'issue_quick\' has no description',
  '`pecot-sample` の説明文の不足が報告される': 'Feature \'pecot-sample\' has no description',
  '`w-sample` の説明文の不足が報告される': 'Feature \'w-sample\' has no description',
  '`w-sample` の説明文と `description` の、文の重複が報告される': 'Feature \'w-sample\' repeats a sentence of the SKILL.md description',
  '`PT-AWS-S3-LS-99` が、pecot-tools のテストのファイルと行番号 4 とともに報告される': `${TOOLS_TEST}:4: PT-AWS-S3-LS-99 is not defined`,
  '`PT-COMMON-01` が、pecot-workflow のテストのファイルと行番号 2 とともに報告される': `${WORKFLOW_TEST}:2: PT-COMMON-01 is not defined`,
  '`PW-COMMON-01` がどのテストにも無いことが報告される': 'PW-COMMON-01 has no test',
}

for (const [sentence, expected] of Object.entries(FINDINGS)) {
  Then(literal(sentence), function (this: RequirementsWorld) {
    const lines = (this.command?.stderr ?? '').split('\n').filter(line => line.startsWith('error: ') && line.includes(expected))
    assert.equal(lines.length, 1, `標準エラー: ${this.command?.stderr ?? ''}`)
  })
}

Then(literal('`PW-COMMON-01` が報告されない'), function (this: RequirementsWorld) {
  assert.ok(this.command, 'When の step が実行されていない')
  assert.doesNotMatch(this.command.stderr, /PW-COMMON-01/u)
})
