/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import {
  collectPreflightWarnings,
  decidePullRequestBase,
  describeBaseStop,
  describePushStatus,
  extractClosingIssueNumbers,
  formatPreflightWarning,
  forkPushFixHint,
  isReleasePullRequest,
  parseHeadReference,
  pickLowerPullRequest,
  pushFixHintOf,
  hasStatusChanges,
} from '../pull-request.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import type { PullRequestBaseDecision, PullRequestBaseStop } from '../pull-request.js'
import type { PullRequestReadout } from '../issue-readout.js'
import '../../../tests/_helpers/hint-commands.js'
import { formatHinted } from '../command-hint.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'
import type { BaseReading } from '../state.js'
import type { RestackDecision } from '../restack.js'

testFeature('WORKFLOW_CORE-LIBRARY-EXTRACT_CLOSING_ISSUE_NUMBERS')

describe('extractClosingIssueNumbers', () => {
  it.each([
    ['Closes #123, Fixes #456', [123, 456]],
    ['Closes owner/repo#789', [789]],
    ['closes #1 and CLOSED #2 and fix #3 fixed #4 fixes #5 resolve #6 resolved #7 resolves #8', [1, 2, 3, 4, 5, 6, 7, 8]],
    ['Closes #5\nFixes #5\nCloses #4', [5, 4]],
    ['Closes\u{3000}#9', [9]],
    ['Refs #10, see #11', []],
    ['Closes # 12', []],
    ['', []],
    ['```console\nCloses #1\n```\nCloses #2', [2]],
    ['~~~\nCloses #1\n~~~\nCloses #2', [2]],
    ['> ```\n> Closes #1\n> ```\n> Closes #2', [2]],
    ['`Closes #1` と Closes #2', [2]],
    ['``Closes #1 ` x`` Closes #2', [2]],
    ['`x\nCloses #1` と Closes #2', [2]],
    ['<details>\n`Closes #1`\n</details>', [1]],
    ['<!-- Closes #1 -->\nCloses #2', [2]],
    ['Closes #2\n```\nCloses #1', [2]],
    ['text\n\n    Closes #1\n\nCloses #2', [2]],
    ['    Closes #1\n\tCloses #3\nCloses #2', [2]],
    ['text\n    Closes #1', [1]],
    ['> ```\n> x\n\nCloses #2', [2]],
    ['> > ```\n> > Closes #1\n> > ```\n> Closes #2', [2]],
    ['Closes other/repo#1, Closes Owner/Repo#2, Closes owner/repo#3', [2, 3]],
    ['- 項目\n\n    Closes #1', [1]],
    ['```\n    ```\nCloses #1\n```\nCloses #2', [2]],
    ['```\r\nCloses #1\r\n```\r\nCloses #2', [2]],
    ['<!--\n```\n-->\nCloses #1', [1]],
    ['Closes: #1', [1]],
    ['CLOSES: #1', [1]],
    ['Closes : #1', [1]],
    ['Closes:  #1', [1]],
    ['Closes\t:\t#1', [1]],
    ['Closes:\u{3000}#1', [1]],
    ['Closes\u{A0}#1', [1]],
    ['Closes\u{2003}#1', [1]],
    ['Fixes: owner/repo#1', [1]],
    ['Closes GH-1', [1]],
    ['Closes: gh-1', [1]],
    ['Closes https://github.com/owner/repo/issues/1', [1]],
    ['Closes: https://github.com/Owner/Repo/issues/1#issuecomment-1', [1]],
    ['Closes https://github.com/owner/repo/issues/1です', [1]],
    ['Closes https://github.com/owner/repo/pull/1', [1]],
    ['Closes <https://github.com/owner/repo/issues/1>', [1]],
    ['Closes [#1](https://github.com/owner/repo/issues/1)', [1]],
    ['Closes [この Issue](https://github.com/owner/repo/issues/1)', [1]],
    ['prefix-closes: #1', [1]],
    ['（Closes: #1）', [1]],
    ['これは、Closes: #1', [1]],
    ['Closes #1、続き', [1]],
    ['Closes #1-x', [1]],
    ['Closes #01', [1]],
    ['Closes:#1', []],
    ['Closes :#1', []],
    ['Closes:: #1', []],
    ['Closes : : #1', []],
    ['Closes： #1', []],
    ['Closes#1', []],
    ['encloses #1', []],
    ['1closes #1', []],
    ['_closes #1', []],
    ['éCloses #1', []],
    ['これはCloses: #1', []],
    ['Closes - #1', []],
    ['Closes\n#1', []],
    ['Closes:\n#1', []],
    ['Closes\r\n#1', []],
    ['Closes\u{2028}#1', []],
    ['**Closes** #1', []],
    ['Closes: **#1**', []],
    ['Closes: (#1)', []],
    ['Closes: @#1', []],
    ['Closes: repo#1', []],
    ['Closes #１２', []],
    ['Closes #1abc', []],
    ['Closes #1です', []],
    ['Closes #1_a', []],
    ['Closes owner/repo#1です', []],
    ['Closes GH-1です', []],
    ['fix: `code` #1', []],
    ['Closes `x`#1', []],
    ['Closes <!-- x --> #1', []],
    ['Closes [#1](https://example.com/)', []],
    // eslint-disable-next-line unicorn/prefer-https -- GitHub が読み取らない http の URL を確認する
    ['Closes http://github.com/owner/repo/issues/1', []],
    ['Closes HTTPS://GitHub.com/owner/repo/issues/1', []],
    ['Closes https://example.com/owner/repo/issues/1', []],
    ['Closes https://github.com/other/repo/issues/1', []],
  ])('本文 %j から、閉じる Issue の番号を取り出す', async (body, expected) => {
    await explains('PR の本文から、マージ時に閉じる Issue の番号を取り出す、`extractClosingIssueNumbers` のテストです。GitHub が Issue を閉じる記載として読み取る形の番号を重複なく出現順に返し、GitHub が読み取らない形・コードの中・別のリポジトリの参照は含めないことを確認します。')
    const text = givenStepSync(`PR の本文 ${JSON.stringify(body)} がある`, () => body)
    const numbers = whenStepSync('本文から閉じる Issue の番号を取り出す', () => extractClosingIssueNumbers(text, { owner: 'owner', repository: 'repo' }, 'github.com'))
    thenStepSync('重複のない番号を出現順に返す', () => {
      expect(numbers).toEqual(expected)
    })
  })

  it('設定の host に大文字があっても、小文字のホストの URL から番号を取り出す', async () => {
    await explains('PR の本文から、マージ時に閉じる Issue の番号を取り出す、`extractClosingIssueNumbers` のテストです。host が `GitHub.com` の場合に、`https://github.com` の Issue の URL から番号を返すことを確認します。')
    const host = givenStepSync('設定の host が GitHub.com になっている', () => 'GitHub.com')
    const numbers = whenStepSync('Issue の URL を記載した本文から番号を取り出す', () => extractClosingIssueNumbers('Closes https://github.com/owner/repo/issues/1', { owner: 'owner', repository: 'repo' }, host))
    thenStepSync('URL の Issue の番号を返す', () => {
      expect(numbers).toEqual([1])
    })
  })
})

