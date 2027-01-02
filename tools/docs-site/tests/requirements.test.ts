/**
@module-tag component
*/
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { buildRequirements, NON_FUNCTIONAL_FEATURES } from '../src/domain/requirements.js'
import type { DocumentLike, FeatureFile, Subject } from '../src/domain/requirements.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const SUBJECTS: readonly Subject[] = [
  { kind: 'product', product: 'pecot-tools', name: 'pecot-tools', label: 'product', root: 'plugins/pecot-tools' },
  { kind: 'product', product: 'pecot-actions', name: 'pecot-actions', label: 'product', root: 'packages/pecot-actions' },
  { kind: 'item', product: 'pecot-tools', name: 'aws_s3_ls', label: 'MCP tool' },
  { kind: 'project', product: 'libs-parent', name: 'libs-parent', label: 'project', root: 'libs' },
  { kind: 'project', product: 'text-rules', name: 'text-rules', label: 'project', root: 'libs/text-rules' },
]

function tag(name: string, line: number): { name: string, location: { line: number } } {
  return { name, location: { line } }
}

function document(feature: string, ruleTags: readonly string[], description = ''): DocumentLike {
  const scenarios = [{ scenario: { name: 'シナリオ', tags: [tag('@component', 6)] } }, {}]
  return {
    feature: {
      name: feature,
      description,
      tags: [],
      children: [{ rule: { name: 'Rule', location: { line: 4 }, tags: ruleTags.map((name, index) => tag(name, 3 + index)), children: scenarios } }, {}],
    },
  }
}

function file(filePath: string, ruleTags: readonly string[], feature = 'aws_s3_ls'): FeatureFile {
  return { path: filePath, document: document(feature, ruleTags) }
}

