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

import { installFakeResponses, shellQuote } from '../../../workflow-core/tests/_helpers/fake-executables.ts'

import { respondToCurl } from './fake-curl.ts'
import type { JaWritingWorld } from './world.ts'

const PROJECT = path.resolve(import.meta.dirname, '../..')
const GUIDE_PDF = path.resolve(import.meta.dirname, '../fixtures/guide.pdf')
// システムテストの、文書のリポジトリの URL とコミット。git のテストダブルが応答する
const REPOSITORY_URL = 'https://example.com/docs.git'
const COMMIT = '1234567890abcdef1234567890abcdef12345678'
const DOCUMENTS = '/docs/ja/'

// 題・見出し・HTML の見出し・箇条書きの先頭の太字
const MARKDOWN_ITEM_NAMES = [
  '---',
  'title: "クラスターの管理"',
  '---',
  '## 1.2 ノードの追加 {#add-node}',
  '',
  '- **ポッド**: 説明',
  '',
  '<h3>イベント<code>の</code>一覧</h3>',
  '',
].join('\n')

// 表のセル・コードブロックの行・本文の行
const MARKDOWN_TEXT = [
  '',
  '| 項目 | 説明 |',
  '|:---|:---|',
  '| `kubectl` の設定 | 長い説明の文です。 |',
  '',
  '```',
  '# コードの中のコメント',
  '```',
  '',
  'クラスターを 復元する。',
  '',
].join('\n')

const PO = [
  'msgid "Status"',
  'msgstr "状態"',
  '',
  'msgid ""',
  'msgstr ""',
  '"失敗したすべての"',
  '"テストを表示する。"',
  '',
].join('\n')

const JSON_TEXT = JSON.stringify({ contents: { a: '保存', b: ['開く', 'ファイルを開きます。'] } })

const GUIDE_LINES = ['取消処理', '帳票の出力項目を、発注者と開発者が合意する。']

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

Given('文書の Git リポジトリに、`docs\\/ja\\/` の文書と `docs\\/en\\/` の文書がある', function (this: JaWritingWorld) {
  createRepository(this, { 'docs/ja/a.md': '## 日本語の見出し\n\n最初の行です。\n', 'docs/en/a.md': '## 英語の見出し\n' })
})

Given('定義に、そのリポジトリのコミットと、パス `\\/docs\\/ja\\/` を記載している', function (this: JaWritingWorld) {
  this.sources.push({ name: 'docs', repository: `file://${this.repository}`, commit: this.commit, paths: ['/docs/ja/'], license: 'MIT' })
})

Given('定義のコミットの後に、`docs\\/ja\\/` の文書に行を追加したコミットがある', function (this: JaWritingWorld) {
  writeIn(this.repository, 'docs/ja/a.md', '## 日本語の見出し\n\n最初の行です。\n\n後の行です。\n')
  commitAll(this.repository, 'later')
})

Given('定義に、テキストのファイルの URL と、ファイルの内容と違う sha256 を記載している', function (this: JaWritingWorld) {
  this.file = writeIn(this.directory, 'source/guide.txt', '取消処理\n')
  respondToCurl(this.fakeBin, this.file)
  this.sources.push({ name: 'guide', files: [{ url: pathToFileURL(this.file).href, sha256: '0'.repeat(64) }], license: 'test' })
})

Given('Git リポジトリの Markdown の文書に、題「クラスターの管理」、見出し「1.2 ノードの追加」、HTML の見出し「イベントの一覧」、箇条書きの先頭の太字「ポッド」がある', function (this: JaWritingWorld) {
  this.repository = path.join(this.directory, 'origin')
  writeIn(this.repository, 'docs/ja/a.md', MARKDOWN_ITEM_NAMES)
})

Given('同じ文書に、表のセル「`kubectl` の設定」と「長い説明の文です。」、本文の行「クラスターを 復元する。」、コードブロックの行「# コードの中のコメント」がある', function (this: JaWritingWorld) {
  writeIn(this.repository, 'docs/ja/a.md', `${MARKDOWN_ITEM_NAMES}${MARKDOWN_TEXT}`)
})

Given('PO の文書に訳文「状態」と「失敗したすべてのテストを表示する。」が、JSON の文書に文字列「保存」と「ファイルを開きます。」がある', function (this: JaWritingWorld) {
  writeIn(this.repository, 'docs/ja/b.po', PO)
  writeIn(this.repository, 'docs/ja/c.json', JSON_TEXT)
})

Given('定義に、そのリポジトリのコミットと、文書のパスを記載している', function (this: JaWritingWorld) {
  respondToGit(this)
  this.sources.push({ name: 'docs', repository: REPOSITORY_URL, commit: COMMIT, paths: [DOCUMENTS], license: 'MIT' })
})

Given('「取消処理」の行と、「帳票の出力項目を、発注者と開発者が合意する。」の行がある、テキストのファイルがある', function (this: JaWritingWorld) {
  this.file = writeIn(this.directory, 'source/guide.txt', `${GUIDE_LINES.join('\n\n')}\n`)
})