describe('isReleasePullRequest', () => {
  it('develop から release のブランチへの PR は、リリース PR と判定する', async () => {
    await explains('リリース PR かどうかを判定する、`isReleasePullRequest` のテストです。head が develop のブランチ、base が release のブランチの場合に、`true` を返すことを確認します。')
    const branches = givenStepSync('base が main、head が develop で、develop と release のブランチが設定されている', () => ({ base: 'main', head: 'develop', develop: 'develop', release: 'main' }))
    const isRelease = whenStepSync('リリース PR かを判定する', () => isReleasePullRequest(branches.base, branches.head, branches.develop, branches.release))
    thenStepSync('リリース PR と判定する', () => {
      expect(isRelease).toBe(true)
    })
  })

  it('head が develop のブランチでない場合は、リリース PR と判定しない', async () => {
    await explains('リリース PR かどうかを判定する、`isReleasePullRequest` のテストです。head が develop のブランチでない場合に、`false` を返すことを確認します。')
    const branches = givenStepSync('head が feat/x で、develop のブランチと一致しない', () => ({ base: 'main', head: 'feat/x', develop: 'develop', release: 'main' }))
    const isRelease = whenStepSync('リリース PR かを判定する', () => isReleasePullRequest(branches.base, branches.head, branches.develop, branches.release))
    thenStepSync('リリース PR と判定しない', () => {
      expect(isRelease).toBe(false)
    })
  })

  it('base が release のブランチでない場合は、リリース PR と判定しない', async () => {
    await explains('リリース PR かどうかを判定する、`isReleasePullRequest` のテストです。base が release のブランチでない場合に、`false` を返すことを確認します。')
    const branches = givenStepSync('base が develop で、release のブランチと一致しない', () => ({ base: 'develop', head: 'develop', develop: 'develop', release: 'main' }))
    const isRelease = whenStepSync('リリース PR かを判定する', () => isReleasePullRequest(branches.base, branches.head, branches.develop, branches.release))
    thenStepSync('リリース PR と判定しない', () => {
      expect(isRelease).toBe(false)
    })
  })

  it('release のブランチが未設定か空の場合は、リリース PR と判定しない', async () => {
    await explains('リリース PR かどうかを判定する、`isReleasePullRequest` のテストです。release のブランチが `undefined` または空文字の場合に、`false` を返すことを確認します。')
    const settings = givenStepSync('release のブランチが未設定の場合と、空文字の場合がある', () => [
      { base: 'main', head: undefined, develop: undefined, release: undefined },
      { base: '', head: '', develop: '', release: '' },
    ])
    const results = whenStepSync('それぞれリリース PR かを判定する', () => settings.map(item => isReleasePullRequest(item.base, item.head, item.develop, item.release)))
    thenStepSync('どちらもリリース PR と判定しない', () => {
      expect(results[0]).toBe(false)
      expect(results[1]).toBe(false)
    })
  })

  it('head と develop が未設定でも、base が release のブランチの場合は、リリース PR と判定する', async () => {
    await explains('リリース PR かどうかを判定する、`isReleasePullRequest` のテストです。head と develop のブランチが未設定で、base が release のブランチの場合に、`true` を返すことを確認します。')
    const branches = givenStepSync('head と develop のブランチは未設定で、base は release のブランチと一致する', () => ({ base: 'main', head: undefined, develop: undefined, release: 'main' }))
    const isRelease = whenStepSync('リリース PR かを判定する', () => isReleasePullRequest(branches.base, branches.head, branches.develop, branches.release))
    thenStepSync('リリース PR と判定する', () => {
      expect(isRelease).toBe(true)
    })
  })
})

