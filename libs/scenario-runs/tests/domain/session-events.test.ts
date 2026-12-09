/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは tests/fixtures の list_events のページだけ */
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { sessionEventLines } from '../../src/domain/session-events.js'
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

  it('ccr の囲みの無いページと重なったページを読み、形の違う event を飛ばして時刻の順に 1 回ずつ並べる', async () => {
    await explains('スレッドの記録の読み取りのテストです。`ccr` の囲みの無いページ、同じ uuid の event が 2 つのページにある場合、uuid と時刻の無い event、形の違う event とページを渡した場合を確認します。形の違うものは飛ばし、uuid の同じ event は 1 回だけ、時刻の順に並べます。')
    const pages = givenStepSync('3 種類のページ（ccr の囲み無し・重なり・形の違い）を用意する', () => [
      { data: [
        { created_at: '2026-12-09T00:00:02Z', assistant: { uuid: 'b', message: { content: [] } } },
        { created_at: '2026-12-09T00:00:01Z', system: { uuid: 'a', internal_anthropic_catchall: { subtype: 'init' } } },
        { created_at: '2026-12-09T00:00:03Z', unknown: { uuid: 'x' } },
        'not an event',
      ] },
      { ccr: { data: [{ created_at: '2026-12-09T00:00:02Z', assistant: { uuid: 'b', message: { content: [] } } }, { user: { message: 'no uuid' } }] } },
      { ccr: { data: 'not an array' } },
      'not a page',
    ])
    const lines = whenStepSync('ページを行の並びに直す', () => sessionEventLines(pages))
    thenStepSync('時刻の無い event を先頭に、init・assistant を 1 回ずつ並べる', () => {
      expect(lines).toEqual([
        { type: 'user', message: 'no uuid' },
        { type: 'system', subtype: 'init' },
        { type: 'assistant', uuid: 'b', message: { content: [] } },
      ])
    })
  })
})
