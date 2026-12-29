// lib と actions の処理が案内で名指しする project_check の形。cli の registry.test.ts がツールの定義と比べる。
import { registerHintCommands } from '../command-hint.js'
import type { HintCommandShape } from '../command-hint.js'

export const PROJECT_CHECK_PATH: readonly string[] = ['project', 'check']

export const PROJECT_CHECK_HINT: HintCommandShape = {
  name: 'project_check',
  inputs: ['method', 'owner', 'owner_type', 'title', 'project', 'changes', 'lanes', 'reads', 'repo', 'directory'],
}

registerHintCommands([PROJECT_CHECK_HINT])
