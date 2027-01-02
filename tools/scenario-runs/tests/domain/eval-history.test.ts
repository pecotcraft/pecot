/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { parseHistory } from '../../src/domain/eval-history.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

describe('parseHistory', () => {
  it('「利用者:」「Claude:」の行で区切った文を、発言の並びにする', async () => {
    await explains('前のやりとりの読み取りのテストです。利用者と Claude の発言が交互に並ぶ場合、発言ごとの本文を前後の空行を除いて返すことを確認します。')
    const text = givenStepSync('利用者と Claude の発言が交互に並ぶ', () => '利用者:\n#13 を直してください\n\nClaude:\n計画を投稿しました。\n承認をお願いします。\n\n利用者:\n見ました\n')
    const turns = whenStepSync('やりとりを読む', () => parseHistory(text))
    thenStepSync('3 つの発言を順に返す', () => {
      expect(turns).toEqual([
        { role: 'user', text: '#13 を直してください' },
        { role: 'assistant', text: '計画を投稿しました。\n承認をお願いします。' },
        { role: 'user', text: '見ました' },
      ])
    })
  })

  it('Claude の発言から始まるやりとりは、交互でないとしてエラーにする', async () => {
    await explains('前のやりとりの読み取りのテストです。最初の発言が Claude の場合、交互の並びを求めるエラーになることを確認します。')
    const text = givenStepSync('Claude の発言から始まる', () => 'Claude:\n起票してよいですか\n')
    const message = whenStepSync('やりとりを読む', () => thrownMessage(() => parseHistory(text)))
    thenStepSync('交互の並びを求めるエラーになる', () => {
      expect(message).toContain('交互に並べてください')
    })
  })
  it('スラッシュのコマンドで始まる利用者の発言は、読み込むスキルと引数を持つ', async () => {
    await explains('前のやりとりの読み取りのテストです。利用者の発言が `/<プラグイン>:<スキル>` で始まる場合、その発言が読み込むスキルの名前と、続く引数を返すことを確認します。')
    const text = givenStepSync('利用者の発言が /pecot-w:w-active で始まる', () => '利用者:\n/pecot-w:w-active example-org/example-app#7\n\nClaude:\nシナリオの案です。\n')
    const turns = whenStepSync('やりとりを読む', () => parseHistory(text))
    thenStepSync('利用者の発言に、スキルの名前と引数がある', () => {
      expect(turns[0]).toEqual({ role: 'user', text: '/pecot-w:w-active example-org/example-app#7', skill: { name: 'pecot-w:w-active', args: 'example-org/example-app#7' } })
      expect(turns[1]).toEqual({ role: 'assistant', text: 'シナリオの案です。' })
    })
  })

  it('Claude の発言の決定のカードは、発言の文から分けて、問いと選択肢にする', async () => {
    await explains('前のやりとりの読み取りのテストです。Claude の発言の後に決定のカードがある場合、発言の文にカードを含めず、カードの問いと選択肢ごとの名前と説明を返すことを確認します。')
    const text = givenStepSync('Claude の発言の後に、選択肢が 2 つの決定のカードがある', () => '利用者:\n直してください\n\nClaude:\nカードで伺います。\n\nClaude が出した決定のカード:\n問い: 何文字で切りますか\n選択肢: 50 文字（51 文字目から後ろを切り、挨拶します）、20 文字（21 文字目から後ろを切ります）\n')
    const turns = whenStepSync('やりとりを読む', () => parseHistory(text))
    thenStepSync('発言の文と、カードの問いと選択肢を返す', () => {
      expect(turns[1]).toEqual({
        role: 'assistant',
        text: 'カードで伺います。',
        card: { question: '何文字で切りますか', options: [{ label: '50 文字', consequence: '51 文字目から後ろを切り、挨拶します' }, { label: '20 文字', consequence: '21 文字目から後ろを切ります' }] },
      })
    })
  })

  it('Claude の発言の後に呼び出したスキルは、発言の文から分けて、名前・引数・結果にする', async () => {
    await explains('前のやりとりの読み取りのテストです。Claude の発言の後にスキルの呼び出しと決定のカードがある場合、発言の文に両方を含めず、スキルの名前・引数・結果とカードを返すことを確認します。')
    const text = givenStepSync('Claude の発言の後に、スキルの呼び出しと決定のカードがある', () => '利用者:\n直してください\n\nClaude:\nレビューします。\n\nClaude が呼び出したスキル:\n名前: pecot-w:w-plan-review\n引数: plan-7.md\n結果: 指摘は 1 件です。\n\nClaude が出した決定のカード:\n問い: 直しますか\n選択肢: 直す（直します）、やめる（直しません）\n')
    const turns = whenStepSync('やりとりを読む', () => parseHistory(text))
    thenStepSync('発言の文と、スキルの呼び出しとカードを返す', () => {
      expect(turns[1]).toEqual({
        role: 'assistant',
        text: 'レビューします。',
        fork: { name: 'pecot-w:w-plan-review', args: 'plan-7.md', result: '指摘は 1 件です。' },
        card: { question: '直しますか', options: [{ label: '直す', consequence: '直します' }, { label: 'やめる', consequence: '直しません' }] },
      })
    })
  })

  it.each([
    { case: '「利用者:」の行の前に文がある', text: '前置き\n利用者:\n直してください\n', message: '「利用者:」の行から書いてください' },
    { case: '話し手の行が無い', text: '\n\n', message: '「利用者:」「Claude:」の行がありません' },
    { case: '決定のカードの選択肢が 1 つの', text: '利用者:\n直してください\n\nClaude:\n伺います。\n\nClaude が出した決定のカード:\n問い: 直しますか\n選択肢: 直す（直します）\n', message: '2 つ以上書いてください' },
    { case: '決定のカードの後に文がある', text: '利用者:\n直してください\n\nClaude:\n伺います。\n\nClaude が出した決定のカード:\n問い: 直しますか\n選択肢: 直す（直します）、やめる（直しません）\nお返事をお待ちします。\n', message: '発言の最後に' },
    { case: '決定のカードの選択肢の 1 つに説明が無い', text: '利用者:\n直してください\n\nClaude:\n伺います。\n\nClaude が出した決定のカード:\n問い: 直しますか\n選択肢: 直す（直します）、保留、やめる（直しません）\n', message: '2 つ以上書いてください' },
    { case: '決定のカードに選択肢の行が無い', text: '利用者:\n直してください\n\nClaude:\n伺います。\n\nClaude が出した決定のカード:\n問い: 直しますか\n', message: '発言の最後に' },
    { case: '呼び出したスキルに結果の行が無い', text: '利用者:\n直してください\n\nClaude:\nレビューします。\n\nClaude が呼び出したスキル:\n名前: pecot-w:w-plan-review\n引数: plan-7.md\n', message: '3 行で書いてください' },
    { case: '発言の本文が空', text: '利用者:\n直してください\n\nClaude:\n\n', message: '2 番目の発言が空です' },
  ])('$case やりとりは、エラーにする', async ({ text, message }) => {
    await explains('前のやりとりの読み取りのテストです。最初の話し手の行の前の文、話し手の行が無い文、本文の空の発言、形の崩れた決定のカードとスキルの呼び出しの場合に、それぞれ直し方を示すエラーになることを確認します。最初の話し手の行の前の空行は読み飛ばします。')
    const given = givenStepSync('形の崩れたやりとりがある', () => `\n${text}`)
    const thrown = whenStepSync('やりとりを読む', () => thrownMessage(() => parseHistory(given)))
    thenStepSync('直し方を示すエラーになる', () => {
      expect(thrown).toContain(message)
    })
  })
})
