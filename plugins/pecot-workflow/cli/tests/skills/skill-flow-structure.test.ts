/* eslint-disable security/detect-non-literal-fs-filename -- 確かめるのはプラグイン内のリンク先のみ */
// w-active・w-quick・w-review・w-pr・w-issueize・w-breakdown の手順（Step の順序と見出し）が崩れていないことを確かめる。
import { existsSync, readdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { parse as parseYaml } from 'yaml'
import { z } from 'zod'

import { FAILURE_KINDS } from '@pecot/workflow-core/commands-shared/failure-kind.js'

import { explains } from '../_helpers/explains.js'
import { givenStep, thenStep, whenStep } from '../_helpers/step.js'
import { pluginRoot, readPluginFile } from './_helpers/documents.js'

const PARALLEL_SPAWN_NOTE = '並列にするため、1 メッセージ内の複数 `Agent` 呼び出しで spawn する'
const SERIAL_REASON_MARKER = '(直列の理由: ...)'
const STEP_HEADING = /^### Step (\d+)[:：] ?(.+)$/u
// マージされた後の片付けの手順を、w-help の references/after-merge.md へのリンクで読ませるスキル
const AFTER_MERGE_SKILLS = ['w-pr', 'w-active', 'w-quick', 'w-breakdown']

interface Heading {
  readonly number: number
  readonly title: string
  readonly line: number
}

function readSkill(name: string): string {
  return readPluginFile(`skills/${name}/SKILL.md`)
}

function stepHeadings(text: string): readonly Heading[] {
  const headings: Heading[] = []
  for (const [index, line] of text.split('\n').entries()) {
    const match = STEP_HEADING.exec(line.trim())
    if (match?.[1] !== undefined && match[2] !== undefined) headings.push({ number: Number(match[1]), title: match[2].trim(), line: index })
  }
  return headings
}

function titleIndex(headings: readonly Heading[], keyword: string): number {
  const position = headings.findIndex(heading => heading.title.includes(keyword))
  expect(position, `タイトルに ${keyword} を含む Step が無い`).toBeGreaterThanOrEqual(0)
  return position
}

function numberIndex(headings: readonly Heading[], step: number): number {
  const position = headings.findIndex(heading => heading.number === step)
  expect(position, `Step ${String(step)} が無い`).toBeGreaterThanOrEqual(0)
  return position
}

/**
position 番目の Step の本文。終端は次の Step 見出しと次の H2 見出しのうち早いほう
*/
function sectionBody(text: string, position: number): string {
  const lines = text.split('\n')
  const headings = stepHeadings(text)
  const start = headings.find((_, index) => index === position)?.line ?? 0
  const nextStep = headings[position + 1]?.line ?? lines.length
  const nextH2 = lines.findIndex((line, index) => index > start && line.startsWith('## '))
  const end = nextH2 === -1 ? nextStep : Math.min(nextStep, nextH2)
  return lines.slice(start, end).join('\n')
}

describe.each(['w-active', 'w-quick'])('%s の手順', (name) => {
  it('調査、計画ドラフト、承認を待つ手順の順に並ぶ', async () => {
    await explains('`w-active` と `w-quick` の `SKILL.md` に書かれた手順のテストです。Step の見出しが、調査・計画ドラフト・承認を待つの順に並んでいることを確認します。')
    const skill = await givenStep(`確かめるスキルが ${name} になっている`, () => name)
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('調査、計画ドラフト、承認を待つ手順の順に並ぶ', () => {
      expect(titleIndex(headings, '調査')).toBeLessThan(titleIndex(headings, '計画ドラフト'))
      expect(titleIndex(headings, '計画ドラフト')).toBeLessThan(titleIndex(headings, '承認を待つ'))
    })
  })

  it('確認を求める前に、通常モードで計画を Issue へ投稿する', async () => {
    await explains('`w-active` と `w-quick` の計画の投稿に関するテストです。計画ドラフトと承認を待つ Step の間に、`issue_comment_check` に通して `add_issue_comment` で投稿する Step があることを確認します。')
    const skill = await givenStep(`確かめるスキルが ${name} になっている`, () => name)
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { draft, post, body, draftBody } = await whenStep('計画ドラフトの Step・計画の投稿の Step の本文を取り出す', () => {
      const draft = titleIndex(headings, '計画ドラフト')
      const post = titleIndex(headings, '計画の投稿')
      const body = sectionBody(text, post)
      const draftBody = sectionBody(text, draft)
      return { draft, post, body, draftBody }
    })
    await thenStep('確認を求める前に、通常モードで計画を Issue へ投稿する', () => {
      expect(draftBody).toContain('`pecot-template://comment/plan`')
      expect(draft).toBeLessThan(post)
      expect(post).toBeLessThan(titleIndex(headings, '承認を待つ'))
      expect(body).toContain('`issue_comment_check` に通す。通ったら、公式の MCP の `add_issue_comment` で Issue に投稿する')
      expect(body).toContain('`comment_id`')
    })
  })

  it('調査は、ブランチ切り替えの後にある', async () => {
    await explains('`w-active` と `w-quick` の Step の順序のテストです。ブランチ切り替えの Step が、調査の Step より前に存在することを確認します。')
    const skill = await givenStep(`確かめるスキルが ${name} になっている`, () => name)
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('調査は、ブランチ切り替えの後にある', () => {
      expect(titleIndex(headings, 'ブランチ切り替え')).toBeLessThan(titleIndex(headings, '調査'))
    })
  })

  it('計画ドラフトの Step は、計画の投稿より前に、参照の clarify に従って曖昧な点を利用者に聞く', async () => {
    await explains('計画ドラフトの Step のテストです。計画の投稿より前に、参照先の `plan-clarify.md` に従って曖昧な点を利用者に質問する手順が書かれ、リンク先のファイルが存在することを確認します。')
    const skill = await givenStep(`確かめるスキルが ${name} になっている`, () => name)
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { draft, draftBody, link } = await whenStep('計画ドラフトの Step の本文を取り出す', () => {
      const draft = titleIndex(headings, '計画ドラフト')
      const draftBody = sectionBody(text, draft)
      const link = '../w-help/references/plan-clarify.md'
      return { draft, draftBody, link }
    })
    await thenStep('計画ドラフトの Step は、計画の投稿より前に、参照の clarify に従って曖昧な点を利用者に聞く', () => {
      expect(draft).toBeLessThan(titleIndex(headings, '計画の投稿'))
      expect(draftBody).toContain(`](${link}) の「clarify」に従って clarify を行う`)
      expect(draftBody).toContain('Issue と依頼の曖昧な点を利用者に聞き、答えを受けるたびに、できたファイルへ書く')
      expect(draftBody.indexOf('clarify を行う')).toBeLessThan(draftBody.indexOf('テンプレートの見出しと規則のとおりに計画を書く'))
      expect(existsSync(path.join(pluginRoot, 'skills', name, link))).toBe(true)
    })
  })

  it('調査の次が計画ドラフトで、シナリオの合意の Step を持たず、実装の Step は Red・実装・Green の順で並ぶ', async () => {
    await explains('`w-active` と `w-quick` の計画とテストファーストの手順のテストです。調査の次の Step が計画ドラフトで、シナリオの合意のカードが無いことを確認します。計画ドラフトの Step が `plan-clarify.md` の「シナリオ」の節を指すことと、実装の Step の Red・実装・Green の順も確認します。')
    const link = '../w-help/references/plan-clarify.md'
    const skill = await givenStep(`配布する ${name} の SKILL.md がある`, () => {
      const text = readSkill(name)
      return { text, headings: stepHeadings(text) }
    })
    const { order, draft, implementation } = await whenStep('Step の見出しと、計画ドラフトの Step と実装の Step の本文を読む', () => {
      const draftAt = titleIndex(skill.headings, '計画ドラフト')
      return {
        order: { research: titleIndex(skill.headings, '調査'), draft: draftAt },
        draft: sectionBody(skill.text, draftAt),
        implementation: sectionBody(skill.text, titleIndex(skill.headings, '実装')),
      }
    })
    await thenStep('調査の次が計画ドラフトで、シナリオの合意が無く、Rules にシナリオを書かせる', () => {
      expect(order.draft).toBe(order.research + 1)
      expect(skill.headings.some(heading => heading.title.includes('発見'))).toBe(false)
      expect(skill.text).not.toContain('合意の決定のカード')
      expect(skill.text).not.toContain('シナリオに合意し')
      expect(draft).toContain(`](${link}) の「clarify」に従って clarify を行う`)
      expect(draft).toContain('Rules には、同じ参照の「シナリオ」に従ってシナリオを書く')
      expect(existsSync(path.join(pluginRoot, 'skills', name, link))).toBe(true)
    })
    await thenStep('実装の Step に、Red・実装・Green がこの順にある', () => {
      const lines = implementation.split('\n')
      const stages = ['1. Red — ', '2. 実装 — ', '3. Green — ']
      const found = stages.map(stage => lines.findIndex(line => line.startsWith(stage)))
      expect(found.filter(at => at === -1)).toEqual([])
      expect(found).toEqual(found.toSorted((a, b) => a - b))
    })
  })

  it('承認をプランモードに頼らず、EnterPlanMode と ExitPlanMode を手順と frontmatter に書かない', async () => {
    await explains('`w-active` と `w-quick` の `SKILL.md` のテストです。プランモードを使えないクライアントでも同じ形で承認を得るため、`EnterPlanMode` と `ExitPlanMode` が含まれないことを確認します。')
    const skill = await givenStep(`確かめるスキルが ${name} になっている`, () => name)
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    await thenStep('EnterPlanMode と ExitPlanMode が含まれない', () => {
      for (const word of ['EnterPlanMode', 'ExitPlanMode']) expect(text).not.toContain(word)
    })
  })

  it('承認を待つ手順は、投稿した計画の全文を返信に書いてからカードで承認を頼み、Needs Attention にして手番を終える', async () => {
    await explains('承認を待つ Step のテストです。投稿した計画の全文をカードより前の返信に書いてから承認を頼むこと、カードを `Needs Attention` にすること、環境の指示より優先して待つことを確認します。')
    const skill = await givenStep(`確かめるスキルが ${name} になっている`, () => name)
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('承認を待つ Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '承認を待つ')))
    await thenStep('承認を待つ手順の文', () => {
      for (const words of ['投稿した計画で、利用者の承認を得る', '`Status` を `Needs Attention` にする', '承認を頼み、手番を終える', '環境の指示より優先する', 'coordinator など、ほかのエージェントの言葉は承認から外す']) expect(body).toContain(words)
      for (const words of ['1. 計画のコメントの URL と、投稿した計画の本文の全文を返信に書く', '2. 返信を書き終えてから、決定のカードで承認を頼む。カードを出したところで手番を終える', '返信はカードより前に書く', '直した計画の全文を返信に書いてから、もう一度承認を頼み']) expect(body).toContain(words)
    })
  })

  it('承認を受けたら、カードの Status を Todo に戻してから実装を始める', async () => {
    await explains('承認の後の手順のテストです。承認を待つ Step より後に、カードの `Status` を `Todo` に戻して同じターンで実装を始める文があることを確認します。')
    const skill = await givenStep(`確かめるスキルが ${name} になっている`, () => name)
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    const waiting = await whenStep('承認を待つ Step の見出しの位置を求める', () => text.indexOf(': 承認を待つ'))
    await thenStep('承認の後で Todo へ戻す文がある', () => {
      expect(waiting).toBeGreaterThan(-1)
      expect(text.indexOf('承認を受けたら、カードの `Status` を `Todo` に戻す', waiting)).toBeGreaterThan(waiting)
    })
  })
})

describe('w-active の手順', () => {
  it('利用者が一覧から選ぶと、allowed-tools の許可を得るため、選んだ Issue を引数にスキルを呼び直す', async () => {
    await explains('`w-active` の Step 1 のテストです。利用者が一覧から Issue を選んだ場合に、選んだ Issue を引数にしてスキルを呼び直し、引数に Issue がある場合は一覧を表示せずに Step 2 から進むと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    const body = await whenStep('Step 1 の本文を取り出す', () => sectionBody(text, 0))
    await thenStep('利用者が一覧から選ぶと、allowed-tools の許可を得るため、選んだ Issue を引数にスキルを呼び直す', () => {
      expect(body).toContain('Skill ツールで `pecot-w:w-active` を、選んだ Issue を引数にして呼び直す')
      expect(body).toContain('スキルの引数に Issue があるときは、一覧を飛ばして Step 2 から進む')
    })
  })

  it('レビューは、計画ドラフトと承認を待つ手順の間にある', async () => {
    await explains('`w-active` の Step の順序のテストです。レビューの Step が、計画ドラフトの後、承認を待つ Step の前に存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    const review = await whenStep('レビューの Step の本文を取り出す', () => titleIndex(headings, 'レビュー'))
    await thenStep('レビューは、計画ドラフトと承認を待つ手順の間にある', () => {
      expect(titleIndex(headings, '計画ドラフト')).toBeLessThan(review)
      expect(review).toBeLessThan(titleIndex(headings, '承認を待つ'))
    })
  })

  it('レビューは一巡 1 回で、再レビューを求めない', async () => {
    await explains('`w-active` のレビューの Step のテストです。`w-plan-reviewer` を一巡で 1 回だけ起動し、再レビューは不要と書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('レビューの Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'レビュー')))
    await thenStep('レビューは一巡 1 回で、再レビューを求めない', () => {
      for (const word of ['w-plan-reviewer', '一巡 1 回', '再レビューせずに次の Step へ進む']) expect(body).toContain(word)
    })
  })

  it('レビューは、w-plan-reviewer を 1 回起動し、ほかのエージェントを起動しない', async () => {
    await explains('`w-active` のレビューの Step のテストです。`Agent` ツールで `w-plan-reviewer` だけを起動し、`w-e2e-planner` や `w-implementer` など、ほかのエージェントの記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('レビューの Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'レビュー')))
    await thenStep('レビューは、w-plan-reviewer を 1 回起動し、ほかのエージェントを起動しない', () => {
      expect(body).toContain('`Agent` ツールで w-plan-reviewer を 1 回起こし')
      expect(body).toContain('agent teams が有効なら `name: w-plan-reviewer` を付ける')
      expect(body).not.toContain('agent ID を控える')
      for (const agent of ['w-e2e-planner', 'w-implementer']) expect(body).not.toContain(agent)
      for (const word of ['並列 spawn', '単発 spawn', '待機']) expect(body).not.toContain(word)
    })
  })

  it('ブランチ作成で止まったときは、エラーの案内を利用者に示し、エージェントの判断で先へ進めない', async () => {
    await explains('`w-active` のブランチ作成の Step のテストです。止まった場合は、エラーの案内を利用者に表示して止まり、先へ進む判断をエージェントが行わないと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('ブランチ作成の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'ブランチ作成')))
    await thenStep('ブランチ作成で止まったときは、エラーの案内を利用者に示し、エージェントの判断で先へ進めない', () => {
      for (const word of ['エラーの案内を利用者に示して止まる', '先へ進む判断は利用者が行う', '前提を見直すかどうかは利用者が決める', '`branch_check` が `candidates` で示すブランチにする']) expect(body).toContain(word)
    })
  })

  it('Step 1 は、着手できる Issue だけを表で表示し、どれに着手するかを決定のカードで聞く', async () => {
    await explains('`w-active` の Step 1 のテストです。着手できる Issue だけを表で利用者に表示し、どれに着手するかを決定のカードで聞くと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    await thenStep('Step 1 は、表で示した後に決定のカードで聞く', () => {
      expect(text).toContain('着手できる Issue だけを、次の表で利用者に示す')
      expect(text).toContain('表の後に、どれに着手するかを決定のカードで聞く')
    })
  })

  it('ブランチ作成では branch_check の示す base を使い、スタックして着手した旨を伝える', async () => {
    await explains('`w-active` のブランチ作成とブランチ切り替えの Step のテストです。`branch_check` が示す `base` でブランチを作成し、別の Issue の上にスタックして着手した場合は、その旨を利用者に伝えると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { create, switching } = await whenStep('ブランチ作成の Step・ブランチ切り替えの Step の本文を取り出す', () => {
      const create = sectionBody(text, titleIndex(headings, 'ブランチ作成'))
      const switching = sectionBody(text, titleIndex(headings, 'ブランチ切り替え'))
      return { create, switching }
    })
    await thenStep('ブランチ作成では branch_check の示す base を使い、スタックして着手した旨を伝える', () => {
      for (const word of ['`branch_check`', '`link-branch`', '`session_start`', '`candidates`']) expect(create).toContain(word)
      expect(switching).toContain('作ったブランチに切り替える')
      expect(switching).toContain('別の Issue の上にスタックして着手したときは、その旨を利用者に伝える')
    })
  })

  it('実装の Step は、シナリオのテストを main が cuj-run.md に従って実行すると書き、リンク先が実在する', async () => {
    await explains('`w-active` の実装の Step のテストです。計画の Rules のシナリオのテストを `cuj-run.md` に従って実行すると書かれ、リンク先のファイルが存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('実装の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '実装')))
    await thenStep('実装の Step は、シナリオのテストを main が cuj-run.md に従って実行すると書き、リンク先が実在する', () => {
      expect(body).toContain('シナリオのテストは、main が [CUJ の実行方法](../w-help/references/cuj-run.md) に従って実行する。')
      expect(existsSync(path.join(pluginRoot, 'skills', 'w-help', 'references', 'cuj-run.md'))).toBe(true)
    })
  })

  it('base の選び方を、スキルの文に書かない', async () => {
    await explains('`w-active` の `SKILL.md` のテストです。`--base` や `develop_branch` など、ブランチの基準の選び方に関する記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    await thenStep('base の選び方を、スキルの文に書かない', () => {
      expect(text).not.toContain('--base')
      expect(text).not.toContain('develop_branch')
    })
  })
})

