/**
@module-tag component-integration
*/
// workflow_install の入力の誤りの案内を、MCP のツールをプロセス内で呼んで確かめる。Rule のシナリオは features/pw-mcp-workflow-install.feature にある
import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { runTool } from '../_helpers/command-harness.js'
import type { ToolResult } from '../_helpers/command-harness.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'

testFeature('PW-MCP-WORKFLOW_INSTALL')

useIsolatedEnvironment()

const DESTINATION = '.github/workflows/pecot-review.yml'

async function install(argumentsOfTool: Readonly<Record<string, unknown>>): Promise<ToolResult> {
  return await runTool({ tool: 'workflow_install', arguments: { name: 'review', ...argumentsOfTool }, config: false })
}

describe('workflow_install', () => {
  it('名前がワークフローの一覧に存在しないと、一覧の名前を detail に含めて invalid-input の失敗を返す', async () => {
    await explains('存在しないワークフローの名前（`deploy`）を指定した場合のテストです。`invalid-input` の失敗が返り、`detail` に不明なワークフローであることと、指定できる名前の一覧が含まれることを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({ name: 'deploy' }))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('一覧の名前を detail に含む invalid-input の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'invalid-input' })
      expect(result.structured['detail']).toContain('unknown workflow template: deploy')
      expect(result.structured['detail']).toContain('available: board-sync, review, handoff, github-ops')
    })
  })

  it('check と force を一緒に渡すと、何も書かずに invalid-input の失敗を返す', async () => {
    await explains('`check` と `force` を同時に指定した場合のテストです。ファイルを書き出さず、`invalid-input` の失敗が返ることを確認します。')
    const input = givenStepSync<Parameters<typeof install>[0]>('workflow_install に渡す入力がある', () => ({ check: true, force: true }))
    const result = await whenStep('workflow_install を呼ぶ', () => install(input))
    await thenStep('何も書かれず、invalid-input の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured).toMatchObject({ kind: 'invalid-input', detail: 'check cannot be used with force' })
      expect(result.read(DESTINATION)).toBeUndefined()
    })
  })
})
