/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { calledSkills, permissionDenials, toolCalls } from '../../src/domain/stream.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

function assistant(...content: readonly unknown[]): unknown {
  return { type: 'assistant', message: { content } }
}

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
  it('tool_use を名前と入力の組にそろえ、Skill の呼び出しからスキルの名前を返す', async () => {
    await explains('子のセッションのツールの呼び出しを読むテストです。stream-json の tool_use から、ツールの名前と入力の組と、呼び出したスキルの名前を返すことを確認します。')
    const lines = givenStepSync('Skill と Read の呼び出しがある', () => [
      assistant({ type: 'tool_use', id: 'a', name: 'Skill', input: { skill: 'pecot-w:w-help' } }, { type: 'tool_use', id: 'b', name: 'Read' }),
    ])
    const result = whenStepSync('ツールの呼び出しとスキルを読む', () => ({ calls: toolCalls(lines), skills: calledSkills(lines) }))
    thenStepSync('2 つの呼び出しと 1 つのスキルを返す', () => {
      expect(result.calls).toEqual([
        { name: 'Skill', input: { skill: 'pecot-w:w-help' } },
        { name: 'Read', input: {} },
      ])
      expect(result.skills).toEqual(['pecot-w:w-help'])
    })
  })
})
