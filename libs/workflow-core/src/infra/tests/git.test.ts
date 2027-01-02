/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { AmbiguousRepositoryError, resolveRepository } from '../../domain/repository-resolver.js'
import { installFakeExecutable, prependToPath } from '../../../tests/_helpers/fake-executables.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import {
  filesChangedInMerge,
  GIT_TIMED_OUT,
  GitCommandError,
  gitCurrentBranch,
  gitRemoteUrl,
  gitRunnerFor,
  gitStdout,
  gitToplevel,
  mergedTree,
  primaryRemoteName,
  primaryRemoteRepository,
  rebaseInProgress,
  remoteRepository,
  runGit,
  runGitAsync,
} from '../git.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('WORKFLOW_CORE-LIBRARY-COMMON')

useIsolatedEnvironment()

/**
PATH を git の無いディレクトリだけにする（git が見つからない環境）
*/
function withoutGit(): void {
  setEnvironment({ PATH: makeTemporaryDirectory('pecot-nogit-') })
}

/**
git を、引数の並びごとに決まった標準出力を返すテストダブルに替える。ほかの引数には、git の失敗と同じ終了コード 128 を返す
*/
function answerGit(answers: Readonly<Record<string, string>>): void {
  const cases = Object.entries(answers).map(([arguments_, stdout]) => `'${arguments_}') printf '%s\\n' '${stdout}' ;;\n`).join('')
  const bin = makeTemporaryDirectory()
  installFakeExecutable(bin, 'git', `case "$*" in\n${cases}*) echo 'fatal: not a git repository' >&2; exit 128 ;;\nesac\n`)
  prependToPath(bin)
}

/**
git を、どの引数でも exitCode で終了するテストダブルに替える
*/
function exitGitWith(exitCode: number): void {
  const bin = makeTemporaryDirectory()
  installFakeExecutable(bin, 'git', `exit ${String(exitCode)}\n`)
  prependToPath(bin)
}

