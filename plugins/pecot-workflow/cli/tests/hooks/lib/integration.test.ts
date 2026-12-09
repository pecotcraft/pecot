/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// エントリ sh 経由の統合テスト。pre-tool-use-bash.sh を通して、コアスクリプトの deny・許可・警告の挙動を確かめる。
// Copilot CLI も同じエントリを通る。
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { gitRepository } from '../_helpers/git.js'
import { toArray, toRecord } from '../_helpers/json.js'
import { pluginRoot } from '../_helpers/paths.js'
import { run, runHookEntry } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { parseJson } from '../_helpers/text.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

const ENTRY = 'pre-tool-use-bash.sh'

function checkout(hookCase: HookCase, repository: string, branch: string): void {
  const result = run(hookCase, 'git', ['-C', repository, 'checkout', '-b', branch, '--quiet'])
  if (result.exitCode !== 0) throw new Error(`git checkout が ${String(result.exitCode)} で終わりました: ${result.stderr}`)
}

// CLAUDE_PROJECT_DIR を tmp/project に向けた空のプロジェクトを作る。
function setUpEmptyProject(hookCase: HookCase): string {
  const project = path.join(hookCase.temporaryPath, 'project')
  mkdirSync(project)
  hookCase.setEnv('CLAUDE_PROJECT_DIR', project)
  return project
}

// Copilot CLI 1.0.103 の PreToolUse 入力（PascalCase 定義では snake_case で、ツール名は Claude と同じ）。
function copilotToolPayload(command: string): Readonly<Record<string, unknown>> {
  return {
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command },
    session_id: 'copilot-session',
  }
}

function runEntry(hookCase: HookCase, payload: Readonly<Record<string, unknown>>, cwd?: string): RunResult {
  return runHookEntry(hookCase, ENTRY, payload, cwd === undefined ? {} : { cwd })
}

function rowsOf(commands: readonly string[]): { readonly label: string }[] {
  return commands.map(label => ({ label }))
}

