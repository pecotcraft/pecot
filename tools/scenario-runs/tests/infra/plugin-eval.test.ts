/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp で作った一時ディレクトリの下だけ */
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import process from 'node:process'

import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { ghMockFixture } from '../../src/infra/gh-mock.js'
import { runPluginEval } from '../../src/infra/plugin-eval.js'
import type { PluginEvalInput } from '../../src/infra/plugin-eval.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { thrownMessage } from '../_helpers/thrown.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('SCENARIO_RUNS-COMMAND-EVAL')

// 引数・作業ディレクトリ・環境変数をログに書き、閾値の未達と同じ終了コード 1 で終わる claude のテストダブル
const FAKE_CLAUDE = `#!/usr/bin/env node
const fs = require('node:fs')
fs.writeFileSync(process.env.FAKE_CLAUDE_LOG, JSON.stringify({
  args: process.argv.slice(2),
  cwd: process.cwd(),
  tmpdir: process.env.TMPDIR,
  tmpdirExists: fs.existsSync(process.env.TMPDIR),
  pluginDirs: process.env.CLAUDE_CODE_PLUGIN_DIRS ?? null,
  pathHead: process.env.PATH.split(require('node:path').delimiter)[0],
  ghMocks: process.env.EVAL_GH_MOCKS ?? null,
  ghMockFiles: process.env.EVAL_GH_MOCKS ? fs.readdirSync(process.env.EVAL_GH_MOCKS, { recursive: true }).map(String).sort() : [],
}))
process.exitCode = 1
`

interface ClaudeLog {
  readonly args: readonly string[]
  readonly cwd: string
  readonly tmpdir: string
  readonly tmpdirExists: boolean
  readonly pluginDirs: string | null
  readonly pathHead: string
  readonly ghMocks: string | null
  readonly ghMockFiles: readonly string[]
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
  if (!isClaudeLog(parsed)) throw new TypeError(`claude のテストダブルのログの形ではありません: ${file}`)
  return parsed
}

describe('runPluginEval', () => {
  it('claude plugin eval をケースと閾値と回数で起動し、その終了コードを返す', async () => {
    await explains('claude plugin eval の起動のテストです。scaffold と許すツールのあるケースの場合の起動の引数を確認します。写し・ケース・3 回・プラグインを読み込む 1 通り・閾値 1・固定のモデル・費用の上限・--json・--scaffold・--allow-tools を渡します。その終了コードを返し、親のプラグインの指定は子に渡しません。子の TMPDIR は終了の後に消します。')
    const directory = givenStepSync('claude のテストダブルを PATH に置いている', () => temporaryDirectory())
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
    const directory = givenStepSync('claude のテストダブルを PATH に置いている', () => temporaryDirectory())
    const log = givenStepSync('claude のテストダブルのログの場所を控える', () => fakeClaude(directory))
    whenStepSync('scaffold と許すツールの無いケースを実行する', () => runPluginEval(input(directory, { scaffold: false, allowedTools: [] })))
    thenStepSync('--scaffold と --allow-tools を渡さない', () => {
      const { args } = readLog(log)
      expect(args.includes('--scaffold')).toBe(false)
      expect(args.includes('--allow-tools')).toBe(false)
      expect(args.at(-1)).toBe('--allow-real-servers')
    })
  })

  it('mock の github を渡すと、子の PATH の先頭に mock の gh を置き、fixture を写して EVAL_GH_MOCKS で示す', async () => {
    await explains('claude plugin eval の起動のテストです。Scenario の mock の github を渡す場合の、子の環境を確認します。PATH の先頭は mock の gh のディレクトリになります。EVAL_GH_MOCKS は写した fixture のディレクトリを指します。')
    const directory = givenStepSync('claude のテストダブルを PATH に置いている', () => temporaryDirectory())
    const log = givenStepSync('claude のテストダブルのログの場所を控える', () => fakeClaude(directory))
    const ghMocks = givenStepSync('mock の github に、PR #21 の fixture がある', () => {
      const mocks = path.join(directory, 'mocks', 'github')
      const fixture = ghMockFixture(mocks, 'repos/example-org/example-app/pulls/21', 1)
      mkdirSync(path.dirname(fixture), { recursive: true })
      writeFileSync(fixture, '{}')
      return mocks
    })
    whenStepSync('mock の github を渡してケースを実行する', () => runPluginEval(input(directory, { ghMocks })))
    thenStepSync('PATH の先頭に mock の gh を置き、EVAL_GH_MOCKS の下に fixture を写す', () => {
      const logged = readLog(log)
      expect(logged.pathHead).toBe(path.join(logged.tmpdir, 'gh-mock'))
      expect(logged.ghMocks).toBe(path.join(logged.pathHead, 'github'))
      expect(logged.ghMockFiles).toContain(path.join('fixtures', 'gh-api', 'repos', 'example-org', 'example-app', 'pulls', '21.1.json'))
    })
  })

  it('mock の github に gh api の fixture が無いときも、空の EVAL_GH_MOCKS を示す', async () => {
    await explains('claude plugin eval の起動のテストです。mock の github に gh api の fixture が無い場合に、空の fixture のディレクトリを作り、EVAL_GH_MOCKS で示すことを確認します。')
    const directory = givenStepSync('claude のテストダブルを PATH に置いている', () => temporaryDirectory())
    const log = givenStepSync('claude のテストダブルのログの場所を控える', () => fakeClaude(directory))
    whenStepSync('fixture の無い mock の github を渡してケースを実行する', () => runPluginEval(input(directory, { ghMocks: path.join(directory, 'mocks', 'github') })))
    thenStepSync('EVAL_GH_MOCKS は空のディレクトリを指す', () => {
      const logged = readLog(log)
      expect(logged.ghMocks).toBe(path.join(logged.tmpdir, 'gh-mock', 'github'))
      expect(logged.ghMockFiles).toEqual([])
    })
  })

  it('mock の github を渡さないときは、子の PATH と EVAL_GH_MOCKS を変えない', async () => {
    await explains('claude plugin eval の起動のテストです。mock の github を渡さない場合に、子の PATH の先頭を変えず、EVAL_GH_MOCKS を設定しないことを確認します。')
    const directory = givenStepSync('claude のテストダブルを PATH に置いている', () => temporaryDirectory())
    const log = givenStepSync('claude のテストダブルのログの場所を控える', () => fakeClaude(directory))
    whenStepSync('mock の github を渡さずにケースを実行する', () => runPluginEval(input(directory)))
    thenStepSync('PATH の先頭は claude のテストダブルのディレクトリのままで、EVAL_GH_MOCKS は無い', () => {
      const logged = readLog(log)
      expect(logged.pathHead).toBe(directory)
      expect(logged.ghMocks).toBeNull()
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
    const directory = givenStepSync('claude のテストダブルを PATH に置いている', () => temporaryDirectory())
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
    const directory = givenStepSync('claude のテストダブルを PATH に置いている', () => temporaryDirectory())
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
