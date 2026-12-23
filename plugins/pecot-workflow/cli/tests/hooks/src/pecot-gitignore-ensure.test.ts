/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// pecot-gitignore-ensure.sh のテスト。
// 中身は許可の一覧で、実 git リポで、除外されるパスと戻るパスを確かめる。
import { existsSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { gitRepository } from '../_helpers/git.js'
import { coreDirectory } from '../_helpers/paths.js'
import { run } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { splitLines } from '../_helpers/text.js'
import { readOutput } from '../../../../../../libs/interface-spec/src/vitest/attach.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

const ENSURE_SCRIPT = path.join(coreDirectory, 'pecot-gitignore-ensure.sh')

function runEnsure(hookCase: HookCase, projectDirectory: string): RunResult {
  hookCase.setEnv('CLAUDE_PROJECT_DIR', projectDirectory)
  return run(hookCase, 'bash', [ENSURE_SCRIPT])
}

function git(hookCase: HookCase, repository: string, ...argv: readonly string[]): RunResult {
  return run(hookCase, 'git', ['-C', repository, ...argv])
}

function touch(target: string): void {
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, 'x\n')
}

function isTracked(hookCase: HookCase, repository: string): boolean {
  return git(hookCase, repository, 'ls-files', '--error-unmatch', '--', '.pecot/.gitignore').exitCode === 0
}

