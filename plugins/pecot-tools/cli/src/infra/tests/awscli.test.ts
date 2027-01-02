/**
@module-tag component-integration
*/
// awscli のテストダブル（tests/_fixtures/fake-aws/aws）を PATH 先頭へ差し込む。
// 子プロセス実行の 4 パターン（正常終了 / 異常終了 / 時間切れ / 未導入）と版確認の memo を検証する。
//
// PATH を stub するため it.concurrent は使わない。ensureAwscli は module-level に memo を
// 持つので、各ケースの前に resetAwscliProbe() で捨てる。

/* eslint-disable security/detect-non-literal-fs-filename -- 扱うのは mkdtemp の戻り値だけ */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { beforeEach, describe, expect, it, vi } from 'vitest'

import { CAPTURE_LIMIT_BYTES, ensureAwscli, killRunningAwscli, mergeStderr, resetAwscliProbe, runAwscli } from '../awscli.js'
import { useFakeAws } from '../../../tests/_helpers/fake-aws.js'
import { isReaped } from '../../../tests/_helpers/process.js'
import { compareStrings } from '../../../tests/_helpers/compare-strings.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'

testFeature('PT-MCP-COMMON')

/**
テストが生成する fixture の置き場。使い終わったら消す。
*/
async function withFixtureDirectory(use: (directory: string) => Promise<void>): Promise<void> {
  const directory = mkdtempSync(path.join(tmpdir(), 'pecot-tools-fixture-'))
  try {
    await use(directory)
  }
  finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

const fakeAws = useFakeAws()

beforeEach(() => {
  resetAwscliProbe()
})

/**
SIGTERM で子が終わったことの判定。

awscli のテストダブル（fake-aws/aws）は、SIGTERM を trap する。そして孫（sleep infinity）を先に落とし、
trap を外してから自分へ SIGTERM を撃ち直す（再送出）。既定動作に戻した状態でシグナルを
受けて死ぬため、trap 設置前に届いた場合（既定動作のまま）も含めて常に signal 側に出る
（exit 143 で抜ける場合は無い）。
*/
function expectTerminated(result: Readonly<{ signal: NodeJS.Signals | null, exitCode: number | null }>): void {
  expect(result.signal).toBe('SIGTERM')
}

describe('runAwscli', () => {
  it('正常に終了する awscli を実行すると、標準出力を返し、終了コード 0 で終わる', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。`sts get-caller-identity` を実行した場合に、終了コードが `0` で、時間切れや起動エラーがなく、フィクスチャの標準出力を返すことを確認します。')
    const fake = givenStepSync('正常に終了する awscli のテストダブルが PATH の先頭にある', () => fakeAws.install())

    const result = await whenStep('awscli のテストダブルで sts get-caller-identity を実行する', async () =>
      runAwscli(['sts', 'get-caller-identity'], { timeoutMs: 10_000 }))

    thenStepSync('終了コード 0 でフィクスチャの標準出力を返し、呼び出しを 1 件記録する', () => {
      expect(result.exitCode).toBe(0)
      expect(result.timedOut).toBe(false)
      expect(result.spawnErrorCode).toBeUndefined()
      expect(JSON.parse(result.stdout)).toMatchObject({ Account: '123456789012' })
      expect(fake.callLog()).toEqual([['sts', 'get-caller-identity']])
    })
  })

  it('異常終了する awscli を実行すると、標準エラー出力と終了コード 254 をそのまま返す', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。`access-denied` のフィクスチャで実行した場合に、終了コードが `254`、標準エラー出力に `AccessDeniedException` が含まれ、標準出力が空であることを確認します。')
    givenStepSync('AccessDeniedException で異常終了する awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ fixture: 'access-denied' }))

    const result = await whenStep('awscli のテストダブルで lambda list-functions を実行する', async () =>
      runAwscli(['lambda', 'list-functions'], { timeoutMs: 10_000 }))

    thenStepSync('終了コード 254 と標準エラー出力を返し、標準出力は空になる', () => {
      expect(result.exitCode).toBe(254)
      expect(result.stderr).toContain('AccessDeniedException')
      expect(result.stdout).toBe('')
    })
  })

  it('時間切れになると、awscli のプロセスに SIGTERM を送り、プロセスを残さない', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。終了しない awscli を 500 ミリ秒の制限時間で実行した場合に、`timedOut` が真になり、起動したプロセスが回収されることを確認します。')
    const fake = givenStepSync('終了しない awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ hang: true }))

    const result = await whenStep('終了しない awscli を 500 ミリ秒の制限時間で実行する', async () =>
      runAwscli(['lambda', 'list-functions'], { timeoutMs: 500 }))

    thenStepSync('時間切れとして返り、起動したプロセスが回収される', () => {
      expect(result.timedOut).toBe(true)
      const pid = fake.pid()
      expect(typeof pid).toBe('number')
      expect(typeof pid === 'number' && isReaped(pid)).toBe(true)
    })
  })

  it('killRunningAwscli を呼ぶと、実行中の awscli のプロセスに SIGTERM を送る', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。実行中に、サーバの終了処理が使う `killRunningAwscli` を呼んだ場合は、プロセスが `SIGTERM` で終了し、回収されることを確認します。')
    // サーバの終了処理（mcp/serve.ts の onShutdown）が使う。ここが働かないと、親が消えた後の
    // 子が PPID 1 へ再親付けされ、timeout を張っていた親ごと打ち切りが失われる。
    const instance = givenStepSync('終了しない awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ hang: true }))

    // running は Promise を直接返すと await で完了まで待ってしまうので、オブジェクトに包んで受け渡す。
    const handle = await givenStep('実行中の awscli がある', async () => {
      const running = runAwscli(['lambda', 'list-functions'], { timeoutMs: 30_000 })
      await vi.waitFor(() => {
        expect(typeof instance.pid()).toBe('number')
      })
      return { running }
    })

    const result = await whenStep('実行中の awscli を終了させる', async () => {
      killRunningAwscli()
      return handle.running
    })

    thenStepSync('プロセスが SIGTERM で終了し、回収される', () => {
      expectTerminated(result)
      const pid = instance.pid()
      expect(typeof pid === 'number' && isReaped(pid)).toBe(true)
    })
  })

  it('終了した awscli のプロセスは、killRunningAwscli の対象から外れる', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。実行が完了した後に `killRunningAwscli` を呼んだ場合に、終了済みのプロセスへシグナルを送らず、例外が発生しないことを確認します。')
    givenStepSync('正常に終了する awscli のテストダブルが PATH の先頭にある', () => fakeAws.install())
    await givenStep('awscli を実行して終わらせてある', async () =>
      runAwscli(['sts', 'get-caller-identity'], { timeoutMs: 10_000 }))

    const thrown = whenStepSync('killRunningAwscli を呼び出す', () => {
      try {
        killRunningAwscli()
      }
      catch (error) {
        return error
      }
      return
    })

    // 生存集合から外れているので、既に消えた pid へシグナルが飛ばず例外にもならない。
    thenStepSync('例外が発生しない', () => {
      expect(thrown).toBeUndefined()
    })
  })

  it('実行中に abort すると、awscli のプロセスに SIGTERM を送り、timedOut は立てない', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。`AbortController` で実行を中断した場合に、`timedOut` が偽で、プロセスが `SIGTERM` で終了することを確認します。')
    const controller = givenStepSync('終了しない awscli のテストダブルが PATH の先頭にあり、中断用の AbortController がある', () => {
      fakeAws.install({ hang: true })
      return new AbortController()
    })

    const result = await whenStep('awscli の実行を中断する', async () => {
      const running = runAwscli(['lambda', 'list-functions'], { timeoutMs: 30_000, signal: controller.signal })
      controller.abort()
      return running
    })

    // timeout ではなくキャンセルなので timedOut は立たない。
    thenStepSync('時間切れにならず、プロセスが SIGTERM で終了する', () => {
      expect(result.timedOut).toBe(false)
      expectTerminated(result)
    })
  })

  it('abort 済みの signal を渡して実行すると、すぐに SIGTERM を送る', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。最初から中断済みの `signal` を渡した場合に、`timedOut` が偽で、プロセスが `SIGTERM` で終了することを確認します。')
    givenStepSync('終了しない awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ hang: true }))

    const result = await whenStep('中断済みの signal を渡して awscli を実行する', async () =>
      runAwscli(['lambda', 'list-functions'], {
        timeoutMs: 30_000,
        signal: AbortSignal.abort(),
      }))

    thenStepSync('時間切れにならず、プロセスが SIGTERM で終了する', () => {
      expect(result.timedOut).toBe(false)
      expectTerminated(result)
    })
  })

  it('awscli が PATH に存在しないときは、ENOENT を spawnErrorCode に設定する', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。PATH に awscli が存在しない場合は、終了コードが `null`、`spawnErrorCode` が `ENOENT` となり、標準エラー出力にも `ENOENT` が含まれることを確認します。')
    givenStepSync('awscli が存在しない PATH がある', () => fakeAws.withoutAws())

    const result = await whenStep('awscli の無い PATH で実行する', async () =>
      runAwscli(['sts', 'get-caller-identity'], { timeoutMs: 10_000 }))

    thenStepSync('終了コードが null で、起動エラーのコードが ENOENT になる', () => {
      expect(result.exitCode).toBeNull()
      expect(result.spawnErrorCode).toBe('ENOENT')
      expect(result.stderr).toContain('ENOENT')
    })
  })

  it('同じ名前のフィクスチャを 2 回目に使うと連番のフィクスチャを返し、以降は既定のフィクスチャに戻る', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。`sequence` のフィクスチャで 2 回実行した場合に、1 回目が `call` が `1` の出力、2 回目が `fallback` の出力になることを確認します。')
    givenStepSync('連番のフィクスチャを使う awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ fixture: 'sequence' }))

    const first = await whenStep('1 回目を実行する', async () =>
      runAwscli(['lambda', 'list-functions'], { timeoutMs: 10_000 }))
    const second = await whenStep('2 回目を実行する', async () =>
      runAwscli(['lambda', 'list-functions'], { timeoutMs: 10_000 }))

    thenStepSync('1 回目は call が 1 の出力、2 回目は fallback の出力を返す', () => {
      expect(JSON.parse(first.stdout)).toEqual({ call: 1 })
      expect(JSON.parse(second.stdout)).toEqual({ call: 'fallback' })
    })
  })

  it('フィクスチャが存在しないときは、標準出力を空にして終了コード 0 で返す', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。存在しないフィクスチャ名を指定した場合に、終了コードが `0` で、標準出力と標準エラー出力が空であることを確認します。')
    givenStepSync('存在しないフィクスチャを指定した awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ fixture: 'no-such-fixture' }))

    const result = await whenStep('存在しないフィクスチャで実行する', async () =>
      runAwscli(['lambda', 'list-functions'], { timeoutMs: 10_000 }))

    thenStepSync('終了コード 0 で、標準出力と標準エラー出力が空になる', () => {
      expect(result.exitCode).toBe(0)
      expect(result.stdout).toBe('')
      expect(result.stderr).toBe('')
    })
  })

  it('連番のフィクスチャは、並行して呼び出しても、同じ連番を重複して配らない', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。5 件の連番のフィクスチャを用意し、5 回を並行して実行した場合に、`1` から `5` の出力が 1 回ずつ得られることを確認します。')
    // 連番の read-modify-write が非アトミックだと、同じ連番が複数プロセスへ配られる。
    await withFixtureDirectory(async (directory) => {
      givenStepSync('5 件の連番のフィクスチャを使う awscli のテストダブルが PATH の先頭にある', () => {
        for (const index of [1, 2, 3, 4, 5]) {
          writeFileSync(path.join(directory, `concurrent.${String(index)}.stdout`), `{"call":${String(index)}}\n`)
        }
        fakeAws.install({ fixture: 'concurrent', fixtureDir: directory })
      })

      const results = await whenStep('連番のフィクスチャを 5 回並行して実行する', async () =>
        Promise.all(Array.from({ length: 5 }, async () =>
          runAwscli(['lambda', 'list-functions'], { timeoutMs: 30_000 }))))

      thenStepSync('1 から 5 の出力が 1 回ずつ得られる', () => {
        expect(results.map(result => result.stdout.trim()).toSorted(compareStrings)).toEqual([
          '{"call":1}', '{"call":2}', '{"call":3}', '{"call":4}', '{"call":5}',
        ])
      })
    })
  }, 30_000)

  it('標準出力の取り込みは、上限のバイト数で打ち切る', async () => {
    await explains('awscli のテストダブルを PATH の先頭に置いて、awscli を子プロセスとして実行する `runAwscli` を呼び出すテストです。上限より 4096 バイト大きい標準出力を出すフィクスチャを実行した場合に、結果の標準出力が `CAPTURE_LIMIT_BYTES` ちょうどになることを確認します。')
    // filter-log-events の数 MiB 出力を全件溜めると常駐メモリに直結する。
    await withFixtureDirectory(async (directory) => {
      givenStepSync('上限より 4096 バイト大きい標準出力を出す awscli のテストダブルが PATH の先頭にある', () => {
        writeFileSync(path.join(directory, 'huge.stdout'), 'x'.repeat(CAPTURE_LIMIT_BYTES + 4096))
        fakeAws.install({ fixture: 'huge', fixtureDir: directory })
      })

      const result = await whenStep('上限より大きい標準出力を出す awscli を実行する', async () =>
        runAwscli(['logs', 'filter-log-events'], { timeoutMs: 30_000 }))

      thenStepSync('標準出力が上限のバイト数ちょうどになる', () => {
        expect(Buffer.byteLength(result.stdout, 'utf8')).toBe(CAPTURE_LIMIT_BYTES)
      })
    })
  }, 30_000)
})

