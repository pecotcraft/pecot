/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { describe, expect, it, onTestFinished } from 'vitest'

import { startModelResponder } from '../../src/stub/model-responder.js'
import { explains } from '../_helpers/explains.js'
import { givenStep, thenStepSync, whenStep } from '../_helpers/step.js'

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-model-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
  })
  return directory
}

async function post(url: string, body: unknown): Promise<string> {
  const response = await fetch(url, { method: 'POST', body: JSON.stringify(body) })
  return response.text()
}

describe('startModelResponder', () => {
  it('ツールの呼び出しと文を順に返し、受けた依頼を記録する', async () => {
    await explains('Copilot CLI の BYOK の応答役のテストです。ストリームの依頼にはツールの呼び出しを、次の依頼には文を返し、モデルの一覧に答え、受けた依頼の本体を記録することを確認します。')
    const setup = await givenStep('skill の呼び出しと文の 2 つの答えを持つ応答役を起動する', async () => {
      const log = path.join(temporaryDirectory(), 'requests.jsonl')
      const responder = await startModelResponder(log, [{ tool: 'skill', arguments: { skill: 'w-help' } }, '答えました'])
      onTestFinished(() => responder.close())
      return { log, responder }
    })
    const replies = await whenStep('モデルの一覧と、ストリームの依頼と、ストリームでない依頼を送る', async () => {
      const listed = await fetch(`${setup.responder.baseUrl}/models`)
      const models = await listed.text()
      const streamed = await post(`${setup.responder.baseUrl}/chat/completions`, { model: 'gpt-4o', stream: true, tools: [{ function: { name: 'skill' } }] })
      const plain = await post(`${setup.responder.baseUrl}/chat/completions`, {})
      return { models, streamed, plain }
    })
    thenStepSync('1 つ目にツールの呼び出し、2 つ目に文を返し、依頼を 3 行記録する', () => {
      expect(JSON.parse(replies.models)).toMatchObject({ data: [{ id: 'stub-model' }] })
      expect(replies.streamed).toContain('"tool_calls":[{"index":0,"id":"call_0","type":"function","function":{"name":"skill","arguments":"{\\"skill\\":\\"w-help\\"}"}}]')
      expect(replies.streamed).toContain('"finish_reason":"tool_calls"')
      expect(replies.streamed.endsWith('data: [DONE]\n\n')).toBe(true)
      expect(JSON.parse(replies.plain)).toMatchObject({ model: 'stub-model', choices: [{ message: { content: '答えました' }, finish_reason: 'stop' }] })
      const lines = readFileSync(setup.log, 'utf8').trim().split('\n').map((line): unknown => JSON.parse(line))
      expect(lines).toMatchObject([
        { method: 'GET', url: '/v1/models' },
        { url: '/v1/chat/completions', body: { stream: true } },
        { body: {} },
      ])
    })
  })

  it('読めない本体の依頼には 500 を返す', async () => {
    await explains('Copilot CLI の BYOK の応答役のテストです。JSON として読めない本体の依頼を受けた場合に、状態コード 500 を返すことを確認します。')
    const responder = await givenStep('既定の答えの応答役を起動する', async () => {
      const started = await startModelResponder(path.join(temporaryDirectory(), 'requests.jsonl'))
      onTestFinished(() => started.close())
      return started
    })
    const status = await whenStep('JSON でない本体を送る', async () => {
      const response = await fetch(`${responder.baseUrl}/chat/completions`, { method: 'POST', body: '{' })
      return response.status
    })
    thenStepSync('500 を返す', () => {
      expect(status).toBe(500)
    })
  })
})