describe('pecot-gitignore-ensure.sh', () => {
  it('--print は、書き込まずに定義を出力する', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。`--print` を指定した場合に、ファイルへ書き込まず、`.gitignore` に書く許可の一覧（8 行）を標準出力に出力することを確認します。')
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

  it('許可の一覧は、生成物を除外し、config の一部を除外しない', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。実際の git リポジトリで、生成物（`tmp/` や `state/` など）は無視され、共有する設定ファイル（`config/projects/*.json`）は無視されないことを確認します。')
    const { hookCase, repository, ignored, kept } = givenStepSync('git のリポがあり、除外されるファイルと戻るファイルがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase, 'repo')
      const ignored = [
        'tmp/debug/plan-post-flow.log',
        'tmp/.session-start-common.lock',
        'state/x.json',
        'README.md',
        'CHANGELOG.md',
        'config/hooks-config.json',
        'config/hooks-config.json.sample',
        'config/hosts.json',
        'config/.env',
        'config/projects/.active',
        '.gitignore',
      ]
      const kept = ['config/projects/x.json']
      return { hookCase, repository, ignored, kept }
    })
    const ensured = whenStepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, repository))
    const { ignoredExitCodes, keptExitCodes, ignoredPaths } = whenStepSync('除外されるファイルと戻るファイルを置き、git check-ignore で各パスを調べる', () => {
      const pecot = path.join(repository, '.pecot')
      for (const relative of [...ignored, ...kept]) {
        if (relative !== '.gitignore') touch(path.join(pecot, relative))
      }
      // work が別の場所を指す symlink でも除外する
      const shared = path.join(hookCase.temporaryPath, 'shared-work')
      mkdirSync(shared)
      symlinkSync(shared, path.join(pecot, 'work'))
      const ignoredPaths = [...ignored, 'work']
      return {
        ignoredPaths,
        ignoredExitCodes: ignoredPaths.map(relative => git(hookCase, repository, 'check-ignore', `.pecot/${relative}`).exitCode),
        keptExitCodes: kept.map(relative => git(hookCase, repository, 'check-ignore', `.pecot/${relative}`).exitCode),
      }
    })
    thenStepSync('終了コードが 0 で、生成物は除外され、config/projects/*.json は除外されない', () => {
      expect(ensured.exitCode).toBe(0)
      // ignore されるものは 0、ignore されないものは 1 を返す
      expect(ignoredExitCodes, `${ignoredPaths.join(', ')} は ignore されるはず`).toEqual(ignoredPaths.map(() => 0))
      expect(keptExitCodes, `${kept.join(', ')} は ignore されないはず`).toEqual(kept.map(() => 1))
    })
  })

  it('追跡している .gitignore を書き換えると、差分が変更として現れる', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。追跡している `.gitignore` を書き換えた場合に、`git status` で差分が変更（` M `）として表示されることを確認します。')
    const { hookCase, repository } = givenStepSync('git のリポがある', () => {
      const hookCase = createHookCase()
      return { hookCase, repository: gitRepository(hookCase, 'repo') }
    })
    const exitCodes = whenStepSync('gitignore-ensure を動かして .gitignore を追跡する', () => [
      runEnsure(hookCase, repository).exitCode,
      git(hookCase, repository, 'add', '-f', '.pecot/.gitignore').exitCode,
      git(hookCase, repository, 'commit', '--quiet', '-m', 'track').exitCode,
    ])
    const status = whenStepSync('追跡している .gitignore を書き換えて git status で差分を見る', () => {
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), '*\n# 変更\n')
      return git(hookCase, repository, 'status', '--porcelain', '--', '.pecot/.gitignore')
    })
    thenStepSync('追跡が成功し、差分が変更として現れる', () => {
      expect(exitCodes).toEqual([0, 0, 0])
      expect(status.stdout.startsWith(' M ')).toBe(true)
    })
  })

  it('追跡していない既存の古い内容は、上書きする', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。追跡していない古い内容の `.gitignore` が存在する場合に、古い行（`state/` など）を取り除き、`!/config/` を含む新しい内容に上書きすることを確認します。')
    const { hookCase, repository } = givenStepSync('古い内容の .gitignore を持つ git のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase, 'repo')
      mkdirSync(path.join(repository, '.pecot'))
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), 'state/\n/.gitignore\n')
      return { hookCase, repository }
    })
    const ensured = whenStepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, repository))
    const lines = whenStepSync('書いた .gitignore を読む', () => splitLines(readOutput(path.join(repository, '.pecot', '.gitignore'))))
    thenStepSync('終了コードが 0 で、古い行が消え、新しい行が入る', () => {
      expect(ensured.exitCode).toBe(0)
      expect(lines).not.toContain('state/')
      expect(lines).not.toContain('/.gitignore')
      expect(lines).toContain('!/config/')
    })
  })

  it('git リポでないディレクトリの既存の内容も、上書きする', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。git リポジトリでないディレクトリに古い内容の `.gitignore` が存在する場合に、その内容を上書きすることを確認します。')
    const { hookCase, project } = givenStepSync('git リポでないディレクトリに古い .gitignore がある', () => {
      const hookCase = createHookCase()
      const project = path.join(hookCase.temporaryPath, 'plain')
      mkdirSync(path.join(project, '.pecot'), { recursive: true })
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

  it('追跡している .gitignore には触らない', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。追跡している `.gitignore` が存在する場合に、内容を書き換えず、`git status` に変更が表示されないことを確認します。')
    const { hookCase, repository } = givenStepSync('古い .gitignore を持つ git のリポがある', () => {
      const hookCase = createHookCase()
      const repository = gitRepository(hookCase, 'repo')
      mkdirSync(path.join(repository, '.pecot'))
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), 'stale\n')
      return { hookCase, repository }
    })
    const tracking = whenStepSync('古い .gitignore を追跡する', () => ({
      addExitCode: git(hookCase, repository, 'add', '-f', '.pecot/.gitignore').exitCode,
      commitExitCode: git(hookCase, repository, 'commit', '--quiet', '-m', 'track old').exitCode,
      isTrackedNow: isTracked(hookCase, repository),
    }))
    const ensured = whenStepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, repository))
    const content = whenStepSync('.gitignore を読む', () => readOutput(path.join(repository, '.pecot', '.gitignore')))
    const status = whenStepSync('git status を見る', () => git(hookCase, repository, 'status', '--porcelain'))
    thenStepSync('追跡できており、内容が変わらず、差分が無い', () => {
      expect(tracking).toEqual({ addExitCode: 0, commitExitCode: 0, isTrackedNow: true })
      expect(ensured.exitCode).toBe(0)
      expect(content).toBe('stale\n')
      expect(status.stdout).toBe('')
    })
  })
})