describe('hasStatusChanges', () => {
  it.each([
    ['', false],
    ['  \n', false],
    ['(git status failed)', false],
    ['On branch x\nnothing to commit, working tree clean', false],
    ['On branch x\nnothing to commit', true],
    ['On branch x\nChanges not staged', true],
  ])('git status の出力が %j の場合は、変更の有無を %s で返す', async (status, expected) => {
    await explains(`手元の git の状態を判定する、\`hasStatusChanges\` のテストです。\`git status\` の出力が \`${JSON.stringify(status)}\` の場合に、変更の有無として \`${String(expected)}\` を返すことを確認します。`)
    const output = givenStepSync(`git status の出力 ${JSON.stringify(status)} がある`, () => status)
    const hasChanges = whenStepSync('変更の有無を判定する', () => hasStatusChanges(output))
    thenStepSync(`変更の有無を ${String(expected)} で返す`, () => {
      expect(hasChanges).toBe(expected)
    })
  })
})

describe('parseHeadReference', () => {
  it.for([
    { head: 'feat/x/12', expected: { owner: undefined, branch: 'feat/x/12' } },
    { head: 'someone:feat/x/12', expected: { owner: 'someone', branch: 'feat/x/12' } },
    { head: ':feat/x/12', expected: undefined },
    { head: 'someone:', expected: undefined },
    { head: '', expected: undefined },
  ])('head が $head の場合は、$expected に分ける', async ({ head, expected }) => {
    await explains(`PR の head の指定を分解する、\`parseHeadReference\` のテストです。head が \`${JSON.stringify(head)}\` の場合に、\`owner:branch\` は owner とブランチ名に分け、不正なら \`undefined\` を返すことを確認します。`)
    const reference = givenStepSync(`head の指定 ${JSON.stringify(head)} がある`, () => head)
    const parsed = whenStepSync('head の指定を分解する', () => parseHeadReference(reference))
    thenStepSync('owner とブランチ名に分け、不正なら undefined を返す', () => {
      expect(parsed).toEqual(expected)
    })
  })
})

