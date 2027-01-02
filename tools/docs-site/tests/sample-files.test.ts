/**
@module-tag component
*/
// 書き出しの見本が、書き出し済みの形式（generatedFileSchema）に合う。
// 見本は pecot-workflow の cli のテストが読む。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { generatedFileSchema } from '../src/domain/schema.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const samples = ['node-sample.json']
const directory = path.resolve(import.meta.dirname, '../../../plugins/pecot-workflow/cli/tests/interface-export')

describe('generatedFileSchema', () => {
  it.each(samples)('書き出しの見本 %s を generatedFileSchema で解析すると、成功する', async (name) => {
    await explains(`書き出しの見本が、書き出し済みの形式を表す \`generatedFileSchema\` に合うことのテストです。\`${name}\` を解析した場合に、成功することを確認します。`)
    const data: unknown = givenStepSync<unknown>('書き出しの見本のファイルを読み込む', () => JSON.parse(readFileSync(path.join(directory, name), 'utf8')))
    const result = whenStepSync('見本を書き出し済みの形式で解析する', () => generatedFileSchema.safeParse(data))
    thenStepSync('解析に成功する', () => {
      expect(result.success).toBe(true)
    })
  })
})
