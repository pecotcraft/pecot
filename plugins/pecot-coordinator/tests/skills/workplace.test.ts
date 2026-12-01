// c-coordinate が、スレッドを起こす場所（RC とクラウド）を選ばず、場所に依らない割り振りの決まりだけを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('スレッドを起こす場所', () => {
  it('c-coordinate は、作業場所の選び方と端末の一覧の読み方を持たない', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。RC とクラウドの作業場所の選び分け、`list_devices` で作業場所を読む記載、RC のスレッドの起こし方が本文に存在しないことを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('作業場所・RC・list_devices の語が無いことを確かめる', () => {
      expect(text).not.toContain('作業場所')
      expect(text).not.toMatch(/\bRC\b/u)
      expect(text).not.toContain('list_devices')
    })
  })

  it('c-coordinate は、1 つの Issue に 1 つのスレッドと、終わったら新しいスレッドで文脈を切る決まりを持つ', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。場所に依らない決まりとして、同じ Issue を 2 つのスレッドに割り振らないことと、終わったスレッドに次のタスクを渡さず新しいスレッドを起こすことが書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('場所に依らない決まりが残っていることを確かめる', () => {
      expect(text).toContain('1 つのスレッド・1 つの Issue・1 つのリポを対にする')
      expect(text).toContain('同じ Issue を 2 つのスレッドに割り振らない')
      expect(text).toContain('新しいスレッドを起こし、文脈を切る')
    })
  })
})
