import { execFile } from 'node:child_process'
import { readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { promisify } from 'node:util'
import { afterEach, describe, expect, it } from 'vitest'
import { givenStep, thenStepSync, whenStep } from '../../interface-spec/src/vitest/step.ts'
import { explains } from './helpers/explains.ts'
import { temporaryDirectory, writeIn } from './helpers/temporary.ts'

const run = promisify(execFile)
const BUILDER = path.join(import.meta.dirname, '..', 'scripts', 'resources', 'heading-terms.mjs')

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
})
