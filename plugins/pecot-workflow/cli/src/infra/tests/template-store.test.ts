/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは配布テンプレートと一時ディレクトリ配下のみ */
import { existsSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import type { IssueFrontmatter } from '@pecot/workflow-core/domain/frontmatter.js'
import {
  validateBodyStyle,
  validateClosedHeadings,
  validateHeadingSummaries,
  validateSections,
} from '@pecot/workflow-core/domain/sections.js'
import type { SectionHeading } from '@pecot/workflow-core/domain/sections.js'
import { readTemplateSections } from '@pecot/workflow-core/infra/template-sections.js'
import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { COMMENT_TEMPLATES } from '../../commands/issue-comment-check.js'
import { templateFile, templatesDirectory } from '../template-store.js'
import type { TemplateKind } from '../template-store.js'

useIsolatedEnvironment()

const DISTRIBUTED_TEMPLATES: readonly (readonly [TemplateKind, string])[] = [['issue', 'task'], ['issue', 'epic'], ['comment', 'plan'], ['pr', 'create']]

// 配布テンプレート実体の必須セクション。呼ぶたびに読む
function createSections(): readonly SectionHeading[] {
  return readTemplateSections(templateFile('pr', 'create'))
}

function epicSections(): readonly SectionHeading[] {
  return readTemplateSections(templateFile('issue', 'epic'))
}

function epicBodyWith(heading: string): string {
  return `${heading}\n\n現状の事実\n\n## TO-BE — 完了時の状態\n\n完了時にどうなっているか\n\n## GAP — 埋めるべき差分\n\nAS-IS と TO-BE の差\n`
}

// (level, "名前 — <summary>") から em-dash サマリを落として (level, 名前) にする
function sectionNames(sections: readonly SectionHeading[]): readonly (readonly [number, string])[] {
  return sections.map(({ level, name }) => [level, name.split(' — ', 1)[0] ?? name])
}

describe('templatesDirectory・templateFile', () => {
  it('テンプレートのパスは、プラグインの cli/templates の下を指す', async () => {
    await explains('テンプレートの場所を求める `templatesDirectory` と `templateFile` のテストです。`pr` のディレクトリと `comment` の `plan` のファイルが、`plugins/pecot-workflow/cli/templates` の下を指すことを確認します。')
    const targets: { directoryKind: TemplateKind, fileKind: TemplateKind, fileName: string } = givenStepSync('pr のテンプレートのディレクトリと、comment の plan のテンプレートのファイルを求める', () => ({ directoryKind: 'pr', fileKind: 'comment', fileName: 'plan' }))
    const paths = whenStepSync('テンプレートのパスを求める', () => ({ directory: templatesDirectory(targets.directoryKind), file: templateFile(targets.fileKind, targets.fileName) }))
    thenStepSync('パスがプラグインの cli/templates の下を指す', () => {
      expect(paths.directory).toMatch(/plugins\/pecot-workflow\/cli\/templates\/pr$/u)
      expect(paths.file).toMatch(/plugins\/pecot-workflow\/cli\/templates\/comment\/plan\.md$/u)
    })
  })

  it('配布するテンプレートのファイルが存在し、見出しを 1 つ以上持つ', async () => {
    await explains('配布するテンプレートの `issue/task`・`issue/epic`・`comment/plan`・`pr/create` のテストです。どのファイルからも、1 つ以上の見出しを読み込めることを確認します。')
    const templates = givenStepSync('配布するテンプレートの一覧がある', () => DISTRIBUTED_TEMPLATES)
    const counts = whenStepSync('配布するテンプレートの見出しを読む', () => templates.map(([kind, name]) => readTemplateSections(templateFile(kind, name)).length))
    thenStepSync('どのテンプレートも見出しを 1 つ以上持つ', () => {
      for (const count of counts) {
        expect(count).toBeGreaterThan(0)
      }
    })
  })

  it('環境変数 CLAUDE_PLUGIN_ROOT を指定しても、ソースからの相対位置のテンプレートを指す', async () => {
    await explains('テンプレートの場所を求める `templatesDirectory` のテストです。環境変数 `CLAUDE_PLUGIN_ROOT` に別のディレクトリを設定しても、`plugins/pecot-workflow/cli/templates/issue` を返すことを確認します。')
    givenStepSync('CLAUDE_PLUGIN_ROOT に別のディレクトリが設定されている', () => {
      process.env['CLAUDE_PLUGIN_ROOT'] = makeTemporaryDirectory()
    })
    const directory = whenStepSync('テンプレートのディレクトリを求める', () => templatesDirectory('issue'))
    thenStepSync('パスがソースからの相対位置の cli/templates/issue になっている', () => {
      expect(directory).toMatch(/plugins\/pecot-workflow\/cli\/templates\/issue$/u)
    })
  })
})

// 検証に渡すテンプレートの名前の全部。readTemplateSections は無いファイルで空を返し、検証が何も止めなくなるため、実在を確かめる
const ISSUE_TEMPLATE_NAMES: Readonly<Record<NonNullable<IssueFrontmatter['template']> | IssueFrontmatter['type'], true>> = { 'task': true, 'bug': true, 'epic': true, 'tracker': true, 'task-implement': true }

describe('検証に渡すテンプレートのパス', () => {
  it.each(Object.keys(ISSUE_TEMPLATE_NAMES))('Issue の %s のテンプレートは、ファイルが存在し、見出しを 1 つ以上持つ', async (name) => {
    await explains('検証に使う Issue のテンプレートのテストです。`task`・`bug`・`epic`・`tracker`・`task-implement` のそれぞれについて、ファイルが存在し、見出しを 1 つ以上持つことを確認します。')
    const template = givenStepSync(`Issue の ${name} のテンプレートがある`, () => name)
    const loaded = whenStepSync('テンプレートのファイルと見出しを読む', () => ({ exists: existsSync(templateFile('issue', template)), count: readTemplateSections(templateFile('issue', template)).length }))
    thenStepSync('ファイルが存在し、見出しが 1 つ以上ある', () => {
      expect(loaded.exists).toBe(true)
      expect(loaded.count).toBeGreaterThan(0)
    })
  })

  it.each(COMMENT_TEMPLATES)('コメントの %s のテンプレートは、ファイルが存在し、見出しを 1 つ以上持つ', async (name) => {
    await explains('検証に使うコメントのテンプレートのテストです。`plan`・`merge-diff`・`review-findings` などのそれぞれについて、ファイルが存在し、見出しを 1 つ以上持つことを確認します。')
    const template = givenStepSync(`コメントの ${name} のテンプレートがある`, () => name)
    const loaded = whenStepSync('テンプレートのファイルと見出しを読む', () => ({ exists: existsSync(templateFile('comment', template)), count: readTemplateSections(templateFile('comment', template)).length }))
    thenStepSync('ファイルが存在し、見出しが 1 つ以上ある', () => {
      expect(loaded.exists).toBe(true)
      expect(loaded.count).toBeGreaterThan(0)
    })
  })
})

describe('pr/create.md の実体と検証器の結合', () => {
  it('create.md からは、h2 の Summary・Changes・Verified・Risks の 4 件だけを抽出する', async () => {
    await explains('PR のテンプレート `pr/create.md` から必須の見出しを読み込むテストです。h2 の `Summary`・`Changes`・`Verified`・`Risks` の 4 件だけが、この順に抽出されることを確認します。')
    const file = givenStepSync('pr の create のテンプレートがある', () => templateFile('pr', 'create'))
    const names = whenStepSync('create.md の見出しを抽出する', () => sectionNames(readTemplateSections(file)))
    thenStepSync('h2 の Summary・Changes・Verified・Risks の 4 件だけが、この順に抽出される', () => {
      expect(names).toEqual([[2, 'Summary'], [2, 'Changes'], [2, 'Verified'], [2, 'Risks']])
    })
  })

  it('抽出した見出しがすべて含まれる場合だけ検証を通り、不足している見出しがあればその見出しを返す', async () => {
    await explains('`pr/create.md` の見出しを使う `validateSections` のテストです。4 つの見出しがすべて含まれる場合は空の配列を返し、1 つだけ不足している場合は、その見出し（`## Summary` など）を返すことを確認します。')
    const summary = '## Summary\n\n本文だけで変更が分かる。\n'
    const changes = '## Changes\n\nなし\n'
    const verified = '## Verified\n\n- xxx\n'
    const risks = '## Risks\n\nなし'

    const bodies = givenStepSync('見出しがすべて含まれる本文と、見出しを 1 つずつ欠いた 4 通りの本文がある', () => [
      `${summary}\n${changes}\n${verified}\n${risks}`,
      `${changes}\n${verified}\n${risks}`,
      `${summary}\n${verified}\n${risks}`,
      `${summary}\n${changes}\n${risks}`,
      `${summary}\n${changes}\n${verified}`,
    ])
    const missing = whenStepSync('それぞれの本文を検証する', () => bodies.map(body => validateSections(body, createSections())))
    thenStepSync('すべて含む本文は空の配列で、欠いた本文は欠けた見出しを返す', () => {
      expect(missing).toEqual([[], ['## Summary'], ['## Changes'], ['## Verified'], ['## Risks']])
    })
  })

  it('見出しの後ろの文には規則を適用せず、本文の未編集のプレースホルダは検出する', async () => {
    await explains('`pr/create.md` の見出しを使う検証のテストです。見出しの後ろの文が長くても `validateSections` は指摘せず、`validateBodyStyle` は未編集のプレースホルダを指摘することを確認します。')
    // プレースホルダは validateBodyStyle が見る（#958 F-03 / #962 / #1185 で検出責務を分離）
    const body = givenStepSync('見出しの後ろの文が長く、未編集のプレースホルダを含む本文がある', () => `## Summary\n\nテスト用の本文。\n\n## Changes\n\nなし\n\n## Verified — ${'あ'.repeat(51)}\n\n## Risks\n\n<レビューで見てほしい点>`)

    const results = whenStepSync('本文を 3 つの検証にかける', () => ({
      sections: validateSections(body, createSections()),
      summaries: validateHeadingSummaries(body, createSections()),
      style: validateBodyStyle(body),
    }))
    thenStepSync('見出しの後ろの文は指摘されず、未編集のプレースホルダは指摘される', () => {
      expect(results.sections).toEqual([])
      expect(results.summaries).toEqual([])
      expect(results.style.some(message => message.includes('unedited placeholder'))).toBe(true)
    })
  })
})

describe('issue/epic.md の実体（AS-IS / TO-BE / GAP）と検証器の結合', () => {
  it('epic.md からは、h2 の AS-IS・TO-BE・GAP の 3 件だけを抽出する', async () => {
    await explains('Epic のテンプレート `issue/epic.md` から必須の見出しを読み込むテストです。レベルがすべて 2 で、名前が `AS-IS`・`TO-BE`・`GAP` の 3 件だけが抽出されることを確認します。')
    const file = givenStepSync('issue の epic のテンプレートがある', () => templateFile('issue', 'epic'))
    const sections = whenStepSync('epic.md の見出しを抽出する', () => readTemplateSections(file))
    thenStepSync('レベルがすべて 2 で、AS-IS・TO-BE・GAP の 3 件だけが抽出される', () => {
      expect(sections.map(({ level }) => level)).toEqual([2, 2, 2])
      expect(sections.map(({ name }) => name.split(' — ', 1)[0])).toEqual(['AS-IS', 'TO-BE', 'GAP'])
    })
  })

  it('3 つの見出しに要約を付けた本文は、不足なしと判定する', async () => {
    await explains('`issue/epic.md` の見出しを使う `validateSections` のテストです。`AS-IS`・`TO-BE`・`GAP` の 3 つの見出しに `—` で要約を付けて本文を書いた場合に、空の配列を返すことを確認します。')
    const body = givenStepSync('3 つの見出しに要約を付けた本文がある', () => '## AS-IS — 現状\n\n現状の事実\n\n## TO-BE — 完了時の状態\n\n完了時にどうなっているか\n\n## GAP — 埋めるべき差分\n\nAS-IS と TO-BE の差\n')
    const missing = whenStepSync('本文を検証する', () => validateSections(body, epicSections()))
    thenStepSync('不足している見出しが無い', () => {
      expect(missing).toEqual([])
    })
  })

  it('区切りが半角ハイフンの見出しは、不足している見出しとして返す', async () => {
    await explains('`issue/epic.md` の見出しを使う `validateSections` のテストです。見出しの区切りが `—` ではなく半角ハイフンの `## AS-IS - 現状` の場合に、`## AS-IS — <summary>` が不足していると返すことを確認します。')
    const body = givenStepSync('区切りが半角ハイフンの見出しを含む本文がある', () => epicBodyWith('## AS-IS - 現状'))
    const missing = whenStepSync('本文を検証する', () => validateSections(body, epicSections()))
    thenStepSync('AS-IS の見出しが不足している見出しとして返る', () => {
      expect(missing).toEqual(['## AS-IS — <summary>'])
    })
  })

  it('要約が上限を超える場合は、不足ではなく要約の規則違反として返す', async () => {
    await explains('`issue/epic.md` の見出しを使う検証のテストです。`AS-IS` の要約が 51 文字の場合に、`validateSections` は空の配列を返し、`validateHeadingSummaries` は上限超過を返すことを確認します。')
    const body = givenStepSync('AS-IS の要約が 51 文字の本文がある', () => epicBodyWith(`## AS-IS — ${'あ'.repeat(51)}`))
    const results = whenStepSync('本文を 2 つの検証にかける', () => ({ sections: validateSections(body, epicSections()), summaries: validateHeadingSummaries(body, epicSections()) }))
    thenStepSync('不足は無く、要約が上限を超えた規則違反が返る', () => {
      expect(results.sections).toEqual([])
      expect(results.summaries).toEqual(['## AS-IS — the summary is 51 characters (limit: 50)'])
    })
  })
})

describe('comment/plan.md の実体の見出しの集合（#1330）', () => {
  it('plan.md の見出しは 8 つで、先頭のガイドコメントの見出しは含まない', async () => {
    await explains('コメントのテンプレート `comment/plan.md` から見出しを読み込むテストです。h2 の `Plan`・`PECOT-Workflow` と、h3 の 6 件の見出しを、この順に抽出することを確認します。h3 は `Context`・`Scenarios`・`Approach`・`Files`・`Notes`・`Verification` です。')
    const file = givenStepSync('comment の plan のテンプレートがある', () => templateFile('comment', 'plan'))
    const sections = whenStepSync('plan.md の見出しを読む', () => readTemplateSections(file))
    thenStepSync('見出しが 8 つで、先頭のガイドコメントの見出しを含まない', () => {
      expect(sectionNames(sections)).toEqual([
        [2, 'Plan'],
        [3, 'Context'],
        [3, 'Scenarios'],
        [3, 'Approach'],
        [3, 'Files'],
        [3, 'Notes'],
        [2, 'PECOT-Workflow'],
        [3, 'Verification'],
      ])
    })
  })

  it('抽出した見出しだけの本文は、validateClosedHeadings の検証を通る', async () => {
    await explains('`comment/plan.md` の見出しを使う `validateClosedHeadings` のテストです。抽出した見出しだけを並べた本文を渡した場合に、指摘がなく空の配列を返すことを確認します。')
    const sections = givenStepSync('plan.md から抽出した見出しがある', () => readTemplateSections(templateFile('comment', 'plan')))
    const body = givenStepSync('抽出した見出しだけを並べた本文がある', () => sections.map(({ level, name }) => `${'#'.repeat(level)} ${name}`).join('\n'))
    const findings = whenStepSync('本文を検証する', () => validateClosedHeadings(body, sections))
    thenStepSync('指摘が無い', () => {
      expect(findings).toEqual([])
    })
  })
})
