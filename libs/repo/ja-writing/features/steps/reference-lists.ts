/* eslint-disable security/detect-non-literal-fs-filename -- パスは Scenario ごとの一時ディレクトリと、このリポの中の決まった場所 */
// 項目名の確認に使用する一覧（項目名の一覧と本文の一覧）の作成を確認する step
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import type { SpawnSyncReturns } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { Given, Then, When } from '@cucumber/cucumber'
import type { DataTable } from '@cucumber/cucumber'

import { installFakeResponses, shellQuote } from '../../../../workflow-core/tests/_helpers/fake-executables.ts'

import { respondToCurl } from './fake-curl.ts'
import type { JaWritingWorld, Source } from './world.ts'

const PROJECT = path.resolve(import.meta.dirname, '../..')
const GUIDE_PDF = path.resolve(import.meta.dirname, '../fixtures/guide.pdf')
// システムテストの、文書のリポジトリの URL とコミット。git のテストダブルが応答する
const REPOSITORY_URL = 'https://example.com/docs.git'
const COMMIT = '1234567890abcdef1234567890abcdef12345678'
const DOCUMENTS = '/docs/ja/'
// ガイドの内容と違う sha256
const OTHER_SHA256 = '0'.repeat(64)

// 開発者が項目名の一覧を導入するコマンド
const SETUP: readonly string[] = ['libs/repo/ja-writing/bin/setup-resources.sh', 'heading-terms']

// 表の「種類」のうち、PO と JSON の文書の内容
const PO_KIND = 'PO の訳文'
const JSON_KIND = 'JSON の文字列'
// 公式の文書の書式に変換できる種類
const KINDS: ReadonlySet<string> = new Set([
  '題', '見出し', '箇条書きの先頭の太字', 'HTML の見出し', '表の列名', '表のセル', 'コードブロックの行', '本文の行', PO_KIND, JSON_KIND,
])

type Contents = (kind: string) => readonly string[]

// 表の行を、種類から内容を引ける形にする
function contentsOf(table: DataTable): Contents {
  const rows = table.hashes()
  assert.deepEqual(rows.filter(row => !KINDS.has(row['種類'] ?? '')), [], '書式に変換できない種類の行があります')
  return kind => rows.filter(row => row['種類'] === kind).map(row => row['内容'] ?? '')
}

function tableRow(cells: readonly string[]): string {
  return `| ${cells.join(' | ')} |`
}

// 見出しの ID の記法と、HTML の見出しの中の要素は、一覧の作成で削除される
function toMarkdown(contents: Contents): string {
  const columns = contents('表の列名')
  return [
    ...contents('題').flatMap(text => ['---', `title: "${text}"`, '---']),
    ...contents('見出し').flatMap(text => [`## ${text} {#add-node}`, '']),
    ...contents('箇条書きの先頭の太字').flatMap(text => [`- **${text}**: 説明`, '']),
    ...contents('HTML の見出し').flatMap(text => [`<h3>${text.replace('の', '<code>の</code>')}</h3>`, '']),
    tableRow(columns),
    `|${columns.map(() => ':---|').join('')}`,
    tableRow(contents('表のセル')),
    '',
    '```',
    ...contents('コードブロックの行'),
    '```',
    '',
    ...contents('本文の行'),
    '',
  ].join('\n')
}

// 文の訳文は、gettext の書式どおり 2 行に分ける
function toPo(contents: Contents): string {
  return contents(PO_KIND).map((text) => {
    if (!text.endsWith('。')) return `msgid "Status"\nmsgstr "${text}"\n`
    const middle = Math.floor(text.length / 2)
    return `msgid ""\nmsgstr ""\n"${text.slice(0, middle)}"\n"${text.slice(middle)}"\n`
  }).join('\n')
}

function toJson(contents: Contents): string {
  const [first, ...rest] = contents(JSON_KIND)
  return JSON.stringify({ contents: { a: first, b: rest } })
}

function git(directory: string, ...rest: readonly string[]): string {
  return execFileSync('git', ['-C', directory, ...rest], { encoding: 'utf8' }).trim()
}

