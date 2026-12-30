#!/usr/bin/env node
// 接続だけに応答する、公式の GitHub MCP サーバのテストダブル
import process from 'node:process'
import { createInterface } from 'node:readline'

const lines = createInterface({ input: process.stdin })
for await (const line of lines) {
  const { id, method, params } = JSON.parse(line)
  if (id === undefined) continue
  const answer = method === 'initialize'
    ? { result: { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'fake', version: '0.0.0' } } }
    : { error: { code: -32_601, message: `テストダブルに無い要求です: ${method}` } }
  process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', id, ...answer })}\n`)
}
