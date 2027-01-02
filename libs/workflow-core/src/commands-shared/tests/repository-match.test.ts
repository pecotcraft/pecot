/**
@module-tag component-integration
*/
import { afterEach, describe, expect, it } from 'vitest'

import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { gitForTest, createGitRepository } from '../../../tests/_helpers/git-repository.js'
import { createRepositoryReference, repositoryFullName } from '../../domain/repository-resolver.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import { setEnvironment, useIsolatedEnvironment } from '../../../tests/_helpers/environment.js'
import { otherRepository, readCurrentRepository, resolveCurrentRepository } from '../repository-match.js'

testFeature('PW-MCP-BRANCH_CHECK')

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

describe('otherRepository', () => {
  it.for([
    { name: '今の git remote が別のリポジトリを指す', directoryOf: repositoryWithRemote, target: 'other', expected: 'acme/demo' },
    { name: '今の git remote が大文字と小文字だけ異なる同じリポジトリを指す', directoryOf: repositoryWithRemote, target: 'Demo', expected: undefined },
    { name: '今の git remote からリポジトリを読めない', directoryOf: repositoryWithLocalOrigin, target: 'other', expected: undefined },
  ])('$name と、$expected を返す', async ({ name, directoryOf, target, expected }) => {
    await explains(`今の git remote のリポジトリを対象と比べる \`otherRepository\` のテストです。${name}場合に、\`${String(expected)}\` を返すことを確認します。`)
    const directory = givenStepSync('origin のある git のリポがある', () => directoryOf())
    const other = whenStepSync(`acme/${target} と比べる`, () => otherRepository(directory, createRepositoryReference('acme', target)))
    thenStepSync(`${String(expected)} を返す`, () => {
      expect(other && repositoryFullName(other)).toBe(expected)
    })
  })
})