describe('w-quick の手順', () => {
  it('w-quick は、レビューの手順を持たない', async () => {
    await explains('`w-quick` の手順のテストです。題にレビューを含む Step が存在しないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-quick になっている', () => 'w-quick')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('w-quick は、レビューの手順を持たない', () => {
      expect(headings.filter(heading => heading.title.includes('レビュー'))).toEqual([])
    })
  })

  it('Step 1 は、session_show でセッションのリポジトリを確認し、テンプレートを渡さずに issue_check で確かめて issue_write で起票する', async () => {
    await explains('`w-quick` の Step 1 のテストです。`session_show` でセッションのリポジトリを確認すると書かれていることを確認します。続けて、`template` を渡さずに `issue_check` を通し、公式の MCP の `issue_write` で Issue を作成すると書かれていることも確認します。')
    const skill = await givenStep('確かめるスキルが w-quick になっている', () => 'w-quick')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 1 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 1)))
    await thenStep('Step 1 は、session_show でセッションのリポジトリを確認し、テンプレートを渡さずに issue_check で確かめて issue_write で起票する', () => {
      expect(body).toContain('公式の MCP の `issue_write` で、Issue を作る')
      expect(body).toContain('`session_show`')
      expect(body).toContain('`issue_check` に、`template` を渡さずに通す')
    })
  })

  it('Step 2 は、branch_check に通して link-branch でブランチを作り、session_start で記録して切り替える', async () => {
    await explains('`w-quick` の Step 2 のテストです。`branch_check` に通してから github-ops の `link-branch` でブランチを作成すると書かれていることを確認します。続けて `session_start` で手元に記録し、`git checkout` で切り替えることも確認します。')
    const skill = await givenStep('確かめるスキルが w-quick になっている', () => 'w-quick')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 2 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 2)))
    await thenStep('Step 2 は、branch_check に通して link-branch でブランチを作り、session_start で記録して切り替える', () => {
      for (const word of ['`branch_check`', '`link-branch`', '`session_start` を使って手元に作業を記録し']) expect(body).toContain(word)
      expect(body).toContain('git checkout')
    })
  })
})

