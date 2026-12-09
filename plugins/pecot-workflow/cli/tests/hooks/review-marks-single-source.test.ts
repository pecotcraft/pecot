/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはリポ内の固定のパスのみ */
// 視点の印の集合が、review-findings テンプレ・w-plan-reviewer.md・w-review とその視点の参照で一致することの固定。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { projectRoot } from './_helpers/paths.js'
import { compareStrings } from '../parity/baseline.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

const SOURCES: readonly string[] = [
  'plugins/pecot-workflow/cli/templates/comment/review-findings.md',
  'plugins/pecot-workflow/agents/w-plan-reviewer.md',
  'plugins/pecot-workflow/skills/w-review/SKILL.md',
  'plugins/pecot-workflow/skills/w-review/references/review-viewpoints.md',
]
const EXPECTED = '[cuj] [tech]'

// バッククォートで囲んだ `[小文字]` の印を、重複を除いて並べる。
function marksOf(text: string): string {
  const marks = new Set(Array.from(text.matchAll(/`(\[[a-z]+\])`/gu), match => match[1] ?? ''))
  return [...marks].toSorted(compareStrings).join(' ')
}

describe('視点の印', () => {
  it('配布物の全箇所で、印の集合が一致する', async () => {
    await explains('視点の印のテストです。印を複製した配布物のすべてのファイルを読んだ場合に、印の集合が期待する集合と一致することを確認します。')
    const sources = givenStepSync('印を複製した配布物のファイルが 4 つある', () => SOURCES)
    const found = whenStepSync('配布物の印を読む', () => {
      const marks = new Map<string, string>()
      for (const relative of sources) {
        const file = path.join(projectRoot, relative)
        expect(existsSync(file), `印の複製先が移動している: ${relative}`).toBe(true)
        marks.set(relative, marksOf(readFileSync(file, 'utf8')))
      }
      return marks
    })
    thenStepSync('どの配布物でも印の集合が期待と一致する', () => {
      const joined = [...found].map(([relative, marks]) => `${relative}: ${marks}`).join('\n')
      for (const marks of found.values()) expect(marks, `視点の印が一致していない:\n${joined}`).toBe(EXPECTED)
    })
  })

  it.for([
    'plugins/pecot-workflow/agents/w-plan-reviewer.md',
    'plugins/pecot-workflow/skills/w-review/references/review-viewpoints.md',
  ])('%s の視点の節の見出しは、印の集合と一致する', async (relative) => {
    await explains(`視点の印のテストです。\`${relative}\` を読んだ場合に、視点の節の見出しが印の集合と一致することを確認します。`)
    const file = givenStepSync('視点の節を持つファイルのパスがある', () => path.join(projectRoot, relative))
    const headings = whenStepSync('視点の節の見出しを読む', () => {
      const text = readFileSync(file, 'utf8')
      return Array.from(text.matchAll(/^## (\[[a-z]+\]) /gmu), match => match[1] ?? '')
    })
    thenStepSync('見出しが印の集合と一致する', () => {
      expect(headings.toSorted(compareStrings).join(' ')).toBe(EXPECTED)
    })
  })
})
