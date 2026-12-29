// 子プロセスの起動の一部だけを差し替える補助。使うテストは infra/_shared/process.js の spawnPromise を vi.fn で包む。

import { afterEach, vi } from 'vitest'

import type { SpawnResult } from '../../src/domain/_shared/spawn-result.js'
import type * as Process from '../../src/infra/_shared/process.js'
import { spawnPromise } from '../../src/infra/_shared/process.js'

const { spawnPromise: realSpawn } = await vi.importActual<typeof Process>('../../src/infra/_shared/process.js')

/**
テストごとに、差し替えた起動を実物へ戻す。
*/
export function restoreSpawnAfterEach(): void {
  afterEach(() => {
    vi.mocked(spawnPromise).mockImplementation(realSpawn)
  })
}

/**
command の引数のどれかが suffix で終わる起動だけ answer に差し替える。ほかは前の差し替えか実物を使う。
*/
export function interceptSpawn(suffix: string, answer: () => Promise<SpawnResult>): void {
  const previous = vi.mocked(spawnPromise).getMockImplementation() ?? realSpawn
  vi.mocked(spawnPromise).mockImplementation(async (command, arguments_, options) =>
    arguments_.some(argument => argument.endsWith(suffix)) ? answer() : previous(command, arguments_, options))
}

/**
git を起動せず、git のリポジトリの外で実行したときの結果を返す。
*/
export function outsideGit(): void {
  interceptSpawn('--show-toplevel', () => Promise.resolve(spawnResult({ exitCode: 128, stderr: 'fatal: not a git repository' })))
}

export function spawnResult(fields: Partial<SpawnResult>): SpawnResult {
  // eslint-disable-next-line unicorn/no-null -- SpawnResult の signal は、シグナルで終わらなければ null
  return { exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false, ...fields }
}

// eslint-disable-next-line unicorn/no-null -- 時間切れの SpawnResult は exitCode が null
export const TIMED_OUT: Partial<SpawnResult> = { exitCode: null, signal: 'SIGTERM', timedOut: true }
