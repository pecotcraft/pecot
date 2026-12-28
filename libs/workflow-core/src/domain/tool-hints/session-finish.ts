// lib と actions の処理が案内で名指しする session_finish の形。cli の registry.test.ts がツールの定義と比べる。
import { registerHintCommands } from '../command-hint.js'
import type { HintCommandShape } from '../command-hint.js'

export const SESSION_FINISH_PATH: readonly string[] = ['session', 'finish']

export const SESSION_FINISH_HINT: HintCommandShape = {
  name: 'session_finish',
  inputs: ['pr_ref', 'project', 'reads', 'repo', 'directory'],
}

registerHintCommands([SESSION_FINISH_HINT])
