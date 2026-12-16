// 配布するテンプレートの一式と、冒頭のコメントの「例:」が投稿のときの検証に合格するかを確かめる。
// frontmatter のキーは、書き込む公式のツールの引数の名前と合うかを確かめる。

import { globSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  extractSectionsFromTemplate,
  validateBodyStyle,
  validateHeadingSummaries,
  validateSections,
} from '@pecot/workflow-core/domain/sections.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { compareStrings } from '../parity/baseline.js'
import { pluginRoot, readPluginFile } from './_helpers/documents.js'

const TEMPLATES = ['issue', 'comment', 'pr']
  .flatMap(kind => globSync(`cli/templates/${kind}/*.md`, { cwd: pluginRoot }))
  .toSorted(compareStrings)

function comment(template: string): string {
  const match = /<!--\n([\s\S]*?)\n-->/u.exec(readPluginFile(template))
  if (match?.[1] === undefined) throw new Error(`${template}: 冒頭コメントがありません`)
  return match[1]
}

/**
冒頭のコメントの「例:」より後ろの本文
*/
function example(template: string): string {
  const text = comment(template)
  const at = text.indexOf('\n例:\n')
  if (at === -1) throw new Error(`${template}: 「例:」がありません`)
  return text.slice(at + '\n例:\n'.length)
}

describe('テンプレートの一式', () => {
  it('issue 5 種・comment 5 種・pr 1 種の 11 本がそろっている', async () => {
    await explains('配布するテンプレートの一覧のテストです。`cli/templates` の `issue`・`comment`・`pr` の Markdown が合わせて 11 本存在することを確認します。')
    const templates = givenStepSync('テンプレートの一覧がある', () => TEMPLATES)
    const count = whenStepSync('一覧の本数を数える', () => templates.length)
    thenStepSync('テンプレートが 11 本ある', () => {
      expect(count).toBe(11)
    })
  })
})

describe.each(TEMPLATES)('%s', (template) => {
  it('「例:」の本文が、そのテンプレートで投稿したときの検証を通る', async () => {
    await explains(`テンプレート \`${template}\` の「例:」のテストです。例の本文が、そのテンプレートで投稿するときの節・見出しのサマリ・書式の検証を通ることを確認します。`)
    const file = givenStepSync('確かめるテンプレートのパスがある', () => template)
    const result = whenStepSync('「例:」の本文を、節・見出しのサマリ・書式で検証する', () => {
      const text = example(file)
      const sections = extractSectionsFromTemplate(readPluginFile(file))
      return {
        sections: validateSections(text, sections),
        headingSummaries: validateHeadingSummaries(text, sections),
        bodyStyle: validateBodyStyle(text),
      }
    })
    thenStepSync('節・見出しのサマリ・書式の検証を通る', () => {
      expect(result.sections).toEqual([])
      expect(result.headingSummaries).toEqual([])
      expect(result.bodyStyle).toEqual([])
    })
  })
})

describe.each(['cli/templates/issue/task.md', 'cli/templates/issue/bug.md'])('%s のフロントマター', (template) => {
  it('blocked_by と project_fields を持ち、status と order を持たない（番号は題に、列は project_fields に書く）', async () => {
    await explains(`\`${template}\` のフロントマターのテストです。\`blocked_by\` と \`project_fields\` が含まれ、\`status\` と \`order\` が含まれないことを確認します。`)
    const file = givenStepSync('確かめるテンプレートのパスがある', () => template)
    const frontmatterKeys = whenStepSync('フロントマターのキーを読む', () => (readPluginFile(file).split('---\n', 2)[1] ?? '').split('\n').map(line => line.split(':', 1)[0]))
    thenStepSync('blocked_by と project_fields があり、status と order が無い', () => {
      expect(frontmatterKeys).toContain('blocked_by')
      expect(frontmatterKeys).toContain('project_fields')
      expect(frontmatterKeys).not.toContain('status')
      expect(frontmatterKeys).not.toContain('order')
    })
  })
})
