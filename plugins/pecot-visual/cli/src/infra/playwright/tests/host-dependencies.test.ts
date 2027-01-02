/**
@module-tag component-integration
*/
// Chromium の起動に要る OS のライブラリの不足の検出と、コマンドの案内のテスト。子プロセス (run) は差し替える。

import { describe, expect, it } from 'vitest'

import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import {
  hostDependenciesGuide,
  hostPackagesFromDryRun,
  isMissingHostDependencies,
  missingSharedLibraries,
  type HostDependencies,
} from '../host-dependencies.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../../tests/_helpers/step.js'

testFeature('PV-ALL-RUNTIME_ENVIRONMENT')

const LIBATK_FAILURE = 'browserType.launch: Target page, context or browser has been closed\nBrowser logs:\n'
  + '[pid=1][err] /x/chrome-headless-shell: error while loading shared libraries: libatk-1.0.so.0: cannot open shared object file: No such file or directory\n'
  + '[pid=1][err] /x/chrome-headless-shell: error while loading shared libraries: libatk-1.0.so.0: cannot open shared object file: No such file or directory'

// playwright-core 1.64 の validateDependenciesLinux が投げる、起動前の依存確認の失敗 (ライブラリ名が並ぶ形)。
// 枠は wrapInASCIIBox (padding 1) の出力。
const BOXED_MISSING_LIBRARIES = [
  '',
  '╔═══════════════════════════════════════════════════╗',
  '║ Host system is missing dependencies to run browsers. ║',
  '║ Missing libraries:                                ║',
  '║     libatk-1.0.so.0                               ║',
  '║     libasound.so.2                                ║',
  '╚═══════════════════════════════════════════════════╝',
].join('\n')

// 同じ確認の、パッケージ名を案内する形 (ライブラリ名の列を含まない)
const BOXED_INSTALL_HINT = [
  '',
  '╔══════════════════════════════════════════════════════╗',
  '║ Host system is missing dependencies to run browsers. ║',
  '║ Please install them with the following command:      ║',
  '║     sudo npx playwright install-deps                 ║',
  '╚══════════════════════════════════════════════════════╝',
].join('\n')

// playwright 1.63.0 の `install-deps --dry-run chromium` を ubuntu26.04 で実行した出力の抜粋。
// 1.64.1 でも同じ形式であることを確認済み。
const DRY_RUN_OUTPUT = [
  'Missing system dependencies (8):',
  '  at-spi2-common',
  '  fonts-wqy-zenhei',
  '  libatk1.0-0t64',
  '  libpango-1.0-0',
  '  xfonts-scalable',
  '  xserver-common',
  '  xvfb',
  '  libxdamage1',
  '',
].join('\n')

function spawnResult(overrides: Partial<SpawnResult> = {}): SpawnResult {
  // eslint-disable-next-line unicorn/no-null -- SpawnResult は signal 無しを null で表す
  return { exitCode: 0, signal: null, stdout: '', stderr: '', timedOut: false, ...overrides }
}

/**
割り出し (--dry-run) の出力を返し、実行したコマンドを控えるテストダブル。
*/
function fakeDependencies(stdout: string, isRoot = false): { deps: HostDependencies, calls: string[], signals: (AbortSignal | undefined)[] } {
  const calls: string[] = []
  const signals: (AbortSignal | undefined)[] = []
  return {
    calls,
    signals,
    deps: {
      isRoot,
      nodePath: '/node',
      playwrightCli: () => '/pw/cli.js',

      run: (command, commandArguments, signal) => {
        calls.push([command, ...commandArguments].join(' '))
        signals.push(signal)
        return Promise.resolve(spawnResult({ exitCode: 1, stdout }))
      },
    },
  }
}

