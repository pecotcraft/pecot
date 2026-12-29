// ブラウザの起動とダウンロードのテストダブル。

import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import type { ChromiumDependencies } from '../_shared.js'
import { spawnResult } from './_spawn-result.js'

export const BROWSERS_ROOT = '/fake/ms-playwright'
export const EXECUTABLE_MISSING = 'browserType.launch: Executable doesn\'t exist at /fake/ms-playwright/chrome-headless-shell'

/**
failure の間は起動が失敗する依存。ダウンロードが成功すると afterInstall の状態になる。
*/
export function fakeDependencies(options: Readonly<{
  failure?: string
  afterInstall?: string
  installResult?: SpawnResult
}> = {}): { deps: ChromiumDependencies, installSignals: (AbortSignal | undefined)[] } {
  let { failure } = options
  const installSignals: (AbortSignal | undefined)[] = []
  return {
    installSignals,
    deps: {
      launch: () => failure === undefined
        ? Promise.resolve({ close: () => Promise.resolve() })
        : Promise.reject(new Error(failure)),
      browsersRoot: () => BROWSERS_ROOT,
      install: (signal) => {
        installSignals.push(signal)
        const result = options.installResult ?? spawnResult()
        if (result.exitCode === 0) failure = options.afterInstall
        return Promise.resolve(result)
      },
      host: {
        isRoot: false,
        nodePath: '/node',
        playwrightCli: () => '/pw/cli.js',
        run: () => Promise.resolve(spawnResult({ stdout: 'Missing system dependencies (1):\n  libatk1.0-0t64\n' })),
      },
    },
  }
}
