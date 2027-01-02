/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// pre-tool-use-bash.sh の permission_mode 非依存性のテスト。実 JSON をエントリに流し、通常モードと plan mode で同じ判定を返すことを固定する。
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from './_helpers/environment.js'
import { gitRepository } from './_helpers/git.js'
import { hooksDirectory } from './_helpers/paths.js'
import { run } from './_helpers/run.js'
import { jsonDumps } from './_helpers/text.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('PW-HOOK-PRE_TOOL_USE')

const ENTRY = path.join(hooksDirectory, 'pre-tool-use-bash.sh')

// 判定ごとに stdout が含むべき断片と、含んではいけない断片
const NONE = { contains: [], absent: ['"permissionDecision"'] }
const DENY = { contains: ['"permissionDecision": "deny"'], absent: ['"decision"'] }

// 操作ごとに、発火するガードの期待判定を置く。deny になるのは gh issue create と gh pr create。gh pr merge と pecot の起動は判定を返さない。
const OPERATIONS = [
  { command: 'pecot pr create x.md', expected: 'なし', decision: NONE },
  { command: 'gh pr merge 1', expected: 'なし', decision: NONE },
  { command: 'gh issue create', expected: 'deny', decision: DENY },
  { command: 'gh pr create', expected: 'deny', decision: DENY },
  { command: 'pecot issue quick -m x -r owner/repo', expected: 'なし', decision: NONE },
]

describe('pre-tool-use-bash.sh', () => {
  it.for(
    OPERATIONS.flatMap(operation => ['default', 'plan'].map(mode => ({ ...operation, mode, label: operation.command }))),
  )('permission_mode が $mode のとき、$label に対するガードの判定は $expected になる', async (row) => {
    await explains(`\`pre-tool-use-bash.sh\` のテストです。\`permission_mode\` が \`${row.mode}\` の場合に、\`${row.label}\` に対するガードの判定が期待する内容と一致することを確認します。`)
    const hookCase = createHookCase()
    const repository = givenStepSync('feature ブランチの git リポジトリがある', () => {
      const created = gitRepository(hookCase)
      const checkout = run(hookCase, 'git', ['-C', created, 'checkout', '-b', 'feat/regression/820', '--quiet'])
      expect(checkout.exitCode).toBe(0)
      mkdirSync(path.join(created, '.pecot', 'state'), { recursive: true })
      hookCase.setEnv('CLAUDE_PROJECT_DIR', created)
      return created
    })
    const payload = givenStepSync(`permission_mode が ${row.mode} の Bash ツールの入力に ${row.command} がある`, () => jsonDumps({
      tool_name: 'Bash',
      tool_input: { command: row.command },
      permission_mode: row.mode,
    }))

    const result = whenStepSync('pre-tool-use-bash のフックを動かす', () => run(hookCase, 'bash', [ENTRY], { stdin: payload, cwd: repository }))

    thenStepSync(`ガードの判定が ${row.expected} になっている`, () => {
      expect(result.exitCode).toBe(0)
      for (const fragment of row.decision.contains) expect(result.stdout).toContain(fragment)
      for (const fragment of row.decision.absent) expect(result.stdout).not.toContain(fragment)
    })
  })
})