describe('mergeStderr', () => {
  it.each([
    ['', '', ''],
    ['captured', '', 'captured'],
    ['', 'extra', 'extra'],
    ['captured', 'extra', 'captured\nextra'],
  ])('取り込んだ標準エラー出力 %j と追加の出力 %j は、%j に連結する', async (captured, extra, expected) => {
    await explains('標準エラー出力を連結する `mergeStderr` のテストです。取り込んだ出力と追加の出力がどちらも空の場合、片方だけの場合、両方ある場合で、空の側を除き、両方ある場合は改行で連結した文字列を返すことを確認します。')
    const outputs = givenStepSync('取り込んだ標準エラー出力と追加の出力がある', () => ({ captured, extra }))
    const merged = whenStepSync('標準エラー出力を連結する', () => mergeStderr(outputs.captured, outputs.extra))
    thenStepSync('空の側を除き、両方あるときは改行でつないだ文字列を返す', () => {
      expect(merged).toBe(expected)
    })
  })
})

describe('ensureAwscli', () => {
  it('版が要件を満たすときは ok を返し、--version は 1 回だけ実行する', async () => {
    await explains('awscli の版を確認する `ensureAwscli` のテストです。版が要件を満たす awscli で 2 回確認した場合に、どちらも `ok` が真で版が `2.36.40` の同じ結果を返し、`--version` の実行が 1 回だけであることを確認します。')
    const fake = givenStepSync('版が要件を満たす awscli のテストダブルが PATH の先頭にある', () => fakeAws.install())

    const first = await whenStep('1 回目の版を確認する', async () => ensureAwscli())
    const second = await whenStep('2 回目の版を確認する', async () => ensureAwscli())

    // awscli のテストダブルの既定 --version は実 awscli 2.36.40 の 1 行をそのまま出す。
    thenStepSync('どちらも ok で版 2.36.40 の同じ結果を返し、--version の実行は 1 回だけになる', () => {
      expect(first).toEqual({ ok: true, version: '2.36.40' })
      expect(second).toBe(first)
      expect(fake.callLog()).toEqual([['--version']])
    })
  })

  it.each([
    ['aws-cli/3.0.0 Python/3.12.6 Linux/6.1 exe/x86_64', '3.0.0'],
    ['aws-cli/2.22.0 Python/3.12.6 Linux/6.1 exe/x86_64', '2.22.0'],
  ])('版の出力 %s は、要件を満たすと判定する', async (version, expected) => {
    await explains('awscli の版を確認する `ensureAwscli` のテストです。`aws-cli/3.0.0` と `aws-cli/2.22.0` のように要件の版以上の出力を返す場合に、`ok` が真で、版の番号を取り出して返すことを確認します。')
    givenStepSync('要件の版以上を返す awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ version }))

    const probe = await whenStep('版を確認する', async () => ensureAwscli())

    thenStepSync('ok を返し、版の番号を取り出す', () => {
      expect(probe).toEqual({ ok: true, version: expected })
    })
  })

  it('版が 2.22 未満のときは、awscli-missing と判定する', async () => {
    await explains('awscli の版を確認する `ensureAwscli` のテストです。`aws-cli/2.21.0` を返す awscli を確認した場合に、`ok` が偽で種類が `awscli-missing`、メッセージに `2.21.0` が含まれることを確認します。')
    givenStepSync('版が 2.21.0 の awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ version: 'aws-cli/2.21.0 Python/3.12.6 Linux/6.1 exe/x86_64' }))

    const probe = await whenStep('版を確認する', async () => ensureAwscli())

    thenStepSync('ok が偽で種類が awscli-missing になり、メッセージに 2.21.0 を含む', () => {
      expect(probe).toMatchObject({ ok: false, kind: 'awscli-missing' })
      expect(probe.ok ? '' : probe.message).toContain('2.21.0')
    })
  })

  it('版を判定できない出力のときは、awscli-missing と判定する', async () => {
    await explains('awscli の版を確認する `ensureAwscli` のテストです。版を含まない出力を返す awscli を用意した場合は、`ok` が偽で種類が `awscli-missing` となり、メッセージに版を判定できない旨が含まれることを確認します。')
    givenStepSync('版を含まない出力を返す awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ version: 'unexpected version banner' }))

    const probe = await whenStep('版を確認する', async () => ensureAwscli())

    thenStepSync('ok が偽で種類が awscli-missing になり、版を判定できない旨のメッセージを返す', () => {
      expect(probe).toMatchObject({ ok: false, kind: 'awscli-missing' })
      expect(probe.ok ? '' : probe.message).toContain('Could not determine the awscli version')
    })
  })

  it('awscli が PATH に存在しないときは、導入を促すメッセージを返す', async () => {
    await explains('awscli の版を確認する `ensureAwscli` のテストです。PATH に awscli が存在しない場合は、`ok` が偽で種類が `awscli-missing` となり、メッセージに `awscli not found` が含まれることを確認します。')
    givenStepSync('awscli が存在しない PATH がある', () => fakeAws.withoutAws())

    const probe = await whenStep('awscli の無い PATH で版を確認する', async () => ensureAwscli())

    thenStepSync('ok が偽で種類が awscli-missing になり、awscli not found を含むメッセージを返す', () => {
      expect(probe).toMatchObject({ ok: false, kind: 'awscli-missing' })
      expect(probe.ok ? '' : probe.message).toContain('awscli not found')
    })
  })

  it('失敗した判定は保存せず、次の呼び出しで再度判定する', async () => {
    await explains('awscli の版を確認する `ensureAwscli` のテストです。要件を満たさない版で失敗した後に、要件を満たす版 `2.27.0` へ入れ替えて再度確認した場合に、2 回目は `ok` が真になり、`--version` が 2 回実行されることを確認します。')
    // 失敗を memo すると、利用者が awscli を導入してもサーバ再起動まで awscli-missing が続く。
    const fake = givenStepSync('版が 2.21.0 の awscli のテストダブルが PATH の先頭にある', () => fakeAws.install({ version: 'aws-cli/2.21.0 Python/3.12.6 Linux/6.1 exe/x86_64' }))

    const failed = await givenStep('要件を満たさない版の確認が失敗している', async () => ensureAwscli())

    // PATH 上の awscli が要件を満たす版に入れ替わった状況。
    givenStepSync('PATH 上の awscli が版 2.27.0 に入れ替わっている', () => {
      vi.stubEnv('FAKE_AWS_VERSION', 'aws-cli/2.27.0 Python/3.12.6 Linux/6.1 exe/x86_64')
    })

    const retried = await whenStep('入れ替えた後の版を確認する', async () => ensureAwscli())

    thenStepSync('1 回目は失敗のまま、2 回目は ok で版 2.27.0 になり、--version は 2 回実行される', () => {
      expect(failed).toMatchObject({ ok: false, kind: 'awscli-missing' })
      expect(retried).toEqual({ ok: true, version: '2.27.0' })
      expect(fake.callLog()).toEqual([['--version'], ['--version']])
    })
  })

  it('resetAwscliProbe を呼んだ後は、再度 --version を実行する', async () => {
    await explains('awscli の版を確認する `ensureAwscli` のテストです。1 回確認した後に `resetAwscliProbe` を呼んでからもう一度確認した場合に、`--version` が 2 回実行されることを確認します。')
    const fake = givenStepSync('版が要件を満たす awscli のテストダブルが PATH の先頭にある', () => fakeAws.install())

    await givenStep('版の確認を 1 回済ませている', async () => ensureAwscli())
    whenStepSync('確認の記憶を捨てる', () => {
      resetAwscliProbe()
    })
    await whenStep('2 回目の版を確認する', async () => ensureAwscli())

    thenStepSync('--version を 2 回実行している', () => {
      expect(fake.callLog()).toEqual([['--version'], ['--version']])
    })
  })
})