describe('forkPushFixHint', () => {
  it('ローカルと remote がずれていない場合は、remote とブランチ名を付けた git push を案内する', async () => {
    await explains('fork へ push するときの直し方を案内する、`forkPushFixHint` のテストです。ローカルと remote が分岐していない場合に、`git push fork feat/x` のように remote とブランチ名を付けた `git push` を案内することを確認します。')
    const isDiverged = givenStepSync('remote が fork、ブランチが feat/x で、ローカルと remote が分岐していない', () => false)
    const hint = whenStepSync('push の直し方を案内する', () => formatHinted(forkPushFixHint('fork', 'feat/x', isDiverged)))
    thenStepSync('remote とブランチ名を付けた git push を案内する', () => {
      expect(hint).toBe('git push fork feat/x')
    })
  })

  it('ローカルと remote がずれている場合は、取り込みか lease 付きの上書きを案内する', async () => {
    await explains('fork へ push するときの直し方を案内する、`forkPushFixHint` のテストです。ローカルと remote が分岐している場合に、取り込みの `git pull --rebase` か、上書きの `git push --force-with-lease` を案内することを確認します。')
    const isDiverged = givenStepSync('remote が fork、ブランチが feat/x で、ローカルと remote が分岐している', () => true)
    const hint = whenStepSync('push の直し方を案内する', () => formatHinted(forkPushFixHint('fork', 'feat/x', isDiverged)))
    thenStepSync('取り込みか、lease 付きの上書きを案内する', () => {
      expect(hint).toBe('git pull --rebase fork feat/x, or git push --force-with-lease fork feat/x if you rewrote pushed commits')
    })
  })
})

describe('describePushStatus', () => {
  it.each([
    [0, 0, true, 'in sync with origin/feat', false],
    [3, 0, false, '3 unpushed commits', false],
    [0, 2, true, 'origin/feat is 2 commits ahead (pull recommended)', false],
    [3, 2, false, 'diverged: local is 3 commits ahead, origin/feat is 2 ahead', true],
  ])('ローカルが remote より %i 件先、%i 件後ろの場合の状態を返す', async (ahead, behind, isPushed, message, isDiverged) => {
    await explains(`push の状態を説明する、\`describePushStatus\` のテストです。ローカルが remote より ${String(ahead)} 件先、${String(behind)} 件後ろの場合に、push の状態を説明するメッセージと、分岐しているかどうかの判定を返すことを確認します。`)
    const counts = givenStepSync(`ローカルが remote より ${String(ahead)} 件先、${String(behind)} 件後ろにある`, () => ({ ahead, behind }))
    const status = whenStepSync('push の状態を説明する', () => describePushStatus('origin', 'feat', counts.ahead, counts.behind))
    thenStepSync('push の状態を説明するメッセージと、分岐の有無を返す', () => {
      expect(status).toEqual({ isPushed, message, isDiverged })
    })
  })
})

describe('pushFixHintOf', () => {
  const rows: readonly { readonly name: string, readonly decision: RestackDecision | undefined, readonly expected: string }[] = [
    { name: '親ブランチが動いた', decision: { kind: 'moved', base: 'feat/1' }, expected: 'pr_restack' },
    { name: '親 PR がマージ済み', decision: { kind: 'merged', base: 'main', pullRequest: 1 }, expected: 'pr_restack' },
    { name: 'スタックし直し済みで記録だけが古い', decision: { kind: 'rebased', base: 'main' }, expected: 'pr_restack' },
    { name: '親ブランチが動いていない', decision: { kind: 'up-to-date', base: 'feat/1' }, expected: `git pull --rebase, or ${['git', 'push', '--force-with-lease'].join(' ')} if you rewrote pushed commits` },
    { name: '親ブランチが消えた', decision: { kind: 'gone', base: 'feat/1', pullRequest: undefined }, expected: `git pull --rebase, or ${['git', 'push', '--force-with-lease'].join(' ')} if you rewrote pushed commits` },
    { name: '判断を読めない', decision: undefined, expected: 'pr_restack' },
  ]

  it.for(rows)('$name の場合は、$expected を案内する', async (row) => {
    await explains(`push の問題の直し方を案内する、\`pushFixHintOf\` のテストです。${row.name}の場合に、\`${row.expected}\` を案内することを確認します。`)
    const decision = givenStepSync(`${row.name}という判断がある`, () => row.decision)
    const hint = whenStepSync('push の問題の直し方を求める', () => formatHinted(pushFixHintOf(decision)))
    thenStepSync(`${row.expected} を案内する`, () => {
      expect(hint).toBe(row.expected)
    })
  })
})

