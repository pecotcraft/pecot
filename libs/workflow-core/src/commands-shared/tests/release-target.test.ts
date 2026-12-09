import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { CommandExit } from '../command-definition.js'
import { requireReleaseTargetRepository } from '../release-target.js'
import { createOutput } from '../output.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../tests/_helpers/environment.js'
import { createGitRepository, gitForTest } from '../../../tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import { capture } from '../../../tests/_helpers/captured-io.js'

useIsolatedEnvironment()

function inDirectory<T>(directory: string, body: () => T): T {
  const previous = process.cwd()
  process.chdir(directory)
  try {
    return body()
  }
  finally {
    process.chdir(previous)
  }
}

function repositoryWithOrigin(): string {
  const repository = createGitRepository()
  gitForTest(repository, ['remote', 'add', 'origin', 'https://github.com/acme/demo.git'])
  return repository
}

function resolve(directory: string, adopted: Readonly<{ owner: string, repository: string }> | undefined, explicit: string | undefined): { result: unknown, stderr: string } {
  const io = capture()
  let result: unknown
  try {
    result = inDirectory(directory, () => requireReleaseTargetRepository(adopted, explicit, createOutput(false, io)))
  }
  catch (error: unknown) {
    if (!(error instanceof CommandExit)) throw error
    result = { exitCode: error.exitCode, kind: error.kind }
  }
  return { result, stderr: io.err.join('') }
}

describe('requireReleaseTargetRepository', () => {
  it('採用済みのリポジトリがあると、repo や remote を見ずにそれを返す', async () => {
    await explains('リリース対象のリポジトリを決める `requireReleaseTargetRepository` のテストです。採用済みのリポジトリ（`adopted`）が渡された場合に、`repo` と git の remote を使わず、採用済みのリポジトリを返すことを確認します。')
    const adopted = givenStepSync('採用済みのリポジトリ a/b がある', () => ({ owner: 'a', repository: 'b' }))
    const repository = givenStepSync('origin に acme/demo を持つ git のリポがある', () => repositoryWithOrigin())
    const resolved = whenStepSync('採用済みのリポジトリと repo に c/d を渡して対象を求める', () => resolve(repository, adopted, 'c/d'))
    thenStepSync('採用済みのリポジトリ a/b をそのまま返し、何も表示しない', () => {
      expect(resolved).toEqual({ result: adopted, stderr: '' })
    })
  })

  it('採用済みのリポジトリが存在しない場合に repo を渡すと、remote より repo を優先する', async () => {
    await explains('リリース対象のリポジトリを決める `requireReleaseTargetRepository` のテストです。採用済みのリポジトリが存在せず、`repo` に `c/d` を渡した場合に、remote の `acme/demo` でなく `c/d` を返すことを確認します。')
    const repository = givenStepSync('origin に acme/demo を持つ git のリポがある', () => repositoryWithOrigin())
    const resolved = whenStepSync('採用済みのリポジトリを渡さず、repo に c/d だけを渡して対象を求める', () => resolve(repository, undefined, 'c/d'))
    thenStepSync('remote の acme/demo でなく c/d を返し、何も表示しない', () => {
      expect(resolved).toEqual({ result: { owner: 'c', repository: 'd' }, stderr: '' })
    })
  })

  it('採用済みのリポジトリと repo のどちらも存在しない場合は、主の remote のリポジトリを返す', async () => {
    await explains('リリース対象のリポジトリを決める `requireReleaseTargetRepository` のテストです。採用済みのリポジトリと `repo` のどちらも渡さない場合に、git の remote `origin` の URL から求めた `acme/demo` を返すことを確認します。')
    const repository = givenStepSync('origin に acme/demo を持つ git のリポがある', () => repositoryWithOrigin())
    const resolved = whenStepSync('採用済みのリポジトリと repo のどちらも渡さずに対象を求める', () => resolve(repository, undefined, undefined))
    thenStepSync('origin の URL から求めた acme/demo を返し、何も表示しない', () => {
      expect(resolved).toEqual({ result: { owner: 'acme', repository: 'demo' }, stderr: '' })
    })
  })

  it.for(['noslash', 'a/b/c'])('repo が %j の場合は、形式の誤りの error の行を表示し、invalid-input で終了コード 1 にする', async (explicit) => {
    await explains('`repo` の形式が不正な場合のテストです。`noslash` や `a/b/c` を渡した場合に、`error: invalid repo format` を表示し、種類 `invalid-input`・終了コード `1` で終了することを確認します。')
    const repository = givenStepSync('origin に acme/demo を持つ git のリポがある', () => repositoryWithOrigin())
    const resolved = whenStepSync(`形式の誤った repo ${JSON.stringify(explicit)} を渡して対象を求める`, () => resolve(repository, undefined, explicit))
    thenStepSync('形式の誤りの error の行を表示し、invalid-input・終了コード 1 で止める', () => {
      expect(resolved).toEqual({
        result: { exitCode: 1, kind: 'invalid-input' },
        stderr: `error: invalid repo format: '${explicit}'\n  specify it as owner/repo\n`,
      })
    })
  })

  it('主の remote が読み取れない場合は、error の行を表示し、git-unresolved で終了コード 1 にする', async () => {
    await explains('git リポジトリの外で、`repo` と採用済みのリポジトリのどちらも指定しない場合のテストです。`error: could not read the repository from the git remote` を表示し、`git-unresolved`・終了コード `1` で終了することを確認します。')
    const directory = givenStepSync('git の外のディレクトリがある', () => {
      const created = makeTemporaryDirectory('pecot-nogit-')
      setEnvironment({ GIT_CEILING_DIRECTORIES: path.dirname(created) })
      return created
    })
    const resolved = whenStepSync('採用済みのリポジトリと repo のどちらも渡さずに対象を求める', () => resolve(directory, undefined, undefined))
    thenStepSync('remote を読めない旨の error の行を表示し、git-unresolved・終了コード 1 で止める', () => {
      expect(resolved).toEqual({
        result: { exitCode: 1, kind: 'git-unresolved' },
        stderr: 'error: could not read the repository from the git remote\n',
      })
    })
  })
})
