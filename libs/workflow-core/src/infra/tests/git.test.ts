/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { AmbiguousRepositoryError, resolveRepository } from '../../domain/repository-resolver.js'
import { installFakeExecutable, prependToPath } from '../../../tests/_helpers/fake-executables.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../tests/_helpers/environment.js'
import { createGitRepository, gitForTest } from '../../../tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import {
  GIT_TIMED_OUT,
  GitCommandError,
  activeIssueOf,
  gitCurrentBranch,
  gitRemoteUrl,
  gitRunnerFor,
  gitStdout,
  gitToplevel,
  primaryRemoteName,
  primaryRemoteRepository,
  remoteRepository,
  runGit,
} from '../git.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

useIsolatedEnvironment()

/**
PATH を git の無いディレクトリだけにする（git が見つからない環境）
*/
function withoutGit(): void {
  setEnvironment({ PATH: makeTemporaryDirectory('pecot-nogit-') })
}

describe('runGit', () => {
  it('実際の git に引数を渡して実行すると、標準出力と終了コードを返す', async () => {
    await explains('git を実行する `runGit` のテストです。実際の git リポジトリで `status --short` を実行した場合に、終了コード 0 と標準出力（`?? b.txt`）を返すことを確認します。')
    const repository = givenStepSync('未追跡のファイルを含むリポジトリを置いてある', () => {
      const created = createGitRepository({ 'a.txt': 'x' })
      writeFileSync(path.join(created, 'b.txt'), 'y')
      return created
    })
    const result = whenStepSync('git status を実行する', () => runGit(['status', '--short'], { cwd: repository, check: true }))
    thenStepSync('終了コード 0 と未追跡のファイルの一覧を標準出力に返す', () => {
      expect(result).toEqual({ exitCode: 0, stdout: '?? b.txt\n', stderr: '' })
    })
  })

  it('cwd を指定しない場合は、呼び出し元の作業ディレクトリで git を実行する', async () => {
    await explains('`runGit` のテストです。`cwd` を指定しない場合に、呼び出し元の作業ディレクトリで git が実行されることを確認します。')
    givenStepSync('作業ディレクトリを出す git のテストダブルがある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'pwd\n')
      prependToPath(bin)
    })
    const result = whenStepSync('cwd を指定せずに git を実行する', () => runGit(['status']))
    thenStepSync('標準出力が現在の作業ディレクトリのパスになる', () => {
      expect(result.stdout.trim()).toBe(process.cwd())
    })
  })

  it('stripGitEnvironment を指定すると、GIT_ で始まる環境変数を除き、ほかの変数は残す', async () => {
    await explains('`runGit` のテストです。`stripGitEnvironment` を指定した場合は、`GIT_` で始まる環境変数だけを git に渡さず、`PECOT_TEST_KEEP` などのほかの変数は渡すことを確認します。')
    givenStepSync('環境変数を出す git のテストダブルと環境変数がある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'env\n')
      prependToPath(bin)
      setEnvironment({ GIT_DIR: '/elsewhere/.git', PECOT_TEST_KEEP: '1' })
    })
    const shown = whenStepSync('git を実行する', () => ({ stripped: runGit(['x'], { stripGitEnvironment: true }).stdout, plain: runGit(['x']).stdout }))
    thenStepSync('除去した場合、GIT_ の環境変数が消えて PECOT_TEST_KEEP を残す。除去しない場合、GIT_DIR を渡す', () => {
      expect(shown.stripped).not.toMatch(/^GIT_/mu)
      expect(shown.stripped).toContain('PECOT_TEST_KEEP=1')
      expect(shown.plain).toContain('GIT_DIR=/elsewhere/.git')
    })
  })

  it('env を指定すると、現在の環境変数に重ねて git に渡す', async () => {
    await explains('`runGit` のテストです。`env` を指定した場合に、指定した `GIT_TERMINAL_PROMPT` と現在の環境変数（`PECOT_TEST_KEEP`）の両方が git に渡ることを確認します。')
    givenStepSync('環境変数を出す git のテストダブルと環境変数がある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'env\n')
      prependToPath(bin)
      setEnvironment({ PECOT_TEST_KEEP: '1' })
    })
    const shown = whenStepSync('env を指定して git を実行する', () => runGit(['x'], { env: { GIT_TERMINAL_PROMPT: '0' } }).stdout)
    thenStepSync('指定した GIT_TERMINAL_PROMPT と元の PECOT_TEST_KEEP が渡る', () => {
      expect(shown).toMatch(/^GIT_TERMINAL_PROMPT=0$/mu)
      expect(shown).toContain('PECOT_TEST_KEEP=1')
    })
  })

  it('時間切れになると、git を停止し、終了コード GIT_TIMED_OUT の結果を返す', async () => {
    await explains('`runGit` のテストです。`timeoutMilliseconds` を超えて git の実行が続く場合に、git を停止し、終了コードが `GIT_TIMED_OUT` の結果を返すことを確認します。')
    givenStepSync('止まらない git のテストダブルがある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'exec sleep 5\n')
      prependToPath(bin)
    })
    const result = whenStepSync('時間切れを指定して git を実行する', () => runGit(['x'], { timeoutMilliseconds: 200 }))
    thenStepSync('時間切れの終了コードと空の出力を返す', () => {
      expect(result).toEqual({ exitCode: GIT_TIMED_OUT, stdout: '', stderr: '' })
    })
  })

  it('出力の改行が CRLF や CR の場合は、改行を LF に統一して返す', async () => {
    await explains('`runGit` のテストです。標準出力に `\\r\\n` と `\\r` が含まれる場合に、改行がすべて `\\n` に統一されることを確認します。')
    givenStepSync('CRLF と CR を出す git のテストダブルがある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'printf \'a\\r\\nb\\rc\\n\'\n')
      prependToPath(bin)
    })
    const result = whenStepSync('git を実行する', () => runGit(['x']))
    thenStepSync('標準出力が 3 行の内容になる', () => {
      expect(result.stdout).toBe('a\nb\nc\n')
    })
  })

  it('check を指定して git が 0 以外で終了すると、終了コードと標準エラーを持つ GitCommandError を発生させる', async () => {
    await explains('`runGit` のテストです。`check` を指定し、git リポジトリの外で `rev-parse` が失敗した場合に、終了コード 128 と標準エラーを持つ `GitCommandError` が発生することを確認します。')
    const outside = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    const caught = whenStepSync('リポジトリの外で check を指定して git を実行する', () => {
      let thrown: unknown
      try {
        runGit(['rev-parse', '--show-toplevel'], { cwd: outside, check: true, stripGitEnvironment: true })
      }
      catch (error: unknown) {
        thrown = error
      }
      return thrown
    })
    thenStepSync('GitCommandError が発生する', () => {
      expect(caught).toBeInstanceOf(GitCommandError)
    })
    thenStepSync('終了コード 128 と、標準エラーとメッセージを持つ', () => {
      if (!(caught instanceof GitCommandError)) return
      expect(caught.exitCode).toBe(128)
      expect(caught.stderr).toContain('not a git repository')
      expect(caught.message).toBe('Command [\'git\', \'rev-parse\', \'--show-toplevel\'] returned non-zero exit status 128.')
    })
  })

  it('check を指定しない場合は、git が 0 以外で終了しても、その結果を返す', async () => {
    await explains('`runGit` のテストです。`check` を指定せず、git リポジトリの外でコマンドを実行した場合に、例外を発生させず、0 以外の終了コードを返すことを確認します。')
    const outside = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    const result = whenStepSync('リポジトリの外で git を実行する', () => runGit(['rev-parse', '--is-inside-work-tree'], { cwd: outside, stripGitEnvironment: true }))
    thenStepSync('終了コードが 0 以外になる', () => {
      expect(result.exitCode).not.toBe(0)
    })
  })

  it('git が存在しない場合は、OSError と同じ文の例外を発生させる', async () => {
    await explains('`runGit` のテストです。git が `PATH` に存在しない場合は、`[Errno 2] No such file or directory: \'git\'` のメッセージで例外が発生することを確認します。')
    givenStepSync('git が見つからない環境になっている', () => {
      withoutGit()
    })
    const outcome = whenStepSync('git を実行する', () => outcomeOf(() => runGit(['status'])))
    thenStepSync('OSError と同じ文のメッセージの例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('[Errno 2] No such file or directory: \'git\'')
    })
  })

  it('cwd が存在しない場合は、例外を発生させる', async () => {
    await explains('`runGit` のテストです。`cwd` に存在しないディレクトリを指定した場合は、`No such file or directory` を含む例外が発生することを確認します。')
    const cwd = givenStepSync('存在しないディレクトリのパスがある', () => '/nonexistent/dir/for/pecot')
    const outcome = whenStepSync('そのディレクトリを cwd にして git を実行する', () => outcomeOf(() => runGit(['status'], { cwd })))
    thenStepSync('No such file or directory を含む例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(/No such file or directory/u)
    })
  })
})

