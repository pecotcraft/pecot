/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { stripFrontmatter, stripLeadingHtmlComment } from '../frontmatter.js'

testFeature('PA-ACTION-REVIEW_FINISH')

describe('stripLeadingHtmlComment（冒頭ガイドコメント除去 #958 F-02）', () => {
  it('冒頭のコメントと、その前後の空行を除去する', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。本文の冒頭に HTML コメントがある場合に、コメントとその前後の空行を除いた本文を返すことを確認します。')
    const body = givenStepSync('冒頭に複数行の HTML コメントを持つ本文がある', () => '\n<!--\n読者: だれか\n書き方:\n- なにか\n-->\n\n## Goal — 目標\n\n本文\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('コメントと前後の空行を除いた本文になる', () => {
      expect(stripped).toBe('## Goal — 目標\n\n本文\n')
    })
  })

  it('先頭の 1 ブロックだけを除去し、本文の途中の HTML は残す', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。本文の途中にも HTML コメントがある場合に、先頭の 1 ブロックだけを除き、途中のコメントは残すことを確認します。')
    const body = givenStepSync('冒頭と途中に HTML コメントを持つ本文がある', () => '<!-- guide -->\n\n## Goal — 目標\n\n<!-- 本文中のメモ -->\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('冒頭のコメントだけを除き、途中のコメントは残す', () => {
      expect(stripped).toBe('## Goal — 目標\n\n<!-- 本文中のメモ -->\n')
    })
  })

  it('冒頭にコメントが存在しない本文は、変更しない', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。冒頭に HTML コメントが存在しない本文を渡した場合に、同じ本文を返すことを確認します。')
    const body = givenStepSync('冒頭は HTML コメントなしで、途中に details を持つ本文がある', () => '## Goal — 目標\n\n<details><summary>log</summary>x</details>\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('元の本文と同じになる', () => {
      expect(stripped).toBe(body)
    })
  })

  it('改行が CRLF のコメントも、1 ブロックとして除去する', async () => {
    await explains('本文の冒頭の HTML コメントを除去する、`stripLeadingHtmlComment` のテストです。改行が `\\r\\n` の場合でも、冒頭のコメントを 1 ブロックとして除去し、後ろの改行は保つことを確認します。')
    const body = givenStepSync('改行 CRLF の冒頭のコメントを持つ本文がある', () => '<!-- g -->\r\n\r\n## A — あ\r\n')
    const stripped = whenStepSync('冒頭のコメントを除去する', () => stripLeadingHtmlComment(body))
    thenStepSync('コメントを 1 ブロックとして除き、後ろの改行は保つ', () => {
      expect(stripped).toBe('## A — あ\r\n')
    })
  })
})

describe('stripFrontmatter（frontmatter 除去ヘルパ）', () => {
  it('フロントマターを除去した本文を返す', async () => {
    await explains('本文からフロントマターを除去する、`stripFrontmatter` のテストです。フロントマターがある本文を渡した場合に、フロントマターを除いた本文を返すことを確認します。')
    const content = givenStepSync('フロントマターと見出しを持つ本文がある', () => '---\ntitle: x\n---\n\n## Goal — 目標\n')
    const stripped = whenStepSync('フロントマターを除去する', () => stripFrontmatter(content))
    thenStepSync('フロントマターを除いた本文になる', () => {
      expect(stripped).toBe('## Goal — 目標\n')
    })
  })

  it('フロントマターが存在しない場合は、元の本文を返す', async () => {
    await explains('本文からフロントマターを除去する、`stripFrontmatter` のテストです。フロントマターが存在しない本文を渡した場合に、同じ本文を返すことを確認します。')
    const content = givenStepSync('フロントマターを持たない本文がある', () => '## Goal — 目標\n')
    const stripped = whenStepSync('フロントマターを除去する', () => stripFrontmatter(content))
    thenStepSync('元の本文と同じになる', () => {
      expect(stripped).toBe(content)
    })
  })

  it('閉じられていないフロントマターの場合は、元の本文を返す', async () => {
    await explains('本文からフロントマターを除去する、`stripFrontmatter` のテストです。フロントマターの終わりの `---` が存在しない場合に、同じ本文を返すことを確認します。')
    const content = givenStepSync('フロントマターの終わりの --- を持たない本文がある', () => '---\ntitle: x\n本文\n')
    const stripped = whenStepSync('フロントマターを除去する', () => stripFrontmatter(content))
    thenStepSync('元の本文と同じになる', () => {
      expect(stripped).toBe(content)
    })
  })
})