describe('w-review の手順', () => {
  it('Step は 1〜4 だけで、採否を聞く・直す・resolve する Step を持たない', async () => {
    await explains('`w-review` の手順のテストです。Step が 1 から 4 までだけで、`AskUserQuestion` や `w-implementer` など、採否の確認や修正に関する記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('Step は 1〜4 だけで、採否を聞く・直す・resolve する Step を持たない', () => {
      expect(headings.map(heading => heading.number)).toEqual([1, 2, 3, 4])
      for (const word of ['AskUserQuestion', 'resolveReviewThread', 'review-resolution', 'w-implementer']) expect(text).not.toContain(word)
    })
  })

  it('w-review は、Step 1 の前に、引数の project を使わない理由を書く', async () => {
    await explains('`w-review` の手順の冒頭のテストです。引数の `project=<名前>` を使わないことと、その理由として使うツールがボードの設定を読まないことが書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { start, preamble } = await whenStep('w-review の Step 1 より前の説明を取り出す', () => {
      const lines = text.split('\n')
      const start = lines.indexOf('## 手順')
      const preamble = lines.slice(start, headings[0]?.line).join('\n')
      return { start, preamble }
    })
    await thenStep('w-review は、Step 1 の前に、引数の project を使わない理由を書く', () => {
      expect(start).toBeGreaterThanOrEqual(0)
      expect(preamble).toContain('このスキルが使う pecot-workflow の MCP ツール（`issue_comment_check`）はボードの設定を読まないので、引数の `project=<名前>` は読み飛ばす。')
    })
  })

  it('w-review の Step 1 は、スタックし直さない', async () => {
    await explains('`w-review` の Step 1 のテストです。`pr_restack` に関する記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('w-review の Step 1 は、スタックし直さない', () => {
      expect(sectionBody(text, numberIndex(headings, 1))).not.toContain('pr_restack')
    })
  })

  it('2 巡目以降は、前の指摘が直ったかを先に判定し、F-NN を振り直さない', async () => {
    await explains('`w-review` の 2 巡目以降の手順のテストです。前回の指摘ごとに、直ったかどうかを判定する手順があり、番号は PR 内の通し番号として振り直さないと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('2 巡目以降は、前の指摘が直ったかを先に判定し、F-NN を振り直さない', () => {
      expect(sectionBody(text, numberIndex(headings, 2))).toContain('F-NN ごとに、直ったか・直っていないかを決める')
      expect(sectionBody(text, numberIndex(headings, 4))).toContain('番号は PR の中の通し番号にし、付与し直さない。')
      expect(text).not.toMatch(/R\d+\/F-/u)
    })
  })

  it('w-review の Step 1 は、PR が閉じる Issue とコメントを公式の MCP で読み、計画が存在しなければ計画と比較する手順を省略する', async () => {
    await explains('`w-review` の Step 1 のテストです。PR を `pull_request_read` で読み、閉じるキーワードの Issue を `issue_read` で読むと書かれていることを確認します。計画が存在しない場合は、比較を省略してレビューを続けることも確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 1 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 1)))
    await thenStep('w-review の Step 1 は、PR が閉じる Issue とコメントを公式の MCP で読み、計画が存在しなければ計画と比較する手順を省略する', () => {
      expect(body).not.toContain('pr_show')
      for (const phrase of ['`pull_request_read`', '閉じるキーワード', '`issue_read`', '`get_comments`', '`## Story` と `## Rules`', '計画と照らす手順を飛ばしてレビューを続ける']) expect(body).toContain(phrase)
    })
  })

  it('視点の参照は、[tech] の節の下に、計画と比較する節を持つ', async () => {
    await explains('`review-viewpoints.md` のテストです。`[tech]` の節の下に「計画と照らす」の節が存在し、`w-review` の Step 3 がその節を参照することを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { viewpoints, tech } = await whenStep('review-viewpoints.md を読む', () => {
      const viewpoints = readPluginFile('skills/w-review/references/review-viewpoints.md')
      const tech = viewpoints.indexOf('## [tech] ')
      return { viewpoints, tech }
    })
    await thenStep('視点の参照は、[tech] の節の下に、計画と比較する節を持つ', () => {
      expect(tech).toBeGreaterThanOrEqual(0)
      expect(viewpoints.indexOf('### 計画と照らす', tech)).toBeGreaterThan(tech)
      expect(sectionBody(text, numberIndex(headings, 3))).toContain('「計画と照らす」')
    })
  })

  it('Step 3 は、main が視点の参照に従ってレビューし、サブエージェントを起こさない', async () => {
    await explains('`w-review` の Step 3 のテストです。`main` が視点の参照に従って diff をレビューすると書かれ、リンク先のファイルが存在し、サブエージェントの起動に関する記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const link = await givenStep('視点の参照先のパスを用意する', () => 'references/review-viewpoints.md')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 3 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 3)))
    await thenStep('Step 3 は、main が視点の参照に従ってレビューし、サブエージェントを起こさない', () => {
      expect(body).toContain('main が diff をレビューする')
      expect(body).toContain(link)
      expect(existsSync(path.join(pluginRoot, 'skills', 'w-review', link))).toBe(true)
      for (const word of ['`Agent`', '`SendMessage`', 'w-plan-reviewer', 'cuj-run.md']) expect(body).not.toContain(word)
    })
  })

  it('Step 4 のインラインコメントは、レビューの指摘に視点の印を付け、外部のレビュアーの指摘には付けない', async () => {
    await explains('`w-review` の Step 4 のインラインコメントのテストです。指摘を `**F-NN** [視点の印]` の形で始め、`[tech]` や `[cuj]` の印を付け、外部のレビュアーの指摘には印を付けないと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 4 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 4)))
    await thenStep('Step 4 のインラインコメントは、レビューの指摘に視点の印を付け、外部のレビュアーの指摘には付けない', () => {
      expect(body).toContain('`**F-NN** [視点の印]` で始める')
      for (const mark of ['`[tech]`', '`[cuj]`']) expect(body).toContain(mark)
      expect(body).toContain('外部のレビュアーの指摘には印を付けない')
    })
  })

  it('Step 4 は、インラインコメントを action の MCP ツールで投稿し、gh を使わない', async () => {
    await explains('`w-review` の Step 4 のテストです。`create_inline_comment` を使ってインラインコメントを投稿すると書かれ、`gh api` や `gh auth` を使う記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 4 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 4)))
    await thenStep('Step 4 は、インラインコメントを action の MCP ツールで投稿し、gh を使わない', () => {
      expect(body).toContain('`create_inline_comment`')
      expect(text).not.toMatch(/\bgh (api|auth)\b/u)
    })
  })

  it('Step 4 は、投稿で終わる', async () => {
    await explains('`w-review` の Step 4 のテストです。指摘を投稿したら終わり、このスキルの仕事が指摘の投稿までであると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-review になっている', () => 'w-review')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('Step 4 は、投稿で終わる', () => {
      expect(sectionBody(text, numberIndex(headings, 4))).toContain('投稿したら終わる。このスキルの仕事は指摘の投稿までとする。')
    })
  })
})

describe('w-pr の手順', () => {
  it('Step 5 は、CI を待つ Step 4 の後で、レビューの指摘に対応する', async () => {
    await explains('`w-pr` の Step の順序のテストです。レビューの指摘に対応する Step が、CI を待って修正する Step より後に存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('Step 5 は、CI を待つ Step 4 の後で、レビューの指摘に対応する', () => {
      expect(titleIndex(headings, 'CI を待って直す')).toBeLessThan(titleIndex(headings, 'レビューの指摘に対応'))
    })
  })

  it('Step 5 は、採否を利用者に聞かず、main が決めて対応してから報告する', async () => {
    await explains('`w-pr` の Step 5 のテストです。採否を利用者に質問せず、`main` が F-NN ごとに対応か対応不要かを決め、対応を終えてから報告すると書かれ、既定は対応とすることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 は、採否を利用者に聞かず、main が決めて対応してから報告する', () => {
      expect(body).not.toContain('AskUserQuestion')
      expect(body).toContain('#### 対応の可否の決定')
      expect(body).toContain('採否は、main が F-NN ごとに「対応」か「対応不要」かを決め、対応を終えてから利用者に報告する。')
      expect(body).toContain('既定は「対応」にする')
    })
  })

  it('Step 5 は、対応不要にできる場合を絞り、理由に根拠を添えてスレッドに返信させる', async () => {
    await explains('`w-pr` の Step 5 のテストです。対応不要にできる場合を限定し、その理由に根拠を添えてスレッドへ返信すると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 は、対応不要にできる場合を絞り、理由に根拠を添えてスレッドに返信させる', () => {
      for (const word of ['指摘が事実と違う', '承認された計画や Issue の決めた仕様・挙動と食い違う', 'その理由に同意する', '確かめた根拠', '「対応」か「対応不要」のどちらかに決める', '対応不要の F-NN のスレッドに、理由を返信する']) expect(body).toContain(word)
    })
  })

  it('Step 5 は、main が直すことを基本にし、委譲する条件を subagent-usage.md から読ませる', async () => {
    await explains('`w-pr` の Step 5 のテストです。`main` が修正することを基本とし、委譲する条件を `subagent-usage.md` で参照させる記述があり、リンク先のファイルが存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const link = await givenStep('subagent-usage.md への参照先のパスを用意する', () => '../w-help/references/subagent-usage.md')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 は、main が直すことを基本にし、委譲する条件を subagent-usage.md から読ませる', () => {
      expect(body).toContain('main が採用分を修正することを基本にする')
      expect(body).toContain('該当しなければ main が修正する')
      expect(body).toContain(link)
      expect(existsSync(path.join(pluginRoot, 'skills', 'w-pr', link))).toBe(true)
      expect(body.indexOf(link)).toBeLessThan(body.indexOf('複数 w-implementer の並列起動を既定とする'))
    })
  })

  it('Step 5 は、委譲するときに複数の w-implementer の並列起動を既定にし、直列の理由を書かせる', async () => {
    await explains('`w-pr` の Step 5 のテストです。修正を委譲する場合に、複数の `w-implementer` を並列に起動することを既定とし、直列にする理由を書く記述が含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 は、委譲するときに複数の w-implementer の並列起動を既定にし、直列の理由を書かせる', () => {
      expect(body).toContain('条件に該当して、実装者へ作業を委譲するときは')
      expect(body).toContain('複数 w-implementer の並列起動を既定とする')
      expect(body).toContain(SERIAL_REASON_MARKER)
      expect(body).toContain(PARALLEL_SPAWN_NOTE)
    })
  })

  it('Step 5 は、割り当て表の書式とモデルの基準へのリンクを持ち、リンク先が実在する', async () => {
    await explains('`w-pr` の Step 5 のテストです。割り当て表の書式と、モデルの基準へのリンクが含まれ、リンク先のファイルが存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const link = await givenStep('agent-models.md への参照先のパスを用意する', () => '../w-help/references/agent-models.md')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 は、割り当て表の書式とモデルの基準へのリンクを持ち、リンク先が実在する', () => {
      expect(body).toContain('実装者名 / モデル / 担当 F-NN / 担当ファイル群')
      expect(body).toContain(link)
      expect(existsSync(path.join(pluginRoot, 'skills', 'w-pr', link))).toBe(true)
    })
  })

  it('Step 5 のシナリオのテストの再実行は、main だけが計画の Rules のシナリオのテストを実行する', async () => {
    await explains('`w-pr` の Step 5 のテストです。修正がシナリオのテストの対象に触れるときは、`main` が計画の Rules のシナリオのテストを再実行すると書かれていることを確認します。シナリオのテストは `cuj-run.md` に従い、再実行を `main` だけが行うと書かれていることも確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 のシナリオのテストの再実行は、main だけが計画の Rules のシナリオのテストを実行する', () => {
      expect(body).toContain('main が計画の Rules のシナリオのテストを再実行する。')
      expect(body).toContain('シナリオのテストは [CUJ の実行方法](../w-help/references/cuj-run.md) に従って実行する。')
      expect(body).toContain('テストの再実行は main だけが実施する。')
    })
  })

  it('Step 5 は、F-NN とスレッドの対応表を公式の MCP で読み、w-review を案内しない', async () => {
    await explains('`w-pr` の Step 5 のテストです。F-NN とスレッド ID の対応表を公式の MCP の `get_review_comments` から作る手順が書かれ、`gh api` と `w-review` への案内が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 は、F-NN とスレッドの対応表を公式の MCP で読み、w-review を案内しない', () => {
      expect(body).toContain('#### F-NN とスレッド ID の対応表')
      for (const word of ['`get_review_comments`', '`is_resolved`', '`#discussion_r<番号>`']) expect(body).toContain(word)
      expect(body).not.toContain('gh api')
      expect(body).not.toContain('/pecot-w:w-review')
    })
  })

  it('Step 5 は、session_show で子 PR を確認し、存在すれば pr_restack が必要な旨を報告に含める', async () => {
    await explains('`w-pr` の Step 5 のテストです。`review-resolution` の投稿より後に `session_show` で子 PR を確認し、`pr_restack` が必要な旨を報告すると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 は、session_show で子 PR を確認し、存在すれば pr_restack が必要な旨を報告に含める', () => {
      expect(body).toContain('`session_show`')
      expect(body).toContain('`pr_restack`')
      expect(body.indexOf('`session_show`')).toBeGreaterThan(body.indexOf('`review-resolution` を投稿'))
      expect(body).not.toContain('git rebase')
    })
  })

  it('Step 5 の resolve と返信は、公式の MCP のツールで行い、読み直して確かめる', async () => {
    await explains('`w-pr` の Step 5 の resolve と返信のテストです。返信と resolve を公式の MCP のツールで行い、後でスレッドを読み直すと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 5 の resolve と返信は、公式の MCP のツールで行い、読み直して確かめる', () => {
      for (const word of ['`add_reply_to_pull_request_comment`', '`pull_request_review_write`', '`method: resolve_thread`', '`threadId`']) expect(body).toContain(word)
      expect(body).toContain('`get_review_comments` を読み直し')
      expect(body).not.toContain('resolveReviewThread')
    })
  })

  it('Step 6 は、レビューの指摘に対応した後で、マージを待ち受けて片付ける', async () => {
    await explains('`w-pr` の Step の順序のテストです。マージを待ち受けて片付ける Step が、レビュー指摘の対応の Step より後ろに並ぶことを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('Step 6 は、レビューの指摘に対応した後で、マージを待ち受けて片付ける', () => {
      expect(titleIndex(headings, 'レビューの指摘に対応')).toBeLessThan(titleIndex(headings, 'マージを待ち受けて片付ける'))
    })
  })

  it('Step 4 は、CI の待ちの間もコンフリクトを待ち受け、出力ごとに次の手順を持つ', async () => {
    await explains('`w-pr` の Step 4 のテストです。`wait-pr.cjs` を `ci` の待ち方で起動し、CI の結果とコンフリクトの出力ごとに次の手順があり、`gh pr checks --watch` で CI だけを待たないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 4 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 4)))
    await thenStep('Step 4 は、CI の待ちの間もコンフリクトを待ち受け、出力ごとに次の手順を持つ', () => {
      expect(body).toContain('node <このスキルの base directory>/scripts/wait-pr.cjs ci <PR の URL>')
      for (const word of ['CI_PASSED', 'CI_FAILED', 'NO_CHECKS', 'CONFLICTING', 'DEQUEUED', 'TIMEOUT', 'ERROR:']) expect(body).toContain(`| \`${word}`)
      expect(body).not.toContain('--watch')
      expect(body).toContain('コンフリクトの修正はこの回数に数えない')
    })
  })

  it('Step 6 は、待ち受けのスクリプトの出力ごとに次の手順を持ち、コンフリクトと queue からの外れと CI の失敗で Step 4 に戻す', async () => {
    await explains('`w-pr` の Step 6 のテストです。`wait-pr.cjs` を `merge` の待ち方で起動し、出力ごとに次の手順があり、コンフリクト・queue からの除外・CI の失敗で Step 4 に戻ることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 6 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 6)))
    await thenStep('Step 6 は、待ち受けのスクリプトの出力ごとに次の手順を持ち、コンフリクトと queue からの外れと CI の失敗で Step 4 に戻す', () => {
      expect(body).toContain('node <このスキルの base directory>/scripts/wait-pr.cjs merge <PR の URL>')
      for (const word of ['MERGED', 'CLOSED', 'CONFLICTING', 'CI_FAILED', 'DEQUEUED', 'TIMEOUT', 'ERROR:']) expect(body).toContain(`| \`${word}`)
      expect(body.match(/Step 4 に戻り/gu)).toHaveLength(3)
      expect(body).toContain('| `CLOSED` | PR がマージされずに閉じられた旨を利用者に伝えて止まる |')
    })
  })

  it('Step 4 と Step 6 は、background の待ちが終わったら、w-pr を resume で呼び直させる', async () => {
    await explains('`w-pr` の Step 4 と Step 6 のテストです。background での待機が終わった後に、`pecot-w:w-pr` を引数 `resume` で呼び直すと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('Step 4 と Step 6 は、background の待ちが終わったら、w-pr を resume で呼び直させる', () => {
      for (const number of [4, 6]) {
        expect(sectionBody(text, numberIndex(headings, number)), `Step ${String(number)}`).toMatch(/Skill ツールで `pecot-w:w-pr` を引数 `resume` で呼び直/u)
      }
    })
  })

  it('Step 1 は、引数を本文に受け、resume のときに Step 4 か Step 6 の出力から続けさせる', async () => {
    await explains('`w-pr` の Step 1 のテストです。引数が `resume` の場合に、Step 4 または Step 6 の出力から続きを行う手順が書かれ、参照先の見出しへのリンクが含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 1 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 1)))
    await thenStep('Step 1 は、引数を本文に受け、resume のときに Step 4 か Step 6 の出力から続けさせる', () => {
      expect(body).toContain('引数: $ARGUMENTS')
      expect(body).toContain('引数が `resume` のときは')
      expect(body).toContain('[Step 4](#step-4-ci-を待って直す) の出力を読むところから続ける')
      expect(body).toContain('[Step 6](#step-6-マージを待ち受けて片付ける) の出力の表から続ける')
      expect(body).toContain('- CI 待ちの `wait-pr.cjs ci` なら、')
      expect(body).toContain('- マージ待ちの `wait-pr.cjs merge` なら、')
    })
  })

  it('Step 4 と Step 5 は、途中で終えずに Step 6 の待ち受けへつなぐ', async () => {
    await explains('`w-pr` の Step 4 と Step 5 のテストです。途中で終了せず、Step 5 から Step 6 の待ち受けへ進むと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 5 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 5)))
    await thenStep('Step 4 と Step 5 は、途中で終えずに Step 6 の待ち受けへつなぐ', () => {
      expect(sectionBody(text, numberIndex(headings, 4))).toContain('その旨を伝えて Step 5 へ進む')
      expect(body).not.toMatch(/伝えて終える/u)
      expect(body).toContain('push する修正が無ければ、Step 6 へ進む')
    })
  })
})

describe('w-handoff の手順', () => {
  it('Step は 1〜3 で、PR と Issue を読む・merge-diff・precede-notify の順に並ぶ', async () => {
    await explains('`w-handoff` の手順のテストです。Step が 1 から 3 までで、2 番目の題に `merge-diff`、3 番目の題に `precede-notify` を含むことを確認します。')
    const skill = await givenStep('確かめるスキルが w-handoff になっている', () => 'w-handoff')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('Step は 1〜3 で、PR と Issue を読む・merge-diff・precede-notify の順に並ぶ', () => {
      expect(headings.map(heading => heading.number)).toEqual([1, 2, 3])
      expect(headings[1]?.title).toContain('merge-diff')
      expect(headings[2]?.title).toContain('precede-notify')
    })
  })

  it('frontmatter に allowed-tools を持たず、手元のセッションでは使わないと書く', async () => {
    await explains('`w-handoff` の frontmatter のテストです。`allowed-tools` を持たず、`when_to_use` に手元のセッションでは使わないと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-handoff になっている', () => 'w-handoff')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    const frontmatter = await whenStep('w-handoff の frontmatter を取り出す', () => text.slice(0, text.indexOf('\n---', 4)))
    await thenStep('frontmatter に allowed-tools を持たず、手元のセッションでは使わないと書く', () => {
      expect(frontmatter).not.toContain('allowed-tools')
      expect(frontmatter).toContain('when_to_use:')
      expect(frontmatter).toContain('Do NOT use for a local session')
    })
  })

  it('w-handoff は、Step 1 の前に、引数の project を使わない理由を書く', async () => {
    await explains('`w-handoff` の手順の冒頭のテストです。引数の `project=<名前>` を使わないことと、その理由として使うツールがボードの設定を読まないことが書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-handoff になっている', () => 'w-handoff')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { preamble } = await whenStep('w-handoff の Step 1 より前の説明を取り出す', () => {
      const lines = text.split('\n')
      const preamble = lines.slice(lines.indexOf('## 手順'), headings[0]?.line).join('\n')
      return { preamble }
    })
    await thenStep('w-handoff は、Step 1 の前に、引数の project を使わない理由を書く', () => {
      expect(preamble).toContain('このスキルが使う pecot-workflow の MCP ツール（`issue_comment_check`）はボードの設定を読まないので、引数の `project=<名前>` は読み飛ばす。')
    })
  })

  it('Step 1 は、閉じた Issue を本文の閉じるキーワードとブランチ名の番号から特定し、親 Epic が存在しなければ何も投稿せずに終了する', async () => {
    await explains('`w-handoff` の Step 1 のテストです。本文の閉じるキーワードと `head.ref` から閉じた Issue を特定し、`parent` が存在しない場合は何も投稿せずに終了することを確認します。')
    const skill = await givenStep('確かめるスキルが w-handoff になっている', () => 'w-handoff')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 1 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 1)))
    await thenStep('Step 1 は、閉じた Issue を本文の閉じるキーワードとブランチ名の番号から特定し、親 Epic が存在しなければ何も投稿せずに終了する', () => {
      expect(body).not.toContain('pr_show')
      for (const phrase of ['`pull_request_read`', '閉じるキーワード', '`head.ref`', '`/<番号>`', '`issue_read`', '`parent`', 'ここで終える']) expect(body).toContain(phrase)
      expect(body).not.toContain('session_finish')
    })
  })

  it('Step 2 は、diff と計画のコメントを比較し、テンプレートのガイドで書いた本文を issue_comment_check に通して Epic に投稿する', async () => {
    await explains('`w-handoff` の Step 2 のテストです。diff と計画のコメントを比較し、`merge-diff` の本文を `issue_comment_check` で確かめて `add_issue_comment` で投稿すると書かれていることを確認します。計画どおりの場合も投稿することを確認します。')
    const skill = await givenStep('確かめるスキルが w-handoff になっている', () => 'w-handoff')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 2 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 2)))
    await thenStep('Step 2 は、diff と計画のコメントを比較し、テンプレートのガイドで書いた本文を issue_comment_check に通して Epic に投稿する', () => {
      for (const phrase of ['`gh pr diff', '`## Story` と `## Rules`', '`pecot-template://comment/merge-diff`', '`issue_comment_check`', '`add_issue_comment`', '計画どおりで違いが無いときも、その旨を投稿する。']) {
        expect(body).toContain(phrase)
      }
    })
  })

  it('Step 3 は、speckit 由来のときだけ、閉じた Issue を blocked by に持つ OPEN のサブタスクを選んで precede-notify を投稿する', async () => {
    await explains('`w-handoff` の Step 3 のテストです。speckit 由来のタスクの場合だけ、閉じた Issue に依存する OPEN のサブタスクを選び、`precede-notify` のテンプレートで投稿することを確認します。')
    const skill = await givenStep('確かめるスキルが w-handoff になっている', () => 'w-handoff')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 3 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 3)))
    await thenStep('Step 3 は、speckit 由来のときだけ、閉じた Issue を blocked by に持つ OPEN のサブタスクを選んで precede-notify を投稿する', () => {
      for (const phrase of ['speckit 由来のタスク', '`specs/`・`.specify/`', '`get_sub_issues`', '`issue_dependency_read`', '`pecot-template://comment/precede-notify`', '`issue_comment_check`']) {
        expect(body).toContain(phrase)
      }
      expect(body).not.toContain('readinessChanges')
    })
  })

  it('w-handoff は、片付けのツールを持たず、Epic と後続へのコメントだけを書く', async () => {
    await explains('`w-handoff` の `SKILL.md` のテストです。`session_finish`・`branch_delete`・`Write`・`AskUserQuestion` が含まれず、Epic と後続へのコメントだけを書くと記載されていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-handoff になっている', () => 'w-handoff')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    await thenStep('w-handoff は、片付けのツールを持たず、Epic と後続へのコメントだけを書く', () => {
      for (const word of ['session_finish', 'branch_delete', 'Write', 'AskUserQuestion']) expect(text).not.toContain(word)
      expect(text).toContain('このスキルは Epic と後続へのコメントだけを書く。')
    })
  })
})