describe('gitToplevel', () => {
  it('サブディレクトリから実行すると、git リポジトリのルートを返す', async () => {
    await explains('git リポジトリのルートを返す `gitToplevel` のテストです。`cwd` に実際のリポジトリのサブディレクトリを指定した場合は、リポジトリのルートを返すことを確認します。')
    const { repository, subdirectory } = givenStepSync('サブディレクトリのあるリポジトリがある', () => {
      const created = createGitRepository()
      const sub = path.join(created, 'a', 'b')
      mkdirSync(sub, { recursive: true })
      return { repository: created, subdirectory: sub }
    })
    const top = whenStepSync('サブディレクトリからルートを求める', () => gitToplevel({ cwd: subdirectory }))
    thenStepSync('リポジトリのルートのパスを返す', () => {
      expect(top).toBe(repository)
    })
  })

  it('GIT_DIR が別の場所を指していても、stripGitEnvironment を指定すれば cwd を基準に解決する', async () => {
    await explains('`gitToplevel` のテストです。`GIT_DIR` が存在しない場所を指していても、`stripGitEnvironment` を指定した場合は、`cwd` を基準にしたルートを返すことを確認します。')
    const { repository, subdirectory } = givenStepSync('サブディレクトリのあるリポジトリと GIT_DIR がある', () => {
      const created = createGitRepository()
      const sub = path.join(created, 'a')
      mkdirSync(sub)
      setEnvironment({ GIT_DIR: path.join(created, 'nonexistent.git') })
      return { repository: created, subdirectory: sub }
    })
    const top = whenStepSync('stripGitEnvironment を指定してルートを求める', () => gitToplevel({ cwd: subdirectory, stripGitEnvironment: true }))
    thenStepSync('リポジトリのルートのパスを返す', () => {
      expect(top).toBe(repository)
    })
  })

  it('リポジトリの外では、undefined を返す', async () => {
    await explains('`gitToplevel` のテストです。`cwd` に git リポジトリの外を指定した場合は、`undefined` を返すことを確認します。')
    const outside = givenStepSync('git リポジトリの外の一時ディレクトリがある', () => makeTemporaryDirectory())
    const top = whenStepSync('リポジトリの外でルートを求める', () => gitToplevel({ cwd: outside, stripGitEnvironment: true }))
    thenStepSync('結果を返さない', () => {
      expect(top).toBeUndefined()
    })
  })

  it('git が存在しない場合は、undefined を返す', async () => {
    await explains('`gitToplevel` のテストです。git が `PATH` に存在しない場合は、`undefined` を返すことを確認します。')
    givenStepSync('git が見つからない環境になっている', () => {
      withoutGit()
    })
    const top = whenStepSync('ルートを求める', () => gitToplevel())
    thenStepSync('結果を返さない', () => {
      expect(top).toBeUndefined()
    })
  })

  it('git に実行権限がない場合は、undefined を返さず例外を発生させる', async () => {
    await explains('`gitToplevel` のテストです。git に実行権限がない場合に、`undefined` を返さず、`[Errno 13] Permission denied` を含む例外が発生することを確認します。')
    givenStepSync('実行権限の無い git だけが PATH にある', () => {
      const bin = makeTemporaryDirectory('pecot-noexec-')
      writeFileSync(path.join(bin, 'git'), '#!/bin/sh\nexit 0\n')
      chmodSync(path.join(bin, 'git'), 0o644)
      setEnvironment({ PATH: bin })
    })
    const outcome = whenStepSync('ルートを求める', () => outcomeOf(() => gitToplevel()))
    thenStepSync('Permission denied を含む例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('[Errno 13] Permission denied')
    })
  })
})