describe('missingSharedLibraries', () => {
  it('読み込めなかったライブラリ名を重複なく取り出す', async () => {
    await explains('起動失敗の出力から不足したライブラリを取り出す `missingSharedLibraries` のテストです。`libatk-1.0.so.0` が 2 回出る出力を渡した場合に、重複を除いた `libatk-1.0.so.0` と `libasound.so.2` を返すことを確認します。')
    const output = givenStepSync('libatk-1.0.so.0 が 2 回、libasound.so.2 が 1 回出る起動失敗の出力がある', () => `${LIBATK_FAILURE}\n... error while loading shared libraries: libasound.so.2: cannot open`)
    const libraries = whenStepSync('起動失敗の出力から不足したライブラリを取り出す', () => missingSharedLibraries(output))
    thenStepSync('不足しているライブラリ名が libatk-1.0.so.0 と libasound.so.2 になっている', () => {
      expect(libraries).toEqual(['libatk-1.0.so.0', 'libasound.so.2'])
    })
  })

  it('ライブラリの不足ではない失敗からは、ライブラリ名を取り出さない', async () => {
    await explains('起動失敗の出力から不足したライブラリを取り出す `missingSharedLibraries` のテストです。`Executable doesn\'t exist` のようにライブラリと無関係な出力を渡した場合に、空の配列を返すことを確認します。')
    const output = givenStepSync('ライブラリと無関係な起動失敗の出力がある', () => 'browserType.launch: Executable doesn\'t exist at /x/chrome')
    const libraries = whenStepSync('ライブラリと無関係な出力から不足したライブラリを取り出す', () => missingSharedLibraries(output))
    thenStepSync('空の配列を返す', () => {
      expect(libraries).toEqual([])
    })
  })

  it('起動前の依存確認が枠付きで並べるライブラリ名も、取り出す', async () => {
    await explains('起動失敗の出力から不足したライブラリを取り出す `missingSharedLibraries` のテストです。枠で囲んでライブラリ名を並べる形式の出力を渡した場合に、`libatk-1.0.so.0` と `libasound.so.2` を返すことを確認します。')
    const output = givenStepSync('枠付きでライブラリ名を並べた出力がある', () => BOXED_MISSING_LIBRARIES)
    const libraries = whenStepSync('枠付きの出力から不足したライブラリを取り出す', () => missingSharedLibraries(output))
    thenStepSync('不足しているライブラリ名が libatk-1.0.so.0 と libasound.so.2 になっている', () => {
      expect(libraries).toEqual(['libatk-1.0.so.0', 'libasound.so.2'])
    })
  })
})

describe('isMissingHostDependencies', () => {
  it('ライブラリ名を取り出せる失敗と、パッケージの案内だけの枠付きの失敗は、どちらも依存の不足と判定する', async () => {
    await explains('依存の不足かどうかを判定する `isMissingHostDependencies` のテストです。ライブラリ名を含む 2 種類の出力と、インストールの案内だけの出力のすべてで、`true` を返すことを確認します。')
    const outputs = givenStepSync('ライブラリ名を含む 2 種類の出力と、インストールの案内だけの出力がある', () => ({ libatk: LIBATK_FAILURE, boxedLibraries: BOXED_MISSING_LIBRARIES, boxedHint: BOXED_INSTALL_HINT }))
    const results = whenStepSync('3 種類の出力を判定する', () => ({
      libatk: isMissingHostDependencies(outputs.libatk),
      boxedLibraries: isMissingHostDependencies(outputs.boxedLibraries),
      boxedHint: isMissingHostDependencies(outputs.boxedHint),
    }))
    thenStepSync('どれも不足と判定される', () => {
      expect(results.libatk).toBe(true)
      expect(results.boxedLibraries).toBe(true)
      expect(results.boxedHint).toBe(true)
    })
  })

  it('依存の不足と無関係な失敗は、不足と判定しない', async () => {
    await explains('依存の不足かどうかを判定する `isMissingHostDependencies` のテストです。`Executable doesn\'t exist` のように無関係な出力を渡した場合に、`false` を返すことを確認します。')
    const output = givenStepSync('依存の不足と無関係な出力がある', () => 'browserType.launch: Executable doesn\'t exist at /x/chrome')
    const isMissing = whenStepSync('無関係な出力を判定する', () => isMissingHostDependencies(output))
    thenStepSync('不足でない', () => {
      expect(isMissing).toBe(false)
    })
  })
})

