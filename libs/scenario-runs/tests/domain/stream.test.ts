import { describe, expect, it } from 'vitest'

import { calledSkills, createdItems, permissionDenials, toolCalls } from '../../src/domain/stream.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

function assistant(...content: readonly unknown[]): unknown {
  return { type: 'assistant', message: { content } }
}

function user(...content: readonly unknown[]): unknown {
  return { type: 'user', message: { content } }
}

describe('createdItems', () => {
  it('issue_write の create と create_pull_request の結果から、作った Issue と PR の番号と題を集める', async () => {
    await explains('子のセッションの出力から、作成した Issue と PR を集めるテストです。JSON の結果と URL の結果の両方から番号を読み、失敗した呼び出しと create でない呼び出しを除くことを確認します。')
    const lines = givenStepSync('Issue の作成・PR の作成・失敗した作成・Issue の更新の呼び出しがある', () => [
      assistant(
        { type: 'tool_use', id: 'a', name: 'mcp__github__issue_write', input: { method: 'create', title: '[cuj 1097-ab12] 誤字' } },
        { type: 'tool_use', id: 'b', name: 'mcp__github__create_pull_request', input: { title: 'fix: [cuj 1097-ab12] 誤字' } },
        { type: 'tool_use', id: 'c', name: 'mcp__github__issue_write', input: { method: 'create', title: '失敗' } },
        { type: 'tool_use', id: 'd', name: 'mcp__github__issue_write', input: { method: 'update', title: '更新' } },
      ),
      user(
        { type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: '{"number":41,"url":"x"}' }] },
        { type: 'tool_result', tool_use_id: 'b', content: 'https://github.com/pecotcraft/pecot-sandbox/pull/42' },
        { type: 'tool_result', tool_use_id: 'c', content: 'error', is_error: true },
        { type: 'tool_result', tool_use_id: 'd', content: '{"number":7}' },
        { type: 'tool_result', tool_use_id: 'z', content: [{ type: 'image' }] },
      ),
      'text',
    ])
    const items = whenStepSync('作った Issue と PR を集める', () => createdItems(lines))
    thenStepSync('Issue 41 と PR 42 だけを返す', () => {
      expect(items).toEqual([
        { kind: 'issue', number: 41, title: '[cuj 1097-ab12] 誤字' },
        { kind: 'pull', number: 42, title: 'fix: [cuj 1097-ab12] 誤字' },
      ])
    })
  })

  it('結果に番号が無い作成の呼び出しは、集めない', async () => {
    await explains('子のセッションの出力から、作成した Issue を集めるテストです。結果の文字から番号を読めない場合に、その呼び出しを除くことを確認します。')
    const lines = givenStepSync('番号の無い結果を返した Issue の作成がある', () => [
      assistant({ type: 'tool_use', id: 'a', name: 'mcp__github__issue_write', input: { method: 'create' } }),
      user({ type: 'tool_result', tool_use_id: 'a', content: [{ type: 'text', text: '{"ok":true}' }] }),
    ])
    const items = whenStepSync('作った Issue を集める', () => createdItems(lines))
    thenStepSync('空を返す', () => {
      expect(items).toEqual([])
    })
  })
})

describe('permissionDenials', () => {
  it('result の行ごとの権限の拒否の件数を合計する', async () => {
    await explains('子のセッションの権限の拒否を数えるテストです。複数の result の行がある場合に、各行の `permission_denials` の件数を合計することを確認します。')
    const lines = givenStepSync('拒否が 1 件と 2 件の result の行がある', () => [
      { type: 'result', permission_denials: [{}] },
      { type: 'assistant' },
      { type: 'result', permission_denials: [{}, {}] },
      { type: 'result' },
    ])
    const count = whenStepSync('拒否を数える', () => permissionDenials(lines))
    thenStepSync('3 を返す', () => {
      expect(count).toBe(3)
    })
  })
})

describe('toolCalls', () => {
  it('Claude Code の tool_use と Copilot CLI の tool.execution_start を、名前と入力の組にそろえる', async () => {
    await explains('子の CLI のツールの呼び出しを読むテストです。Claude Code と Copilot CLI の両方の出力から、ツールの名前と入力を同じ形で返し、呼び出したスキルの名前も返すことを確認します。')
    const lines = givenStepSync('Claude Code の Skill と Copilot CLI の skill の呼び出しがある', () => [
      assistant({ type: 'tool_use', id: 'a', name: 'Skill', input: { skill: 'pecot-w:w-help' } }, { type: 'tool_use', id: 'b', name: 'Read' }),
      { type: 'tool.execution_start', data: { toolName: 'skill', arguments: { skill: 'w-quick' } } },
      { type: 'tool.execution_start', data: { toolName: 'bash' } },
      { type: 'tool.execution_start' },
    ])
    const result = whenStepSync('ツールの呼び出しとスキルを読む', () => ({ calls: toolCalls(lines), skills: calledSkills(lines) }))
    thenStepSync('4 つの呼び出しと 2 つのスキルを返す', () => {
      expect(result.calls).toEqual([
        { name: 'Skill', input: { skill: 'pecot-w:w-help' } },
        { name: 'Read', input: {} },
        { name: 'skill', input: { skill: 'w-quick' } },
        { name: 'bash', input: {} },
      ])
      expect(result.skills).toEqual(['pecot-w:w-help', 'w-quick'])
    })
  })
})
