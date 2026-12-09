import { describe, expect, it } from 'vitest'

import { closeCreated, readSandbox } from '../../src/infra/sandbox-snapshot.js'
import type { ToolCaller } from '../../src/infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../../src/infra/sandbox-target.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

const TARGET: SandboxTarget = { owner: 'pecotcraft', repo: 'pecotcraft/pecot-sandbox', projectNumber: 3, issue: 1097, titlePrefix: '[cuj 1097-ab12]', branchPrefix: 'cuj/1097-ab12' }

interface Call { readonly name: string, readonly arguments_: Readonly<Record<string, unknown>> }

// ツールの名前ごとに、呼ばれた順の応答を返す偽の公式の MCP
function fakeGithub(responses: Readonly<Record<string, readonly unknown[]>>): { github: ToolCaller, calls: Call[] } {
  const calls: Call[] = []
  const github: ToolCaller = {
    call: (name, arguments_) => {
      const index = calls.filter(call => call.name === name).length
      calls.push({ name, arguments_ })
      const value = new Map(Object.entries(responses)).get(name)?.at(index)
      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value)
    },
  }
  return { github, calls }
}

describe('readSandbox', () => {
  it('main の先頭と、作った Issue の番号で終わるブランチと、Issue・PR の状態とボードの欄を読む', async () => {
    await explains('検証用のリポとボードの状態を読むテストです。ブランチの一覧を最後のページまで読み、作った Issue の番号で終わるブランチ・Issue と PR の状態・接頭辞で絞ったボードの欄を返すことを確認します。')
    const fake = givenStepSync('ブランチが 2 ページあり、ボードのカードが 2 ページある', () => fakeGithub({
      list_branches: [
        [...Array.from({ length: 99 }, (_, index) => ({ name: `other-${String(index)}`, sha: 'x' })), { name: 'main', sha: 'm1' }],
        [{ name: 'claude/thread/41', sha: 'b1' }, { name: 'feat/x/410', sha: 'b2' }, 'broken'],
      ],
      projects_list: [
        { items: { items: [{ content: { number: 41, repository: 'pecotcraft/pecot-sandbox' }, fields: [{ name: 'pecot-status', value: { name: 'Active' } }, { name: 'Status' }] }], pageInfo: { hasNextPage: true, nextCursor: 'c1' } } },
        { items: { items: [{ content: { number: 42, repository: 'pecotcraft/other' }, fields: [] }, 'broken'], pageInfo: { hasNextPage: false } } },
      ],
      issue_read: [{ title: '[cuj 1097-ab12] 誤字', state: 'open' }, 'not json'],
    }))
    const state = await whenStep('作った Issue 41 と PR 42 の状態を読む', () => readSandbox(fake.github, TARGET, [{ kind: 'issue', number: 41, title: 't' }, { kind: 'pull', number: 42, title: 'p' }]))
    thenStepSync('main の先頭・Issue 41 のブランチ・欄の値を返し、ボードを接頭辞の後ろの文字で絞る', () => {
      expect(state).toEqual({
        mainSha: 'm1',
        branches: [{ name: 'claude/thread/41', sha: 'b1' }],
        issues: [{ number: 41, title: '[cuj 1097-ab12] 誤字', state: 'open', fields: { 'pecot-status': 'Active' } }],
        pulls: [{ number: 42, title: 'p', state: 'unknown', fields: {} }],
      })
      expect(fake.calls.filter(call => call.name === 'projects_list').map(call => [call.arguments_['query'], call.arguments_['after']])).toEqual([['1097-ab12', undefined], ['1097-ab12', 'c1']])
    })
  })

  it('作ったものが無いと、ボードを読まずに main の先頭だけを返す', async () => {
    await explains('検証用のリポの状態を読むテストです。子のセッションが Issue と PR を作っていない場合に、ボードを読まずに `main` の先頭だけを返すことを確認します。')
    const fake = givenStepSync('main の無いブランチの一覧がある', () => fakeGithub({ list_branches: ['not array'] }))
    const state = await whenStep('作ったもの無しで状態を読む', () => readSandbox(fake.github, TARGET, []))
    thenStepSync('空の状態を返し、ボードを読まない', () => {
      expect(state).toEqual({ mainSha: '', branches: [], issues: [], pulls: [] })
      expect(fake.calls.map(call => call.name)).toEqual(['list_branches'])
    })
  })
})

describe('closeCreated', () => {
  it('作った Issue と PR を閉じ、閉じられなかったものの番号と理由を返す', async () => {
    await explains('検証用の書き込みの片付けのテストです。作った Issue は対象外の理由で、PR はそのまま閉じ、失敗した呼び出しの番号と理由を返すことを確認します。')
    const fake = givenStepSync('Issue の更新が 2 回目に失敗する', () => fakeGithub({ issue_write: [{}, new Error('forbidden')], update_pull_request: [{}] }))
    const failures = await whenStep('Issue 2 件と PR 1 件を閉じる', () => closeCreated(fake.github, TARGET, [
      { kind: 'issue', number: 41, title: 'a' },
      { kind: 'pull', number: 42, title: 'b' },
      { kind: 'issue', number: 43, title: 'c' },
    ]))
    thenStepSync('PR を閉じ、Issue 43 の失敗を返す', () => {
      expect(failures).toEqual(['#43: forbidden'])
      expect(fake.calls.map(call => [call.name, call.arguments_['state']])).toEqual([['issue_write', 'closed'], ['update_pull_request', 'closed'], ['issue_write', 'closed']])
    })
  })
})
