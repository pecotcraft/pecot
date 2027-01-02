/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { readRemoteLocations } from '../remote-config.js'

testFeature('PW-MCP-COMMON')

useIsolatedEnvironment()

function installGit(lines: readonly string[]): void {
  const bin = makeTemporaryDirectory('pecot-fake-git-')
  installFakeExecutable(bin, 'git', `${lines.join('\n')}\n`)
  prependToPath(bin)
}

describe('readRemoteLocations', () => {
  it('origin を先頭に、残りの remote を git remote の順に並べる', async () => {
    await explains('remote のリポを読む `readRemoteLocations` のテストです。`origin` より先に並ぶ名前の remote があっても、`origin` を先頭に返すことを確認します。')
    const repository = givenStepSync('git remote が alpha・origin の順に返す git がある', () => {
      installGit([
        'case "$*" in',
        'remote) printf \'alpha\\norigin\\n\' ;;',
        '\'remote get-url alpha\') echo https://github.com/acme/fork.git ;;',
        '\'remote get-url origin\') echo https://github.com/acme/app.git ;;',
        'esac',
      ])
      return makeTemporaryDirectory()
    })
    const read = whenStepSync('remote のリポを読む', () => readRemoteLocations(repository))
    thenStepSync('origin・alpha の順で、owner と repository が読めている', () => {
      expect(read.map(entry => entry.remote)).toEqual(['origin', 'alpha'])
      expect(read.map(entry => `${entry.location.owner}/${entry.location.repository}`)).toEqual(['acme/app', 'acme/fork'])
    })
  })

  it('git リポジトリの外では、空の一覧を返す', async () => {
    await explains('remote のリポを読む `readRemoteLocations` のテストです。git リポジトリの外では、例外を投げずに空の一覧を返すことを確認します。')
    const directory = givenStepSync('git リポジトリの外のエラーを返す git がある', () => {
      installGit(['echo "fatal: not a git repository (or any of the parent directories): .git" >&2', 'exit 128'])
      return makeTemporaryDirectory()
    })
    const read = whenStepSync('remote のリポを読む', () => readRemoteLocations(directory))
    thenStepSync('一覧が空になっている', () => {
      expect(read).toEqual([])
    })
  })
})
