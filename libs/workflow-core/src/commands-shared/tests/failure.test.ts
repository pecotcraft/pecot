/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { givenStepSync, outcomeOf, replay, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'

import { ConfigError } from '../../domain/config.js'
import { InvalidValueError, PecotError, ProjectRootNotFoundError } from '../../domain/errors.js'
import { DependenciesUnsupportedError, GitHubAPIError, GitHubAuthError, GitHubNotFoundError, RateLimitStop } from '../../infra/github/errors.js'
import { AbortedError } from '../output.js'
import { exitCodeOfFailure, KIND_BY_CLASS, kindOfFailure } from '../failure.js'
import type { FailureKind } from '../failure-kind.js'
import { UsageError } from '../usage-error.js'
import { capture } from '../../../tests/_helpers/captured-io.js'
import type { CapturedIo } from '../../../tests/_helpers/captured-io.js'

testFeature('PW-MCP-COMMON')

function withKinds(): { readonly io: CapturedIo, readonly kinds: FailureKind[] } {
  const kinds: FailureKind[] = []
  return { io: { ...capture(), failureKind: (kind) => {
    kinds.push(kind)
  } }, kinds }
}

describe('exitCodeOfFailure', () => {
  it('使い方の誤りは、メッセージを標準エラー出力へ表示して終了コード 2 を返す', async () => {
    await explains('失敗から終了コードを求める関数（`exitCodeOfFailure`）のテストです。使い方の誤り（`UsageError`）の場合に、メッセージを標準エラー出力へ表示し、終了コード 2 を返すことを確認します。')
    const io = givenStepSync('出力を捕捉している', () => capture())
    const failure = givenStepSync('メッセージ bad の使い方の誤りがある', () => new UsageError('bad'))
    const code = whenStepSync('失敗を終了コードにする', () => exitCodeOfFailure(failure, io))
    thenStepSync('メッセージを標準エラー出力へ表示して、終了コード 2 を返す', () => {
      expect(code).toBe(2)
      expect(io.err.join('')).toContain('bad')
    })
  })

  it('確認が中止された場合は、Aborted. と表示して終了コード 1 を返す', async () => {
    await explains('利用者が確認を中止した場合（`AbortedError`）のテストです。`Aborted.` を標準エラー出力へ表示し、終了コード 1 を返すことを確認します。')
    const io = givenStepSync('出力を捕捉している', () => capture())
    const failure = givenStepSync('利用者が確認を中止した失敗がある', () => new AbortedError())
    const code = whenStepSync('失敗を終了コードにする', () => exitCodeOfFailure(failure, io))
    thenStepSync('Aborted. を標準エラー出力へ表示して、終了コード 1 を返す', () => {
      expect(code).toBe(1)
      expect(io.err).toEqual(['Aborted.\n'])
    })
  })

  it('報告できる失敗の場合は、error: で始まる行を表示して終了コード 1 を返す', async () => {
    await explains('報告できる失敗（`PecotError` と `InvalidValueError`）のテストです。どちらも `error:` で始まる行を標準エラー出力へ表示し、終了コード 1 を返すことを確認します。')
    const io = givenStepSync('出力を捕捉している', () => capture())
    const failures = givenStepSync('メッセージ x の報告できる失敗と、メッセージ y の値の誤りがある', () => ({ pecot: new PecotError('x'), invalid: new InvalidValueError('y') }))
    const codes = whenStepSync('それぞれの失敗を終了コードにする', () => [exitCodeOfFailure(failures.pecot, io), exitCodeOfFailure(failures.invalid, io)])
    thenStepSync('error: で始まる行を標準エラー出力へ表示して、どちらも終了コード 1 を返す', () => {
      expect(codes).toEqual([1, 1])
      expect(io.err).toEqual(['error: x\n', 'error: y\n'])
    })
  })

  it('想定していない例外は、終了コードに変換せず、そのまま再度発生させる', async () => {
    await explains('想定していない例外（`TypeError`）のテストです。終了コードに変換せず、元のメッセージのまま例外が発生することを確認します。')
    const failure = givenStepSync('メッセージ bug の想定していない例外がある', () => new TypeError('bug'))
    const outcome = whenStepSync('失敗を終了コードにする', () => outcomeOf(() => exitCodeOfFailure(failure, capture())))
    thenStepSync('元のメッセージ bug のまま例外を発生させる', () => {
      expect(() => replay(outcome)).toThrow('bug')
    })
  })

  it('失敗の原因の種類を、io.failureKind に渡す', async () => {
    await explains('失敗の原因の種類を通知する処理のテストです。使い方の誤り・中止・認証の失敗・その他の失敗が、`invalid-input`・`aborted`・`github-auth`・`other` として `io.failureKind` に渡されることを確認します。')
    const { io, kinds } = givenStepSync('失敗の原因の種類を集める出力を捕捉している', () => withKinds())
    whenStepSync('使い方の誤りを終了コードにする', () => exitCodeOfFailure(new UsageError('bad'), io))
    whenStepSync('中止を終了コードにする', () => exitCodeOfFailure(new AbortedError(), io))
    whenStepSync('認証の失敗を終了コードにする', () => exitCodeOfFailure(new GitHubAuthError('no token'), io))
    whenStepSync('その他の失敗を終了コードにする', () => exitCodeOfFailure(new PecotError('x'), io))
    thenStepSync('invalid-input・aborted・github-auth・other の順に原因の種類を渡す', () => {
      expect(kinds).toEqual(['invalid-input', 'aborted', 'github-auth', 'other'])
    })
  })
})

const KIND_CASES: readonly (readonly [unknown, FailureKind])[] = [
  [new UsageError('u'), 'invalid-input'],
  [new InvalidValueError('v'), 'invalid-input'],
  [new AbortedError(), 'aborted'],
  [new GitHubAuthError('a'), 'github-auth'],
  [new GitHubNotFoundError('n'), 'github-not-found'],
  [new RateLimitStop(0, true), 'github-rate-limit'],
  [new DependenciesUnsupportedError('d'), 'github-api'],
  [new GitHubAPIError('g'), 'github-api'],
  [new ConfigError('c'), 'config-invalid'],
  [new ProjectRootNotFoundError('p'), 'project-root-not-found'],
  [new PecotError('e'), 'other'],
  [new TypeError('t'), 'other'],
]

describe('kindOfFailure', () => {
  it.for(KIND_CASES)('例外 %o は、原因の種類 %s に分類される', async ([error, kind]) => {
    await explains('例外を原因の種類に分類する関数（`kindOfFailure`）のテストです。使い方の誤り・中止・GitHub のエラー・設定の誤りなどの例外が、対応する種類（`invalid-input` や `aborted` など）に分類されることを確認します。')
    const failure = givenStepSync('分類する例外がある', () => error)
    const result = whenStepSync('例外を原因の種類に分類する', () => kindOfFailure(failure))
    thenStepSync(`原因の種類 ${kind} に分類する`, () => {
      expect(result).toBe(kind)
    })
  })
})

describe('KIND_BY_CLASS', () => {
  it('KIND_BY_CLASS では、派生クラスが基底クラスより前に並ぶ', async () => {
    await explains('例外の分類表（`KIND_BY_CLASS`）のテストです。基底クラスより後ろに派生クラスが並んでいる組が存在せず、派生クラスが先に判定されることを確認します。')
    const table = givenStepSync('例外の分類表がある', () => KIND_BY_CLASS)
    const misordered = whenStepSync('基底クラスより後ろに並ぶ派生クラスの組を集める', () => table.flatMap(([base], index) => table.slice(index + 1)
      .filter(([derived]) => derived.prototype instanceof base)
      .map(([derived]) => `${derived.name} after ${base.name}`)))
    thenStepSync('そのような組は存在しない', () => {
      expect(misordered).toEqual([])
    })
  })
})