function writeIn(directory: string, relative: string, content: string): string {
  const file = path.join(directory, relative)
  mkdirSync(path.dirname(file), { recursive: true })
  writeFileSync(file, content)
  return file
}

function commitAll(directory: string, message: string): string {
  git(directory, 'add', '.')
  git(directory, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', message)
  return git(directory, 'rev-parse', 'HEAD')
}

// file:// の Git リポジトリを、公式の文書のリポジトリの代わりにする
function createRepository(world: JaWritingWorld, files: Readonly<Record<string, string>>): void {
  world.repository = path.join(world.directory, 'origin')
  for (const [relative, content] of Object.entries(files)) writeIn(world.repository, relative, content)
  git(world.repository, 'init', '-q')
  git(world.repository, 'config', 'uploadpack.allowFilter', 'true')
  git(world.repository, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  world.commit = commitAll(world.repository, 'docs')
}

// 定義のコミットを取得すると、文書のファイルを取得先のディレクトリに複製する
function respondToGit(world: JaWritingWorld): void {
  const inDirectory = (rest: string): string => `'-C '*${shellQuote(` ${rest}`)}`
  installFakeResponses(world.fakeBin, 'git', [
    { pattern: inDirectory('init -q'), body: ':' },
    { pattern: inDirectory(`remote add origin ${REPOSITORY_URL}`), body: ':' },
    { pattern: inDirectory(`sparse-checkout set --no-cone ${DOCUMENTS}`), body: ':' },
    { pattern: inDirectory(`fetch -q --depth 1 --filter=blob:none origin ${COMMIT}`), body: ':' },
    { pattern: inDirectory('-c advice.detachedHead=false checkout -q FETCH_HEAD'), body: `cp -R ${shellQuote(`${world.repository}/.`)} "$2"` },
  ])
}

function linesOf(world: JaWritingWorld, name: string): readonly string[] {
  return readFileSync(path.join(world.terms, name), 'utf8').split('\n').filter(line => line !== '')
}

function sha256Of(file: string): string {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

// 項目名と比べる文書の定義のうち、URL で取得するガイドの 1 件
function guideSource(file: string, sha256: string): Source {
  return { name: 'guide', files: [{ url: pathToFileURL(file).href, sha256 }], license: 'test' }
}

Given('公式の文書に、日本語の文書と英語の文書がある', function (this: JaWritingWorld) {
  createRepository(this, { 'docs/ja/a.md': '## 日本語の見出し\n\n最初の行です。\n', 'docs/en/a.md': '## 英語の見出し\n' })
})

Given('項目名と比べる文書が、今の版の日本語の文書に固定されている', function (this: JaWritingWorld) {
  this.sources.push({ name: 'docs', repository: `file://${this.repository}`, commit: this.commit, paths: [DOCUMENTS], license: 'MIT' })
})

Given('固定した版の後に、日本語の文書に行が追加された', function (this: JaWritingWorld) {
  writeIn(this.repository, 'docs/ja/a.md', '## 日本語の見出し\n\n最初の行です。\n\n後の行です。\n')
  commitAll(this.repository, 'later')
})

Given('取得するガイドの内容が、固定した内容と違う', function (this: JaWritingWorld) {
  this.file = writeIn(this.directory, 'source/guide.txt', '取消処理\n')
  respondToCurl(this.fakeBin, this.file)
  this.sources.push(guideSource(this.file, OTHER_SHA256))
})

Given('公式の文書に、次の語句と文がある', function (this: JaWritingWorld, table: DataTable) {
  const contents = contentsOf(table)
  this.repository = path.join(this.directory, 'origin')
  writeIn(this.repository, 'docs/ja/a.md', toMarkdown(contents))
  writeIn(this.repository, 'docs/ja/b.po', toPo(contents))
  writeIn(this.repository, 'docs/ja/c.json', toJson(contents))
  respondToGit(this)
  this.sources.push({ name: 'docs', repository: REPOSITORY_URL, commit: COMMIT, paths: [DOCUMENTS], license: 'MIT' })
})

Given(/^ガイドに、「([^」]+)」の行がある$/u, function (this: JaWritingWorld, line: string) {
  this.guideLines.push(line)
  this.file = writeIn(this.directory, 'source/guide.txt', `${this.guideLines.join('\n\n')}\n`)
  this.sources = [guideSource(this.file, sha256Of(this.file))]
})

// 導入のスクリプトを一時ディレクトリに複製し、定義を Scenario の定義に差し替えて実行する。導入先は一時ディレクトリにする
function runSetup(world: JaWritingWorld): SpawnSyncReturns<string> {
  const root = path.join(world.directory, 'repository')
  const project = path.join(root, 'libs', 'repo', 'ja-writing')
  cpSync(path.join(PROJECT, 'bin'), path.join(project, 'bin'), { recursive: true })
  cpSync(path.join(PROJECT, 'src', 'resources'), path.join(project, 'src', 'resources'), { recursive: true })
  writeFileSync(path.join(project, 'src', 'resources', 'heading-terms-sources.json'), JSON.stringify({ sources: world.sources }))
  return spawnSync('bash', SETUP, { cwd: root, encoding: 'utf8', env: world.environment })
}

Given(/^項目名の一覧が、「([^」]+)」の行がある PDF のガイドから作成されている$/u, function (this: JaWritingWorld, line: string) {
  this.sources.push(guideSource(GUIDE_PDF, sha256Of(GUIDE_PDF)))
  const run = runSetup(this)
  assert.equal(run.status, 0, run.stderr)
  assert.ok(linesOf(this, 'labels.txt').includes(line))
})

When('開発者が、項目名の一覧を導入する', function (this: JaWritingWorld) {
  this.run = runSetup(this)
})

Then('本文の一覧に、固定した版の日本語の文書の行がある', function (this: JaWritingWorld) {
  assert.equal(this.run?.status, 0, this.run?.stderr)
  assert.ok(linesOf(this, 'text.txt').includes('最初の行です。'))
})

Then('本文の一覧に、英語の文書の行が無い', function (this: JaWritingWorld) {
  assert.equal(linesOf(this, 'text.txt').includes('##英語の見出し'), false)
})

Then('本文の一覧に、後で追加された行が無い', function (this: JaWritingWorld) {
  assert.equal(linesOf(this, 'text.txt').includes('後の行です。'), false)
})

Then('ガイドの内容が固定した内容と違うことが、エラーとして表示される', function (this: JaWritingWorld) {
  assert.ok(this.run?.status !== 0 && this.run?.status !== null, this.run?.stderr)
  const expected = `sha256 of ${pathToFileURL(this.file).href} is ${sha256Of(this.file)}, not ${OTHER_SHA256}`
  assert.ok(this.run?.stderr.includes(expected), this.run?.stderr)
})

Then('項目名の一覧が作成されない', function (this: JaWritingWorld) {
  assert.equal(existsSync(this.terms), false)
})

Then('項目名の一覧が、次の語句だけになる', function (this: JaWritingWorld, table: DataTable) {
  assert.equal(this.run?.status, 0, this.run?.stderr)
  assert.deepEqual(linesOf(this, 'labels.txt'), table.raw().flat())
})

Then('本文の一覧に、次の行がある', function (this: JaWritingWorld, table: DataTable) {
  const lines = linesOf(this, 'text.txt')
  assert.deepEqual(table.raw().flat().filter(line => !lines.includes(line)), [])
})

Then(/^項目名の一覧が、「([^」]+)」だけになる$/u, function (this: JaWritingWorld, label: string) {
  assert.equal(this.run?.status, 0, this.run?.stderr)
  assert.deepEqual(linesOf(this, 'labels.txt'), [label])
})

Then('本文の一覧に、ガイドの 2 つの行がある', function (this: JaWritingWorld) {
  assert.deepEqual(linesOf(this, 'text.txt'), this.guideLines)
})

Then('ガイドだけの本文の一覧に、ガイドの 2 つの行がある', function (this: JaWritingWorld) {
  assert.deepEqual(linesOf(this, 'guide.txt'), this.guideLines)
})
