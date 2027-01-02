/**
@module-tag component
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// pecot-gitignore-ensure.sh のテスト。
// git はテストダブルに替える。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { mockBin } from '../_helpers/mock-bin.js'
import { coreDirectory } from '../_helpers/paths.js'
import { run } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { splitLines } from '../_helpers/text.js'
import { readOutput } from '../../../../../../tools/living-docs/src/vitest/attach.js'
import { explains } from '../../_helpers/explains.js'
import { testFeature } from '../../_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

testFeature('PW-HOOK-SESSION_START')

const ENSURE_SCRIPT = path.join(coreDirectory, 'pecot-gitignore-ensure.sh')

function runEnsure(hookCase: HookCase, projectDirectory: string): RunResult {
  hookCase.setEnv('CLAUDE_PROJECT_DIR', projectDirectory)
  return run(hookCase, 'bash', [ENSURE_SCRIPT])
}

describe('pecot-gitignore-ensure.sh', () => {
  it('--print は、書き込まずに定義を出力する', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。`--print` を指定した場合に、ファイルへ書き込まず、`.gitignore` に書く許可の一覧を標準出力に出力することを確認します。')
    const hookCase = givenStepSync('CLAUDE_PROJECT_DIR を外したフックのテスト環境がある', () => {
      const created = createHookCase()
      created.setEnv('CLAUDE_PROJECT_DIR', undefined)
      return created
    })
    const result = whenStepSync('--print で gitignore-ensure を動かす', () => run(hookCase, 'bash', [ENSURE_SCRIPT, '--print']))
    thenStepSync('終了コードが 0 で、許可の一覧を出力し、.pecot は作られない', () => {
      expect(result.exitCode).toBe(0)
      const lines = splitLines(result.stdout).filter(line => line !== '' && !line.startsWith('#'))
      expect(lines).toEqual([
        '*',
        '!/config/',
        '/config/*',
        '!/config/hooks-config.json',
        '!/config/projects/',
        '/config/projects/*',
        '!/config/projects/*.json',
      ])
      expect(existsSync(path.join(hookCase.temporaryPath, '.pecot'))).toBe(false)
    })
  })

  it('.pecot が無くても .gitignore を書き、--print の出力と一致する', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。`.pecot` ディレクトリが存在しない場合でも、`.gitignore` を書き込み、その内容が `--print` の出力と一致することを確認します。')
    const { hookCase, project } = givenStepSync('.pecot の無いプロジェクトがある', () => {
      const hookCase = createHookCase()
      const project = path.join(hookCase.temporaryPath, 'proj')
      mkdirSync(project)
      return { hookCase, project }
    })
    const ensured = whenStepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, project))
    const printed = whenStepSync('--print の出力を得る', () => run(hookCase, 'bash', [ENSURE_SCRIPT, '--print']).stdout)
    thenStepSync('終了コードが 0 で、書いた .gitignore が --print の出力と一致する', () => {
      expect(ensured.exitCode).toBe(0)
      expect(readOutput(path.join(project, '.pecot', '.gitignore'))).toBe(printed)
    })
  })

  it('git リポでないディレクトリの既存の内容も、上書きする', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。git リポジトリでないディレクトリに古い内容の `.gitignore` が存在する場合に、その内容を上書きすることを確認します。')
    const { hookCase, project } = givenStepSync('git リポでないディレクトリに古い .gitignore がある', () => {
      const hookCase = createHookCase()
      const project = path.join(hookCase.temporaryPath, 'plain')
      mkdirSync(path.join(project, '.pecot'), { recursive: true })
      // 本物の git は、リポの外の ls-files に 128 を返す
      mockBin(hookCase).install('git', 'exit 128\n')
      writeFileSync(path.join(project, '.pecot', '.gitignore'), 'stale\n')
      return { hookCase, project }
    })
    const ensured = whenStepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, project))
    const lines = whenStepSync('書いた .gitignore を読む', () => splitLines(readOutput(path.join(project, '.pecot', '.gitignore'))))
    thenStepSync('終了コードが 0 で、古い内容が消える', () => {
      expect(ensured.exitCode).toBe(0)
      expect(lines).not.toContain('stale')
    })
  })
})