describe('collectPreflightWarnings', () => {
  const clean = { gitStatus: 'nothing to commit, working tree clean', isPushed: true, pushMessage: 'in sync' }

  it('問題がない場合は、空の配列を返す', async () => {
    await explains('PR を作成する前の警告を集める、`collectPreflightWarnings` のテストです。push 済みで、変更がない場合に、空の配列を返すことを確認します。')
    const state = givenStepSync('push 済みで、変更を持たない', () => clean)
    const warnings = whenStepSync('PR を作成する前の警告を集める', () => collectPreflightWarnings(state))
    thenStepSync('空の配列を返す', () => {
      expect(warnings).toEqual([])
    })
  })

  it('警告は push・status の順に返す', async () => {
    await explains('PR を作成する前の警告を集める、`collectPreflightWarnings` のテストです。push 前の commit と未コミットの変更の両方がある場合に、その順の警告を返すことを確認します。')
    const state = givenStepSync('push 前の commit と、未コミットの変更がある', () => ({ gitStatus: ' M a.ts', isPushed: false, pushMessage: '2 unpushed commits' }))
    const warnings = whenStepSync('PR を作成する前の警告を集める', () => collectPreflightWarnings(state))
    thenStepSync('push・status の順の警告を返す', () => {
      expect(warnings.map(warning => ({ ...warning, fixHint: formatHinted(warning.fixHint) }))).toEqual([
        { label: 'Push Status', message: '2 unpushed commits', fixHint: 'git push' },
        { label: 'Git Status', message: 'modified or untracked files', fixHint: 'commit' },
      ])
    })
  })

  it('Push Status の直し方を渡した場合は、その直し方を使う', async () => {
    await explains('PR を作成する前の警告を集める、`collectPreflightWarnings` のテストです。push の問題の直し方を渡した場合に、既定の `git push` の案内ではなく、渡した直し方を `Push Status` の警告に使うことを確認します。')
    const state = givenStepSync('push 済みでなく、push の問題の直し方が指定されている', () => ({ ...clean, isPushed: false, pushMessage: 'diverged', pushFixHint: pushFixHintOf({ kind: 'moved', base: 'feat/1' }) }))
    const [warning] = whenStepSync('PR を作成する前の警告を集める', () => collectPreflightWarnings(state))
    thenStepSync('Push Status の警告に、渡した直し方を使う', () => {
      expect(warning === undefined ? undefined : formatHinted(warning.fixHint)).toBe('pr_restack')
    })
  })

  it('警告を 1 行の文にする', async () => {
    await explains('PR を作成する前の警告を 1 行の文にする、`formatPreflightWarning` のテストです。ラベル・メッセージ・直し方を渡した場合に、`Push Status: m (fix: git push)` の形の文を返すことを確認します。')
    const warning = givenStepSync('ラベル・メッセージ・直し方を持つ警告がある', () => ({ label: 'Push Status', message: 'm', fixHint: ['git push'] }))
    const line = whenStepSync('警告を 1 行の文にする', () => formatHinted(formatPreflightWarning(warning)))
    thenStepSync('ラベル・メッセージ・直し方を並べた文を返す', () => {
      expect(line).toBe('Push Status: m (fix: git push)')
    })
  })
})

const STACKED_ON = createIssueReference(createRepositoryReference('acme', 'app'), 11)
const SHA = 'a'.repeat(40)
const STACKED: BaseReading = { kind: 'stacked', record: { branch: 'feat/a/11', sha: SHA, stackedOn: STACKED_ON }, stackedOn: STACKED_ON }

function lower(state: PullRequestReadout['state']): PullRequestReadout {
  return { repository: createRepositoryReference('acme', 'app'), number: 21, state, headRefName: 'feat/a/11', baseRefName: 'develop', isDraft: false, isCrossRepository: false }
}

const NO_RECORD: BaseReading = { kind: 'development', record: undefined }
const DEVELOPMENT_RECORD: BaseReading = { kind: 'development', record: { branch: 'develop', sha: SHA, stackedOn: undefined } }

function decide(reading: BaseReading, base: string, lowerPullRequest?: PullRequestReadout): PullRequestBaseDecision {
  return decidePullRequestBase({ reading, base, developBranch: 'develop', lowerPullRequest })
}