describe('マージされた後の片付け', () => {
  const link = '../w-help/references/after-merge.md'

  it.for(AFTER_MERGE_SKILLS)('%s は、片付けの手順を w-help の references/after-merge.md で参照させ、リンク先が存在する', async (skill) => {
    await explains(`マージされた後の片付けの参照のテストです。\`${skill}\` の \`SKILL.md\` が、\`w-help/references/after-merge.md\` へのリンクを持ち、そのファイルが存在することを確認します。`)
    await givenStep(`確かめるスキルが ${skill} になっている`, () => skill)
    const { text, hasTarget } = await whenStep('SKILL.md を読み、リンク先のファイルの有無を調べる', () => ({
      text: readSkill(skill),
      hasTarget: existsSync(path.join(pluginRoot, 'skills', skill, link)),
    }))
    await thenStep('片付けの手順を w-help の references/after-merge.md で参照している', () => {
      expect(text).toContain(`](${link})`)
      expect(hasTarget).toBe(true)
    })
  })

  it.for(AFTER_MERGE_SKILLS)('%s は、after-merge.md の写しを自分の references に持たない', async (skill) => {
    await explains(`\`${skill}\` のテストです。片付けの手順を 1 か所に書くため、スキルの下に \`references/after-merge.md\` の写しが無いことを確認します。`)
    const copyPath = await givenStep(`確かめる写しの置き場が ${skill} の references/after-merge.md になっている`, () => path.join(pluginRoot, 'skills', skill, 'references', 'after-merge.md'))
    const hasCopy = await whenStep('写しのファイルの有無を調べる', () => existsSync(copyPath))
    await thenStep('スキルの下に after-merge.md の写しが無い', () => {
      expect(hasCopy).toBe(false)
    })
  })

  it('session_finish で手元だけを片付け、リモートのブランチを消さず、Epic と後続へのコメントは引き継ぎのワークフローに任せる', async () => {
    await explains('マージされた後の片付けの手順のテストです。`session_finish` に読んだ結果を渡して手元を片付け、リモートのブランチを消さないと書かれていることを確認します。Epic と後続の Issue へのコメントは `pecot-handoff.yml` に任せることも確認します。')
    const file = await givenStep('確かめる文書が w-help の references/after-merge.md になっている', () => 'skills/w-help/references/after-merge.md')
    const text = await whenStep('after-merge.md を読む', () => readPluginFile(file))
    await thenStep('session_finish で手元だけを片付け、リモートのブランチを消さず、Epic と後続へのコメントは引き継ぎのワークフローに任せる', () => {
      expect(text).toContain('pecot-workflow の MCP ツール `session_finish` に、`pr_ref: "<owner>/<repo>/<番号>"` と、1 で読んだ `reads` を渡して、手元を片付ける')
      expect(text).toContain('リモートのブランチの削除は GitHub の側で行う。')
      for (const word of ['delete_branch', 'branch_delete', 'pr_check']) expect(text).not.toContain(word)
      expect(text).toContain('Epic と後続の Issue へのコメントは引き継ぎのワークフロー（`pecot-handoff.yml`）が書く。')
      for (const word of ['merge-diff', 'precede-notify', 'issue_comment', 'mergeDiff', '`cleanup`', 'frontmatter の `pr_ref`']) expect(text).not.toContain(word)
    })
  })

  it('w-pr は、Epic と後続へのコメントを書かせない', async () => {
    await explains('`w-pr` の `SKILL.md` のテストです。`merge-diff`・`precede-notify`・「Epic・後続へのコメント」のいずれも含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-pr になっている', () => 'w-pr')
    const body = await whenStep('w-pr の SKILL.md を読む', () => readSkill(skill))
    await thenStep('w-pr は、Epic と後続へのコメントを書かせない', () => {
      for (const word of ['merge-diff', 'precede-notify', 'Epic・後続へのコメント']) expect(body, `w-pr が ${word} を書かせる`).not.toContain(word)
    })
  })

  it.for(['w-active', 'w-quick', 'w-breakdown'])('%s は、session_start の leftovers を、ブランチの切り替えの前に PR ごとの片付けの節で処理する', async (skill) => {
    await explains(`\`${skill}\` の \`SKILL.md\` のテストです。\`session_start\` の結果に \`leftovers\` がある場合の処理が、ブランチの切り替えより前に書かれていることを確認します。`)
    await givenStep(`確かめるスキルが ${skill} になっている`, () => skill)
    const { body, leftovers } = await whenStep('session_start の leftovers を処理する節を取り出す', () => {
      const body = readSkill(skill)
      const leftovers = body.indexOf('`session_start` の結果に `leftovers` があれば')
      return { body, leftovers }
    })
    await thenStep('leftovers を、ブランチの切り替えの前に片付けの節で処理すると書いてある', () => {
      expect(leftovers).toBeGreaterThan(body.indexOf('`session_start` を使って'))
      expect(leftovers).toBeLessThan(body.indexOf('git checkout'))
      expect(body).toContain('PR ごとに [マージされた後の片付け](../w-help/references/after-merge.md) の「片付け」の節を行う。')
      for (const word of ['`cleanup`', 'merge-diff']) expect(body).not.toContain(word)
    })
  })

  it('w-active は、session_start の前に git pull を実行せず、ブランチ作成・取りこぼし・切り替えの順に並べる', async () => {
    await explains('`w-active` の `SKILL.md` のテストです。`git pull` が含まれず、Step の順序が、ブランチ作成・取りこぼし・ブランチ切り替えであることを確認します。')
    const skill = await givenStep('確かめるスキルが w-active になっている', () => 'w-active')
    const { body, headings } = await whenStep('w-active の SKILL.md を読む', () => {
      const body = readSkill(skill)
      const headings = stepHeadings(body)
      return { body, headings }
    })
    await thenStep('w-active は、session_start の前に git pull を実行せず、ブランチ作成・取りこぼし・切り替えの順に並べる', () => {
      expect(body).not.toContain('git pull')
      expect(titleIndex(headings, 'ブランチ作成')).toBeLessThan(titleIndex(headings, '取りこぼし'))
      expect(titleIndex(headings, '取りこぼし')).toBeLessThan(titleIndex(headings, 'ブランチ切り替え'))
    })
  })
})

