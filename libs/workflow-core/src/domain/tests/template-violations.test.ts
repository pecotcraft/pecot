import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { extractSectionsFromTemplate, HORIZONTAL_RULE_ERROR } from '../sections.js'
import { templateViolations } from '../template-violations.js'

const NOTE_TEMPLATE = '## Note — <要約>\n\n- 中身 — <中身>\n'
const PLAN_TEMPLATE = '## Story\n\n## Rules\n\n## Questions\n'

describe('templateViolations', () => {
  it('テンプレートの見出しをすべて持つ本文は、外れを返さない', async () => {
    await explains('本文がテンプレートから外れた所を返す `templateViolations` のテストです。テンプレートの見出しと要約をすべて持つ本文の場合に、空の一覧を返すことを確認します。')
    const body = givenStepSync('テンプレートの見出しと要約をすべて持つ本文がある', () => '## Note — 要約を書いた\n\n- 中身 — 本文\n')
    const violations = whenStepSync('テンプレートから外れた所を求める', () => templateViolations(body, { required: extractSectionsFromTemplate(NOTE_TEMPLATE) }))
    thenStepSync('外れた所を返さない', () => {
      expect(violations).toEqual([])
    })
  })

  it('見出しの無い本文は、不足している見出しを missing-section として返す', async () => {
    await explains('`templateViolations` のテストです。テンプレートの見出しを持たない本文の場合に、不足している見出しを `missing-section` の種類で返すことを確認します。')
    const body = givenStepSync('テンプレートの見出しを持たない本文がある', () => 'ただの本文')
    const violations = whenStepSync('テンプレートから外れた所を求める', () => templateViolations(body, { required: extractSectionsFromTemplate(NOTE_TEMPLATE) }))
    thenStepSync('不足している見出しを missing-section として返す', () => {
      expect(violations).toEqual([
        { code: 'missing-section', detail: '## Note — <summary>' },
      ])
    })
  })

  it('水平線を含む本文は、使えない書式を body-style として返す', async () => {
    await explains('`templateViolations` のテストです。必須の見出しの無いテンプレートでも、水平線を含む本文の場合に、`body-style` の種類で書式の誤りを返すことを確認します。')
    const body = givenStepSync('水平線を含む本文がある', () => '本文です。\n\n---\n\n続きです。\n')
    const violations = whenStepSync('必須の見出しの無いテンプレートから外れた所を求める', () => templateViolations(body, { required: [] }))
    thenStepSync('使えない書式を body-style として返す', () => {
      expect(violations).toEqual([
        { code: 'body-style', detail: HORIZONTAL_RULE_ERROR },
      ])
    })
  })

  it('plan の本文の h3 と折りたたみは、テンプレートから外れた所として返さない', async () => {
    await explains('`templateViolations` のテストです。`plan` の本文に、Rule と質問ごとの h3 と `<details>` がある場合に、外れた所を返さないことを確認します。')
    const body = givenStepSync('h3 と折りたたみを含む plan の本文がある', () => '## Story\n\n物語です。\n\n## Rules\n\n### 規則\n\n例です。\n\n## Questions\n\n### 質問ですか\n\n<details>\n<summary>答え</summary>\n\n答えです。\n\n</details>\n')
    const violations = whenStepSync('テンプレートから外れた所を求める', () => templateViolations(body, { required: extractSectionsFromTemplate(PLAN_TEMPLATE) }))
    thenStepSync('外れた所を返さない', () => {
      expect(violations).toEqual([])
    })
  })
})
