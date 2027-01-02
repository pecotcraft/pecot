/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { buildTrackerTitle, IssueSurfaceTrackerError, renderTrackerBody, TRACKER_PATTERN } from '../issue-surface-tracker.js'

testFeature('PA-ACTION-TRACKER_SYNC')

const SOURCES = { graphql: 'https://example.com/schema.graphql', rest: 'openapi.json' }

const LIST_BEGIN = '<!-- pecot-issue-surface: list-begin -->'
const LIST_END = '<!-- pecot-issue-surface: list-end -->'

describe('renderTrackerBody', () => {
  it('既存の本文が存在しない場合は、Tracker のマーカーの後ろに、取得元と増えた・消えた項目の一覧だけを置く', async () => {
    await explains('Tracker の本文を作成する `renderTrackerBody` のテストです。既存の本文を渡さない場合に、Tracker のマーカーに続けて、`Source`・`Added`・`Removed` の節だけの本文を作成することを確認します。')
    const diff = givenStepSync('増えた項目 2 件と、空の消えた項目を持つ差がある', () => ({ added: ['graphql:A.b', 'graphql:A.c'], removed: new Array<string>() }))
    const body = whenStepSync('既存の本文を渡さずに、Tracker の本文を作る', () => renderTrackerBody(diff, SOURCES))
    thenStepSync('マーカーに続けて、取得元と増えた・消えた項目の一覧だけの本文を返す', () => {
      expect(TRACKER_PATTERN.test(body)).toBe(true)
      expect(body).toBe([
        '<!-- pecot-issue-surface: tracker -->',
        '',
        LIST_BEGIN,
        '## Source',
        '',
        '- SDL: https://example.com/schema.graphql',
        '- OpenAPI: openapi.json',
        '',
        '## Added',
        '',
        '- `graphql:A.b`',
        '- `graphql:A.c`',
        '',
        '## Removed',
        '',
        'none',
        LIST_END,
        '',
      ].join('\n'))
    })
  })

  it('既存の本文がある場合は、list-begin と list-end の間だけを書き換え、外側の文を残す', async () => {
    await explains('Tracker の本文を作成する `renderTrackerBody` のテストです。既存の本文を渡した場合に、`list-begin` と `list-end` の間だけを新しい一覧に置き換え、外側の文は残し、改行コードを LF にそろえることを確認します。')
    const existing = givenStepSync('一覧の外側に文があり、改行コードが CRLF の既存の本文がある', () => `前の文\r\n\r\n${LIST_BEGIN}\r\n## Added\r\n\r\n- \`graphql:A.b\`\r\n${LIST_END}\r\n後の文\r\n`)
    const body = whenStepSync('既存の本文を渡して、消えた項目が 1 件の Tracker の本文を作る', () => renderTrackerBody({ added: [], removed: ['graphql:A.a'] }, SOURCES, existing))
    thenStepSync('一覧の間だけを書き換え、外側の文を残して改行コードを LF にそろえた本文を返す', () => {
      expect(body)
        .toBe(`前の文\n\n${LIST_BEGIN}\n## Source\n\n- SDL: https://example.com/schema.graphql\n- OpenAPI: openapi.json\n\n## Added\n\nnone\n\n## Removed\n\n- \`graphql:A.a\`\n${LIST_END}\n後の文\n`)
    })
  })

  it.for([
    { name: 'list-end が存在しない', body: `${LIST_BEGIN}\n` },
    { name: 'list-begin が 2 つある', body: `${LIST_BEGIN}\n${LIST_BEGIN}\n${LIST_END}\n` },
    { name: '順序が逆', body: `${LIST_END}\n${LIST_BEGIN}\n` },
  ])('既存の本文が「$name」の場合は、IssueSurfaceTrackerError を送出する', async ({ body }) => {
    await explains('既存の本文の `list-begin` と `list-end` の位置が不正な場合の、`renderTrackerBody` のテストです。`list-end` が存在しない場合・`list-begin` が 2 つある場合・順序が逆の場合のどれでも、`IssueSurfaceTrackerError` が発生することを確認します。')
    const existing = givenStepSync('list-begin と list-end の位置が不正な既存の本文がある', () => body)
    const outcome = whenStepSync('既存の本文を渡して、Tracker の本文を作る', () => outcomeOf(() => renderTrackerBody({ added: [], removed: [] }, SOURCES, existing)))
    thenStepSync('IssueSurfaceTrackerError の例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow(IssueSurfaceTrackerError)
    })
  })
})

describe('buildTrackerTitle', () => {
  it('Tracker を作成した日を、ほかの Tracker と同じ形で題に含める', async () => {
    await explains('Tracker の題を作成する `buildTrackerTitle` のテストです。日付 `2026-11-26` を渡した場合に、`[Tracker] GitHub issue surface — 2026-11-26` の題を返すことを確認します。')
    const date = givenStepSync('Tracker を作成した日 2026-11-26 がある', () => '2026-11-26')
    const title = whenStepSync('Tracker の題を作る', () => buildTrackerTitle(date))
    thenStepSync('日付を含む題を返す', () => {
      expect(title).toBe('[Tracker] GitHub issue surface — 2026-11-26')
    })
  })
})