describe('decidePullRequestBase', () => {
  it.for([
    { name: '記録が無い', reading: NO_RECORD },
    { name: '開発ブランチからの着手の記録', reading: DEVELOPMENT_RECORD },
  ])('$name の場合は、開発ブランチを base にして、スタックに登録しない', async ({ name, reading }) => {
    await explains(`PR の base を決める、\`decidePullRequestBase\` のテストです。${name}の場合に、開発ブランチを base に使い、スタックに登録しないことを確認します。`)
    const input = givenStepSync(`${name}状態で、base に develop が渡される`, () => reading)
    const decision = whenStepSync('PR の base を決める', () => decide(input, 'develop'))
    thenStepSync('開発ブランチを base に使い、スタックに登録しない', () => {
      expect(decision).toEqual({ kind: 'use', base: 'develop', stackOn: undefined, stackedBase: undefined })
    })
  })

  it.for([
    { name: '記録のブランチの PR が無い', pullRequest: undefined, expected: 'feat/a/11' },
    { name: '記録のブランチの PR がマージ済み', pullRequest: lower('MERGED'), expected: 'develop' },
  ])('スタック先の Issue の無い記録があり、$name の場合は、$expected を base にして、スタックに登録しない', async ({ name, pullRequest, expected }) => {
    await explains(`PR の base を決める、\`decidePullRequestBase\` のテストです。スタック先の Issue の無い記録があり、${name}場合に、\`${expected}\` を base に使い、スタックに登録しないことを確認します。`)
    const reading = givenStepSync(`スタック先の Issue の無い記録があり、${name}`, (): BaseReading => ({ kind: 'development', record: { branch: 'feat/a/11', sha: 'a'.repeat(40), stackedOn: undefined } }))
    const decision = whenStepSync('PR の base を決める', () => decide(reading, 'develop', pullRequest))
    thenStepSync(`${expected} を base に使い、スタックに登録しない`, () => {
      expect(decision).toEqual({ kind: 'use', base: expected, stackOn: undefined, stackedBase: undefined })
    })
  })

  it('スタックの記録があり、親 PR が開いている場合は、親ブランチを base にして、その PR のスタックに登録する', async () => {
    await explains('PR の base を決める、`decidePullRequestBase` のテストです。スタックの記録があり、親 PR が開いている場合に、親ブランチを base に使い、その PR のスタックに登録することを確認します。')
    const parent = givenStepSync('スタックの記録があり、親 PR が開いている', () => lower('OPEN'))
    const decision = whenStepSync('親ブランチを base に渡して、PR の base を決める', () => decide(STACKED, 'feat/a/11', parent))
    thenStepSync('親ブランチを base に使い、その PR のスタックに登録する', () => {
      expect(decision).toEqual({ kind: 'use', base: 'feat/a/11', stackOn: 21, stackedBase: 'feat/a/11' })
    })
  })

  it.for([
    { name: '記録の base', base: 'feat/a/11' },
    { name: '開発ブランチ', base: 'develop' },
  ])('親 PR がマージ済みで $name を渡した場合は、開発ブランチを base にして、スタックに登録しない', async ({ name, base }) => {
    await explains(`PR の base を決める、\`decidePullRequestBase\` のテストです。親 PR がマージ済みの場合に、${name}を渡しても、開発ブランチを base に使い、スタックに登録しないことを確認します。`)
    const parent = givenStepSync('スタックの記録と、マージ済みの親 PR がある', () => lower('MERGED'))
    const decision = whenStepSync(`${name}を渡して、PR の base を決める`, () => decide(STACKED, base, parent))
    thenStepSync('開発ブランチを base に使い、スタックに登録しない', () => {
      expect(decision).toEqual({ kind: 'use', base: 'develop', stackOn: undefined, stackedBase: 'feat/a/11' })
    })
  })

  it.for([
    { name: '親 PR が無い', pullRequest: undefined },
    { name: '親 PR がマージされずに閉じた', pullRequest: lower('CLOSED') },
  ])('$name の場合は、PR を作成せずに止める', async ({ name, pullRequest }) => {
    await explains(`PR の base を決める、\`decidePullRequestBase\` のテストです。${name}の場合に、PR を作成せず、開いている PR が存在しないことを理由に止めることを確認します。`)
    const parent = givenStepSync(`スタックの記録があり、${name}`, () => pullRequest)
    const decision = whenStepSync('親ブランチを base に渡して、PR の base を決める', () => decide(STACKED, 'feat/a/11', parent))
    thenStepSync('開いている PR が無いことを理由に止める', () => {
      expect(decision).toEqual({ kind: 'stop', reason: 'no-open-pr', branch: 'feat/a/11' })
    })
  })

  it('記録が不正な形式の場合は、止める', async () => {
    await explains('PR の base を決める、`decidePullRequestBase` のテストです。スタックの記録が読み取れない形式（`malformed`）の場合に、内容を添えて止めることを確認します。')
    const reading = givenStepSync('読み取れない形式のスタックの記録がある', (): BaseReading => ({ kind: 'malformed', content: 'broken' }))
    const decision = whenStepSync('PR の base を決める', () => decide(reading, 'develop'))
    thenStepSync('内容を添えて止める', () => {
      expect(decision).toEqual({ kind: 'stop', reason: 'malformed', content: 'broken' })
    })
  })

  it('親 PR が開いているのに開発ブランチを渡した場合は、止める', async () => {
    await explains('PR の base を決める、`decidePullRequestBase` のテストです。親 PR が開いているのに、base に開発ブランチを渡した場合に、親ブランチの情報を添えて止めることを確認します。')
    const parent = givenStepSync('スタックの記録があり、親 PR が開いている', () => lower('OPEN'))
    const decision = whenStepSync('開発ブランチを base に渡して、PR の base を決める', () => decide(STACKED, 'develop', parent))
    thenStepSync('親ブランチの情報を添えて止める', () => {
      expect(decision).toEqual({ kind: 'stop', reason: 'lower-open', branch: 'feat/a/11', pullRequest: 21, base: 'develop' })
    })
  })

  it('親 PR が開いていて、記録の base でも開発ブランチでもない base を渡した場合は、親ブランチを base にして、スタックに登録しない', async () => {
    await explains('PR の base を決める、`decidePullRequestBase` のテストです。親 PR が開いていて、親ブランチと開発ブランチのどちらとも異なる base を渡した場合に、親ブランチを返し、スタックに登録しないことを確認します。')
    const parent = givenStepSync('スタックの記録があり、親 PR が開いている', () => lower('OPEN'))
    const decision = whenStepSync('記録の base でも開発ブランチでもない main を渡して、PR の base を決める', () => decide(STACKED, 'main', parent))
    thenStepSync('親ブランチを返し、スタックに登録しない', () => {
      expect(decision).toEqual({ kind: 'use', base: 'feat/a/11', stackOn: undefined, stackedBase: 'feat/a/11' })
    })
  })

  it('親 PR が開発ブランチ以外のブランチへマージ済みの場合は、親 PR のマージ先を base にする', async () => {
    await explains('PR の base を決める、`decidePullRequestBase` のテストです。親 PR が開発ブランチ以外のブランチへマージ済みの場合に、開発ブランチを渡しても、親 PR のマージ先のブランチを返すことを確認します。')
    const parent = givenStepSync('スタックの記録と、feat/a/10 へマージ済みの親 PR がある', () => ({ ...lower('MERGED'), baseRefName: 'feat/a/10' }))
    const decision = whenStepSync('開発ブランチを渡して、PR の base を決める', () => decide(STACKED, 'develop', parent))
    thenStepSync('親 PR のマージ先を返し、スタックに登録しない', () => {
      expect(decision).toEqual({ kind: 'use', base: 'feat/a/10', stackOn: undefined, stackedBase: 'feat/a/11' })
    })
  })

  it('開発ブランチ以外のブランチからの着手の記録の場合は、記録のブランチを base にする', async () => {
    await explains('PR の base を決める、`decidePullRequestBase` のテストです。スタック先の Issue が無く、開発ブランチ以外のブランチを持つ記録の場合に、開発ブランチを渡しても、記録のブランチを返すことを確認します。')
    const reading = givenStepSync('integration から着手した記録がある', (): BaseReading => ({ kind: 'development', record: { branch: 'integration', sha: SHA, stackedOn: undefined } }))
    const decision = whenStepSync('開発ブランチを渡して、PR の base を決める', () => decide(reading, 'develop'))
    thenStepSync('記録のブランチを返し、スタックに登録しない', () => {
      expect(decision).toEqual({ kind: 'use', base: 'integration', stackOn: undefined, stackedBase: undefined })
    })
  })
})

