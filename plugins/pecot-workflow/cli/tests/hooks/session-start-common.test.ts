/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのはケースの一時ディレクトリ配下のみ */
// session-start-common.sh のテスト。flock の排他制御と .pecot/.gitignore の生成を確かめる。
// flock のケースは、ロックを持つ子プロセス（holder）を spawn で保持し、終了時に必ず止める。
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

import { describe, expect, it } from 'vitest'

import { createHookCase, hooksConfig } from './_helpers/environment.js'
import type { HookCase } from './_helpers/environment.js'
import { isFile } from './_helpers/files.js'
import { installGitCallLog } from './_helpers/git.js'
import { pathWithoutCommand } from './_helpers/mock-bin.js'
import { hooksDirectory } from './_helpers/paths.js'
import { run, runShell, shellFile } from './_helpers/run.js'
import type { RunResult } from './_helpers/run.js'
import { splitLines } from './_helpers/text.js'
import { readOutput } from '../../../../../tools/living-docs/src/vitest/attach.js'
import { explains } from '../_helpers/explains.js'
import { testFeature } from '../_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'

testFeature('PW-HOOK-SESSION_START')

const COMMON_SCRIPT = path.join(hooksDirectory, 'src', 'session-start-common.sh')

// CLAUDE_ENV_FILE を、空ファイルへ向ける。
function setUpEnvironmentFile(hookCase: HookCase): string {
  const file = path.join(hookCase.temporaryPath, 'env_file')
  writeFileSync(file, '')
  hookCase.setEnv('CLAUDE_ENV_FILE', file)
  return file
}

function makeGitProject(hookCase: HookCase, hasPecot = false): string {
  return givenStepSync('git のプロジェクトがある', () => {
    const projectDirectory = path.join(hookCase.temporaryPath, 'proj')
    mkdirSync(hasPecot ? path.join(projectDirectory, '.pecot') : projectDirectory, { recursive: true })
    expect(run(hookCase, 'git', ['-C', projectDirectory, 'init', '--quiet']).exitCode).toBe(0)
    return projectDirectory
  })
}

// git-sync は初期値が無効なので pull しない。副作用（CLAUDE_ENV_FILE への追記など）だけを見る。
function runCommon(hookCase: HookCase, projectDirectory: string): RunResult {
  return run(hookCase, 'bash', [COMMON_SCRIPT], {
    env: { CLAUDE_PROJECT_DIR: projectDirectory },
  })
}

// ロックを保持する子プロセス。手順は `exec 9>lock && flock -n 9 && touch ready && sleep 5`。
interface Holder {
  hasExited(): boolean
  exitCode(): number | null
  stop(): Promise<void>
}

function holdLock(hookCase: HookCase, lockFile: string, readyFile: string): Holder {
  const child = spawn('bash', [shellFile(hookCase, 'exec 9>"$1" && flock -n 9 && touch "$2" && sleep 5'), lockFile, readyFile], {
    env: hookCase.composeEnv(),
    cwd: hookCase.temporaryPath,
    stdio: 'ignore',
  })
  return {
    hasExited: () => child.exitCode !== null || child.signalCode !== null,
    exitCode: () => child.exitCode,
    async stop() {
      if (child.exitCode !== null || child.signalCode !== null) return
      const closed = new Promise<void>((resolve) => {
        child.once('close', () => {
          resolve()
        })
      })
      child.kill('SIGTERM')
      await closed
    },
  }
}

const READY_TIMEOUT_MS = 10_000

// holder がロックを取った後に置く ready ファイルの出現を待つ。
// 待つ側が flock -n を試すと holder とロックを取り合うので、ファイルの出現だけを見る。
async function waitUntilReady(readyFile: string, holder: Holder): Promise<void> {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    if (existsSync(readyFile)) return
    if (holder.hasExited()) throw new Error(`holder プロセスがロック取得前に終了した (rc=${String(holder.exitCode())})`)
    await sleep(20)
  }
  throw new Error('ロックが取得されなかった')
}

// 本体と同じ規則（PROJECT_DIR の cksum）で lock のパスを再現する。
function lockFileFor(hookCase: HookCase, temporaryDirectory: string, projectDirectory: string): string {
  const cksum = run(hookCase, 'cksum', [], { stdin: projectDirectory })
  expect(cksum.exitCode).toBe(0)
  return path.join(temporaryDirectory, `.session-start-common-${cksum.stdout.trim().split(/\s+/u, 1)[0] ?? ''}.lock`)
}

