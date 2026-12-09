/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはリポ内の固定のパスのみ */
// CUJ の定義段落が、plan テンプレ・CUJ の流し方の参照・w-plan-reviewer.md の 3 箇所で一致することの固定。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { projectRoot } from './_helpers/paths.js'

const SOURCES: readonly string[] = [
  'plugins/pecot-workflow/cli/templates/comment/plan.md',
  'plugins/pecot-workflow/skills/w-help/references/cuj-run.md',
  'plugins/pecot-workflow/agents/w-plan-reviewer.md',
]

// `CUJ = ` で始まる行から、次の空行の手前までを 1 段落として返す。
function extractDefinition(file: string): string {
  const lines = readFileSync(file, 'utf8').split('\n')
  const start = lines.findIndex(line => line.startsWith('CUJ = '))
  if (start === -1) throw new Error(`\`CUJ = \` で始まる定義段落が見つからない: ${file}`)
  const rest = lines.slice(start)
  const blank = rest.findIndex(line => line.trim() === '')
  return (blank === -1 ? rest : rest.slice(0, blank)).join('\n')
}

describe('CUJ の定義段落', () => {
  it('配布物の 3 箇所で一致する', async () => {
    await explains('CUJ の定義段落のテストです。plan のテンプレート・CUJ の流し方の参照・`w-plan-reviewer.md` の 3 箇所で、`CUJ = ` で始まる定義段落が差異なく一致することを確認します。')
    const sources = givenStepSync('定義段落の複製先が 3 箇所ある', () => SOURCES)
    const definitions = whenStepSync('3 箇所の定義段落を読む', () => {
      const found = new Map<string, string>()
      for (const relative of sources) {
        const file = path.join(projectRoot, relative)
        expect(existsSync(file), `定義の複製先が移動している: ${relative}`).toBe(true)
        found.set(relative, extractDefinition(file))
      }
      return found
    })
    thenStepSync('3 箇所の定義段落が一致している', () => {
      const joined = [...definitions].map(([relative, text]) => `--- ${relative} ---\n${text}`).join('\n')
      expect(new Set(definitions.values()).size, `CUJ 定義段落が 3 箇所で一致していない:\n${joined}`).toBe(1)
    })
  })

  it.each(SOURCES)('%s の定義段落は、「流す先」の決まりを含む', async (relative) => {
    await explains(`CUJ の定義段落のテストです。\`${relative}\` の定義段落が、「流す先」の決まりと、外へ書き込むことの定義を含むことを確認します。`)
    const file = givenStepSync('定義段落を含むファイルのパスがある', () => path.join(projectRoot, relative))
    const definition = whenStepSync('ファイルの定義段落を読む', () => extractDefinition(file))
    thenStepSync('定義段落が「流す先」の決まりを含む', () => {
      expect(definition).toContain('CUJ ごとに「流す先」を書く。')
      expect(definition).toContain('外へ書き込むとは、')
    })
  })
})