// 親ブランチの PR。番号と状態と fork かを変える
function pullRequestIn(number: number, state: PullRequestReadout['state'], isCrossRepository = false): PullRequestReadout {
  return { ...lower(state), number, isCrossRepository }
}

describe('pickLowerPullRequest', () => {
  it.for([
    { name: '閉じた PR が新しく、マージ済みの PR が古い', pullRequests: [pullRequestIn(30, 'CLOSED'), pullRequestIn(21, 'MERGED')], expected: 21 },
    { name: '開いた PR が閉じた PR とマージ済みの PR より古い', pullRequests: [pullRequestIn(31, 'CLOSED'), pullRequestIn(30, 'MERGED'), pullRequestIn(21, 'OPEN')], expected: 21 },
    { name: '閉じた PR しか無い', pullRequests: [pullRequestIn(31, 'CLOSED'), pullRequestIn(30, 'CLOSED')], expected: 31 },
    { name: 'fork の開いた PR と、自分のリポのマージ済みの PR がある', pullRequests: [pullRequestIn(40, 'OPEN', true), pullRequestIn(21, 'MERGED')], expected: 21 },
  ])('$name の場合は、開いている PR・マージ済みの PR・閉じた PR の順に選ぶ', async ({ name, pullRequests, expected }) => {
    await explains(`親ブランチの PR を選ぶ、\`pickLowerPullRequest\` のテストです。${name}の場合に、開いている PR・マージ済みの PR・閉じた PR の順に優先して選び、番号が \`${String(expected)}\` の PR を返すことを確認します。`)
    const candidates = givenStepSync(`${name}状態の PR の候補がある`, () => pullRequests)
    const picked = whenStepSync('親ブランチの PR を選ぶ', () => pickLowerPullRequest(candidates))
    thenStepSync(`番号が ${String(expected)} の PR を返す`, () => {
      expect(picked?.number).toBe(expected)
    })
  })

  it('fork の PR しか存在しない場合は、undefined を返す', async () => {
    await explains('親ブランチの PR を選ぶ、`pickLowerPullRequest` のテストです。候補が fork のリポジトリからの PR だけの場合に、`undefined` を返すことを確認します。')
    const candidates = givenStepSync('fork のリポジトリからの PR だけの候補がある', () => [pullRequestIn(40, 'OPEN', true)])
    const picked = whenStepSync('親ブランチの PR を選ぶ', () => pickLowerPullRequest(candidates))
    thenStepSync('undefined を返す', () => {
      expect(picked).toBeUndefined()
    })
  })
})

