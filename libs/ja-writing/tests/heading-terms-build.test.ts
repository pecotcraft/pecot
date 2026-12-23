import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { pathToFileURL } from 'node:url'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { givenStep, thenStepSync, whenStep } from '../../interface-spec/src/vitest/step.ts'
import { explains } from './helpers/explains.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

const run = promisify(execFile)
const BUILDER = path.join(import.meta.dirname, '..', 'src', 'resources', 'heading-terms.mjs')

const MARKDOWN = [
  '---',
  'title: "クラスターの管理"',
  '---',
  '## 1.2 ノードの追加 {#add-node}',
  '',
  '| 項目 | 説明 |',
  '|:---|:---|',
  '| `kubectl` の設定 | 長い説明の文です。 |',
  '',
  '- **ポッド**: 説明',
  '',
  '```',
  '# コードの中のコメント',
  '```',
  '<h3>イベント<code>の</code>一覧</h3>',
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

async function git(directory: string, ...arguments_: readonly string[]): Promise<string> {
  const { stdout } = await run('git', ['-C', directory, ...arguments_])
  return stdout.trim()
}

// file:// のリポを、比べる先の文書の代わりにする
async function sourceRepository(directory: string): Promise<string> {
  await writeIn(directory, 'docs/ja/a.md', MARKDOWN)
  await writeIn(directory, 'docs/en/a.md', '## 英語の見出し\n')
  await writeIn(directory, 'docs/ja/b.po', PO)
  await writeIn(directory, 'docs/ja/c.json', JSON_TEXT)
  await git(directory, 'init', '-q')
  await git(directory, 'config', 'uploadpack.allowFilter', 'true')
  await git(directory, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
  await git(directory, 'add', '.')
  await git(directory, '-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-q', '-m', 'docs')
  return git(directory, 'rev-parse', 'HEAD')
}

describe('heading-terms.mjs', () => {
  let directory: string | undefined

  afterEach(async () => {
    if (directory !== undefined) await rm(directory, { recursive: true, force: true })
  })

  it('指定の版の指定のパスだけを取得し、項目名の一覧と本文の一覧を書く', async () => {
    await explains('一覧を作る `heading-terms.mjs` のテストです。git のリポの指定の版から、指定のパスだけを取得することを確認します。項目名は Markdown の見出し・題・表のセル・太字・HTML の見出しと PO の msgstr と JSON の文字列から集め、本文の一覧には全体を書きます。')
    const created = await temporaryDirectory()
    directory = created
    const commit = await givenStep('比べる先の文書のリポがある', () => sourceRepository(path.join(created, 'origin')))
    const output = await whenStep('一覧を作る', async () => {
      const sources = { sources: [{ name: 'docs', repository: `file://${path.join(created, 'origin')}`, commit, paths: ['/docs/ja/'], license: 'MIT' }] }
      const sourcesFile = await writeIn(created, 'sources.json', JSON.stringify(sources))
      const { stdout } = await run(process.execPath, [BUILDER, sourcesFile, path.join(created, 'work'), path.join(created, 'out')])
      const out = path.join(created, 'out')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テスト用に作った一時ディレクトリの中のパス
      const labels = await readFile(path.join(out, 'labels.txt'), 'utf8')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
      const text = await readFile(path.join(out, 'text.txt'), 'utf8')
      return { stdout, labels: labels.split('\n'), text: text.split('\n') }
    })
    thenStepSync('書いた一覧が期待どおりになる', () => {
      expect(output.labels).toEqual(['kubectlの設定', 'イベントの一覧', 'クラスターの管理', 'ノードの追加', 'ポッド', '保存', '状態', '説明', '開く', '項目', ''])
      expect(output.text).toContain('クラスターを復元する。')
      expect(output.text).toContain('失敗したすべてのテストを表示する。')
      expect(output.text).toContain('#コードの中のコメント')
      expect(output.text).toContain('ファイルを開きます。')
      expect(output.text).not.toContain('##英語の見出し')
      expect(output.stdout).toBe(`${String(output.labels.length - 1)} ${String(output.text.length - 1)}\n`)
    })
  })

  it('URL のファイルを取得し、短い行を項目名の一覧に、すべての行を本文の一覧と文書ごとのファイルに書く', async () => {
    await explains('一覧を作る `heading-terms.mjs` のテストです。参照する文書を URL で指定した場合に、ファイルを取得し、20 字以下で句読点の無い行を項目名の一覧に、すべての行を本文の一覧と `<文書の名前>.txt` に書くことを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const content = '取消処理\n\n帳票の出力項目を、発注者と開発者が合意する。\n'
    const file = await givenStep('参照する文書のテキストのファイルがある', () => writeIn(created, 'guide.txt', content))
    const output = await whenStep('一覧を作る', async () => {
      const sha256 = createHash('sha256').update(content).digest('hex')
      const sources = { sources: [{ name: 'guide', files: [{ url: pathToFileURL(file).href, sha256 }], license: 'test' }] }
      const sourcesFile = await writeIn(created, 'sources.json', JSON.stringify(sources))
      await run(process.execPath, [BUILDER, sourcesFile, path.join(created, 'work'), path.join(created, 'out')])
      const out = path.join(created, 'out')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- テスト用に作った一時ディレクトリの中のパス
      const labels = await readFile(path.join(out, 'labels.txt'), 'utf8')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
      const text = await readFile(path.join(out, 'text.txt'), 'utf8')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 同上
      const guide = await readFile(path.join(out, 'guide.txt'), 'utf8')
      return { labels: labels.split('\n'), text: text.split('\n'), guide }
    })
    thenStepSync('書いた一覧が期待どおりになる', () => {
      expect(output.labels).toEqual(['取消処理', ''])
      expect(output.text).toEqual(['取消処理', '帳票の出力項目を、発注者と開発者が合意する。', ''])
      expect(output.guide).toBe('取消処理\n帳票の出力項目を、発注者と開発者が合意する。\n')
    })
  })

  it('取得したファイルの sha256 が定義と違えば、一覧を書かずに終了コード 2 で終了する', async () => {
    await explains('一覧を作る `heading-terms.mjs` のテストです。取得したファイルの sha256 が定義の値と違う場合に、終了コード 2 で終了し、標準エラーに URL と 2 つの値を書くことを確認します。')
    const created = await temporaryDirectory()
    directory = created
    const file = await givenStep('参照する文書のテキストのファイルがある', () => writeIn(created, 'guide.txt', '取消処理\n'))
    const failure = await whenStep('違う sha256 を定義して一覧を作る', async () => {
      const sources = { sources: [{ name: 'guide', files: [{ url: pathToFileURL(file).href, sha256: '0'.repeat(64) }], license: 'test' }] }
      const sourcesFile = await writeIn(created, 'sources.json', JSON.stringify(sources))
      try {
        await run(process.execPath, [BUILDER, sourcesFile, path.join(created, 'work'), path.join(created, 'out')])
      }
      catch (error) {
        return error
      }
      throw new Error('heading-terms.mjs が成功した')
    })
    thenStepSync('終了コードが 2 になり、標準エラーに sha256 の違いが出る', () => {
      expect(failure).toHaveProperty('code', 2)
      expect(JSON.stringify(failure)).toContain(`not ${'0'.repeat(64)}`)
    })
  })
})
