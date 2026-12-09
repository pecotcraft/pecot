/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { Client, InMemoryTransport } from '@modelcontextprotocol/client'
import { describe, expect, it, onTestFinished } from 'vitest'

import { createStubServer, readFixture } from '../../src/stub/mcp-stub.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

const HEARTHBOT = path.resolve(import.meta.dirname, '../../src/stub/fixtures/hearthbot-tools.json')
const REMOTE = path.resolve(import.meta.dirname, '../../src/stub/fixtures/claude-code-remote-tools.json')

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-stub-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

async function connect(fixture: string, log: string, responses?: string): Promise<Client> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair()
  const server = createStubServer({ fixture, log, responses })
  const client = new Client({ name: 'test', version: '0.0.0' })
  await server.connect(serverTransport)
  await client.connect(clientTransport)
  onTestFinished(async () => {
    await client.close()
  })
  return client
}

function texts(result: { readonly content: unknown }): string[] {
  const blocks: readonly unknown[] = Array.isArray(result.content) ? result.content : []
  return blocks.map(block => (typeof block === 'object' && block !== null && 'text' in block && typeof block.text === 'string' ? block.text : ''))
}

describe('createStubServer', () => {
  it('本物の定義を写した fixture のツールを一覧に返し、呼び出しを 1 行ずつ記録する', async () => {
    await explains('決定のカードの代役の MCP サーバのテストです。fixture のツールの名前を一覧に返し、呼び出しの名前と引数を記録のファイルに 1 行ずつ追記することを確認します。')
    const log = givenStepSync('代役を hearthbot の fixture で起動する', () => path.join(temporaryDirectory(), 'calls.jsonl'))
    const { names, first } = await whenStep('ツールの一覧を読み、request_decision を呼び出す', async () => {
      const client = await connect(HEARTHBOT, log)
      const listed = await client.listTools()
      const result = await client.callTool({ name: 'request_decision', arguments: { question: '計画を承認しますか' } })
      return { names: listed.tools.map(tool => tool.name), first: texts(result) }
    })
    thenStepSync('一覧に request_decision と start_thread があり、呼び出しが記録される', () => {
      expect(names).toEqual(expect.arrayContaining(['request_decision', 'post_message', 'start_thread']))
      expect(JSON.parse(first[0] ?? '{}')).toEqual({ ok: true, message_id: 'cmsg_stub_1' })
      const lines = readFileSync(log, 'utf8').trim().split('\n').map((line): unknown => JSON.parse(line))
      expect(lines).toEqual([expect.objectContaining({ server: 'hearthbot', tool: 'request_decision', arguments: { question: '計画を承認しますか' } })])
    })
  })

  it('応答のファイルに配列があると、呼び出しの順に返し、尽きたら最後の値を繰り返す', async () => {
    await explains('代役の MCP サーバの応答のテストです。応答のファイルの配列を呼び出しの順に返し、文字列・結果の形・ほかの値のどれも結果の形にして返すことを確認します。')
    const files = givenStepSync('list_triggers に 2 つの応答と、get_trigger に結果の形の応答を書く', () => {
      const directory = temporaryDirectory()
      const responses = path.join(directory, 'responses.json')
      writeFileSync(responses, JSON.stringify({
        list_triggers: ['[]', { triggers: [{ id: 'trig_1' }] }],
        get_trigger: { content: [{ type: 'text', text: 'trig_1' }] },
      }))
      return { log: path.join(directory, 'calls.jsonl'), responses }
    })
    const results = await whenStep('list_triggers を 3 回と get_trigger を呼び出す', async () => {
      const client = await connect(REMOTE, files.log, files.responses)
      const outputs: string[][] = []
      for (const name of ['list_triggers', 'list_triggers', 'list_triggers', 'get_trigger']) {
        outputs.push(texts(await client.callTool({ name, arguments: {} })))
      }
      return outputs
    })
    thenStepSync('1 回目は文字列、2 回目以降は 2 つ目の値、get_trigger は書いた結果を返す', () => {
      expect(results).toEqual([['[]'], ['{"triggers":[{"id":"trig_1"}]}'], ['{"triggers":[{"id":"trig_1"}]}'], ['trig_1']])
    })
  })

  it('fixture に無いツールを呼び出すと、エラーの結果を返す', async () => {
    await explains('代役の MCP サーバのテストです。fixture に無い名前のツールを呼び出した場合に、記録した上でエラーの結果を返すことを確認します。')
    const log = await givenStep('代役を予定タスクの fixture で起動する', () => Promise.resolve(path.join(temporaryDirectory(), 'calls.jsonl')))
    const result = await whenStep('fixture に無い post_message を呼び出す', async () => {
      const client = await connect(REMOTE, log, path.join(path.dirname(log), 'missing.json'))
      return client.callTool({ name: 'post_message', arguments: {} })
    })
    thenStepSync('isError の結果を返す', () => {
      expect(result.isError).toBe(true)
      expect(texts(result)).toEqual(['unknown tool: post_message'])
    })
  })
})

describe('readFixture', () => {
  it('server と tools の無いファイルを読むと、fixture の形が違うことを示す例外を送出する', async () => {
    await explains('代役の fixture の読み込みのテストです。`server` と `tools` を持たない JSON を読んだ場合に、形の誤りを示す例外を送出することを確認します。')
    const file = givenStepSync('tools の無い JSON を書く', () => {
      const target = path.join(temporaryDirectory(), 'broken.json')
      writeFileSync(target, '{"server":"hearthbot"}')
      return target
    })
    const message = whenStepSync('fixture を読む', () => thrownMessage(() => readFixture(file)))
    thenStepSync('形の誤りを示す例外を送出する', () => {
      expect(message).toContain('fixture の形が違います')
    })
  })
})