describe('gitRemoteUrl', () => {
  it('origin の URL を返す', async () => {
    await explains('リモートの URL を返す `gitRemoteUrl` のテストです。`origin` を登録したリポジトリの場合に、その URL を返すことを確認します。')
    const repository = givenStepSync('origin を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'https://github.com/owner/repo.git'])
      return created
    })
    const url = whenStepSync('remote の URL を求める', () => gitRemoteUrl(repository))
    thenStepSync('設定した remote の URL を返す', () => {
      expect(url).toBe('https://github.com/owner/repo.git')
    })
  })

  it('remote 名を指定すると、その remote の URL を返し、指定しなければ undefined を返す', async () => {
    await explains('`gitRemoteUrl` のテストです。remote 名（`upstream`）を指定した場合にその URL を返し、`origin` が存在せず remote 名も指定しない場合に `undefined` を返すことを確認します。')
    const repository = givenStepSync('upstream を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'upstream', 'u'])
      return created
    })
    const urls = whenStepSync('remote の URL を求める', () => ({ named: gitRemoteUrl(repository, 'upstream'), unnamed: gitRemoteUrl(repository) }))
    thenStepSync('名前を指定した remote の URL を返し、指定しない場合は undefined を返す', () => {
      expect(urls.named).toBe('u')
      expect(urls.unnamed).toBeUndefined()
    })
  })

  it('リポジトリの外では、undefined を返す', async () => {
    await explains('`gitRemoteUrl` のテストです。git リポジトリの外を指定した場合に、`undefined` を返すことを確認します。')
    const outside = givenStepSync('git リポジトリの外の一時ディレクトリがある', () => makeTemporaryDirectory())
    const url = whenStepSync('リポジトリの外で remote の URL を求める', () => gitRemoteUrl(outside))
    thenStepSync('結果を返さない', () => {
      expect(url).toBeUndefined()
    })
  })
})