describe('統合: エントリ', () => {
  it('Claude Code のエントリで gh pr create を送るとき、deny を返す', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。Claude Code のエントリに `gh pr create` を渡した場合に、`deny` の判定を返し、トップレベルの `decision` は出力しないことを確認します。')
    const { hookCase } = givenStepSync('空のプロジェクトがある', () => {
      const hookCase = createHookCase()
      setUpEmptyProject(hookCase)
      return { hookCase }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, { tool_input: { command: 'gh pr create' } }))
    thenStepSync('終了コードが 0 で、deny を返し、トップレベルの decision を出力しない', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
      expect(result.stdout).not.toContain('"decision"')
    })
  })

  it('Claude Code のエントリで設定の無いまま --no-verify を送るとき、何も出力しない', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。設定ファイルがない状態で Claude Code のエントリに `git commit --no-verify` を渡した場合に、標準出力に何も出力しないことを確認します。')
    const { hookCase } = givenStepSync('空のプロジェクトがある', () => {
      const hookCase = createHookCase()
      setUpEmptyProject(hookCase)
      return { hookCase }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, { tool_input: { command: 'git commit --no-verify' } }))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('Claude Code のエントリで git-no-verify-check を有効にして --no-verify を送るとき、deny を返す', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。`git-no-verify-check` を有効にして `git commit --no-verify` を渡した場合に、`deny` の判定と、`--no-verify` を含む理由を返すことを確認します。')
    const { hookCase } = givenStepSync('git-no-verify-check を有効にした設定のファイルと空のプロジェクトがある', () => {
      const hookCase = createHookCase()
      setUpEmptyProject(hookCase)
      hooksConfig(hookCase).write({ 'git-no-verify-check': true })
      return { hookCase }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, { tool_input: { command: 'git commit --no-verify' } }))
    thenStepSync('終了コードが 0 で、deny と --no-verify を含む理由を返す', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
      expect(result.stdout).not.toContain('"decision"')
      expect(result.stdout).toContain('--no-verify')
    })
  })

  it('Claude Code のエントリで許可されるコマンドを送るとき、何も出力しない', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。Claude Code のエントリに許可されるコマンド（`git status`）を渡した場合に、標準出力に何も出力しないことを確認します。')
    const { hookCase } = givenStepSync('空のプロジェクトがある', () => {
      const hookCase = createHookCase()
      setUpEmptyProject(hookCase)
      return { hookCase }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, { tool_input: { command: 'git status' } }))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  // PR のマージ・Bash の pecot・大きすぎるコマンドは止めず、何も返さない（spec 025 FR-001〜FR-008）。
  it.for(rowsOf([
    'gh pr merge 810',
    'pecot pr create ./x.md',
    'pecot issue quick -m x -r owner/repo',
    'pecot issue create x.md',
    'pecot pr create x.md --dry-run',
    '"${CLAUDE_PLUGIN_ROOT}/bin/pecot" issue show 1',
  ]))(
    'Claude Code のエントリでコマンドが $label のとき、何も出力しない',
    async (row) => {
      await explains(`エントリ（\`pre-tool-use-bash.sh\`）を通した統合テストです。Claude Code のエントリにコマンド \`${row.label}\` を渡した場合に、止めずに標準出力へ何も出力しないことを確認します。`)
      const { hookCase } = givenStepSync('空のプロジェクトがある', () => {
        const hookCase = createHookCase()
        setUpEmptyProject(hookCase)
        return { hookCase }
      })
      const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, { tool_input: { command: row.label } }))
      thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    },
  )

  // ガードを通さずに素通しする。/tmp を含めると tmp-path-warner がコマンドを読み直して警告するので含めない。
  it('Claude Code のエントリでコマンドが上限のバイト数を超えるとき、何も出力しない', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。コマンドがバイト数の上限（約 70,000 バイト）を超える場合に、ガードを通さず、標準出力に何も出力しないことを確認します。')
    const { hookCase, command } = givenStepSync('空のプロジェクトと上限を超えるコマンドがある', () => {
      const hookCase = createHookCase()
      setUpEmptyProject(hookCase)
      const command = `echo ${'x'.repeat(70_000)}`
      return { hookCase, command }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, { tool_input: { command } }))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  // 撤廃の前の版が作った免除のフラグは、どの判定にも使われない（FR-004）。
  it.for(rowsOf(['gh pr merge 810', 'pecot issue quick -m x -r owner/repo', 'gh pr create']))(
    '免除のフラグを残したまま $label を送っても、結果は変わらない',
    async (row) => {
      await explains(`エントリ（\`pre-tool-use-bash.sh\`）を通した統合テストです。撤廃前の版が作った免除のフラグのファイルが残っていても、コマンド \`${row.label}\` の標準出力が、フラグのない場合と同じになることを確認します。`)
      const { withoutFlags } = givenStepSync('免除のフラグの無い空のプロジェクトがある', () => {
        const withoutFlags = createHookCase()
        setUpEmptyProject(withoutFlags)
        return { withoutFlags }
      })
      const { hookCase } = givenStepSync('免除のフラグを置いた空のプロジェクトがある', () => {
        const hookCase = createHookCase()
        const project = setUpEmptyProject(hookCase)
        const state = path.join(project, '.pecot', 'state')
        mkdirSync(state, { recursive: true })
        for (const flag of ['pr-create-slash-pending', 'issue-create-slash-pending', 'merge-slash-pending']) {
          writeFileSync(path.join(state, flag), 'w-quick\n')
        }
        return { hookCase }
      })
      const expected = whenStepSync('フラグの無いプロジェクトで pre-tool-use-bash.sh のエントリを動かす', () => runEntry(withoutFlags, { tool_input: { command: row.label } }))
      const result = whenStepSync('フラグのあるプロジェクトで pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, { tool_input: { command: row.label } }))
      thenStepSync('終了コードが 0 で、標準出力がフラグの無い場合と同じになっている', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe(expected.stdout)
      })
    },
  )

  it('Copilot CLI のエントリで git-no-verify-check を有効にして --no-verify を送るとき、トップレベルの decision を使わず deny を返す', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。Copilot CLI のエントリに `git commit --no-verify` を渡した場合に、トップレベルの `decision` を使わず、`deny` の判定を返すことを確認します。')
    const { hookCase, repository } = givenStepSync('git のリポと git-no-verify-check を有効にした設定のファイルがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase)
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      hooksConfig(hookCase).write({ 'git-no-verify-check': true })
      return { hookCase, repository }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, copilotToolPayload('git commit --no-verify'), repository))
    thenStepSync('終了コードが 0 で、deny を返し、トップレベルの decision を出力しない', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
      // Copilot CLI はトップレベルの decision を無視するため、deny は hookSpecificOutput で出す。
      expect(result.stdout).not.toContain('"decision"')
      expect(result.stdout).toContain('git-no-verify-check')
    })
  })

  it('Copilot CLI のエントリで許可されるコマンドを送るとき、何も出力しない', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。Copilot CLI のエントリに許可されるコマンド（`git status`）を渡した場合に、標準出力に何も出力しないことを確認します。')
    const { hookCase, repository } = givenStepSync('git のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase)
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      return { hookCase, repository }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, copilotToolPayload('git status'), repository))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('Copilot CLI のエントリで gh pr create を送るとき、deny を返す', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。Copilot CLI のエントリに `gh pr create` を渡した場合に、`deny` の判定を返し、メッセージに `gh-pr-create-check` を含めることを確認します。')
    const { hookCase, repository } = givenStepSync('git のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase)
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      return { hookCase, repository }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, copilotToolPayload('gh pr create'), repository))
    thenStepSync('終了コードが 0 で、deny を返し、gh-pr-create-check を含む', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('"permissionDecision": "deny"')
      expect(result.stdout).toContain('gh-pr-create-check')
    })
  })

  it('Copilot CLI のエントリで Bash 以外のツールを送るとき、何も出力しない', async () => {
    await explains('エントリ（`pre-tool-use-bash.sh`）を通した統合テストです。Copilot CLI のエントリに Bash 以外のツール（`report_intent`）の入力を渡した場合に、標準出力に何も出力しないことを確認します。')
    const { hookCase, repository } = givenStepSync('git のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase)
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      return { hookCase, repository }
    })
    const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(
      hookCase,
      { hook_event_name: 'PreToolUse', tool_name: 'report_intent', tool_input: { intent: 't' } },
      repository,
    ))
    thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it.for(rowsOf(['gh pr merge 810', 'pecot pr create ./x.md', 'pecot issue quick -m x -r owner/repo', 'pecot pr create x.md --dry-run']))(
    'Copilot CLI のエントリでコマンドが $label のとき、何も出力しない',
    async (row) => {
      await explains(`エントリ（\`pre-tool-use-bash.sh\`）を通した統合テストです。Copilot CLI のエントリにコマンド \`${row.label}\` を渡した場合に、止めずに標準出力へ何も出力しないことを確認します。`)
      const { hookCase, repository } = givenStepSync('git のリポがある', () => {
        const hookCase = createHookCase()
        const repository = gitRepository(hookCase)
        hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
        return { hookCase, repository }
      })
      const result = whenStepSync('pre-tool-use-bash.sh のエントリを動かす', () => runEntry(hookCase, copilotToolPayload(row.label), repository))
      thenStepSync('終了コードが 0 で、標準出力が空になっている', () => {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toBe('')
      })
    },
  )
})

