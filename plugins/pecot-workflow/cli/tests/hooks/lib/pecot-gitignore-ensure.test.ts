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
import { stepSync } from '../../_helpers/step.js'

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
    const hookCase = stepSync('フックの試験環境を用意する', () => createHookCase())
    stepSync('CLAUDE_PROJECT_DIR を外す', () => {
      hookCase.setEnv('CLAUDE_PROJECT_DIR', undefined)
    })
    const result = stepSync('--print で gitignore-ensure を動かす', () => run(hookCase, 'bash', [ENSURE_SCRIPT, '--print']))
    stepSync('出力と書き込みの有無を比べる', () => {
      expect(result.exitCode).toBe(0)
      const lines = splitLines(result.stdout).filter(line => line !== '' && !line.startsWith('#'))
      expect(lines).toEqual([
        '*',
        '!/config/',
        '/config/*',
        '!/config/worktree-config.json',
        '!/config/.worktreeignore',
        '!/config/projects/',
        '/config/projects/*',
        '!/config/projects/*.json',
      ])
      expect(existsSync(path.join(hookCase.temporaryPath, '.pecot'))).toBe(false)
    })
  })

  it('.pecot が無くても .gitignore を書き、--print の出力と一致する', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。`.pecot` ディレクトリが存在しない場合でも、`.gitignore` を書き込み、その内容が `--print` の出力と一致することを確認します。')
    const hookCase = stepSync('フックの試験環境を用意する', () => createHookCase())
    const project = stepSync('.pecot の無いプロジェクトを用意する', () => {
      const directory = path.join(hookCase.temporaryPath, 'proj')
      mkdirSync(directory)
      return directory
    })
    const ensured = stepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, project))
    const printed = stepSync('--print の出力を得る', () => run(hookCase, 'bash', [ENSURE_SCRIPT, '--print']).stdout)
    stepSync('書いた .gitignore と --print の出力を比べる', () => {
      expect(ensured.exitCode).toBe(0)
      expect(readOutput(path.join(project, '.pecot', '.gitignore'))).toBe(printed)
    })
  })

  it('許可の一覧は、生成物を除外し、config の一部を除外しない', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。実際の git リポジトリで、生成物（`tmp/` や `state/` など）は無視され、共有する設定ファイル（`config/worktree-config.json` など）は無視されないことを確認します。')
    const hookCase = stepSync('フックの試験環境を用意する', () => createHookCase())
    const repository = stepSync('git のリポを用意する', () => gitRepository(hookCase, 'repo'))
    const ensured = stepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, repository))
    stepSync('終了コードを比べる', () => {
      expect(ensured.exitCode).toBe(0)
    })
    const pecot = path.join(repository, '.pecot')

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
    const kept = ['config/worktree-config.json', 'config/.worktreeignore', 'config/projects/x.json']
    stepSync('除外されるファイルと戻るファイルを置く', () => {
      for (const relative of [...ignored, ...kept]) {
        if (relative !== '.gitignore') touch(path.join(pecot, relative))
      }
      // WT 側を再現: work が共有先を指す symlink
      const shared = path.join(hookCase.temporaryPath, 'shared-work')
      mkdirSync(shared)
      symlinkSync(shared, path.join(pecot, 'work'))
      ignored.push('work')
    })

    const { ignoredExitCodes, keptExitCodes } = stepSync('git check-ignore で各パスを調べる', () => ({
      ignoredExitCodes: ignored.map(relative => git(hookCase, repository, 'check-ignore', `.pecot/${relative}`).exitCode),
      keptExitCodes: kept.map(relative => git(hookCase, repository, 'check-ignore', `.pecot/${relative}`).exitCode),
    }))
    stepSync('除外の有無を比べる', () => {
      // ignore されるものは 0、ignore されないものは 1 を返す
      expect(ignoredExitCodes, `${ignored.join(', ')} は ignore されるはず`).toEqual(ignored.map(() => 0))
      expect(keptExitCodes, `${kept.join(', ')} は ignore されないはず`).toEqual(kept.map(() => 1))
    })
  })

  it('追跡している .gitignore を書き換えると、差分が変更として現れる', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。追跡している `.gitignore` を書き換えた場合に、`git status` で差分が変更（` M `）として表示されることを確認します。')
    const hookCase = stepSync('フックの試験環境を用意する', () => createHookCase())
    const repository = stepSync('git のリポを用意する', () => gitRepository(hookCase, 'repo'))
    stepSync('gitignore-ensure を動かして .gitignore を追跡する', () => {
      expect(runEnsure(hookCase, repository).exitCode).toBe(0)
      expect(git(hookCase, repository, 'add', '-f', '.pecot/.gitignore').exitCode).toBe(0)
      expect(git(hookCase, repository, 'commit', '--quiet', '-m', 'track').exitCode).toBe(0)
    })

    stepSync('追跡している .gitignore を書き換える', () => {
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), '*\n# 変更\n')
    })
    const status = stepSync('git status で差分を見る', () => git(hookCase, repository, 'status', '--porcelain', '--', '.pecot/.gitignore'))
    stepSync('差分が変更として現れることを比べる', () => {
      expect(status.stdout.startsWith(' M ')).toBe(true)
    })
  })

  it('追跡していない既存の古い内容は、上書きする', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。追跡していない古い内容の `.gitignore` が存在する場合に、古い行（`state/` など）を取り除き、`!/config/` を含む新しい内容に上書きすることを確認します。')
    const hookCase = stepSync('フックの試験環境を用意する', () => createHookCase())
    const repository = stepSync('git のリポを用意する', () => gitRepository(hookCase, 'repo'))
    stepSync('古い内容の .gitignore を置く', () => {
      mkdirSync(path.join(repository, '.pecot'))
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), 'state/\n/.gitignore\n')
    })

    const ensured = stepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, repository))
    const lines = stepSync('書いた .gitignore を読む', () => splitLines(readOutput(path.join(repository, '.pecot', '.gitignore'))))
    stepSync('古い行が消え、新しい行が入ることを比べる', () => {
      expect(ensured.exitCode).toBe(0)
      expect(lines).not.toContain('state/')
      expect(lines).not.toContain('/.gitignore')
      expect(lines).toContain('!/config/')
    })
  })

  it('git リポでないディレクトリの既存の内容も、上書きする', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。git リポジトリでないディレクトリに古い内容の `.gitignore` が存在する場合に、その内容を上書きすることを確認します。')
    const hookCase = stepSync('フックの試験環境を用意する', () => createHookCase())
    const project = stepSync('git リポでないディレクトリに古い .gitignore を置く', () => {
      const directory = path.join(hookCase.temporaryPath, 'plain')
      mkdirSync(path.join(directory, '.pecot'), { recursive: true })
      writeFileSync(path.join(directory, '.pecot', '.gitignore'), 'stale\n')
      return directory
    })

    const ensured = stepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, project))
    const lines = stepSync('書いた .gitignore を読む', () => splitLines(readOutput(path.join(project, '.pecot', '.gitignore'))))
    stepSync('古い内容が消えることを比べる', () => {
      expect(ensured.exitCode).toBe(0)
      expect(lines).not.toContain('stale')
    })
  })

  it('追跡している .gitignore には触らない', async () => {
    await explains('`pecot-gitignore-ensure.sh` のテストです。追跡している `.gitignore` が存在する場合に、内容を書き換えず、`git status` に変更が表示されないことを確認します。')
    const hookCase = stepSync('フックの試験環境を用意する', () => createHookCase())
    const repository = stepSync('git のリポを用意する', () => gitRepository(hookCase, 'repo'))
    stepSync('古い .gitignore を置いて追跡する', () => {
      mkdirSync(path.join(repository, '.pecot'))
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), 'stale\n')
      expect(git(hookCase, repository, 'add', '-f', '.pecot/.gitignore').exitCode).toBe(0)
      expect(git(hookCase, repository, 'commit', '--quiet', '-m', 'track old').exitCode).toBe(0)
      expect(isTracked(hookCase, repository)).toBe(true)
    })

    const ensured = stepSync('gitignore-ensure を動かす', () => runEnsure(hookCase, repository))
    const content = stepSync('.gitignore を読む', () => readOutput(path.join(repository, '.pecot', '.gitignore')))
    const status = stepSync('git status を見る', () => git(hookCase, repository, 'status', '--porcelain'))
    stepSync('内容が変わらず、差分が無いことを比べる', () => {
      expect(ensured.exitCode).toBe(0)
      expect(content).toBe('stale\n')
      expect(status.stdout).toBe('')
    })
  })
})
