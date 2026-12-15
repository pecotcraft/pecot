/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { runPluginEval } from '../../src/infra/plugin-eval.js'
import type { PluginEvalInput } from '../../src/infra/plugin-eval.js'
import { explains } from '../_helpers/explains.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

// 引数・作業ディレクトリ・環境変数をログに書き、閾値の未達と同じ終了コード 1 で終わる偽の claude
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({
  args: process.argv.slice(2),
  cwd: process.cwd(),
  tmpdir: process.env.TMPDIR,
  tmpdirExists: fs.existsSync(process.env.TMPDIR),
  pluginDirs: process.env.CLAUDE_CODE_PLUGIN_DIRS ?? null,
}))
process.exitCode = 1
`

interface ClaudeLog {
  readonly args: readonly string[]
  readonly cwd: string
  readonly tmpdir: string
  readonly tmpdirExists: boolean
  readonly pluginDirs: string | null
}

function temporaryDirectory(): string {
  const directory = mkdtempSync(path.join(tmpdir(), 'scenario-runs-eval-'))
  onTestFinished(() => {
    rmSync(directory, { recursive: true, force: true })
    vi.unstubAllEnvs()
  })
  return directory
}

function fakeClaude(directory: string): string {
  writeFileSync(path.join(directory, 'claude'), FAKE_CLAUDE)
  chmodSync(path.join(directory, 'claude'), 0o755)
  vi.stubEnv('PATH', `${directory}${path.delimiter}${process.env['PATH'] ?? ''}`)
  vi.stubEnv('FAKE_CLAUDE_LOG', path.join(directory, 'claude.json'))
  vi.stubEnv('CLAUDE_CODE_PLUGIN_DIRS', '/parent/plugins')
  vi.stubEnv('HOME', path.join(directory, 'home'))
  vi.stubEnv('XDG_CACHE_HOME', undefined)
  return path.join(directory, 'claude.json')
}

function input(directory: string, overrides: Partial<PluginEvalInput> = {}): PluginEvalInput {
  return {
    pluginCopy: '/cache/plugin-pecot-workflow',
    evalDirectory: 'scenario-eval',
    caseName: 'w-ready',
    allowedTools: ['Write', 'Bash(git status *)'],
    scaffold: true,
    output: path.join(directory, 'eval.json'),
    cwd: directory,
    ...overrides,
  }
}

function isClaudeLog(value: unknown): value is ClaudeLog {
  return typeof value === 'object' && value !== null && 'args' in value && Array.isArray(value.args)
}

function readLog(file: string): ClaudeLog {
  const parsed: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (!isClaudeLog(parsed)) throw new TypeError(`偽の claude のログの形ではありません: ${file}`)
  return parsed
}

describe('runPluginEval', () => {
  it('claude plugin eval をケースと閾値と回数で起動し、その終了コードを返す', async () => {
    await explains('claude plugin eval の起動のテストです。scaffold と許すツールのあるケースの場合の起動の引数を確認します。写し・ケース・3 回・プラグインを読み込む 1 通り・閾値 1・固定のモデル・費用の上限・--json・--scaffold・--allow-tools を渡します。その終了コードを返し、親のプラグインの指定は子に渡しません。子の TMPDIR は終了の後に消します。')
    const directory = givenStepSync('偽の claude を PATH に置いている', () => temporaryDirectory())
    const log = givenStepSync('親のセッションのプラグインの指定がある', () => fakeClaude(directory))
    const status = whenStepSync('ケースを実行する', () => runPluginEval(input(directory)))
    thenStepSync('引数を渡して起動し、終了コード 1 を返す', () => {
      const logged = readLog(log)
      expect(status).toBe(1)
      expect(logged.args).toEqual([
        'plugin', 'eval', '/cache/plugin-pecot-workflow',
        '--eval-dir', 'scenario-eval',
        '--case', 'w-ready',
        '--runs', '3',
        '--ablation', 'none',
        '--concurrency', '3',
        '--threshold', '1',
        '--model', 'claude-sonnet-5-5',
        '--judge-model', 'claude-sonnet-5-5',
        '--max-cost-usd', '5',
        '--json', path.join(directory, 'eval.json'),
        '--keep-temp',
        '--trust-plugin',
        '--no-publish',
        '--allow-real-servers',
        '--scaffold',
        '--allow-tools', 'Write', 'Bash(git status *)',
      ])
      expect(logged.cwd).toBe(directory)
      expect(logged.pluginDirs).toBeNull()
      expect(logged.tmpdirExists).toBe(true)
      expect(existsSync(logged.tmpdir)).toBe(false)
    })
  })

  it('scaffold と許すツールの無いケースは、--scaffold と --allow-tools を渡さない', async () => {
    await explains('claude plugin eval の起動のテストです。scaffold が無く、許すツールの決まっていないプラグインの場合に、`--scaffold` と `--allow-tools` を渡さないことを確認します。')
    const directory = givenStepSync('偽の claude を PATH に置いている', () => temporaryDirectory())
    const log = givenStepSync('偽の claude のログの場所を控える', () => fakeClaude(directory))
    whenStepSync('scaffold と許すツールの無いケースを実行する', () => runPluginEval(input(directory, { scaffold: false, allowedTools: [] })))
    thenStepSync('--scaffold と --allow-tools を渡さない', () => {
      const { args } = readLog(log)
      expect(args.includes('--scaffold')).toBe(false)
      expect(args.includes('--allow-tools')).toBe(false)
      expect(args.at(-1)).toBe('--allow-real-servers')
    })
  })

  it('claude を起動できないときは、理由を添えて例外にする', async () => {
    await explains('claude plugin eval の起動のテストです。PATH に claude が無い場合に、起動できない理由を含むエラーを投げることを確認します。')
    const directory = givenStepSync('claude の無い PATH にしている', () => {
      const created = temporaryDirectory()
      vi.stubEnv('PATH', created)
      return created
    })
    const message = whenStepSync('ケースを実行する', () => thrownMessage(() => runPluginEval(input(directory))))
    thenStepSync('起動できない理由を返す', () => {
      expect(message).toMatch(/^claude を起動できません: .*ENOENT/)
    })
  })

  it('XDG_CACHE_HOME が相対パスなら、~/.cache の下に子の TMPDIR を作る', async () => {
    await explains('claude plugin eval の起動のテストです。XDG_CACHE_HOME が相対パスの場合に、その値を使わないことを確認します。XDG Base Directory の決まりどおり、~/.cache/pecot/eval/ の下に子の TMPDIR を作ります。')
    const directory = givenStepSync('偽の claude を PATH に置いている', () => temporaryDirectory())
    const log = givenStepSync('XDG_CACHE_HOME に相対パスを設定している', () => {
      const file = fakeClaude(directory)
      vi.stubEnv('XDG_CACHE_HOME', 'relative/cache')
      return file
    })
    whenStepSync('ケースを実行する', () => runPluginEval(input(directory)))
    thenStepSync('~/.cache/pecot/eval/ の下に子の TMPDIR を作る', () => {
      expect(path.dirname(readLog(log).tmpdir)).toBe(path.join(directory, 'home', '.cache', 'pecot', 'eval'))
    })
  })

  it('起動の前に、更新から 24 時間が経過したディレクトリだけを消し、ファイルは残す', async () => {
    await explains('claude plugin eval の起動のテストです。pecot/eval/ の下で、更新から 24 時間が経過したディレクトリを消し、1 時間前に更新したディレクトリとファイルは残すことを確認します。')
    const directory = givenStepSync('偽の claude を PATH に置いている', () => temporaryDirectory())
    const root = givenStepSync('pecot/eval/ の下に、古いディレクトリと新しいディレクトリとファイルがある', () => {
      fakeClaude(directory)
      const created = path.join(directory, 'xdg', 'pecot', 'eval')
      vi.stubEnv('XDG_CACHE_HOME', path.join(directory, 'xdg'))
      const ages: readonly (readonly [string, number])[] = [['old', 25], ['new', 1]]
      for (const [name, hours] of ages) {
        mkdirSync(path.join(created, name), { recursive: true })
        const time = new Date(Date.now() - hours * 60 * 60 * 1000)
        utimesSync(path.join(created, name), time, time)
      }
      writeFileSync(path.join(created, 'note.txt'), 'x')
      return created
    })
    whenStepSync('ケースを実行する', () => runPluginEval(input(directory)))
    thenStepSync('古いディレクトリだけが消える', () => {
      expect(existsSync(path.join(root, 'old'))).toBe(false)
      expect(existsSync(path.join(root, 'new'))).toBe(true)
      expect(existsSync(path.join(root, 'note.txt'))).toBe(true)
    })
  })
})
