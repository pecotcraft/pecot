/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// hook-input.sh（hook 入力 JSON を PECOT_HOOK_* に export する）のテスト。
import { existsSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { coreDirectory } from '../_helpers/paths.js'
import { runShell } from '../_helpers/run.js'
import { jsonDumps } from '../_helpers/text.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-COMMON')

const HOOK_INPUT = path.join(coreDirectory, 'hook-input.sh')

const VARIABLES = [
  'PECOT_HOOK_EVENT',
  'PECOT_HOOK_TOOL_NAME',
  'PECOT_HOOK_COMMAND',
  'PECOT_HOOK_CWD',
  'PECOT_HOOK_SKILL_NAME',
  'PECOT_HOOK_SOURCE',
  'PECOT_HOOK_SCRATCHPAD_DIR',
  'PECOT_HOOK_COMMAND_OVERSIZE',
]

// 値を NUL 区切りで出す（改行を含む値を壊さない）。子プロセスから見えること（export）も確かめる。
const PRINT = String.raw`for v in ${VARIABLES.join(' ')}; do printf "%s\0" "${'${!v}'}"; done`
const DUMP = `source "$1" && pecot_hook_input_load "$2" && bash -c '${PRINT}'`
const DUMP_TWICE = `source "$1" && pecot_hook_input_load "$2" && pecot_hook_input_load "$3" && bash -c '${PRINT}'`

// 読み込んだ後の PECOT_HOOK_* の値を、変数名から引ける形で返す。
function load(hookCase: HookCase, ...payloads: readonly string[]): ReadonlyMap<string, string> {
  const script = payloads.length === 1 ? DUMP : DUMP_TWICE
  const out = runShell(hookCase, script, [HOOK_INPUT, ...payloads])
  expect(out).toMatchObject({ exitCode: 0 })
  const values = out.stdout.split('\0').slice(0, -1)
  expect(values).toHaveLength(VARIABLES.length)
  return new Map(VARIABLES.map((name, index) => [name, values.at(index) ?? '']))
}

