import { afterEach, describe, expect, it } from 'vitest'

import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'

import { gitForTest, createGitRepository } from '../../../tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../tests/_helpers/environment.js'
import { readCurrentRepository, requireRepositoryMatch, resolveCurrentRepository } from '../repository-match.js'
import { capture } from '../../../tests/_helpers/captured-io.js'

useIsolatedEnvironment()

function repositoryWithRemote(): string {
  const directory = createGitRepository()
  gitForTest(directory, ['remote', 'add', 'origin', 'git@ghes.example.com:acme/demo.git'])
  return directory
}

function repositoryWithLocalOrigin(): string {
  const directory = createGitRepository()
  gitForTest(directory, ['remote', 'add', 'origin', makeTemporaryDirectory('pecot-bare-')])
  return directory
}

afterEach(() => {
  setEnvironment({ GIT_CEILING_DIRECTORIES: undefined })
})

describe('resolveCurrentRepository', () => {
  it('git remote から owner/repo を解決する', async () => {
    await explains('現在のリポジトリを求める `resolveCurrentRepository` のテストです。`origin` が `git@ghes.example.com:acme/demo.git` の場合に、`acme/demo` と取得元 `current-git` を返すことを確認します。')
    const directory = givenStepSync('origin が git@ghes.example.com:acme/demo.git の git のリポがある', () => repositoryWithRemote())
    const resolved = whenStepSync('現在のリポジトリを求める', () => resolveCurrentRepository(directory))
    thenStepSync('acme/demo と取得元 current-git を返す', () => {
      expect(resolved?.repository).toMatchObject({ owner: 'acme', repository: 'demo' })
      expect(resolved?.source).toBe('current-git')
    })
  })

  it('git の外では undefined を返す', async () => {
    await explains('現在のリポジトリを求める `resolveCurrentRepository` のテストです。git リポジトリの外のディレクトリを渡した場合に、`undefined` を返すことを確認します。')
    const directory = givenStepSync('git の外のディレクトリがある', () => {
      const created = makeTemporaryDirectory('pecot-nogit-')
      setEnvironment({ GIT_CEILING_DIRECTORIES: created.slice(0, created.lastIndexOf('/')) })
      return created
    })
    const resolved = whenStepSync('現在のリポジトリを求める', () => resolveCurrentRepository(directory))
    thenStepSync('undefined を返す', () => {
      expect(resolved).toBeUndefined()
    })
  })

  it('remote の URL が手元のパスなら undefined を返す', async () => {
    await explains('現在のリポジトリを求める `resolveCurrentRepository` のテストです。remote の URL が手元のディレクトリのパスの場合に、リポジトリを求められず `undefined` を返すことを確認します。')
    const directory = givenStepSync('origin の URL が手元のディレクトリのパスの git のリポがある', () => repositoryWithLocalOrigin())
    const resolved = whenStepSync('現在のリポジトリを求める', () => resolveCurrentRepository(directory))
    thenStepSync('リポジトリを求められず undefined を返す', () => {
      expect(resolved).toBeUndefined()
    })
  })
})

describe('readCurrentRepository', () => {
  it('remote の URL が手元のパスなら、unreadable-remote を返す', async () => {
    await explains('現在のリポジトリを読み取る `readCurrentRepository` のテストです。remote の URL が手元のディレクトリのパスの場合に、取得元が `unreadable-remote`、remote の名前が `origin` の結果を返すことを確認します。')
    const directory = givenStepSync('origin の URL が手元のディレクトリのパスの git のリポがある', () => repositoryWithLocalOrigin())
    const current = whenStepSync('現在のリポジトリを読み取る', () => readCurrentRepository(directory))
    thenStepSync('取得元 unreadable-remote と remote の名前 origin の結果を返す', () => {
      expect(current).toEqual({ source: 'unreadable-remote', remoteName: 'origin' })
    })
  })
})

