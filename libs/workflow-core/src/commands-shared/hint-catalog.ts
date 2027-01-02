// pecot-actions に移した処理の、案内に出す形。ツールの形は、cli の registry と domain/tool-hints/ のファイルが登録する。
import { registerHintCommands } from '../domain/command-hint.js'
import type { HintCommandShape } from '../domain/command-hint.js'

/**
pecot-actions に移した処理の形。name の `_` を `-` にしたものが packages/pecot-actions/<name>/action.yml、inputs は token を除く inputs を snake_case にしたもの
*/
export const ACTION_HINT_COMMANDS: readonly HintCommandShape[] = [
  { name: 'board_sync', inputs: ['project'] },
  { name: 'review_finish', inputs: ['pr', 'job_status', 'execution_file', 'since', 'review_outcome', 'review_conclusion', 'review_has_token'] },
  { name: 'tracker_sync', inputs: ['source', 'surface_file', 'project', 'dry_run'] },
  { name: 'release_check', inputs: ['log_file'] },
]

/**
actions/ の形を、案内の描き方に登録する。actions/ の処理は、案内を描く前にこれを呼ぶ
*/
export function registerHintCatalog(): void {
  registerHintCommands(ACTION_HINT_COMMANDS)
}
