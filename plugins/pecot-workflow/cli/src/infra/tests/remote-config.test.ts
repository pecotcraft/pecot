import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { stepSync } from '../../../tests/_helpers/step.js'
import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { createGitRepository, gitForTest } from '../../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { readRemoteLocations } from '../remote-config.js'

useIsolatedEnvironment()

describe('readRemoteLocations', () => {
  it('origin を先頭に、残りの remote を git remote の順に並べる', async () => {
    await explains('remote のリポを読む `readRemoteLocations` のテストです。`origin` より先に並ぶ名前の remote があっても、`origin` を先頭に返すことを確認します。')
    const repository = stepSync('alpha と origin の 2 つの remote を持つリポジトリを用意する', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'alpha', 'https://github.com/acme/fork.git'])
      gitForTest(created, ['remote', 'add', 'origin', 'https://github.com/acme/app.git'])
      return created
    })
    const read = stepSync('remote のリポを読む', () => readRemoteLocations(repository))
    stepSync('origin・alpha の順で、owner と repository が読めていることを確かめる', () => {
      expect(read.map(entry => entry.remote)).toEqual(['origin', 'alpha'])
      expect(read.map(entry => `${entry.location.owner}/${entry.location.repository}`)).toEqual(['acme/app', 'acme/fork'])
    })
  })

  it('origin が無ければ、git remote の順のまま返す', async () => {
    await explains('remote のリポを読む `readRemoteLocations` のテストです。`origin` という名前の remote が無い場合に、`git remote` の順のまま返すことを確認します。')
    const repository = stepSync('alpha と beta の 2 つの remote を持つリポジトリを用意する', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'beta', 'https://github.com/acme/b.git'])
      gitForTest(created, ['remote', 'add', 'alpha', 'https://github.com/acme/a.git'])
      return created
    })
    const read = stepSync('remote のリポを読む', () => readRemoteLocations(repository))
    stepSync('alpha・beta の順であることを確かめる', () => {
      expect(read.map(entry => entry.remote)).toEqual(['alpha', 'beta'])
    })
  })

  it('URL からリポを読めない remote は、結果に入れない', async () => {
    await explains('remote のリポを読む `readRemoteLocations` のテストです。URL が owner と repository の形でない remote を飛ばし、読める remote だけを返すことを確認します。')
    const repository = stepSync('読める origin と、ローカルのパスを指す remote を持つリポジトリを用意する', () => {
      const created = createGitRepository()
      gitForTest(created, ['remote', 'add', 'origin', 'https://github.com/acme/app.git'])
      gitForTest(created, ['remote', 'add', 'local', makeTemporaryDirectory()])
      return created
    })
    const read = stepSync('remote のリポを読む', () => readRemoteLocations(repository))
    stepSync('origin だけであることを確かめる', () => {
      expect(read.map(entry => entry.remote)).toEqual(['origin'])
    })
  })

  it('git リポジトリの外では、空の一覧を返す', async () => {
    await explains('remote のリポを読む `readRemoteLocations` のテストです。git リポジトリの外では、例外を投げずに空の一覧を返すことを確認します。')
    const read = stepSync('git リポジトリの外で読む', () => readRemoteLocations(makeTemporaryDirectory()))
    stepSync('空であることを確かめる', () => {
      expect(read).toEqual([])
    })
  })
})
