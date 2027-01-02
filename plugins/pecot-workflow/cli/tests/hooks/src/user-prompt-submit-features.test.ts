/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// user-prompt-submit.sh（エントリ）のテスト。pecot のコマンドでも、決まりの注入と起票待ちのフラグを作らない（spec 025 FR-010）。
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { gitRepository } from '../_helpers/git.js'
import { runHookEntry } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-USER_PROMPT_SUBMIT')

const ENTRY = 'user-prompt-submit.sh'

// 同期済みの印は、.pecot の初期化（変えない振る舞い）が書くので、先に置いておく。
const SYNC_MARKER = '.plugin-sync-version'

// .pecot/state を持つリポを作り、そのパスを返す。
function setUpRepository(hookCase: HookCase): string {
  const repository = gitRepository(hookCase, 'project')
  mkdirSync(path.join(repository, '.pecot', 'state'), { recursive: true })
  writeFileSync(path.join(repository, '.pecot', 'state', SYNC_MARKER), '')
  hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
  return repository
}

function runEntry(hookCase: HookCase, repository: string, prompt: string): RunResult {
  return runHookEntry(hookCase, ENTRY, { hook_event_name: 'UserPromptSubmit', cwd: repository, session_id: 's', prompt }, { cwd: repository })
}

describe('user-prompt-submit.sh', () => {
  it.for([
    { label: '/pecot-w:w-ready', prompt: '/pecot-w:w-ready README の誤字を直す' },
    { label: '/w-ready', prompt: '/w-ready' },
    { label: '/pecot-w:w-active', prompt: '/pecot-w:w-active' },
    { label: '通常の文', prompt: 'hello world' },
  ])('プロンプトが $label のとき、何も出さず、起票待ちのフラグを作らない', async (row) => {
    await explains(`\`user-prompt-submit.sh\`（エントリ）のテストです。プロンプトが \`${row.label}\` の場合に、何も出力せず、起票待ちのフラグ（\`issue-pending\`）を作成しないことを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const repository = givenStepSync('.pecot/state を持つリポがある', () => setUpRepository(hookCase))
    const state = path.join(repository, '.pecot', 'state')
    const result = whenStepSync('プロンプトを UserPromptSubmit フックへ渡す', () => runEntry(hookCase, repository, row.prompt))
    thenStepSync('出力が無く、フラグも作られていない', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
      expect(existsSync(path.join(state, 'issue-pending'))).toBe(false)
      expect(readdirSync(state)).toEqual([SYNC_MARKER])
    })
  })
})