describe('w-ready の手順', () => {
  it('w-ready の description は、前提に応じて Ready か Blocked に置くと書く', async () => {
    await explains('`w-ready` の frontmatter のテストです。`description` に `Blocked` が含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    const frontmatter = await whenStep('w-ready の frontmatter を取り出す', () => text.split('---\n', 2)[1] ?? '')
    await thenStep('w-ready の description は、前提に応じて Ready か Blocked に置くと書く', () => {
      expect(frontmatter).toContain('Blocked')
    })
  })

  it('計画の Step は、前提を決めて blocked_by に書く', async () => {
    await explains('`w-ready` の計画の Step のテストです。前提を決めて `blocked_by` に書くと記載され、`wait: merge` と `reason` の指定、および前提と種類を示す文が含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('計画の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '計画')))
    await thenStep('計画の Step は、前提を決めて blocked_by に書く', () => {
      expect(body).toContain('`blocked_by`')
      expect(body).toContain('`wait: merge`')
      expect(body).toContain('`reason`')
      expect(body).toContain('前提（`blocked_by`）と種類')
    })
  })

  it('w-ready は、題の番号を、Epic の sub-issue の題で使っていない番号から書かせる', async () => {
    await explains('`w-ready` の `SKILL.md` のテストです。題の番号を、Epic の sub-issue の題で使っていない番号のうち最大の次から書くと記載され、枝の文字を使う記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    await thenStep('w-ready は、題の番号を、Epic の sub-issue の題で使っていない番号から書かせる', () => {
      expect(text).toContain('Epic の sub-issue の題で使っていない番号のうち、最大の次を 2 桁で書く')
      expect(text).not.toContain('枝つき')
    })
  })

  it('w-ready は、投稿の前に issue_check で確認する', async () => {
    await explains('`w-ready` の作成の Step のテストです。公式の MCP の `issue_write` で作る手順より前に、`issue_check` の手順が書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { planned, posted } = await whenStep('作成の Step の本文を取り出す', () => {
      const body = sectionBody(text, titleIndex(headings, '作成'))
      const planned = body.indexOf('`issue_check`')
      const posted = body.indexOf('公式の MCP の `issue_write` で作り')
      return { planned, posted }
    })
    await thenStep('w-ready は、投稿の前に issue_check で確認する', () => {
      expect(planned).toBeGreaterThanOrEqual(0)
      expect(posted).toBeGreaterThan(planned)
    })
  })

  it('issue_check に通した題と本文・前提・置く列を、作る前に決定のカードで確かめる', async () => {
    await explains('`w-ready` の作成の Step のテストです。`issue_check` に通した題と本文・前提・置く列を返信へ書き、公式の MCP で作る前に、起票してよいかを決定のカードで聞くと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { body, shown } = await whenStep('作成の Step の本文を取り出す', () => {
      const body = sectionBody(text, titleIndex(headings, '作成'))
      const shown = body.indexOf('決定のカードを出す前に、通した題と本文の全文を、前提・Issue を置く列と一緒に返信へ書く')
      return { body, shown }
    })
    await thenStep('issue_check に通した題と本文・前提・置く列を、作る前に決定のカードで確かめる', () => {
      expect(shown).toBeGreaterThanOrEqual(0)
      expect(shown).toBeLessThan(body.indexOf('公式の MCP の `issue_write` で作り'))
    })
  })

  it('w-ready の完了報告に、置いた列と、Blocked のときに待つものを入れる', async () => {
    await explains('`w-ready` の完了報告の Step のテストです。`Ready`・`Blocked`・「待つ」が含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('完了報告の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '完了報告')))
    await thenStep('w-ready の完了報告に、置いた列と、Blocked のときに待つものを入れる', () => {
      for (const word of ['`Ready`', '`Blocked`', '待つ']) expect(body).toContain(word)
    })
  })

  it('w-ready の完了報告は、ボードに足せなかったときや列を書けなかったときに、その理由を伝える', async () => {
    await explains('`w-ready` の完了報告の Step のテストです。ボードに追加できなかった場合や列を書けなかった場合に、そのことと公式のツールが返した理由を伝えると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('完了報告の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '完了報告')))
    await thenStep('w-ready の完了報告は、ボードに足せなかったときや列を書けなかったときに、その理由を伝える', () => {
      expect(body).toContain('Issue をボードに足せなかったとき、または列を書けなかったときは、そのことと、公式のツールが返した理由を伝える')
    })
  })

  it('w-ready は、既存の Issue に前提として付ける操作を、前提を付け外しする手順で案内する', async () => {
    await explains('`w-ready` の `SKILL.md` のテストです。既存の Issue に前提を付ける操作の案内として、`github-write.md` の「前提を付け外しする」の手順が含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-ready になっている', () => 'w-ready')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    await thenStep('w-ready は、既存の Issue に前提として付ける操作を、前提を付け外しする手順で案内する', () => {
      expect(text).toContain('[GitHub に公式の MCP と github-ops で書く](../w-help/references/github-write.md) の「前提を付け外しする」')
    })
  })
})