Given('定義に、文書の名前 `guide` と、そのファイルの URL と sha256 を記載している', function (this: JaWritingWorld) {
  this.sources.push({ name: 'guide', files: [{ url: pathToFileURL(this.file).href, sha256: sha256Of(this.file) }], license: 'test' })
})

// 導入のスクリプトを一時ディレクトリに複製し、定義を Scenario の定義に差し替えて実行する。導入先は一時ディレクトリにする
function runSetup(world: JaWritingWorld, command: string): SpawnSyncReturns<string> {
  const root = path.join(world.directory, 'repository')
  const project = path.join(root, 'libs', 'ja-writing')
  cpSync(path.join(PROJECT, 'bin'), path.join(project, 'bin'), { recursive: true })
  cpSync(path.join(PROJECT, 'src', 'resources'), path.join(project, 'src', 'resources'), { recursive: true })
  writeFileSync(path.join(project, 'src', 'resources', 'heading-terms-sources.json'), JSON.stringify({ sources: world.sources }))
  const [program, ...rest] = command.trim().split(' ')
  assert.ok(program !== undefined, command)
  return spawnSync(program, rest, { cwd: root, encoding: 'utf8', env: world.environment })
}

Given('項目名と比べる文書の定義に、「取消処理」の行がある PDF のファイルがある', function (this: JaWritingWorld) {
  this.sources.push({ name: 'guide', files: [{ url: pathToFileURL(GUIDE_PDF).href, sha256: sha256Of(GUIDE_PDF) }], license: 'test' })
})

Given('開発者が `{}` を実行した', function (this: JaWritingWorld, command: string) {
  const run = runSetup(this, command)
  assert.equal(run.status, 0, run.stderr)
})

When('開発者が次のコマンドを実行する', function (this: JaWritingWorld, command: string) {
  this.run = runSetup(this, command)
})

Then('導入先の本文の一覧に、定義のコミットの `docs\\/ja\\/` の文書の行がある', function (this: JaWritingWorld) {
  assert.equal(this.run?.status, 0, this.run?.stderr)
  assert.ok(linesOf(this, 'text.txt').includes('最初の行です。'))
})

Then('本文の一覧に、`docs\\/en\\/` の文書の行と、後のコミットで追加した行が無い', function (this: JaWritingWorld) {
  const lines = linesOf(this, 'text.txt')
  assert.deepEqual(lines.filter(line => line === '##英語の見出し' || line === '後の行です。'), [])
})

Then('コマンドが 0 以外の終了コードで終了する', function (this: JaWritingWorld) {
  assert.ok(this.run?.status !== 0 && this.run?.status !== null, this.run?.stderr)
})

Then('標準エラーに、URL と、取得したファイルの sha256 と、定義の sha256 が表示される', function (this: JaWritingWorld) {
  const expected = `sha256 of ${pathToFileURL(this.file).href} is ${sha256Of(this.file)}, not ${'0'.repeat(64)}`
  assert.ok(this.run?.stderr.includes(expected), this.run?.stderr)
})

Then('導入先に一覧が作成されない', function (this: JaWritingWorld) {
  assert.equal(existsSync(this.terms), false)
})

Then('導入先の項目名の一覧に、「クラスターの管理」「ノードの追加」「イベントの一覧」「ポッド」「kubectlの設定」「状態」「保存」がある', function (this: JaWritingWorld) {
  assert.equal(this.run?.status, 0, this.run?.stderr)
  // 一覧の全体を比べる。step の 7 つのほかは、表の見出しの「項目」「説明」と、JSON の文字列の「開く」
  const expected = ['kubectlの設定', 'イベントの一覧', 'クラスターの管理', 'ノードの追加', 'ポッド', '保存', '状態', '説明', '開く', '項目']
  assert.deepEqual(linesOf(this, 'labels.txt'), expected)
})

Then('項目名の一覧に、「長い説明の文です。」「失敗したすべてのテストを表示する。」「ファイルを開きます。」が無い', function (this: JaWritingWorld) {
  const labels = linesOf(this, 'labels.txt')
  assert.deepEqual(['長い説明の文です。', '失敗したすべてのテストを表示する。', 'ファイルを開きます。'].filter(label => labels.includes(label)), [])
})

Then('本文の一覧に、「クラスターを復元する。」「#コードの中のコメント」「失敗したすべてのテストを表示する。」「ファイルを開きます。」の行がある', function (this: JaWritingWorld) {
  const lines = linesOf(this, 'text.txt')
  const expected = ['クラスターを復元する。', '#コードの中のコメント', '失敗したすべてのテストを表示する。', 'ファイルを開きます。']
  assert.deepEqual(expected.filter(line => !lines.includes(line)), [])
})

Then('導入先の項目名の一覧に、「取消処理」があり、「帳票の出力項目を、発注者と開発者が合意する。」が無い', function (this: JaWritingWorld) {
  assert.equal(this.run?.status, 0, this.run?.stderr)
  assert.deepEqual(linesOf(this, 'labels.txt'), ['取消処理'])
})

Then('本文の一覧と、導入先の `guide.txt` に、2 つの行がある', function (this: JaWritingWorld) {
  assert.deepEqual([linesOf(this, 'text.txt'), linesOf(this, 'guide.txt')], [GUIDE_LINES, GUIDE_LINES])
})
