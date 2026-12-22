/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// pecot-dir-init.sh のテスト。新規作成、CLAUDE_PROJECT_DIR ガード、mtime ガード、冪等性、利用者が持つ hosts.json/.env を触らないことを確かめる。
// gitignore-ensure は、コピーより前に .gitignore を更新する。
import { cpSync, existsSync, mkdirSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase } from '../_helpers/environment.js'
import type { HookCase } from '../_helpers/environment.js'
import { gitRepository } from '../_helpers/git.js'
import { coreDirectory, hooksDirectory, pluginRoot } from '../_helpers/paths.js'
import { run } from '../_helpers/run.js'
import type { RunResult } from '../_helpers/run.js'
import { splitLines } from '../_helpers/text.js'
import { readOutput } from '../../../../../../libs/interface-spec/src/vitest/attach.js'
import { explains } from '../../_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../_helpers/step.js'

const INIT_SCRIPT = path.join(coreDirectory, 'pecot-dir-init.sh')

// CLAUDE_PROJECT_DIR / CLAUDE_PLUGIN_ROOT / PLUGIN_HOOKS を設定し、作った project ディレクトリを返す。
function setUpDirectoryInit(hookCase: HookCase): string {
  const project = path.join(hookCase.temporaryPath, 'project')
  mkdirSync(project, { recursive: true })
  hookCase.setEnv('CLAUDE_PROJECT_DIR', project)
  hookCase.setEnv('CLAUDE_PLUGIN_ROOT', pluginRoot)
  hookCase.setEnv('PLUGIN_HOOKS', hooksDirectory)
  return project
}

function runInit(hookCase: HookCase): RunResult {
  return run(hookCase, 'bash', [INIT_SCRIPT])
}

// test git repo に対する素の git 呼び出し。
function git(hookCase: HookCase, repository: string, ...argv: readonly string[]): RunResult {
  return run(hookCase, 'git', ['-C', repository, ...argv])
}

function touchAt(hookCase: HookCase, timestamp: string, target: string): void {
  const result = run(hookCase, 'touch', ['-t', timestamp, target])
  if (result.exitCode !== 0) throw new Error(`touch が ${String(result.exitCode)} で終わりました: ${result.stderr}`)
}

function modifiedSeconds(target: string): number {
  return Math.floor(statSync(target).mtimeMs / 1000)
}

// PLUGIN_HOOKS をテスト用コピーに切り替え、plugin.json の mtime を 2020 年に固定する。
// スクリプトが ${_HOOKS_ROOT}/../.claude-plugin/plugin.json を読むので、plugin-root 下に hooks と .claude-plugin を置く。
function setUpIsolatedPluginHooks(hookCase: HookCase): void {
  const isolated = path.join(hookCase.temporaryPath, 'plugin-isolated')
  mkdirSync(isolated, { recursive: true })
  cpSync(hooksDirectory, path.join(isolated, 'hooks'), { recursive: true, dereference: true })
  cpSync(path.join(pluginRoot, '.claude-plugin'), path.join(isolated, '.claude-plugin'), { recursive: true, dereference: true })
  touchAt(hookCase, '202001010000', path.join(isolated, '.claude-plugin', 'plugin.json'))
  hookCase.setEnv('PLUGIN_HOOKS', path.join(isolated, 'hooks'))
}

