/**
@module-tag component-integration
*/
// session_start の振る舞いを、ツールをプロセス内で呼んで確かめる。
import type * as FileSystem from 'node:fs'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { TOOLS } from '../../src/commands/registry.js'
import { useIsolatedEnvironment } from '../../../../../libs/workflow-core/tests/_helpers/environment.js'
import { gitForTest } from '../../../../../libs/workflow-core/tests/_helpers/git-repository.js'
import { callToolOnce } from '../_helpers/mcp-client.js'
import { prepareSession } from '../_helpers/session-case.js'
import { givenStepSync, thenStep, whenStep } from '../_helpers/step.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { runTool } from '../_helpers/command-harness.js'
import type { ToolResult } from '../_helpers/command-harness.js'

testFeature('PW-MCP-SESSION_START')

// 作成元の書き込みだけを、fs の境界で失敗させる
const failures = vi.hoisted(() => ({ writeBase: false }))
vi.mock('node:fs', async (importOriginal) => {
  const actual = await importOriginal<typeof FileSystem>()
  return {
    ...actual,
    writeFileSync: (file: string, content: string) => {
      if (failures.writeBase && file.endsWith('.pecot-base')) throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC', errno: -28, syscall: 'write' })
      actual.writeFileSync(file, content)
    },
  }
})

useIsolatedEnvironment()

beforeEach(() => {
  failures.writeBase = false
})

const SHA = '0123456789abcdef0123456789abcdef01234567'
const TITLE = '.pecot/state/.pecot-session-title'
const BASE = '.pecot/state/.pecot-base'

const START = { issue_ref: 'acme/demo/7', base: 'main', sha: SHA }

async function start(arguments_: Readonly<Record<string, unknown>> = {}): Promise<ToolResult> {
  return await runTool({ tool: 'session_start', arguments: { ...START, ...arguments_ } })
}

describe('session_start', () => {
  it.for([
    { name: 'issue_ref が owner/repo/N の形でない', arguments_: { issue_ref: 'demo#7' } },
    { name: 'stacked_on が owner/repo/N の形でない', arguments_: { stacked_on: '3' } },
    { name: 'sha が SHA の形でない', arguments_: { sha: 'abc123' } },
  ])('$name と、何も書かずに kind が invalid-input の失敗を返す', async ({ name, arguments_ }) => {
    await explains(`${name}場合のテストです。\`.pecot-base\` と \`.pecot-session-title\` を書き込まずに、\`kind\` が \`invalid-input\` の失敗を返すことを確認します。`)
    const input = givenStepSync<Parameters<typeof start>[0]>('session_start に渡す入力がある', () => arguments_)
    const result = await whenStep('session_start を呼ぶ', () => start(input))
    await thenStep('何も書かれず、kind が invalid-input の失敗が返る', () => {
      expect(result.isError).toBe(true)
      expect(result.structured['kind']).toBe('invalid-input')
      expect(result.read(BASE)).toBeUndefined()
      expect(result.read(TITLE)).toBeUndefined()
    })
  })

  it.for([
    { name: '作業ディレクトリを作成できない', obstacle: '.pecot/work', recorded: { repository: 'acme/demo', issue: 'acme/demo/7', base: 'main' } },
    { name: '前の作成元を削除できない', obstacle: `${BASE}/x`, recorded: {} },
    { name: '作業の Issue を記録できない', obstacle: `${TITLE}/x`, recorded: {} },
  ])('$name と、結果には記録できた項目だけを含めて、kind が other の失敗を返す', async ({ name, obstacle, recorded }) => {
    await explains(`${name}場合のテストです。結果に、記録できた項目だけを含めて、\`kind\` が \`other\` の失敗を返すことを確認します。`)
    const files = givenStepSync(`${obstacle} がファイルとして存在する`, () => ({ [obstacle]: 'x' }))
    const result = await whenStep('session_start を呼ぶ', () => runTool({ tool: 'session_start', arguments: START, files }))
    await thenStep('記録できた項目だけを含む、kind が other の失敗が返る', () => {
      const { kind, repository, issue, base, workDirectory } = result.structured
      expect(result.isError).toBe(true)
      expect({ kind, repository, issue, base, workDirectory }).toEqual({ kind: 'other', repository: undefined, issue: undefined, base: undefined, workDirectory: undefined, ...recorded })
    })
  })

  it('作成元を記録できないと、結果には作業の Issue だけを含めて、kind が other の失敗を返す', async () => {
    await explains('作業の Issue を記録した後に、作成元の書き込みが失敗した場合のテストです。結果に `base` を含めずに、`kind` が `other` の失敗を返し、作成元が記録されていないことを確認します。')
    givenStepSync('作成元の書き込みが、空き容量の不足で失敗する', () => {
      failures.writeBase = true
    })
    const result = await whenStep('session_start を呼ぶ', () => start({ stacked_on: 'acme/demo/3' }))
    await thenStep('作業の Issue だけを含む、kind が other の失敗が返る', () => {
      const { kind, detail, ...recorded } = result.structured
      expect(result.isError).toBe(true)
      expect(kind).toBe('other')
      expect(detail).toContain('could not record the base')
      expect(recorded).toEqual({ repository: 'acme/demo', issue: 'acme/demo/7' })
      expect(result.read(TITLE)).toBeDefined()
      expect(result.read(BASE)).toBeUndefined()
    })
  })

  it('取得済みのブランチの名前が origin/ で始まるなら、その名前の base を記録する', async () => {
    await explains('`origin/main` という名前のブランチが remote にある場合のテストです。remote の名前が付いた指定として拒否せずに、`origin/main` を作成元として記録することを確認します。')
    givenStepSync('origin から、origin/main という名前のブランチを取得している', () => {
      const { repository } = prepareSession()
      gitForTest(repository, ['update-ref', 'refs/remotes/origin/origin/main', 'HEAD'])
    })
    const result = await whenStep('base に origin/main を指定して session_start を呼ぶ', () => callToolOnce(TOOLS, 'session_start', { ...START, base: 'origin/main' }))
    await thenStep('origin/main が作成元になる', () => {
      expect(result.isError).toBe(false)
      expect(result.structured['base']).toBe('origin/main')
    })
  })

  it('base が 2 つ目の remote の名前で始まるなら、remote の名前を除いた base を案内する', async () => {
    await explains('remote が `origin` と `fork` の 2 つある場合のテストです。`fork/main` を指定すると、`kind` が `invalid-input` の失敗を返し、`main` を案内することを確認します。')
    givenStepSync('origin と fork の 2 つの remote がある', () => prepareSession({ remotes: { origin: 'https://ghes.example.com/acme/demo.git', fork: 'https://ghes.example.com/someone/demo.git' } }))
    const result = await whenStep('base に fork/main を指定して session_start を呼ぶ', () => callToolOnce(TOOLS, 'session_start', { ...START, base: 'fork/main' }))
    await thenStep('kind が invalid-input の失敗が返り、main を案内する', () => {
      expect(result.structured['kind']).toBe('invalid-input')
      expect(result.structured['detail']).toContain('base: "main"')
    })
  })
})
