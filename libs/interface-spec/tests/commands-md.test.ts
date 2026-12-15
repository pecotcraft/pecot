import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { run } from '../src/cli.js'
import { COMMANDS_MD_PATH, REGENERATE_COMMAND } from '../src/commands-md.js'
import { renderCommandsMd } from '../src/domain/commands-md.js'
import { generatedFileSchema } from '../src/domain/schema.js'
import type { GeneratedFile } from '../src/domain/schema.js'
import { materialize } from './helpers/repository.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'

const GENERATED = 'plugins/pecot-workflow/interface/generated.json'

async function call(...argv: string[]): Promise<{ code: number, stdout: string, stderr: string }> {
  const stdout: string[] = []
  const stderr: string[] = []
  const code = await run(argv, {
    stdout: (text) => {
      stdout.push(text)
    },
    stderr: (text) => {
      stderr.push(text)
    },
  })
  return { code, stdout: stdout.join(''), stderr: stderr.join('') }
}

async function fixtureFile(root: string): Promise<GeneratedFile> {
  const text = await readFile(path.join(root, GENERATED), 'utf8')
  return generatedFileSchema.parse(JSON.parse(text))
}

const STALE = `error: ${COMMANDS_MD_PATH} is stale\n  run: ${REGENERATE_COMMAND}\n`

const EXPECTED = [
  '<!-- このファイルは生成物です。手で直さず、`CMD` で作り直してください。 -->',
  '',
  '# ツール一覧',
  '',
  '入力と詳しい振る舞いは、MCP のツールの定義（tools/list）で確かめてください。',
  '',
  '## issue',
  '',
  '| ツール | 説明 |',
  '| --- | --- |',
  '| `issue_create` | Create an issue |',
  '| `issue_old` | Old way to create an issue（非推奨） |',
  '| `issue_quick` | Create an issue \\| open \\<branch> at once |',
  '',
  '## pr',
  '',
  '| ツール | 説明 |',
  '| --- | --- |',
  '| `pr_create` | Create a pull request |',
  '',
  '## その他',
  '',
  '| ツール | 説明 |',
  '| --- | --- |',
  '| `add-to-project` | Add an issue to the board |',
  '| `create-branch` | Create a branch |',
  '',
].join('\n')

