/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// 一時ブランチの push と取得を、git のテストダブルで確かめる。実物の git とのやり取りは attachment-files.test.ts が見る
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { replayAsync, settledOf } from '../../../../../../tools/living-docs/src/vitest/outcome.js'
import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { installFakeGit } from '../../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import type { FakeGit, GitResponse } from '../../../../../../libs/workflow-core/tests/_helpers/fake-git.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStep, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { fetchRendered, pushOpsBranch } from '../attachment-files.js'

testFeature('PW-MCP-PR_ATTACHMENT_CREATE')

useIsolatedEnvironment()

const ID = 'abc12345'
const BLOB = 'a'.repeat(40)
const TREE = 'b'.repeat(40)
const COMMIT = 'c'.repeat(40)
const OTHER = 'd'.repeat(40)
const BRANCH = `pecot-render/${ID}`
const REFERENCE = `refs/pecot-tmp/${BRANCH}`
const FETCH = `fetch --no-tags --refmap= origin +refs/heads/${BRANCH}:${REFERENCE}`

interface Repository {
  readonly directory: string
  readonly note: string
  readonly git: FakeGit
}

function repositoryAnswering(responses: (repository: Pick<Repository, 'directory' | 'note'>) => Readonly<Record<string, GitResponse>>): Repository {
  const root = makeTemporaryDirectory()
  const [directory, bin] = [path.join(root, 'repository'), path.join(root, 'bin')]
  mkdirSync(directory)
  mkdirSync(bin)
  const note = path.join(directory, 'note.md')
  writeFileSync(note, '# note\n')
  const git = installFakeGit(bin)
  git.respond(directory, responses({ directory, note }))
  prependToPath(bin)
  return { directory, note, git }
}

// 一時の index でコミットを作る git の応答
function commitResponses(directory: string, note: string): Record<string, GitResponse> {
  return {
    'rev-parse --absolute-git-dir': { stdout: `${path.join(directory, '.git')}\n` },
    [`hash-object -w --no-filters -- ${note}`]: { stdout: `${BLOB}\n` },
    [`update-index --add --cacheinfo 100644,${BLOB},note.md`]: {},
    'write-tree': { stdout: `${TREE}\n` },
    [`commit-tree ${TREE} -m markdown-render ${ID} [skip ci]`]: { stdout: `${COMMIT}\n` },
  }
}

describe('pushOpsBranch と git のテストダブル', () => {
  it('push が成功すると、一時の index で作成した commit を push し、remote-tracking のブランチを削除する', async () => {
    await explains('一時ブランチへの push のテストです。git がすべて成功する場合に、一時の index を指定してコミットを作成し、そのコミットを push した後で、remote-tracking のブランチを削除することを確認します。')
    const { directory, note, git } = givenStepSync('すべての操作に成功する git がある', () => repositoryAnswering(repository => ({
      ...commitResponses(repository.directory, repository.note),
      [`push origin ${COMMIT}:refs/heads/${BRANCH}`]: {},
      [`update-ref -d refs/remotes/origin/${BRANCH}`]: {},
    })))
    const pushed = await whenStep('一時ブランチへ push する', async () => await pushOpsBranch(directory, 'origin', 'markdown-render', ID, new Map([['note.md', note]])))
    thenStepSync('コミットを返し、index の操作だけが一時の index を使う', () => {
      expect(pushed).toEqual({ branch: BRANCH, sha: COMMIT })
      expect(git.problems()).toEqual([])
      const index = path.join(directory, '.git', `pecot-render-${ID}.index`)
      expect(git.calls().filter(call => call.indexFile !== '').map(call => [call.arguments[0], call.indexFile])).toEqual([['update-index', index], ['write-tree', index]])
    })
  })

  it('push が失敗すると、git の標準エラー出力を含む失敗を投げ、remote-tracking のブランチを操作しない', async () => {
    await explains('一時ブランチへの push の失敗のテストです。`git push` が終了コード 128 で失敗する場合に、git の標準エラー出力を含む失敗を投げ、その後の git を実行しないことを確認します。')
    const { directory, note, git } = givenStepSync('push だけに失敗する git がある', () => repositoryAnswering(repository => ({
      ...commitResponses(repository.directory, repository.note),
      [`push origin ${COMMIT}:refs/heads/${BRANCH}`]: { status: 128, stderr: 'fatal: unable to access\n' },
    })))
    const pushing = await whenStep('一時ブランチへ push する', async () => await settledOf(async () => await pushOpsBranch(directory, 'origin', 'markdown-render', ID, new Map([['note.md', note]]))))
    await thenStep('git の標準エラー出力を含む失敗を投げる', async () => {
      await expect(replayAsync(pushing)).rejects.toThrow('git push failed: fatal: unable to access')
      expect(git.problems()).toEqual([])
    })
  })
})

