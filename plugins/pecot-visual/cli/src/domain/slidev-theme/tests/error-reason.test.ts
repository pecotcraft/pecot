/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { ThemeDeclarationError } from '../declaration.js'
import { isThemeError, themeErrorReason } from '../error-reason.js'
import { LayoutReferenceError } from '../references.js'
import { ThemeFetchError } from '../store-layout.js'
import { ThemeResolveError } from '../project-theme.js'
import { ThemeSpecError } from '../theme-spec.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_THEME')

describe('themeErrorReason', () => {
  it.each([
    [new ThemeResolveError('x', 'theme-unlinked'), 'theme-unlinked'],
    [new ThemeResolveError('x', 'theme-none'), 'theme-none'],
    [new ThemeResolveError('x', 'theme-unreadable'), 'theme-unreadable'],
    [new ThemeDeclarationError('x', 'invalid-shape'), 'theme-invalid-shape'],
    [new ThemeDeclarationError('x', 'unknown-rule'), 'theme-unknown-rule'],
    [new ThemeFetchError('x', 'tag'), 'theme-tag'],
    [new ThemeSpecError('x', 'tag-required'), 'theme-tag-required'],
    [new LayoutReferenceError('x', 'invalid-reference'), 'invalid-reference'],
  ])('テーマのエラー %s は、reason %s に対応づけられる', async (error, reason) => {
    await explains(`テーマのエラーから reason を取り出す \`themeErrorReason\` のテストです。\`${error.name}\` を渡した場合に、reason の \`${reason}\` を返し、テーマのエラーと判定することを確認します。`)
    const thrown = givenStepSync('テーマのエラーがある', () => error)
    const actual = whenStepSync('エラーから reason を取り出す', () => themeErrorReason(thrown))
    thenStepSync('reason が対応する値になり、テーマのエラーと判定される', () => {
      expect(actual).toBe(reason)
      expect(isThemeError(error)).toBe(true)
    })
  })

  it('テーマに関係しない例外は、reason が存在せず、テーマのエラーとして扱わない', async () => {
    await explains('テーマのエラーから reason を取り出す `themeErrorReason` のテストです。通常の `Error` や文字列を渡した場合に、`undefined` を返し、`isThemeError` が `false` になることを確認します。')
    const plain = givenStepSync('テーマに関係しない通常の Error がある', () => new Error('x'))
    const actual = whenStepSync('エラーから reason を取り出す', () => themeErrorReason(plain))
    thenStepSync('reason が存在せず、テーマのエラーとは判定されない', () => {
      expect(actual).toBeUndefined()
      expect(isThemeError(new Error('x'))).toBe(false)
      expect(isThemeError('x')).toBe(false)
    })
  })
})