// 両方の hooks.json から、hook 入力の event と matcher で選んだエントリを流す（spec 025 US2 の Independent Test）。
const DEFINITION_FILES = ['hooks/hooks.json', 'com.github.copilot/hooks/hooks.json']
const ENTRY_FILE = /\/hooks\/(?<file>[\w.-]+\.sh)$/u
// 撤廃の前の版が残した状態のファイル。読む側が無いので害が無い（FR-023 と同じ考え）。
const LEGACY_STATE_FILES = ['issue-pending', '.wip-branch-linked', '.auto-push-urls']
// .pecot の初期化（変えない振る舞い）が書く印。先に置き、新しいファイルの判定から外す。
const SYNC_MARKER = '.plugin-sync-version'

// key（ツール名・source・通知の種類）が matcher に入るエントリのファイル名を返す。
function selectedEntries(definitionFile: string, event: string, key: string): string[] {
  const text = readFileSync(path.join(pluginRoot, definitionFile), 'utf8')
  const hooks = toRecord(toRecord(parseJson(text), definitionFile)['hooks'], 'hooks')
  const entries = toArray(Reflect.get(hooks, event) ?? [], event)
  return entries.flatMap((value) => {
    const entry = toRecord(value, 'entry')
    const matcher = entry['matcher']
    if (typeof matcher === 'string' && !matcher.split('|').includes(key)) return []
    return toArray(entry['hooks'], 'hooks').map((hook) => {
      const file = ENTRY_FILE.exec(String(toRecord(hook, 'hook')['command']))?.groups?.['file']
      if (file === undefined) throw new Error(`command が hooks/<file>.sh を指していない: ${definitionFile}`)
      return file
    })
  })
}

