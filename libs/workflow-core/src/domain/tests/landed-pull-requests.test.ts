/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import type { PullRequestReadout } from '../issue-readout.js'
import { landedPullRequests, latestMerged } from '../landed-pull-requests.js'
import { createRepositoryReference } from '../repository-resolver.js'

testFeature('PW-MCP-PR_RESTACK')

type Merge = Pick<PullRequestReadout, 'number' | 'headRefName' | 'baseRefName'> & { readonly mergedAt: string | undefined }

function merged({ number, headRefName, baseRefName, mergedAt }: Readonly<Merge>, extra: Readonly<Partial<PullRequestReadout>> = {}): PullRequestReadout {
  return { repository: createRepositoryReference('acme', 'demo'), isDraft: false, isCrossRepository: false, state: 'MERGED', number, headRefName, baseRefName, ...mergedAt !== undefined && { mergedAt }, ...extra }
}

describe('landedPullRequests', () => {
  it.for([
    { name: '子の PR より先に親の PR へマージされた PR があると', lowerMergedAt: '2026-11-01T00:00:00Z', expected: [1, 2] },
    { name: '親の PR のマージの後に親のブランチへマージされた PR があると', lowerMergedAt: '2026-11-03T00:00:00Z', expected: [1] },
    { name: '親のブランチへマージされた PR の日時が無いと', lowerMergedAt: undefined, expected: [1, 2] },
  ])('$name、変更が main に届いた PR だけを返す', async ({ lowerMergedAt, expected }) => {
    await explains('変更が base に届いた PR を求める `landedPullRequests` のテストです。マージ先のブランチが後から `main` へマージされた PR を含み、先に `main` へマージされていた PR は含まないことを確認します。')
    const pullRequests = givenStepSync('main へマージされた PR と、そのブランチへマージされた PR がある', () => [
      merged({ number: 1, headRefName: 'feat/10', baseRefName: 'main', mergedAt: '2026-11-02T00:00:00Z' }),
      merged({ number: 2, headRefName: 'feat/11', baseRefName: 'feat/10', mergedAt: lowerMergedAt }),
    ])
    const landed = whenStepSync('main に届いた PR を求める', () => landedPullRequests('main', pullRequests))
    thenStepSync('届いた PR の番号が返る', () => {
      expect(landed.map(({ number }) => number)).toStrictEqual(expected)
    })
  })

  it('開いた PR と fork の PR を、変更が届いた PR に含めない', async () => {
    await explains('変更が base に届いた PR を求める `landedPullRequests` のテストです。開いている PR と、fork からマージされた PR を含まないことを確認します。')
    const pullRequests = givenStepSync('main への、開いた PR と fork の PR がある', () => [
      merged({ number: 1, headRefName: 'feat/10', baseRefName: 'main', mergedAt: undefined }, { state: 'OPEN' }),
      merged({ number: 2, headRefName: 'feat/10', baseRefName: 'main', mergedAt: '2026-11-02T00:00:00Z' }, { isCrossRepository: true }),
    ])
    const landed = whenStepSync('main に届いた PR を求める', () => landedPullRequests('main', pullRequests))
    thenStepSync('1 件も返らない', () => {
      expect(landed).toStrictEqual([])
    })
  })
})

describe('latestMerged', () => {
  it('最後にマージされた PR を返す', async () => {
    await explains('最後にマージされた PR を求める `latestMerged` のテストです。並び順と関係なく、マージの日時で最新の PR を返すことを確認します。')
    const pullRequests = givenStepSync('マージの日時の異なる 3 件の PR がある', () => [
      merged({ number: 1, headRefName: 'feat/10', baseRefName: 'main', mergedAt: '2026-11-01T00:00:00Z' }),
      merged({ number: 2, headRefName: 'feat/10', baseRefName: 'main', mergedAt: '2026-11-03T00:00:00Z' }),
      merged({ number: 3, headRefName: 'feat/10', baseRefName: 'main', mergedAt: '2026-11-02T00:00:00Z' }),
    ])
    const latest = whenStepSync('最後の PR を求める', () => latestMerged(pullRequests))
    thenStepSync('最後にマージされた PR を返す', () => {
      expect(latest?.number).toBe(2)
    })
  })
})
