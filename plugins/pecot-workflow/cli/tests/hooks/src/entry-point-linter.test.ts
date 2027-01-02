/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// エントリーポイントリンターのテスト。
// .githooks/pre-commit/check-entry-point-logic.sh の挙動を検証する。
// ディスパッチャに含めてよい構文は PASS とする（shebang / SCRIPT_DIR / 早期リターン / スクリプト呼び出し）。
// ロジックは VIOLATION として報告する（for / while / case / 関数定義 / grep-sed-awk / mkdir-touch-rm）。
import { readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { hooksDirectory, projectRoot } from '../_helpers/paths.js'
import { run } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { splitLines } from '../_helpers/text.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('GITHOOKS-HOOK-REPOSITORY_LAYOUT')

const LINTER = path.join(projectRoot, '.githooks', 'pre-commit', 'check-entry-point-logic.sh')

function runLinter(hookCase: HookCase, ...targets: readonly string[]): RunResult {
  return run(hookCase, 'bash', [LINTER, ...targets])
}

// 行の配列を改行でつなぐ。末尾の空要素が最後の改行になる。
function joinLines(...lines: readonly string[]): string {
  return lines.join('\n')
}

// パスするケース。
const PASS_FIXTURES = [
  {
    label: 'ハンドラを呼ぶだけ',
    name: 'clean.sh',
    content: joinLines('#!/bin/bash', 'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"', '"$SCRIPT_DIR/src/handler.sh"', ''),
  },
  {
    label: 'jq で振り分ける',
    name: 'jq_dispatch.sh',
    content: joinLines(
      '#!/bin/bash',
      'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
      'INPUT=$(cat)',
      'TOOL_NAME=$(echo "$INPUT" | jq -r \'.tool_name\')',
      '[ -z "$TOOL_NAME" ] && exit 0',
      '"$SCRIPT_DIR/src/handler.sh"',
      'exit 0',
      '',
    ),
  },
  {
    label: 'source と export',
    name: 'source_export.sh',
    content: joinLines(
      '#!/bin/bash',
      'set -euo pipefail',
      'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
      'LIB_DIR="$SCRIPT_DIR/src"',
      'source "$LIB_DIR/common.sh"',
      'export HOOK_COMMAND="$COMMAND"',
      'OUTPUT=$("$LIB_DIR/core/check.sh")',
      'if [ $? -eq 1 ]; then',
      '    echo "$OUTPUT"',
      '    exit 1',
      'fi',
      'exit 0',
      '',
    ),
  },
  {
    label: 'コメントだけ',
    name: 'comments_only.sh',
    content: joinLines('#!/bin/bash', '# This is a comment', '# Another comment', '', '# More comments', '', ''),
  },
  {
    label: 'パイプでハンドラに渡す',
    name: 'pipe_exec.sh',
    content: joinLines(
      '#!/bin/bash',
      'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
      'INPUT=$(cat)',
      'echo "$INPUT" | "$SCRIPT_DIR/src/handler.sh"',
      'exit 0',
      '',
    ),
  },
  {
    label: '早期リターン',
    name: 'early_return.sh',
    content: joinLines(
      '#!/bin/bash',
      'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"',
      'INPUT=$(cat)',
      'MODE=$(echo "$INPUT" | jq -r \'.mode\')',
      '[ "$MODE" != "active" ] && exit 0',
      '"$SCRIPT_DIR/src/handler.sh"',
      'exit 0',
      '',
    ),
  },
]

// 実エントリポイント全件の確認。pre-commit の guard は staged ファイルしか見ないため、全件の違反 0 と一覧の一致はここで担保する。

// 引数なし実行（= guard 内蔵の ALL_ENTRY_POINTS を対象）。パスはリポルート相対。
function runLinterAllEntryPoints(hookCase: HookCase): RunResult {
  return run(hookCase, 'bash', [LINTER], { cwd: projectRoot })
}

function realEntryPoints(): Set<string> {
  const names = readdirSync(hooksDirectory).filter(name => name.endsWith('.sh'))
  return new Set(names.map(name => path.relative(projectRoot, path.join(hooksDirectory, name)).split(path.sep).join('/')))
}

// guard 出力から確認対象パスを復元する（PASS / VIOLATION / WARNING の 3 形態）。
function reportedTargets(stdout: string): Set<string> {
  const targets = new Set<string>()
  for (const line of splitLines(stdout)) {
    const prefix = ['PASS: ', 'VIOLATION: ', 'WARNING: File not found: '].find(candidate => line.startsWith(candidate))
    if (prefix !== undefined) targets.add(line.slice(prefix.length).trim())
  }
  return targets
}

describe('check-entry-point-logic.sh', () => {
  it.for(PASS_FIXTURES)('ディスパッチャとして許される構文（$label）のとき、PASS を返す', async (row) => {
    await explains(`エントリポイントのリンター（\`check-entry-point-logic.sh\`）のテストです。ディスパッチャとして許される構文（${row.label}）だけのスクリプトを実行した場合に、終了コード 0 で終了し、\`PASS:\` を出力することを確認します。`)
    const { hookCase, target } = givenStepSync('ディスパッチャとして許される構文のスクリプトがある', () => {
      const hookCase = createHookCase()
      const target = path.join(hookCase.temporaryPath, row.name)
      writeFileSync(target, row.content)
      return { hookCase, target }
    })
    const result = whenStepSync('エントリポイントのリンターを動かす', () => {
      return runLinter(hookCase, target)
    })
    thenStepSync('PASS を返す', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('PASS:')
    })
  })

  it('実在するクリーンなエントリポイントは、PASS を返す', async () => {
    await explains('エントリポイントのリンター（`check-entry-point-logic.sh`）のテストです。実在する `session-start.sh` を実行した場合に、終了コード 0 で終了し、`PASS:` を出力することを確認します。')
    const hookCase = givenStepSync('実在する session-start.sh が対象になっている', () => {
      return createHookCase()
    })
    const result = whenStepSync('エントリポイントのリンターを動かす', () => {
      return runLinter(hookCase, path.join(hooksDirectory, 'session-start.sh'))
    })
    thenStepSync('PASS を返す', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('PASS:')
    })
  })

  // 違反するケース。
  it.for([
    {
      label: 'for ループ',
      name: 'for_loop.sh',
      content: joinLines('#!/bin/bash', 'for file in *.sh; do', '    echo "$file"', 'done', ''),
      marker: 'for file',
    },
    {
      label: 'while ループ',
      name: 'while_loop.sh',
      content: joinLines('#!/bin/bash', 'while read -r line; do', '    echo "$line"', 'done', ''),
      marker: 'while read',
    },
    {
      label: 'case',
      name: 'case_esac.sh',
      content: joinLines('#!/bin/bash', 'case "$1" in', '    start) echo "starting" ;;', '    stop) echo "stopping" ;;', 'esac', ''),
      marker: 'case "$1"',
    },
    {
      label: '関数定義',
      name: 'func_def.sh',
      content: joinLines('#!/bin/bash', 'my_function() {', '    echo "hello"', '}', ''),
      marker: 'my_function()',
    },
    {
      label: 'grep と sed',
      name: 'grep_sed.sh',
      content: joinLines(
        '#!/bin/bash',
        'INPUT=$(cat)',
        'RESULT=$(echo "$INPUT" | grep -oP \'pattern\')',
        'echo "$RESULT" | sed \'s/old/new/\'',
        '',
      ),
      marker: 'grep -oP',
    },
    {
      label: 'mkdir・touch・rm',
      name: 'file_ops.sh',
      content: joinLines('#!/bin/bash', 'mkdir -p "$WORK_DIR/test"', 'touch "$WORK_DIR/test/file"', 'rm -f "$WORK_DIR/test/file"', ''),
      marker: 'mkdir',
    },
  ])('ロジック（$label）を含むとき、VIOLATION を報告する', async (row) => {
    await explains(`エントリポイントのリンター（\`check-entry-point-logic.sh\`）のテストです。ロジック（${row.label}）を含むスクリプトを実行した場合に、終了コード 1 で終了し、\`VIOLATION:\` と該当箇所（\`${row.marker}\`）を出力することを確認します。`)
    const { hookCase, target } = givenStepSync('ロジックを含むスクリプトがある', () => {
      const hookCase = createHookCase()
      const target = path.join(hookCase.temporaryPath, row.name)
      writeFileSync(target, row.content)
      return { hookCase, target }
    })
    const result = whenStepSync('エントリポイントのリンターを動かす', () => {
      return runLinter(hookCase, target)
    })
    thenStepSync('VIOLATION を報告する', () => {
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('VIOLATION:')
      expect(result.stdout).toContain(row.marker)
    })
  })

  it('実エントリポイント全件が、違反 0 かつ exit 0 で、未確認の WARNING も無い', async () => {
    await explains('エントリポイントのリンター（`check-entry-point-logic.sh`）のテストです。実在するすべてのエントリポイントを実行した場合に、違反が 0 件で終了コード 0 になり、`WARNING` を出力せず、clean の件数が実在する数と一致することを確認します。')
    const hookCase = givenStepSync('実在する全エントリポイントが対象になっている', () => {
      return createHookCase()
    })
    const result = whenStepSync('エントリポイントのリンターを動かす', () => {
      return runLinterAllEntryPoints(hookCase)
    })
    thenStepSync('違反が 0 件で、未確認の WARNING も無い', () => {
      const expectedCount = realEntryPoints().size
      // 実在しないパスが一覧に残ると、clean へ誤計上される
      expect(result.stdout).not.toContain('WARNING')
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain(`0 files with violations, ${String(expectedCount)} files clean`)
    })
  })

  // 一覧に実在しないパスが残ると WARNING 付きで clean 計上され、実在するエントリが一覧から抜けると恒久的に未確認になる。
  // どちらも guard を pass させてしまうため、実ファイル集合との一致をここで固定する。
  it('ALL_ENTRY_POINTS の一覧と hooks/*.sh が、双方向で一致する', async () => {
    await explains('エントリポイントのリンター（`check-entry-point-logic.sh`）のテストです。対象の一覧（`ALL_ENTRY_POINTS`）と、`hooks` 直下の実在する `*.sh` の集合が、過不足なく一致することを確認します。')
    const hookCase = givenStepSync('実在する全エントリポイントが対象になっている', () => {
      return createHookCase()
    })
    const result = whenStepSync('エントリポイントのリンターを動かす', () => {
      return runLinterAllEntryPoints(hookCase)
    })
    thenStepSync('報告した対象が実在する集合と双方向で一致する', () => {
      expect(reportedTargets(result.stdout)).toEqual(realEntryPoints())
    })
  })

  it('クリーンなものと違反するものが両方あるとき、件数を分けて報告する', async () => {
    await explains('エントリポイントのリンター（`check-entry-point-logic.sh`）のテストです。違反のないスクリプトと違反のあるスクリプトを同時に実行した場合に、`PASS:` と `VIOLATION:` の両方を出力し、件数を分けて報告することを確認します。')
    const { hookCase, clean, dirty } = givenStepSync('クリーンなスクリプトと違反するスクリプトがある', () => {
      const hookCase = createHookCase()
      const clean = path.join(hookCase.temporaryPath, 'clean.sh')
      writeFileSync(clean, joinLines('#!/bin/bash', 'SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"', '"$SCRIPT_DIR/src/handler.sh"', ''))
      const dirty = path.join(hookCase.temporaryPath, 'dirty.sh')
      writeFileSync(dirty, joinLines('#!/bin/bash', 'for i in 1 2 3; do', '    echo "$i"', 'done', ''))

      return { hookCase, clean, dirty }
    })
    const result = whenStepSync('エントリポイントのリンターを動かす', () => {
      return runLinter(hookCase, clean, dirty)
    })
    thenStepSync('件数を分けて報告する', () => {
      expect(result.exitCode).toBe(1)
      expect(result.stdout).toContain('PASS:')
      expect(result.stdout).toContain('VIOLATION:')
      expect(result.stdout).toContain('1 files with violations, 1 files clean')
    })
  })
})
