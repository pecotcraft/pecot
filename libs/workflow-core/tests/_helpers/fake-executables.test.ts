/**
@module-tag component-integration
*/
import { spawnSync } from 'node:child_process'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { attachOutput } from '../../../../tools/living-docs/src/vitest/attach.js'
import { setEnvironment, useIsolatedEnvironment } from './environment.js'
import { installFakeExecutable, installFakeGh, installFakeNx, installFakeResponses, prependToPath, printNul, readFakeCalls, readFakeTokens, shellQuote, unexpectedFakeCalls } from './fake-executables.js'
import { makeTemporaryDirectory } from './temporary.js'
import { explains } from './explains.js'
import { testFeature } from './test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from './step.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

// 外の環境に隔離対象の値がある状態を作ってから、隔離の補助を通す。
// 補助の beforeEach より先に登録した beforeEach が、先に動く。
// afterEach は逆順で動く。stub の解除を補助の復元より後にするため、補助より先に登録する。
// nx の入力を確かめる pytest が代入と数えるのは、変数名を文字列で書いた stubEnv の呼び出しだけ。
const OUTSIDE_NAMES = [
  'CLAUDE_PROJECT_DIR',
  'CLAUDE_PLUGIN_DATA',
  'PLUGIN_DATA',
  'XDG_DATA_HOME',
  'HOME',
  'PECOT_GITHUB_API_URL',
  'GITHUB_GHES_TOKEN',
  'GITHUB_COM_TOKEN',
  'PECOT_GITHUB_COM_TOKEN',
  'PECOT_GITHUB_GHES_TOKEN',
  'PECOT_GITHUB_EXAMPLE_ORG_TOKEN',
]

afterEach(() => {
  vi.unstubAllEnvs()
})

beforeEach(() => {
  vi.stubEnv('CLAUDE_PROJECT_DIR', '/outside/project')
  vi.stubEnv('CLAUDE_PLUGIN_DATA', '/outside/data')
  vi.stubEnv('PLUGIN_DATA', '/outside/plugin-data')
  vi.stubEnv('XDG_DATA_HOME', '/outside/xdg')
  vi.stubEnv('HOME', '/outside/home')
  vi.stubEnv('PECOT_GITHUB_API_URL', 'http://127.0.0.1:1')
  vi.stubEnv('GITHUB_GHES_TOKEN', 'outside-ghes')
  vi.stubEnv('GITHUB_COM_TOKEN', 'outside-com')
  vi.stubEnv('PECOT_GITHUB_COM_TOKEN', 'outside-pecot-com')
  vi.stubEnv('PECOT_GITHUB_GHES_TOKEN', 'outside-pecot-ghes')
  vi.stubEnv('PECOT_GITHUB_EXAMPLE_ORG_TOKEN', 'outside-pecot-example')
  vi.stubEnv('GIT_CONFIG_NOSYSTEM', '0')
  vi.stubEnv('GIT_CONFIG_GLOBAL', '/outside/gitconfig')
})

useIsolatedEnvironment()

function run(command: string, arguments_: readonly string[]): { readonly stdout: string, readonly stderr: string, readonly status: number | null } {
  const result = spawnSync(command, [...arguments_], { encoding: 'utf8' })
  attachOutput([command, ...arguments_].join(' '), result.status ?? result.signal ?? undefined, result.stdout, result.stderr)
  return { stdout: result.stdout, stderr: result.stderr, status: result.status }
}