describe('commands-md', () => {
  it('ツールを名前の最初の語の順にまとめ、語が 1 つのものを最後の「その他」にまとめて出力する', async () => {
    await explains('定義書から `commands.md` の本文を作成する `renderCommandsMd` のテストです。ツールが名前の最初の語ごとの表に並び、語が 1 つのツールが最後の「その他」の表にまとまることを確認します。')
    const file = await givenStep('名前の最初の語の違うツールと、語が 1 つのツールを持つ定義書がある', async () => await fixtureFile(await materialize('commands-md')))
    const text = whenStepSync('定義書から commands.md の本文を作成する', () => renderCommandsMd(file, 'CMD'))
    thenStepSync('最初の語ごとの表と、最後の「その他」の表を出力する', () => {
      expect(text).toBe(EXPECTED)
    })
  })

  it('非表示にした項目と MCP の面を持たない項目を、commands.md に出力しない', async () => {
    await explains('定義書から `commands.md` の本文を作成する `renderCommandsMd` のテストです。`hidden` の項目と、MCP の面を持たず action だけの項目が、出力に含まれないことを確認します。')
    const file = await givenStep('非表示の項目と、MCP の面を持たない項目を含む定義書がある', async () => await fixtureFile(await materialize('commands-md')))
    const text = whenStepSync('定義書から commands.md の本文を作成する', () => renderCommandsMd(file, 'CMD'))
    thenStepSync('非表示の項目と、MCP の面を持たない項目を出力しない', () => {
      expect(text).not.toContain('internal')
      expect(text).not.toContain('action only')
    })
  })

  it('commands.md が定義書から作成した内容と一致していると、何も出力せず 0 で終了する', async () => {
    await explains('`interface-spec commands-md --check` コマンドのテストです。`--write` で作成した `commands.md` に対して `--check` を実行した場合、何も出力せず、終了コード 0 で終了することを確認します。')
    const root = await givenStep('定義書のリポジトリがある', () => materialize('commands-md'))
    await givenStep('--write で commands.md を作成してある', async () => {
      await call('commands-md', '--write', '--root', root)
    })
    const result = await whenStep('commands-md --check を実行する', () => call('commands-md', '--check', '--root', root))
    thenStepSync('何も出力せず、終了コード 0 で終了する', () => {
      expect(result).toEqual({ code: 0, stdout: '', stderr: '' })
    })
  })

  it('定義書の説明を変えると、stale の 2 行を出力し、1 で終了する', async () => {
    await explains('`interface-spec commands-md --check` コマンドのテストです。`generated.json` の説明を変更した場合に、`commands.md` が古いことを示す 2 行を標準エラーへ出力し、終了コード 1 で終了することを確認します。')
    const root = await givenStep('定義書のリポジトリがある', () => materialize('commands-md'))
    await givenStep('--write で commands.md を作成してある', async () => {
      await call('commands-md', '--write', '--root', root)
    })
    await givenStep('generated.json の最初の項目の説明を変更してある', async () => {
      const file = await fixtureFile(root)
      const [first] = file.entries
      if (first === undefined) throw new Error('fixture has no entries')
      first.description = 'Changed'
      await writeFile(path.join(root, GENERATED), JSON.stringify(file))
    })
    const result = await whenStep('commands-md --check を実行する', () => call('commands-md', '--check', '--root', root))
    thenStepSync('stale の 2 行を出力し、終了コード 1 で終了する', () => {
      expect(result).toEqual({ code: 1, stdout: '', stderr: STALE })
    })
  })

  it('commands.md が存在しないと、stale の 2 行を出力し、1 で終了する', async () => {
    await explains('`interface-spec commands-md --check` コマンドのテストです。`commands.md` を削除した場合に、`commands.md` が古いことを示す 2 行を標準エラーへ出力し、終了コード 1 で終了することを確認します。')
    const root = await givenStep('定義書のリポジトリがある', () => materialize('commands-md'))
    await givenStep('commands.md を削除してある', async () => {
      await rm(path.join(root, COMMANDS_MD_PATH))
    })
    const result = await whenStep('commands-md --check を実行する', () => call('commands-md', '--check', '--root', root))
    thenStepSync('stale の 2 行を出力し、終了コード 1 で終了する', () => {
      expect(result).toEqual({ code: 1, stdout: '', stderr: STALE })
    })
  })

  it('commands.md が古い内容だと、commands-md --write は commands.md を作り直し、updated を出力して 0 で終了する', async () => {
    await explains('`interface-spec commands-md --write` コマンドのテストです。古い内容の `commands.md` がある場合に、定義書から作成した内容に書き換え、`updated:` の行を出力し、終了コード 0 で終了することを確認します。')
    const root = await givenStep('定義書のリポジトリがある', () => materialize('commands-md'))
    await givenStep('古い内容の commands.md を作成してある', async () => {
      await writeFile(path.join(root, COMMANDS_MD_PATH), 'stale\n')
    })
    const { result, written } = await whenStep('commands-md --write を実行する', async () => {
      const updated = await call('commands-md', '--write', '--root', root)
      return { result: updated, written: await readFile(path.join(root, COMMANDS_MD_PATH), 'utf8') }
    })
    thenStepSync('updated を出力して commands.md を作り直し、終了コード 0 で終了する', () => {
      expect(result).toEqual({ code: 0, stdout: `updated: ${COMMANDS_MD_PATH}\n`, stderr: '' })
      expect(written).toBe(EXPECTED.replace('CMD', () => REGENERATE_COMMAND))
    })
  })

  it('commands.md が定義書から作成した内容と一致していると、commands-md --write は何も出力せず 0 で終了する', async () => {
    await explains('`interface-spec commands-md --write` コマンドのテストです。`--write` で作成した直後の `commands.md` に対してもう一度 `--write` を実行した場合に、何も出力せず、終了コード 0 で終了することを確認します。')
    const root = await givenStep('定義書のリポジトリがある', () => materialize('commands-md'))
    await givenStep('--write で commands.md を作成してある', async () => {
      await call('commands-md', '--write', '--root', root)
    })
    const result = await whenStep('commands-md --write を実行する', () => call('commands-md', '--write', '--root', root))
    thenStepSync('何も出力せず、終了コード 0 で終了する', () => {
      expect(result).toEqual({ code: 0, stdout: '', stderr: '' })
    })
  })

  it.for([
    { name: '--check と --write の両方', argv: ['commands-md', '--check', '--write'] },
    { name: 'どちらも', argv: ['commands-md'] },
    { name: '知らない引数', argv: ['commands-md', '--check', '--unknown'] },
    { name: '値の無い --root', argv: ['commands-md', '--check', '--root'] },
    { name: 'validate への余分な引数', argv: ['validate', '--check'] },
  ])('commands-md に $name を渡すと、使い方を出力し、2 で終了する', async ({ name, argv }) => {
    await explains(`\`interface-spec commands-md\` コマンドの引数の検証のテストです。\`${name}\` を渡した場合に、使い方を標準エラーへ出力し、終了コード 2 で終了することを確認します。`)
    givenStepSync('使い方に合わない引数がある', () => argv)
    const result = await whenStep('引数を渡してコマンドを実行する', () => call(...argv))
    thenStepSync('使い方を標準エラーに出力し、終了コード 2 で終了する', () => {
      expect(result.code).toBe(2)
      expect(result.stderr).toMatch(/^usage: interface-spec validate .*\n {7}interface-spec links .*\n {7}interface-spec commands-md .*\n {7}interface-spec requirements .*\n {7}interface-spec field-map\n$/u)
    })
  })

  it.for([
    { name: 'generated.json が無い', prepare: async (root: string) => rm(path.join(root, GENERATED)), message: `${GENERATED}: ENOENT` },
    { name: 'generated.json が JSON でない', prepare: async (root: string) => writeFile(path.join(root, GENERATED), '{'), message: `${GENERATED}: is not valid JSON` },
    { name: 'generated.json が形式に合わない', prepare: async (root: string) => writeFile(path.join(root, GENERATED), '{}'), message: `${GENERATED}: does not match the generated file format` },
    {
      name: 'commands.md が読めない',
      prepare: async (root: string) => {
        await rm(path.join(root, COMMANDS_MD_PATH))
        await mkdir(path.join(root, COMMANDS_MD_PATH))
      },
      message: `${COMMANDS_MD_PATH}: EISDIR`,
    },
  ])('$name と、エラーを 1 行出力し、2 で終了する', async ({ name, prepare, message }) => {
    await explains(`\`interface-spec commands-md --check\` コマンドのテストです。入力のファイルが「${name}」状態の場合に、原因を示すエラーを標準エラーへ 1 行出力し、終了コード 2 で終了することを確認します。`)
    const root = await givenStep('定義書のリポジトリがある', () => materialize('commands-md'))
    await givenStep('入力のファイルが、読み込めない状態になっている', async () => {
      await prepare(root)
    })
    const result = await whenStep('commands-md --check を実行する', () => call('commands-md', '--check', '--root', root))
    thenStepSync('原因を示すエラーを 1 行出力し、終了コード 2 で終了する', () => {
      expect(result.code).toBe(2)
      expect(result.stderr.replace(root + path.sep, '')).toBe(`error: ${message}\n`)
    })
  })
})