describe('gitCurrentBranch', () => {
  it('checkout したブランチの名前を返す', async () => {
    await explains('現在のブランチ名を返す `gitCurrentBranch` のテストです。`feat/x/1` をチェックアウトした場合に、そのブランチ名を返すことを確認します。')
    const repository = givenStepSync('ブランチを切ったリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['checkout', '-q', '-b', 'feat/x/1'])
      return created
    })
    const branch = whenStepSync('現在のブランチを求める', () => gitCurrentBranch(repository))
    thenStepSync('ブランチ名 feat/x/1 を返す', () => {
      expect(branch).toBe('feat/x/1')
    })
  })

  it('detached HEAD の場合は、HEAD を返す', async () => {
    await explains('`gitCurrentBranch` のテストです。detached HEAD の状態の場合に、`HEAD` を返すことを確認します。')
    const repository = givenStepSync('detached HEAD のリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['checkout', '-q', '--detach'])
      return created
    })
    const branch = whenStepSync('現在のブランチを求める', () => gitCurrentBranch(repository))
    thenStepSync('HEAD を返す', () => {
      expect(branch).toBe('HEAD')
    })
  })

  it('git が存在しない場合は、undefined を返す', async () => {
    await explains('`gitCurrentBranch` のテストです。git が `PATH` に存在しない場合は、`undefined` を返すことを確認します。')
    const repository = givenStepSync('リポジトリがあり、git が見つからない環境になっている', () => {
      const created = createGitRepository()
      withoutGit()
      return created
    })
    const branch = whenStepSync('現在のブランチを求める', () => gitCurrentBranch(repository))
    thenStepSync('結果を返さない', () => {
      expect(branch).toBeUndefined()
    })
  })
})

