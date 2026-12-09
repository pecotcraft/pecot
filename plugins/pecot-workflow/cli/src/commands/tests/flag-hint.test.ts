// 入力の誤りの文が、ツールの入力名で案内すること
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { step, stepSync } from '../../../tests/_helpers/step.js'

import { useIsolatedEnvironment } from '../../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { runTool } from '../../../tests/_helpers/command-harness.js'

useIsolatedEnvironment()

describe('入力の誤りの文の入力名', () => {
  it.for([
    { name: 'session_finish', tool: 'session_finish', input: { pr_ref: '7', reads: { pull_request: {} } } },
  ])('git の外で $name に短縮形を渡すと、repo を案内して止める', async ({ tool, input }) => {
    await explains('git リポジトリの外で、Issue や PR の番号だけを指定した場合のテストです。`session_finish` に短縮形の `7` を渡した場合に、`repo` の指定を案内する失敗を返し、API を呼ばないことを確認します。')
    const result = await step('git の外で短縮形を渡してツールを呼ぶ', async () => await runTool({ tool, arguments: input, remote: false }))
    stepSync('失敗の detail を比べる', () => {
      expect(result.isError).toBe(true)
      expect(result.structured['detail']).toBe('the short form \'N\' needs a base_repo: pass repo: <owner/repo> or use the full form \'owner/repo/N\'')
    })
  })
})