describe('runGit', () => {
  it('git に引数を渡して実行すると、標準出力と終了コードを返す', async () => {
    await explains('git を実行する `runGit` のテストです。git が `status --short` に未追跡のファイルを返す場合に、終了コード 0 と標準出力（`?? b.txt`）を返すことを確認します。')
    givenStepSync('status --short に未追跡のファイルを返す git のテストダブルがある', () => {
      answerGit({ 'status --short': '?? b.txt' })
    })
    const result = whenStepSync('git status を実行する', () => runGit(['status', '--short'], { check: true }))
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
    await explains('`runGit` のテストです。`stripGitEnvironment` を指定した場合は、利用者の `GIT_DIR` を git に渡さず、`PECOT_TEST_KEEP` などのほかの変数は渡すことを確認します。')
    givenStepSync('環境変数を出す git のテストダブルと環境変数がある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'env\n')
      prependToPath(bin)
      setEnvironment({ GIT_DIR: '/elsewhere/.git', PECOT_TEST_KEEP: '1' })
    })
    const shown = whenStepSync('git を実行する', () => ({ stripped: runGit(['x'], { stripGitEnvironment: true }).stdout, plain: runGit(['x']).stdout }))
    thenStepSync('除去した場合、GIT_DIR が消えて PECOT_TEST_KEEP を残す。除去しない場合、GIT_DIR を渡す', () => {
      expect(shown.stripped).not.toMatch(/^GIT_DIR=/mu)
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

  it.for([
    { label: '設定しない場合は、GCM_INTERACTIVE だけにする', preset: undefined, expected: 'GCM_INTERACTIVE' },
    { label: '設定した場合は、利用者の値の後に GCM_INTERACTIVE を追加する', preset: 'SSH_KEY/p:EDITOR', expected: 'SSH_KEY/p:EDITOR:GCM_INTERACTIVE' },
  ])('WSLENV を$label', async ({ preset, expected }) => {
    await explains(`環境変数 \`WSLENV\` が ${preset === undefined ? '未設定' : `\`${preset}\``} の場合の \`runGit\` と \`runGitAsync\` のテストです。git が受け取る \`WSLENV\` は \`${expected}\` になります。WSL は、この名前の環境変数だけを Windows 版の Git Credential Manager に渡します。`)
    givenStepSync('環境変数を出す git のテストダブルと WSLENV がある', () => {
      const bin = makeTemporaryDirectory()
      installFakeExecutable(bin, 'git', 'env\n')
      prependToPath(bin)
      setEnvironment({ WSLENV: preset })
    })
    const shown = await whenStep('git を実行する', async () => [runGit(['x']), await runGitAsync(['x'])])
    thenStepSync('GCM_INTERACTIVE=false と、利用者の値を残した WSLENV が渡る', () => {
      for (const { stdout } of shown) {
        expect(stdout).toMatch(/^GCM_INTERACTIVE=false$/mu)
        expect(stdout.split('\n')).toContain(`WSLENV=${expected}`)
      }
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
    await explains('`runGit` のテストです。`check` を指定し、`rev-parse` が失敗した場合に、終了コード 128 と標準エラーを持つ `GitCommandError` が発生することを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      answerGit({})
    })
    const caught = whenStepSync('check を指定して git を実行する', () => {
      let thrown: unknown
      try {
        runGit(['rev-parse', '--show-toplevel'], { check: true })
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
    await explains('`runGit` のテストです。`check` を指定せず、コマンドが失敗した場合に、例外を発生させず、git の終了コードを返すことを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      answerGit({})
    })
    const result = whenStepSync('check を指定せずに git を実行する', () => runGit(['rev-parse', '--is-inside-work-tree']))
    thenStepSync('終了コード 128 の結果を返す', () => {
      expect(result.exitCode).toBe(128)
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

/**
git ディレクトリの中の rebase のディレクトリの場所を返す git のテストダブルを用意し、git ディレクトリのパスを返す
*/
function answerRebasePaths(): string {
  const gitDirectory = makeTemporaryDirectory('pecot-gitdir-')
  answerGit({ 'rev-parse --git-path rebase-merge --git-path rebase-apply': `${path.join(gitDirectory, 'rebase-merge')}\n${path.join(gitDirectory, 'rebase-apply')}` })
  return gitDirectory
}

describe('rebaseInProgress', () => {
  it('rebase のディレクトリが無い場合は、undefined を返す', async () => {
    await explains('途中の rebase を読む `rebaseInProgress` のテストです。git ディレクトリに rebase のディレクトリが存在しない場合に、`undefined` を返すことを確認します。')
    givenStepSync('rebase のディレクトリを持たない git ディレクトリがある', () => {
      answerRebasePaths()
    })
    const result = whenStepSync('途中の rebase を読む', () => rebaseInProgress('.'))
    thenStepSync('undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })

  it('ブランチの rebase の途中では、対象のブランチの名前と移動先の commit を返す', async () => {
    await explains('途中の rebase を読む `rebaseInProgress` のテストです。`head-name` と `onto` のファイルがある場合に、`refs/heads/` を除いたブランチの名前と、移動先の commit を返すことを確認します。')
    givenStepSync('ブランチ feat/demo/12 の rebase の途中の git ディレクトリがある', () => {
      const directory = path.join(answerRebasePaths(), 'rebase-merge')
      mkdirSync(directory)
      writeFileSync(path.join(directory, 'head-name'), 'refs/heads/feat/demo/12\n')
      writeFileSync(path.join(directory, 'onto'), `${'a'.repeat(40)}\n`)
    })
    const result = whenStepSync('途中の rebase を読む', () => rebaseInProgress('.'))
    thenStepSync('ブランチの名前と移動先の commit を返す', () => {
      expect(result).toEqual({ branch: 'feat/demo/12', onto: 'a'.repeat(40) })
    })
  })

  it('detached HEAD の rebase の途中では、ブランチを undefined にして返す', async () => {
    await explains('途中の rebase を読む `rebaseInProgress` のテストです。`head-name` がブランチの ref でなく、`onto` のファイルが無い場合に、どちらも `undefined` で返すことを確認します。')
    givenStepSync('detached HEAD の rebase の途中の git ディレクトリがある', () => {
      const directory = path.join(answerRebasePaths(), 'rebase-apply')
      mkdirSync(directory)
      writeFileSync(path.join(directory, 'head-name'), 'detached HEAD\n')
    })
    const result = whenStepSync('途中の rebase を読む', () => rebaseInProgress('.'))
    thenStepSync('ブランチと移動先を undefined で返す', () => {
      expect(result).toEqual({ branch: undefined, onto: undefined })
    })
  })
})

describe('filesChangedInMerge', () => {
  it('git が --remerge-diff に対応していない場合は、どの親とも異なるファイルを返す', async () => {
    await explains('マージコミットで変更したファイルを求める `filesChangedInMerge` のテストです。`git show --remerge-diff` が失敗する古い git では、`git diff-tree -c` の結果のファイルを返すことを確認します。')
    givenStepSync('--remerge-diff に対応していない git のテストダブルがある', () => {
      answerGit({ 'diff-tree -r -c --name-only --no-commit-id -z abc --': 'f.txt' })
    })
    const files = whenStepSync('マージコミットで変更したファイルを求める', () => filesChangedInMerge('.', 'abc'))
    thenStepSync('どの親とも異なるファイルを返す', () => {
      expect(files.map(file => file.trim()).filter(file => file !== '')).toStrictEqual(['f.txt'])
    })
  })
})

describe('mergedTree', () => {
  it.for([
    { name: 'コンフリクトした', exitCode: 1 },
    { name: 'git が --merge-base に対応していない', exitCode: 129 },
  ])('$name 場合は、undefined を返す', async ({ exitCode }) => {
    await explains('2 つのコミットをマージした木を求める `mergedTree` のテストです。コンフリクトと、オプションに対応していない古い git の終了コードで、`undefined` を返すことを確認します。')
    givenStepSync('merge-tree が失敗する git のテストダブルがある', () => {
      exitGitWith(exitCode)
    })
    const tree = whenStepSync('マージした木を求める', () => mergedTree('.', 'a', 'b', 'c'))
    thenStepSync('undefined を返す', () => {
      expect(tree).toBeUndefined()
    })
  })

  it('git がほかの理由で失敗した場合は、GitCommandError を発生させる', async () => {
    await explains('2 つのコミットをマージした木を求める `mergedTree` のテストです。コンフリクトでも、古い git でもない失敗では、`GitCommandError` を発生させることを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      exitGitWith(128)
    })
    const outcome = whenStepSync('マージした木を求める', () => outcomeOf(() => mergedTree('.', 'a', 'b', 'c')))
    thenStepSync('GitCommandError が発生する', () => {
      expect(() => replay(outcome)).toThrow(GitCommandError)
    })
  })
})

describe('gitToplevel', () => {
  it('リポジトリの外では、undefined を返す', async () => {
    await explains('git リポジトリのルートを返す `gitToplevel` のテストです。git リポジトリの外で git が失敗した場合は、`undefined` を返すことを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      answerGit({})
    })
    const top = whenStepSync('ルートを求める', () => gitToplevel())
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
    givenStepSync('origin の URL を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'origin', 'remote get-url origin': 'https://github.com/owner/repo.git' })
    })
    const url = whenStepSync('remote の URL を求める', () => gitRemoteUrl())
    thenStepSync('設定した remote の URL を返す', () => {
      expect(url).toBe('https://github.com/owner/repo.git')
    })
  })

  it('remote 名を指定すると、その remote の URL を返し、指定しなければ undefined を返す', async () => {
    await explains('`gitRemoteUrl` のテストです。remote 名（`upstream`）を指定した場合にその URL を返し、`origin` が存在せず remote 名も指定しない場合に `undefined` を返すことを確認します。')
    givenStepSync('upstream の URL を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'upstream', 'remote get-url upstream': 'u' })
    })
    const urls = whenStepSync('remote の URL を求める', () => ({ named: gitRemoteUrl(undefined, 'upstream'), unnamed: gitRemoteUrl() }))
    thenStepSync('名前を指定した remote の URL を返し、指定しない場合は undefined を返す', () => {
      expect(urls.named).toBe('u')
      expect(urls.unnamed).toBeUndefined()
    })
  })

  it('リポジトリの外では、undefined を返す', async () => {
    await explains('`gitRemoteUrl` のテストです。git リポジトリの外で git が失敗した場合に、`undefined` を返すことを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      answerGit({})
    })
    const url = whenStepSync('remote の URL を求める', () => gitRemoteUrl())
    thenStepSync('結果を返さない', () => {
      expect(url).toBeUndefined()
    })
  })
})

describe('gitCurrentBranch', () => {
  it('checkout したブランチの名前を返す', async () => {
    await explains('現在のブランチ名を返す `gitCurrentBranch` のテストです。`feat/x/1` をチェックアウトした場合に、そのブランチ名を返すことを確認します。')
    givenStepSync('現在のブランチに feat/x/1 を返す git のテストダブルがある', () => {
      answerGit({ 'rev-parse --abbrev-ref HEAD': 'feat/x/1' })
    })
    const branch = whenStepSync('現在のブランチを求める', () => gitCurrentBranch())
    thenStepSync('ブランチ名 feat/x/1 を返す', () => {
      expect(branch).toBe('feat/x/1')
    })
  })

  it('detached HEAD の場合は、HEAD を返す', async () => {
    await explains('`gitCurrentBranch` のテストです。detached HEAD の状態の場合に、`HEAD` を返すことを確認します。')
    givenStepSync('現在のブランチに HEAD を返す git のテストダブルがある', () => {
      answerGit({ 'rev-parse --abbrev-ref HEAD': 'HEAD' })
    })
    const branch = whenStepSync('現在のブランチを求める', () => gitCurrentBranch())
    thenStepSync('HEAD を返す', () => {
      expect(branch).toBe('HEAD')
    })
  })

  it('git が存在しない場合は、undefined を返す', async () => {
    await explains('`gitCurrentBranch` のテストです。git が `PATH` に存在しない場合は、`undefined` を返すことを確認します。')
    givenStepSync('git が見つからない環境になっている', () => {
      withoutGit()
    })
    const branch = whenStepSync('現在のブランチを求める', () => gitCurrentBranch())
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
    givenStepSync('origin の URL を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'origin', 'remote get-url origin': url })
    })
    const parsed = whenStepSync('URL を分解する', () => remoteRepository(undefined, 'origin'))
    thenStepSync('host、owner、repository に分解して返す', () => {
      expect(parsed).toEqual({ host, owner, repository })
    })
  })

  it('URL の形式が不正な場合は、undefined を返す', async () => {
    await explains('`remoteRepository` のテストです。`origin` の URL が `invalid` のように不正な形式の場合に、`undefined` を返すことを確認します。')
    givenStepSync('origin に不正な URL を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'origin', 'remote get-url origin': 'invalid' })
    })
    const parsed = whenStepSync('URL を分解する', () => remoteRepository(undefined, 'origin'))
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })

  it('remote が存在しない場合は、undefined を返す', async () => {
    await explains('`remoteRepository` のテストです。指定した remote が存在しない場合に、`undefined` を返すことを確認します。')
    givenStepSync('remote の一覧が空の git のテストダブルがある', () => {
      answerGit({ remote: '' })
    })
    const parsed = whenStepSync('origin の URL を分解する', () => remoteRepository(undefined, 'origin'))
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })
})

describe('primaryRemoteName', () => {
  it('origin が存在する場合は、ほかの remote が先に並んでいても origin を返す', async () => {
    await explains('主となる remote の名前を返す `primaryRemoteName` のテストです。`a-first` と `origin` が登録されている場合に、`origin` を返すことを確認します。')
    givenStepSync('2 つの remote を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'a-first\norigin', 'remote get-url a-first': 'https://github.com/o/a.git', 'remote get-url origin': 'https://github.com/o/b.git' })
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName())
    thenStepSync('origin を返す', () => {
      expect(name).toBe('origin')
    })
  })

  it('origin が存在しない場合は、最初の remote を返す', async () => {
    await explains('`primaryRemoteName` のテストです。`origin` が存在せず `upstream` と `zeta` が登録されている場合に、最初の `upstream` を返すことを確認します。')
    givenStepSync('2 つの remote を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'upstream\nzeta', 'remote get-url upstream': 'https://github.com/o/a.git', 'remote get-url zeta': 'https://github.com/o/b.git' })
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName())
    thenStepSync('upstream を返す', () => {
      expect(name).toBe('upstream')
    })
  })

  it('remote が存在しない場合は、undefined を返す', async () => {
    await explains('`primaryRemoteName` のテストです。remote が 1 つも登録されていない場合に、`undefined` を返すことを確認します。')
    givenStepSync('remote の一覧が空の git のテストダブルがある', () => {
      answerGit({ remote: '' })
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName())
    thenStepSync('結果を返さない', () => {
      expect(name).toBeUndefined()
    })
  })

  it('git の外では、undefined を返す', async () => {
    await explains('`primaryRemoteName` のテストです。git リポジトリの外を指定した場合に、`undefined` を返すことを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      answerGit({})
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName())
    thenStepSync('結果を返さない', () => {
      expect(name).toBeUndefined()
    })
  })

  it('git が存在しない場合は、undefined を返す', async () => {
    await explains('`primaryRemoteName` のテストです。git が `PATH` に存在しない場合は、`undefined` を返すことを確認します。')
    givenStepSync('git が見つからない環境になっている', () => {
      withoutGit()
    })
    const name = whenStepSync('主となる remote の名前を求める', () => primaryRemoteName())
    thenStepSync('結果を返さない', () => {
      expect(name).toBeUndefined()
    })
  })
})

describe('primaryRemoteRepository', () => {
  it('origin が存在しない場合は、最初の remote の URL を分解する', async () => {
    await explains('主となる remote の URL を分解する `primaryRemoteRepository` のテストです。`origin` が存在せず `upstream` だけがある場合に、その URL の host・owner・repository を返すことを確認します。')
    givenStepSync('upstream の URL を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'upstream', 'remote get-url upstream': 'git@ghes.example.com:acme/demo.git' })
    })
    const parsed = whenStepSync('主となる remote の URL を分解する', () => primaryRemoteRepository())
    thenStepSync('ghes.example.com の acme/demo に分解して返す', () => {
      expect(parsed).toEqual({ host: 'ghes.example.com', owner: 'acme', repository: 'demo' })
    })
  })

  it('URL の形式が不正な場合は、undefined を返す', async () => {
    await explains('`primaryRemoteRepository` のテストです。`origin` の URL が `invalid` のように不正な形式の場合に、`undefined` を返すことを確認します。')
    givenStepSync('origin に不正な URL を返す git のテストダブルがある', () => {
      answerGit({ 'remote': 'origin', 'remote get-url origin': 'invalid' })
    })
    const parsed = whenStepSync('主となる remote の URL を分解する', () => primaryRemoteRepository())
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })

  it('remote が存在しない場合は、undefined を返す', async () => {
    await explains('`primaryRemoteRepository` のテストです。remote が 1 つも登録されていない場合に、`undefined` を返すことを確認します。')
    givenStepSync('remote の一覧が空の git のテストダブルがある', () => {
      answerGit({ remote: '' })
    })
    const parsed = whenStepSync('主となる remote の URL を分解する', () => primaryRemoteRepository())
    thenStepSync('結果を返さない', () => {
      expect(parsed).toBeUndefined()
    })
  })
})

describe('gitRunnerFor と resolveRepository', () => {
  it('origin があるリポジトリでは、現在のリポジトリとして origin を解決する', async () => {
    await explains('`gitRunnerFor` と `resolveRepository` を組み合わせたテストです。`origin` が登録されたリポジトリの場合に、`origin` の owner と repository を返し、`source` が `current-git` になることを確認します。')
    givenStepSync('origin の URL を返す git のテストダブルがある', () => {
      answerGit({ 'rev-parse --is-inside-work-tree': 'true', 'remote': 'origin', 'remote get-url origin': 'git@github.com:o/r.git' })
    })
    const resolved = whenStepSync('リポジトリを解決する', () => resolveRepository(undefined, gitRunnerFor()))
    thenStepSync('current-git 由来の o/r と remote 名 origin を返す', () => {
      expect(resolved).toEqual({ repository: { owner: 'o', repository: 'r' }, source: 'current-git', remoteName: 'origin' })
    })
  })

  it('origin が存在しない場合は、先頭の remote を使って解決する', async () => {
    await explains('`gitRunnerFor` と `resolveRepository` を組み合わせたテストです。`origin` が存在せず `upstream` だけがある場合に、その remote を使って解決することを確認します。')
    givenStepSync('upstream の URL を返す git のテストダブルがある', () => {
      answerGit({ 'rev-parse --is-inside-work-tree': 'true', 'remote': 'upstream', 'remote get-url upstream': 'https://github.com/o/up.git' })
    })
    const resolved = whenStepSync('リポジトリを解決する', () => resolveRepository(undefined, gitRunnerFor()))
    thenStepSync('current-git 由来の o/up と remote 名 upstream を返す', () => {
      expect(resolved).toEqual({ repository: { owner: 'o', repository: 'up' }, source: 'current-git', remoteName: 'upstream' })
    })
  })

  it('リポジトリの外では、AmbiguousRepositoryError を発生させる', async () => {
    await explains('`gitRunnerFor` と `resolveRepository` を組み合わせたテストです。git リポジトリの外の場合に、リポジトリを特定できず `AmbiguousRepositoryError` が発生することを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      answerGit({})
    })
    const outcome = whenStepSync('リポジトリを解決する', () => outcomeOf(() => resolveRepository(undefined, gitRunnerFor())))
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
    await explains('`gitStdout` のテストです。コマンドが失敗した場合に、`undefined` を返すことを確認します。')
    givenStepSync('終了コード 128 で失敗する git のテストダブルがある', () => {
      answerGit({})
    })
    const out = whenStepSync('標準出力を求める', () => gitStdout(['rev-parse', '--show-toplevel']))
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
