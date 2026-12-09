/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、作業ツリーの plugin.json */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { sessionEventLines } from '../../domain/session-events.js'
import { initCount } from '../../domain/stream.js'
import { sandboxTarget } from '../../infra/sandbox-target.js'
import { readPages } from '../../infra/thread-bridge.js'
import type { BridgeResponse } from '../../infra/thread-bridge.js'
import { REPO_ROOT } from '../run-directory.js'
import type { AssertWorld } from './world.js'

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pluginName(directory: string): string {
  const manifest: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'plugins', directory, '.claude-plugin', 'plugin.json'), 'utf8'))
  return isRecord(manifest) && typeof manifest['name'] === 'string' ? manifest['name'] : directory
}

// Given で決めたプラグインを、セッションが読み込んだかを init の plugins で確かめる
function assertPluginsLoaded(world: AssertWorld): void {
  const init = world.lines.find(line => isRecord(line) && line['type'] === 'system' && line['subtype'] === 'init')
  const loaded = isRecord(init) && Array.isArray(init['plugins']) ? init['plugins'].filter(entry => isRecord(entry)) : []
  for (const directory of world.plugins) {
    const name = pluginName(directory)
    if (loaded.every(entry => entry['name'] !== name && !String(entry['path']).endsWith(`/plugins/${directory}`))) {
      throw new Error(`セッションが ${directory} を読み込んでいません: ${JSON.stringify(loaded.map(entry => entry['name']))}`)
    }
  }
}

function storeSession(world: AssertWorld, response: BridgeResponse, sessionId: unknown): void {
  const lines = sessionEventLines(readPages(response.pages ?? []))
  mkdirSync(world.runDirectory, { recursive: true })
  world.streamFile = path.join(world.runDirectory, 'stream.jsonl')
  writeFileSync(world.streamFile, lines.map(line => JSON.stringify(line)).join('\n') + '\n')
  world.lines = lines
  world.sessionId = typeof sessionId === 'string' ? sessionId : undefined
  assertPluginsLoaded(world)
}

function sessionIdOf(response: BridgeResponse): unknown {
  return isRecord(response.result) ? response.result['sessionId'] : undefined
}

/**
記録を取るスレッドに、試験のスレッドを立てて依頼の文を渡すよう頼む。スレッドが終わったら記録を読む
*/
export async function runThread(world: AssertWorld, prompt: string): Promise<void> {
  const prefix = world.sandbox?.titlePrefix ?? sandboxTarget().titlePrefix
  const response = await world.bridge.request('thread', { title: `${prefix} ${world.scenarioName}`, prompt, feature: world.featureUri })
  storeSession(world, response, sessionIdOf(response))
  world.attach(prompt, { mediaType: 'text/plain', fileName: '試験のスレッドへの依頼' })
}

/**
記録を取るスレッドに、同じ試験のスレッドへ次の依頼の文を送るよう頼む。2 つの依頼を含む記録で lines を置き換える
*/
export async function continueThread(world: AssertWorld, prompt: string): Promise<void> {
  if (world.sessionId === undefined) {
    throw new Error('続けて送る前に、「利用者が次の依頼を送る」で試験のスレッドを立ててください')
  }
  const before = initCount(world.lines)
  const response = await world.bridge.request('thread', { follow_up: true, session_id: world.sessionId, prompt, feature: world.featureUri })
  storeSession(world, response, world.sessionId)
  world.attach(prompt, { mediaType: 'text/plain', fileName: '試験のスレッドへ続けて送った依頼' })
  if (initCount(world.lines) <= before) {
    throw new Error('続けて送った依頼の system/init が記録にありません')
  }
}
