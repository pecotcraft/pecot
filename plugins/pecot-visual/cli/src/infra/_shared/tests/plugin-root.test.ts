/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは同梱の宣言の書き方の文書だけ */
import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { themeGuidePath } from '../plugin-root.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-COMMON')

describe('themeGuidePath', () => {
  it('宣言の誤りが案内するパスに、pecot-theme.json の節を持つ文書が存在する', async () => {
    await explains('テーマの宣言の誤りが案内する文書のパスを返す `themeGuidePath` のテストです。返したパスにファイルが存在し、`pecot-theme.json` の見出しを持つことを確認します。')
    const heading = givenStepSync('文書が持つはずの見出しが決まっている', () => '\n## `pecot-theme.json`\n')
    const guide = whenStepSync('案内する文書のパスを求める', () => themeGuidePath())
    thenStepSync('ファイルが存在し、pecot-theme.json の見出しを持つ', () => {
      expect(existsSync(guide)).toBe(true)
      expect(readFileSync(guide, 'utf8')).toContain(heading)
    })
  })
})
