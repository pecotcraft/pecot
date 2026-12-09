import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { extractSectionsFromTemplate, HORIZONTAL_RULE_ERROR } from '../sections.js'
import { closedHeadingGuidance, templateViolations } from '../template-violations.js'

const NOTE_TEMPLATE = '## Note — <要約>\n\n- 中身 — <中身>\n'
const PLAN_TEMPLATE = '## Story\n\n## Rules\n\n## Approach\n'

describe('templateViolations', () => {
  it('テンプレートの見出しをすべて持つ本文は、外れを返さない', async () => {
    await explains('本文がテンプレートから外れた所を返す `templateViolations` のテストです。テンプレートの見出しと要約をすべて持つ本文の場合に、空の一覧を返すことを確認します。')
    const body = givenStepSync('テンプレートの見出しと要約をすべて持つ本文がある', () => '## Note — 要約を書いた\n\n- 中身 — 本文\n')
    const violations = whenStepSync('テンプレートから外れた所を求める', () => templateViolations(body, { stem: 'note', required: extractSectionsFromTemplate(NOTE_TEMPLATE) }))
    thenStepSync('外れた所を返さない', () => {
      expect(violations).toEqual([])
    })
  })

  it('見出しの無い本文は、不足している見出しを missing-section として返す', async () => {
    await explains('`templateViolations` のテストです。テンプレートの見出しを持たない本文の場合に、不足している見出しを `missing-section` の種類で返すことを確認します。')
    const body = givenStepSync('テンプレートの見出しを持たない本文がある', () => 'ただの本文')
    const violations = whenStepSync('テンプレートから外れた所を求める', () => templateViolations(body, { stem: 'note', required: extractSectionsFromTemplate(NOTE_TEMPLATE) }))
    thenStepSync('不足している見出しを missing-section として返す', () => {
      expect(violations).toEqual([
        { code: 'missing-section', detail: '## Note — <summary>' },
      ])
    })
  })

  it('水平線を含む本文は、使えない書式を body-style として返す', async () => {
    await explains('`templateViolations` のテストです。必須の見出しの無いテンプレートでも、水平線を含む本文の場合に、`body-style` の種類で書式の誤りを返すことを確認します。')
    const body = givenStepSync('水平線を含む本文がある', () => '本文です。\n\n---\n\n続きです。\n')
    const violations = whenStepSync('必須の見出しの無いテンプレートから外れた所を求める', () => templateViolations(body, { stem: 'note', required: [] }))
    thenStepSync('使えない書式を body-style として返す', () => {
      expect(violations).toEqual([
        { code: 'body-style', detail: HORIZONTAL_RULE_ERROR },
      ])
    })
  })

  it('plan のテンプレートに無い見出しは extra-heading として返し、plan だけが案内を持つ', async () => {
    await explains('`templateViolations` と `closedHeadingGuidance` のテストです。`plan` のテンプレートに無い見出しを持つ本文の場合に、`extra-heading` を返し、`plan` だけが案内の文を持つことを確認します。')
    const body = givenStepSync('plan のテンプレートに無い見出しを持つ本文がある', () => '## Story\n\n物語です。\n\n## Rules\n\n規則です。\n\n### Extra\n\n余分です。\n\n## Approach\n\n方針です。\n')
    const violations = whenStepSync('テンプレートから外れた所を求める', () => templateViolations(body, { stem: 'plan', required: extractSectionsFromTemplate(PLAN_TEMPLATE) }))
    const planGuidance = whenStepSync('plan の案内の文を読む', () => closedHeadingGuidance('plan'))
    const mergeDiffGuidance = whenStepSync('merge-diff の案内の文を読む', () => closedHeadingGuidance('merge-diff'))
    thenStepSync('extra-heading を返し、plan だけが案内の文を持つ', () => {
      expect(violations).toEqual([{ code: 'extra-heading', detail: '### Extra' }])
      expect(planGuidance).toBe('put decisions, rejected options and facts under ## Approach, and answered questions under ## Questions')
      expect(mergeDiffGuidance).toBeUndefined()
    })
  })

  it('plan の本文に折りたたみがあると、fold を 1 件返す', async () => {
    await explains('`templateViolations` のテストです。`plan` の本文に開閉の対応した `<details>` がある場合に、`fold` の種類で折りたたみを使えない旨を 1 件返すことを確認します。')
    const body = givenStepSync('折りたたみを含む plan の本文がある', () => '## Story\n\n物語です。\n\n## Rules\n\n規則です。\n\n## Approach\n\n<details>\n<summary>詳細</summary>\n\n方針です。\n\n</details>\n')
    const violations = whenStepSync('テンプレートから外れた所を求める', () => templateViolations(body, { stem: 'plan', required: extractSectionsFromTemplate(PLAN_TEMPLATE) }))
    thenStepSync('fold を 1 件返す', () => {
      expect(violations).toEqual([{ code: 'fold', detail: '<details> is not allowed in the plan comment' }])
    })
  })
})
