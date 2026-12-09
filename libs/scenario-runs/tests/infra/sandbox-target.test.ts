import { describe, expect, it } from 'vitest'

import { sandboxTarget } from '../../src/infra/sandbox-target.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

describe('sandboxTarget', () => {
  it('作業ブランチの末尾に Issue の番号があると、検証用のリポとボードと名前の接頭辞を返す', async () => {
    await explains('検証用の場所を決める関数のテストです。作業ブランチが `/<数字>` で終わり、環境変数 `PECOT_CUJ_ISSUE` が無い場合に、検証用のリポとボードと、sweep の正規表現に合う名前の接頭辞を返すことを確認します。')
    const input = givenStepSync('作業ブランチが claude/project-thread-5k872b/1097 で、環境変数 PECOT_CUJ_ISSUE が無い', () => ({ branch: 'claude/project-thread-5k872b/1097', environment: {} }))
    const target = whenStepSync('sandboxTarget を呼び出す', () => sandboxTarget(input))
    thenStepSync('リポが pecotcraft/pecot-sandbox、ボードが pecotcraft の 3 番になる', () => {
      expect(target).toMatchObject({ owner: 'pecotcraft', repo: 'pecotcraft/pecot-sandbox', projectNumber: 3, issue: 1097 })
    })
    thenStepSync('題の接頭辞が [cuj 1097-<4 文字>]、ブランチの接頭辞が cuj/1097-<4 文字> になる', () => {
      expect(target.titlePrefix).toMatch(/^\[cuj 1097-[\da-z]{4}\]$/)
      expect(target.branchPrefix).toBe(`cuj/1097-${target.titlePrefix.slice(-5, -1)}`)
    })
  })

  it('環境変数 PECOT_CUJ_ISSUE があると、作業ブランチより先にその番号を使う', async () => {
    await explains('検証用の場所を決める関数のテストです。Issue の番号の無いブランチから再実行する場合に、環境変数 `PECOT_CUJ_ISSUE` の番号を名前に使うことを確認します。')
    const input = givenStepSync('作業ブランチが main で、PECOT_CUJ_ISSUE に 1200 を設定している', () => ({ branch: 'main', environment: { PECOT_CUJ_ISSUE: '1200' } }))
    const target = whenStepSync('sandboxTarget を呼び出す', () => sandboxTarget(input))
    thenStepSync('題の接頭辞が [cuj 1200-<4 文字>] になる', () => {
      expect(target.titlePrefix).toMatch(/^\[cuj 1200-[\da-z]{4}\]$/)
    })
  })

  it('Issue の番号を決められないと、書き込みの前に中止する', async () => {
    await explains('検証用の場所を決める関数のテストです。作業ブランチが Issue の番号で終わらず、環境変数も無い場合に、名前を返さずに例外を送出することを確認します（FR-019）。')
    const input = givenStepSync('作業ブランチが main で、PECOT_CUJ_ISSUE が無い', () => ({ branch: 'main', environment: {} }))
    const message = whenStepSync('sandboxTarget を呼び出す', () => thrownMessage(() => sandboxTarget(input)))
    thenStepSync('検証用の名前に使う Issue の番号を決められないことを示す例外を送出する', () => {
      expect(message).toContain('cannot determine the Issue number')
      expect(message).toContain('PECOT_CUJ_ISSUE')
    })
  })
})
