/* eslint-disable security/detect-non-literal-fs-filename -- パスは子のセッションの実行のディレクトリ */
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- node:http のリクエストと応答は mutable */
import { appendFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { IncomingMessage, Server, ServerResponse } from 'node:http'

/**
Copilot CLI の BYOK（OpenAI 互換の completions）の応答役。リクエストの本体を log に 1 行ずつ残し、決まった文を返す
*/
export interface ModelResponder {
  readonly baseUrl: string
  close(): Promise<void>
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = ''
    request.setEncoding('utf8')
    request.on('data', (chunk: string) => {
      body += chunk
    })
    request.on('end', () => {
      resolve(body)
    })
    request.on('error', reject)
  })
}

/**
応答役の 1 回の答え。文か、ツールの呼び出し
*/
export type ModelAnswer = string | { readonly tool: string, readonly arguments: Readonly<Record<string, unknown>> }

function message(answer: ModelAnswer, index: number): { delta: object, finishReason: string } {
  if (typeof answer === 'string') {
    return { delta: { role: 'assistant', content: answer }, finishReason: 'stop' }
  }
  const call = { index: 0, id: `call_${String(index)}`, type: 'function', function: { name: answer.tool, arguments: JSON.stringify(answer.arguments) } }
  return { delta: { role: 'assistant', tool_calls: [call] }, finishReason: 'tool_calls' }
}

function completion(model: string, answer: ModelAnswer, index: number): object {
  const { delta, finishReason } = message(answer, index)
  return { id: 'stub', object: 'chat.completion', created: 0, model, choices: [{ index: 0, message: delta, finish_reason: finishReason }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }
}

function chunk(model: string, delta: object, finishReason: string | undefined): string {
  return `data: ${JSON.stringify({ id: 'stub', object: 'chat.completion.chunk', created: 0, model, choices: [{ index: 0, delta, ...(finishReason !== undefined && { finish_reason: finishReason }) }] })}\n\n`
}

async function respond(request: IncomingMessage, response: ServerResponse, log: string, answer: ModelAnswer, index: number): Promise<void> {
  const body = await readBody(request)
  const parsed: unknown = body === '' ? {} : JSON.parse(body)
  appendFileSync(log, `${JSON.stringify({ method: request.method, url: request.url, body: parsed })}\n`)
  if (request.url?.endsWith('/models') === true) {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ object: 'list', data: [{ id: 'stub-model', object: 'model' }] }))
    return
  }
  const options = typeof parsed === 'object' && parsed !== null ? parsed : {}
  const model = 'model' in options && typeof options.model === 'string' ? options.model : 'stub-model'
  if (!('stream' in options) || options.stream !== true) {
    response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(completion(model, answer, index)))
    return
  }
  const { delta, finishReason } = message(answer, index)
  response.writeHead(200, { 'content-type': 'text/event-stream' })
  response.write(chunk(model, delta, undefined))
  response.write(chunk(model, {}, finishReason))
  response.end('data: [DONE]\n\n')
}

/**
答えを順に返し、尽きたら最後の答えを繰り返す
*/
export async function startModelResponder(log: string, answers: readonly ModelAnswer[] = ['確認しました']): Promise<ModelResponder> {
  let count = 0
  const server: Server = createServer((request, response) => {
    const isCompletion = request.url?.endsWith('/models') !== true
    const index = count
    if (isCompletion) count += 1
    void (async () => {
      try {
        await respond(request, response, log, answers[Math.min(index, answers.length - 1)] ?? '確認しました', index)
      }
      catch (error) {
        response.writeHead(500).end(error instanceof Error ? error.message : 'error')
      }
    })()
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  return {
    baseUrl: `http://127.0.0.1:${String(port)}/v1`,
    close: () => new Promise<void>((resolve) => {
      server.close(() => {
        resolve()
      })
    }),
  }
}