describe('remoteRepository', () => {
  it.each([
    ['git@github.com:owner/repo.git', 'github.com', 'owner', 'repo'],
    ['https://github.com/owner/repo.git', 'github.com', 'owner', 'repo'],
    ['https://ghes.example.com/acme-labs/my.repo.git', 'ghes.example.com', 'acme-labs', 'my.repo'],
    ['ssh://git@ghes.example.com/acme-labs/aist-plugin.git', 'ghes.example.com', 'acme-labs', 'aist-plugin'],
  ])('origin の URL が %j の場合は、host・owner・repository に分解する', async (url, host, owner, repository) => {
    await explains(`リモートの URL を分解する \`remoteRepository\` のテストです。\`origin\` の URL が \`${url}\` の場合に、\`${host}\` と \`${owner}/${repository}\` に分解して返すことを確認します。`)
    const directory = givenStepSync('origin を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', url])
      return created
    })
    const parsed = whenStepSync('URL を分解する', () => remoteRepository(directory, 'origin'))
    thenStepSync('host、owner、repository に分解して返す', () => {
      expect(parsed).toEqual({ host, owner, repository })
    })
  })

  it('URL の形式が不正な場合は、undefined を返す', async () => {
    await explains('`remoteRepository` のテストです。`origin` の URL が `invalid` のように不正な形式の場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('不正な URL の origin を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'invalid'])
      return created
    })
    const parsed = whenStepSync('URL を分解する', () => remoteRepository(directory, 'origin'))
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })

  it('remote が存在しない場合は、undefined を返す', async () => {
    await explains('`remoteRepository` のテストです。指定した remote が存在しない場合に、`undefined` を返すことを確認します。')
    const repository = givenStepSync('remote の無いリポジトリがある', () => createGitRepository())
    const parsed = whenStepSync('origin の URL を分解する', () => remoteRepository(repository, 'origin'))
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })
})

describe('primaryRemoteName', () => {
  it('origin が存在する場合は、ほかの remote が先に並んでいても origin を返す', async () => {
    await explains('主となる remote の名前を返す `primaryRemoteName` のテストです。`a-first` と `origin` が登録されている場合に、`origin` を返すことを確認します。')
    const directory = givenStepSync('2 つの remote を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'a-first', 'https://github.com/o/a.git'])
      gitForTest(created, ['remote', 'add', 'origin', 'https://github.com/o/b.git'])
      return created
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName(directory))
    thenStepSync('origin を返す', () => {
      expect(name).toBe('origin')
    })
  })

  it('origin が存在しない場合は、最初の remote を返す', async () => {
    await explains('`primaryRemoteName` のテストです。`origin` が存在せず `upstream` と `zeta` が登録されている場合に、最初の `upstream` を返すことを確認します。')
    const directory = givenStepSync('2 つの remote を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'upstream', 'https://github.com/o/a.git'])
      gitForTest(created, ['remote', 'add', 'zeta', 'https://github.com/o/b.git'])
      return created
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName(directory))
    thenStepSync('upstream を返す', () => {
      expect(name).toBe('upstream')
    })
  })

  it('remote が存在しない場合は、undefined を返す', async () => {
    await explains('`primaryRemoteName` のテストです。remote が 1 つも登録されていない場合に、`undefined` を返すことを確認します。')
    const repository = givenStepSync('remote の無いリポジトリがある', () => createGitRepository())
    const name = whenStepSync('主な remote の名前を求める', () => primaryRemoteName(repository))
    thenStepSync('結果を返さない', () => {
      expect(name).toBeUndefined()
    })
  })

  it('git の外では、undefined を返す', async () => {
    await explains('`primaryRemoteName` のテストです。git リポジトリの外を指定した場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('git の外のディレクトリがある', () => {
      const created = makeTemporaryDirectory('pecot-nogit-')
      setEnvironment({ GIT_CEILING_DIRECTORIES: path.dirname(created) })
      return created
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName(directory))
    thenStepSync('結果を返さない', () => {
      expect(name).toBeUndefined()
    })
  })

  it('git が存在しない場合は、undefined を返す', async () => {
    await explains('`primaryRemoteName` のテストです。git が `PATH` に存在しない場合は、`undefined` を返すことを確認します。')
    const repository = givenStepSync('リポジトリがあり、git が見つからない環境になっている', () => {
      const created = createGitRepository()
      withoutGit()
      return created
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName(repository))
    thenStepSync('結果を返さない', () => {
      expect(name).toBeUndefined()
    })
  })
})

describe('primaryRemoteRepository', () => {
  it('origin が存在しない場合は、最初の remote の URL を分解する', async () => {
    await explains('主となる remote の URL を分解する `primaryRemoteRepository` のテストです。`origin` が存在せず `upstream` だけがある場合に、その URL の host・owner・repository を返すことを確認します。')
    const directory = givenStepSync('upstream を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'upstream', 'git@ghes.example.com:acme/demo.git'])
      return created
    })
    const parsed = whenStepSync('主となる remote の URL を分解する', () => primaryRemoteRepository(directory))
    thenStepSync('ghes.example.com の acme/demo に分解して返す', () => {
      expect(parsed).toEqual({ host: 'ghes.example.com', owner: 'acme', repository: 'demo' })
    })
  })

  it('URL の形式が不正な場合は、undefined を返す', async () => {
    await explains('`primaryRemoteRepository` のテストです。`origin` の URL が `invalid` のように不正な形式の場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('不正な URL の origin を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'invalid'])
      return created
    })
    const parsed = whenStepSync('主となる remote の URL を分解する', () => primaryRemoteRepository(directory))
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })

  it('remote が存在しない場合は、undefined を返す', async () => {
    await explains('`primaryRemoteRepository` のテストです。remote が 1 つも登録されていない場合に、`undefined` を返すことを確認します。')
    const repository = givenStepSync('remote の無いリポジトリがある', () => createGitRepository())
    const parsed = whenStepSync('主な remote の URL を分解する', () => primaryRemoteRepository(repository))
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })
})

