/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは配布テンプレートと一時ディレクトリ配下のみ */
import { existsSync, readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { stripFrontmatter, stripLeadingHtmlComment } from '@pecot/workflow-core/domain/frontmatter.js'
import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { templateFile, templatesDirectory } from '../template-store.js'
import type { TemplateKind } from '../template-store.js'

testFeature('PW-MCP-PECOT_TEMPLATE')

useIsolatedEnvironment()

const DISTRIBUTED_TEMPLATES: readonly (readonly [TemplateKind, string])[] = [['issue', 'task'], ['issue', 'epic'], ['comment', 'plan'], ['pr', 'create']]

// frontmatter と冒頭のコメントを除いた本文の、h2 の見出しの名前
function h2Names(file: string): readonly string[] {
  const body = stripLeadingHtmlComment(stripFrontmatter(readFileSync(file, 'utf8')))
  return Array.from(body.matchAll(/^## (.+)$/gmu), match => match[1] ?? '')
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

  it('配布するテンプレートのファイルが存在する', async () => {
    await explains('配布するテンプレートの `issue/task`・`issue/epic`・`comment/plan`・`pr/create` のテストです。`templateFile` が求めたパスに、どのファイルも存在することを確認します。')
    const templates = givenStepSync('配布するテンプレートの一覧がある', () => DISTRIBUTED_TEMPLATES)
    const exists = whenStepSync('配布するテンプレートのファイルの有無を調べる', () => templates.map(([kind, name]) => existsSync(templateFile(kind, name))))
    thenStepSync('どのテンプレートのファイルも存在する', () => {
      expect(exists).toEqual(templates.map(() => true))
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

describe('comment/plan.md の実体の見出しの集合（#1140）', () => {
  it('plan.md の見出しは 4 つの h2 で、先頭のガイドコメントの見出しは含まない', async () => {
    await explains('コメントのテンプレート `comment/plan.md` から見出しを読み込むテストです。h2 の `Story`・`Rules`・`Questions`・`Implementation` を、この順に抽出することを確認します。')
    const file = givenStepSync('comment の plan のテンプレートがある', () => templateFile('comment', 'plan'))
    const names = whenStepSync('plan.md の h2 の見出しを読む', () => h2Names(file))
    thenStepSync('見出しが 4 つの h2 で、先頭のガイドコメントの見出しを含まない', () => {
      expect(names).toEqual(['Story', 'Rules', 'Questions', 'Implementation'])
    })
  })
})
