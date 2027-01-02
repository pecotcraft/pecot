/**
@module-tag component
*/
// review-finish が埋める src/templates/ の 2 つのテンプレートが、埋めるプレースホルダをすべて含むかを確かめる。
import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

import { stripFrontmatter, stripLeadingHtmlComment } from '@pecot/workflow-core/domain/frontmatter.js'
import { REVIEW_NOT_POSTED_PLACEHOLDERS, REVIEW_STOPPED_PLACEHOLDERS } from '@pecot/workflow-core/domain/review-finish.js'
import NOT_POSTED_TEMPLATE from '../src/templates/review-not-posted.md?raw'
import TEMPLATE from '../src/templates/review-stopped.md?raw'

testFeature('PA-WORKFLOW-PECOT_REVIEW')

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

describe('review-not-posted.md', () => {
  it('review-not-posted.md の本文が、埋めるプレースホルダをすべて含む', async () => {
    await explains('action が埋める `src/templates/review-not-posted.md` のテストです。本文に、`REVIEW_NOT_POSTED_PLACEHOLDERS` に定義されたプレースホルダがすべて含まれていることを確認します。')
    const body = await givenStep('テンプレートの本文がある', () => stripLeadingHtmlComment(stripFrontmatter(NOT_POSTED_TEMPLATE)))
    const placeholders = await whenStep('埋めるプレースホルダの一覧を読み出す', () => Object.values(REVIEW_NOT_POSTED_PLACEHOLDERS))
    await thenStep('本文がプレースホルダをすべて含む', () => {
      for (const placeholder of placeholders) expect(body).toContain(placeholder)
    })
  })
})
