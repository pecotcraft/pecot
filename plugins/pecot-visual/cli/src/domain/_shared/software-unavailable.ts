import type { FailureKind } from './failure-kind.js'
import type { SpawnResult } from './spawn-result.js'

/**
処理に必要なソフトウェア（実行時依存・ブラウザ・OS のライブラリ）を準備できなかった失敗。
message は、利用者への対処の方法を含む。
*/
export class SoftwareUnavailableError extends Error {
  constructor(
    message: string,
    readonly kind: FailureKind,
    readonly event: 'chromium.unavailable' | 'runtime-dependencies.unavailable',
    /**
    ソフトウェアの置き場所。特定できないときは、その旨の表記。
    */
    readonly expectedAt: string,
    /**
    インストールのコマンドの出力。実行していなければ undefined。
    */
    readonly output?: SpawnResult,
  ) {
    super(message)
    this.name = 'SoftwareUnavailableError'
  }
}