interface HookInput {
  readonly label: string
  readonly event: string
  readonly key: string
  readonly payload: Readonly<Record<string, unknown>>
  // エントリが残るイベントか。撤廃したものは、どちらの定義でも空になる
  readonly hasEntries: boolean
}

const HOOK_INPUTS: readonly HookInput[] = [
  { label: 'UserPromptSubmit（/pecot-w:w-quick）', event: 'UserPromptSubmit', key: '', payload: { prompt: '/pecot-w:w-quick README の誤字を直す' }, hasEntries: true },
  { label: 'SessionStart', event: 'SessionStart', key: 'startup', payload: { source: 'startup' }, hasEntries: true },
  { label: 'SessionStart（compact）', event: 'SessionStart', key: 'compact', payload: { source: 'compact' }, hasEntries: true },
  { label: 'Stop', event: 'Stop', key: '', payload: { stop_hook_active: false }, hasEntries: false },
  { label: 'Notification', event: 'Notification', key: 'permission_prompt', payload: { notification_type: 'permission_prompt', message: 'm' }, hasEntries: false },
  { label: 'Pre の Skill', event: 'PreToolUse', key: 'Skill', payload: { tool_name: 'Skill', tool_input: { skill: 'pecot-w:w-quick' } }, hasEntries: true },
  { label: 'Pre の Edit', event: 'PreToolUse', key: 'Edit', payload: { tool_name: 'Edit', tool_input: { file_path: 'README.md', old_string: 'a', new_string: 'b' } }, hasEntries: false },
  { label: 'Pre の Bash（git checkout）', event: 'PreToolUse', key: 'Bash', payload: { tool_name: 'Bash', tool_input: { command: 'git checkout -b feat/x' } }, hasEntries: true },
  { label: 'Post の Skill', event: 'PostToolUse', key: 'Skill', payload: { tool_name: 'Skill', tool_input: { skill: 'pecot-w:w-quick' }, tool_response: { success: true } }, hasEntries: false },
  {
    label: 'Post の Bash（commit）',
    event: 'PostToolUse',
    key: 'Bash',
    payload: { tool_name: 'Bash', tool_input: { command: 'git commit -m x' }, tool_response: { stdout: '[feat/x abc1234] x\n 1 file changed', stderr: '', interrupted: false } },
    hasEntries: false,
  },
]

// 古い状態のファイルと、untracked のファイルを持つリポを作る。
function setUpLegacyRepository(hookCase: HookCase): string {
  const repository = gitRepository(hookCase, 'legacy')
  const state = path.join(repository, '.pecot', 'state')
  mkdirSync(state, { recursive: true })
  for (const file of [...LEGACY_STATE_FILES, SYNC_MARKER]) writeFileSync(path.join(state, file), 'w-quick\n')
  writeFileSync(path.join(repository, 'untracked.txt'), 'x\n')
  hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
  hookCase.setEnv('CLAUDE_PLUGIN_ROOT', pluginRoot)
  hooksConfig(hookCase).write({})
  return repository
}

// SessionStart はセッション名だけを返してよい。
function allowedKeys(event: string): string[] {
  return event === 'SessionStart' ? ['hookEventName', 'sessionTitle'] : []
}

