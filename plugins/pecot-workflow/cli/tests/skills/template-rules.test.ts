// 配布するテンプレートの形と、冒頭のコメントの「例:」を確かめる。
// MCP の resource が配る 11 本は、冒頭のコメントに「読者:」と本文の手本の「例:」を持つ。actions/ に移した review-stopped は、actions のテストが確かめる。
// 投稿時に弾く記法は、テンプレートに規則として書かない。
//
// 固定するもの
// 1. 見出しの横にサマリを書く形は issue と comment のテンプレート（task-implement を除く）。PR・task-implement は見出しの名前だけ
// 2. 各テンプレートの「例:」は、そのテンプレートで投稿したときの検証を通る
// 3. plan テンプレートは 3 つの h2 を持ち、Rules と Questions の書き方が雛形にある
// 4. PR テンプレートの Changes には、振る舞いの変化を書く
//
// 見出しの順（plan の 3 見出し）は src/infra/tests/template-store.test.ts が確かめる。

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

const PLAN_TEMPLATE = 'cli/templates/comment/plan.md'
const PR_CREATE_TEMPLATE = 'cli/templates/pr/create.md'

// 見出しの名前だけを使うテンプレート（全文を読む PR、tasks.md を写す task-implement）
const NAME_ONLY_TEMPLATES: ReadonlySet<string> = new Set([PR_CREATE_TEMPLATE, 'cli/templates/issue/task-implement.md', PLAN_TEMPLATE])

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

/**
冒頭のコメントの「書き方:」の本文。無ければ空
*/
function writingRules(template: string): string {
  return /^書き方:\n([\s\S]*?)(?=^フィールド:|^例:|(?![\s\S]))/mu.exec(comment(template))?.[1] ?? ''
}

