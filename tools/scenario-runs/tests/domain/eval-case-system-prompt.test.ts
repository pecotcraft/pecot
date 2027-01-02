/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { evalCaseFiles } from '../../src/domain/eval-case.js'
import type { EvalCaseInput } from '../../src/domain/eval-case.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

describe('evalCaseFiles の append_system_prompt', () => {
  it('システムプロンプトに足す文を、空行でつないで prompt.md の append_system_prompt に書く', async () => {
    await explains('eval のケースの作り方のテストです。Given がシステムプロンプトに足す文を 2 つ持つ場合に、prompt.md の frontmatter に 1 つの文字列で書くことを確認します。')
    const input = givenStepSync('システムプロンプトに足す文を 2 つ持つ Scenario がある', (): EvalCaseInput => ({
      name: 'plan-comment',
      request: '計画は届いていますか',
      givens: [],
      outcomes: [{ text: 'チャットに投稿する' }],
      scaffolds: [],
      mocks: [],
      systemPrompts: ['あなたは coordinator です。', '返事は post_message で投稿します。'],
    }))
    const files = whenStepSync('ケースのファイルを作る', () => evalCaseFiles(input))
    thenStepSync('frontmatter の append_system_prompt に 2 つの文がある', () => {
      const key = 'append_system_prompt: '
      const line = (files.get('prompt.md') ?? '').split('\n').find(text => text.startsWith(key)) ?? ''
      expect(JSON.parse(line.slice(key.length))).toBe(input.systemPrompts?.join('\n\n'))
    })
  })
})
