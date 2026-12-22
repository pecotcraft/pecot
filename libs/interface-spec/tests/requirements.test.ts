import { describe, expect, it } from 'vitest'
import { buildRequirements } from '../src/domain/requirements.js'
import type { DocumentLike, FeatureFile, Subject } from '../src/domain/requirements.js'
import { explains } from '../src/vitest/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'

const SUBJECTS: readonly Subject[] = [
  { kind: 'product', product: 'pecot-tools', name: 'pecot-tools', label: 'product' },
  { kind: 'item', product: 'pecot-tools', name: 'aws_s3_ls', label: 'MCP tool' },
]

function tag(name: string, line: number): { name: string, location: { line: number } } {
  return { name, location: { line } }
}

function document(feature: string, ruleTags: readonly string[]): DocumentLike {
  const scenarios = [{ scenario: { name: 'シナリオ', tags: [tag('@component', 6)] } }, {}]
  return {
    feature: {
      name: feature,
      tags: [],
      children: [{ rule: { name: 'Rule', location: { line: 4 }, tags: ruleTags.map((name, index) => tag(name, 3 + index)), children: scenarios } }, {}],
    },
  }
}

function file(filePath: string, ruleTags: readonly string[], feature = 'aws_s3_ls'): FeatureFile {
  return { path: filePath, document: document(feature, ruleTags) }
}