function body(template: string): string {
  return readPluginFile(template).split('\n-->\n').slice(1).join('\n-->\n')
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
  it('冒頭のコメントに「読者:」と「例:」があり、例に見出しがある', async () => {
    await explains(`テンプレート \`${template}\` の冒頭のコメントのテストです。コメントが「読者: 」で始まり、「例:」の本文に見出しが含まれることを確認します。`)
    const file = givenStepSync('確かめるテンプレートのパスがある', () => template)
    const { head, sample } = whenStepSync('テンプレートの冒頭のコメントと、「例:」の本文を読む', () => ({ head: comment(file), sample: example(file) }))
    thenStepSync('「読者:」で始まり、例に見出しがある', () => {
      expect(head.startsWith('読者: ')).toBe(true)
      expect(sample).toMatch(/^#{2,3} /mu)
    })
  })

  it('PR・task-implement・plan 以外のテンプレートだけが、見出しの横にサマリ（名前 — サマリ）を書く', async () => {
    await explains(`テンプレート \`${template}\` の見出しの書き方のテストです。見出しの横にサマリを書く形を、PR・task-implement・plan 以外のテンプレートだけが使うことを確認します。`)
    const file = givenStepSync('確かめるテンプレートのパスがある', () => template)
    const hasSummary = whenStepSync('テンプレートの本文を読み、見出しの横のサマリを探す', () => /^#{2,3} .+ — /mu.test(body(file)))
    thenStepSync('サマリを書くのが、見出しの名前だけのテンプレート以外になっている', () => {
      expect(hasSummary).toBe(!NAME_ONLY_TEMPLATES.has(template))
    })
  })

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

describe('plan テンプレート', () => {
  it('本文の見出しは Story・Rules・Questions の 3 つの h2 で、Approach と Verification を持たない', async () => {
    await explains('plan テンプレートの本文の見出しのテストです。見出しが Example Mapping の Story・Rules・Questions の 3 つの h2 だけで、要約を持たずに並ぶことを確認します。')
    const text = givenStepSync('配布する comment/plan.md がある', () => body(PLAN_TEMPLATE))
    const headings = whenStepSync('本文の ## と ### の見出しを読む', () => text.split('\n').filter(line => /^#{2,3} /u.test(line)))
    thenStepSync('3 つの h2 が順に並ぶ', () => {
      expect(headings).toEqual(['## Story', '## Rules', '## Questions'])
    })
  })

  it('Rules の書き方に、番号付きの Rule の h3 と、テストレベルを添えたシナリオの h4、語に文を続ける Given・When・Then の決まりがある', async () => {
    await explains('plan テンプレートの「書き方」のテストです。Rule の見出しの番号、シナリオの見出しのテストレベル、語に文を続ける Given・When・Then の記載を確認します。パス・`Background`・And・`R1.` の形と、シナリオを eval で判定させる記述が無いことも確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const rules = whenStepSync('plan テンプレートの「書き方」を読む', () => writingRules(template))
    thenStepSync('Rules の書き方の記述がある', () => {
      expect(rules).toContain('Rule ごとに、`Rule 1.` の番号を付けた h3 を立てる')
      expect(rules).toContain('シナリオごとに、`Scenario:` で始まる h4 を立て、名前の後ろにテストレベルを `（システムテスト）` の形で書く。シナリオには番号を付けない')
      expect(rules).toContain('テストレベル（コンポーネントテスト・コンポーネント統合テスト・システム統合テスト・システムテスト）を 1 つ書く')
      expect(rules).not.toContain('eval')
      expect(rules).toContain('Given・When・Then の語を行の頭に置き、その後ろに文を続けた箇条書きで書く。条件や結果が複数あれば、同じ語で始まる行を 1 つずつ足す')
      expect(rules).not.toContain('Background')
      expect(rules).not.toContain('パス')
      expect(rules).not.toContain('**And**')
      expect(rules).not.toContain('`R1.`')
    })
  })

  it('Questions の書き方は、カードの問いと選ばれた案を番号付きの h3 にそのまま写させる', async () => {
    await explains('plan テンプレートの「書き方」のテストです。Questions に、決定のカードの問いと選ばれた案の名前と説明を、`Q1.` の番号付きの h3 にカードの文のまま写すと記載されていることを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const rules = whenStepSync('plan テンプレートの「書き方」を読む', () => writingRules(template))
    thenStepSync('Questions の書き方の記述がある', () => {
      expect(rules).toContain('Questions には、決定のカードで聞いて答えの出た質問を書く。質問ごとに `Q1.` の番号を付けた h3 を立てる')
      expect(rules).toContain('h3 の見出しにはカードの問いを、その下には選ばれた案の名前と説明を、カードの文のまま写す。理由や言い換えは足さない')
      expect(rules).not.toContain('採用しなかった案')
      expect(rules).not.toContain('前提')
      expect(rules).toContain('すべての質問に答えが出てから投稿する')
    })
  })

  it('利用者の判断が要る点は聞いて決めてから書かせ、「判断を仰ぐ点」を書く欄を持たない', async () => {
    await explains('plan テンプレートの「書き方」のテストです。利用者の判断が要る点は聞いて決めてから書くことが記載され、「判断を仰ぐ点」の欄が存在しないことを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const { rules, whole } = whenStepSync('plan テンプレートの「書き方」と全文を読む', () => ({ rules: writingRules(template), whole: readPluginFile(template) }))
    thenStepSync('聞いて決める記述があり、「判断を仰ぐ点」の欄が無い', () => {
      expect(rules).toContain('利用者の判断が要る点は、利用者に聞いて決めてから書く')
      expect(whole).not.toContain('判断を仰ぐ点')
    })
  })

  it('例のシステムテストのシナリオは、どれも When の文に利用者の操作を書き、Gherkin のコードブロックを使わない', async () => {
    await explains('plan テンプレートの「例:」のテストです。テストレベルがシステムテストのシナリオのすべてで、When の語の後ろの文が利用者の操作で始まり、例に Gherkin のコードブロックが無いことを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const text = whenStepSync('plan テンプレートの「例:」を読む', () => example(template))
    const examples = whenStepSync('例のシナリオの h4 のうち、テストレベルがシステムテストのものを集める', () => text.split(/^#### /mu).slice(1).filter(block => block.split('\n', 1)[0]?.endsWith('（システムテスト）') === true))
    thenStepSync('システムテストのシナリオがあり、どれも When の文が利用者の操作で始まり、Gherkin のコードブロックが無い', () => {
      expect(examples.length).toBeGreaterThan(0)
      for (const block of examples) {
        expect(block).toMatch(/^- \*\*When\*\* 利用者が /mu)
      }
      expect(text).not.toContain('```gherkin')
    })
  })
})

describe.each([
  'cli/templates/comment/plan.md',
  'cli/templates/pr/create.md',
  'skills/w-help/references/plan-clarify.md',
  'skills/w-help/SKILL.md',
  'skills/w-active/SKILL.md',
  'skills/w-quick/SKILL.md',
  'skills/w-pr/SKILL.md',
  'skills/w-review/references/review-viewpoints.md',
  'agents/w-plan-reviewer.md',
])('%s の計画のシナリオの呼び方', (file) => {
  it('計画の例を、Example でなくシナリオと呼ぶ', async () => {
    await explains(`\`${file}\` の語のテストです。計画の Rules の例を、Example Mapping の手法の名前のほかでは Example と呼ばず、シナリオと呼ぶことを確認します。`)
    const path = givenStepSync('確かめるファイルのパスがある', () => file)
    const text = whenStepSync('ファイルを読み、Example Mapping の名前を除く', () => readPluginFile(path).replaceAll('Example Mapping', ''))
    thenStepSync('Example の語が無い', () => {
      expect(text).not.toMatch(/\bExample\b/u)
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

  it('フィールドの説明に、blocked_by と、題の番号と置く列の書き方がある', async () => {
    await explains(`\`${template}\` の冒頭のコメントのテストです。フィールドの説明に \`blocked_by\` の項目と、題の番号の書き方と、置く列を前提で決める旨が記載されていることを確認します。`)
    const file = givenStepSync('確かめるテンプレートのパスがある', () => template)
    const text = whenStepSync('テンプレートの冒頭のコメントを読む', () => comment(file))
    thenStepSync('blocked_by・題の番号・置く列の記述がある', () => {
      expect(text).toContain('- blocked_by: ')
      expect(text).toContain('親の sub-issue の題で使っていない番号')
      expect(text).toContain('前提があれば `Blocked`、無ければ `Ready`')
    })
  })
})

describe('pr/create テンプレート', () => {
  it('PR のテンプレートの Verified に、シナリオごとの記録の欄がある', async () => {
    await explains('`pr/create` テンプレートの「例:」の Verified のテストです。計画と同じ `#### Scenario:` の見出しのシナリオの節に、Red・Green の 2 項目がこの順に並び、テストの項目が無いことを確認します。')
    const text = givenStepSync('配布する pr/create.md がある', () => example(PR_CREATE_TEMPLATE))
    const labels = ['- Red — ', '- Green — ']
    const found = whenStepSync('テンプレートの「例:」の Verified を読む', () => {
      const verified = (text.split('\n## Verified\n', 2)[1] ?? '').split(/\n## /u, 1)[0] ?? ''
      const scenario = (verified.split(/^#### Scenario: /mu, 2)[1] ?? '').split(/^#{3,4} /mu, 1)[0] ?? ''
      const lines = scenario.split('\n')
      return {
        items: labels.map(label => ({ label, at: lines.findIndex(line => line.startsWith(label)) })),
        tests: lines.filter(line => line.startsWith('- テスト — ')),
      }
    })
    thenStepSync('シナリオの節に、Red・Green の 2 項目がこの順に並び、テストの項目が無い', () => {
      expect(found.items.filter(({ at }) => at === -1).map(({ label }) => label)).toEqual([])
      expect(found.items.toSorted((a, b) => a.at - b.at).map(({ label }) => label)).toEqual(labels)
      expect(found.tests).toEqual([])
    })
  })

  it('Changes に振る舞いの変化を書くことと、Closes # に入れる番号を書く', async () => {
    await explains('`pr/create` テンプレートの「書き方」のテストです。Changes には振る舞いの変化を書くことと、`Closes #` には sub-issue の番号だけを入れることが記載されていることを確認します。')
    const template = givenStepSync('確かめるテンプレートが pr/create になっている', () => PR_CREATE_TEMPLATE)
    const rules = whenStepSync('pr/create テンプレートの「書き方」を読む', () => writingRules(template))
    thenStepSync('Changes と Closes # の書き方の記述がある', () => {
      expect(rules).toContain('Changes には振る舞いの変化を書く')
      expect(rules).toContain('どのファイル・関数をどう直したかは書かない')
      expect(rules).toContain('`Closes #` には sub-issue の番号だけを入れる')
    })
  })

  it('フロントマターに screenshot があり、撮る変更と理由の書き方を書く', async () => {
    await explains('`pr/create` テンプレートの `screenshot` のテストです。フロントマターに空の `screenshot` があり、画像を入れない理由の書き方と、画像の対象にしない変更が記載されていることを確認します。')
    const template = givenStepSync('確かめるテンプレートが pr/create になっている', () => PR_CREATE_TEMPLATE)
    const { frontmatter, text, rules } = whenStepSync('pr/create テンプレートのフロントマター・冒頭のコメント・「書き方」を読む', () => ({
      frontmatter: readPluginFile(template).split('---\n', 2)[1] ?? '',
      text: comment(template),
      rules: writingRules(template),
    }))
    thenStepSync('screenshot の項目と、撮る変更・理由の書き方がある', () => {
      expect(frontmatter.split('\n')).toContain('screenshot: ""')
      expect(text).toContain('- screenshot: 画像を Summary に入れたら空のまま')
      expect(text).toContain('入れない理由を')
      expect(rules).toContain('ツールが生成して利用者が GitHub で見る Markdown')
      expect(rules).toContain('CHANGELOG・README・SKILL.md の文の変更は含めない')
    })
  })
})
