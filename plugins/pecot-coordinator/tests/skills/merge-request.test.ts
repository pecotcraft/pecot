// c-coordinate が、PR がマージできる状態になってから初めて、定型でマージを頼む決まりを持つかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'

describe('マージの依頼', () => {
  it('c-coordinate は、PR ができた時点と CI を待つ間は報告せず、マージできる状態になってからマージを頼む', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。PR の作成時と CI の待機中は報告せず、`mergeable_state` が `clean` になった時点でマージの依頼として報告し、スレッドの一覧の状態で判断しないことが書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('マージを頼む時点の決まりがあることを確かめる', () => {
      expect(text).toContain('PR ができた時点と、CI を待つ間は、利用者に報告しない')
      expect(text).toContain('PR がマージできる状態になった時点で初めて、下の「マージの依頼の投稿」の定型で報告する')
      expect(text).toContain('`mergeable_state` が `clean` であることで見る。`unknown` なら読み直す')
      expect(text).toContain('スレッドの一覧の状態（対応待ち・レビュー待ち）を、マージできるかの判断に使わない')
    })
  })

  it('c-coordinate は、マージを頼む投稿を、見出し・PR の題・Issue と PR のリンク・依頼の 1 文の定型で 1 件ずつ出す', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。マージを頼む投稿の定型が、見出し・PR の題・Issue と PR へのリンク・依頼の 1 文で書かれ、1 件の PR につき 1 つの投稿にすることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('定型と、投稿の数と見出しの使い道の決まりがあることを確かめる', () => {
      expect(text).toContain([
        '### #<Issue の番号>のPRが提出されています',
        '**<PR の題をそのまま>**',
        '',
        '- Issue: [#<Issue の番号> を開く](<Issue の URL>)',
        '- PR: [#<PR の番号> を開く](<PR の URL>)',
        '',
        'ご確認のうえ、マージをお願いいたします。',
      ].join('\n'))
      expect(text).toContain('マージを頼む投稿は、1 件の PR につき 1 つにし、次の定型で書く。要点・補足などの文を足さない。')
      expect(text).toContain('マージの依頼の投稿だけに使う')
    })
  })

  it('c-coordinate は、PR がマージされるたびに開いている PR を読み直し、コンフリクトした PR を担当のスレッドに直させる', async () => {
    await explains('`c-coordinate` の SKILL.md のテストです。PR のマージのたびに開いている PR の `mergeable_state` を読み直し、`dirty` の PR を担当のスレッドにすぐ直させることが書かれていることを確認します。')
    let text = ''
    await step('SKILL.md を読む', () => {
      text = readPluginFile(SKILL)
    })
    await step('マージの後に開いている PR を読み直す決まりがあることを確かめる', () => {
      expect(text).toContain('PR がマージされるたびに、開いている PR をすべて `list_pull_requests` で集め、`pull_request_read`（`get`）で `mergeable_state` を読み直す。`dirty` の PR は、担当のスレッドにすぐ直させる')
    })
  })
})
