/* eslint-disable security/detect-non-literal-fs-filename -- パスはリポの外の実行のディレクトリと、作業ツリーの plugin.json */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { sessionEventLines, sessionTurns } from '../domain/session-events.js'
import { createdItems } from '../domain/stream.js'
import { readSandbox } from '../infra/sandbox-snapshot.js'
import { sandboxTarget } from '../infra/sandbox-target.js'
import { readPages } from '../infra/thread-bridge.js'
import type { BridgeResponse } from '../infra/thread-bridge.js'
import { REPO_ROOT } from './world.js'
import type { ScenarioWorld } from './world.js'

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function pluginName(directory: string): string {
  const manifest: unknown = JSON.parse(readFileSync(path.join(REPO_ROOT, 'plugins', directory, '.claude-plugin', 'plugin.json'), 'utf8'))
  return isRecord(manifest) && typeof manifest['name'] === 'string' ? manifest['name'] : directory
}

// Given で決めたプラグインを、セッションが読み込んだかを init の plugins で確かめる
function assertPluginsLoaded(world: ScenarioWorld): void {
  const init = world.lines.find(line => isRecord(line) && line['type'] === 'system' && line['subtype'] === 'init')
  const loaded = isRecord(init) && Array.isArray(init['plugins']) ? init['plugins'].filter(entry => isRecord(entry)) : []
  for (const directory of world.plugins) {
    const name = pluginName(directory)
    if (loaded.every(entry => entry['name'] !== name && !String(entry['path']).endsWith(`/plugins/${directory}`))) {
      throw new Error(`セッションが ${directory} を読み込んでいません: ${JSON.stringify(loaded.map(entry => entry['name']))}`)
    }
  }
}

function storeSession(world: ScenarioWorld, response: BridgeResponse, sessionId: unknown): void {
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
記録を取るスレッドに、試験のスレッドを立てて依頼の文を渡すよう頼む。スレッドが終わったら記録を読み、検証用の状態を読む
*/
export async function runThread(world: ScenarioWorld, prompt: string): Promise<void> {
  const prefix = world.sandbox?.titlePrefix ?? sandboxTarget().titlePrefix
  const response = await world.bridge.request('thread', { title: `${prefix} ${world.scenarioName}`, prompt, feature: world.featureUri })
  storeSession(world, response, sessionIdOf(response))
  const target = world.sandbox
  const sandbox = target === undefined ? undefined : await readSandbox(world.bridge, target, createdItems(world.lines))
  world.turns.push({ turn: 1, lines: world.lines, sandbox })
  world.attach(prompt, { mediaType: 'text/plain', fileName: '試験のスレッドへの依頼' })
}

/**
記録を取るスレッドに、本番の作業で発言に合う場面を選ぶよう頼む。場面がまだ無ければ false
*/
export async function hasObservedSession(world: ScenarioWorld, utterances: readonly string[]): Promise<boolean> {
  const response = await world.bridge.request('observe', { feature: world.featureUri, scenario: world.scenarioName, given: world.givenTexts, utterances })
  if (response.none === true) return false
  storeSession(world, response, sessionIdOf(response))
  for (const [index, lines] of sessionTurns(world.lines).entries()) world.turns.push({ turn: index + 1, lines })
  world.attach(utterances.join('\n---\n'), { mediaType: 'text/plain', fileName: '観測した発言' })
  return true
}
