/**
@module-tag component-integration
*/
// branch_check が返す結果の文と、設定に開発ブランチが無いとき・リポジトリの名前が誤っているときの判定
import { describe, expect, it } from 'vitest'

import { registerToolHints } from '@pecot/workflow-core/commands-shared/command-hint.js'

import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { installFakeExecutable, prependToPath } from '../../../../../../libs/workflow-core/tests/_helpers/fake-executables.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { setUpProject } from '../../../tests/_helpers/interface-case.js'
import { runToolInProcess } from '../../../tests/_helpers/run-tool.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'
import { tool } from '../branch-check.js'

testFeature('PW-MCP-BRANCH_CHECK')

registerToolHints([tool])
useIsolatedEnvironment()

type Fields = Readonly<Record<string, unknown>>

const HOST = 'https://ghes.example.com'
const CONFIG_FILE = '.pecot/config/projects/ghes.example.com_acme_board_acme.json'

function issueRead(number: number, extra: Fields = {}): Fields {
  return { issue: { number, title: `[Task] Issue ${String(number)}`, state: 'open', body: '状態の列を追加する。\n', html_url: `${HOST}/acme/demo/issues/${String(number)}`, ...extra } }
}

function blockedBy(numbers: readonly number[]): Fields {
  return { issue: 'acme/demo/7', result: { issues: numbers.map(number => ({ number, state: 'open', html_url: `${HOST}/acme/demo/issues/${String(number)}` })) } }
}

function branchOf(name: string): Fields {
  return { ref: name, sha: '0123456789abcdef0123456789abcdef01234567', repo: { full_name: 'acme/demo' } }
}

const READY = { issues: [issueRead(7)], blocked_by: [blockedBy([])] }
const WAITING = { issues: [issueRead(7), issueRead(5)], blocked_by: [blockedBy([5])] }
// 前提の `#5` のカードを、issue の前提のために読み取った結果。column を省略すると、カードの無いボードになる
function cardsRead(column?: string, { issue = 'acme/demo/5', hasNextPage = false } = {}): Fields {
  const card = { id: 1005, content_type: 'Issue', content: { number: 5, title: '[Task] Issue 5', state: 'open', html_url: `${HOST}/acme/demo/issues/5`, repository: 'acme/demo' }, fields: [{ id: 101, name: 'pecot-status', value: { name: column } }] }
  return { issue, result: { items: { items: column === undefined ? [] : [card], pageInfo: { hasNextPage } } } }
}

const STACKED = {
  issues: [issueRead(7), issueRead(5, { closed_by_pull_requests: { references: [{ number: 11, state: 'OPEN', url: `${HOST}/acme/demo/pull/11` }] } })],
  blocked_by: [blockedBy([5])],
  pull_requests: [{ number: 11, title: 'PR 11', state: 'open', draft: false, merged: false, html_url: `${HOST}/acme/demo/pull/11`, head: branchOf('feat/5'), base: branchOf('main') }],
  project_items: [cardsRead('In Review')],
}

const UNREAD_CARD = 'reads.project_items: read the card of acme/demo/5 with projects_list (method list_project_items, query: "repo:acme/demo is:issue 5", field_names: ["pecot-status"]) and add it to reads.project_items: a branch cannot stack on a prerequisite in Pending'
const MORE_CARDS = 'reads.project_items: the cards read for acme/demo/5 have more pages: read the next pages and add each of them to reads.project_items'

// git は、remote が repository を指すテストダブルにする
function useRemote(repository = 'acme/demo'): void {
  const bin = makeTemporaryDirectory('pecot-bin-')
  const script = `case "$*" in
  "rev-parse --is-inside-work-tree") echo true ;;
  "remote") echo origin ;;
  "remote get-url origin") echo ${HOST}/${repository}.git ;;
  *) exit 1 ;;
esac
`
  installFakeExecutable(bin, 'git', script)
  prependToPath(bin)
}

function useProjectWithoutDevelopBranch(): void {
  const config = { host: 'ghes.example.com', owner: 'acme', project: { number: 1, id: 'PVT_1', board_url: `${HOST}/users/acme/projects/1`, fields: { workflow: { id: 'PVTSSF_workflow', options: { ready: 'o1' } } } }, repositories: [{ owner: 'acme', name: 'demo' }] }
  setUpProject({ files: { [CONFIG_FILE]: `${JSON.stringify(config)}\n` } })
}