describe('fetchRendered と git のテストダブル', () => {
  it.for([
    { name: '取得に失敗する', responses: { [FETCH]: { status: 128, stderr: 'fatal: could not find remote ref\n' } }, message: 'git fetch failed: fatal: could not find remote ref' },
    { name: 'ブランチの先頭が、渡した commit と違う', responses: { [FETCH]: {}, [`rev-parse ${REFERENCE}`]: { stdout: `${OTHER}\n` }, [`update-ref -d ${REFERENCE}`]: {} }, message: `the head of ${BRANCH} (${OTHER}) is not the commit that markdown-render reported (${COMMIT})` },
    { name: 'Markdown に対応する HTML が無い', responses: { [FETCH]: {}, [`rev-parse ${REFERENCE}`]: { stdout: `${COMMIT}\n` }, [`update-ref -d ${REFERENCE}`]: {}, [`ls-tree --name-only -z ${COMMIT}`]: { stdout: 'note.md\0other.html\0' } }, message: `${BRANCH} has no rendered HTML for note.html` },
  ])('$name と、理由を示す失敗を投げ、ファイルの中身を読まない', async ({ name, responses, message }) => {
    await explains(`描画された HTML の取得の失敗のテストです。条件が「${name}」の場合に、理由を示す失敗を投げ、HTML の中身を読む git を実行しないことを確認します。`)
    const { directory, git } = givenStepSync('条件に合う応答を返す git がある', () => repositoryAnswering(() => responses))
    const fetching = await whenStep('描画された HTML を取得する', async () => await settledOf(async () => await fetchRendered(directory, 'origin', BRANCH, COMMIT)))
    await thenStep('理由を示す失敗を投げる', async () => {
      await expect(replayAsync(fetching)).rejects.toThrow(message)
      expect(git.problems()).toEqual([])
    })
  })

  it('一時ブランチに HTML があると、中身を返し、取得用の ref を削除する', async () => {
    await explains('描画された HTML の取得のテストです。一時ブランチに `note.md` と `note.html` がある場合に、`note.html` の中身だけを返し、取得に使った ref を削除することを確認します。')
    const { directory, git } = givenStepSync('Markdown と HTML のあるコミットを返す git がある', () => repositoryAnswering(() => ({
      [FETCH]: {},
      [`rev-parse ${REFERENCE}`]: { stdout: `${COMMIT}\n` },
      [`update-ref -d ${REFERENCE}`]: {},
      [`ls-tree --name-only -z ${COMMIT}`]: { stdout: 'note.md\0note.html\0' },
      [`cat-file blob ${COMMIT}:note.html`]: { stdout: '<h1>note</h1>\n' },
    })))
    const rendered = await whenStep('描画された HTML を取得する', async () => await fetchRendered(directory, 'origin', BRANCH, COMMIT))
    thenStepSync('HTML の中身を返し、ref を削除する', () => {
      expect(rendered).toEqual([{ name: 'note.html', body: '<h1>note</h1>\n' }])
      expect(git.problems()).toEqual([])
    })
  })
})
