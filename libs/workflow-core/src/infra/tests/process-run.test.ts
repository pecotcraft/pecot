/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { CancelledError } from '../../domain/errors.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import { OsError } from '../os-error.js'
import { KILL_GRACE_MILLISECONDS, killRunningProcesses, runProcess } from '../process-run.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, replayAsync, settledOf, thenStep, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('WORKFLOW_CORE-ALL-RELIABILITY')

const leftovers: number[] = []

afterEach(() => {
  for (const pid of leftovers.splice(0)) {
    try {
      process.kill(pid, 'SIGKILL')
    }
    catch {
      // 既に終わっている
    }
  }
})

function writeScript(body: string): string {
  const script = path.join(makeTemporaryDirectory('pecot-process-run-'), 'script.sh')
  writeFileSync(script, body)
  return script
}

async function readPid(file: string): Promise<number> {
  await expect.poll(() => existsSync(file) && readFileSync(file, 'utf8').trim() !== '', { timeout: 10_000, interval: 20 }).toBe(true)
  const pid = Number(readFileSync(file, 'utf8').trim())
  leftovers.push(pid)
  return pid
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  }
  catch {
    return false
  }
}

function groupOf(pid: number): string {
  return execFileSync('ps', ['-o', 'pgid=', '-p', String(pid)], { encoding: 'utf8' }).trim()
}