describe('buildRequirements', () => {
  it('libs/ の Rule と識別子が重なると、その Rule は返さずに重複を報告する', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。plugins/ の Rule と libs/ の Rule に同じ識別子がある場合に、返す要件は plugins/ の 1 件だけで、重複は 2 つの場所を含む 1 件になることを確認します。')
    const files = givenStepSync('plugins/ と libs/ の Rule に同じ識別子がある', () => [
      file('plugins/a/tests/features/a.feature', ['@req-a-009']),
      file('libs/b/tests/features/b.feature', ['@req-a-009']),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('plugins/ の要件 1 件と、2 つの場所を含む重複 1 件を返す', () => {
      expect({ files: result.requirements.map(item => item.file), problems: result.problems }).toEqual({
        files: ['plugins/a/tests/features/a.feature'],
        problems: ['libs/b/tests/features/b.feature:3: requirement id \'@req-a-009\' is also used at plugins/a/tests/features/a.feature:3'],
      })
    })
  })

  it('形の違うタグと、Feature の無い文書は、要件にしない', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。`@req-7` のような形の違うタグだけの Rule と、Feature の無い文書から、要件を作らないことを確認します。')
    const files = givenStepSync('形の違うタグだけの Rule と、Feature の無い文書がある', () => [
      file('plugins/a/tests/features/a.feature', ['@req-7', '@component']),
      { path: 'plugins/a/tests/features/empty.feature', document: {} },
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件と問題のどちらも返さない', () => {
      expect(result).toEqual({ requirements: [], problems: [] })
    })
  })

  it('libs/ の Rule は、Feature の名前がどの主題にも当たらなくても問題にしない', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。サイトに載らない libs/ の Rule では、Feature の名前が主題に当たらなくても、要件と問題のどちらも返さないことを確認します。')
    const files = givenStepSync('Feature の名前が主題に当たらない libs/ の Rule がある', () => [
      file('libs/b/tests/features/b.feature', ['@req-a-010'], '文字の規則'),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件と問題のどちらも返さない', () => {
      expect(result).toEqual({ requirements: [], problems: [] })
    })
  })

  it('Feature の名前が当たった主題を、製品と主題の名前とともに要件に持たせる', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が MCP のツールの名前に当たる場合に、要件の主題が、その製品と名前の `item` になることを確認します。')
    const files = givenStepSync('Feature の名前が aws_s3_ls の plugins/ の Rule がある', () => [
      file('plugins/pecot-tools/tests/features/s3.feature', ['@req-a-001']),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件の主題が pecot-tools の aws_s3_ls になる', () => {
      expect(result.requirements.map(item => ({ line: item.line, subject: item.subject }))).toEqual([
        { line: 4, subject: { kind: 'item', product: 'pecot-tools', name: 'aws_s3_ls' } },
      ])
    })
  })

  it('Feature の名前がどの主題にも当たらないと、要件にせず、場所と名前を示す問題を返す', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。plugins/ の Rule の Feature の名前が主題に当たらない場合、Rule の行の場所と Feature の名前を含む問題を 1 件返すことを確認します。')
    const files = givenStepSync('Feature の名前が主題に当たらない plugins/ の Rule がある', () => [
      file('plugins/pecot-visual/tests/features/a.feature', ['@req-a-003'], 'スライドの変換'),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件を返さず、場所と Feature の名前を含む問題を返す', () => {
      expect(result).toEqual({
        requirements: [],
        problems: [
          'plugins/pecot-visual/tests/features/a.feature:4: '
          + 'Feature \'スライドの変換\' of requirement \'@req-a-003\' names no product, MCP tool, Action or skill',
        ],
      })
    })
  })

  it('Feature の名前が 2 つの主題に当たると、要件にせず、2 つの主題を示す問題を返す', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が MCP のツールとスキルの両方に当たる場合に、2 つの主題を並べた問題を 1 件返すことを確認します。')
    const subjects = givenStepSync('同じ名前の MCP のツールとスキルがある', (): Subject[] => [
      { kind: 'item', product: 'pecot-workflow', name: 'board_check', label: 'MCP tool' },
      { kind: 'skill', product: 'pecot-workflow', name: 'board_check', label: 'skill' },
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements([file('plugins/pecot-workflow/tests/features/b.feature', ['@req-a-001'], 'board_check')], subjects))
    thenStepSync('要件を返さず、2 つの主題を並べた問題を返す', () => {
      expect(result).toEqual({
        requirements: [],
        problems: ['plugins/pecot-workflow/tests/features/b.feature:4: Feature \'board_check\' of requirement \'@req-a-001\' names 2 subjects: MCP tool \'board_check\' of pecot-workflow, skill \'board_check\' of pecot-workflow'],
      })
    })
  })

  it('シナリオのテストレベルと eval は、Feature と Rule のタグを受け継ぐ', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature に `@system`、Rule に `@eval` があり、Scenario にタグが無い場合に、そのシナリオのテストレベルが `system`、eval が真になることを確認します。')
    const files = givenStepSync('Feature に @system、Rule に @eval があり、Scenario にタグが無い', (): FeatureFile[] => [{
      path: 'plugins/pecot-tools/tests/features/s.feature',
      document: {
        feature: {
          name: 'pecot-tools',
          tags: [tag('@system', 1)],
          children: [{ rule: { name: 'Rule', location: { line: 4 }, tags: [tag('@req-a-005', 3), tag('@eval', 3)], children: [{ scenario: { name: 'S', tags: [] } }] } }],
        },
      },
    }])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('シナリオのテストレベルが system、eval が真になる', () => {
      expect(result.requirements.map(item => item.scenarios)).toEqual([[{ name: 'S', level: 'system', eval: true }]])
    })
  })

  it('テストレベルのタグがどこにも無いシナリオは、テストレベルを空の文字列にする', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Scenario・Rule・Feature のどれにもテストレベルのタグが無い場合に、テストレベルが空の文字列、eval が偽になることを確認します。')
    const files = givenStepSync('テストレベルのタグの無いシナリオがある', (): FeatureFile[] => [{
      path: 'libs/actions/tests/features/a.feature',
      document: { feature: { name: 'pecot-tools', tags: [], children: [{ rule: { name: 'Rule', location: { line: 2 }, tags: [tag('@req-a-001', 1)], children: [{ scenario: { name: 'S', tags: [] } }] } }] } },
    }])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('テストレベルが空の文字列で、eval が偽になる', () => {
      expect(result.requirements.map(item => item.scenarios)).toEqual([[{ name: 'S', level: '', eval: false }]])
    })
  })
})
