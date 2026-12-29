/* eslint-disable security/detect-non-literal-fs-filename -- パスは一時ディレクトリと、このリポの中の決まった場所 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'

import { buildAnalyzers } from './analyzers.ts'
import { respondToCurl } from './fake-curl.ts'
import type { JaWritingWorld, Report } from './world.ts'

const BUILDER = path.resolve(import.meta.dirname, '../../src/resources/heading-terms.mjs')
// ガイドの本文の代わり。ガイドの PDF は IPA のサイトにあり、テストでは取得しない
const GUIDE = path.resolve(import.meta.dirname, '../fixtures/guide.txt')
// textlint は、リポのルートの .textlintrc.json を読む
const REPOSITORY = path.resolve(import.meta.dirname, '../../../..')
// pnpm は外部のシステムなので、システムテストでは textlint を node で起動する
const PNPM_TEXTLINT = 'pnpm exec textlint '
const TEXTLINT = path.join(REPOSITORY, 'node_modules/textlint/bin/textlint.js')
const RULE = '@pecot/ja-writing/heading-terms'
const OMITTED = '@pecot/ja-writing/no-omitted-argument'
const POLYSEMOUS = '@pecot/ja-writing/no-polysemous-verb'
const SETUP = 'bash libs/ja-writing/bin/setup-resources.sh'
// 辞書と一覧の、報告の文での呼び名と、導入のコマンドに渡す名前
const INSTALLED = [['KNP', 'knp'], ['Japanese WordNet', 'wordnet'], ['The reference list for item names', 'heading-terms']] satisfies readonly (readonly [string, string])[]

// 項目名の一覧と本文の一覧を、ガイドの本文の代わりのファイルから、資源の導入先に作成する
function buildTerms(world: JaWritingWorld): void {
  if (world.fakeBin !== '') respondToCurl(world.fakeBin, GUIDE)
  const sha256 = createHash('sha256').update(readFileSync(GUIDE)).digest('hex')
  const sources = { sources: [{ name: 'guide', files: [{ url: pathToFileURL(GUIDE).href, sha256 }], license: 'test' }] }
  const sourcesFile = path.join(world.directory, 'sources.json')
  writeFileSync(sourcesFile, JSON.stringify(sources))
  const run = spawnSync(process.execPath, [BUILDER, sourcesFile, path.join(world.directory, 'work'), world.terms], { encoding: 'utf8', env: world.environment })
  assert.equal(run.status, 0, run.stderr)
  writeFileSync(path.join(world.terms, '.version'), 'test\n')
}

function isReport(value: unknown): value is Report {
  return typeof value === 'object' && value !== null && 'ruleId' in value && typeof value.ruleId === 'string'
    && 'message' in value && typeof value.message === 'string'
    && 'line' in value && typeof value.line === 'number' && 'column' in value && typeof value.column === 'number'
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
  if (this.installTerms) {
    if (!existsSync(this.terms)) buildTerms(this)
    buildAnalyzers(path.dirname(this.terms))
  }
  const line = this.fakeBin === '' ? command.trim() : command.trim().replace(PNPM_TEXTLINT, () => `node ${TEXTLINT} `)
  const [program, ...rest] = line.split(' ')
  assert.ok(program !== undefined, command)
  const commandArguments = [...rest.map(argument => (argument === '<文書>' || argument === path.basename(this.document) ? this.document : argument)), '--format', 'json']
  const run = spawnSync(program, commandArguments, { cwd: REPOSITORY, encoding: 'utf8', env: this.environment })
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

function writeDocument(world: JaWritingWorld, text: string): void {
  world.document = path.join(world.directory, 'document.md')
  writeFileSync(world.document, text)
}

// 規則と行の合う報告
function reportsAt(world: JaWritingWorld, ruleId: string, line: number): readonly Report[] {
  return world.reports.filter(report => report.ruleId === ruleId && report.line === line)
}

function describe(world: JaWritingWorld): string {
  return world.reports.map(report => `${String(report.line)}:${String(report.column)} ${report.ruleId} ${report.message}`).join('\n')
}

Given('文書に、見出し「落ちたケース」と見出し「取消処理」がある', function (this: JaWritingWorld) {
  writeDocument(this, '# 落ちたケース\n\n本文です。\n\n## 取消処理\n\n本文です。\n')
})

Then('見出し「落ちたケース」の語句「落ちたケース」が報告される', function (this: JaWritingWorld) {
  const messages = reportsAt(this, RULE, 1).map(report => report.message)
  assert.ok(messages.some(message => /uses words not found in the reference documents: .*"落ちたケース"/u.test(message)), describe(this))
})

Then('見出し「取消処理」には、項目名の報告が出ない', function (this: JaWritingWorld) {
  assert.deepEqual(reportsAt(this, RULE, 5), [])
})

Given('文書に、箇条書きの項目「試す依頼」と「ワークフローをトリガーするイベント」がある', function (this: JaWritingWorld) {
  writeDocument(this, '- 試す依頼\n- ワークフローをトリガーするイベント\n')
})

Then('「試す依頼」に、動詞「試す」の「何を」が記載されていないことが報告される', function (this: JaWritingWorld) {
  const messages = reportsAt(this, OMITTED, 1).map(report => report.message)
  assert.deepEqual(messages, ['The noun-modifying clause "試す依頼" omits the ヲ-case argument of the verb "試す".'], describe(this))
})

Then('「ワークフローをトリガーするイベント」には、節の報告が出ない', function (this: JaWritingWorld) {
  assert.deepEqual(reportsAt(this, OMITTED, 2), [])
})

Given('文書に、文「このリポの開発環境も、wt1〜wt8 をやめて base だけにした。」がある', function (this: JaWritingWorld) {
  writeDocument(this, '- このリポの開発環境も、wt1〜wt8 をやめて base だけにした。\n')
})

Given('同じ文書に、文「このリポジトリの開発環境も、worktree の wt1〜wt8 を削除し、base だけにした。」がある', function (this: JaWritingWorld) {
  const first = readFileSync(this.document, 'utf8')
  writeDocument(this, `${first}- このリポジトリの開発環境も、worktree の wt1〜wt8 を削除し、base だけにした。\n`)
})

Then('1 つ目の文の「やめて」に、動詞「やめる」の意味の数と一覧が報告される', function (this: JaWritingWorld) {
  const [first = ''] = readFileSync(this.document, 'utf8').split('\n', 1)
  const found = reportsAt(this, POLYSEMOUS, 1).filter(report => report.column === first.indexOf('やめて') + 1)
  assert.equal(found.length, 1, describe(this))
  assert.match(found[0]?.message ?? '', /^The verb "やめる" has \d+ senses in Japanese WordNet \(entries: [^)]+\): 1\. .+; 2\. /u)
})

Then('2 つ目の文には、動詞の報告が出ない', function (this: JaWritingWorld) {
  assert.deepEqual(reportsAt(this, POLYSEMOUS, 2), [])
})

Given('文書に、コードブロックの中の行「試す依頼」と「落ちたケース」だけがある', function (this: JaWritingWorld) {
  writeDocument(this, '```\n試す依頼\n落ちたケース\n```\n')
})

Then('報告が出ない', function (this: JaWritingWorld) {
  assert.deepEqual(this.reports, [])
})

Given('文書に、箇条書きの項目「組み立てに使う `cmake` などのパッケージ」がある', function (this: JaWritingWorld) {
  writeDocument(this, '- 組み立てに使う `cmake` などのパッケージ\n')
})

Then('「組み立てに使う `cmake`」に、動詞「使う」の「何を」が記載されていないことが報告される', function (this: JaWritingWorld) {
  const messages = reportsAt(this, OMITTED, 1).map(report => report.message)
  assert.deepEqual(messages, ['The noun-modifying clause "組み立てに使う `cmake`" omits the ヲ-case argument of the verb "使う".'], describe(this))
})

Given('文書の 1 行目に見出し「落ちたケース」が、3 行目に箇条書きの項目「試す依頼」がある', function (this: JaWritingWorld) {
  writeDocument(this, '# 落ちたケース\n\n- 試す依頼\n')
})

Then('項目名の報告に 1 行目が、節の報告に 3 行目の「試す依頼」の列が表示される', function (this: JaWritingWorld) {
  assert.equal(reportsAt(this, RULE, 1).length, 1, describe(this))
  // 「- 試す依頼」の「試す依頼」は 3 列目から始まる
  assert.deepEqual(reportsAt(this, OMITTED, 3).map(report => report.column), [3], describe(this))
})

Given('解析のプログラムが、文書の 1 つの文の結果を出力しない', function (this: JaWritingWorld) {
  writeDocument(this, '- 試す依頼\n- 記録に無い文です。\n')
})

Then('その文の位置に、節の確認の依頼と、動詞の確認の依頼が報告される', function (this: JaWritingWorld) {
  assert.deepEqual(reportsAt(this, OMITTED, 2).map(report => report.message), ['KNP could not parse this sentence. Check its noun-modifying clauses yourself.'], describe(this))
  assert.deepEqual(reportsAt(this, POLYSEMOUS, 2).map(report => report.message), ['KNP could not parse this sentence. Check its verbs yourself.'], describe(this))
})

Given('`guide.md` に、見出し「取消処理」と「落ちたケース」がある', function (this: JaWritingWorld) {
  this.document = path.join(this.directory, 'guide.md')
  writeFileSync(this.document, '# 取消処理\n\n本文です。\n\n## 落ちたケース\n\n本文です。\n')
})

Then('見出し「落ちたケース」が報告される', function (this: JaWritingWorld) {
  assert.equal(reportsAt(this, RULE, 5).length, 1, describe(this))
})

Then('見出し「取消処理」が報告されない', function (this: JaWritingWorld) {
  assert.deepEqual(reportsAt(this, RULE, 1), [])
})
