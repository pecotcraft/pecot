/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは hooks 配下のみ */
// hooks の基準ディレクトリ（CLAUDE_PROJECT_DIR）の解決の規約の静的な確認。
import { globSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { hooksDirectory, pluginRoot } from './_helpers/paths.js'
import { resolveDirectoryVariables } from './_helpers/script-references.js'
import { comparePathParts, splitLines } from './_helpers/text.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('PW-HOOK-COMMON')

const entryPoints = globSync('*.sh', { cwd: hooksDirectory }).toSorted(comparePathParts)
const libraryScripts = globSync('src/**/*.sh', { cwd: hooksDirectory })
  .filter(relative => !relative.split('/').includes('tests'))
  .toSorted(comparePathParts)

const INPUT_LINE = 'INPUT=$(cat)'
// src/core を指す変数。CORE_DIR を定義するエントリポイントは $CORE_DIR 経由に限る。
const SOURCE_PATTERN = /^source "\$(?<variable>[A-Z_]+)(?<core>\/src\/core)?\/project-root\.sh" "\$INPUT"$/u
const FALLBACK_PATTERN = /\$\{CLAUDE_PROJECT_DIR:?-[^}]/u
// `git` の直後（大域オプションを挟んでも）に `-C` が無いまま rev-parse --show-toplevel を呼ぶ形。

const CWD_TOPLEVEL_PATTERN = /\bgit\b(?:(?!\s-C\b)[^|;&])+?\brev-parse\s+--show-toplevel\b/u

function readLines(relative: string): string[] {
  return splitLines(readFileSync(path.join(hooksDirectory, relative), 'utf8'))
}

function offendingLines(relative: string, pattern: Readonly<RegExp>): string[] {
  return readLines(relative)
    .filter(line => !line.trimStart().startsWith('#') && pattern.test(line))
    .map(line => line.trim())
}

describe('hooks の基準ディレクトリの規約', () => {
  it('エントリポイントと src のスクリプトを下限以上の数で列挙できる', async () => {
    await explains('hooks の基準ディレクトリ（`CLAUDE_PROJECT_DIR`）の規約の静的なテストです。エントリポイントと src のスクリプトを列挙した場合に、件数が下限（4 件と 16 件）以上であることを確認します。')
    const minimums = givenStepSync('エントリポイントの件数の下限が 4 件、src のスクリプトの件数の下限が 16 件になっている', () => ({ entry: 4, library: 16 }))
    const counts = whenStepSync('エントリポイントと src のスクリプトを列挙して数える', () => ({ entry: entryPoints.length, library: libraryScripts.length }))
    thenStepSync('件数がどちらも下限以上になっている', () => {
      expect(counts.entry).toBeGreaterThanOrEqual(minimums.entry)
      expect(counts.library).toBeGreaterThanOrEqual(minimums.library)
    })
  })

  it.for(entryPoints.map(label => ({ label })))('$label は、INPUT=$(cat) の直後に入力 JSON を引数にして project-root.sh を source する', async (row) => {
    await explains(`hooks の基準ディレクトリの規約の静的なテストです。エントリポイント \`${row.label}\` を読んだ場合に、\`INPUT=$(cat)\` の直後で \`project-root.sh\` を source していることを確認します。`)
    const target = givenStepSync('エントリポイントのパスがある', () => path.join(hooksDirectory, row.label))
    const text = whenStepSync('エントリポイントを読む', () => readFileSync(target, 'utf8'))
    thenStepSync('INPUT=$(cat) の直後で project-root.sh を source している', () => {
      const lines = splitLines(text).map(line => line.trim())
      expect(lines.filter(line => line === INPUT_LINE), `${row.label}: \`${INPUT_LINE}\` が 1 行ではありません`).toHaveLength(1)
      const sources = lines
        .map((line, index) => ({ index, groups: SOURCE_PATTERN.exec(line)?.groups }))
        .filter(candidate => candidate.groups !== undefined)
      expect(sources, `${row.label}: project-root.sh の source が 1 行ではありません`).toHaveLength(1)
      const source = sources[0]
      expect(source?.index, `${row.label}: project-root.sh の source は \`${INPUT_LINE}\` の直後に置いてください`).toBe(lines.indexOf(INPUT_LINE) + 1)
      const directoryVariables = resolveDirectoryVariables(text, hooksDirectory, pluginRoot)
      const base = directoryVariables.get(source?.groups?.['variable'] ?? '')
      expect(base, `${row.label}: 変数を解決できません`).toBeDefined()
      const core = (source?.groups?.['core'] ?? '').replace(/^\/+/u, '')
      expect(path.join(base ?? '', core, 'project-root.sh')).toBe(path.join(hooksDirectory, 'src', 'core', 'project-root.sh'))
    })
  })

  it.for(libraryScripts.map(label => ({ label })))('$label に CLAUDE_PROJECT_DIR の独自の fallback は無い', async (row) => {
    await explains(`hooks の基準ディレクトリの規約の静的なテストです。src のスクリプト \`${row.label}\` を読んだ場合に、\`CLAUDE_PROJECT_DIR\` の独自の fallback が無いことを確認します。`)
    const target = givenStepSync('src のスクリプトの相対パスがある', () => row.label)
    const offending = whenStepSync('fallback の行を探す', () => offendingLines(target, FALLBACK_PATTERN))
    thenStepSync('fallback の行が無い', () => {
      expect(offending, `${row.label}: CLAUDE_PROJECT_DIR の独自 fallback があります。基準ディレクトリはエントリポイントの project-root.sh が決めます`).toEqual([])
    })
  })

  it('fallback の検出パターンは既知の形を検出し、空の既定値の形は検出しない', async () => {
    await explains('hooks の基準ディレクトリの規約の静的なテストです。fallback の検出パターンに既知の形と空の既定値の形を当てた場合に、既知の形だけを検出することを確認します。')
    const lines = givenStepSync('既知の形の行 2 つと、空の既定値の形の行 2 つがある', () => ({
      detected: ['PROJECT_DIR="${CLAUDE_PROJECT_DIR:-$(pwd)}"', 'X="${CLAUDE_PROJECT_DIR-/tmp}"'],
      ignored: ['[[ -z "${CLAUDE_PROJECT_DIR:-}" ]] && exit 0', 'STATE_DIR="${CLAUDE_PROJECT_DIR}/.pecot/state"'],
    }))
    const results = whenStepSync('各行を fallback の検出パターンに当てる', () => ({
      detected: lines.detected.map(line => FALLBACK_PATTERN.test(line)),
      ignored: lines.ignored.map(line => FALLBACK_PATTERN.test(line)),
    }))
    thenStepSync('既知の形だけが検出される', () => {
      expect(results.detected).toEqual([true, true])
      expect(results.ignored).toEqual([false, false])
    })
  })

  it.for(libraryScripts.map(label => ({ label })))('$label はプロセスの cwd を基準にした git rev-parse --show-toplevel を呼ばない', async (row) => {
    await explains(`hooks の基準ディレクトリの規約の静的なテストです。src のスクリプト \`${row.label}\` を読んだ場合に、プロセスの cwd 基準の \`git rev-parse --show-toplevel\` を呼ばないことを確認します。`)
    const target = givenStepSync('src のスクリプトの相対パスがある', () => row.label)
    const offending = whenStepSync('toplevel を呼ぶ行を探す', () => offendingLines(target, CWD_TOPLEVEL_PATTERN))
    thenStepSync('cwd 基準の呼び出しが無い', () => {
      expect(offending, `${row.label}: プロセス cwd 基準の \`git rev-parse --show-toplevel\` があります。別ディレクトリを調べるときは \`git -C <dir>\` で対象を明示してください`).toEqual([])
    })
  })

  it('cwd 基準の toplevel の検出パターンは既知の形を検出し、-C 付きの形は検出しない', async () => {
    await explains('hooks の基準ディレクトリの規約の静的なテストです。toplevel の検出パターンに既知の形と `-C` 付きの形を当てた場合に、cwd 基準の形だけを検出することを確認します。')
    const lines = givenStepSync('cwd 基準の形の行 4 つと、-C 付きなどの行 3 つがある', () => ({
      detected: [
        'REPO_ROOT=$(git rev-parse --show-toplevel 2>/dev/null)',
        'if ! t=$(git rev-parse --show-toplevel 2>/dev/null); then',
        'P=$(git rev-parse --show-toplevel 2>/dev/null || pwd)',
        'X=$(git --no-pager rev-parse --show-toplevel)',
      ],
      ignored: [
        'git -C "$dir" rev-parse --show-toplevel 2>/dev/null',
        'cd "$d" && git -C . rev-parse --show-toplevel',
        'git rev-parse --git-dir',
      ],
    }))
    const results = whenStepSync('各行を toplevel の検出パターンに当てる', () => ({
      detected: lines.detected.map(line => CWD_TOPLEVEL_PATTERN.test(line)),
      ignored: lines.ignored.map(line => CWD_TOPLEVEL_PATTERN.test(line)),
    }))
    thenStepSync('cwd 基準の形だけが検出される', () => {
      expect(results.detected).toEqual([true, true, true, true])
      expect(results.ignored).toEqual([false, false, false])
    })
  })
})
