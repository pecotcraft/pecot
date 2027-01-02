/**
@module-tag component
*/
// テンプレートの resource（resources/list・resources/read）と、initialize で返す capabilities・instructions を確かめる。
import { ProtocolError } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'

import { TOOLS } from '../../src/commands/registry.js'
import { templateFile } from '../../src/infra/template-store.js'
import { readTextFile } from '@pecot/workflow-core/infra/text-file.js'
import { createMcpServer, instructionsOf, MCP_INSTRUCTIONS } from '../../src/mcp/server.js'
import { connectInMemory } from '../_helpers/mcp-client.js'
import type { ConnectedClient } from '../_helpers/mcp-client.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'

testFeature('PW-MCP-COMMON')

const INVALID_PARAMS = -32_602

type TemplateKind = 'comment' | 'issue' | 'pr'

const TEMPLATES: readonly { readonly kind: TemplateKind, readonly name: string }[] = [
  { kind: 'comment', name: 'plan' },
  { kind: 'comment', name: 'merge-diff' },
  { kind: 'comment', name: 'review-findings' },
  { kind: 'comment', name: 'review-resolution' },
  { kind: 'comment', name: 'precede-notify' },
  { kind: 'issue', name: 'task' },
  { kind: 'issue', name: 'bug' },
  { kind: 'issue', name: 'epic' },
  { kind: 'issue', name: 'tracker' },
  { kind: 'issue', name: 'task-implement' },
  { kind: 'pr', name: 'create' },
]

const opened: ConnectedClient[] = []

async function captureError(action: () => Promise<unknown>): Promise<unknown> {
  let caught: unknown
  try {
    await action()
  }
  catch (error: unknown) {
    caught = error
  }
  return caught
}

async function connect(unavailableReason?: string): Promise<ConnectedClient> {
  const connected = await connectInMemory(createMcpServer(TOOLS, { unavailableReason }))
  opened.push(connected)
  return connected
}

afterEach(async () => {
  await Promise.all(opened.splice(0).map(async (connected) => {
    await connected.close()
  }))
})

describe('initialize', () => {
  it('つなぐと、capabilities に resources を持ち、テンプレートの使い方を instructions に返す', async () => {
    await explains('MCP サーバへ接続したときに返す、capabilities と instructions のテストです。capabilities に `resources` が含まれることを確認します。instructions に、テンプレートの URI と、書く前に通すツール・公式の GitHub MCP のツールの名前が含まれることも確認します。')
    const { client } = await givenStep('MCP サーバが起動している', async () => await connect())
    const received = whenStepSync('capabilities と instructions を取得する', () => ({ capabilities: client.getServerCapabilities(), instructions: client.getInstructions() }))
    thenStepSync('capabilities に resources が含まれ、instructions にテンプレートの使い方が含まれる', () => {
      expect(received.capabilities).toHaveProperty('resources')
      expect(received.instructions).toBe(MCP_INSTRUCTIONS)
      const named = ['pecot-template://', 'issue_check', 'issue_write', 'issue_dependency_write', 'add_issue_comment', 'update_issue_comment', 'pr_check', 'create_pull_request', 'update_pull_request']
      expect(named.filter(name => !MCP_INSTRUCTIONS.includes(name))).toEqual([])
    })
  })
})

describe('instructionsOf', () => {
  it('git の外のセッションなら、Git の外であることと directory の候補を instructions に足す', async () => {
    await explains('サーバの instructions を作成する `instructionsOf` のテストです。セッションが Git の外の場合に、その旨と直下の Git リポジトリの候補が加わることを確認します。')
    const options = givenStepSync('Git の外のセッションのディレクトリと、直下のリポジトリの候補がある', () => ({ sessionDirectoryOutsideGit: '/home/user', repositoryCandidates: [{ directory: '/home/user/pecot', repository: 'pecotcraft/pecot' }, { directory: '/home/user/scratch' }] }))
    const { withCandidates, withoutCandidates } = whenStepSync('候補のある場合と無い場合の instructions を作る', () => ({
      withCandidates: instructionsOf(options),
      withoutCandidates: instructionsOf({ sessionDirectoryOutsideGit: options.sessionDirectoryOutsideGit }),
    }))
    thenStepSync('Git の外であることと候補が加わり、条件が無ければ加わらない', () => {
      expect(withCandidates).toBe(`${MCP_INSTRUCTIONS} The session directory /home/user is not in a Git repository. Git repositories directly under /home/user: /home/user/pecot (pecotcraft/pecot), /home/user/scratch.`)
      expect(withoutCandidates).toBe(`${MCP_INSTRUCTIONS} The session directory /home/user is not in a Git repository.`)
      expect(instructionsOf({})).toBe(MCP_INSTRUCTIONS)
    })
  })
})

