// c-start が、スレッドを立てる場所（RC とクラウド）を選ばず、場所に依らない割り振りの決まりだけを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'

const SKILL = 'skills/c-start/SKILL.md'

describe('スレッドを立てる場所', () => {
  it('c-start は、作業場所の選び方と端末の一覧の読み方を持たない', async () => {
    await explains('`c-start` の SKILL.md のテストです。RC とクラウドの作業場所の選び分け、`list_devices` で作業場所を読む記載、RC のスレッドの立て方が本文に存在しないことを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const text = await whenStep('SKILL.md を読む', () => readPluginFile(file))
    await thenStep('作業場所・RC・list_devices の語が無い', () => {
      expect(text).not.toContain('作業場所')
      expect(text).not.toMatch(/\bRC\b/u)
      expect(text).not.toContain('list_devices')
    })
  })

  it('c-start は、承認された Issue ごとに新しいスレッドを立て、1 つのスレッドで 1 つの Issue と 1 つのリポだけを扱う', async () => {
    await explains('`c-start` の「承認された Issue のスレッドを立てる」の段のテストです。場所に依らない決まりとして、承認された Issue ごとに新しいスレッドを立て、1 つのスレッドで扱う Issue とリポを 1 つずつにすることを確認します。')
    const file = await givenStep('c-start の SKILL.md がある', () => SKILL)
    const text = await whenStep('SKILL.md を読む', () => readPluginFile(file))
    await thenStep('場所に依らない割り振りの決まりが残っている', () => {
      expect(text).toContain('利用者が名指しで作業を頼んだ Issue ごとに、新しいスレッドを立て')
      expect(text).toContain('1 つのスレッドには 1 つの Issue と 1 つのリポを割り振る')
    })
  })
})