describe('pecot-dir-init.sh', () => {
  it('.pecot が無いとき、必要なディレクトリとファイルを作り、hosts.json と .env は作らない', async () => {
    await explains('`pecot-dir-init.sh` のテストです。`.pecot` が存在しない場合に、必要なディレクトリ（`state` や `config` など）とファイルを作成することを確認します。`hosts.json`・`.env`・`.gitkeep` は作成しません。')
    const { hookCase, project } = givenStepSync('CLAUDE_PROJECT_DIR を向けた作業のディレクトリがある', () => {
      const hookCase = createHookCase()
      const project = setUpDirectoryInit(hookCase)
      return { hookCase, project }
    })
    const result = whenStepSync('pecot-dir-init.sh を動かす', () => runInit(hookCase))
    const pecot = path.join(project, '.pecot')
    const gitignoreLines = whenStepSync('.gitignore を読む', () => splitLines(readOutput(path.join(pecot, '.gitignore'))))
    thenStepSync('終了コードが 0 で、必要なディレクトリとファイルがあり、hosts.json と .env は無い', () => {
      expect(result.exitCode).toBe(0)
      expect(statSync(pecot).isDirectory()).toBe(true)
      expect(statSync(path.join(pecot, 'state')).isDirectory()).toBe(true)
      expect(statSync(path.join(pecot, 'tmp')).isDirectory()).toBe(true)
      expect(statSync(path.join(pecot, 'work')).isDirectory()).toBe(true)
      expect(statSync(path.join(pecot, 'config')).isDirectory()).toBe(true)
      expect(statSync(path.join(pecot, '.gitignore')).isFile()).toBe(true)
      // .gitkeep は作らない（dir-init と CLI の mkdir -p で十分。git 追跡は共有物の commit が担う）。
      expect(existsSync(path.join(pecot, 'config', '.gitkeep'))).toBe(false)
      expect(existsSync(path.join(pecot, 'config', 'projects', '.gitkeep'))).toBe(false)
      expect(existsSync(path.join(pecot, 'config', 'hosts.json'))).toBe(false)
      expect(existsSync(path.join(pecot, 'config', '.env'))).toBe(false)
      expect(statSync(path.join(pecot, 'state', '.plugin-sync-version')).isFile()).toBe(true)
    })
    thenStepSync('.gitignore に * と /config/* の行がある', () => {
      expect(gitignoreLines).toContain('*')
      expect(gitignoreLines).toContain('/config/*')
    })
  })

  it('CLAUDE_PROJECT_DIR が未設定のとき、何もせず、.pecot を作らない', async () => {
    await explains('`pecot-dir-init.sh` のテストです。環境変数 `CLAUDE_PROJECT_DIR` が設定されていない場合に、何も実行せず終了コード 0 で終了し、`.pecot` ディレクトリを作成しないことを確認します。')
    const { hookCase, project } = givenStepSync('CLAUDE_PROJECT_DIR を向けた作業のディレクトリがある', () => {
      const hookCase = createHookCase()
      const project = setUpDirectoryInit(hookCase)
      hookCase.setEnv('CLAUDE_PROJECT_DIR', undefined)
      return { hookCase, project }
    })
    const result = whenStepSync('pecot-dir-init.sh を動かす', () => runInit(hookCase))
    thenStepSync('終了コードが 0 で、.pecot は無い', () => {
      expect(result.exitCode).toBe(0)
      // プロジェクトディレクトリは元のままで .pecot は存在しない。
      expect(existsSync(path.join(project, '.pecot'))).toBe(false)
    })
  })

  it('マーカーが plugin.json より新しいとき、同期をスキップする', async () => {
    await explains('`pecot-dir-init.sh` のテストです。同期済みのマーカー（`.plugin-sync-version`）が `plugin.json` より新しい場合に、同期を省略し、`README.md` の更新時刻が変わらないことを確認します。')
    const { hookCase, project } = givenStepSync('CLAUDE_PROJECT_DIR を向けた作業のディレクトリがある', () => {
      const hookCase = createHookCase()
      const project = setUpDirectoryInit(hookCase)
      setUpIsolatedPluginHooks(hookCase)
      return { hookCase, project }
    })
    const first = whenStepSync('pecot-dir-init.sh を初回に動かす', () => runInit(hookCase))
    const readme = path.join(project, '.pecot', 'README.md')
    const before = whenStepSync('README.md の更新時刻を過去にし、マーカーを plugin.json より新しくする', () => {
      touchAt(hookCase, '200001010000', readme)
      const modified = modifiedSeconds(readme)
      touchAt(hookCase, '202501010000', path.join(project, '.pecot', 'state', '.plugin-sync-version'))
      return modified
    })
    const second = whenStepSync('pecot-dir-init.sh を再び動かす', () => runInit(hookCase))
    thenStepSync('どちらも終了コードが 0 で、README.md の更新時刻が据え置きになっている', () => {
      expect(first.exitCode).toBe(0)
      expect(statSync(readme).isFile()).toBe(true)
      expect(second.exitCode).toBe(0)
      // README.md は更新されていない（mtime 据え置き）。
      expect(modifiedSeconds(readme)).toBe(before)
    })
  })

  it('マーカーが plugin.json より古いとき、同期して更新する', async () => {
    await explains('`pecot-dir-init.sh` のテストです。同期済みのマーカー（`.plugin-sync-version`）が `plugin.json` より古い場合に、同期を実行し、`README.md` の更新時刻が新しくなることを確認します。')
    const { hookCase, project } = givenStepSync('CLAUDE_PROJECT_DIR を向けた作業のディレクトリがある', () => {
      const hookCase = createHookCase()
      const project = setUpDirectoryInit(hookCase)
      setUpIsolatedPluginHooks(hookCase)
      return { hookCase, project }
    })
    const first = whenStepSync('pecot-dir-init.sh を初回に動かす', () => runInit(hookCase))
    const readme = path.join(project, '.pecot', 'README.md')
    const before = whenStepSync('README.md の更新時刻を過去にし、マーカーを plugin.json より古くする', () => {
      touchAt(hookCase, '200001010000', readme)
      const modified = modifiedSeconds(readme)
      touchAt(hookCase, '201001010000', path.join(project, '.pecot', 'state', '.plugin-sync-version'))
      return modified
    })
    const second = whenStepSync('pecot-dir-init.sh を再び動かす', () => runInit(hookCase))
    thenStepSync('どちらも終了コードが 0 で、README.md の更新時刻が新しくなる', () => {
      expect(first.exitCode).toBe(0)
      expect(statSync(readme).isFile()).toBe(true)
      expect(second.exitCode).toBe(0)
      // README.md は更新されている（mtime が新しくなる）。
      expect(modifiedSeconds(readme)).toBeGreaterThan(before)
    })
  })

  it('既存の hosts.json と .env は、消さず書き換えない', async () => {
    await explains('`pecot-dir-init.sh` のテストです。利用者が編集した `hosts.json` と `.env` が既に存在する場合に、その内容を消さず書き換えずに保持することを確認します。')
    const { hookCase, config } = givenStepSync('既存の hosts.json と .env がある', () => {
      const hookCase = createHookCase()
      const project = setUpDirectoryInit(hookCase)
      const config = path.join(project, '.pecot', 'config')
      mkdirSync(config, { recursive: true })
      writeFileSync(path.join(config, 'hosts.json'), '{"custom": true}')
      writeFileSync(path.join(config, '.env'), 'MY_CUSTOM_TOKEN=secret')
      return { hookCase, config }
    })
    const result = whenStepSync('pecot-dir-init.sh を動かす', () => runInit(hookCase))
    const contents = whenStepSync('hosts.json と .env を読む', () => ({
      hosts: readOutput(path.join(config, 'hosts.json')),
      env: readOutput(path.join(config, '.env')),
    }))
    thenStepSync('終了コードが 0 で、カスタム内容が保持される', () => {
      expect(result.exitCode).toBe(0)
      // カスタム内容が保持されている。
      expect(contents.hosts).toBe('{"custom": true}')
      expect(contents.env).toBe('MY_CUSTOM_TOKEN=secret')
    })
  })

  it('旧内容の .gitignore を実 git リポに置いても、untracked が残らない', async () => {
    // 旧内容は tmp/ だけの .pecot/.gitignore
    await explains('`pecot-dir-init.sh` のテストです。古い内容（`tmp/` だけ）の `.gitignore` が実際の git リポジトリにある場合は、実行後の `git status` で `.pecot/` の未追跡のファイルが表示されないことを確認します。')
    const { hookCase, repository } = givenStepSync('旧内容の .gitignore を持つ git リポがある', () => {
      const hookCase = createHookCase()
      setUpDirectoryInit(hookCase)
      const repository = gitRepository(hookCase, 'repo')
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      mkdirSync(path.join(repository, '.pecot'))
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), 'tmp/\n')
      return { hookCase, repository }
    })
    const result = whenStepSync('pecot-dir-init.sh を動かす', () => runInit(hookCase))
    const status = whenStepSync('git status を読む', () => git(hookCase, repository, 'status', '--porcelain', '-uall', '--', '.pecot/'))
    thenStepSync('.pecot に untracked のファイルが残らない', () => {
      expect(result.exitCode).toBe(0)
      expect(status.exitCode).toBe(0)
      expect(status.stdout).toBe('')
    })
  })

  it('最初のコピー対象が dangling symlink で失敗しても、untracked が残らない', async () => {
    // 最初のコピー対象は hooks-config.json
    await explains('`pecot-dir-init.sh` のテストです。最初のコピー対象（`hooks-config.json`）が参照先のないシンボリックリンクで失敗した場合は、終了コード 0 以外で終了し、`.pecot/` の未追跡のファイルが残らないことを確認します。')
    const { hookCase, repository } = givenStepSync('参照先のないシンボリックリンクを持つ git リポがある', () => {
      const hookCase = createHookCase()
      setUpDirectoryInit(hookCase)
      const repository = gitRepository(hookCase, 'repo')
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      mkdirSync(path.join(repository, '.pecot', 'config'), { recursive: true })
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), 'tmp/\n')
      symlinkSync(path.join(path.dirname(repository), 'nonexistent', 'target'), path.join(repository, '.pecot', 'config', 'hooks-config.json'))
      return { hookCase, repository }
    })
    const result = whenStepSync('pecot-dir-init.sh を動かす', () => runInit(hookCase))
    const status = whenStepSync('git status を読む', () => git(hookCase, repository, 'status', '--porcelain', '-uall', '--', '.pecot/'))
    thenStepSync('.pecot に untracked のファイルが残らない', () => {
      // 最初のコピーが dangling symlink で失敗し set -e で非 0 終了する。
      expect(result.exitCode).not.toBe(0)
      expect(status.exitCode).toBe(0)
      expect(status.stdout).toBe('')
    })
  })

  it('README の cp が dangling symlink で失敗しても、untracked が残らない', async () => {
    await explains('`pecot-dir-init.sh` のテストです。`README.md` のコピーが参照先のないシンボリックリンクで失敗した場合は、終了コード 0 以外で終了し、`.pecot/` の未追跡のファイルが残らないことを確認します。')
    const { hookCase, repository } = givenStepSync('参照先のないシンボリックリンクを持つ git リポがある', () => {
      const hookCase = createHookCase()
      setUpDirectoryInit(hookCase)
      const repository = gitRepository(hookCase, 'repo')
      hookCase.setEnv('CLAUDE_PROJECT_DIR', repository)
      mkdirSync(path.join(repository, '.pecot'))
      writeFileSync(path.join(repository, '.pecot', '.gitignore'), 'tmp/\n')
      symlinkSync(path.join(path.dirname(repository), 'nonexistent', 'target'), path.join(repository, '.pecot', 'README.md'))
      return { hookCase, repository }
    })
    const result = whenStepSync('pecot-dir-init.sh を動かす', () => runInit(hookCase))
    const status = whenStepSync('git status を読む', () => git(hookCase, repository, 'status', '--porcelain', '-uall', '--', '.pecot/'))
    thenStepSync('.pecot に untracked のファイルが残らない', () => {
      // cp 失敗で set -e により非 0 終了する。
      expect(result.exitCode).not.toBe(0)
      expect(status.exitCode).toBe(0)
      expect(status.stdout).toBe('')
    })
  })
})
