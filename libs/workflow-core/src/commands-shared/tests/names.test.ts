import { describe, expect, it } from 'vitest'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'

import { COMMAND_GROUPS, COMMAND_VERBS, toolNameViolations } from '../names.js'

describe('toolNameViolations', () => {
  it('グループの一覧の語と語彙の動詞なら、違反を返さない', async () => {
    await explains('ツール名の規則の違反を求める関数（`toolNameViolations`）のテストです。`issue_check` や `issue_dependency_check` のように、グループと最後の動詞で構成されたツール名の場合に、違反が 1 件も返らないことを確認します。')
    const names = givenStepSync('グループと動詞で構成された 5 つのツール名がある', () => ['issue_check', 'issue_judge', 'session_finish', 'issue_dependency_check', 'issue_comment_check'])
    const violations = whenStepSync('ツール名の規則の違反を求める', () => toolNameViolations(names))
    thenStepSync('違反を 1 件も返さない', () => {
      expect(violations).toEqual([])
    })
  })

  it.for([
    { label: 'ハイフンを含む 1 語', name: 'create-branch', reason: 'has 1 word; a tool name is \'<group>_<verb>\'; \'create-branch\' is not a verb in COMMAND_VERBS' },
    { label: 'ハイフンを含む 2 語目の動詞', name: 'project_get-repo', reason: '\'get-repo\' is not a verb in COMMAND_VERBS' },
    { label: '一覧に無い 2 語のグループ', name: 'project_get_repo', reason: '\'project_get\' is not a group in COMMAND_GROUPS; \'repo\' is not a verb in COMMAND_VERBS' },
    { label: '一覧に無いグループ', name: 'dependabot_show', reason: '\'dependabot\' is not a group in COMMAND_GROUPS' },
    { label: '語彙に無い動詞', name: 'issue_read', reason: '\'read\' is not a verb in COMMAND_VERBS' },
    { label: 'グループと動詞の取り違え', name: 'create_issue', reason: '\'create\' is not a group in COMMAND_GROUPS; \'issue\' is not a verb in COMMAND_VERBS' },
  ])('$label は、名前と理由を返す', async ({ label, name, reason }) => {
    await explains(`ツール名の規則に違反するツール名のテストです。ツール名が ${label} の場合に、名前と違反の理由を返すことを確認します。`)
    const input = givenStepSync(`ツール名 ${name} がある`, () => name)
    const violations = whenStepSync('ツール名の規則の違反を求める', () => toolNameViolations([input]))
    thenStepSync('名前と違反の理由を返す', () => {
      expect(violations).toEqual([{ name, reason }])
    })
  })

  it('違反しているツール名だけを、渡した順に返す', async () => {
    await explains('違反の有無が混在した複数のツール名のテストです。違反しているツール名だけが、渡した順に返ることを確認します。')
    const names = givenStepSync('違反するツール名 2 つと違反しないツール名 1 つがこの順にある', () => ['delete-branch', 'pr_show', 'pr_read'])
    const violations = whenStepSync('ツール名の規則の違反を求める', () => toolNameViolations(names))
    thenStepSync('違反しているツール名だけを渡した順に返す', () => {
      expect(violations.map(violation => violation.name)).toEqual(['delete-branch', 'pr_read'])
    })
  })
})

describe('COMMAND_GROUPS と COMMAND_VERBS', () => {
  it('グループと動詞の語彙は、英小文字だけで構成され、重複せず、意味の説明を持つ', async () => {
    await explains('ツール名の語彙（`COMMAND_GROUPS` と `COMMAND_VERBS`）のテストです。すべての語が英小文字と、語の区切りの `_` だけで構成され、重複がなく、意味の説明が空でないことを確認します。')
    const vocabularies = givenStepSync('グループの語彙と動詞の語彙がある', () => [COMMAND_GROUPS, COMMAND_VERBS])
    const entries = whenStepSync('それぞれの語彙の語の名前を取り出す', () => vocabularies.map(words => ({ words, names: words.map(word => word.name) })))
    thenStepSync('語は英小文字と区切りだけで構成され、重複せず、意味の説明を持つ', () => {
      for (const { words, names } of entries) {
        expect(names.every(name => name.split('_').every(part => /^[a-z]+$/u.test(part)))).toBe(true)
        expect(new Set(names).size).toBe(names.length)
        expect(words.every(word => word.meaning !== '')).toBe(true)
      }
    })
  })

  it('グループは 12 個で、決めた順に並ぶ', async () => {
    await explains('ツールのグループ（`COMMAND_GROUPS`）のテストです。`project`・`board`・`issue`・`issue_dependency` など 12 個のグループが、決めた順序で並ぶことを確認します。')
    const groups = givenStepSync('ツールのグループの一覧がある', () => COMMAND_GROUPS)
    const groupNames = whenStepSync('グループの名前を順に取り出す', () => groups.map(group => group.name))
    thenStepSync('12 個のグループが決めた順に並ぶ', () => {
      expect(groupNames).toEqual(['project', 'board', 'issue', 'issue_dependency', 'issue_comment', 'session', 'pr', 'pr_attachment', 'release', 'branch', 'workflow', 'app'])
    })
  })
})
