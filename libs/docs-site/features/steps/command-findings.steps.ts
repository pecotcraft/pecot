import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import path from 'node:path'

import { Given, Then } from '@cucumber/cucumber'

import { addSourceGlob, addTestGlob, copyValid, track } from './validate-cli.steps.js'
import { literal, REPO_ROOT, writeText } from './world.js'
import type { RequirementsWorld } from './world.js'

const FIXTURES = path.join(REPO_ROOT, 'libs/docs-site/tests/fixtures')
const WORKFLOW = 'plugins/pecot-workflow/interface'
const TOOLS = 'plugins/pecot-tools/interface'
const TARGETS = 'libs/docs-site/targets.json'

// Given の文と、その事前条件を持つ tests/fixtures/ のリポジトリ。ファイルと文字列の組は、リポジトリがその事前条件を持つことの確認に使用する
interface Precondition {
  readonly fixture?: string
  readonly file: string
  readonly has?: readonly string[]
  readonly lacks?: readonly string[]
}

const PRECONDITIONS: Readonly<Record<string, Precondition>> = {
  '2 つの製品のインタフェース定義書に、誤りが無い': { fixture: 'valid', file: TARGETS, has: ['"pecot-tools"', '"pecot-workflow"'] },
  '`authored.yaml` の項目 `PW-ISSUE-CREATE` が、`prerequisites` の 1 番目の文と `on_error` を空にしている': {
    fixture: 'field-empty', file: `${WORKFLOW}/authored.yaml`, has: ['    prerequisites:\n      - ""\n', '    on_error: ""\n'],
  },
  '同じ項目の要件 `PW-ISSUE-CREATE-02` が、`statement` を空にしている': { file: `${WORKFLOW}/authored.yaml`, has: ['      - id: PW-ISSUE-CREATE-02\n', '        statement: ""\n'] },
  '`generated.json` に項目 `PW-ISSUE-QUICK` があり、`authored.yaml` に無い': { fixture: 'entry-missing', file: `${WORKFLOW}/authored.yaml`, lacks: ['PW-ISSUE-QUICK:'] },
  '`authored.yaml` に項目 `PW-ISSUE-OLD` があり、`generated.json` に無い': { fixture: 'entry-extra', file: `${WORKFLOW}/generated.json`, lacks: ['PW-ISSUE-OLD'] },
  '製品のソース `cli/src/aws.ts` が、環境変数 `AWS_REGION` を読み取っている': { fixture: 'env-unlisted', file: 'plugins/pecot-tools/cli/src/aws.ts', has: ['process.env.AWS_REGION'] },
  '`authored.yaml` の `environment` に、`AWS_REGION` が無い': { file: `${TOOLS}/authored.yaml`, lacks: ['AWS_REGION'] },
  '製品のソース `cli/src/aws.ts` の 1 行目が、名前を変数で指定して環境変数を読み取っている': {
    fixture: 'env-no-comment', file: 'plugins/pecot-tools/cli/src/aws.ts', has: ['process.env[name]'],
  },
  'その行の前に、`interface-env:` のコメントが無い': { file: 'plugins/pecot-tools/cli/src/aws.ts', lacks: ['interface-env:'] },
  '`generated.json` の `names` が、3 語以上の名前と、2 語目に使用できる語を指定している': { fixture: 'names', file: `${TOOLS}/generated.json`, has: ['"names"', '"positions"'] },
  '`generated.json` に、2 語の名前 `aws_s3` のツールと、2 語目が指定に無い `s4` のツールがある': { file: `${TOOLS}/generated.json`, has: ['"name": "aws_s3"', '_s4_'] },
  '`generated.json` の `names` が、`create` を読み取りだけの語に指定している': { fixture: 'names', file: `${WORKFLOW}/generated.json`, has: ['"word": "create"'] },
  'ツール `issue create` の項目 `PW-ISSUE-CREATE` の `effects` に、`kind` が `write` の行がある': { file: `${WORKFLOW}/authored.yaml`, has: ['PW-ISSUE-CREATE:', 'kind: write'] },
  '項目 `PT-AWS-S3-CP` の `effects` に、`kind` が `write` の行がある': { fixture: 'annotations', file: `${TOOLS}/authored.yaml`, has: ['PT-AWS-S3-CP:', 'kind: write'] },
  '同じ項目が、`annotations.readOnlyHint` を `true` にしている': { file: `${TOOLS}/generated.json`, has: ['"readOnlyHint": true'] },
  'pecot-tools のテスト `cli/tests/a.txt` の 4 行目に、インタフェース定義書に無い `PT-AWS-S3-LS-99` がある': {
    fixture: 'links-coverage-off', file: 'plugins/pecot-tools/cli/tests/a.txt', has: ['PT-AWS-S3-LS-99'],
  },
  'pecot-workflow のテスト `cli/tests/b.txt` の 2 行目に、pecot-tools の ID `PT-COMMON-01` がある': { file: 'plugins/pecot-workflow/cli/tests/b.txt', has: ['\nPT-COMMON-01'] },
  '`targets.json` が、pecot-workflow の `coverage` に `on` を指定している': { fixture: 'links', file: TARGETS, has: ['"coverage": "on"'], lacks: ['"coverage": "off"'] },
  '`targets.json` が、pecot-workflow の `coverage` に `off` を指定している': { fixture: 'links-coverage-off', file: TARGETS, has: ['"coverage": "off"'], lacks: ['"coverage": "on"'] },
  'インタフェース定義書の ID `PW-COMMON-01` が、どのテストにも無い': { file: 'plugins/pecot-workflow/cli/tests/b.txt', lacks: ['PW-COMMON-01'] },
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

Given(literal('`targets.json` が、製品の `entries` に `partial` を指定している'), function (this: RequirementsWorld) {
  copyValid(this, true, path.join(FIXTURES, 'entry-missing-partial'))
  assert.ok(readFileSync(path.join(this.directory, TARGETS), 'utf8').includes('"entries": "partial"'))
})

Given(literal('製品のソースが、`authored.yaml` に記載の無い環境変数を読み取っている'), function (this: RequirementsWorld) {
  addSourceGlob(this, 'cli/**/*.py')
  writeText(this.directory, 'plugins/pecot-workflow/cli/core/unlisted.py', 'import os\nx = os.environ["UNLISTED"]\n')
  track(this)
})

Given(literal('pecot-workflow のテスト `cli/tests/c.txt` が、インタフェース定義書にある ID `PW-ISSUE-CREATE-01` を記載している'), function (this: RequirementsWorld) {
  copyValid(this, true)
  addTestGlob(this, true, 'cli/tests/*.txt')
  writeText(this.directory, 'plugins/pecot-workflow/cli/tests/c.txt', 'PW-ISSUE-CREATE-01\n')
  track(this)
  assert.ok(readFileSync(path.join(this.directory, `${WORKFLOW}/authored.yaml`), 'utf8').includes('id: PW-ISSUE-CREATE-01\n'))
})

Given(literal('ほかの ID は、どのテストにも無い'), function (this: RequirementsWorld) {
  assert.ok(readFileSync(path.join(this.directory, TARGETS), 'utf8').includes('"tests": []'), 'テストを指定していない製品が無い')
})

Given(literal('`authored.yaml` の項目 `PW-ISSUE-CREATE` に、`summary` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  const file = `${WORKFLOW}/authored.yaml`
  const text = readFileSync(path.join(this.directory, file), 'utf8')
  assert.ok(text.includes('  PW-ISSUE-CREATE:\n'))
  writeText(this.directory, file, text.replace('  PW-ISSUE-CREATE:\n', '  PW-ISSUE-CREATE:\n    summary: Issue を作成するツールです。\n'))
})

Given(literal('`generated.json` と `authored.yaml` に、ツール `issue_quick` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  // 見本の項目の名前 `issue quick` を、MCP のツールの名前の形にする
  const generated = readFileSync(path.join(this.directory, `${WORKFLOW}/generated.json`), 'utf8').replace('"name": "issue quick"', '"name": "issue_quick"')
  writeText(this.directory, `${WORKFLOW}/generated.json`, generated)
  const authored = readFileSync(path.join(this.directory, `${WORKFLOW}/authored.yaml`), 'utf8')
  assert.ok(generated.includes('"name": "issue_quick"') && authored.includes('  PW-ISSUE-QUICK:\n'))
})

Given(literal('`issue_quick.feature` の `Feature:` の下に、説明文が無い'), function (this: RequirementsWorld) {
  rmSync(path.join(this.directory, 'plugins/pecot-workflow/features/issue-quick.feature'))
  writeText(this.directory, 'plugins/pecot-workflow/features/issue_quick.feature', 'Feature: issue_quick\n')
  track(this)
})

Given(literal('`actions/workflows/` に、`pecot-sample.yml` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, 'actions/workflows/pecot-sample.yml', 'name: pecot-sample\n')
  track(this)
})

Given(literal('Feature の名前が `pecot-sample` の `.feature` が無い'), function (this: RequirementsWorld) {
  assert.ok(!existsSync(path.join(this.directory, 'libs/actions/features/pecot-sample.feature')))
})

const SAMPLE_SKILL = 'plugins/pecot-workflow/skills/w-sample/SKILL.md'
const SAMPLE_FEATURE = 'plugins/pecot-workflow/features/w-sample.feature'
const REPEATED = 'Epic を作成します。'

Given(literal('`plugins/pecot-workflow/skills/w-sample/` に、`SKILL.md` がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, SAMPLE_SKILL, '---\nname: w-sample\ndescription: スキルの見本です。\n---\n')
  track(this)
})

Given(literal('`w-sample.feature` の `Feature:` の下に、説明文が無い'), function (this: RequirementsWorld) {
  writeText(this.directory, SAMPLE_FEATURE, 'Feature: w-sample\n')
  track(this)
})

Given(literal('`w-sample` の `SKILL.md` の `description` に、「Epic を作成します。」がある'), function (this: RequirementsWorld) {
  copyValid(this, true)
  writeText(this.directory, SAMPLE_SKILL, `---\nname: w-sample\ndescription: |\n  ${REPEATED}\n  Use when the user asks for an Epic.\n---\n`)
  track(this)
})

Given(literal('`w-sample.feature` の説明文に、「Epic を作成します。」がある'), function (this: RequirementsWorld) {
  writeText(this.directory, SAMPLE_FEATURE, `Feature: w-sample\n\n  ${REPEATED}計画を始めるときに使用します。\n`)
  track(this)
})

function errorLines(world: RequirementsWorld): readonly string[] {
  assert.ok(world.command, 'When の step が実行されていない')
  return world.command.stderr.split('\n')
}

Then(/^`([^`]+)` を含む行(?:を出力する|が出力される)$/u, function (this: RequirementsWorld, expected: string) {
  assert.ok(errorLines(this).some(line => line.startsWith('error: ') && line.includes(expected)), `標準エラー: ${this.command?.stderr ?? ''}`)
})

Then(/^`authored\.yaml` のパスと `([^`]+)` を含む行を出力する$/u, function (this: RequirementsWorld, expected: string) {
  const lines = errorLines(this).filter(line => line.includes('/interface/authored.yaml: ') && line.includes(expected))
  assert.equal(lines.length, 1, `標準エラー: ${this.command?.stderr ?? ''}`)
})

Then(/^`([^`]+)` と `([^`]+)` を含む行が出力される$/u, function (this: RequirementsWorld, first: string, second: string) {
  assert.ok(errorLines(this).some(line => line.includes(first) && line.includes(second)), `標準エラー: ${this.command?.stderr ?? ''}`)
})

Then(/^`([^`]+)` を含む行を出力しない$/u, function (this: RequirementsWorld, unexpected: string) {
  assert.deepEqual(errorLines(this).filter(line => line.includes(unexpected)), [])
})

Then(/^終了コードが (\d) になる$/u, function (this: RequirementsWorld, status: string) {
  assert.equal(this.command?.status, Number(status), `標準出力: ${this.command?.stdout ?? ''}\n標準エラー: ${this.command?.stderr ?? ''}`)
})
