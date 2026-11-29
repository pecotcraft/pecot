/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// pre-tool-use/tmp-path-warner.sh のテスト。Bash コマンド中の /tmp/ の利用を検知し、.pecot/work/ へ誘導する。
import { mkdirSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig } from './_helpers/environment.js'
import type { HookCase, HooksConfig } from './_helpers/environment.js'
import { hooksDirectory } from './_helpers/paths.js'
import { runHookScript } from './_helpers/run.js'
import type { RunResult } from './_helpers/run.js'
import { explains } from '../_helpers/explains.js'
import { stepSync } from '../_helpers/step.js'

const SCRIPT = path.join(hooksDirectory, 'lib', 'pre-tool-use', 'tmp-path-warner.sh')

function setUpConfig(hookCase: HookCase): HooksConfig {
  return stepSync('警告の設定を用意する', () => {
    const project = path.join(hookCase.temporaryPath, 'project')
    mkdirSync(project, { recursive: true })
    hookCase.setEnv('CLAUDE_PROJECT_DIR', project)
    const config = hooksConfig(hookCase)
    config.write({ 'tmp-path-warner': true })
    return config
  })
}

function runWarner(hookCase: HookCase, json: string): RunResult {
  return runHookScript(hookCase, SCRIPT, json)
}

describe('tmp-path-warner.sh', () => {
  it('Bash コマンドに /tmp/ があるとき、.pecot/work/ へ誘導する警告を返す', async () => {
    await explains('`tmp-path-warner.sh` のテストです。Bash のコマンドに `/tmp/` が含まれる場合は、`.pecot/work/` へ誘導する警告を `PreToolUse` の出力として返すことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"mkdir -p /tmp/release-smoke"}}'))
    stepSync('/tmp の警告を返すことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('warning: the Bash command contains')
      expect(result.stdout).toContain('.pecot/work/')
      expect(result.stdout).toContain('PreToolUse')
    })
  })

  it('Bash コマンドが .pecot/work/ を使うとき、何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。Bash のコマンドが `.pecot/work/` を使う場合に、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"mkdir -p .pecot/work/655/release-smoke"}}'))
    stepSync('.pecot/work を使うコマンドで警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('find で /tmp を調べるとき、許可リストにより何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`find` で `/tmp` を調べる場合は、許可リストに当たるため、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"find /tmp/foo -name *.log"}}'))
    stepSync('find の /tmp で警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('ls で /tmp を調べるとき、許可リストにより何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`ls` で `/tmp` を調べる場合は、許可リストに当たるため、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"ls /tmp/foo"}}'))
    stepSync('ls の /tmp で警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('/tmpfs/ のように /tmp の後が単語の途中なら、単語境界により何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`/tmpfs/` のように `/tmp` の後が単語の途中で続く場合は、単語の境界で区別して、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"cat /tmpfs/data"}}'))
    stepSync('/tmpfs で警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  // command の値は `echo "target=/tmp/foo"`。実 payload ではエスケープされた二重引用符で届く。
  it('二重引用符の中の /tmp/ も、= を境界として検知する', async () => {
    await explains('`tmp-path-warner.sh` のテストです。二重引用符の中の `target=/tmp/foo` のように、`=` の直後に `/tmp/` がある場合に、`=` を境界として検知し、警告を返すことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, String.raw`{"tool_name":"Bash","tool_input":{"command":"echo \"target=/tmp/foo\""}}`))
    stepSync('二重引用符の中の /tmp で警告を出すことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('.pecot/work/')
    })
  })

  it('sudo の後ろが find のとき、前置きを飛ばして許可リストを当てるので何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`sudo find /tmp/foo` のように `sudo` の後ろが `find` の場合に、前置きを飛ばして許可リストを当て、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"sudo find /tmp/foo -name *.log"}}'))
    stepSync('sudo find の /tmp で警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('env の後ろが ls のとき、前置きを飛ばして許可リストを当てるので何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`env ls /tmp/foo` のように `env` の後ろが `ls` の場合に、前置きを飛ばして許可リストを当て、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"env ls /tmp/foo"}}'))
    stepSync('env ls の /tmp で警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('sudo の後ろが rm のとき、前置きを飛ばしても許可リスト外なので警告する', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`sudo rm -rf /tmp/foo` のように `sudo` の後ろが `rm` の場合に、前置きを飛ばしても許可リストの外なので、警告を返すことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"sudo rm -rf /tmp/foo"}}'))
    stepSync('sudo rm の /tmp で警告を出すことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('.pecot/work/')
    })
  })

  it('/tmp/ が複数あるとき、警告は 1 回にまとめる', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`mv /tmp/a /tmp/b` のように `/tmp/` が複数ある場合に、警告を 1 回にまとめて出力することを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"mv /tmp/a /tmp/b"}}'))
    stepSync('/tmp が複数でも警告を 1 回にまとめることを確かめる', () => {
      expect(result.exitCode).toBe(0)
      // grep -q で短絡するため additionalContext は 1 回だけ出る
      expect(result.stdout.split('additionalContext')).toHaveLength(2)
    })
  })

  // command の値: awk -v p='/tmp/foo' "BEGIN{print p}"
  it('単一引用符の中の /tmp/ も、検知して警告する', async () => {
    await explains('`tmp-path-warner.sh` のテストです。単一引用符の中に `/tmp/foo` がある場合に、`/tmp/` を検知して警告を返すことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, String.raw`{"tool_name":"Bash","tool_input":{"command":"awk -v p='/tmp/foo' \"BEGIN{print p}\""}}`))
    stepSync('単一引用符の中の /tmp で警告を出すことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('.pecot/work/')
    })
  })

  it('--out=/tmp/foo のように = の直後に /tmp/ があるとき、警告する', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`--out=/tmp/foo` のように `=` の直後に `/tmp/` がある場合に、警告を返すことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"some-cmd --out=/tmp/foo"}}'))
    stepSync('= の直後の /tmp で警告を出すことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toContain('.pecot/work/')
    })
  })

  it('tool_name が無いとき、早期に終了して何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。入力に `tool_name` が無い場合に、早期に終了し、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_input":{"command":"mkdir -p /tmp/foo"}}'))
    stepSync('tool_name が無いと警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('command キーが無いとき、早期に終了して何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。入力の `tool_input` に `command` キーが無い場合に、早期に終了し、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{}}'))
    stepSync('command キーが無いと警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('command が空のとき、早期に終了して何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`command` が空文字の場合に、早期に終了し、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":""}}'))
    stepSync('command が空だと警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('Bash 以外のツールのとき、何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。ツール名が `Edit` のように Bash 以外の場合は、対象のパスが `/tmp/foo` でも、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Edit","tool_input":{"file_path":"/tmp/foo"}}'))
    stepSync('Bash 以外のツールで警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('/tmp の後ろにスラッシュが無いとき、何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。`echo /tmp` のように `/tmp` の後ろにスラッシュが無い場合に、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    setUpConfig(hookCase)
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"echo /tmp"}}'))
    stepSync('/tmp の後ろにスラッシュが無いと警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })

  it('設定で tmp-path-warner が無効なとき、何も出力しない', async () => {
    await explains('`tmp-path-warner.sh` のテストです。設定ファイルで `tmp-path-warner` を `false` にした場合は、`/tmp/` を含むコマンドでも、何も出力しないことを確認します。')
    const hookCase = createHookCase()
    const config = setUpConfig(hookCase)
    stepSync('tmp-path-warner を無効にした設定を置く', () => {
      config.write({ 'tmp-path-warner': false })
    })
    const result = stepSync('tmp-path-warner のフックを動かす', () => runWarner(hookCase, '{"tool_name":"Bash","tool_input":{"command":"mkdir -p /tmp/foo"}}'))
    stepSync('無効な設定で警告を出さないことを確かめる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
    })
  })
})
