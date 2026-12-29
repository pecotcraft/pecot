// lib と actions の処理が案内で名指しする pr_restack の形。cli の registry.test.ts がツールの定義と比べる。
import { registerHintCommands } from '../command-hint.js'
import type { HintCommandShape } from '../command-hint.js'

export const PR_RESTACK_PATH: readonly string[] = ['pr', 'restack']

export const PR_RESTACK_HINT: HintCommandShape = {
  name: 'pr_restack',
  inputs: ['continue', 'abort', 'project', 'reads', 'repo', 'directory'],
}

registerHintCommands([PR_RESTACK_HINT])