describe('w-issueize の手順', () => {
  it('w-issueize は、前提の読み取り、Issue の作成、完了報告の順に並ぶ', async () => {
    await explains('`w-issueize` の Step の順序のテストです。前提の Step、Issue として作成する Step、完了報告の Step が、この順に並んでいることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('w-issueize は、前提の読み取り、Issue の作成、完了報告の順に並ぶ', () => {
      expect(titleIndex(headings, '前提')).toBeLessThan(titleIndex(headings, 'Issueとして作成'))
      expect(titleIndex(headings, 'Issueとして作成')).toBeLessThan(titleIndex(headings, '完了報告'))
    })
  })

  it('Step 2 は、4 列の表が存在しない tasks.md の扱いを持つ', async () => {
    await explains('`w-issueize` の Step 2 のテストです。4 列の表が存在しない `tasks.md` では、種類をすべて「スタック可」とし、表が存在しなかった旨を伝えると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('前提の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '前提')))
    await thenStep('Step 2 は、4 列の表が存在しない tasks.md の扱いを持つ', () => {
      expect(body).toContain('4 列の表が無い tasks.md')
      expect(body).toContain('種類はすべて「スタック可」とする')
      expect(body).toContain('表が無かった旨を伝える')
    })
  })

  it('Step 3 は、issue_check で確認した番号・前提・進め方を、前提の表と並べて表示する', async () => {
    await explains('`w-issueize` の Step 3 のテストです。`issue_check` の結果の番号・前提・進め方を表にして、スタックできる並びとあわせて、前提の表と並べて表示すると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Issue として作成の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'Issueとして作成')))
    await thenStep('Step 3 は、issue_check で確認した番号・前提・進め方を、前提の表と並べて表示する', () => {
      expect(body).toContain('結果の番号・前提・進め方を表にし')
      expect(body).toContain('スタックできる並びも示す')
      expect(body).toContain('前提の表と並べて')
    })
  })

  it('Step 3 は、前の版の tasks.md の種類の名前を、スタック可・スタック不可と同じに扱う', async () => {
    await explains('`w-issueize` の Step 3 のテストです。前の版の `tasks.md` が使う「積める」や「マージを待つ」などの種類の名前を、現在の「スタック可」と「スタック不可」と同じに扱うと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Issue として作成の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'Issueとして作成')))
    await thenStep('Step 3 は、前の版の tasks.md の種類の名前を、スタック可・スタック不可と同じに扱う', () => {
      expect(body).toContain('「積める」と「スタックできる」は「スタック可」と、「マージを待つ」は「スタック不可」と同じに扱う')
    })
  })

  it('Step 3 は、書く途中で失敗しても、作った Issue を作り直さないと書く', async () => {
    await explains('`w-issueize` の Step 3 のテストです。公式のツールが書く途中で失敗しても作成済みの Issue は作り直さず、失敗した書き込みを理由とともに利用者に表示すると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Issue として作成の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'Issueとして作成')))
    await thenStep('Step 3 は、書く途中で失敗しても、作った Issue を作り直さないと書く', () => {
      expect(body).toContain('作った Issue は重複を避けるため、そのまま残す')
      expect(body).toContain('失敗した書き込み（前提・ボードの欄など）だけを、理由とともに利用者に示し')
    })
  })

  it('Step 3 は、作った Issue の番号で、後のフェーズの key を置き換えてから書く', async () => {
    await explains('`w-issueize` の Step 3 のテストです。フェーズの順に 1 件ずつ書き、作成した Issue の番号で、後のフェーズの `{{issue:<key>}}` と `blocked_by` の key を置き換えると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Issue として作成の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'Issueとして作成')))
    await thenStep('Step 3 は、作った Issue の番号で、後のフェーズの key を置き換えてから書く', () => {
      expect(body).toContain('フェーズの順に 1 件ずつ')
      expect(body).toContain('書いた Issue の番号で、後のフェーズの `{{issue:<key>}}` と `blocked_by` の key を置き換える')
    })
  })

  it('w-issueize は、issue_check の呼び出しを、投稿の呼び出しより前に書く', async () => {
    await explains('`w-issueize` の Step 3 のテストです。全フェーズを `issue_check` に 1 回で通す手順が、公式の MCP で書く手順より前に書かれ、合意を得てから投稿すると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { body, planned, posted } = await whenStep('Step 3 の本文を取り出す', () => {
      const body = sectionBody(text, numberIndex(headings, 3))
      const planned = body.indexOf('`issue_check` に、全フェーズを 1 回で通し')
      const posted = body.indexOf('公式の MCP の `issue_write`')
      return { body, planned, posted }
    })
    await thenStep('w-issueize は、issue_check の呼び出しを、投稿の呼び出しより前に書く', () => {
      expect(planned).toBeGreaterThanOrEqual(0)
      expect(posted).toBeGreaterThan(planned)
      expect(body).toContain('合意を得てから投稿する')
    })
  })

  it('blocked_by を書き、題の番号をフェーズの順に振らせる', async () => {
    await explains('`w-issueize` の Step 3 のテストです。前提を `blocked_by` に写し、題の番号を Epic の sub-issue の題で使っていない番号からフェーズの順に振ると記載されていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 3 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 3)))
    await thenStep('blocked_by を書き、題の番号をフェーズの順に振らせる', () => {
      expect(body).toContain('`blocked_by`')
      expect(body).toContain('題の番号は Epic の sub-issue の題で使っていない番号を、フェーズの順に振る')
    })
  })

  it('w-issueize は、段と枝の文字の計算を書かない', async () => {
    await explains('`w-issueize` の `SKILL.md` のテストです。段や枝の文字を使う記述、`続番`、「段を決める」の記述が含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const text = await whenStep('SKILL.md の本文を読む', () => readSkill(skill))
    await thenStep('w-issueize は、段と枝の文字の計算を書かない', () => {
      expect(text).not.toMatch(/`a`・`b`・`c`/u)
      expect(text).not.toContain('番号が示すのは着手の条件')
      expect(text).not.toContain('続番')
      expect(text).not.toMatch(/段を決める/u)
    })
  })

  it('w-issueize の完了報告に、進め方・スタックできる並び・最初に着手できる Issue を入れる', async () => {
    await explains('`w-issueize` の Step 4 のテストです。完了報告に、進め方・スタックできる並び・最初に着手できる Issue の 3 つが含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-issueize になっている', () => 'w-issueize')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('Step 4 の本文を取り出す', () => sectionBody(text, numberIndex(headings, 4)))
    await thenStep('w-issueize の完了報告に、進め方・スタックできる並び・最初に着手できる Issue を入れる', () => {
      for (const word of ['進め方', 'スタックできる並び', '最初に着手できる Issue']) expect(body).toContain(word)
    })
  })
})

/**
本文の最初のコードブロックの中身。フェンスの行は含めない
*/
function firstCodeBlock(body: string): string {
  const lines = body.split('\n')
  const open = lines.findIndex(line => line.trimStart().startsWith('```'))
  const close = lines.findIndex((line, index) => index > open && line.trimStart().startsWith('```'))
  expect(open, 'コードブロックが無い').toBeGreaterThanOrEqual(0)
  expect(close, 'コードブロックが閉じていない').toBeGreaterThan(open)
  return lines.slice(open + 1, close).join('\n')
}

const TABLE_HEADER = '| Phase | 前提 | 種類 | 理由 |'
const MERGE_EXAMPLES_HEADING = '「スタック不可」になる例:'

/**
見出しの行の直後から空行までの行
*/
function linesAfter(block: string, heading: string): readonly string[] {
  const lines = block.split('\n')
  const start = lines.findIndex(line => line.trim() === heading)
  expect(start, `${heading} の行が無い`).toBeGreaterThanOrEqual(0)
  const rest = lines.slice(start + 1)
  const end = rest.findIndex(line => line.trim() === '')
  return end === -1 ? rest : rest.slice(0, end)
}

/**
text の中の pattern の 1 番目のグループを、すべて数にする
*/
function referencedSteps(text: string, pattern: Readonly<RegExp>): readonly number[] {
  return Array.from(text.matchAll(pattern), match => Number(match[1]))
}

/**
本文の最初の YAML の例にある reason の値
*/
function exampleReason(source: string): string | undefined {
  return /reason: "(.+)"/u.exec(source)?.[1]
}

const tasksStep = (headings: readonly Heading[]): number => titleIndex(headings, 'tasks 実行')
const checkStep = (headings: readonly Heading[]): number => titleIndex(headings, '前提条件の確認')
const clarifyStep = (headings: readonly Heading[]): number => titleIndex(headings, 'clarify')
const fileStep = (headings: readonly Heading[]): number => titleIndex(headings, '分解タスクの作成')
const tasksBlock = (text: string, headings: readonly Heading[]): string => firstCodeBlock(sectionBody(text, tasksStep(headings)))
const stepNumber = (headings: readonly Heading[], position: number): number | undefined => headings.find((_, index) => index === position)?.number

describe('w-breakdown の手順', () => {
  it('specify、clarify、tasks、前提条件の確認の順に並ぶ', async () => {
    await explains('`w-breakdown` の Step の順序のテストです。specify・clarify・tasks・前提の表を確認する Step が、この順に並んでいることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('specify、clarify、tasks、前提条件の確認の順に並ぶ', () => {
      expect(titleIndex(headings, 'specify')).toBeLessThan(clarifyStep(headings))
      expect(clarifyStep(headings)).toBeLessThan(tasksStep(headings))
      expect(tasksStep(headings)).toBeLessThan(checkStep(headings))
    })
  })

  it('clarify の Step の工程の順序に、/speckit.tasks が含まれない', async () => {
    await explains('`w-breakdown` の clarify の Step のテストです。「工程の順序」の行に `/speckit.clarify` と `/speckit.plan` が含まれ、`/speckit.tasks` は含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { order } = await whenStep('clarify の Step の工程の順序を取り出す', () => {
      const body = sectionBody(text, clarifyStep(headings))
      const order = body.split('\n').find(line => line.startsWith('工程の順序'))
      return { order }
    })
    await thenStep('clarify の Step の工程の順序に、/speckit.tasks が含まれない', () => {
      expect(order).toContain('`/speckit.clarify`')
      expect(order).toContain('`/speckit.plan`')
      expect(order).not.toContain('/speckit.tasks')
    })
  })

  it('clarify の Step は、次に進む・修正を指示する・やり直すの承認 3 択を持つ', async () => {
    await explains('`w-breakdown` の clarify の Step のテストです。承認の選択肢として、「次に進む」「修正を指示する」「やり直す」の 3 つが表に存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('clarify の Step の本文を取り出す', () => sectionBody(text, clarifyStep(headings)))
    await thenStep('clarify の Step は、次に進む・修正を指示する・やり直すの承認 3 択を持つ', () => {
      for (const choice of ['次に進む', '修正を指示する', 'やり直す']) expect(body).toContain(`| ${choice} |`)
    })
  })

  it('本文の Step の番号の参照は、参照先の Step の番号と一致する', async () => {
    await explains('`w-breakdown` の Step の番号の参照のテストです。「Step N へ進む」などの参照が、tasks の Step と clarify の Step の実際の番号と一致することを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { tasks, goTo, tasksReferences, blockReferences, approvalReferences } = await whenStep('本文の Step の番号の参照を集める', () => {
      const tasks = stepNumber(headings, tasksStep(headings))
      const goTo = referencedSteps(sectionBody(text, clarifyStep(headings)), /Step (\d+) へ進む/gu)
      const tasksReferences = referencedSteps(text, /tasks の工程（Step (\d+)）/gu)
      const blockReferences = referencedSteps(text, /Step (\d+) のコードブロック/gu)
      const approvalReferences = referencedSteps(text, /Step (\d+) と同じ承認 3 択/gu)
      return { tasks, goTo, tasksReferences, blockReferences, approvalReferences }
    })
    await thenStep('本文の Step の番号の参照は、参照先の Step の番号と一致する', () => {
      expect(goTo).toEqual([tasks])
      expect(tasksReferences.length).toBeGreaterThan(0)
      expect(blockReferences.length).toBeGreaterThan(0)
      for (const reference of [...tasksReferences, ...blockReferences]) expect(reference).toBe(tasks)
      expect(approvalReferences).toEqual([stepNumber(headings, clarifyStep(headings))])
    })
  })

  it('再開の Step の番号の参照は、準備の Step と、続ける工程の Step の番号と一致する', async () => {
    await explains('`w-breakdown` の再開に関する参照のテストです。「Step N で再開」の参照が準備の Step を指し、準備の Step の表が示す続きの Step が、各工程の実際の番号と一致することを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { prepare, resumeReferences } = await whenStep('準備の Step の本文を取り出す', () => {
      const prepare = stepNumber(headings, titleIndex(headings, '準備'))
      const resumeReferences = referencedSteps(text, /Step (\d+) (?:で|の)再開/gu)
      return { prepare, resumeReferences }
    })
    const { rows } = await whenStep('準備の Step の本文を取り出す', () => {
      const prepareBody = sectionBody(text, titleIndex(headings, '準備'))
      const rows: Record<string, number> = {}
      for (const match of prepareBody.matchAll(/^ *\| (\S+) \| Step (\d+)/gmu)) {
        if (match[1] !== undefined) rows[match[1]] = Number(match[2])
      }
      return { rows }
    })
    await thenStep('再開の Step の番号の参照は、準備の Step と、続ける工程の Step の番号と一致する', () => {
      expect(resumeReferences.length).toBeGreaterThan(0)
      for (const reference of resumeReferences) expect(reference).toBe(prepare)
      expect(rows).toEqual({
        tasks: stepNumber(headings, headings.length - 1),
        plan: stepNumber(headings, tasksStep(headings)),
        clarify: stepNumber(headings, clarifyStep(headings)),
        specify: stepNumber(headings, clarifyStep(headings)),
        無い: stepNumber(headings, titleIndex(headings, 'specify')),
      })
    })
  })

  it('準備の Step は、承認の commit のメッセージに工程の名前を入れさせ、再開でそれを読む', async () => {
    await explains('`w-breakdown` の準備の Step のテストです。承認時の commit のメッセージに工程の名前を入れ、再開するときに `git log` でその名前を取得すると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('準備の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '準備')))
    await thenStep('準備の Step は、承認の commit のメッセージに工程の名前を入れさせ、再開でそれを読む', () => {
      expect(body).toContain('メッセージに工程の名前（specify・clarify・plan・tasks）を含める')
      expect(body).toContain('git log --format=%s origin/<開発ブランチ>..HEAD -- specs/<NNN-名前>/')
    })
  })

  it('準備の Step は、develop_branch が null なら止める', async () => {
    await explains('`w-breakdown` の準備の Step のテストです。`develop_branch` が null の場合は止めると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('準備の Step は、develop_branch が null なら止める', () => {
      expect(sectionBody(text, titleIndex(headings, '準備'))).toContain('`develop_branch` が null なら止め')
    })
  })

  it('tasks の Step は、/speckit.tasks の引数に、コードブロック 1 つをそのまま貼らせる', async () => {
    await explains('`w-breakdown` の tasks の Step のテストです。`/speckit.tasks` の引数に、コードブロックの中身をそのまま貼ると書かれ、コードブロックが 1 つだけ存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('tasks 実行の Step の本文を取り出す', () => sectionBody(text, tasksStep(headings)))
    await thenStep('tasks の Step は、/speckit.tasks の引数に、コードブロック 1 つをそのまま貼らせる', () => {
      expect(body).toContain('`/speckit.tasks`')
      expect(body).toContain('次のコードブロックの中身をそのまま貼る。')
      expect(body.split('\n').filter(line => line.trimStart().startsWith('```'))).toHaveLength(2)
    })
  })

  it('渡す指示は、表の形と置き場を持つ', async () => {
    await explains('tasks の Step のコードブロックのテストです。前提の表の見出しと、`## Dependencies & Execution Order`、`### Phase Dependencies` が含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const block = await whenStep('渡す指示のコードブロックを取り出す', () => tasksBlock(text, headings))
    await thenStep('渡す指示は、表の形と置き場を持つ', () => {
      for (const word of [TABLE_HEADER, '`## Dependencies & Execution Order`', '`### Phase Dependencies`']) expect(block).toContain(word)
    })
  })

  it('渡す指示は、種類を決める 2 つの問いを、開発ブランチを基準に持つ', async () => {
    await explains('tasks の Step のコードブロックのテストです。「スタック可」と「スタック不可」を決める 2 つの問いが、開発ブランチを基準にして書かれ、`main に入っていない` は含まれないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const block = await whenStep('渡す指示のコードブロックを取り出す', () => tasksBlock(text, headings))
    await thenStep('渡す指示は、種類を決める 2 つの問いを、開発ブランチを基準に持つ', () => {
      expect(block).toContain('前提の変更を手元のブランチか共有のテスト環境で動かして、このフェーズの実装と確認ができる。このときは「スタック可」')
      expect(block).toContain('前提の変更が開発ブランチに入っていないと、手元のブランチと共有のテスト環境のどちらでも、このフェーズの実装か確認ができない。このときは「スタック不可」')
      expect(block).toContain('共有のテスト環境は、開発ブランチに入れる前の変更を動かせる、ローカルの外のテスト環境だ。プロジェクトの文書に、その場所で動かす手順があるときだけ使う。無いときは、手元のブランチだけで判断する。')
      expect(block).not.toContain('main に入っていない')
    })
  })

  it('スタック不可になる例は 3 つで、配られるもの・リリースの後・開発ブランチのワークフローを挙げる', async () => {
    await explains('tasks の Step のコードブロックのテストです。「スタック不可」になる例が 3 つあり、既定のブランチから配られるもの、リリースの後の実物、開発ブランチのワークフローをそれぞれ挙げていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const examples = await whenStep('スタック不可になる例の行を取り出す', () => linesAfter(tasksBlock(text, headings), MERGE_EXAMPLES_HEADING))
    await thenStep('スタック不可になる例は 3 つで、配られるもの・リリースの後・開発ブランチのワークフローを挙げる', () => {
      expect(examples).toHaveLength(3)
      expect(examples[0]).toContain('既定のブランチから配られるものを使う')
      expect(examples[0]).not.toContain('プラグイン')
      expect(examples[1]).toContain('リリースの後の実物で確かめる')
      expect(examples[2]).toContain('開発ブランチの CI やリリースのワークフロー')
    })
  })

  it('渡す指示は、読み違いを防ぐための決まりを持つ', async () => {
    await explains('tasks の Step のコードブロックのテストです。前提のないフェーズを表に書かないことや、直接の前提だけを書くことなど、読み違いを防ぐ決まりが含まれることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const block = await whenStep('渡す指示のコードブロックを取り出す', () => tasksBlock(text, headings))
    await thenStep('渡す指示は、読み違いを防ぐための決まりを持つ', () => {
      for (const word of ['前提の無いフェーズは、表に書かない', '直接の前提だけ', 'すべての行', '見出しの行と区切りの行だけの表']) expect(block).toContain(word)
    })
  })

  it('渡す指示に、行頭が ## の行が含まれない', async () => {
    await explains('tasks の Step のコードブロックのテストです。行頭が `##` で始まる行が存在しないことを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('渡す指示に、行頭が ## の行が含まれない', () => {
      expect(tasksBlock(text, headings).split('\n').filter(line => line.trimStart().startsWith('##'))).toEqual([])
    })
  })

  it('確認の Step は、表の形・フェーズの番号・種類・理由の 4 つを確認する', async () => {
    await explains('`w-breakdown` の前提の表を確認する Step のテストです。表の形・フェーズの番号・種類の値・理由の有無という 4 つの確認項目が、番号付きで書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('前提の表を確かめる Step の本文を取り出す', () => sectionBody(text, checkStep(headings)))
    await thenStep('確認の Step は、表の形・フェーズの番号・種類・理由の 4 つを確認する', () => {
      expect(body).toContain(`1. \`${TABLE_HEADER}\` の 4 列の表がある`)
      expect(body).toContain('2. `Phase` と `前提` が数字だけで、どれも tasks.md のフェーズの見出し（`## Phase <番号>:`）にある')
      expect(body).toContain('3. `種類` の値がどの行も「スタック可」か「スタック不可」')
      expect(body).toContain('4. すべての行に `理由` がある')
    })
  })

  it('確認が通らずやり直すときは、tasks の Step のコードブロックを貼り直し、外れた箇所を 1 行追加する', async () => {
    await explains('`w-breakdown` の前提の表を確認する Step のテストです。確認が通らなかった場合に、コードブロックをもう一度そのまま貼り、通らなかった箇所を 1 行追加して実行すると書かれ、やり直しは 1 回までであることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('前提の表を確かめる Step の本文を取り出す', () => sectionBody(text, checkStep(headings)))
    await thenStep('確認が通らずやり直すときは、tasks の Step のコードブロックを貼り直し、外れた箇所を 1 行追加する', () => {
      expect(body).toContain('のコードブロックをもう一度そのまま貼り、その後ろに、通らなかった確かめと箇所を 1 行足して `/speckit.tasks` を実行する')
      expect(body).toContain('やり直しは 1 回まで')
    })
  })

  it('承認の修正を指示する・やり直すで tasks の工程を実行するときも、コードブロックを貼り直す', async () => {
    await explains('`w-breakdown` の前提の表を確認する Step のテストです。承認で「修正を指示する」か「やり直す」を選んだ場合も、コードブロックをもう一度そのまま貼ると書かれ、その記述が 2 か所に存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('前提の表を確かめる Step の本文を取り出す', () => sectionBody(text, checkStep(headings)))
    await thenStep('承認の修正を指示する・やり直すで tasks の工程を実行するときも、コードブロックを貼り直す', () => {
      expect(body).toContain('「修正を指示する」「やり直す」で tasks の工程をもう一度実行するときも、')
      expect(body.match(/のコードブロックをもう一度そのまま貼/gu)).toHaveLength(2)
    })
  })

  it('スタック不可の行の理由が空のときは、ユーザーに質問し、答えを main が理由のセルに書く', async () => {
    await explains('`w-breakdown` の前提の表を確認する Step のテストです。スタック不可の行の理由が空の場合に、理由を決定のカードで聞き、ユーザーの答えを `main` が理由のセルにそのまま書くと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('前提の表を確かめる Step の本文を取り出す', () => sectionBody(text, checkStep(headings)))
    await thenStep('スタック不可の行の理由が空のときは、ユーザーに質問し、答えを main が理由のセルに書く', () => {
      for (const word of ['開発ブランチに入っていないと進められない訳を、決定のカードで聞く', '利用者が答えた文を、main がその行の `理由` のセルにそのまま書く', 'tasks の工程の再実行に当たらないので', 'やり直しの回数に数えない']) expect(body).toContain(word)
      expect(body).not.toContain('main に入っていない')
    })
  })

  it('スタック可の行の理由が空のときは、tasks の工程をやり直す', async () => {
    await explains('`w-breakdown` の前提の表を確認する Step のテストです。スタック可の行の理由が空の場合は、tasks の工程をやり直すと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('スタック可の行の理由が空のときは、tasks の工程をやり直す', () => {
      expect(sectionBody(text, checkStep(headings))).toContain('「スタック可」の行の理由が空のとき')
    })
  })

  it('analyze の案内は、確認の Step の承認の文より後ろにある', async () => {
    await explains('`w-breakdown` の前提の表を確認する Step のテストです。`/speckit.analyze` の案内が、決定のカードによる承認の文より後ろに書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { body, approval } = await whenStep('確認の Step の本文と承認の文の位置を取り出す', () => {
      const body = sectionBody(text, checkStep(headings))
      const approval = body.indexOf('決定のカードで Step 7 と同じ承認 3 択')
      return { body, approval }
    })
    await thenStep('analyze の案内は、確認の Step の承認の文より後ろにある', () => {
      expect(approval).toBeGreaterThanOrEqual(0)
      expect(body.indexOf('/speckit.analyze')).toBeGreaterThan(approval)
    })
  })

  it('起票の Step は、Epic の特定の後、specify の前にある', async () => {
    await explains('`w-breakdown` の Step の順序のテストです。分解のタスクを起票する Step が、対象 Epic を特定する Step より後、specify の Step より前に存在することを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const headings = await whenStep('SKILL.md の Step の見出しを読む', () => stepHeadings(readSkill(skill)))
    await thenStep('起票の Step は、Epic の特定の後、specify の前にある', () => {
      expect(titleIndex(headings, 'Epic の特定')).toBeLessThan(fileStep(headings))
      expect(fileStep(headings)).toBeLessThan(titleIndex(headings, 'specify'))
    })
  })

  it('起票の Step は、テンプレート無しで issue_check を通し、親 Epic 付きで issue_write で作り、branch_check に通してから作業を始める', async () => {
    await explains('`w-breakdown` の起票の Step のテストです。`template` を渡さずに `issue_check` を通し、親 Epic を `parent_*` に書いて `issue_write` で作成すると書かれていることを確認します。作業は `branch_check` と `session_start` で始めることも確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('分解のタスクを起票する Step の本文を取り出す', () => sectionBody(text, fileStep(headings)))
    await thenStep('起票の Step は、テンプレート無しで issue_check を通し、親 Epic 付きで issue_write で作り、branch_check に通してから作業を始める', () => {
      for (const word of ['`issue_check` に `template` を渡さずに通し', '`issue_write`', '`parent_owner`・`parent_repo`・`parent_issue_number`: Step 3 で読んだ Epic', '`branch_check`', '`session_start`', '「作業を始める」']) expect(body).toContain(word)
    })
  })

  it('起票の Step は、既存の分解のタスクを 3 通りに分けて扱い、2 重に起票しない', async () => {
    await explains('`w-breakdown` の起票の Step のテストです。既存の分解のタスクの状態を 3 通りに分けて扱い、タスクが既に存在する場合は重複して起票しないと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('分解のタスクを起票する Step の本文を取り出す', () => sectionBody(text, fileStep(headings)))
    await thenStep('起票の Step は、既存の分解のタスクを 3 通りに分けて扱い、2 重に起票しない', () => {
      for (const row of ['| タスクとリンクされたブランチ | そのブランチを checkout する。', '| タスクだけでブランチが存在しない | そのタスクで作業を始める |', '| どちらも存在しない | 起票し、']) expect(body).toContain(row)
      expect(body).toContain('`feat/breakdown-`')
      expect(body.indexOf('題に「speckit で分解する:」を含む OPEN の sub-issue を探す')).toBeLessThan(body.indexOf('紐づいたブランチを確かめる'))
      expect(body).toContain('`speckit で分解する: <Epic の題>`')
    })
  })

  it('specify の Step は、/speckit.specify に追加する指示で、今のブランチ名と --allow-existing-branch を hook に渡す', async () => {
    await explains('`w-breakdown` の specify の Step のテストです。追加する指示のコードブロックに、`GIT_BRANCH_NAME` と `--allow-existing-branch` が含まれ、spec には書かないという文で始まることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const block = await whenStep('specify の Step の本文を取り出す', () => firstCodeBlock(sectionBody(text, titleIndex(headings, 'specify'))))
    await thenStep('specify の Step は、/speckit.specify に追加する指示で、今のブランチ名と --allow-existing-branch を hook に渡す', () => {
      for (const word of ['GIT_BRANCH_NAME', '--allow-existing-branch', 'create-new-feature-branch.sh --json']) expect(block).toContain(word)
      expect(block.startsWith('次の指示は hook の動かし方で、機能の説明ではない。spec には書かない。')).toBe(true)
    })
  })

  it('specify の Step は、git 拡張の hook が存在しないか無効なリポジトリでは、何も追加しない', async () => {
    await explains('`w-breakdown` の specify の Step のテストです。`enabled` が `false` でないという条件に当たらないリポジトリでは、何も追加しないと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('specify の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, 'specify')))
    await thenStep('specify の Step は、git 拡張の hook が存在しないか無効なリポジトリでは、何も追加しない', () => {
      expect(body).toContain('`enabled` は `false` でない')
      expect(body).toContain('足す条件: `.specify/extensions.yml` の `hooks.before_specify` に `speckit.git.feature` の項目がある')
    })
  })

  it('準備の Step は、再開のときに spec のディレクトリを特定し、.specify/feature.json を書き直す', async () => {
    await explains('`w-breakdown` の準備の Step のテストです。再開する場合に、spec のディレクトリを特定し、`.specify/feature.json` の `feature_directory` を書き直すと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('準備の Step の本文を取り出す', () => sectionBody(text, titleIndex(headings, '準備')))
    await thenStep('準備の Step は、再開のときに spec のディレクトリを特定し、.specify/feature.json を書き直す', () => {
      expect(body).toContain('git diff --name-only origin/<開発ブランチ>...HEAD -- specs/')
      expect(body).toContain('"feature_directory": "specs/<NNN-名前>"')
    })
  })

  it('specify・clarify・確認の Step は、承認の後に spec のディレクトリを commit して push させる', async () => {
    await explains('`w-breakdown` の specify・clarify・確認の Step のテストです。3 つの Step のどれにも、承認の後に spec のディレクトリを commit し、タスクのブランチへ push すると書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    await thenStep('specify・clarify・確認の Step は、承認の後に spec のディレクトリを commit して push させる', () => {
      for (const position of [titleIndex(headings, 'specify'), clarifyStep(headings), checkStep(headings)]) {
        expect(sectionBody(text, position)).toContain('を commit し、タスクのブランチへ push する')
      }
    })
  })

  it('最後の Step は、w-pr を案内し、w-issueize はマージの後に案内する', async () => {
    await explains('`w-breakdown` の最後の Step のテストです。`/pecot-w:w-pr` を案内し、`/pecot-w:w-issueize` は PR のマージの後に案内し、w-pr はこのスキルから起動しないと書かれていることを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const body = await whenStep('最後の Step の本文を取り出す', () => sectionBody(text, headings.length - 1))
    await thenStep('最後の Step は、w-pr を案内し、w-issueize はマージの後に案内する', () => {
      expect(body).toContain('`/pecot-w:w-pr`')
      expect(body.indexOf('PR のマージの後')).toBeLessThan(body.indexOf('`/pecot-w:w-issueize`'))
      expect(body).toContain('PR を出すかどうかは利用者が決める')
    })
  })

  it('表の列の名前は、w-issueize の Step 2 が読み取る列と一致する', async () => {
    await explains('`w-breakdown` が渡す前提の表の見出しのテストです。列の名前が `Phase`・`前提`・`種類`・`理由` で、`w-issueize` の Step 2 が読み取る 4 列と一致することを確認します。')
    const skill = await givenStep('確かめるスキルが w-breakdown になっている', () => 'w-breakdown')
    const { text, headings } = await whenStep('SKILL.md の本文と Step の見出しを読む', () => {
      const text = readSkill(skill)
      return { text, headings: stepHeadings(text) }
    })
    const { written, read } = await whenStep('w-issueize の SKILL.md を読み、前提の Step の本文を取り出す', () => {
      const block = tasksBlock(text, headings)
      const header = block.split('\n').find(line => line.trim() === TABLE_HEADER) ?? ''
      const written = header.split('|').map(cell => cell.trim()).filter(cell => cell !== '')
      const issueize = readSkill('w-issueize')
      const body = sectionBody(issueize, titleIndex(stepHeadings(issueize), '前提'))
      const read = /4 列の表（([^）]+)）/u.exec(body)?.[1]?.split('・') ?? []
      return { written, read }
    })
    await thenStep('表の列の名前は、w-issueize の Step 2 が読み取る列と一致する', () => {
      expect(written).toEqual(['Phase', '前提', '種類', '理由'])
      expect(read).toEqual(written)
    })
  })
})

describe('w-issueize の前提の表の読み方', () => {
  const PREREQUISITE = '前提'
  const CREATION = 'Issueとして作成'

  it('見出しの行と区切りの行だけの表は、前提が存在しないと読み取り、文から前提を読み取らない', async () => {
    await explains('`w-issueize` の前提の表の読み方のテストです。見出しの行と区切りの行だけの表は「前提が無い」と読み取り、文章からは前提を読み取らないと書かれていることを確認します。')
    const keyword = await givenStep('確かめる Step が w-issueize の前提の Step になっている', () => PREREQUISITE)
    const body = await whenStep('w-issueize の前提の Step の本文を取り出す', () => {
      const text = readSkill('w-issueize')
      return sectionBody(text, titleIndex(stepHeadings(text), keyword))
    })
    await thenStep('見出しの行と区切りの行だけの表は、前提が存在しないと読み取り、文から前提を読み取らない', () => {
      expect(body).toContain('見出しの行と区切りの行だけの表')
      expect(body).not.toContain('見出しの行だけの表')
      expect(body).toContain('「前提が無い」と読む')
      expect(body).toContain('フェーズの前提は tasks.md の `### Phase Dependencies` の 4 列の表（Phase・前提・種類・理由）から読む')
    })
  })

  it('reason は、表の理由の文をそのまま写し、言い換えさせない', async () => {
    await explains('`w-issueize` の Step 3 のテストです。表の理由の文をそのまま `reason` に写して言い換えないと書かれ、例の表の理由と例の `reason` が同じ文であることを確認します。')
    const keyword = await givenStep('確かめる Step が w-issueize の Issue として作成の Step になっている', () => CREATION)
    const { issueizeStep, reason } = await whenStep('w-issueize の Issue として作成の Step の本文と、例の reason を取り出す', () => {
      const text = readSkill('w-issueize')
      const issueizeStep = sectionBody(text, titleIndex(stepHeadings(text), keyword))
      return { issueizeStep, reason: exampleReason(issueizeStep) }
    })
    await thenStep('reason は、表の理由の文をそのまま写し、言い換えさせない', () => {
      expect(issueizeStep).toContain('そのまま写した `reason`')
      expect(issueizeStep).toContain('文は変えず')
      expect(issueizeStep).not.toContain('1 行で写した')
      // 例の表の理由と、例の reason が同じ文
      expect(reason).toBeDefined()
      expect(issueizeStep).toContain(`| スタック不可 | ${reason ?? ''} |`)
    })
  })

  it('reason を YAML に書くときは、表の \\| を戻してから、バックスラッシュと二重引用符を逃がし、改行しない', async () => {
    await explains('`reason` を YAML に書くときの文字の変換のテストです。表の中の `|` の記号を戻し、バックスラッシュと二重引用符をエスケープし、1 行で書くと記載されていることを確認します。')
    const keyword = await givenStep('確かめる Step が w-issueize の Issue として作成の Step になっている', () => CREATION)
    const issueizeStep = await whenStep('w-issueize の Issue として作成の Step の本文を取り出す', () => {
      const text = readSkill('w-issueize')
      return sectionBody(text, titleIndex(stepHeadings(text), keyword))
    })
    await thenStep('reason を YAML に書くときは、表の \\| を戻してから、バックスラッシュと二重引用符を逃がし、改行しない', () => {
      expect(issueizeStep).toContain('表の `\\|` を `|` に戻してから、`\\` を `\\\\`、`"` を `\\"` にする')
      expect(issueizeStep).toContain('`reason` は 1 行で書く')
    })
  })

  it('テンプレートの例の reason は、w-issueize の例の reason と同じ文', async () => {
    await explains('`task-implement.md` のテンプレートのテストです。テンプレートの例の `reason` が、`w-issueize` の Step 3 の例の `reason` と同じ文であることを確認します。')
    const file = await givenStep('確かめるテンプレートが task-implement.md になっている', () => 'cli/templates/issue/task-implement.md')
    const { templateReason, skillReason } = await whenStep('テンプレートと w-issueize の例の reason を取り出す', () => {
      const text = readSkill('w-issueize')
      const issueizeStep = sectionBody(text, titleIndex(stepHeadings(text), CREATION))
      return { templateReason: exampleReason(readPluginFile(file)), skillReason: exampleReason(issueizeStep) }
    })
    await thenStep('テンプレートの例の reason は、w-issueize の例の reason と同じ文', () => {
      expect(templateReason).toBe(skillReason)
    })
  })

  it('テンプレートは、表の理由をそのまま写した 1 行の reason を求める', async () => {
    await explains('`task-implement.md` のテンプレートのテストです。表の理由の文をそのまま写した、改行しない `reason` を求める文が含まれ、古い言い方が含まれないことを確認します。')
    const file = await givenStep('確かめるテンプレートが task-implement.md になっている', () => 'cli/templates/issue/task-implement.md')
    const template = await whenStep('task-implement.md を読む', () => readPluginFile(file))
    await thenStep('テンプレートは、表の理由をそのまま写した 1 行の reason を求める', () => {
      expect(template).toContain('表の `理由` の文をそのまま写した `reason`（改行しない）')
      expect(template).not.toContain('1 行の `reason` を足す')
    })
  })
})

describe('前提の種類を決める文', () => {
  const STACK_PHRASE = '前提の変更を手元のブランチか共有のテスト環境で動かして'
  const MERGE_PHRASE = '手元のブランチと共有のテスト環境のどちらでも'

  it.for([
    'skills/w-breakdown/SKILL.md',
    'skills/w-ready/SKILL.md',
    'skills/w-help/references/issue-flow-rules.md',
    'skills/w-help/references/spec-driven-workflow.md',
  ])('%s は、スタック可・スタック不可の文に、テスト環境の句を持つ', async (file) => {
    await explains(`\`${file}\` のテストです。スタック可とスタック不可を決める文に、テスト環境に関する 2 つの句が含まれることを確認します。`)
    const target = await givenStep(`確かめる文書が ${file} になっている`, () => file)
    const text = await whenStep(`${file} を読む`, () => readPluginFile(target))
    await thenStep('スタック可・スタック不可の文に、テスト環境の 2 つの句がある', () => {
      expect(text).toContain(STACK_PHRASE)
      expect(text).toContain(MERGE_PHRASE)
    })
  })

  it('issue-flow-rules の merge の説明は、プラグインをスタック不可の例に挙げない', async () => {
    await explains('`issue-flow-rules.md` のテストです。`merge`（スタック不可）の説明の行が存在し、その行にプラグインが例として含まれないことを確認します。')
    const file = await givenStep('確かめる文書が issue-flow-rules.md になっている', () => 'skills/w-help/references/issue-flow-rules.md')
    const line = await whenStep('issue-flow-rules.md を読み、merge の説明の行を取り出す', () => readPluginFile(file).split('\n').find(text => text.startsWith('- `merge`（スタック不可）')))
    await thenStep('issue-flow-rules の merge の説明は、プラグインをスタック不可の例に挙げない', () => {
      expect(line).toBeDefined()
      expect(line).not.toContain('プラグイン')
    })
  })
})

interface GuardRow {
  readonly line: string
  readonly detector: string
  readonly result: string
}

const BehaviorSchema = z.object({ statement: z.string() })
const BranchCheckSchema = z.object({ behaviors: z.array(BehaviorSchema) })
const BranchCheckEntrySchema = z.object({ entries: z.object({ 'PW-BRANCH-CHECK': BranchCheckSchema }) })

function guardRows(file: string): readonly GuardRow[] {
  const lines = readPluginFile(file).split('\n')
  const after = lines.slice(lines.findIndex(line => line.startsWith('ツールのガード')))
  const first = after.findIndex(line => line.startsWith('|'))
  const length = after.slice(first).findIndex(line => !line.startsWith('|'))
  return after.slice(first + 2, length === -1 ? undefined : first + length).map((line) => {
    const cells = line.split(' | ')
    return { line, detector: cells[1] ?? '', result: cells[2] ?? '' }
  })
}

// 定義書の PW-BRANCH-CHECK の文が「`<code>` の項目」「`<code>` か `<code>` の項目」の形で挙げる code
function definedBranchCheckCodes(file: string): ReadonlySet<string> {
  const authored = BranchCheckEntrySchema.parse(parseYaml(readPluginFile(file)))
  const statements = authored.entries['PW-BRANCH-CHECK'].behaviors.map(behavior => behavior.statement)
  return new Set(statements.flatMap(statement => Array.from(statement.matchAll(/`([a-z-]+)`(?= の項目| か `)/gu), match => match[1] ?? '')))
}

describe('issue-flow-rules のツールのガードの表', () => {
  it('検出箇所に session_start を挙げず、branch_check の行の code が定義書の項目とそろう', async () => {
    await explains('`issue-flow-rules.md` の「ツールのガード」の表のテストです。検出箇所に `session_start` が無く、`branch_check` の行の `code` の集合が、定義書 `PW-BRANCH-CHECK` の項目の `code` の集合と等しいことを確認します。')
    const files = await givenStep('確かめる文書が issue-flow-rules.md と定義書になっている', () => ['skills/w-help/references/issue-flow-rules.md', 'interface/authored.yaml'])
    const { rows, expected } = await whenStep('表の行と、定義書の PW-BRANCH-CHECK の code を読む', () => ({ rows: guardRows(files[0] ?? ''), expected: definedBranchCheckCodes(files[1] ?? '') }))
    await thenStep('検出箇所に session_start を挙げず、branch_check の行の code が定義書の項目とそろう', () => {
      expect(rows.length).toBeGreaterThan(0)
      expect(rows.map(row => row.detector).join('\n')).not.toContain('session_start')
      expect(rows.map(row => row.line).join('\n')).not.toContain('--base')
      const codes = rows.filter(row => row.detector === '`branch_check`').map(row => /^`([a-z-]+)`/u.exec(row.result)?.[1])
      expect(new Set(codes)).toEqual(expected)
    })
  })

  it('link-branch の行の error.kind が、github-ops の失敗の種類にある', async () => {
    await explains('`issue-flow-rules.md` の「ツールのガード」の表のテストです。github-ops の `link-branch` の行が書く `error.kind` が、`FAILURE_KINDS` に存在することを確認します。')
    const file = await givenStep('確かめる文書が issue-flow-rules.md になっている', () => 'skills/w-help/references/issue-flow-rules.md')
    const rows = await whenStep('表の link-branch の行を読む', () => guardRows(file).filter(row => row.detector.includes('`link-branch`')))
    await thenStep('error.kind が FAILURE_KINDS にある', () => {
      expect(rows).toHaveLength(1)
      const kind = /`error\.kind` が `([a-z-]+)`/u.exec(rows[0]?.result ?? '')?.[1]
      expect(FAILURE_KINDS).toContain(kind)
    })
  })
})

function skillDocuments(root: string): readonly string[] {
  return readdirSync(path.join(pluginRoot, root), { recursive: true, encoding: 'utf8' })
    .filter(name => name.endsWith('.md'))
    .map(name => path.posix.join(root, name.split(path.sep).join('/')))
}

describe('利用者に聞く手', () => {
  // ツールを拒む一覧を書く参照と、CUJ の実行方法を書く参照は、聞く手順でないので除く
  const ASK_TOOL_ALLOWED = new Set(['skills/w-help/references/handoff-workflow.md', 'skills/w-help/references/cuj-run.md'])
  const ASIDE_WORDS = ['地の文で尋ね', '地の文で頼む', 'ユーザーに確認', '判断を仰ぐ']

  it('スキルの Markdown に、AskUserQuestion と決定のカード以外の聞き方が残らない', async () => {
    await explains('スキルの手順で利用者に聞く手のテストです。`skills` の下の Markdown に、`AskUserQuestion` と、地の文で聞く言い回しが存在しないことを確認します。ツールを拒む一覧と CUJ の実行方法を書く参照は除きます。')
    const root = await givenStep('確かめる文書が skills の下の Markdown になっている', () => 'skills')
    const { documents, found } = await whenStep('skills の下の Markdown を集めて、聞き方の言葉を探す', () => {
      const documents = skillDocuments(root)
      const found = documents.flatMap((relative) => {
        const body = readPluginFile(relative)
        const words = ASK_TOOL_ALLOWED.has(relative) ? ASIDE_WORDS : ['AskUserQuestion', ...ASIDE_WORDS]
        return words.filter(word => body.includes(word)).map(word => `${relative}: ${word}`)
      })
      return { documents, found }
    })
    await thenStep('AskUserQuestion と地の文で聞く言い回しが無い', () => {
      expect(documents.length).toBeGreaterThan(0)
      expect(found).toEqual([])
    })
  })

  it('聞く手順を持つスキルは、SKILL.md から参照「利用者に聞く」を指す', async () => {
    await explains('スキルの手順で利用者に聞く手のテストです。利用者に聞く手順を持つスキルの `SKILL.md` が、参照 `ask-user.md` へのリンクを持つことを確認します。')
    const skills = await givenStep('確かめるスキルが 8 つある', () => ['w-active', 'w-quick', 'w-pr', 'w-breakdown', 'w-onboarding', 'w-ready', 'w-backlog', 'w-issueize'])
    const missing = await whenStep('各 SKILL.md の ask-user.md へのリンクを調べる', () => skills.filter(name => !readSkill(name).includes('](../w-help/references/ask-user.md)')))
    await thenStep('各 SKILL.md に ask-user.md へのリンクがある', () => {
      expect(missing).toEqual([])
    })
  })

  it('allowed-tools を持ち、カードで聞くスキルは、引数 resume で呼び直されると答えを受けた所から続ける', async () => {
    await explains('カードの答えのターンで呼び直すスキルのテストです。`w-active`・`w-quick`・`w-breakdown` の `SKILL.md` が、引数 `resume` の呼び直しを受けて、答えを受けた Step から続けることを確認します。')
    const skills = await givenStep('確かめるスキルが 3 つある', () => ['w-active', 'w-quick', 'w-breakdown'])
    const missing = await whenStep('各 SKILL.md の resume の扱いを調べる', () => skills.filter((name) => {
      const body = readSkill(name)
      return !(body.includes('引数が `resume` なら、決定のカードの答えの後の呼び直しなので、答えを受けた Step から続ける。') && body.includes('引数 `resume` で呼び直す'))
    }))
    await thenStep('各 SKILL.md に resume の扱いがある', () => {
      expect(missing).toEqual([])
    })
  })
})