describe('requireRepositoryMatch', () => {
  it('repo が存在せず git の中にいる場合は、採用する値なしで続ける', async () => {
    await explains('入力 `repo` が現在の git の remote と一致するかを判定する `requireRepositoryMatch` のテストです。入力 `repo` を指定せずに git の中で実行した場合に、`undefined` を返し、標準エラー出力には何も表示しないことを確認します。')
    const io = givenStepSync('出力の捕捉を用意する', () => capture())
    const directory = givenStepSync('origin を持つ git のリポがある', () => repositoryWithRemote())
    const adopted = whenStepSync('repo を指定せずに一致を判定する', () => requireRepositoryMatch(undefined, io, directory))
    thenStepSync('採用する値なしで続け、標準エラー出力には何も表示しない', () => {
      expect(adopted).toBeUndefined()
      expect(io.err).toEqual([])
    })
  })

  it('repo が git remote と一致するなら、その値を採用する', async () => {
    await explains('入力 `repo` が現在の git の remote と一致するかを判定する `requireRepositoryMatch` のテストです。`repo: acme/demo` が remote と一致する場合に、その値を採用し、標準エラー出力には何も表示しないことを確認します。')
    const io = givenStepSync('出力の捕捉を用意する', () => capture())
    const directory = givenStepSync('origin が acme/demo の git のリポがある', () => repositoryWithRemote())
    const adopted = whenStepSync('repo に acme/demo を指定して一致を判定する', () => requireRepositoryMatch('acme/demo', io, directory))
    thenStepSync('acme/demo を採用し、標準エラー出力には何も表示しない', () => {
      expect(adopted).toMatchObject({ owner: 'acme', repository: 'demo' })
      expect(io.err).toEqual([])
    })
  })

  it('食い違う場合は、warning の行を表示して続け、repo の値を採用する', async () => {
    await explains('`requireRepositoryMatch` のテストです。入力 `repo` が remote と食い違う場合でも、`warning:` で始まる行を表示して処理を続け、入力 `repo` の `other/tree` を採用することを確認します。')
    const io = givenStepSync('出力の捕捉を用意する', () => capture())
    const directory = givenStepSync('origin が acme/demo の git のリポがある', () => repositoryWithRemote())
    const adopted = whenStepSync('remote と食い違う repo に other/tree を指定して一致を判定する', () => requireRepositoryMatch('other/tree', io, directory))
    thenStepSync('warning の行を表示して続け、other/tree を採用する', () => {
      expect(adopted).toMatchObject({ owner: 'other', repository: 'tree' })
      expect(io.err.join('')).toMatch(/^warning: /u)
    })
  })

  it('repo が存在せず git の外の場合は、リポジトリが曖昧である旨の行を表示して CommandExit(1) を投げる', async () => {
    await explains('入力 `repo` を省略して git の外で実行した場合の、`requireRepositoryMatch` のテストです。`error: the repository is ambiguous` を表示し、種類 `git-unresolved`・終了コード `1` の `CommandExit` が発生することを確認します。')
    const io = givenStepSync('出力の捕捉を用意する', () => capture())
    const directory = givenStepSync('git の外のディレクトリがある', () => {
      const created = makeTemporaryDirectory('pecot-nogit-')
      setEnvironment({ GIT_CEILING_DIRECTORIES: created.slice(0, created.lastIndexOf('/')) })
      return created
    })
    const outcome = whenStepSync('repo を指定せずに一致を判定する', () => outcomeOf(() => requireRepositoryMatch(undefined, io, directory)))
    thenStepSync('リポジトリが曖昧である旨の行を表示し、git-unresolved・終了コード 1 の CommandExit を発生させる', () => {
      expect(() => replay(outcome)).toThrow(expect.objectContaining({ exitCode: 1, kind: 'git-unresolved' }))
      expect(io.err.join('')).toBe('error: the repository is ambiguous\n  give repo: <owner/repo>\n')
    })
  })
})
