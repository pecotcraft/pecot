// review-finish が埋める src/templates/review-stopped.md が、埋めるプレースホルダをすべて含むかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

import { stripFrontmatter, stripLeadingHtmlComment } from '@pecot/workflow-core/domain/frontmatter.js'
import { REVIEW_STOPPED_PLACEHOLDERS } from '@pecot/workflow-core/domain/review-finish.js'
import TEMPLATE from '../src/templates/review-stopped.md?raw'

const TEMPLATE_BODY = stripLeadingHtmlComment(stripFrontmatter(TEMPLATE))

describe('review-stopped.md', () => {
  it('テンプレートの本文が、埋めるプレースホルダをすべて含む', async () => {
    await explains('action が埋める `src/templates/review-stopped.md` のテストです。本文に、`REVIEW_STOPPED_PLACEHOLDERS` に定義されたプレースホルダがすべて含まれていることを確認します。')
    await givenStep('テンプレートの本文がある', () => TEMPLATE_BODY)
    const placeholders = await whenStep('埋めるプレースホルダの一覧を読み出す', () => Object.values(REVIEW_STOPPED_PLACEHOLDERS))
    await thenStep('本文がプレースホルダをすべて含む', () => {
      for (const placeholder of placeholders) expect(TEMPLATE_BODY).toContain(placeholder)
    })
  })
})
