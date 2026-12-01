/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは同梱の THEME.md だけ */
import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { themeGuidePath } from '../plugin-root.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { stepSync } from '../../../../tests/_helpers/step.js'

describe('themeGuidePath', () => {
  it('宣言の誤りが案内するパスに、pecot-theme.json の節を持つ THEME.md が存在する', async () => {
    await explains('テーマの宣言の誤りが案内する文書のパスを返す `themeGuidePath` のテストです。返したパスにファイルが存在し、`pecot-theme.json` の見出しを持つことを確認します。')
    const guide = stepSync('案内する文書のパスを求める', () => themeGuidePath())
    stepSync('ファイルが存在し、pecot-theme.json の見出しを持つことを比べる', () => {
      expect(existsSync(guide)).toBe(true)
      expect(readFileSync(guide, 'utf8')).toContain('\n## `pecot-theme.json`\n')
    })
  })
})