async function textOf(arguments_: Fields): Promise<string> {
  const { stdout, stderr } = await runToolInProcess([tool], 'branch_check', { owner: 'acme', repo: 'demo', issue: 7, branch: 'feat/7', ...arguments_ })
  if (stderr !== '') throw new Error(stderr)
  return stdout.trimEnd()
}

describe('branch_check の結果の文', () => {
  it.each([
    { label: '問題が無い', remote: 'acme/demo', input: { base: 'main', reads: READY }, expected: 'ok' },
    { label: 'スタックできる', remote: 'acme/demo', input: { base: 'feat/5', reads: STACKED }, expected: 'ok\nstacked on: acme/demo/5' },
    { label: 'スタックする前提のカードがボードに無い', remote: 'acme/demo', input: { base: 'feat/5', reads: { ...STACKED, project_items: [cardsRead()] } }, expected: 'ok\nstacked on: acme/demo/5' },
    { label: 'スタックする前提のカードを読み取っていない', remote: 'acme/demo', input: { base: 'feat/5', reads: { ...STACKED, project_items: undefined } }, expected: UNREAD_CARD },
    { label: 'カードの読み取りの結果が 0 件', remote: 'acme/demo', input: { base: 'feat/5', reads: { ...STACKED, project_items: [] } }, expected: UNREAD_CARD },
    { label: '別の Issue のカードだけを読み取っている', remote: 'acme/demo', input: { base: 'feat/5', reads: { ...STACKED, project_items: [cardsRead(undefined, { issue: 'acme/demo/7' })] } }, expected: UNREAD_CARD },
    { label: '前提のカードがページに無く、続きのページがある', remote: 'acme/demo', input: { base: 'feat/5', reads: { ...STACKED, project_items: [cardsRead(undefined, { hasNextPage: true })] } }, expected: MORE_CARDS },
    { label: '前提のカードが、続きのページにある', remote: 'acme/demo', input: { base: 'feat/5', reads: { ...STACKED, project_items: [cardsRead(undefined, { hasNextPage: true }), cardsRead('In Review')] } }, expected: 'ok\nstacked on: acme/demo/5' },
    { label: 'カードの読み取りの対象の形式が誤っている', remote: 'acme/demo', input: { base: 'feat/5', reads: { ...STACKED, project_items: [cardsRead('In Review', { issue: '#5' })] } }, expected: `reads.project_items[0].issue: #5 is not owner/repo/N\n${UNREAD_CARD}` },
    { label: 'スタック先と異なる base', remote: 'acme/demo', input: { base: 'main', reads: STACKED }, expected: 'base: the branch stacks on #5: base must be feat/5, not main\nstacked on: acme/demo/5' },
    { label: 'スタックするのに base が無い', remote: 'acme/demo', input: { reads: STACKED }, expected: 'base: the branch stacks on #5: give base feat/5\nstacked on: acme/demo/5' },
    { label: '閉じた Issue', remote: 'acme/demo', input: { base: 'main', reads: { ...READY, issues: [issueRead(7, { state: 'closed' })] } }, expected: 'issue: #7 is closed: reopen it before starting work' },
    { label: '名前の形式の誤りと base の省略', remote: 'acme/demo', input: { branch: 'feat/17', reads: READY }, expected: 'branch: the branch name must end with /7 after a prefix, such as feat/7\nbase: give base main (the develop branch); without it, link-branch starts from the default branch of the repository' },
    { label: '接頭辞の無い名前', remote: 'acme/demo', input: { branch: '/7', base: 'main', reads: READY }, expected: 'branch: the branch name must end with /7 after a prefix, such as feat/7' },
    { label: '前提の一覧に続きのページがあり、Issue も読み取っていない', remote: 'acme/demo', input: { base: 'main', reads: { blocked_by: [{ issue: 'acme/demo/7', result: { issues: [], pageInfo: { hasNextPage: true } } }] } }, expected: 'reads.blocked_by: the blocked-by of acme/demo/7 has more pages: read them all and pass one result with every Issue\nreads.issues: read acme/demo/7 with issue_read (method get): the judgment needs its title, body and pull requests' },
    { label: 'remote が異なる', remote: 'acme/other', input: { base: 'main', reads: READY }, expected: 'repo: the repository of the work Issue (acme/demo) differs from the git remote of the directory (acme/other)\ncall branch_check with directory: <path of a clone of acme/demo>' },
  ])('$label の場合に、引数の名前と問題の文を 1 件ずつ並べる', async ({ remote, input, expected }) => {
    await explains('`branch_check` の結果の最初の文のテストです。問題が無ければ `ok`、あれば引数の名前と問題の文を並べ、スタックするときはスタック先も示すことを確認します。')
    givenStepSync('プロジェクトの設定と git の remote がある', () => {
      setUpProject()
      useRemote(remote)
    })
    const text = await whenStep('branch_check を呼ぶ', () => textOf(input))
    thenStepSync('期待する文が返る', () => {
      expect(text).toBe(expected)
    })
  })

  it('完了していない前提の Issue があると、issue の問題の文を返す', async () => {
    await explains('前提の Issue に PR が無い場合のテストです。結果の文が `issue` の問題で始まることを確認します。')
    givenStepSync('プロジェクトの設定と git の remote がある', () => {
      setUpProject()
      useRemote()
    })
    const text = await whenStep('branch_check を呼ぶ', () => textOf({ base: 'main', reads: WAITING }))
    thenStepSync('issue の問題の文が返る', () => {
      expect(text.split('\n', 1)[0]).toBe('issue: #7 is blocked by #5 (not in review: #5 (not started))')
    })
  })
})

