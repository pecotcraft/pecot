/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// pecot-state-guard.sh のテスト。
// .pecot 配下への書き込みガード（gitignore-before-write 規約）の単一実装を検証する。
// pecot_state_dir_ensure を source して呼び、終了コードと副作用を観測する。
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { claudeProjectDirectory, createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { isFile } from '../_helpers/files.js'
import { coreDirectory } from '../_helpers/paths.js'
import { runShell } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { splitLines } from '../_helpers/text.js'
import { readOutput } from '../../../../../../libs/interface-spec/src/vitest/attach.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

const GUARD_SCRIPT = path.join(coreDirectory, 'pecot-state-guard.sh')

// source guard && pecot_state_dir_ensure <dir> を実行する。shouldUnsetProjectDirectory のとき CLAUDE_PROJECT_DIR を unset してから呼ぶ。
function runEnsure(hookCase: HookCase, targetDirectory: string, shouldUnsetProjectDirectory = false): RunResult {
  const prefix = shouldUnsetProjectDirectory ? 'unset CLAUDE_PROJECT_DIR; ' : ''
  return runShell(hookCase, `${prefix}source "$1"; pecot_state_dir_ensure "$2"`, [GUARD_SCRIPT, targetDirectory])
}

function isDirectory(target: string): boolean {
  return existsSync(target) && statSync(target).isDirectory()
}

// claudeProjectDirectory は .pecot を作成済みなので、ガード本来の「.pecot 不在」のケースを作れるよう削除して、そのパスを返す。
function setUpAbsentPecot(hookCase: HookCase): string {
  const pecot = path.join(claudeProjectDirectory(hookCase), '.pecot')
  rmSync(pecot, { recursive: true, force: true })
  return pecot
}

describe('pecot-state-guard.sh', () => {
  it('.pecot が無いとき、失敗し、.pecot を新規作成しない', async () => {
    await explains('`pecot-state-guard.sh`（`.pecot` 配下へ書き込む前の確認）のテストです。`.pecot` が存在しない場合に、失敗して終了コード 0 以外を返し、`.pecot` を作成しないことを確認します。')
    const { hookCase, pecot } = givenStepSync('.pecot の無いプロジェクトがある', () => {
      const hookCase = createHookCase()
      return { hookCase, pecot: setUpAbsentPecot(hookCase) }
    })
    const result = whenStepSync('pecot_state_dir_ensure を動かす', () => runEnsure(hookCase, path.join(pecot, 'state')))
    thenStepSync('失敗し、.pecot を作らない', () => {
      expect(result.exitCode).not.toBe(0)
      expect(isDirectory(pecot)).toBe(false)
    })
  })

  it('.pecot があり .gitignore が無いとき、.gitignore を生成してからディレクトリを作る', async () => {
    await explains('`pecot-state-guard.sh` のテストです。`.pecot` はあるが `.gitignore` が存在しない場合に、先に `.gitignore` を生成し、そのあとで対象のディレクトリを作成することを確認します。')
    const { hookCase, pecot, hasGitignoreBefore } = givenStepSync('.gitignore の無い .pecot がある', () => {
      const hookCase = createHookCase()
      const pecot = setUpAbsentPecot(hookCase)
      mkdirSync(pecot, { recursive: true })
      return { hookCase, pecot, hasGitignoreBefore: isFile(path.join(pecot, '.gitignore')) }
    })
    const result = whenStepSync('pecot_state_dir_ensure を動かす', () => runEnsure(hookCase, path.join(pecot, 'state')))
    const gitignore = path.join(pecot, '.gitignore')
    thenStepSync('.gitignore と state ディレクトリができる', () => {
      expect(hasGitignoreBefore).toBe(false)
      expect(result.exitCode).toBe(0)
      expect(isFile(gitignore)).toBe(true)
      expect(isDirectory(path.join(pecot, 'state'))).toBe(true)
      // pecot-gitignore-ensure.sh の生成内容（許可の一覧）が含まれる
      expect(splitLines(readOutput(gitignore))).toContain('*')
    })
  })

  it('.pecot と .gitignore があるとき、既存の .gitignore の内容を変えない', async () => {
    await explains('`pecot-state-guard.sh` のテストです。`.pecot` と `.gitignore` が既に存在する場合に、`.gitignore` の内容を変更せず、対象のディレクトリを作成することを確認します。')
    const { hookCase, pecot } = givenStepSync('既存の .gitignore を持つ .pecot がある', () => {
      const hookCase = createHookCase()
      const pecot = setUpAbsentPecot(hookCase)
      mkdirSync(pecot, { recursive: true })
      writeFileSync(path.join(pecot, '.gitignore'), 'sentinel-existing-content\n')
      return { hookCase, pecot }
    })
    const result = whenStepSync('pecot_state_dir_ensure を動かす', () => runEnsure(hookCase, path.join(pecot, 'state')))
    thenStepSync('.gitignore が変わらず、state ディレクトリができる', () => {
      expect(result.exitCode).toBe(0)
      expect(readOutput(path.join(pecot, '.gitignore'))).toBe('sentinel-existing-content\n')
      expect(isDirectory(path.join(pecot, 'state'))).toBe(true)
    })
  })

  it('深いディレクトリを渡しても、作成する', async () => {
    await explains('`pecot-state-guard.sh` のテストです。`tmp/debug` のように深いディレクトリを渡した場合に、途中のディレクトリを含めて作成することを確認します。')
    const { hookCase, pecot } = givenStepSync('.gitignore のある .pecot がある', () => {
      const hookCase = createHookCase()
      const pecot = setUpAbsentPecot(hookCase)
      mkdirSync(pecot, { recursive: true })
      writeFileSync(path.join(pecot, '.gitignore'), 'x\n')
      return { hookCase, pecot }
    })
    const result = whenStepSync('深いディレクトリで pecot_state_dir_ensure を動かす', () => runEnsure(hookCase, path.join(pecot, 'tmp', 'debug')))
    thenStepSync('深いディレクトリができる', () => {
      expect(result.exitCode).toBe(0)
      expect(isDirectory(path.join(pecot, 'tmp', 'debug'))).toBe(true)
    })
  })

  it('CLAUDE_PROJECT_DIR が未設定のとき、失敗し、何も作らない', async () => {
    await explains('`pecot-state-guard.sh` のテストです。環境変数 `CLAUDE_PROJECT_DIR` が設定されていない場合に、失敗して終了コード 0 以外を返し、ディレクトリを作成しないことを確認します。')
    const { hookCase, target } = givenStepSync('プロジェクトのディレクトリと作られてはならないパスがある', () => {
      const hookCase = createHookCase()
      // claude_project_dir で .pecot を隔離するが、このケースは unset を別途指定する
      claudeProjectDirectory(hookCase)
      return { hookCase, target: path.join(hookCase.temporaryPath, 'should-not-be-created', 'state') }
    })
    const result = whenStepSync('CLAUDE_PROJECT_DIR を外して pecot_state_dir_ensure を動かす', () => runEnsure(hookCase, target, true))
    thenStepSync('失敗し、何も作らない', () => {
      expect(result.exitCode).not.toBe(0)
      expect(isDirectory(path.dirname(target))).toBe(false)
    })
  })
})
