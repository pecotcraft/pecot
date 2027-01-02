/**
@module-tag component
*/
import { globSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import config from '../vitest.config.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tools/living-docs/src/vitest/step.js'
import { explains } from './helpers/explains.js'
import { testFeature } from './helpers/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

// vitest 5 は coverage.include が 1 ファイルにも当たらないと、閾値を確認せずに成功する。
// include の各 glob が 1 ファイル以上に当たることを固定し、閾値の確認が空振りする状態を防ぐ。
describe('coverage.include', () => {
  const include = config.test?.coverage?.include ?? []

  it('coverage.include に glob が 1 つ以上含まれている', async () => {
    await explains('vitest の `coverage.include` の設定のテストです。`include` に glob が 1 つ以上含まれていることを確認します。')
    const patterns = givenStepSync('vitest の設定に coverage.include がある', () => include)
    const count = whenStepSync('glob の数を数える', () => patterns.length)
    thenStepSync('glob が 1 つ以上ある', () => {
      expect(count).toBeGreaterThan(0)
    })
  })

  it.each(include)('coverage.include の %s は、実在するファイルに一致する', async (pattern) => {
    await explains(`vitest の \`coverage.include\` の設定のテストです。glob \`${pattern}\` が、1 つ以上の実在するファイルに一致することを確認します。`)
    const target = givenStepSync('coverage.include の glob がある', () => pattern)
    const matches = whenStepSync('glob を展開して、一致するファイルを取得する', () => globSync(target, { cwd: root, exclude: name => name === 'node_modules' || name === 'dist' }))
    thenStepSync('一致するファイルが 1 つ以上ある', () => {
      expect(matches.length).toBeGreaterThan(0)
    })
  })
})