describe('activeIssueOf', () => {
  it('origin のリポジトリとブランチ名の末尾の番号から、作業中の Issue を返す', async () => {
    await explains('作業中の Issue を返す `activeIssueOf` のテストです。`origin` が登録され、ブランチ名が `feat/x/387` の場合に、リポジトリと Issue 番号 387 を返すことを確認します。')
    const directory = givenStepSync('origin とブランチを持つリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'https://github.com/owner/repo.git'])
      gitForTest(created, ['checkout', '-q', '-b', 'feat/x/387'])
      return created
    })
    const issue = whenStepSync('作業中の Issue を求める', () => activeIssueOf(directory))
    thenStepSync('Issue 387 とそのリポジトリを返す', () => {
      expect(issue).toEqual({ repository: { owner: 'owner', repository: 'repo' }, number: 387 })
    })
  })

  it('remote の URL の形式が不正な場合は、undefined を返す', async () => {
    await explains('`activeIssueOf` のテストです。`origin` の URL が `invalid` のように不正な形式の場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('不正な URL の origin とブランチを持つリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'invalid'])
      gitForTest(created, ['checkout', '-q', '-b', 'feat/x/387'])
      return created
    })
    const issue = whenStepSync('作業中の Issue を求める', () => activeIssueOf(directory))
    thenStepSync('結果を返さない', () => {
      expect(issue).toBeUndefined()
    })
  })

  it('remote が存在しない場合は、undefined を返す', async () => {
    await explains('`activeIssueOf` のテストです。remote が登録されていない場合に、ブランチ名に番号があっても `undefined` を返すことを確認します。')
    const directory = givenStepSync('ブランチを切った remote の無いリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['checkout', '-q', '-b', 'feat/x/387'])
      return created
    })
    const issue = whenStepSync('作業中の Issue を求める', () => activeIssueOf(directory))
    thenStepSync('結果を返さない', () => {
      expect(issue).toBeUndefined()
    })
  })

  it('detached HEAD の場合は、undefined を返す', async () => {
    await explains('`activeIssueOf` のテストです。detached HEAD の状態の場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('origin を登録した detached HEAD のリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'https://github.com/owner/repo.git'])
      gitForTest(created, ['checkout', '-q', '--detach'])
      return created
    })
    const issue = whenStepSync('作業中の Issue を求める', () => activeIssueOf(directory))
    thenStepSync('結果を返さない', () => {
      expect(issue).toBeUndefined()
    })
  })

  it('git の外では、undefined を返す', async () => {
    await explains('`activeIssueOf` のテストです。git リポジトリの外を指定した場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('git の外のディレクトリがある', () => {
      const created = makeTemporaryDirectory('pecot-nogit-')
      setEnvironment({ GIT_CEILING_DIRECTORIES: path.dirname(created) })
      return created
    })
    const issue = whenStepSync('作業中の Issue を求める', () => activeIssueOf(directory))
    thenStepSync('結果を返さない', () => {
      expect(issue).toBeUndefined()
    })
  })
})