describe('統合: 撤廃したリマインダーと自動 push', () => {
  it.for(HOOK_INPUTS)('$label を両方の定義のエントリに流すとき、文脈を足さず、状態のファイルを作らない', async (row) => {
    await explains(`撤廃したリマインダーと自動 push のテストです。${row.label} の入力を、2 つの定義のエントリへ流した場合に、\`additionalContext\` を出力せず、状態のファイルを作成しないことを確認します。`)
    const { hookCase, repository, state, before, payload } = givenStepSync('古い状態のファイルを持つリポがある', () => {
      const hookCase = createHookCase()
      const repository = setUpLegacyRepository(hookCase)
      const state = path.join(repository, '.pecot', 'state')
      const before = new Set(readdirSync(state))
      const payload = { hook_event_name: row.event, cwd: repository, session_id: 's', transcript_path: '/t/s.jsonl', ...row.payload }
      return { hookCase, repository, state, before, payload }
    })
    const runs = whenStepSync('両方の定義のエントリを選ぶ', () => DEFINITION_FILES.map(definitionFile => ({ definitionFile, entries: selectedEntries(definitionFile, row.event, row.key) })))
    const outputs = whenStepSync('選んだエントリに入力を流す', () => runs.map(({ definitionFile, entries }) => ({
      definitionFile,
      results: entries.map(entry => ({ entry, result: runHookEntry(hookCase, entry, payload, { cwd: repository }) })),
    })))
    thenStepSync('文脈を足さず、状態のファイルも作られていない', () => {
      for (const { definitionFile, entries } of runs) {
        expect(entries.length > 0, `${definitionFile} のエントリの有無`).toBe(row.hasEntries)
      }
      for (const { definitionFile, results } of outputs) {
        for (const { entry, result } of results) {
          expect(result.exitCode, `${definitionFile} ${entry}`).toBe(0)
          expect(result.stdout, `${definitionFile} ${entry}`).not.toContain('additionalContext')
          if (result.stdout.trim() === '') continue
          const output = toRecord(parseJson(result.stdout), entry)
          expect(Object.keys(output), `${definitionFile} ${entry}`).toEqual(allowedKeys(row.event).length > 0 ? ['hookSpecificOutput'] : [])
          expect(Object.keys(toRecord(output['hookSpecificOutput'], 'hookSpecificOutput'))).toEqual(allowedKeys(row.event))
        }
      }
      expect(readdirSync(state).filter(file => !before.has(file))).toEqual([])
    })
  })
})

// Copilot CLI の定義から選んだエントリに、Copilot CLI の形の入力を流す（spec 025 SC-007）。
const COPILOT_DEFINITION = 'com.github.copilot/hooks/hooks.json'

interface CopilotGuardRow {
  readonly label: string
  readonly command: string
  readonly branch: string
  readonly decision: string
  readonly reason: string
}

const COPILOT_GUARD_ROWS: readonly CopilotGuardRow[] = [
  { label: 'gh pr create', command: 'gh pr create', branch: 'feat/x/1', decision: 'deny', reason: 'gh-pr-create-check' },
  { label: 'gh issue create', command: 'gh issue create -t x -b y', branch: 'feat/x/1', decision: 'deny', reason: 'gh-issue-create-check' },
  { label: 'レビューの定型 clone', command: 'git clone --depth 1 https://github.com/foo/bar .pecot/work/788/reviewer/bar', branch: 'feat/x/1', decision: 'allow', reason: 'reviewer-clone-allow' },
]

describe('統合: Copilot CLI の定義', () => {
  it.for(COPILOT_GUARD_ROWS)('Copilot CLI の定義のエントリに $label を流すとき、残る判定を返す', async (row) => {
    await explains(`Copilot CLI 向けの定義のテストです。エントリに ${row.label} を流した場合に、期待する判定（\`deny\` か \`allow\`）と理由を返し、トップレベルの \`decision\` は出力しないことを確認します。`)
    const { hookCase, repository } = givenStepSync('作業のブランチにいる git のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase)
      checkout(hookCase, repository, row.branch)
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      return { hookCase, repository }
    })
    const entries = whenStepSync('定義のエントリを選ぶ', () => selectedEntries(COPILOT_DEFINITION, 'PreToolUse', 'Bash'))
    const results = whenStepSync('選んだエントリにコマンドを流す', () => entries.map(entry => runHookEntry(hookCase, entry, copilotToolPayload(row.command), { cwd: repository })))
    thenStepSync('エントリが 1 つで、期待の判定と理由を返す', () => {
      expect(entries).toEqual([ENTRY])
      for (const result of results) {
        expect(result.exitCode).toBe(0)
        expect(result.stdout).toContain(`"permissionDecision": "${row.decision}"`)
        expect(result.stdout).not.toContain('"decision"')
        expect(result.stdout).toContain(row.reason)
      }
    })
  })
})
