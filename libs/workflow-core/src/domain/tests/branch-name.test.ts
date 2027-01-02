/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { activeIssueFromBranch, extractIssueNumberFromBranch } from '../branch-name.js'
import { issueReferenceToString } from '../reference-parser.js'

testFeature('WORKFLOW_CORE-LIBRARY-ACTIVE_ISSUE_FROM_BRANCH')

describe('extractIssueNumberFromBranch', () => {
  it.each([
    ['feat/description/470', 470],
    ['fix/bug-fix/123', 123],
    ['feat/module/sub-feature/999', 999],
    ['123', 123],
  ])('ブランチ %s の場合は、末尾の番号 %i を返す', async (branch, expected) => {
    await explains('ブランチ名から Issue の番号を取り出す関数（`extractIssueNumberFromBranch`）のテストです。末尾が `/` で区切られた数字（`feat/description/470` など）の場合に、その数字を番号として返すことを確認します。')
    const input = givenStepSync(`ブランチ名 ${branch} がある`, () => branch)
    const result = whenStepSync('ブランチ名から Issue の番号を取り出す', () => extractIssueNumberFromBranch(input))
    thenStepSync(`番号 ${String(expected)} を返す`, () => {
      expect(result).toBe(expected)
    })
  })

  it.each(['main', 'develop-aist', 'feat/no-issue-number', 'feat/12a', 'feat/123/', ''])('ブランチ %j のように、末尾が数字だけの区切りでない場合は、undefined を返す', async (branch) => {
    await explains('末尾の区切りが数字だけではないブランチ名のテストです。`main` や `feat/12a`、空文字などの場合に、番号を取り出さず `undefined` を返すことを確認します。')
    const input = givenStepSync(`ブランチ名 ${JSON.stringify(branch)} がある`, () => branch)
    const result = whenStepSync('ブランチ名から Issue の番号を取り出す', () => extractIssueNumberFromBranch(input))
    thenStepSync('番号を返さない', () => {
      expect(result).toBeUndefined()
    })
  })
})

describe('activeIssueFromBranch', () => {
  const remote = { owner: 'owner', repository: 'repo' }

  it.each([
    ['feat/x/387', 'owner/repo#387'],
    ['feat/20261112-101500/412', 'owner/repo#412'],
    ['feat/x/007', 'owner/repo#7'],
  ])('リモートが owner/repo の場合は、ブランチ %s から作業中の Issue %s を返す', async (branch, expected) => {
    await explains('リモートとブランチ名から作業中の Issue を求める関数（`activeIssueFromBranch`）のテストです。末尾が番号のブランチの場合に、リモートのリポジトリと番号から Issue の参照（`owner/repo#387` など）を返し、先頭の 0 は取り除くことを確認します。')
    const input = givenStepSync(`リモート owner/repo と、ブランチ名 ${branch} がある`, () => branch)
    const result = whenStepSync('リモートとブランチ名から作業中の Issue を求める', () => activeIssueFromBranch(remote, input))
    thenStepSync(`Issue ${expected} を返す`, () => {
      expect(result === undefined ? undefined : issueReferenceToString(result)).toBe(expected)
    })
  })

  it.each(['main', 'wt4', '025-hook-session-state', 'feat/x/387a', 'feat/387/x', 'HEAD', 'feat/x/0'])('ブランチ %s の場合は、作業中の Issue は存在しないとして undefined を返す', async (branch) => {
    await explains('末尾が番号ではないブランチ名のテストです。`main` や `feat/x/0` などの場合に、作業中の Issue は存在しないとして `undefined` を返すことを確認します。')
    const input = givenStepSync(`リモート owner/repo と、ブランチ名 ${branch} がある`, () => branch)
    const result = whenStepSync('リモートとブランチ名から作業中の Issue を求める', () => activeIssueFromBranch(remote, input))
    thenStepSync('作業中の Issue を返さない', () => {
      expect(result).toBeUndefined()
    })
  })

  it('リモートが存在しない場合は、番号を含むブランチでも undefined を返す', async () => {
    await explains('リモートが存在しない場合のテストです。ブランチ名に番号が含まれていても、作業中の Issue は存在しないとして `undefined` を返すことを確認します。')
    const branch = givenStepSync('リモートは無く、ブランチ名 feat/x/387 がある', () => 'feat/x/387')
    const result = whenStepSync('リモートとブランチ名から作業中の Issue を求める', () => activeIssueFromBranch(undefined, branch))
    thenStepSync('作業中の Issue を返さない', () => {
      expect(result).toBeUndefined()
    })
  })

  it('ブランチ名を取得できない場合は、undefined を返す', async () => {
    await explains('ブランチ名が `undefined` の場合のテストです。作業中の Issue は存在しないとして `undefined` を返すことを確認します。')
    const branch = givenStepSync('リモートが owner/repo で、ブランチ名を取得できない', (): string | undefined => undefined)
    const result = whenStepSync('リモートとブランチ名から作業中の Issue を求める', () => activeIssueFromBranch(remote, branch))
    thenStepSync('作業中の Issue を返さない', () => {
      expect(result).toBeUndefined()
    })
  })

  it('リモートの owner に使えない文字が含まれる場合は、undefined を返す', async () => {
    await explains('リモートの owner に空白など使えない文字が含まれる場合のテストです。Issue の参照を作成できないため、`undefined` を返すことを確認します。')
    const badRemote = givenStepSync('owner に空白を含むリモートと、ブランチ名 feat/x/387 がある', () => ({ owner: 'own er', repository: 'repo' }))
    const result = whenStepSync('リモートとブランチ名から作業中の Issue を求める', () => activeIssueFromBranch(badRemote, 'feat/x/387'))
    thenStepSync('作業中の Issue を返さない', () => {
      expect(result).toBeUndefined()
    })
  })
})
