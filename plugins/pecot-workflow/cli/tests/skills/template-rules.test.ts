// 配布するテンプレートの形と、冒頭のコメントの「例:」を確かめる。
// MCP の resource が配る 11 本は、冒頭のコメントに「読者:」と本文の手本の「例:」を持つ。actions/ に移した review-stopped は、actions のテストが確かめる。
// 投稿時に弾く記法は、テンプレートに規則として書かない。
//
// 固定するもの
// 1. 見出しの横にサマリを書く形は issue と comment のテンプレート（plan・task-implement を除く）。PR・plan・task-implement は見出しの名前だけ
// 2. 各テンプレートの「例:」は、そのテンプレートで投稿したときの検証を通る
// 3. plan テンプレートの折りたたみのサマリの形と区分・Files の書き方・CUJ の規則が雛形にある
// 4. PR テンプレートの Changes には、振る舞いの変化を書く
//
// 見出しの順（plan の 8 見出し）は src/infra/tests/template-store.test.ts が確かめる。

import { globSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import {
  extractSectionsFromTemplate,
  PLAN_FOLD_SUMMARY,
  validateBodyStyle,
  validateClosedHeadings,
  validateFoldBalance,
  validateFoldSummaries,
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

// 見出しの名前だけを使うテンプレート（全文を読む PR、本文に要約を書いて折りたたむ plan、tasks.md を写す task-implement）
const NAME_ONLY_TEMPLATES: ReadonlySet<string> = new Set([PR_CREATE_TEMPLATE, PLAN_TEMPLATE, 'cli/templates/issue/task-implement.md'])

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

/**
plan テンプレートの本文の見出しから、次の ## / ### の見出しの手前までの、空行を除いた行
*/
function planSection(heading: string): readonly string[] {
  const text = body(PLAN_TEMPLATE)
  const start = text.indexOf(`\n${heading}\n`) + 1
  const rest = text.slice(start).split('\n').slice(1).join('\n')
  return (rest.split(/\n(?=#{2,3} )/u, 1)[0] ?? '').split('\n').filter(line => line.trim() !== '')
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

  it('PR・plan・task-implement 以外のテンプレートだけが、見出しの横にサマリ（名前 — サマリ）を書く', async () => {
    await explains(`テンプレート \`${template}\` の見出しの書き方のテストです。見出しの横にサマリを書く形を、PR・plan・task-implement 以外のテンプレートだけが使うことを確認します。`)
    const file = givenStepSync('確かめるテンプレートのパスがある', () => template)
    const hasSummary = whenStepSync('テンプレートの本文を読み、見出しの横のサマリを探す', () => /^#{2,3} .+ — /mu.test(body(file)))
    thenStepSync('サマリを書くのが、見出しの名前だけのテンプレート以外になっている', () => {
      expect(hasSummary).toBe(!NAME_ONLY_TEMPLATES.has(template))
    })
  })

  it('「例:」の本文が、そのテンプレートで投稿したときの検証を通る', async () => {
    await explains(`テンプレート \`${template}\` の「例:」のテストです。例の本文が、そのテンプレートで投稿するときの節・見出しのサマリ・書式の検証を通り、plan テンプレートでは折りたたみの検証も通ることを確認します。`)
    const file = givenStepSync('確かめるテンプレートのパスがある', () => template)
    const result = whenStepSync('「例:」の本文を、節・見出しのサマリ・書式・折りたたみで検証する', () => {
      const text = example(file)
      const sections = extractSectionsFromTemplate(readPluginFile(file))
      return {
        sections: validateSections(text, sections),
        headingSummaries: validateHeadingSummaries(text, sections),
        bodyStyle: validateBodyStyle(text),
        fold: file === PLAN_TEMPLATE
          ? { closed: validateClosedHeadings(text, sections), balance: validateFoldBalance(text), summaries: validateFoldSummaries(text, PLAN_FOLD_SUMMARY) }
          : { closed: [], balance: [], summaries: [] },
      }
    })
    thenStepSync('節・見出しのサマリ・書式の検証を通る', () => {
      expect(result.sections).toEqual([])
      expect(result.headingSummaries).toEqual([])
      expect(result.bodyStyle).toEqual([])
    })
    thenStepSync('折りたたみの検証を通る', () => {
      expect(result.fold).toEqual({ closed: [], balance: [], summaries: [] })
    })
  })
})

describe('plan テンプレート', () => {
  it('すべての <summary> が PLAN_FOLD_SUMMARY と同じ形になっている', async () => {
    await explains('plan テンプレートの折りたたみのテストです。本文のすべての `<summary>` の行が、`PLAN_FOLD_SUMMARY` と一致することを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const lines = whenStepSync('plan テンプレートの本文から、<summary> の行を集める', () => body(template).match(/^<summary.*$/gmu) ?? [])
    thenStepSync('1 行以上あり、すべて PLAN_FOLD_SUMMARY と一致する', () => {
      expect(lines.length).toBeGreaterThan(0)
      expect(lines.filter(line => line !== PLAN_FOLD_SUMMARY)).toEqual([])
    })
  })

  it.each(['### Scenarios', '### Approach', '### Files', '### Notes', '### Verification'])('%s の節は、要約を外に置き、末尾に <details> を 1 つ置く', async (heading) => {
    await explains(`plan テンプレートの \`${heading}\` の節のテストです。節の先頭が \`<details>\` ではなく、\`<details>\` が 1 つだけあり、節の末尾が \`</details>\` であることを確認します。`)
    const target = givenStepSync('確かめる節の見出しがある', () => heading)
    const lines = whenStepSync('plan テンプレートの節を読む', () => planSection(target))
    thenStepSync('先頭が <details> でなく、<details> が 1 つで、末尾が </details> になっている', () => {
      expect(lines[0]).not.toBe('<details>')
      expect(lines.filter(line => line === '<details>')).toHaveLength(1)
      expect(lines.at(-1)).toBe('</details>')
    })
  })

  it.each(['## Plan', '### Context', '## PECOT-Workflow'])('%s の節は、要約だけを置き、<details> を持たない', async (heading) => {
    await explains(`plan テンプレートの \`${heading}\` の節のテストです。節に要約の行が存在し、\`<details>\` を含まないことを確認します。`)
    const target = givenStepSync('確かめる節の見出しがある', () => heading)
    const lines = whenStepSync('plan テンプレートの節を読む', () => planSection(target))
    thenStepSync('要約の行があり、<details> を含まない', () => {
      expect(lines.length).toBeGreaterThan(0)
      expect(lines).not.toContain('<details>')
    })
  })

  it('Files の節は、外に触る代表ファイルを並べ、<details> の中にファイルごとの変更内容を書く', async () => {
    await explains('plan テンプレートの「書き方」のテストです。Files は外に代表ファイルを並べ、`<details>` の中でファイルごとの変更内容を詳しく書くことが記載されていることを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const rules = whenStepSync('plan テンプレートの「書き方」を読む', () => writingRules(template))
    thenStepSync('Files の書き方の記述がある', () => {
      expect(rules).toContain('Files は、外に触る代表ファイルを並べ')
      expect(rules).toContain('ファイルごとのどう触るかを詳しく書く')
    })
  })

  it('Files の先頭に作業単位の表（実装者・モデル・担当）を書き、モデルの基準の参照先を示す', async () => {
    await explains('plan テンプレートの Files の節のテストです。先頭に作業単位の表（実装者・モデル・担当）を書くことと、モデルの基準の参照先 `agent-models.md` が記載され、その参照先に該当の節が存在することを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const { rules, models, files } = whenStepSync('plan テンプレートの「書き方」・Files の節と、agent-models.md を読む', () => ({
      rules: writingRules(template),
      models: readPluginFile('skills/w-help/references/agent-models.md'),
      files: planSection('### Files'),
    }))
    thenStepSync('作業単位の表の記述と、参照先の節がある', () => {
      expect(rules).toContain('作業単位の表（実装者・モデル・担当）')
      expect(rules).toContain('skills/w-help/references/agent-models.md')
      expect(models).toContain('## 実装者のモデルの基準')
      expect(files).toContain('作業単位')
      expect(files).toContain('| 実装者 | モデル | 担当 |')
    })
  })

  it('利用者の判断が要る点は聞いて決めてから書かせ、「判断を仰ぐ点」を書く欄を持たない', async () => {
    await explains('plan テンプレートの「書き方」のテストです。利用者の判断が要る点は聞いて決めてから書くことが記載され、「判断を仰ぐ点」の欄が存在しないことを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const { rules, planBody, whole } = whenStepSync('plan テンプレートの「書き方」・本文・全文を読む', () => ({ rules: writingRules(template), planBody: body(template), whole: readPluginFile(template) }))
    thenStepSync('聞いて決める記述があり、「判断を仰ぐ点」の欄が無い', () => {
      expect(rules).toContain('利用者の判断が要る点は、利用者に聞いて決めてから書く。決まっていない点を計画に残さない')
      expect(planBody).toContain('利用者に聞いて決めた点')
      expect(whole).not.toContain('判断を仰ぐ点')
    })
  })

  it('Claude Code の plan mode の標準 5 項目の置き場を書く', async () => {
    await explains('plan テンプレートの「書き方」のテストです。Claude Code の plan mode の標準 5 項目の置き場が記載されていることを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const rules = whenStepSync('plan テンプレートの「書き方」を読む', () => writingRules(template))
    thenStepSync('標準 5 項目の記述がある', () => {
      expect(rules).toContain('標準 5 項目')
    })
  })

  it('CUJ の定義（3 要素と、CUJ にしないもの）がテンプレートに記載されている', async () => {
    await explains('plan テンプレートの CUJ の規則のテストです。CUJ の定義、必須の 3 要素（誰が・起点・観測結果）、dry-run を CUJ にしない旨、「流す先」を書く旨が記載されていることを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const rules = whenStepSync('plan テンプレートの「書き方」を読む', () => writingRules(template))
    thenStepSync('CUJ の定義・3 要素・dry-run・流す先の記述がある', () => {
      expect(rules).toContain('CUJ = 利用者')
      expect(rules).toContain('「誰が・起点・観測結果」の 3 要素を必須とし')
      expect(rules).toContain('健全性確認のための dry-run は CUJ にしない')
      expect(rules).toContain('CUJ ごとに「流す先」を書く。')
    })
  })

  it('計画のテンプレートに、Scenarios と Verification の節がある', async () => {
    await explains('plan テンプレートの節の並びのテストです。本文の見出しで Context の直後が Scenarios、PECOT-Workflow の下が Verification で、E2E が無いことを確認します。Files の作業単位の表の先頭の行が、シナリオのテストの作成であることも確認します。')
    const text = givenStepSync('配布する comment/plan.md がある', () => body(PLAN_TEMPLATE))
    const { headings, firstRow } = whenStepSync('テンプレートの本文の見出しと、Files の作業単位の表を読む', () => {
      const files = planSection('### Files')
      return {
        headings: text.split('\n').filter(line => /^#{2,3} /u.test(line)),
        firstRow: files[files.indexOf('|---|---|---|') + 1] ?? '',
      }
    })
    thenStepSync('Context の直後が Scenarios で、PECOT-Workflow の下が Verification で、E2E が無い', () => {
      expect(headings[headings.indexOf('### Context') + 1]).toBe('### Scenarios')
      expect(headings[headings.indexOf('## PECOT-Workflow') + 1]).toBe('### Verification')
      expect(headings).not.toContain('### E2E')
    })
    thenStepSync('作業単位の表の先頭の行が、シナリオのテストの作成になっている', () => {
      expect(firstRow).toContain('シナリオのテスト')
      expect(firstRow).toContain('実装の前に commit する')
    })
  })

  it('例の CUJ のシナリオは、どれも流す先を「手元」と書く', async () => {
    await explains('plan テンプレートの「例:」のテストです。例の Scenarios にある CUJ のシナリオのすべてで、Given に流す先が「手元」と記載されていることを確認します。')
    const template = givenStepSync('確かめるテンプレートが plan になっている', () => PLAN_TEMPLATE)
    const text = whenStepSync('plan テンプレートの「例:」を読む', () => example(template))
    const cujCount = whenStepSync('例の CUJ のシナリオの数を数える', () => text.match(/^シナリオ \d+（CUJ）/gmu)?.length ?? 0)
    thenStepSync('CUJ のシナリオがあり、どれも流す先が「手元」になっている', () => {
      expect(cujCount).toBeGreaterThan(0)
      expect(text.match(/^ {4}And 流す先は手元である$/gmu)?.length ?? 0).toBe(cujCount)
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
    await explains('`pr/create` テンプレートの「例:」の Verified のテストです。シナリオの節に、テスト・失敗の記録・パスの記録の 3 項目がこの順に並んでいることを確認します。')
    const text = givenStepSync('配布する pr/create.md がある', () => example(PR_CREATE_TEMPLATE))
    const labels = ['- テスト — ', '- 失敗の記録 — ', '- パスの記録 — ']
    const found = whenStepSync('テンプレートの「例:」の Verified を読む', () => {
      const verified = (text.split('\n## Verified\n', 2)[1] ?? '').split(/\n## /u, 1)[0] ?? ''
      const scenario = (verified.split(/^### シナリオ \d+ — /mu, 2)[1] ?? '').split(/^### /mu, 1)[0] ?? ''
      const lines = scenario.split('\n')
      return labels.map(label => ({ label, at: lines.findIndex(line => line.startsWith(label)) }))
    })
    thenStepSync('シナリオの節に、テスト・失敗の記録・パスの記録の 3 項目がこの順に並んでいる', () => {
      expect(found.filter(({ at }) => at === -1).map(({ label }) => label)).toEqual([])
      expect(found.toSorted((a, b) => a.at - b.at).map(({ label }) => label)).toEqual(labels)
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
