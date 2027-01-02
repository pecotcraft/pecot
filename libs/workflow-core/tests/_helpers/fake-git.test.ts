/**
@module-tag component-integration
*/
import { spawnSync } from 'node:child_process'
import { mkdirSync, realpathSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from './environment.js'
import { explains } from './explains.js'
import { testFeature } from './test-feature.js'
import { installFakeGit, repositoryReads } from './fake-git.js'
import type { FakeGit } from './fake-git.js'
import { givenStepSync, thenStepSync, whenStepSync } from './step.js'
import { makeTemporaryDirectory } from './temporary.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

useIsolatedEnvironment()

interface Prepared {
  readonly git: FakeGit
  readonly repository: string
  readonly run: (cwd: string, arguments_: readonly string[], extra?: Readonly<Record<string, string>>) => { readonly stdout: string, readonly stderr: string, readonly status: number | null }
}

// PATH はテストダブルのディレクトリだけにする
function prepare(): Prepared {
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 一時ディレクトリ
  const root = realpathSync(makeTemporaryDirectory())
  const repository = path.join(root, 'repo')
  const bin = path.join(root, 'bin')
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 一時ディレクトリの下
  for (const directory of [bin, path.join(repository, 'sub')]) mkdirSync(directory, { recursive: true })
  return {
    git: installFakeGit(bin),
    repository,
    run: (cwd, arguments_, extra = {}) => {
      const { stdout, stderr, status } = spawnSync('git', [...arguments_], { cwd, env: { PATH: bin, ...extra }, encoding: 'utf8' })
      return { stdout, stderr, status }
    },
  }
}

describe('git のテストダブル', () => {
  it('同じ引数でも、作業ディレクトリごとに別の応答を返す', async () => {
    await explains('git のテストダブルの応答の選び方のテストです。同じ引数の呼び出しに、作業ディレクトリごとの応答を返し、`-C` の値も作業ディレクトリに数えることを確認します。')
    const { git, repository, run } = givenStepSync('git のテストダブルがある', () => prepare())
    givenStepSync('リポジトリと、その下のディレクトリの応答を足している', () => {
      git.respond(repository, { 'branch --show-current': { stdout: 'main\n' } })
      git.respond(path.join(repository, 'sub'), { 'branch --show-current': { stderr: 'fatal: x\n', status: 128 } })
    })
    const results = whenStepSync('リポジトリと、その下のディレクトリで git を動かす', () => [run(repository, ['branch', '--show-current']), run(repository, ['-C', 'sub', 'branch', '--show-current'])])
    thenStepSync('それぞれのディレクトリの応答を返す', () => {
      expect(results).toEqual([{ stdout: 'main\n', stderr: '', status: 0 }, { stdout: '', stderr: 'fatal: x\n', status: 128 }])
      expect(git.problems()).toEqual([])
    })
  })

  it('応答の無い呼び出しは、終了コード 99 で失敗し、問題の一覧に出る', async () => {
    await explains('git のテストダブルが想定していない呼び出しを受けたときのテストです。終了コードが 99 になり、`problems` に作業ディレクトリと引数が出ることを確認します。')
    const { git, repository, run } = givenStepSync('応答を足していない git のテストダブルがある', () => prepare())
    const result = whenStepSync('git push を動かす', () => run(repository, ['push', 'origin']))
    thenStepSync('終了コード 99 になり、問題の一覧に呼び出しが出る', () => {
      expect(result).toEqual({ stdout: '', stderr: 'git のテストダブルに応答が無い: push origin\n', status: 99 })
      expect(git.problems()).toEqual([`応答の無い呼び出し: ${repository} で git push origin`])
    })
  })

  it('呼び出されなかった応答は、isOptional を指定したものを除いて、問題の一覧に出る', async () => {
    await explains('git のテストダブルの使われなかった応答のテストです。`isOptional` の無い応答だけが `problems` に出ることを確認します。')
    const { git, repository } = givenStepSync('git のテストダブルがある', () => prepare())
    givenStepSync('状態を読む git の応答と、push の応答を足している', () => {
      git.respond(repository, { ...repositoryReads(repository, { remotes: { origin: 'git@github.com:acme/demo.git' } }), 'push origin': {} })
    })
    const problems = whenStepSync('git を動かさずに、問題の一覧を読む', () => git.problems())
    thenStepSync('push の応答だけが出る', () => {
      expect(problems).toEqual([`呼び出されなかった応答: ${repository} で git push origin`])
    })
  })

  it('changedOutputs を指定した応答の後だけ、ほかの行の stdout を変更する', async () => {
    await explains('git のテストダブルの応答の変化のテストです。`changedOutputs` を指定した `git fetch` の前と後で、`git rev-parse FETCH_HEAD` の stdout が変わることを確認します。')
    const { git, repository, run } = givenStepSync('git のテストダブルがある', () => prepare())
    givenStepSync('FETCH_HEAD の応答と、FETCH_HEAD を変更する fetch の応答を足している', () => {
      git.respond(repository, { 'rev-parse FETCH_HEAD': { stdout: 'a\n' }, 'fetch origin': { changedOutputs: { 'rev-parse FETCH_HEAD': 'b\n' } } })
    })
    const results = whenStepSync('fetch の前と後に FETCH_HEAD を読む', () => [['rev-parse', 'FETCH_HEAD'], ['fetch', 'origin'], ['rev-parse', 'FETCH_HEAD']].map(arguments_ => run(repository, arguments_).stdout))
    thenStepSync('fetch の後だけ、変更した stdout を返す', () => {
      expect(results).toEqual(['a\n', '', 'b\n'])
      expect(git.problems()).toEqual([])
    })
  })

  it('8 文字の ID を含む引数に応答し、作業ディレクトリ・引数・一時の index を記録する', async () => {
    await explains('git のテストダブルの記録のテストです。応答の行の `<ID>` が製品の作る 8 文字の ID に一致し、作業ディレクトリ・引数・`GIT_INDEX_FILE` が `calls` で読み取れることを確認します。')
    const { git, repository, run } = givenStepSync('git のテストダブルがある', () => prepare())
    givenStepSync('ID を含むブランチの push と、write-tree の応答を足している', () => {
      git.respond(repository, { 'push origin HEAD:refs/heads/tmp/<ID>': {}, 'write-tree': { stdout: 'a\0b' } })
    })
    const results = whenStepSync('長さが 8 文字と 7 文字の ID で push し、一時の index で write-tree を動かす', () => [
      run(repository, ['push', 'origin', 'HEAD:refs/heads/tmp/abc12345']).status,
      run(repository, ['push', 'origin', 'HEAD:refs/heads/tmp/abc1234']).status,
      run(repository, ['write-tree'], { GIT_INDEX_FILE: '/tmp.index' }).stdout,
    ])
    thenStepSync('8 文字の ID だけに応答し、3 回の呼び出しを記録している', () => {
      expect(results).toEqual([0, 99, 'a\0b'])
      expect(git.calls()).toEqual([
        { directory: repository, arguments: ['push', 'origin', 'HEAD:refs/heads/tmp/abc12345'], indexFile: '' },
        { directory: repository, arguments: ['push', 'origin', 'HEAD:refs/heads/tmp/abc1234'], indexFile: '' },
        { directory: repository, arguments: ['write-tree'], indexFile: '/tmp.index' },
      ])
    })
  })
})
