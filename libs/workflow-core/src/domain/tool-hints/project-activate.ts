// lib と actions の処理が案内で名指しする project_activate の形。cli の registry.test.ts がツールの定義と比べる。
import { registerHintCommands } from '../command-hint.js'
import type { HintCommandShape } from '../command-hint.js'

export const PROJECT_ACTIVATE_PATH: readonly string[] = ['project', 'activate']

export const PROJECT_ACTIVATE_HINT: HintCommandShape = {
  name: 'project_activate',
  inputs: ['project', 'owner', 'owner_type', 'host', 'reads', 'repo', 'directory'],
}

registerHintCommands([PROJECT_ACTIVATE_HINT])
