import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { After, Given, Then, When, type World } from '@cucumber/cucumber'
import { z } from 'zod'

const BASH_HOOK = path.resolve(import.meta.dirname, '../../../hooks/pre-tool-use-bash.sh')
const HOOK_OUTPUT = z.looseObject({ hookSpecificOutput: z.looseObject({ permissionDecision: z.string(), permissionDecisionReason: z.string() }) })
const STEPS_PLACE = /\(steps: ([^)]*)\)/u
const SKILL_NAME = /\/pecot-w:w-[a-z-]+/gu
// Claude の操作ごとの、Bash ツールのコマンド
const COMMANDS: Readonly<Record<string, string>> = {
  '`gh pr create` で PR を作成する': 'gh pr create',
  '`gh issue create` で Issue を作成する': 'gh issue create',
  '`gh stack submit` で、スタックした PR を作成する': 'gh stack submit',
}
const SKILL = /`(\/pecot-w:w-[a-z-]+)`/gu

interface HookGuidanceState {
  directory: string
  decision: string
  reason: string
}

// World は scenario-runs の AssertWorld を共有するので、この step の状態は World ごとの WeakMap で持つ
const STATES = new WeakMap<World, HookGuidanceState>()

function stateOf(world: World): HookGuidanceState {
  const found = STATES.get(world)
  if (found !== undefined) return found
  const created: HookGuidanceState = { directory: '', decision: '', reason: '' }
  STATES.set(world, created)
  return created
}

Given('pecot-w のフックが有効になっている', function (this: World) {
  const directory = mkdtempSync(path.join(tmpdir(), 'hook-guidance-'))
  const initialized = spawnSync('git', ['init', '-q', directory], { encoding: 'utf8' })
  if (initialized.status !== 0) throw new Error(`git init が失敗した: ${initialized.stderr}`)
  stateOf(this).directory = directory
})

function runBashHook(world: World, command: string): void {
  const state = stateOf(world)
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: state.directory })
  const result = spawnSync('bash', [BASH_HOOK], { cwd: state.directory, input, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`フックが終了コード ${String(result.status)} で終わった: ${result.stderr}`)
  world.attach(result.stdout, { mediaType: 'application/json', fileName: 'hook-output' })
  const output = HOOK_OUTPUT.parse(JSON.parse(result.stdout))
  state.decision = output.hookSpecificOutput.permissionDecision
  state.reason = output.hookSpecificOutput.permissionDecisionReason
}

for (const [operation, command] of Object.entries(COMMANDS)) {
  When(`Claude が、${operation}`, function (this: World) {
    runBashHook(this, command)
  })
}

Then(/^代わりに使用するスキルとして、(.+?)( だけ| )が案内される$/u, function (this: World, places: string, only: string) {
  const { decision, reason } = stateOf(this)
  if (decision !== 'deny') throw new Error(`コマンドが止められていない: ${decision}`)
  const expected = Array.from(places.matchAll(SKILL), match => match[1])
  const stepsPlace = STEPS_PLACE.exec(reason)?.[1]
  if (stepsPlace === undefined) throw new Error(`案内に手順の場所（steps: ...）が無い:\n${reason}`)
  const missing = expected.filter(skill => skill !== undefined && !stepsPlace.includes(skill))
  if (missing.length > 0) throw new Error(`手順の場所に ${missing.join('・')} が無い: (steps: ${stepsPlace})`)
  const extra = Array.from(stepsPlace.matchAll(SKILL_NAME), match => match[0]).filter(skill => !expected.includes(skill))
  if (only === ' だけ' && extra.length > 0) throw new Error(`手順の場所に ${extra.join('・')} もある: (steps: ${stepsPlace})`)
})

After(function (this: World) {
  const { directory } = stateOf(this)
  if (directory !== '') rmSync(directory, { recursive: true, force: true })
})
