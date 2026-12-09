/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは tests/fixtures の list_events のページだけ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { sessionEventLines, sessionTurns } from '../../src/domain/session-events.js'
import { calledSkills, toolCalls } from '../../src/domain/stream.js'
import { explains } from '../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

function page(name: string): unknown {
  return JSON.parse(readFileSync(path.join(import.meta.dirname, '..', 'fixtures', `${name}.json`), 'utf8'))
}

describe('sessionEventLines', () => {
  it('スレッドの記録の list_events のページを、stream-json と同じ行の並びにする', async () => {
    await explains('スレッドの記録の読み取りのテストです。試しのスレッドの `list_events` の 1 ページ（system の init・assistant・user・result）を、stream-json と同じ行の並びに直すことを確認します。直した行から、呼んだスキルと tool の呼び出しを、子のセッションと同じ関数で読めます。')
    const pages = givenStepSync('試しのスレッドの list_events の結果 1 ページを fixture に保存してある', () => [page('thread-events')])
    const lines = whenStepSync('ページを行の並びに直す', () => sessionEventLines(pages))
    thenStepSync('init の行が plugins と mcp_servers を持ち、Skill の tool_use とその tool_result が同じ順に並ぶ', () => {
      expect(lines).toMatchObject([
        {
          type: 'system',
          subtype: 'init',
          plugins: [{ name: 'pecot-w', path: '/home/user/pecot/plugins/pecot-workflow' }, { name: 'pecot-c' }],
          mcp_servers: [{ name: 'hearthbot' }, { name: 'plugin:pecot-w:pecot-workflow' }, { name: 'GitHub-projects', status: 'connected' }],
        },
        { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'toolu_01GLvyJyBopAQmQty8zcsxB7', name: 'Skill' }] } },
        { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_01GLvyJyBopAQmQty8zcsxB7' }] } },
        { type: 'result', subtype: 'success' },
      ])
      expect(calledSkills(lines)).toEqual(['pecot-w:w-help'])
      expect(toolCalls(lines)).toEqual([{ name: 'Skill', input: { args: 'サブエージェントのモデルの選び方を教えてください', skill: 'pecot-w:w-help' } }])
    })
  })
})

describe('sessionTurns', () => {
  it('発言の wake ごとに行を分け、合成の wake とスキルの本文では分けない', async () => {
    await explains('スレッドの記録を依頼ごとに分けるテストです。人か coordinator の発言の wake の行で分け、合成の wake の行と、スキルの本文の行では分けないことを確認します。')
    const lines = givenStepSync('文脈・発言・合成の wake・スキルの本文・次の発言の行がある', () => [
      { type: 'user', isSynthetic: true, message: { content: '<session-context>' } },
      { type: 'user', wake_envelope: {}, message: { content: '<wake>1</wake>' } },
      { type: 'user', wake_envelope: {}, isSynthetic: true, message: { content: '<wake>status</wake>' } },
      { type: 'user', isSynthetic: true, message: { content: [{ type: 'text', text: 'スキルの本文' }] } },
      { type: 'result' },
      { type: 'user', wake_envelope: {}, message: { content: '<wake>2</wake>' } },
      { type: 'result' },
    ])
    const turns = whenStepSync('依頼ごとに分ける', () => sessionTurns(lines))
    thenStepSync('2 つの依頼に分け、最初の発言より前の行を数えない', () => {
      expect(turns.map(turn => turn.length)).toEqual([4, 2])
    })
  })
})