describe('describeBaseStop', () => {
  it('親 PR が存在しない場合は、止めた理由と、pr_check を呼び直す直し方の 2 行を返す', async () => {
    await explains('base を決められずに止めたときの説明を作成する、`describeBaseStop` のテストです。開いている親 PR が存在しない場合に、止めた理由と、`pr_check` を呼び直す直し方の 2 行を返すことを確認します。')
    const decision = givenStepSync('開いている親 PR が無いために止めた判断がある', (): PullRequestBaseStop => ({ kind: 'stop', reason: 'no-open-pr', branch: 'feat/a/11' }))
    const lines = whenStepSync('止めたときの説明を作成する', () => describeBaseStop(decision).map(line => formatHinted(line)))
    thenStepSync('止めた理由と、pr_check を呼び直す直し方の 2 行を返す', () => {
      expect(lines).toEqual([
        'base branch feat/a/11 has no open PR',
        'reopen the PR of feat/a/11, or create a new one, then call pr_check again',
      ])
    })
  })

  it('記録が不正な形式の場合は、記録の内容を示す', async () => {
    await explains('base を決められずに止めたときの説明を作成する、`describeBaseStop` のテストです。スタックの記録が読み取れない形式の場合に、記録の内容を含む 1 行を返すことを確認します。')
    const decision = givenStepSync('記録が読み取れない形式のために止めた判断がある', (): PullRequestBaseStop => ({ kind: 'stop', reason: 'malformed', content: 'broken' }))
    const lines = whenStepSync('止めたときの説明を作成する', () => describeBaseStop(decision))
    thenStepSync('記録の内容を含む 1 行を返す', () => {
      expect(lines).toEqual(['.pecot-base is malformed: broken'])
    })
  })

  it('親 PR が開いているのに開発ブランチを渡した場合は、使うべき base を示す', async () => {
    await explains('base を決められずに止めたときの説明を作成する、`describeBaseStop` のテストです。親 PR が開いているのに base に開発ブランチを渡した場合に、使うべき親ブランチと PR の番号を示す 1 行を返すことを確認します。')
    const decision = givenStepSync('親 PR が開いているのに開発ブランチを渡したために止めた判断がある', (): PullRequestBaseStop => ({ kind: 'stop', reason: 'lower-open', branch: 'feat/a/11', pullRequest: 21, base: 'develop' }))
    const lines = whenStepSync('止めたときの説明を作成する', () => describeBaseStop(decision))
    thenStepSync('使うべき親ブランチと PR の番号を示す 1 行を返す', () => {
      expect(lines).toEqual([
        'base branch must be feat/a/11 while its PR #21 is open (given: develop)',
      ])
    })
  })
})