describe('hostPackagesFromDryRun', () => {
  it('フォントと X サーバのパッケージを除き、共有ライブラリのパッケージだけを返す', async () => {
    await explains('`install-deps` の出力から入れるパッケージを取り出す `hostPackagesFromDryRun` のテストです。フォントと X サーバを含む出力を渡した場合に、`libatk1.0-0t64` などの共有ライブラリ 4 件だけを返すことを確認します。')
    const output = givenStepSync('フォントと X サーバを含む dry-run の出力がある', () => DRY_RUN_OUTPUT)
    const packages = whenStepSync('dry-run の出力から入れるパッケージを取り出す', () => hostPackagesFromDryRun(output))
    thenStepSync('フォントと X サーバを除いた共有ライブラリのパッケージ 4 件になっている', () => {
      expect(packages).toEqual(['at-spi2-common', 'libatk1.0-0t64', 'libpango-1.0-0', 'libxdamage1'])
    })
  })

  it('不足パッケージの見出しが存在しない出力では、空の配列を返す', async () => {
    await explains('`install-deps` の出力から入れるパッケージを取り出す `hostPackagesFromDryRun` のテストです。`ERROR: Unsupported OS` のように見出しが存在しない出力を渡した場合に、空の配列を返すことを確認します。')
    const output = givenStepSync('不足パッケージの見出しを含まない出力がある', () => 'ERROR: Unsupported OS')
    const packages = whenStepSync('見出しが存在しない出力から入れるパッケージを取り出す', () => hostPackagesFromDryRun(output))
    thenStepSync('空の配列を返す', () => {
      expect(packages).toEqual([])
    })
  })
})

describe('hostDependenciesGuide', () => {
  it('不足するライブラリと、sudo を付けた apt-get のコマンドを案内する', async () => {
    await explains('OS のライブラリの不足を案内する `hostDependenciesGuide` のテストです。不足するパッケージを割り出せる場合に、ライブラリ名と `sudo apt-get install` のコマンドを案内し、`--dry-run` のほかにコマンドを実行しないことを確認します。')
    const { deps, calls, signals } = givenStepSync('不足するパッケージを割り出せる依存のテストダブルがある', () => fakeDependencies(DRY_RUN_OUTPUT))
    const { signal } = new AbortController()

    const guide = await whenStep('libatk を読み込めない失敗から案内を作る', async () => await hostDependenciesGuide(LIBATK_FAILURE, deps, signal))

    thenStepSync('案内にライブラリ名とコマンドが含まれ、割り出しのコマンドだけを実行する', () => {
      expect(guide).toContain('(libatk-1.0.so.0)')
      expect(guide).toContain('sudo apt-get update && sudo apt-get install -y --no-install-recommends at-spi2-common libatk1.0-0t64 libpango-1.0-0 libxdamage1')
      expect(calls).toEqual(['/node /pw/cli.js install-deps --dry-run chromium'])
      expect(signals).toEqual([signal])
    })
  })

  it('root の利用者には、sudo を付けないコマンドを案内する', async () => {
    await explains('OS のライブラリの不足を案内する `hostDependenciesGuide` のテストです。root で動く場合に、案内のコマンドに `sudo` が含まれないことを確認します。')
    const { deps } = givenStepSync('root で動く依存のテストダブルがある', () => fakeDependencies(DRY_RUN_OUTPUT, true))

    const guide = await whenStep('libatk を読み込めない失敗から案内を作る', async () => await hostDependenciesGuide(LIBATK_FAILURE, deps))

    thenStepSync('コマンドに sudo が無い', () => {
      expect(guide).toContain('apt-get update && apt-get install')
      expect(guide).not.toContain('sudo')
    })
  })

  it('不足するパッケージを割り出せない OS では、playwright install-deps を案内する', async () => {
    await explains('OS のライブラリの不足を案内する `hostDependenciesGuide` のテストです。`--dry-run` がパッケージ名を出力しない場合に、`install-deps chromium` のコマンドを案内することを確認します。')
    const { deps } = givenStepSync('何も出力しない依存のテストダブルがある', () => fakeDependencies(''))

    const guide = await whenStep('ライブラリ名の出ない失敗から案内を作る', async () => await hostDependenciesGuide(BOXED_INSTALL_HINT, deps))

    thenStepSync('playwright のコマンドが含まれる', () => {
      expect(guide).toContain('"/node" "/pw/cli.js" install-deps chromium')
    })
  })
})
