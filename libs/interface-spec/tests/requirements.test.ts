import { describe, expect, it } from 'vitest'
import { buildRequirements } from '../src/domain/requirements.js'
import type { DocumentLike, FeatureFile } from '../src/domain/requirements.js'
import { explains } from '../src/vitest/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'

function tag(name: string, line: number): { name: string, location: { line: number } } {
  return { name, location: { line } }
}

function document(ruleTags: readonly string[], scenarioName = 'シナリオ'): DocumentLike {
  return {
    feature: {
      name: '機能',
      tags: [],
      children: [{
        rule: {
          name: 'Rule',
          tags: ruleTags.map((name, index) => tag(name, 3 + index)),
          children: [{ scenario: { name: scenarioName, tags: [tag('@component', 5)] } }, {}],
        },
      }, {}],
    },
  }
}

function file(filePath: string, ruleTags: readonly string[]): FeatureFile {
  return { path: filePath, owner: 'owner', document: document(ruleTags) }
}

describe('buildRequirements', () => {
  it('libs/ の Rule と識別子が重なると、その Rule は返さずに重複を報告する', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。plugins/ の Rule と libs/ の Rule に同じ識別子がある場合に、返す要件は plugins/ の 1 件だけで、重複は 2 つの場所を含む 1 件になることを確認します。')
    const files = givenStepSync('plugins/ と libs/ の Rule に同じ識別子がある', () => [
      file('plugins/a/tests/features/a.feature', ['@req-009']),
      file('libs/b/tests/features/b.feature', ['@req-009']),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files))
    thenStepSync('plugins/ の要件 1 件と、2 つの場所を含む重複 1 件を返す', () => {
      expect({ ids: result.requirements.map(item => item.file), problems: result.problems }).toEqual({
        ids: ['plugins/a/tests/features/a.feature'],
        problems: ['libs/b/tests/features/b.feature:3: requirement id \'@req-009\' is also used at plugins/a/tests/features/a.feature:3'],
      })
    })
  })

  it('形の違うタグと、Feature の無い文書は、要件にしない', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。`@req-7` のような形の違うタグだけの Rule と、Feature の無い文書から、要件を作らないことを確認します。')
    const files = givenStepSync('形の違うタグだけの Rule と、Feature の無い文書がある', () => [
      file('plugins/a/tests/features/a.feature', ['@req-7', '@component']),
      { path: 'plugins/a/tests/features/empty.feature', owner: 'owner', document: {} },
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files))
    thenStepSync('要件と重複のどちらも返さない', () => {
      expect(result).toEqual({ requirements: [], problems: [] })
    })
  })

  it('Scenario のテストレベルが無いと、空の文字列を返す', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Scenario・Rule・Feature のどれにもテストレベルのタグを付けない場合に、`level` が空の文字列になることを確認します。')
    const files = givenStepSync('テストレベルのタグの無い Scenario がある', () => [{
      path: 'actions/tests/features/a.feature',
      owner: 'pecot-actions',
      document: { feature: { name: '機能', tags: [], children: [{ rule: { name: 'Rule', tags: [tag('@req-001', 2)], children: [{ scenario: { name: 'S', tags: [] } }] } }] } },
    }])
    const result = whenStepSync('要件を集める', () => buildRequirements(files))
    thenStepSync('level が空の文字列で、eval が偽になる', () => {
      expect(result.requirements.map(item => item.scenarios)).toEqual([[{ name: 'S', level: '', eval: false }]])
    })
  })
})