describe('gitRunnerFor と resolveRepository（実 git）', () => {
  it('origin があるリポジトリでは、現在のリポジトリとして origin を解決する', async () => {
    await explains('`gitRunnerFor` と `resolveRepository` を実際の git で組み合わせたテストです。`origin` が登録されたリポジトリの場合に、`origin` の owner と repository を返し、`source` が `current-git` になることを確認します。')
    const directory = givenStepSync('origin を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'git@github.com:o/r.git'])
      return created
    })
    const resolved = whenStepSync('リポジトリを解決する', () => resolveRepository(undefined, gitRunnerFor(directory)))
    thenStepSync('current-git 由来の o/r と remote 名 origin を返す', () => {
      expect(resolved).toEqual({ repository: { owner: 'o', repository: 'r' }, source: 'current-git', remoteName: 'origin' })
    })
  })

  it('origin が存在しない場合は、先頭の remote を使って解決する', async () => {
    await explains('`gitRunnerFor` と `resolveRepository` を組み合わせたテストです。`origin` が存在せず `upstream` だけがある場合に、その remote を使って解決することを確認します。')
    const directory = givenStepSync('upstream を登録したリポジトリがある', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'upstream', 'https://github.com/o/up.git'])
      return created
    })
    const resolved = whenStepSync('リポジトリを解決する', () => resolveRepository(undefined, gitRunnerFor(directory)))
    thenStepSync('current-git 由来の o/up と remote 名 upstream を返す', () => {
      expect(resolved).toEqual({ repository: { owner: 'o', repository: 'up' }, source: 'current-git', remoteName: 'upstream' })
    })
  })

  it('リポジトリの外では、AmbiguousRepositoryError を発生させる', async () => {
    await explains('`gitRunnerFor` と `resolveRepository` を組み合わせたテストです。git リポジトリの外の場合に、リポジトリを特定できず `AmbiguousRepositoryError` が発生することを確認します。')
    const outside = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    const outcome = whenStepSync('リポジトリを解決する', () => outcomeOf(() => resolveRepository(undefined, gitRunnerFor(outside, { stripGitEnvironment: true }))))
    thenStepSync('AmbiguousRepositoryError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(AmbiguousRepositoryError)
    })
  })
})

describe('gitStdout', () => {
  it('標準出力を、前後の空白と改行を削除せずに返す', async () => {
    await explains('git の標準出力を返す `gitStdout` のテストです。前後に空白や改行がある出力の場合に、削除せずそのまま返すことを確認します。')
    givenStepSync('空白と改行を出す git のテストダブルがある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'printf "  a\\n\\n"\n')
      prependToPath(bin)
    })
    const out = whenStepSync('標準出力を求める', () => gitStdout(['x']))
    thenStepSync('先頭の空白を残し、末尾の改行を 2 つ残した標準出力を返す', () => {
      expect(out).toBe('  a\n\n')
    })
  })

  it('git が 0 以外で終了した場合は、undefined を返す', async () => {
    await explains('`gitStdout` のテストです。git リポジトリの外でコマンドが失敗した場合に、`undefined` を返すことを確認します。')
    const outside = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory())
    const out = whenStepSync('リポジトリの外で標準出力を求める', () => gitStdout(['rev-parse', '--show-toplevel'], { cwd: outside, stripGitEnvironment: true }))
    thenStepSync('結果を返さない', () => {
      expect(out).toBeUndefined()
    })
  })

  it('git が存在しない場合は、undefined を返す', async () => {
    await explains('`gitStdout` のテストです。git が `PATH` に存在しない場合は、`undefined` を返すことを確認します。')
    givenStepSync('git が見つからない環境になっている', () => {
      withoutGit()
    })
    const out = whenStepSync('標準出力を求める', () => gitStdout(['status']))
    thenStepSync('結果を返さない', () => {
      expect(out).toBeUndefined()
    })
  })
})
