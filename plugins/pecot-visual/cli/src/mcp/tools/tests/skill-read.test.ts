/**
@module-tag component-integration
*/
// skill_read のテスト。代表の例は features/pv-mcp-skill-read.feature が確かめる。ここでは、すべてのファイルと、URI の書き方の違いを確かめる。
import type { CallToolResult } from '@modelcontextprotocol/client'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AttachingClient } from '../../../../tests/_helpers/attaching-client.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { serveDefaultInProcess, type InProcessServer } from '../../../../tests/_helpers/in-process-server.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { sourceSkills } from '../../../../tests/_helpers/skill-files.js'
import { givenStepSync, thenStep, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SKILL_READ')

const EVIDENCE_MANIFEST = 'skill://v-evidence/SKILL.md'

function detailOf(structuredContent: unknown): string {
  return isRecord(structuredContent) ? String(structuredContent['detail']) : ''
}

describe('skill_read', () => {
  const client = new AttachingClient({ name: 'skill-read-test', version: '0.0.0' })
  let server: InProcessServer | undefined

  beforeAll(async () => {
    server = await serveDefaultInProcess()
    await client.connect(server.clientTransport)
  })

  afterAll(async () => {
    await client.close()
    await server?.handle.close()
  })

  async function read(uri: string): Promise<CallToolResult> {
    return await client.callTool({ name: 'skill_read', arguments: { uri } })
  }

  it.each(sourceSkills().flatMap(skill => skill.files.keys().toArray()))('%s の内容と MIME タイプが、resources/read と一致する', async (uri) => {
    await explains('`skill_read` のテストです。同じ URI を `skill_read` と `resources/read` で読み出した場合に、`contents` の `uri`・`mimeType`・`text` が一致することを確認します。')
    givenStepSync('スキルを読み込んだ MCP サーバに接続している', () => client)
    const result = await whenStep('skill_read で読み出す', async () => await read(uri))
    await thenStep('contents が、resources/read の contents と一致する', async () => {
      const { contents } = await client.readResource({ uri })
      expect(result.structuredContent).toEqual({ contents })
    })
  })

  it.each(sourceSkills())('$uri の結果に、そのスキルのほかのすべてのファイルの resource_link がある', async (skill) => {
    await explains('`skill_read` のテストです。`SKILL.md` を読み出した場合に、同じスキルのほかのファイルだけが、`resource_link` に過不足なく並ぶことを確認します。')
    givenStepSync('スキルを読み込んだ MCP サーバに接続している', () => client)
    const { content } = await whenStep('SKILL.md を読み出す', async () => await read(skill.uri))
    thenStepSync('resource_link の URI が、SKILL.md を除くすべてのファイルの URI と一致する', () => {
      const linked = content.filter(block => block.type === 'resource_link').map(link => link.uri)
      expect(new Set(linked)).toEqual(new Set(skill.files.keys().filter(uri => uri !== skill.uri)))
    })
  })

  it('途中に `.` を含む URI は、正規化した URI のファイルとして読み出す', async () => {
    await explains('`skill_read` のテストです。相対パスを単純に連結した、`.` を含む URI を指定した場合に、正規化した URI のファイルを返すことを確認します。')
    const uri = givenStepSync('`.` を含む URI がある', () => 'skill://v-evidence/./SKILL.md')
    const result = await whenStep('skill_read で読み出す', async () => await read(uri))
    thenStepSync('正規化した URI のファイルが返る', () => {
      expect(result.structuredContent).toMatchObject({ contents: [{ uri: EVIDENCE_MANIFEST }] })
    })
  })

  it.each(['SKILL.md', '', 'skill://', 'skill://v-unknown/SKILL.md', 'file:///etc/hostname'])('スキルの URI ではない `%s` を指定すると、すべてのスキルの URI を案内する', async (uri) => {
    await explains('`skill_read` のテストです。URI として解析できない値と、スキルの URI ではない値を指定した場合に、`skill-resource-not-found` のエラーになることを確認します。案内する URI は、すべてのスキルの URI だけです。')
    givenStepSync('スキルを読み込んだ MCP サーバに接続している', () => client)
    const result = await whenStep('skill_read で読み出す', async () => await read(uri))
    thenStepSync('エラーになり、detail に並ぶ URI が、すべてのスキルの SKILL.md の URI と一致する', () => {
      expect(result).toMatchObject({ isError: true, structuredContent: { kind: 'skill-resource-not-found' } })
      const listed = detailOf(result.structuredContent).split('\n').filter(line => line.startsWith('- ')).map(line => line.slice(2))
      expect(listed).toEqual(sourceSkills().map(skill => skill.uri))
    })
  })
})