describe('branch_check の設定と入力の誤り', () => {
  it('設定に開発ブランチが無く base も省くと、develop_branch の設定か base の指定を求める', async () => {
    await explains('プロジェクトの設定に `develop_branch` が無い場合のテストです。候補のブランチを示せないので、設定か `base` の指定を求める文になることを確認します。')
    givenStepSync('開発ブランチの無いプロジェクトの設定がある', () => {
      useProjectWithoutDevelopBranch()
      useRemote()
    })
    const text = await whenStep('branch_check を呼ぶ', () => textOf({ reads: READY }))
    thenStepSync('develop_branch の設定か base の指定を求める文が返る', () => {
      expect(text).toMatch(/^base: develop_branch is not set for acme\/demo: add "develop_branch" to the entry of acme\/demo in repositories of \/.+\.json, or give base$/u)
    })
  })

  it('設定に開発ブランチが無いと、前提の PR の上にスタックできるかを決定できない', async () => {
    await explains('プロジェクトの設定に `develop_branch` が無く、前提の Issue に開いた PR がある場合のテストです。スタックできるかを決定できない文になることを確認します。')
    givenStepSync('開発ブランチの無いプロジェクトの設定がある', () => {
      useProjectWithoutDevelopBranch()
      useRemote()
    })
    const text = await whenStep('branch_check を呼ぶ', () => textOf({ base: 'main', reads: STACKED }))
    thenStepSync('スタックできるかを決定できない文が返る', () => {
      expect(text).toContain('base: whether the branch can stack on its prerequisites is not decided: ')
    })
  })

  it('リポジトリの名前に使えない文字があると、repo の問題を返す', async () => {
    await explains('`owner` に空白を含む値を渡した場合のテストです。リポジトリの名前ではないという `repo` の問題を返すことを確認します。')
    givenStepSync('プロジェクトの設定と git の remote がある', () => {
      setUpProject()
      useRemote()
    })
    const text = await whenStep('branch_check を呼ぶ', () => textOf({ owner: 'a b', base: 'main' }))
    thenStepSync('repo の問題の文が返る', () => {
      expect(text).toBe('repo: a b/demo is not a repository name')
    })
  })

  it('プロジェクトに登録されていないリポジトリの Issue だと、repo の問題を返す', async () => {
    await explains('プロジェクトの設定に無いリポジトリを渡した場合のテストです。設定が無くても前提の判定を続け、`repo` と `base` の問題を並べることを確認します。')
    givenStepSync('プロジェクトの設定と、別のリポジトリを指す git の remote がある', () => {
      setUpProject()
      useRemote('acme/other')
    })
    const reads = { issues: [{ issue: { number: 7, title: '[Task] Issue 7', state: 'open', body: '', html_url: `${HOST}/acme/other/issues/7` } }], blocked_by: [{ issue: 'acme/other/7', result: { issues: [] } }] }
    const text = await whenStep('branch_check を呼ぶ', () => textOf({ repo: 'other', reads }))
    thenStepSync('repo と base の問題の文が返る', () => {
      expect(text).toContain('repo: acme/other is not in any project config')
      expect(text).toContain('base: develop_branch is not set for acme/other')
    })
  })
})
