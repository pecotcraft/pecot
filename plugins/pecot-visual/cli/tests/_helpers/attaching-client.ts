// SDK の Client はメソッドの引数が mutable な型なので、readonly の指定を外す。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types */
// callTool・listTools が返した結果の全体を、呼び出し側が確かめる前に Allure へ添付する MCP クライアント。beforeAll の tools/list は、使うテストが添付する。
import { Client } from '@modelcontextprotocol/client'

import { attachJson, attachJsonInTest } from './attach.js'
import { stepInTest } from './step.js'

type Settled<T> = { readonly ok: true, readonly value: T } | { readonly ok: false, readonly error: unknown }

// 呼び出しの例外は step の中で受け、step の外で投げ直す。拒否を確かめる通ったテストに、broken の step を残さない。
async function settle<T>(call: () => Promise<T>): Promise<Settled<T>> {
  try {
    return { ok: true, value: await call() }
  }
  catch (error: unknown) {
    return { ok: false, error }
  }
}

function valueOf<T>(settled: Settled<T>): T {
  if (!settled.ok) throw settled.error
  return settled.value
}

export class AttachingClient extends Client {
  override async callTool(...arguments_: Parameters<Client['callTool']>): ReturnType<Client['callTool']> {
    const settled = await stepInTest(`MCP で ${arguments_[0].name} を呼ぶ`, async () => {
      const outcome = await settle(async () => await super.callTool(...arguments_))
      if (outcome.ok) attachJson(`${arguments_[0].name} の結果`, outcome.value)
      return outcome
    })
    return valueOf(settled)
  }

  override async listTools(...arguments_: Parameters<Client['listTools']>): ReturnType<Client['listTools']> {
    const settled = await stepInTest('MCP で tools/list を呼ぶ', async () => {
      const outcome = await settle(async () => await super.listTools(...arguments_))
      if (outcome.ok) attachJsonInTest('tools/list の結果', outcome.value)
      return outcome
    })
    return valueOf(settled)
  }

  async callToolWithoutStep(...arguments_: Parameters<Client['callTool']>): ReturnType<Client['callTool']> {
    return await super.callTool(...arguments_)
  }
}

// 応答を待たずに残す呼び出し向け。開いたままの step があると、テストの後の step がその中に入る。
export async function callToolWithoutStep(client: Client, ...arguments_: Parameters<Client['callTool']>): ReturnType<Client['callTool']> {
  return client instanceof AttachingClient ? await client.callToolWithoutStep(...arguments_) : await client.callTool(...arguments_)
}