describe('実行ファイルのテストダブル', () => {
  it('gh auth token は token を出力し、それ以外のコマンドは終了コード 1 になる', async () => {
    await explains('`gh` のテストダブルを `installFakeGh` で用意するテストです。`gh auth token` は `token` を出力して終了コード 0 になり、`gh api x` は終了コード 1 になることを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('token を指定した gh のテストダブルを置いて、PATH の先頭に足している', () => {
      installFakeGh(bin, { token: 'ghp_x' })
      prependToPath(bin)
    })
    const results = whenStepSync('gh auth token と gh api x を動かす', () => ({ token: run('gh', ['auth', 'token']), api: run('gh', ['api', 'x']) }))
    thenStepSync('gh auth token は token を出力して終了コード 0 になり、gh api x は終了コード 1 になる', () => {
      expect(results.token).toEqual({ stdout: 'ghp_x\n', stderr: '', status: 0 })
      expect(results.api.status).toBe(1)
    })
  })

  it('token を指定しない gh は、常に終了コード 1 になる', async () => {
    await explains('`installFakeGh` を `token` なしで呼び出した場合に、`gh auth token` の終了コードが 1 になることを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('token を指定しない gh のテストダブルを置いて、PATH の先頭に足している', () => {
      installFakeGh(bin)
      prependToPath(bin)
    })
    const result = whenStepSync('gh auth token を動かす', () => run('gh', ['auth', 'token']))
    thenStepSync('終了コード 1 になる', () => {
      expect(result.status).toBe(1)
    })
  })

  it('nx は、指定した出力と終了コードを返す', async () => {
    await explains('`nx` のテストダブルを `installFakeNx` で用意するテストです。標準出力・標準エラー・終了コードを指定した場合に、`nx show projects` の実行結果が指定した値と一致することを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('標準出力・標準エラー・終了コードを指定した nx のテストダブルを置いて、PATH の先頭に足している', () => {
      installFakeNx(bin, { stdout: '{"projects":[]}', stderr: 'warn', exitCode: 3 })
      prependToPath(bin)
    })
    const result = whenStepSync('nx show projects を動かす', () => run('nx', ['show', 'projects']))
    thenStepSync('指定した出力と終了コードを返す', () => {
      expect(result).toEqual({ stdout: '{"projects":[]}', stderr: 'warn', status: 3 })
    })
  })

  it('決めた引数にだけ応答し、ほかの引数の呼び出しは終了コード 97 になり、記録される', async () => {
    await explains('決めた引数にだけ応答する実行ファイルを `installFakeResponses` で用意するテストです。文字列が一致する引数と、パターンに一致する引数には応答し、ほかの引数の呼び出しは終了コード 97 になり、`unexpectedFakeCalls` で読み取れることを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('2 とおりの引数に応答する git のテストダブルを置いて、PATH の先頭に足している', () => {
      installFakeResponses(bin, 'git', [
        { pattern: shellQuote('ls-files -z -- *.md'), body: printNul(['a b.md', 'c.md']) },
        { pattern: '\'diff \'*', body: 'exit 1' },
      ])
      prependToPath(bin)
    })
    const results = whenStepSync('応答を決めた 2 つの引数と、決めていない引数で動かす', () => ({
      list: run('git', ['ls-files', '-z', '--', '*.md']),
      diff: run('git', ['diff', '--exit-code']),
      other: run('git', ['ls-files', '-z', '--', 'a.md']),
    }))
    thenStepSync('決めた呼び出しだけに応答し、決めていない呼び出しは終了コード 97 になって記録される', () => {
      expect(results.list).toEqual({ stdout: 'a b.md\0c.md\0', stderr: '', status: 0 })
      expect(results.diff.status).toBe(1)
      expect(results.other.status).toBe(97)
      expect(unexpectedFakeCalls(bin, 'git')).toEqual(['ls-files -z -- a.md'])
    })
  })

  it('呼び出しの引数を記録し、空白・引用符・バックスラッシュを含んでも崩れない', async () => {
    await explains('実行ファイルのテストダブルの呼び出しの記録のテストです。空白・引用符・バックスラッシュを含む引数と、引数なしの呼び出しが、そのまま `readFakeCalls` で読み取れることを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('何もしない実行ファイルのテストダブルを置いて、PATH の先頭に足している', () => {
      installFakeExecutable(bin, 'tool', 'exit 0\n')
      prependToPath(bin)
    })
    whenStepSync('空白・引用符・バックスラッシュを含む引数で動かす', () => {
      run('tool', ['a b', 'say "hi"', String.raw`back\slash`])
    })
    whenStepSync('引数なしで動かす', () => {
      run('tool', [])
    })
    const calls = whenStepSync('呼び出しの記録を読む', () => readFakeCalls(bin, 'tool'))
    thenStepSync('引数がそのまま記録されている', () => {
      expect(calls).toEqual([['a b', 'say "hi"', String.raw`back\slash`], []])
    })
  })

  it('改行を含む引数も、1 回の呼び出しを 1 行の JSON で記録する', async () => {
    await explains('実行ファイルのテストダブルの呼び出しの記録のテストです。途中と末尾に改行を含む引数が、`readFakeCalls` でそのまま読み取れることを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('何もしない実行ファイルのテストダブルを置いて、PATH の先頭に足している', () => {
      installFakeExecutable(bin, 'tool', 'exit 0\n')
      prependToPath(bin)
    })
    whenStepSync('改行を含む引数で動かし、続けて引数 1 つで動かす', () => {
      run('tool', ['title\n\nsay "hi"\n', ''])
      run('tool', ['next'])
    })
    const calls = whenStepSync('呼び出しの記録を読む', () => readFakeCalls(bin, 'tool'))
    thenStepSync('改行を含む引数がそのまま記録されている', () => {
      expect(calls).toEqual([['title\n\nsay "hi"\n', ''], ['next']])
    })
  })

  it('呼び出しごとの GH_TOKEN を呼び出しの順に記録し、環境変数が無い呼び出しは空文字列にする', async () => {
    await explains('実行ファイルのテストダブルが受け取ったトークンの記録のテストです。`GH_TOKEN` がある呼び出しと無い呼び出しが、`readFakeTokens` で呼び出しの順に読み取れることを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    givenStepSync('何もしない gh のテストダブルを置いて、PATH の先頭に足している', () => {
      installFakeExecutable(bin, 'gh', 'exit 0\n')
      prependToPath(bin)
    })
    whenStepSync('GH_TOKEN のある環境と無い環境で、1 回ずつ動かす', () => {
      setEnvironment({ GH_TOKEN: 'ghp_x' })
      run('gh', ['pr', 'view'])
      setEnvironment({ GH_TOKEN: undefined })
      run('gh', ['pr', 'list'])
    })
    const tokens = whenStepSync('トークンの記録を読む', () => readFakeTokens(bin, 'gh'))
    thenStepSync('1 件目がトークンの値、2 件目が空文字列になる', () => {
      expect(tokens).toEqual(['ghp_x', ''])
    })
  })

  it('呼び出されていない場合は、空の記録を返す', async () => {
    await explains('`readFakeCalls` のテストです。実行ファイルのテストダブルが呼び出されていない場合に、空の配列を返すことを確認します。')
    const bin = givenStepSync('実行ファイルのテストダブルを呼び出していない一時ディレクトリがある', () => makeTemporaryDirectory())
    const calls = whenStepSync('呼び出しの記録を読む', () => readFakeCalls(bin, 'gh'))
    thenStepSync('空の記録を返す', () => {
      expect(calls).toEqual([])
    })
  })

  it('prependToPath は、PATH の先頭にディレクトリを追加する', async () => {
    await explains('`prependToPath` のテストです。指定したディレクトリが `PATH` の先頭に追加されることを確認します。')
    const bin = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    whenStepSync('PATH の先頭に足す', () => {
      prependToPath(bin)
    })
    const pathValue = whenStepSync('PATH を読む', () => process.env['PATH'])
    thenStepSync('PATH の先頭にそのディレクトリがある', () => {
      expect(pathValue?.startsWith(`${bin}${path.delimiter}`)).toBe(true)
    })
  })
})