describe('hook-input.sh', () => {
  it('Claude の Bash の入力を、PECOT_HOOK_* に読み込む', async () => {
    await explains('`hook-input.sh` のテストです。Claude Code の Bash の入力を読み込んだ場合に、ツール名やコマンドなどが `PECOT_HOOK_*` に設定されることを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const payload = givenStepSync('Claude Code の Bash の入力がある', () => jsonDumps({
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_input: { command: 'git status' },
      cwd: '/work/repo',
      scratchpad_dir: '/tmp/claude-0/p/s-1/scratchpad',
    }))
    const got = whenStepSync('Bash の入力を読み込む', () => load(hookCase, payload))
    thenStepSync('PECOT_HOOK_* に入力の値が設定されている', () => {
      expect(got.get('PECOT_HOOK_EVENT')).toBe('PreToolUse')
      expect(got.get('PECOT_HOOK_TOOL_NAME')).toBe('Bash')
      expect(got.get('PECOT_HOOK_COMMAND')).toBe('git status')
      expect(got.get('PECOT_HOOK_CWD')).toBe('/work/repo')
      expect(got.get('PECOT_HOOK_SCRATCHPAD_DIR')).toBe('/tmp/claude-0/p/s-1/scratchpad')
    })
  })

  it('スキルの名前と、セッションを開始した理由を読む', async () => {
    await explains('`hook-input.sh` のテストです。Skill の入力と SessionStart の入力を読み込んだ場合に、スキル名と `source` が `PECOT_HOOK_*` に設定されることを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const payloads = givenStepSync('Skill の入力と SessionStart の入力がある', () => ({
      skill: jsonDumps({ tool_name: 'Skill', tool_input: { skill: 'w-pr' } }),
      start: jsonDumps({ hook_event_name: 'SessionStart', source: 'resume' }),
    }))
    const skill = whenStepSync('Skill の入力を読み込む', () => load(hookCase, payloads.skill))
    const start = whenStepSync('SessionStart の入力を読み込む', () => load(hookCase, payloads.start))
    thenStepSync('スキル名と source が設定されている', () => {
      expect(skill.get('PECOT_HOOK_SKILL_NAME')).toBe('w-pr')
      expect(start.get('PECOT_HOOK_SOURCE')).toBe('resume')
    })
  })

  it('引用符と改行を含むコマンドを、そのまま保ち、実行しない', async () => {
    await explains('`hook-input.sh` のテストです。引用符・改行・コマンド置換を含むコマンドを読み込んだ場合に、値を変えずに保持し、含まれるコマンドは実行しないことを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const marker = path.join(hookCase.temporaryPath, 'injected')
    const command = givenStepSync('引用符・改行・コマンド置換を含むコマンドがある', () => `echo 'a'; touch ${marker}\n"$(touch ${marker})" \`touch ${marker}\`\n'`)
    const got = whenStepSync('引用符と改行を含むコマンドを読み込む', () => load(hookCase, jsonDumps({ tool_input: { command } })))
    thenStepSync('コマンドが保たれ、実行されていない', () => {
      expect(got.get('PECOT_HOOK_COMMAND')).toBe(command)
      expect(existsSync(marker)).toBe(false)
    })
  })

  it('2 回目の読み込みは、前の値を残さない', async () => {
    await explains('`hook-input.sh` のテストです。続けて 2 回読み込んだ場合に、1 回目の値が残らず、2 回目の入力にない項目が空文字になることを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const { first, second } = givenStepSync('値の多い入力と値の少ない入力がある', () => ({
      first: jsonDumps({
        tool_name: 'Bash',
        tool_input: { command: 'ls' },
        cwd: '/a',
        source: 'startup',
        scratchpad_dir: '/tmp/claude-0/old',
      }),
      second: jsonDumps({ tool_name: 'Read', tool_input: { path: '/x' } }),
    }))
    const got = whenStepSync('入力を 2 回続けて読み込む', () => load(hookCase, first, second))
    thenStepSync('2 回目の値だけが残る', () => {
      expect(got.get('PECOT_HOOK_TOOL_NAME')).toBe('Read')
      expect(got.get('PECOT_HOOK_COMMAND')).toBe('')
      expect(got.get('PECOT_HOOK_CWD')).toBe('')
      expect(got.get('PECOT_HOOK_SOURCE')).toBe('')
      expect(got.get('PECOT_HOOK_SCRATCHPAD_DIR')).toBe('')
    })
  })

  it.for([
    { label: '空文字', payload: '' },
    { label: 'JSON でない文字列', payload: 'not json' },
    { label: '空の配列', payload: '[]' },
    { label: 'null', payload: 'null' },
    { label: 'tool_input が null', payload: '{"tool_input":null}' },
  ])('入力が不正または空（$label）のとき、すべて空の値になる', async (row) => {
    await explains(`\`hook-input.sh\` のテストです。入力が不正または空（${row.label}）の場合に、すべての \`PECOT_HOOK_*\` が空文字になることを確認します。`)
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const payload = givenStepSync('不正または空の入力がある', () => row.payload)
    const got = whenStepSync('不正な入力を読み込む', () => load(hookCase, payload))
    thenStepSync('すべての値が空になっている', () => {
      expect(new Set(got.values())).toEqual(new Set(['']))
    })
  })

  // 環境変数 1 個が 128KiB を超えると、その後の execve がすべて失敗する。
  // 上限を超えるコマンドは export せず（同じシェルの変数としては残す）、OVERSIZE=1 を渡す。
  describe('128KiB を超えるコマンド', () => {
    const SIZE_IN_SHELL = [
      'source "$1" && pecot_hook_input_load "$2" && ',
      'printf "%s|%s|%s" "${#PECOT_HOOK_COMMAND}" "${PECOT_HOOK_COMMAND_OVERSIZE}" ',
      '"$(bash -c \'printf "%s" "${PECOT_HOOK_COMMAND-unset}"\' | wc -c)"',
    ].join('')

    it.for([
      { label: '上限ちょうど', command: 'a'.repeat(60_000), chars: 60_000, oversize: '', childLength: 60_000 },
      { label: '上限を 1 文字超える', command: 'a'.repeat(60_001), chars: 60_001, oversize: '1', childLength: 'unset'.length },
      // 日本語は 1 文字 3 バイト。文字数では 25000 でも 75000 バイトなので超過扱いにする
      { label: 'マルチバイトで上限を超える', command: 'あ'.repeat(25_000), chars: 25_000, oversize: '1', childLength: 'unset'.length },
    ])('$label のとき、子プロセスへ export するかを切り替える', async (row) => {
      await explains(`\`hook-input.sh\` のテストです。コマンドの長さが「${row.label}」の場合に、子プロセスへ \`PECOT_HOOK_COMMAND\` を渡すかどうかが切り替わることを確認します。`)
      const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
      // json.dumps(…, ensure_ascii=False) と同じバイト列にする（区切りは ", " と ": "、非 ASCII はそのまま）
      const payload = givenStepSync('長さの決まったコマンドの入力がある', () => `{"tool_input": {"command": ${JSON.stringify(row.command)}}}`)
      // 手順の ${#PECOT_HOOK_COMMAND} は文字数を数えるので、ロケールを UTF-8 に固定する
      const out = whenStepSync('長さの違うコマンドを読み込む', () => runShell(hookCase, SIZE_IN_SHELL, [HOOK_INPUT, payload], { env: { LC_ALL: 'C.UTF-8' } }))
      thenStepSync('文字数と OVERSIZE と子の長さが期待の値になっている', () => {
        expect(out).toMatchObject({ exitCode: 0 })
        expect(out.stdout).toBe(`${String(row.chars)}|${row.oversize}|${String(row.childLength)}`)
      })
    })
  })

  it('OVERSIZE フラグは、次の読み込みでリセットされる', async () => {
    await explains('`hook-input.sh` のテストです。長すぎるコマンドを読み込んだ後に、短いコマンドを読み込んだ場合に、`PECOT_HOOK_COMMAND_OVERSIZE` が空文字に戻ることを確認します。')
    const hookCase = givenStepSync('フックのテスト環境がある', () => createHookCase())
    const { big, small } = givenStepSync('長いコマンドの入力と短いコマンドの入力がある', () => ({
      big: jsonDumps({ tool_input: { command: 'a'.repeat(70_000) } }),
      small: jsonDumps({ tool_input: { command: 'ls' } }),
    }))
    const got = whenStepSync('長いコマンドと短いコマンドを続けて読み込む', () => load(hookCase, big, small))
    thenStepSync('OVERSIZE が空文字に戻っている', () => {
      expect(got.get('PECOT_HOOK_COMMAND')).toBe('ls')
      expect(got.get('PECOT_HOOK_COMMAND_OVERSIZE')).toBe('')
    })
  })
})
