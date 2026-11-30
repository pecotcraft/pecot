// c-coordinate の、定期の巡回と起動の承認の決まりが、スキルと公開サイトの両方にあるかを確かめる。
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { pluginRoot, readPluginFile } from '../_helpers/plugin.js'
import { step } from '../_helpers/step.js'

const SKILL = 'skills/c-coordinate/SKILL.md'
const SITE_PAGE = path.join(pluginRoot, '../../libs/interface-spec/docs/reference/tools/pecot-coordinator.rst')

// 見出しから次の同じ深さの見出しまでの本文を返す。見出しの番号は無視する。見出しが無ければ空文字
function section(text: string, heading: string): string {
  const lines = text.split('\n')
  const start = lines.findIndex(line => line.startsWith('## ') && line.endsWith(` ${heading}`))
  if (start === -1) return ''
  const end = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  return lines.slice(start + 1, end === -1 ? undefined : end).join('\n')
}

// reStructuredText の `-` の下線の見出しから、次の同じ見出しまでの本文を返す。見出しが無ければ空文字
function rstSection(text: string, heading: string): string {
  const lines = text.split('\n')
  const isHeading = (index: number) => /^-+$/.test(lines[index + 1] ?? '')
  const start = lines.findIndex((line, index) => line === heading && isHeading(index))
  if (start === -1) return ''
  const end = lines.findIndex((_line, index) => index > start + 1 && isHeading(index))
  return lines.slice(start + 2, end === -1 ? undefined : end).join('\n')
}

describe('定期の巡回', () => {
  it('c-coordinate の定期の巡回の節は、置く条件・間隔の既定・1 文のプロンプト・止め方を持つ', async () => {
    await explains('`c-coordinate` の「定期の巡回」の節のテストです。利用者が頼んだときに予定タスクを 1 つ置くこと、間隔の既定が 1 時間であること、止めるよう言われたら消すことが書かれていることを確認します。')
    let body = ''
    await step('SKILL.md から定期の巡回の節を読む', () => {
      body = section(readPluginFile(SKILL), '定期の巡回')
    })
    await step('節に、置く条件・間隔・プロンプト・止め方があることを確かめる', () => {
      expect(body).toContain('頼まれる前に置かない')
      expect(body).toContain('言わなければ 1 時間にする')
      expect(body).toContain('`/pecot-c:c-coordinate` で巡回する')
      expect(body).toContain('既にあれば、足さない')
      expect(body).toContain('その予定タスクを消す')
      expect(body).toContain('巡回を置いたときの履歴が無ければ')
      expect(body).toContain('カードを出さない')
    })
  })

  it('c-coordinate の割り振りの節は、Issue ごとに決定のカードで起動を聞き、承認された Issue だけを割り振る', async () => {
    await explains('`c-coordinate` の「割り振ってスレッドを起こす」の節のテストです。起動を決定のカードで聞くこと、開いたカードに重ねないこと、名指しの発言を承認とすることが書かれていることを確認します。')
    let body = ''
    await step('SKILL.md から割り振りの節を読む', () => {
      body = section(readPluginFile(SKILL), '割り振ってスレッドを起こす')
    })
    await step('節に、カードで聞く決まりと承認の決まりがあることを確かめる', () => {
      expect(body).toContain('起動するかを決定のカードで利用者に聞く')
      expect(body).toContain('重ねて出さない')
      expect(body).toContain('聞き直さない')
      expect(body).toContain('この会話の履歴から読む')
      expect(body).toContain('その発言を承認とし、カードを出さない')
      expect(body).toContain('承認された Issue を、空いた作業場所に割り振る')
    })
  })

  it('公開サイトの定期の巡回の節は、頼み方と、使用量・毎時の上限・止まる場面を持つ', async () => {
    await explains('公開サイトの pecot-coordinator のページの「定期の巡回」の節のテストです。置く・間隔を変える・止めるの頼み方と、使用量・毎時の上限・巡回の止まる場面を説明していることを確認します。')
    let body = ''
    await step('サイトのページから定期の巡回の節を読む', () => {
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 読むのはリポの中の決まったページだけ
      body = rstSection(readFileSync(SITE_PAGE, 'utf8'), '定期の巡回')
    })
    await step('節に、頼み方と制限の説明があることを確かめる', () => {
      expect(body).toContain('定期の巡回を始めて')
      expect(body).toContain('巡回を止めて')
      expect(body).toContain('使用量')
      expect(body).toContain('毎時の上限')
      expect(body).toContain('巡回が止まります')
    })
  })
})