describe('session-start-common.sh', () => {
  // CLAUDE_ENV_FILE（spec 025 で session-project-dir を撤廃した）

  it('CLAUDE_ENV_FILE があっても、何も書き込まない', async () => {
    await explains('`session-start-common.sh` のテストです。`CLAUDE_ENV_FILE` が指定されている場合でも、そのファイルへ何も書き込まないことを確認します。')
    const hookCase = createHookCase()
    const environmentFile = givenStepSync('CLAUDE_ENV_FILE が空のファイルを指している', () => setUpEnvironmentFile(hookCase))
    const projectDirectory = makeGitProject(hookCase, true)

    whenStepSync('session-start-common のフックを動かす', () => {
      runCommon(hookCase, projectDirectory)
    })

    const written = whenStepSync('環境変数のファイルを読む', () => readOutput(environmentFile))
    thenStepSync('何も書き込まれていない', () => {
      expect(written).toBe('')
    })
  })

  // flock の排他制御。flock コマンド単体の相互排他だけを確かめる。本体の _LOCK_ID 配線は、本体を通すケースが確かめる。

  it('flock コマンドで、ロックを取得できる', async () => {
    await explains('`flock` による排他制御のテストです。ロックを誰も持たない状態で `flock -n` を実行した場合に、ロックを取得でき、終了コード 0 で `ok` を出力することを確認します。')
    const hookCase = createHookCase()
    const lockFile = givenStepSync('誰も持たないロックのパスがある', () => {
      const lockDirectory = path.join(hookCase.temporaryPath, 'tmp')
      mkdirSync(lockDirectory, { recursive: true })
      return path.join(lockDirectory, '.session-start-common.lock')
    })

    const result = whenStepSync('ロックを取得する', () => runShell(hookCase, 'exec 9>"$1" && flock -n 9 && echo ok', [lockFile]))

    thenStepSync('ロックを取得でき、ok を出力する', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe('ok')
    })
  })

  it('ロックを保持している間、別のプロセスのロック取得は失敗する', async () => {
    await explains('`flock` による排他制御のテストです。別のプロセスがロックを保持している間に `flock -n` を実行した場合に、ロックの取得が失敗し、終了コードが 0 以外になることを確認します。')
    const hookCase = createHookCase()
    const { lockFile, readyFile } = givenStepSync('ロックと ready ファイルのパスがある', () => {
      const lockDirectory = path.join(hookCase.temporaryPath, 'tmp')
      mkdirSync(lockDirectory, { recursive: true })
      return { lockFile: path.join(lockDirectory, '.session-start-common.lock'), readyFile: path.join(lockDirectory, '.holder-ready') }
    })

    const holder = holdLock(hookCase, lockFile, readyFile)
    try {
      await givenStep('別のプロセスがロックを保持している', () => waitUntilReady(readyFile, holder))
      const result = whenStepSync('ロックの取得を試す', () => runShell(hookCase, 'exec 9>"$1" && flock -n 9', [lockFile]))
      thenStepSync('取得に失敗する', () => {
        expect(result.exitCode).not.toBe(0)
      })
    }
    finally {
      await holder.stop()
    }
  })

  it('ロックを解放した後は、再び取得できる', async () => {
    await explains('`flock` による排他制御のテストです。ロックを取得したサブシェルが終了した後に、もう一度 `flock -n` を実行した場合に、ロックを再び取得できることを確認します。')
    const hookCase = createHookCase()
    const lockFile = givenStepSync('ロックのパスがある', () => {
      const lockDirectory = path.join(hookCase.temporaryPath, 'tmp')
      mkdirSync(lockDirectory, { recursive: true })
      return path.join(lockDirectory, '.session-start-common.lock')
    })

    // 取得したサブシェルが終われば、ロックは自動で解放される
    givenStepSync('ロックを取得したサブシェルが終了している', () => {
      runShell(hookCase, 'exec 9>"$1" && flock -n 9', [lockFile])
    })
    const result = whenStepSync('ロックを取得し直す', () => runShell(hookCase, 'exec 9>"$1" && flock -n 9 && echo ok', [lockFile]))

    thenStepSync('手放した後にロックを再取得でき、ok を出力する', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout.trim()).toBe('ok')
    })
  })

  // lock のパスは TMPDIR 配下に _LOCK_ID（PROJECT_DIR の cksum）で作られる。同じ規則で再現して、holder に先取りさせる。
  it('別のプロセスが同じロックを保持している間、本体はロックの取得に失敗して何もせず終わる', async () => {
    await explains('`session-start-common.sh` のテストです。別のプロセスが同じロックを保持している間に本体を実行した場合に、ロックの取得に失敗して終了コード 0 で終わり、`.gitignore` を作らないことを確認します。')
    const hookCase = createHookCase()
    const projectDirectory = makeGitProject(hookCase, true)
    const temporaryDirectory = givenStepSync('TMPDIR が専用のディレクトリを指している', () => {
      const directory = path.join(hookCase.temporaryPath, 'tmpdir')
      mkdirSync(directory)
      hookCase.setEnv('TMPDIR', directory)
      return directory
    })
    const lockFile = givenStepSync('本体と同じ規則のロックのパスがある', () => lockFileFor(hookCase, temporaryDirectory, projectDirectory))
    const readyFile = path.join(temporaryDirectory, '.holder-ready')

    const holder = holdLock(hookCase, lockFile, readyFile)
    try {
      await givenStep('別のプロセスがロックを保持している', () => waitUntilReady(readyFile, holder))
      const gitignore = givenStepSync('.gitignore がまだ無い', () => {
        const file = path.join(projectDirectory, '.pecot', '.gitignore')
        expect(existsSync(file)).toBe(false)
        return file
      })

      const result = whenStepSync('session-start-common のフックを動かす', () => run(hookCase, 'bash', [COMMON_SCRIPT], {
        env: { CLAUDE_PROJECT_DIR: projectDirectory, TMPDIR: temporaryDirectory },
      }))

      // ロックの取得に失敗したら exit 0 で飛ばし、.gitignore の再生成は動かない
      thenStepSync('何もせず終わり、.gitignore を作らない', () => {
        expect(result.exitCode).toBe(0)
        expect(existsSync(gitignore)).toBe(false)
      })
    }
    finally {
      await holder.stop()
    }
  })

  // flock が無い環境（標準の macOS）

  it('flock が PATH に無くても、サブスクリプトが動き、ロックを残さない', async () => {
    await explains('`session-start-common.sh` のテストです。`PATH` に `flock` が無い環境で実行した場合に、終了コード 0 で `.gitignore` を作り、ロックのファイルを残さないことを確認します。')
    const hookCase = createHookCase()
    const binDirectory = givenStepSync('flock の無い PATH がある', () => {
      const directory = pathWithoutCommand(hookCase, 'flock')
      expect(existsSync(path.join(directory, 'flock'))).toBe(false)
      return directory
    })
    const projectDirectory = makeGitProject(hookCase, true)
    const temporaryDirectory = givenStepSync('TMPDIR 用の空のディレクトリがある', () => {
      const directory = path.join(hookCase.temporaryPath, 'tmpdir')
      mkdirSync(directory)
      return directory
    })

    const result = whenStepSync('session-start-common のフックを動かす', () => run(hookCase, 'bash', [COMMON_SCRIPT], {
      env: {
        PATH: binDirectory,
        CLAUDE_PROJECT_DIR: projectDirectory,
        TMPDIR: temporaryDirectory,
      },
    }))

    thenStepSync('.gitignore を作り、ロックを残さない', () => {
      expect(result.exitCode).toBe(0)
      expect(isFile(path.join(projectDirectory, '.pecot', '.gitignore'))).toBe(true)
      // flock が無いときは、ロックを掛けない
      expect(readdirSync(temporaryDirectory)).toEqual([])
    })
  })

  // .pecot/.gitignore 生成の配線

  it('.pecot が無いプロジェクトでは、.pecot を作らない', async () => {
    await explains('`session-start-common.sh` のテストです。`.pecot` ディレクトリが無いプロジェクトで実行した場合に、終了コード 0 で終わり、`.pecot` を作らないことを確認します。')
    const hookCase = createHookCase()
    const projectDirectory = makeGitProject(hookCase)
    givenStepSync('CLAUDE_PROJECT_DIR がそのプロジェクトを指している', () => {
      hookCase.setEnv('CLAUDE_PROJECT_DIR', projectDirectory)
    })

    const result = whenStepSync('session-start-common のフックを動かす', () => run(hookCase, 'bash', [COMMON_SCRIPT]))

    thenStepSync('終了コード 0 で終わり、.pecot を作らない', () => {
      // git-sync は初期値が無効なので pull せず、exit 0 は安定する。
      expect(result.exitCode).toBe(0)
      // 新規作成は利用検知側（pecot-dir-init.sh）に一本化している。session-start は .pecot を作らない。
      expect(existsSync(path.join(projectDirectory, '.pecot'))).toBe(false)
    })
  })

  it('.pecot があるとき、.gitignore を作り、config を除外の対象から外す行を書く', async () => {
    await explains('`session-start-common.sh` のテストです。`.pecot` ディレクトリがあるプロジェクトで実行した場合に、`.gitignore` を作り、`config` を除外の対象から外す行を書くことを確認します。')
    const hookCase = createHookCase()
    const projectDirectory = makeGitProject(hookCase, true)
    givenStepSync('CLAUDE_PROJECT_DIR がそのプロジェクトを指している', () => {
      hookCase.setEnv('CLAUDE_PROJECT_DIR', projectDirectory)
    })

    const gitignore = givenStepSync('.gitignore のパスがある', () => path.join(projectDirectory, '.pecot', '.gitignore'))

    // 出力や exit code は問わない。.gitignore 生成の配線だけを確かめる。
    whenStepSync('session-start-common のフックを動かす', () => {
      run(hookCase, 'bash', [COMMON_SCRIPT])
    })

    const lines = whenStepSync('.gitignore の行を読む', () => (isFile(gitignore) ? splitLines(readOutput(gitignore)) : []))
    thenStepSync('.gitignore ができていて、config を除外の対象から外す行がある', () => {
      expect(isFile(gitignore)).toBe(true)
      expect(lines).toContain('*')
      expect(lines.at(lines.indexOf('*') + 1)).toBe('!/config/')
      expect(lines).toContain('!/config/projects/*.json')
    })
  })

  it('設定が無いとき、git pull を呼ばない', async () => {
    await explains('`session-start-common.sh` のテストです。設定ファイルが存在しない場合に、終了コード 0 で終わり、`git pull` を呼ばないことを確認します。')
    const hookCase = createHookCase()
    const projectDirectory = makeGitProject(hookCase)
    givenStepSync('設定ファイルが存在しない', () => {
      hookCase.setEnv('PECOT_HOOKS_CONFIG_PATH', path.join(hookCase.temporaryPath, 'missing.json'))
    })
    const gitCallLog = givenStepSync('git の呼び出しの記録を仕掛けてある', () => installGitCallLog(hookCase))

    const result = whenStepSync('session-start-common のフックを動かす', () => runCommon(hookCase, projectDirectory))

    thenStepSync('終了コード 0 で終わり、git pull を呼ばない', () => {
      expect(result.exitCode).toBe(0)
      expect(gitCallLog.count('pull')).toBe(0)
    })
  })

  it('git-sync を有効にしても、source が compact のときは pull せず、.gitignore は作る', async () => {
    await explains('`session-start-common.sh` のテストです。`git-sync` を有効にして `source` が `compact` の場合に、`git pull` を呼ばず、`.gitignore` は作ることを確認します。')
    const hookCase = createHookCase()
    const projectDirectory = makeGitProject(hookCase, true)
    givenStepSync('git-sync を有効にし、source が compact となっている', () => {
      hooksConfig(hookCase).write({ 'git-sync': true })
      hookCase.setEnv('PECOT_HOOK_SOURCE', 'compact')
    })
    const gitCallLog = givenStepSync('git の呼び出しの記録を仕掛けてある', () => installGitCallLog(hookCase))

    const result = whenStepSync('session-start-common のフックを動かす', () => runCommon(hookCase, projectDirectory))

    thenStepSync('pull せず、.gitignore を作る', () => {
      expect(result.exitCode).toBe(0)
      expect(gitCallLog.count('pull')).toBe(0)
      expect(isFile(path.join(projectDirectory, '.pecot', '.gitignore'))).toBe(true)
    })
  })
})
