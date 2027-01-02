/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// 名前空間なしのスキル名が届く Skill 入力のテスト。
// 名前空間なしの名前は、自プラグインの skills/<名前>/SKILL.md が実在するときだけ自プラグインのスキルとして扱う。
// 接頭辞だけで判定すると、他のプラグインの同名スキルを取り違えるため。
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { gitRepository } from '../_helpers/git.js'
import { pluginRoot } from '../_helpers/paths.js'
import { runHookEntry } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-PRE_TOOL_USE')

// CLAUDE_PROJECT_DIR を git リポに向け、スキルの実在確認に使う CLAUDE_PLUGIN_ROOT を設定する。
function setUpProject(hookCase: HookCase): string {
  const repository = gitRepository(hookCase, 'skill-proj')
  hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
  // スキルの実在確認は CLAUDE_PLUGIN_ROOT/skills/<名前>/SKILL.md を見る。
  hookCase.setEnv('CLAUDE_PLUGIN_ROOT', pluginRoot)
  return repository
}

function runEntry(hookCase: HookCase, skill: string, cwd: string): RunResult {
  return runHookEntry(hookCase, 'pre-tool-use-skill.sh', {
    hook_event_name: 'PreToolUse',
    tool_name: 'Skill',
    tool_input: { skill },
    cwd,
    session_id: 'skill-session',
  })
}

function isDirectory(target: string): boolean {
  return existsSync(target) && statSync(target).isDirectory()
}

// PreToolUse: pecot-dir-init-detect
describe('pre-tool-use-skill.sh', () => {
  it.for([
    { label: '名前空間なし', skill: 'w-pr' },
    { label: '名前空間付き', skill: 'pecot-w:w-pr' },
  ])('自プラグインのスキル（$label）のとき、何も出力せず、.pecot を初期化する', async (row) => {
    await explains(`名前空間なしのスキル名も届く Skill 入力に対する、\`pre-tool-use-skill.sh\` のテストです。自プラグインのスキル（${row.label}）の場合に、標準出力に何も出力せず、\`.pecot\` ディレクトリを初期化することを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const project = givenStepSync('スキルのプロジェクトがある', () => setUpProject(hookCase))
    givenStepSync('.pecot がまだ無い', () => {
      expect(existsSync(path.join(project, '.pecot'))).toBe(false)
    })
    const result = whenStepSync('Skill 入力を PreToolUse フックへ渡す', () => runEntry(hookCase, row.skill, project))
    thenStepSync('出力が無く、.pecot ができている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
      expect(isDirectory(path.join(project, '.pecot'))).toBe(true)
    })
  })

  it.for([
    // pecot-visual のスキル（pecot-workflow の skills/ に無い）
    { label: 'pecot-visual のスキル', skill: 'v-slidev' },
    // `w-` で始まるが実在しない
    { label: 'w- で始まるが実在しないスキル', skill: 'w-no-such-skill' },
    // パス遡上
    { label: 'パス遡上', skill: '../hooks' },
    // 他の名前空間
    { label: '他の名前空間', skill: 'pecot-v:v-slidev' },
    { label: '空文字', skill: '' },
  ])('このプラグインのものでないスキル（$label）のとき、何も出力せず、.pecot も作らない', async (row) => {
    await explains(`名前空間なしのスキル名も届く Skill 入力に対する、\`pre-tool-use-skill.sh\` のテストです。このプラグインのものでないスキル（${row.label}）の場合に、標準出力に何も出力せず、\`.pecot\` ディレクトリを作成しないことを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const project = givenStepSync('スキルのプロジェクトがある', () => setUpProject(hookCase))
    const result = whenStepSync('Skill 入力を PreToolUse フックへ渡す', () => runEntry(hookCase, row.skill, project))
    thenStepSync('出力が無く、.pecot も無い', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
      expect(existsSync(path.join(project, '.pecot'))).toBe(false)
    })
  })
})