describe('runProcess', () => {
  it('子プロセスが終了すると、終了コードと標準出力・標準エラーを返す', async () => {
    await explains('子プロセスを実行する `runProcess` のテストです。`exit 3` で終了するスクリプトの場合に、終了コード 3 と標準出力・標準エラーの内容を返し、時間切れではないことを確認します。')
    const script = givenStepSync('終了コード 3 で終わるスクリプトがある', () => writeScript('echo out\necho err >&2\nexit 3\n'))
    const result = await whenStep('スクリプトを実行する', async () => await runProcess('sh', [script]))
    await thenStep('終了コード 3 と標準出力・標準エラーを返し、時間切れにならない', () => {
      expect(result).toMatchObject({ exitCode: 3, stdout: 'out\n', stderr: 'err\n', isTimedOut: false })
      expect(result.signal).toBeNull()
    })
  })

  it('時間切れになると、子を止めて isTimedOut が true の結果を返す', async () => {
    await explains('`runProcess` のテストです。`timeoutMilliseconds` を超えて実行が続く場合に、子プロセスを `SIGTERM` で停止し、`isTimedOut` が `true` の結果を返すことを確認します。')
    const script = givenStepSync('長く実行を続けるスクリプトを置いてある', () => writeScript('echo started\nexec sleep 30\n'))
    const result = await whenStep('時間切れを指定して実行する', async () => await runProcess('sh', [script], { timeoutMilliseconds: 300 }))
    await thenStep('SIGTERM で止まった時間切れの結果を返す', () => {
      expect(result).toMatchObject({ isTimedOut: true, signal: 'SIGTERM', stdout: 'started\n' })
    })
  })

  it('取り消すと、孫プロセスまでグループごと停止し、CancelledError を発生させる', async () => {
    await explains('`runProcess` のテストです。孫プロセスを持つ子の実行中に `AbortSignal` で取り消した場合は、孫プロセスも停止し、`CancelledError` が発生することを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const grandchildPid = path.join(directory, 'grandchild.pid')
    const script = givenStepSync('孫プロセスを起こすスクリプトがある', () => writeScript(`sleep 30 &\necho $! > '${grandchildPid}'\nwait\n`))
    const controller = givenStepSync('取り消しに使う AbortController がある', () => new AbortController())
    const outcome = await whenStep('スクリプトを実行し始め、孫プロセスが起きてから取り消す', async () => {
      const running = settledOf(async () => await runProcess('sh', [script], { signal: controller.signal }))
      const pid = await readPid(grandchildPid)
      controller.abort('stop')
      return { result: await running, pid }
    })
    await thenStep('CancelledError を発生させ、孫プロセスが止まる', async () => {
      await expect(replayAsync(outcome.result)).rejects.toThrow(new CancelledError('stop'))
      await expect.poll(() => isAlive(outcome.pid), { timeout: 2000, interval: 20 }).toBe(false)
    })
  })

  it('取り消し済みの signal を指定すると、起動せずに CancelledError を発生させる', async () => {
    await explains('`runProcess` のテストです。取り消し済みの `AbortSignal` を指定した場合に、子プロセスを起動せず、`CancelledError` が発生することを確認します。')
    const marker = givenStepSync('印のパスがある', () => path.join(makeTemporaryDirectory('pecot-process-run-'), 'started'))
    const script = givenStepSync('印を作るスクリプトがある', () => writeScript(`touch '${marker}'\n`))
    const controller = givenStepSync('取り消し済みの AbortController がある', () => {
      const created = new AbortController()
      created.abort('already')
      return created
    })
    const outcome = await whenStep('取り消し済みの signal で実行する', async () => await settledOf(async () => await runProcess('sh', [script], { signal: controller.signal })))
    const isStarted = whenStepSync('印のファイルの有無を調べる', () => existsSync(marker))
    await thenStep('CancelledError を発生させ、子プロセスを起動しない', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(new CancelledError('already'))
      expect(isStarted).toBe(false)
    })
  })

  it('子プロセスを、呼び出し元とは別のプロセスグループで実行する', async () => {
    await explains('`runProcess` のテストです。子プロセスのプロセスグループ ID が、呼び出し元のプロセスと異なることを確認します。')
    const script = givenStepSync('グループ ID を出すスクリプトがある', () => writeScript('ps -o pgid= -p $$\n'))
    const result = await whenStep('スクリプトを実行する', async () => await runProcess('sh', [script]))
    const ownGroup = whenStepSync('呼び出し元のグループ ID を読む', () => groupOf(process.pid))
    thenStepSync('子のグループ ID が呼び出し元と異なる', () => {
      expect(result.stdout.trim()).not.toBe(ownGroup)
    })
  })

  it('時間切れになると、孫プロセスまでグループごと停止する', async () => {
    await explains('`runProcess` のテストです。孫プロセスを持つ子が時間切れになった場合は、孫プロセスも同じグループとして停止することを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const grandchildPid = path.join(directory, 'grandchild.pid')
    const script = givenStepSync('孫プロセスを起こすスクリプトがある', () => writeScript(`sleep 30 &\necho $! > '${grandchildPid}'\nwait\n`))
    const result = await whenStep('時間切れを指定して実行する', async () => await runProcess('sh', [script], { timeoutMilliseconds: 500 }))
    const pid = await whenStep('孫プロセスの pid を読む', async () => await readPid(grandchildPid))
    await thenStep('時間切れになり、孫プロセスが止まる', async () => {
      expect(result.isTimedOut).toBe(true)
      await expect.poll(() => isAlive(pid), { timeout: 2000, interval: 20 }).toBe(false)
    })
  })
  it('孫プロセスがパイプを保持し続けても、時間切れの時刻に結果を返す', async () => {
    await explains('`runProcess` のテストです。孫プロセスが標準出力のパイプを保持したまま終了しない場合でも、時間切れの設定から 5 秒未満で `isTimedOut` が `true` の結果を返すことを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const grandchildPid = path.join(directory, 'grandchild.pid')
    const script = givenStepSync('パイプを保持する孫プロセスを起こすスクリプトがある', () => writeScript(`sleep 30 &\necho $! > '${grandchildPid}'\nexec sleep 30\n`))
    const measured = await whenStep('時間切れを指定して実行する', async () => {
      const started = Date.now()
      const result = await runProcess('sh', [script], { timeoutMilliseconds: 500 })
      return { result, elapsed: Date.now() - started }
    })
    await whenStep('孫プロセスの pid を読む', async () => await readPid(grandchildPid))
    await thenStep('5 秒未満で時間切れの結果を返す', () => {
      expect(measured.result.isTimedOut).toBe(true)
      expect(measured.elapsed).toBeLessThan(5000)
    })
  })

  it('SIGTERM を無視する子プロセスは、猶予時間の後に SIGKILL で停止する', async () => {
    await explains('`runProcess` のテストです。`SIGTERM` を無視する子を取り消した場合は、猶予時間（`KILL_GRACE_MILLISECONDS`）を過ぎてから `SIGKILL` で停止することを確認します。')
    const childPid = givenStepSync('子の pid を書くファイルのパスがある', () => path.join(makeTemporaryDirectory('pecot-process-run-'), 'child.pid'))
    // 無視したシグナルは、exec した sleep にも引き継がれる
    const script = givenStepSync('SIGTERM を無視するスクリプトがある', () => writeScript(`trap '' TERM\necho $$ > '${childPid}'\nexec sleep 30\n`))
    const controller = givenStepSync('取り消しに使う AbortController がある', () => new AbortController())
    const measured = await whenStep('スクリプトを実行し始め、子が起きてから取り消す', async () => {
      const running = settledOf(async () => await runProcess('sh', [script], { signal: controller.signal }))
      const pid = await readPid(childPid)
      const started = Date.now()
      controller.abort('stop')
      const result = await running
      return { result, pid, elapsed: Date.now() - started }
    })
    await thenStep('CancelledError を発生させ、猶予時間の後に子が止まる', async () => {
      await expect(replayAsync(measured.result)).rejects.toThrow(new CancelledError('stop'))
      expect(measured.elapsed).toBeGreaterThanOrEqual(KILL_GRACE_MILLISECONDS - 100)
      expect(isAlive(measured.pid)).toBe(false)
    })
  })

  it('SIGTERM を受けて後始末をする子プロセスは、後始末を終えてから停止する', async () => {
    await explains('`runProcess` のテストです。`SIGTERM` を受けて後始末をし、終了コード 143 で終了する子を取り消した場合に、後始末が完了してから `CancelledError` が発生することを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const cleaned = path.join(directory, 'cleaned')
    const childPid = path.join(directory, 'child.pid')
    const script = givenStepSync('後始末をするスクリプトがある', () => writeScript(`trap 'touch "${cleaned}"; exit 143' TERM\necho $$ > '${childPid}'\nsleep 30 &\nwait\n`))
    const controller = givenStepSync('取り消しに使う AbortController がある', () => new AbortController())
    const outcome = await whenStep('スクリプトを実行し始め、子が起きてから取り消す', async () => {
      const running = settledOf(async () => await runProcess('sh', [script], { signal: controller.signal }))
      await readPid(childPid)
      controller.abort('stop')
      return await running
    })
    const isCleaned = whenStepSync('後始末の印のファイルの有無を調べる', () => existsSync(cleaned))
    await thenStep('CancelledError を発生させ、後始末が済んでいる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(new CancelledError('stop'))
      expect(isCleaned).toBe(true)
    })
  })

  it('呼び出し元が SIGHUP を受けると、子プロセスのグループへ SIGHUP を送信してから、自分にも再送する', async () => {
    await explains('`runProcess` のテストです。呼び出し元のプロセスが `SIGHUP` を受けた場合に、子のグループへ `SIGHUP` を送信し、自分自身にも `SIGHUP` を再送し、リスナーを残さないことを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const hungUp = path.join(directory, 'hung-up')
    const childPid = path.join(directory, 'child.pid')
    const script = givenStepSync('SIGHUP で印を作るスクリプトがある', () => writeScript(`trap 'touch "${hungUp}"; exit 1' HUP\necho $$ > '${childPid}'\nsleep 30 &\nwait\n`))
    // eslint-disable-next-line unicorn/consistent-boolean-name -- process.kill は boolean を返す関数で、真偽の値ではない
    const kill = process.kill.bind(process)
    // 自分へ送り直すシグナルは記録だけにして、テストのプロセスを終わらせない
    const reraised: (number | string | undefined)[] = []
    // eslint-disable-next-line unicorn/consistent-boolean-name -- process.kill の spy で、真偽の値ではない
    const spied = givenStepSync('自分へのシグナルの再送を記録するだけにしている', () => vi.spyOn(process, 'kill').mockImplementation((pid: number, signal?: number | string) => {
      if (pid !== process.pid) return kill(pid, signal)
      reraised.push(signal)
      return true
    }))
    try {
      // 送り直しの後は決着しない（本物ならこのプロセスが終わる）
      whenStepSync('スクリプトを実行し始める', () => {
        void runProcess('sh', [script])
      })
      await whenStep('子プロセスの pid を読む', async () => await readPid(childPid))
      whenStepSync('SIGHUP を送る', () => {
        process.emit('SIGHUP', 'SIGHUP')
      })
      await whenStep('子プロセスが SIGHUP を受けるのを待つ', async () => {
        await expect.poll(() => existsSync(hungUp), { timeout: 2000, interval: 20 }).toBe(true)
      })
      thenStepSync('自分へ SIGHUP を 1 回再送し、リスナーを残さない', () => {
        expect(reraised).toStrictEqual(['SIGHUP'])
        expect(process.listenerCount('SIGHUP')).toBe(0)
      })
    }
    finally {
      spied.mockRestore()
    }
  })

  it('killRunningProcesses を呼ぶと、実行中の子プロセスのグループへ SIGTERM を送信する', async () => {
    await explains('実行中の子を停止する `killRunningProcesses` のテストです。孫プロセスを持つ子の実行中に呼び出した場合は、`SIGTERM` で停止した結果を返し、孫プロセスも停止することを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const grandchildPid = path.join(directory, 'grandchild.pid')
    const script = givenStepSync('孫プロセスを起こすスクリプトがある', () => writeScript(`sleep 30 &\necho $! > '${grandchildPid}'\nwait\n`))
    const stopped = await whenStep('スクリプトを実行し始め、孫プロセスが起きてから実行中の子プロセスを止める', async () => {
      const running = runProcess('sh', [script])
      const pid = await readPid(grandchildPid)
      killRunningProcesses()
      return { result: await running, pid }
    })
    await thenStep('SIGTERM で止まった結果を返し、孫プロセスも止まる', async () => {
      expect(stopped.result).toMatchObject({ signal: 'SIGTERM', isTimedOut: false })
      await expect.poll(() => isAlive(stopped.pid), { timeout: 2000, interval: 20 }).toBe(false)
    })
  })

  it('終了コード 0 で終了した後、孫プロセスがパイプを保持している間に取り消されても、成功の結果を返す', async () => {
    await explains('`runProcess` のテストです。子が終了コード 0 で終了した後、孫プロセスがパイプを保持している間に取り消した場合は、`CancelledError` ではなく成功の結果を返すことを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const grandchildPid = path.join(directory, 'grandchild.pid')
    const script = givenStepSync('孫プロセスを残して終わるスクリプトがある', () => writeScript(`sleep 30 &\necho $! > '${grandchildPid}'\necho done\nexit 0\n`))
    const controller = givenStepSync('取り消しに使う AbortController がある', () => new AbortController())
    const result = await whenStep('スクリプトを実行し始め、子が終わってから取り消して結果を待つ', async () => {
      const running = runProcess('sh', [script], { signal: controller.signal })
      await readPid(grandchildPid)
      await new Promise((resolve) => {
        setTimeout(resolve, 200)
      })
      controller.abort('late')
      return await running
    })
    await thenStep('終了コード 0 の成功の結果を返す', () => {
      expect(result).toMatchObject({ exitCode: 0, isTimedOut: false, stdout: 'done\n' })
    })
  })

  it('0 以外の終了コードで終了した子は、孫プロセスのパイプが残ったまま時間切れになっても、その終了コードを返す', async () => {
    await explains('`runProcess` のテストです。子が終了コード 3 で終了した後、孫プロセスがパイプを保持している間に時間切れとなった場合は、`isTimedOut` が `false` で終了コード 3 の結果を返すことを確認します。')
    const directory = givenStepSync('一時ディレクトリがある', () => makeTemporaryDirectory('pecot-process-run-'))
    const grandchildPid = path.join(directory, 'grandchild.pid')
    const script = givenStepSync('孫プロセスを残して終わるスクリプトがある', () => writeScript(`sleep 30 &\necho $! > '${grandchildPid}'\nexit 3\n`))
    const result = await whenStep('時間切れを指定して実行する', async () => await runProcess('sh', [script], { timeoutMilliseconds: 500 }))
    const pid = await whenStep('孫プロセスの pid を読む', async () => await readPid(grandchildPid))
    await thenStep('終了コード 3 で時間切れでない結果を返し、孫プロセスが止まる', async () => {
      expect(result).toMatchObject({ exitCode: 3, isTimedOut: false })
      await expect.poll(() => isAlive(pid), { timeout: 2000, interval: 20 }).toBe(false)
    })
  })

  it('起動に失敗すると、OsError を発生させる', async () => {
    await explains('`runProcess` のテストです。存在しないコマンドを指定した場合に、`code` が `ENOENT` の `OsError` が発生することを確認します。')
    const missing = givenStepSync('存在しないコマンドのパスがある', () => path.join(makeTemporaryDirectory('pecot-process-run-'), 'no-such-command'))
    const outcome = await whenStep('存在しないコマンドを実行する', async () => await settledOf(async () => await runProcess(missing, [])))
    await thenStep('code が ENOENT の OsError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow(OsError)
      await expect(replayAsync(outcome)).rejects.toMatchObject({ code: 'ENOENT' })
    })
  })
})