describe('resources/list', () => {
  it('一覧を読むと、11 本のテンプレートの URI・名前・Markdown の MIME 型を返す', async () => {
    await explains('テンプレートの一覧を取得する（`resources/list`）テストです。11 本のテンプレートの URI・名前・MIME 型（`text/markdown`）が返り、すべてに説明が付いていることを確認します。')
    const { client } = await givenStep('MCP サーバが起動している', async () => await connect())
    const { resources } = await whenStep('テンプレートの一覧を取得する', async () => await client.listResources())
    thenStepSync('11 本のテンプレートの URI・名前・MIME 型が返り、すべてに説明が付いている', () => {
      expect(resources.map(resource => ({ uri: resource.uri, name: resource.name, mimeType: resource.mimeType }))).toEqual(
        TEMPLATES.map(({ kind, name }) => ({ uri: `pecot-template://${kind}/${name}`, name: `${kind}/${name}`, mimeType: 'text/markdown' })),
      )
      expect(resources.every(resource => (resource.description ?? '') !== '')).toBe(true)
    })
  })
})

describe('resources/read', () => {
  it.for(TEMPLATES)('$kind の $name を読むと、配布するテンプレートのファイルと同じ中身を返す', async ({ kind, name }) => {
    await explains(`テンプレート（\`pecot-template://${kind}/${name}\`）を読み取る（\`resources/read\`）テストです。返る内容が、配布するテンプレートのファイルの中身と一致することを確認します。`)
    const { client } = await givenStep('MCP サーバが起動している', async () => await connect())
    const uri = `pecot-template://${kind}/${name}`
    const { contents } = await whenStep('テンプレートを読み取る', async () => await client.readResource({ uri }))
    thenStepSync('配布するテンプレートのファイルと同じ中身が返る', () => {
      expect(contents).toEqual([{ uri, mimeType: 'text/markdown', text: readTextFile(templateFile(kind, name)) }])
    })
  })

  it('存在しない URI を読むと、-32602 のエラーを返す', async () => {
    await explains('存在しない URI を読み取ろうとした場合に、エラーコード `-32602` の `ProtocolError` が返ることを確認します。')
    const { client } = await givenStep('MCP サーバが起動している', async () => await connect())
    const error = await whenStep('存在しない URI を読み取る', async () => await captureError(async () => await client.readResource({ uri: 'pecot-template://comment/none' })))
    thenStepSync('-32602 の ProtocolError が返る', () => {
      expect(error).toBeInstanceOf(ProtocolError)
      expect(error).toMatchObject({ code: INVALID_PARAMS })
    })
  })

  it('ツールを使えない状態でも、テンプレートは読める', async () => {
    await explains('ツールを使えない状態（ワークスペースが信頼されていない状態）で接続した場合のテストです。それでもテンプレートを読み取れ、配布するテンプレートの中身が返ることを確認します。')
    const { client } = await givenStep('ツールを使えない状態で MCP サーバが起動している', async () => await connect('the workspace is not trusted'))
    const { contents } = await whenStep('テンプレートを読み取る', async () => await client.readResource({ uri: 'pecot-template://comment/plan' }))
    thenStepSync('配布するテンプレートのファイルと同じ中身が返る', () => {
      expect(contents).toEqual([{ uri: 'pecot-template://comment/plan', mimeType: 'text/markdown', text: readTextFile(templateFile('comment', 'plan')) }])
    })
  })
})
