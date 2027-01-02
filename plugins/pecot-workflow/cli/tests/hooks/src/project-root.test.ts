/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// src/core/project-root.sh のテスト。入力が空のケースだけ、git をテストダブルに替える。
import { mkdirSync, symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { gitRepository } from '../_helpers/git.js'
import { mockBin } from '../_helpers/mock-bin.js'
import { coreDirectory } from '../_helpers/paths.js'
import { runShell } from '../_helpers/run.js'
import { jsonDumps } from '../_helpers/text.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-COMMON')

const UNSET = '<unset>'
const PROJECT_ROOT_SH = path.join(coreDirectory, 'project-root.sh')

const FAKE_GIT = [
  'if [ "$1" = "-C" ] && [ "$2" = "$FAKE_WORKING_DIRECTORY" ] && [ "$3 $4" = "rev-parse --show-toplevel" ]; then',
  '    echo "$FAKE_TOPLEVEL"',
  '    exit 0',
  'fi',
  'exit 128',
  '',
].join('\n')

// project-root.sh を source した後の CLAUDE_PROJECT_DIR を返す（未設定は UNSET）。
function resolve(hookCase: HookCase, projectDirectory: string): string {
  const result = runShell(hookCase, 'source "$1" "$2"; printf "%s" "${CLAUDE_PROJECT_DIR-$3}"', [PROJECT_ROOT_SH, '', UNSET], {
    env: { CLAUDE_PROJECT_DIR: projectDirectory },
  })
  if (result.exitCode !== 0) throw new Error(`bash が ${String(result.exitCode)} で終わりました: ${result.stderr}`)
  return result.stdout
}

describe('project-root.sh', () => {
  it('入力が空のとき、CLAUDE_PROJECT_DIR を使う', async () => {
    await explains('`project-root.sh`（`CLAUDE_PROJECT_DIR` を解決するスクリプト）のテストです。入力が空の場合に、`CLAUDE_PROJECT_DIR` のリポジトリのルートを使うことを確認します。')
    const { hookCase, repository, sub } = givenStepSync('サブディレクトリのリポのルートを答える git のテストダブルがある', () => {
      const hookCase = createHookCase()
      const repository = path.join(hookCase.temporaryPath, 'session-repo')
      const sub = path.join(repository, 'sub')
      mkdirSync(sub, { recursive: true })
      mockBin(hookCase).install('git', FAKE_GIT)
      hookCase.setEnv('FAKE_WORKING_DIRECTORY', sub)
      hookCase.setEnv('FAKE_TOPLEVEL', repository)
      return { hookCase, repository, sub }
    })
    const resolved = whenStepSync('空の入力で解決する', () => resolve(hookCase, sub))
    thenStepSync('CLAUDE_PROJECT_DIR のリポの toplevel が使われる', () => {
      expect(resolved).toBe(repository)
    })
  })

  it('どのディレクトリも Git リポジトリの中に無いとき、直下の Git リポジトリを名前の順に選ぶ', async () => {
    await explains('`project-root.sh` のテストです。作業のディレクトリが Git リポジトリの外にある場合は、直下の Git リポジトリだけを名前の順で `PECOT_PROJECT_ROOTS` に入れることを確認します。シンボリックリンクと、Git リポジトリでないディレクトリは除きます。')
    const { hookCase, parent, repositories } = givenStepSync('2 つのリポジトリと、リポジトリへのリンクと、普通のディレクトリがある', () => {
      const hookCase = createHookCase()
      const repositories = ['work/b', 'work/a'].map(name => gitRepository(hookCase, name)).toReversed()
      const parent = path.join(hookCase.temporaryPath, 'work')
      symlinkSync(repositories[0] ?? '', path.join(parent, 'link'))
      mkdirSync(path.join(parent, 'plain'))
      return { hookCase, parent, repositories }
    })
    const result = whenStepSync('親のディレクトリを cwd にした入力で解決する', () => runShell(
      hookCase,
      'source "$1" "$2"; printf "%s" "$PECOT_PROJECT_ROOTS"',
      [PROJECT_ROOT_SH, jsonDumps({ cwd: parent })],
      { env: { CLAUDE_PROJECT_DIR: parent } },
    ))
    thenStepSync('2 つのリポジトリだけが名前の順に入っている', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout.split('\n')).toEqual(repositories)
    })
  })
})
