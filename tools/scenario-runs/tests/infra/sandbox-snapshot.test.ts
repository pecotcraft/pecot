/**
@module-tag component-integration
*/
import { describe, expect, it } from 'vitest'

import { closeCreated } from '../../src/infra/sandbox-snapshot.js'
import type { ToolCaller } from '../../src/infra/sandbox-snapshot.js'
import type { SandboxTarget } from '../../src/infra/sandbox-target.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-COMMON')

const TARGET: SandboxTarget = { owner: 'pecotcraft', repo: 'pecotcraft/pecot-sandbox', projectNumber: 3, issue: 1097, titlePrefix: '[cuj 1097-ab12]', branchPrefix: 'cuj/1097-ab12' }

interface Call { readonly name: string, readonly arguments_: Readonly<Record<string, unknown>> }

// ツールの名前ごとに、呼ばれた順の応答を返す公式の MCP のテストダブル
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
