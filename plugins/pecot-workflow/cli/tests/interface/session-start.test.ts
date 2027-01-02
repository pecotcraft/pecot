/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 見るのは一時リポ配下だけ */
// session_start の振る舞いを、ツールをプロセス内で呼んで確かめる。
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { verifies } from '../_helpers/verifies.js'
import { runTool } from '../_helpers/command-harness.js'
import type { ToolResult } from '../_helpers/command-harness.js'

testFeature('PW-MCP-SESSION_START')

useIsolatedEnvironment()

const SHA = '0123456789abcdef0123456789abcdef01234567'
const TITLE = '.pecot/state/.pecot-session-title'
const BASE = '.pecot/state/.pecot-base'

const START = { issue_ref: 'acme/demo/7', base: 'main', sha: SHA, title: '[Task] 見本の Issue' }

async function start(arguments_: Readonly<Record<string, unknown>> = {}): Promise<ToolResult> {
  return await runTool({ tool: 'session_start', arguments: { ...START, ...arguments_ } })
}

describe('session_start', () => {
  it('issue_ref・base・sha を渡すと、.pecot-base・作業ディレクトリ・セッション名を書く', async (context) => {
    await verifies(context, 'PW-SESSION-START-01')
    await explains('`link-branch` で作ったブランチの `issue_ref`・`base`・`sha` を渡した場合のテストです。`.pecot-base` と作業ディレクトリとセッション名を書き込むことを確認します。')
    const input = givenStepSync('link-branch で作ったブランチの issue_ref・base・sha がある', () => START)
    const result = await whenStep('session_start を呼ぶ', () => start(input))
    await thenStep('結果が期待どおりで、.pecot-base・セッション名・作業ディレクトリが書かれている', () => {
      expect(result.isError).toBe(false)
      expect(result.structured).toEqual({ repository: 'acme/demo', base: 'main', issue: 'acme/demo/7', workDirectory: path.join(result.directory, '.pecot/work/7') })
      expect(result.read(BASE)).toBe(`main ${SHA}`)
      expect(result.read(TITLE)).toBe('#7 見本の Issue')
      expect(existsSync(path.join(result.directory, '.pecot/work/7'))).toBe(true)
    })
  })

  it('stacked_on を渡すと、.pecot-base にスタック先の Issue を書き、stackedOn にその番号を入れる', async (context) => {
    await verifies(context, 'PW-SESSION-START-02')
    await explains('`branch_check` が返した `stacked_on` を渡した場合のテストです。`.pecot-base` にスタック先の Issue を書き込み、結果の `stackedOn` にその番号を入れることを確認します。')
    const input = givenStepSync<Parameters<typeof start>[0]>('session_start に渡す入力がある', () => ({ base: 'feat/3', stacked_on: 'acme/demo/3' }))
    const result = await whenStep('session_start を呼ぶ', () => start(input))
    await thenStep('.pecot-base にスタック先の Issue を書き、stackedOn にその番号が入る', () => {
      expect(result.structured).toMatchObject({ base: 'feat/3', stackedOn: 3 })
      expect(result.read(BASE)).toBe(`feat/3 ${SHA} acme/demo#3`)
    })
  })

  it.for([
    { name: 'issue_ref が owner/repo/N の形でない', arguments_: { issue_ref: 'demo#7' } },
    { name: 'stacked_on が owner/repo/N の形でない', arguments_: { stacked_on: '3' } },
    { name: 'sha が SHA の形でない', arguments_: { sha: 'abc123' } },
  ])('$name と、何も書かずに kind が invalid-input の失敗を返す', async ({ name, arguments_ }, context) => {
    await verifies(context, 'PW-SESSION-START-05')
    await explains(`${name}場合のテストです。\`.pecot-base\` とセッション名を書き込まずに、\`kind\` が \`invalid-input\` の失敗を返すことを確認します。`)
    const input = givenStepSync<Parameters<typeof start>[0]>('session_start に渡す入力がある', () => arguments_)
    const result = await whenStep('session_start を呼ぶ', () => start(input))
    await thenStep('何も書かれず、kind が invalid-input の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured['kind']).toBe('invalid-input')
      expect(result.read(BASE)).toBeUndefined()
      expect(result.read(TITLE)).toBeUndefined()
    })
  })
})
