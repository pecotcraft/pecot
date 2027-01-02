/**
@module-tag component
*/
import { afterEach, describe, expect, it } from 'vitest'

import { type ChildStdin, childStdin, setChildStdin } from '../child-stdin.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PW-MCP-COMMON')

afterEach(() => {
  setChildStdin('inherit')
})

describe('childStdin', () => {
  it('設定を変更していない場合は、子プロセスの標準入力を親から継承する', async () => {
    await explains('子プロセスの標準入力の設定（`childStdin`）を変更していない場合に、既定値が `inherit` であることを確認します。')
    givenStepSync('子プロセスの標準入力の設定を変更していない', () => 'inherit')
    const value = whenStepSync('設定を読む', () => childStdin())
    thenStepSync('継承する設定を返す', () => {
      expect(value).toBe('inherit')
    })
  })

  it('切り替えると、切り替えた値を返す', async () => {
    await explains('子プロセスの標準入力の設定を `setChildStdin` で切り替えた場合に、`childStdin` が切り替えた値（`ignore`）を返すことを確認します。')
    const next = givenStepSync('切り替える先の設定 ignore がある', (): ChildStdin => 'ignore')
    whenStepSync('設定を切り替える', () => {
      setChildStdin(next)
    })
    const value = whenStepSync('設定を読む', () => childStdin())
    thenStepSync('切り替えた設定を返す', () => {
      expect(value).toBe('ignore')
    })
  })
})
