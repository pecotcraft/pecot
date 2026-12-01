// c-coordinate が、スレッドを立てる場所（RC とクラウド）を選ばず、場所に依らない割り振りの決まりだけを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'
const THREAD = 'skills/c-coordinate/references/thread.md'

describe('スレッドを立てる場所', () => {
  it('c-coordinate は、作業場所の選び方と端末の一覧の読み方を持たない', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。RC とクラウドの作業場所の選び分け、`list_devices` で作業場所を読む記載、RC のスレッドの立て方が本文に存在しないことを確認します。')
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

  it('c-coordinate は、承認された Issue ごとに新しいスレッドを立て、1 つのスレッドで 1 つの Issue と 1 つのリポだけを扱う', async () => {
    await explains('`c-coordinate` の references の「スレッドの立て方」のテストです。場所に依らない決まりとして、承認された Issue ごとに新しいスレッドを立て、1 つのスレッドで扱う Issue とリポを 1 つずつにすることを確認します。')
    let text = ''
    await step('references のスレッドの立て方を読む', () => {
      text = readPluginFile(THREAD)
    })
    await step('場所に依らない決まりが残っていることを確かめる', () => {
      expect(text).toContain('承認された Issue ごとに新しいスレッドを立て')
      expect(text).toContain('1 つのスレッドで扱うのは、1 つの Issue と 1 つのリポだけ')
    })
  })
})