describe('env の隔離', () => {
  it('隔離の対象の環境変数は、外の環境に値があっても、各テストの前に外れている', async () => {
    await explains('環境変数の隔離のテストです。外の環境に値がある隔離対象の環境変数（`HOME` や `GITHUB_COM_TOKEN` など）が、各テストの開始時に存在しないことを確認します。')
    const names = givenStepSync('外の環境に値がある隔離対象の環境変数の名前がある', () => OUTSIDE_NAMES)
    const present = whenStepSync('現在の環境変数の名前を読む', () => Object.keys(process.env))
    thenStepSync('隔離対象の環境変数が存在しない', () => {
      for (const name of names) {
        expect(present).not.toContain(name)
      }
    })
  })

  it('製品が標準で使う PECOT_GITHUB_<ホスト>_TOKEN も、各テストの前に外れている', async () => {
    await explains('環境変数の隔離のテストです。製品が標準で読む `PECOT_GITHUB_<ホスト>_TOKEN` 形式の環境変数が、各テストの開始時に存在しないことを確認します。')
    givenStepSync('外の環境に PECOT_GITHUB_<ホスト>_TOKEN の値がある', () => {
      expect(OUTSIDE_NAMES).toContain('PECOT_GITHUB_COM_TOKEN')
    })
    const tokens = whenStepSync('現在の環境変数を読む', () => ({
      com: process.env['PECOT_GITHUB_COM_TOKEN'],
      ghes: process.env['PECOT_GITHUB_GHES_TOKEN'],
      example: process.env['PECOT_GITHUB_EXAMPLE_ORG_TOKEN'],
    }))
    thenStepSync('PECOT_GITHUB_<ホスト>_TOKEN の環境変数が存在しない', () => {
      expect(tokens.com).toBeUndefined()
      expect(tokens.ghes).toBeUndefined()
      expect(tokens.example).toBeUndefined()
    })
  })

  it('隔離の後は、git がシステムと利用者の設定を読み込まない値になる', async () => {
    await explains('環境変数の隔離のテストです。`GIT_CONFIG_NOSYSTEM` が `1`、`GIT_CONFIG_GLOBAL` が `/dev/null` に設定されることを確認します。')
    givenStepSync('外の環境で git の設定の環境変数に別の値がある', () => {
      expect(OUTSIDE_NAMES).toContain('HOME')
    })
    const values = whenStepSync('現在の環境変数を読む', () => ({ system: process.env['GIT_CONFIG_NOSYSTEM'], global: process.env['GIT_CONFIG_GLOBAL'] }))
    thenStepSync('git がシステムと利用者の設定を読み込まない値になっている', () => {
      expect(values.system).toBe('1')
      expect(values.global).toBe('/dev/null')
    })
  })

  it('setEnvironment で設定した値は次のテストに残らない（1 つ目）', async () => {
    await explains('`setEnvironment` で設定した値の復元を調べる 2 つのテストのうち、1 つ目です。`HOME` と `GITHUB_COM_TOKEN` を設定した場合に、`HOME` に設定した値が読み取れることを確認します。')
    const values = givenStepSync('HOME と GITHUB_COM_TOKEN に設定する値がある', () => ({ HOME: '/leak', GITHUB_COM_TOKEN: 'secret' }))
    whenStepSync('環境変数を設定する', () => {
      setEnvironment(values)
    })
    const home = whenStepSync('HOME を読む', () => process.env['HOME'])
    thenStepSync('設定した HOME が読み取れる', () => {
      expect(home).toBe('/leak')
    })
  })

  it('setEnvironment で設定した値は次のテストに残らない（2 つ目）', async () => {
    await explains('`setEnvironment` で設定した値の復元を調べる 2 つのテストのうち、2 つ目です。前のテストで設定した `HOME` と `GITHUB_COM_TOKEN` が、このテストの開始時に存在しないことを確認します。')
    givenStepSync('前のテストが HOME と GITHUB_COM_TOKEN を設定している', () => {
      expect(OUTSIDE_NAMES).toContain('GITHUB_COM_TOKEN')
    })
    const values = whenStepSync('HOME と GITHUB_COM_TOKEN を読む', () => ({ home: process.env['HOME'], token: process.env['GITHUB_COM_TOKEN'] }))
    thenStepSync('どちらも存在しない', () => {
      expect(values.home).toBeUndefined()
      expect(values.token).toBeUndefined()
    })
  })

  it('undefined を指定すると、設定済みの環境変数を外す', async () => {
    await explains('`setEnvironment` のテストです。値に `undefined` を指定した場合に、設定済みの環境変数が外れることを確認します。')
    givenStepSync('HOME を設定している', () => {
      setEnvironment({ HOME: '/x' })
    })
    whenStepSync('HOME に undefined を指定して設定する', () => {
      setEnvironment({ HOME: undefined })
    })
    const home = whenStepSync('HOME を読む', () => process.env['HOME'])
    thenStepSync('HOME が外れている', () => {
      expect(home).toBeUndefined()
    })
  })
})
