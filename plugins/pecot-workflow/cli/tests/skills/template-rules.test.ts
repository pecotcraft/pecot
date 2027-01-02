/**
@module-tag component
*/
// 配布するテンプレートの一式がそろっているかを確かめる。
// frontmatter のキーは、書き込む公式のツールの引数の名前と合うかを確かめる。

import { globSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { compareStrings } from '../parity/baseline.js'
import { pluginRoot, readPluginFile } from './_helpers/documents.js'

testFeature('PW-MCP-PECOT_TEMPLATE')

const TEMPLATES = ['issue', 'comment', 'pr']
  .flatMap(kind => globSync(`cli/templates/${kind}/*.md`, { cwd: pluginRoot }))
  .toSorted(compareStrings)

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