describe('buildRequirements', () => {
  it('2 つの project の Rule の識別子が重なると、2 つの場所を含む重複を 1 件報告する', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。製品の Rule と、製品でない project の Rule に同じ識別子がある場合に、2 つの場所を含む重複を 1 件報告することを確認します。')
    const files = givenStepSync('plugins/pecot-tools/ と libs/text-rules/ の Rule に同じ識別子がある', () => [
      file('plugins/pecot-tools/features/a.feature', ['@req-a-009']),
      file('libs/text-rules/features/b.feature', ['@req-a-009']),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('2 つの場所を含む重複を 1 件報告する', () => {
      expect(result.problems).toEqual(['libs/text-rules/features/b.feature:3: requirement id \'@req-a-009\' is also used at plugins/pecot-tools/features/a.feature:3'])
    })
  })

  it('Feature の説明文を、字下げを除いた段落にして、ページの主題とともに返す', async () => {
    await explains('`.feature` から要件と説明文を集める `buildRequirements` のテストです。説明文のある Feature だけを、段落の間に空行を 1 つ置いた文字列で返すことを確認します。Rule の無い Feature も対象になり、製品の Feature のうち、サイトにページの無い名前のものは対象になりません。')
    const files = givenStepSync('2 段落の説明文がある Feature と、説明文の無い Feature と、製品にある主題の名前でない Feature がある', (): FeatureFile[] => [
      { path: 'plugins/pecot-tools/features/aws_s3_ls.feature', document: document('aws_s3_ls', [], '  一覧を取得します。\n  調査で使用します。\n\n\n  Runs once.\n  Then stops.') },
      { path: 'plugins/pecot-tools/features/pecot-tools.feature', document: document('pecot-tools', []) },
      { path: 'plugins/pecot-tools/features/a.feature', document: document('例外処理', [], '  規則です。') },
    ])
    const result = whenStepSync('要件と説明文を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('aws_s3_ls の説明文だけを返す', () => {
      expect(result.features).toEqual([{
        name: 'aws_s3_ls',
        description: '一覧を取得します。調査で使用します。\n\nRuns once. Then stops.',
        subject: { kind: 'item', product: 'pecot-tools', name: 'aws_s3_ls' },
      }])
    })
  })

  it('製品でない project の Feature の説明文は、Feature の名前を付けて、その project の主題とともに返す', async () => {
    await explains('`.feature` から要件と説明文を集める `buildRequirements` のテストです。Feature の名前がページの名前と異なっても、project のページの見出しの下に表示できるように、説明文を返すことを確認します。')
    const files = givenStepSync('libs/text-rules/ の Feature に、関数名と説明の 2 段落の説明文がある', (): FeatureFile[] => [
      { path: 'libs/text-rules/features/a.feature', document: document('Lint Japanese text', [], '  `lintText()`\n\n  文を検査します。') },
    ])
    const result = whenStepSync('要件と説明文を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('project の主題に Feature の名前を付けて、説明文を返す', () => {
      expect(result.features).toEqual([{
        name: 'Lint Japanese text',
        description: '`lintText()`\n\n文を検査します。',
        subject: { kind: 'project', product: 'text-rules', name: 'Lint Japanese text' },
      }])
    })
  })

  it('形の違うタグと、Feature の無い文書は、要件にしない', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。`@req-7` のような形の違うタグだけの Rule と、Feature の無い文書から、要件を作らないことを確認します。')
    const files = givenStepSync('形の違うタグだけの Rule と、Feature の無い文書がある', () => [
      file('plugins/a/features/a.feature', ['@req-7', '@component']),
      { path: 'plugins/a/features/empty.feature', document: {} },
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件と問題のどちらも返さない', () => {
      expect(result).toEqual({ requirements: [], features: [], problems: [] })
    })
  })

  it('開発ツールの要件の識別子は、省略せずに要件の ID にする', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。開発ツールの要件の識別子を ID にし、シナリオの識別子と同じ形のタグだけの Rule は要件にしないことを確認します。')
    const files = givenStepSync('開発ツールの要件の識別子と、シナリオの識別子の形のタグがある', () => [
      file('libs/text-rules/features/a.feature', ['@DOCS_SITE-SCREEN-DOCS_SITE-001'], '文字の規則'),
      file('libs/text-rules/features/b.feature', ['@DOCS_SITE-SCREEN-DOCS_SITE-001-001'], '文字の規則'),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件の識別子だけを ID にする', () => {
      expect(result.requirements.map(({ id }) => id)).toEqual(['DOCS_SITE-SCREEN-DOCS_SITE-001'])
    })
  })

  it('製品でない project の要件は、その project の主題にし、Feature の名前を残す', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が project の名前と同じかどうかによらず、`.feature` に最も近い project が要件の主題になることを確認します。')
    const files = givenStepSync('libs/text-rules/ に、Feature の名前が違う 2 つの Rule がある', () => [
      file('libs/text-rules/features/a.feature', ['@req-a-010'], '文字の規則'),
      file('libs/text-rules/features/b.feature', ['@req-b-010'], 'text-rules'),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('2 件とも主題が text-rules の project になり、問題を返さない', () => {
      const subject = { kind: 'project', product: 'text-rules', name: 'text-rules' }
      expect({ found: result.requirements.map(item => ({ feature: item.feature, subject: item.subject })), problems: result.problems }).toEqual({
        found: [{ feature: '文字の規則', subject }, { feature: 'text-rules', subject }],
        problems: [],
      })
    })
  })

  it('project の名前と同じ Feature が別の製品にあると、`.feature` を配置した製品の主題にする', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。製品の `.feature` の Feature の名前が、製品でない project の名前と同じ場合に、要件の主題が `.feature` を配置した製品になることを確認します。')
    const files = givenStepSync('plugins/pecot-tools/ に、Feature の名前が text-rules の Rule がある', () => [
      file('plugins/pecot-tools/features/a.feature', ['@req-a-011'], 'text-rules'),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('主題が pecot-tools の製品になる', () => {
      expect(result.requirements.map(item => item.subject)).toEqual([{ kind: 'product', product: 'pecot-tools', name: 'pecot-tools' }])
    })
  })

  it('Feature の名前が当たった主題を、製品と主題の名前とともに要件に持たせる', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が MCP のツールの名前に当たる場合に、要件の主題が、その製品と名前の `item` になることを確認します。')
    const files = givenStepSync('Feature の名前が aws_s3_ls の plugins/ の Rule がある', () => [
      file('plugins/pecot-tools/features/s3.feature', ['@req-a-001']),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件の主題が pecot-tools の aws_s3_ls になる', () => {
      expect(result.requirements.map(item => ({ line: item.line, subject: item.subject }))).toEqual([
        { line: 4, subject: { kind: 'item', product: 'pecot-tools', name: 'aws_s3_ls' } },
      ])
    })
  })

  it('主題の名前でない Feature の要件は、`.feature` を配置した製品の主題にし、Feature の名前を残す', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が、製品・MCP のツール・Action・スキル・ワークフローのどの名前でもない場合を扱います。要件の主題が `.feature` を配置した製品になり、Feature の名前が要件に残ることを確認します。`plugins/pecot-tools/` と `packages/pecot-actions/` の 2 つの置き場で確認します。')
    const files = givenStepSync('主題の名前でない Feature の Rule が、plugins/pecot-tools/ と packages/pecot-actions/ にある', () => [
      file('plugins/pecot-tools/features/a.feature', ['@req-a-003'], '例外処理'),
      file('packages/pecot-actions/features/b.feature', ['@req-b-001'], '処理タイミング'),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('主題が pecot-tools と pecot-actions の製品になり、問題を返さない', () => {
      expect({ found: result.requirements.map(item => ({ feature: item.feature, subject: item.subject })), problems: result.problems }).toEqual({
        found: [
          { feature: '例外処理', subject: { kind: 'product', product: 'pecot-tools', name: 'pecot-tools' } },
          { feature: '処理タイミング', subject: { kind: 'product', product: 'pecot-actions', name: 'pecot-actions' } },
        ],
        problems: [],
      })
    })
  })

  it('主題の名前でない Feature の `.feature` がどの製品にも無いと、要件にせず、場所と名前を示す問題を返す', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が主題の名前でなく、`.feature` の場所がどの製品のディレクトリでもない場合に、Rule の行の場所と Feature の名前を含む問題を 1 件返すことを確認します。')
    const files = givenStepSync('主題の名前でない Feature の Rule が、製品でない plugins/pecot-visual/ にある', () => [
      file('plugins/pecot-visual/features/a.feature', ['@req-a-003'], 'スライドの変換'),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('要件を返さず、場所と Feature の名前を含む問題を返す', () => {
      expect(result).toEqual({
        requirements: [],
        features: [],
        problems: [
          'plugins/pecot-visual/features/a.feature:4: '
          + 'Feature \'スライドの変換\' of requirement \'@req-a-003\' '
          + 'names no product, MCP tool, Action, skill or workflow, and the file is in no product',
        ],
      })
    })
  })

  it('Feature の名前が 2 つの主題に当たると、要件にせず、2 つの主題を示す問題を返す', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が MCP のツールとスキルの両方に当たる場合に、2 つの主題を並べた問題を 1 件返すことを確認します。')
    const subjects = givenStepSync('同じ名前の MCP のツールとスキルがある', (): Subject[] => [
      { kind: 'item', product: 'pecot-workflow', name: 'issue_check', label: 'MCP tool' },
      { kind: 'skill', product: 'pecot-workflow', name: 'issue_check', label: 'skill' },
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements([file('plugins/pecot-workflow/features/b.feature', ['@req-a-001'], 'issue_check')], subjects))
    thenStepSync('要件を返さず、2 つの主題を並べた問題を返す', () => {
      expect(result).toEqual({
        requirements: [],
        features: [],
        problems: ['plugins/pecot-workflow/features/b.feature:4: Feature \'issue_check\' of requirement \'@req-a-001\' names 2 subjects: MCP tool \'issue_check\' of pecot-workflow, skill \'issue_check\' of pecot-workflow'],
      })
    })
  })

  it('シナリオのテストレベルと eval は、Feature と Rule のタグを受け継ぐ', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature に `@system`、Rule に `@eval` があり、Scenario にタグが無い場合に、そのシナリオのテストレベルが `system`、eval が真になることを確認します。')
    const files = givenStepSync('Feature に @system、Rule に @eval があり、Scenario にタグが無い', (): FeatureFile[] => [{
      path: 'plugins/pecot-tools/features/s.feature',
      document: {
        feature: {
          name: 'pecot-tools',
          description: '',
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
      path: 'packages/pecot-actions/features/a.feature',
      document: { feature: { name: 'pecot-tools', description: '', tags: [], children: [{ rule: { name: 'Rule', location: { line: 2 }, tags: [tag('@req-a-001', 1)], children: [{ scenario: { name: 'S', tags: [] } }] } }] } },
    }])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('テストレベルが空の文字列で、eval が偽になる', () => {
      expect(result.requirements.map(item => item.scenarios)).toEqual([[{ name: 'S', level: '', eval: false }]])
    })
  })

  it('Feature の名前が非機能要件の項目の要件だけを、非機能要件にする', async () => {
    await explains('`.feature` の Rule から要件を集める `buildRequirements` のテストです。Feature の名前が非機能要件の項目（性能）、共通ルール、ツールの名前の 3 つの場合に、性能の要件だけが非機能要件になることを確認します。')
    const files = givenStepSync('Feature の名前が 性能・共通ルール・aws_s3_ls の Rule がある', () => [
      file('plugins/pecot-tools/features/a.feature', ['@req-a-001'], '性能'),
      file('plugins/pecot-tools/features/b.feature', ['@req-b-001'], '共通ルール'),
      file('plugins/pecot-tools/features/c.feature', ['@req-c-001']),
    ])
    const result = whenStepSync('要件を集める', () => buildRequirements(files, SUBJECTS))
    thenStepSync('性能の要件だけが non-functional になる', () => {
      expect(result.requirements.map(item => [item.feature, item.category])).toEqual([
        ['性能', 'non-functional'],
        ['共通ルール', 'functional'],
        ['aws_s3_ls', 'functional'],
      ])
    })
  })
})

describe('NON_FUNCTIONAL_FEATURES', () => {
  it('要件の項目の定義の非機能要件の一覧と同じ項目を持つ', async () => {
    await explains('非機能要件の項目の一覧 `NON_FUNCTIONAL_FEATURES` のテストです。w-active のスキルの `requirement-items.md` の「非機能要件」の表にある事項と、過不足なく一致することを確認します。')
    const definitions = givenStepSync('要件の項目の定義の文書がある', () => readFileSync(path.resolve(import.meta.dirname, '../../../plugins/pecot-workflow/skills/w-active/references/requirement-items.md'), 'utf8'))
    const items = whenStepSync('「非機能要件」の表の事項を読む', () => {
      const section = definitions.split('\n## 非機能要件\n', 2)[1]?.split('\n## ', 1)[0] ?? ''
      return section.split('\n').filter(line => line.startsWith('| `')).map(line => line.split('|', 3)[2]?.trim() ?? '')
    })
    thenStepSync('`NON_FUNCTIONAL_FEATURES` と同じ項目になる', () => {
      expect(new Set(items)).toEqual(NON_FUNCTIONAL_FEATURES)
    })
  })
})
