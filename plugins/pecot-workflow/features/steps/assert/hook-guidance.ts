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

When('エージェントが次のコマンドを実行しようとする', function (this: World, command: string) {
  const state = stateOf(this)
  const input = JSON.stringify({ tool_name: 'Bash', tool_input: { command }, cwd: state.directory })
  const result = spawnSync('bash', [BASH_HOOK], { cwd: state.directory, input, encoding: 'utf8' })
  if (result.status !== 0) throw new Error(`フックが終了コード ${String(result.status)} で終わった: ${result.stderr}`)
  this.attach(result.stdout, { mediaType: 'application/json', fileName: 'hook-output' })
  const output = HOOK_OUTPUT.parse(JSON.parse(result.stdout))
  state.decision = output.hookSpecificOutput.permissionDecision
  state.reason = output.hookSpecificOutput.permissionDecisionReason
})

Then(/^止めた案内が、(?:スタックした PR を作る)?手順の場所として (.+?) (だけ)?を示す$/u, function (this: World, places: string, only: string | null) {
  const { decision, reason } = stateOf(this)
  if (decision !== 'deny') throw new Error(`コマンドが止められていない: ${decision}`)
  const expected = Array.from(places.matchAll(SKILL), match => match[1])
  const stepsPlace = STEPS_PLACE.exec(reason)?.[1]
  if (stepsPlace === undefined) throw new Error(`案内に手順の場所（steps: ...）が無い:\n${reason}`)
  const missing = expected.filter(skill => skill !== undefined && !stepsPlace.includes(skill))
  if (missing.length > 0) throw new Error(`手順の場所に ${missing.join('・')} が無い: (steps: ${stepsPlace})`)
  const extra = Array.from(stepsPlace.matchAll(SKILL_NAME), match => match[0]).filter(skill => !expected.includes(skill))
  if (only !== null && extra.length > 0) throw new Error(`手順の場所に ${extra.join('・')} もある: (steps: ${stepsPlace})`)
})

After(function (this: World) {
  const { directory } = stateOf(this)
  if (directory !== '') rmSync(directory, { recursive: true, force: true })
})
