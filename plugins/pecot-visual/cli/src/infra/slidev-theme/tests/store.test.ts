/**
@module-tag component-integration
*/
// infra/slidev-theme/store.ts の test。git と pnpm はテストダブルに替え、patch-package は本体の依存の実物を使う。
// git と pnpm の実物とのやり取りは features/pv-mcp-slide-create.feature のシナリオが確かめる。

/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは mkdtemp の一時ディレクトリ配下と追跡ファイルだけ */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

import type { SpawnResult } from '../../../domain/_shared/spawn-result.js'
import type { ThemeSpec } from '../../../domain/slidev-theme/theme-spec.js'
import { ThemeFetchError, themeStoreDirectory } from '../../../domain/slidev-theme/store-layout.js'
import { LOCK_CONFLICT_EXIT_CODE } from '../../_shared/flock.js'
import { spawnPromise } from '../../_shared/process.js'
import { seedDependencyRoot } from '../../../../tests/_helpers/dependency-probes.js'
import { useTemporaryDirectory } from '../../../../tests/_helpers/temporary-directory.js'
import { fetchTheme, type ThemeStoreRunner } from '../store.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-SLIDE_SYNC')

// src/infra/slidev-theme/tests → cli/
const CLI_ROOT = path.resolve(import.meta.dirname, '..', '..', '..', '..')
const DEPENDENCY_FIXTURE = path.join(CLI_ROOT, 'tests', 'fixtures', 'themes', 'theme-only-dep')
const THEME_NAME = 'pecotv-test-theme-store'
const DEPENDENCY_NAME = 'pecotv-test-theme-dep'
const PATCHED_MARK = '// patched by test'

const temporaryRoot = useTemporaryDirectory('pecotv-theme-store-', { hook: 'all', resolveRealPath: true })

afterAll(() => {
  rmSync(temporaryRoot(), { recursive: true, force: true })
})

afterEach(() => {
  vi.unstubAllEnvs()
})

type GitSpec = ThemeSpec & { kind: 'git' }

/**
テストダブルの git が返すリポジトリの中身。キーはリポの root からのパス。どのリポも、タグは v1.0.0 だけ。
*/
const repositories = new Map<string, Readonly<Record<string, string>>>()

function registerRepository(name: string, files: Readonly<Record<string, string>>): GitSpec {
  const url = `https://git.example.com/themes/${name}.git`
  repositories.set(url, files)
  return { kind: 'git', url, tag: 'v1.0.0' }
}

/**
依存を 1 つ宣言し、その依存に当てる patch を持つテーマのリポジトリを登録する。
*/
function createThemeRepository(name: string, themeName = THEME_NAME, dependencyName = DEPENDENCY_NAME): GitSpec {
  return registerRepository(name, {
    'package.json': JSON.stringify({ name: themeName, version: '1.0.0', private: true, dependencies: { [dependencyName]: '1.0.0' } }),
    'patches/pecotv-test-theme-dep+0.0.0.patch': [
      'diff --git a/node_modules/pecotv-test-theme-dep/index.js b/node_modules/pecotv-test-theme-dep/index.js',
      'index 1111111..2222222 100644',
      '--- a/node_modules/pecotv-test-theme-dep/index.js',
      '+++ b/node_modules/pecotv-test-theme-dep/index.js',
      '@@ -1 +1 @@',
      '-import { computed, ref } from \'vue\'',
      `+import { computed, ref } from 'vue' ${PATCHED_MARK}`,
      '',
    ].join('\n'),
  })
}

// fetch した url を、作業ディレクトリごとに覚える。checkout が書き出すリポジトリを決める。
const fetchedUrls = new Map<string, string>()

function fakeGit(commandArguments: readonly string[], cwd: string): SpawnResult {
  if (commandArguments.includes('fetch')) {
    const [url = '', reference = ''] = commandArguments.slice(-2)
    if (reference !== 'refs/tags/v1.0.0') return failed(`fatal: couldn't find remote ref ${reference}`)
    fetchedUrls.set(cwd, url)
  }
  if (commandArguments.includes('checkout')) {
    const files = repositories.get(fetchedUrls.get(cwd) ?? '') ?? {}
    for (const [file, content] of Object.entries(files)) {
      mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true })
      writeFileSync(path.join(cwd, file), content, 'utf8')
    }
  }
  return SUCCEEDED
}

// 間接的な依存も直下に平坦化して置く hoisted の配置に合わせ、fixture の依存は常に入れる。
function fakePnpmInstall(commandArguments: readonly string[], cwd: string): SpawnResult {
  const directoryFlag = commandArguments.indexOf('--dir')
  const nodeModules = path.join(directoryFlag === -1 ? cwd : commandArguments[directoryFlag + 1] ?? cwd, 'node_modules')
  cpSync(DEPENDENCY_FIXTURE, path.join(nodeModules, DEPENDENCY_NAME), { recursive: true })
  writeFileSync(path.join(nodeModules, '.modules.yaml'), 'layoutVersion: 5\n', 'utf8')
  return SUCCEEDED
}

const fakeProcess: ThemeStoreRunner = async (command, commandArguments, options) => {
  if (isPatchCommand(commandArguments)) return spawnPromise(command, commandArguments, options)
  const cwd = String(options.cwd)
  return isGitCommand(command, commandArguments) ? fakeGit(commandArguments, cwd) : fakePnpmInstall(commandArguments, cwd)
}

function countingRunner(): { readonly runner: ThemeStoreRunner, readonly calls: string[] } {
  const calls: string[] = []
  const runner: ThemeStoreRunner = async (command, commandArguments, options) => {
    calls.push([command, ...commandArguments].join(' '))
    return fakeProcess(command, commandArguments, options)
  }
  return { runner, calls }
}

// pnpm install の呼び出しが受け取った環境変数 name を received へ記録する runner。
function environmentRecordingRunner(received: (string | undefined)[], name = 'NODE_EXTRA_CA_CERTS'): ThemeStoreRunner { // eslint-disable-line @typescript-eslint/prefer-readonly-parameter-types -- 記録先の配列へ push する
  return async (command, commandArguments, runnerOptions) => {
    if (!isGitCommand(command, commandArguments) && !isPatchCommand(commandArguments) && commandArguments.includes('install')) {
      received.push(new Map(Object.entries(runnerOptions.env ?? {})).get(name))
    }
    return fakeProcess(command, commandArguments, runnerOptions)
  }
}

function storeRootFor(name: string): string {
  return temporaryRoot(`${name}-store`)
}

function optionsFor(name: string, extra: Readonly<{ runner?: ThemeStoreRunner, warn?: (message: string) => void }> = {}): Parameters<typeof fetchTheme>[1] {
  return {
    storeRoot: storeRootFor(name),
    baseDirectory: temporaryRoot(),
    dependencyRoot: temporaryRoot('deps'),
    runner: fakeProcess,
    ...extra,
  }
}

// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- 警告を積む配列
function collect(target: string[]): (message: string) => void {
  return (message) => {
    target.push(message)
  }
}

function hashDirectoryOf(packageDirectory: string): string {
  return path.dirname(path.dirname(packageDirectory))
}

function entries(directory: string): readonly string[] {
  return existsSync(directory) ? readdirSync(directory) : []
}

function hashDirectoryFor(storeRoot: string, spec: Readonly<{ url: string, tag: string }>): string {
  return path.dirname(themeStoreDirectory(storeRoot, spec))
}

function isGitCommand(command: string, commandArguments: readonly string[]): boolean {
  return command === 'git' || commandArguments.includes('git')
}

function isPatchCommand(commandArguments: readonly string[]): boolean {
  return commandArguments.includes('--patch-dir')
}

// eslint-disable-next-line unicorn/no-null -- SpawnResult は終了シグナル無しを signal: null で表す
const STOPPED: Omit<SpawnResult, 'exitCode' | 'timedOut'> = { signal: null, stdout: '', stderr: '' }
const SUCCEEDED: SpawnResult = { ...STOPPED, exitCode: 0, timedOut: false }
const LOCK_CONFLICT: SpawnResult = { ...STOPPED, exitCode: LOCK_CONFLICT_EXIT_CODE, timedOut: false }
// eslint-disable-next-line unicorn/no-null -- SpawnResult は時間切れと起動失敗を exitCode: null で表す
const TIMED_OUT: SpawnResult = { ...STOPPED, exitCode: null, timedOut: true }
// eslint-disable-next-line unicorn/no-null -- 同上
const NOT_STARTED: SpawnResult = { ...STOPPED, exitCode: null, timedOut: false }

function failed(stderr: string): SpawnResult {
  return { ...STOPPED, stderr, exitCode: 1, timedOut: false }
}

/**
isTarget に当たる呼び出しだけ result に差し替え、他は fakeProcess に渡す runner。
*/
function replacingRunner(
  isTarget: (command: string, commandArguments: readonly string[]) => boolean,
  result: Readonly<SpawnResult>,
): ThemeStoreRunner {
  return async (command, commandArguments, options) =>
    isTarget(command, commandArguments) ? result : fakeProcess(command, commandArguments, options)
}

async function failureOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  }
  catch (error: unknown) {
    return error
  }
  return undefined
}

beforeAll(() => {
  seedDependencyRoot(temporaryRoot('deps'))
})

const OK_SPEC = createThemeRepository('ok')

describe('fetchTheme（git）', () => {
  it('テーマをタグで取得した場合は、依存を導入して patch を適用し、stamp.json を書き込む', async () => {
    await explains('`fetchTheme` が `git` の取得元からテーマを取得するテストです。依存の導入と `patch` の適用が済み、`stamp.json` に取得元とハッシュを書き込み、一時ディレクトリを残さないことを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('fetch'))
    const result = await whenStep('git の取得元からテーマを取得する', async () => await fetchTheme(OK_SPEC, options))

    const storeDirectory = themeStoreDirectory(options.storeRoot, OK_SPEC)
    thenStepSync('取得結果が、テーマ名と置き場を返し、再利用ではない', () => {
      expect(result).toEqual({ name: THEME_NAME, directory: path.join(storeDirectory, 'package'), reused: false })
    })

    thenStepSync('patch が適用され、元の fixture・vue・.git は無い', () => {
      const installed = readFileSync(path.join(result.directory, 'node_modules', 'pecotv-test-theme-dep', 'index.js'), 'utf8')
      expect(installed.split('\n', 1)[0]).toBe(`import { computed, ref } from 'vue' ${PATCHED_MARK}`)
      expect(readFileSync(path.join(DEPENDENCY_FIXTURE, 'index.js'), 'utf8')).not.toContain(PATCHED_MARK)
      expect(existsSync(path.join(result.directory, 'node_modules', 'vue'))).toBe(false)
      expect(existsSync(path.join(result.directory, '.git'))).toBe(false)
    })

    thenStepSync('stamp.json に取得元とハッシュが記録され、一時ディレクトリが残っていない', () => {
      const stamp: unknown = JSON.parse(readFileSync(path.join(storeDirectory, 'stamp.json'), 'utf8'))
      expect(stamp).toMatchObject({ spec: { url: OK_SPEC.url, tag: 'v1.0.0' } })
      expect(JSON.stringify(stamp)).toMatch(/"inputsHash":"[0-9a-f]{64}"/u)
      expect(entries(path.dirname(storeDirectory)).filter(entry => entry.includes('.tmp-'))).toEqual([])
    })
  })

  it('依存をインストールするときは、hard link ではなくコピーで置くように pnpm に指定する', async () => {
    await explains('テーマの依存のインストールで、`pnpm` に渡す引数のテストです。`patch` が元のファイルを書き換えないように、`package-import-method` に `copy` を指定することを確認します。')
    const counting = countingRunner()
    const options = givenStepSync('子プロセスの引数を記録する runner がある', () => optionsFor('copy', { runner: counting.runner }))
    await whenStep('テーマを取得する', async () => await fetchTheme(OK_SPEC, options))
    thenStepSync('install の引数に、コピーの指定がある', () => {
      expect(counting.calls.filter(call => call.includes(' install '))).toEqual([expect.stringContaining('--config.package-import-method=copy')])
    })
  })

  it('node_modules が削除された置き場は、取得済みとせずに取得し直す', async () => {
    await explains('取得済みの置き場の `node_modules` を削除した場合のテストです。再利用せずに取得し直し、`reused` は `false` になって、依存が再び導入されることを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('broken'))
    await givenStep('テーマを取得済みで、置き場の node_modules を削除してある', async () => {
      const first = await fetchTheme(OK_SPEC, options)
      rmSync(path.join(first.directory, 'node_modules'), { recursive: true, force: true })
    })

    const counting = countingRunner()
    const second = await whenStep('子プロセスを数えながら取得し直す', async () => await fetchTheme(OK_SPEC, { ...options, runner: counting.runner }))
    thenStepSync('取得し直して依存を導入した', () => {
      expect(second.reused).toBe(false)
      expect(counting.calls.length).toBeGreaterThan(0)
      expect(existsSync(path.join(second.directory, 'node_modules', '.modules.yaml'))).toBe(true)
    })
  })

  it('patch が書き換えられた置き場は、取得済みとせずに取得し直す', async () => {
    await explains('取得済みの置き場の `patch` ファイルを書き換えた場合のテストです。再利用せずに取得し直し、`patch` が適用された状態に戻ることを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('tampered'))
    await givenStep('テーマを取得済みで、置き場の patch ファイルを書き換えてある', async () => {
      const first = await fetchTheme(OK_SPEC, options)
      writeFileSync(path.join(first.directory, 'patches', 'pecotv-test-theme-dep+0.0.0.patch'), 'changed\n', 'utf8')
    })

    const second = await whenStep('書き換え後にもう一度取得する', async () => await fetchTheme(OK_SPEC, options))
    thenStepSync('取得し直して patch が適用された状態に戻った', () => {
      expect(second.reused).toBe(false)
      expect(readFileSync(path.join(second.directory, 'node_modules', 'pecotv-test-theme-dep', 'index.js'), 'utf8')).toContain(PATCHED_MARK)
    })
  })

  it('同じ置き場への取得が同時に行われた場合は、どちらも成功し、同じ置き場を返す', async () => {
    await explains('同じテーマを同時に 2 回取得するテストです。どちらも成功して同じ置き場を返し、一時ディレクトリが残らないことを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('concurrent'))
    const [left, right] = await whenStep('同じテーマを同時に 2 回取得する', async () => await Promise.all([fetchTheme(OK_SPEC, options), fetchTheme(OK_SPEC, options)]))
    thenStepSync('同じ置き場が返り、一時ディレクトリが残らない', () => {
      expect(left.directory).toBe(right.directory)
      expect(existsSync(path.join(left.directory, 'node_modules', '.modules.yaml'))).toBe(true)
      expect(entries(hashDirectoryOf(left.directory)).filter(entry => entry.includes('.tmp-'))).toEqual([])
    })
  })

  it('利用者の NODE_EXTRA_CA_CERTS をそのまま pnpm に渡し、未設定の場合は追加しない', async () => {
    await explains('環境変数 `NODE_EXTRA_CA_CERTS` を設定した場合と、設定しない場合のテストです。`pnpm install` へ設定した値がそのまま渡され、未設定の場合は渡されないことを確認します。')
    // pecot は証明書を同梱しない。プロキシの CA は利用者が NODE_EXTRA_CA_CERTS で渡す。
    const received: (string | undefined)[] = []
    const runner = givenStepSync('pnpm install が受け取った証明書を記録する runner がある', () => environmentRecordingRunner(received))

    await whenStep('証明書を設定して取得する', async () => {
      vi.stubEnv('NODE_EXTRA_CA_CERTS', '/etc/ssl/corp.pem')
      await fetchTheme(OK_SPEC, optionsFor('ca-preset', { runner }))
    })
    await whenStep('証明書を未設定にして取得する', async () => {
      vi.stubEnv('NODE_EXTRA_CA_CERTS', undefined)
      await fetchTheme(OK_SPEC, optionsFor('ca-unset', { runner }))
    })

    thenStepSync('pnpm install が、証明書の設定値を受け取っている', () => {
      expect(received).toEqual(['/etc/ssl/corp.pem', undefined])
    })
  })

  it('利用者の WSLENV の値の後に GCM_INTERACTIVE を追加して pnpm に渡し、未設定の場合は GCM_INTERACTIVE だけを渡す', async () => {
    await explains('環境変数 `WSLENV` を設定した場合と、設定しない場合のテストです。`pnpm install` が受け取る `WSLENV` で、利用者の値の後に `GCM_INTERACTIVE` が追加されることを確認します。WSL は、この名前の環境変数だけを Windows 版の Git Credential Manager に渡します。')
    const received: (string | undefined)[] = []
    const runner = givenStepSync('pnpm install が受け取った WSLENV を記録する runner がある', () => environmentRecordingRunner(received, 'WSLENV'))

    await whenStep('WSLENV を設定して取得する', async () => {
      vi.stubEnv('WSLENV', 'SSH_KEY/p:EDITOR')
      await fetchTheme(OK_SPEC, optionsFor('wslenv-preset', { runner }))
    })
    await whenStep('WSLENV を未設定にして取得する', async () => {
      vi.stubEnv('WSLENV', undefined)
      await fetchTheme(OK_SPEC, optionsFor('wslenv-unset', { runner }))
    })

    thenStepSync('利用者の値を残した WSLENV と、GCM_INTERACTIVE だけの WSLENV を受け取っている', () => {
      expect(received).toEqual(['SSH_KEY/p:EDITOR:GCM_INTERACTIVE', 'GCM_INTERACTIVE'])
    })
  })

  it('別の取得が pnpm の実行前に置き終えていた場合は、pnpm と patch を実行せず再利用する', async () => {
    await explains('`pnpm install` の実行の直前に、別の取得が同じ置き場を作成し終えた場合のテストです。`install` は実行せず、作成済みの置き場を再利用して、一時ディレクトリが残らないことを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('placed-first-pnpm'))
    const calls: string[] = []
    const runner = givenStepSync('最初の子プロセスの前に、別の取得が置き場を作り終える runner がある', (): ThemeStoreRunner => {
      let isRacing = true
      return async (command, commandArguments, runnerOptions) => {
        calls.push([command, ...commandArguments].join(' '))
        if (isRacing) {
          isRacing = false
          await fetchTheme(OK_SPEC, options)
        }
        return fakeProcess(command, commandArguments, runnerOptions)
      }
    })

    const result = await whenStep('最初の子プロセスの前に別の取得が置き終える状況で取得する', async () => await fetchTheme(OK_SPEC, { ...options, runner }))
    thenStepSync('再利用され、install は起きず、一時ディレクトリは残らない', () => {
      expect(result).toMatchObject({ name: THEME_NAME, reused: true })
      expect(calls.filter(call => call.includes(' install '))).toEqual([])
      expect(entries(hashDirectoryOf(result.directory)).filter(entry => entry.includes('.tmp-'))).toEqual([])
    })
  })

  it('別の取得が patch の適用前に置き終えていた場合は、patch を適用せず再利用する', async () => {
    await explains('`patch` の適用の直前に、別の取得が同じ置き場を作成し終えた場合のテストです。`patch` を適用せず、作成済みの置き場を再利用することを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('placed-first-patch'))
    const calls: string[] = []
    const runner = givenStepSync('git の後に、別の取得が置き場を作り終える runner がある', (): ThemeStoreRunner => {
      let isRacing = true
      return async (command, commandArguments, runnerOptions) => {
        calls.push([command, ...commandArguments].join(' '))
        if (isRacing && !isGitCommand(command, commandArguments)) {
          isRacing = false
          await fetchTheme(OK_SPEC, options)
        }
        return fakeProcess(command, commandArguments, runnerOptions)
      }
    })

    const result = await whenStep('git の後に別の取得が置き終える状況で取得する', async () => await fetchTheme(OK_SPEC, { ...options, runner }))
    thenStepSync('再利用され、patch が適用されない', () => {
      expect(result.reused).toBe(true)
      expect(calls.filter(call => call.includes('--patch-dir'))).toEqual([])
    })
  })

  it('異常終了で残った古い一時ディレクトリは削除し、新しいものは残す', async () => {
    await explains('置き場に古い一時ディレクトリと新しい一時ディレクトリが存在する場合のテストです。取得後は、24 時間前に更新した古いものだけを削除し、新しいものは残すことを確認します。')
    const options = optionsFor('stale')
    const hashDirectory = path.dirname(themeStoreDirectory(options.storeRoot, OK_SPEC))
    const stale = path.join(hashDirectory, '.v1.0.0.tmp-stale1')
    const fresh = path.join(hashDirectory, '.v1.0.0.tmp-fresh1')
    givenStepSync('古い一時ディレクトリと新しい一時ディレクトリがある', () => {
      mkdirSync(stale, { recursive: true })
      mkdirSync(fresh, { recursive: true })
      const old = new Date(Date.now() - 24 * 60 * 60 * 1000)
      utimesSync(stale, old, old)
    })

    await whenStep('テーマを取得する', async () => {
      await fetchTheme(OK_SPEC, options)
    })
    thenStepSync('古い方だけが削除された', () => {
      expect(existsSync(stale)).toBe(false)
      expect(existsSync(fresh)).toBe(true)
    })
  })

  it('プラグイン本体と同名の依存が存在する場合は、peerDependencies への移動を促す警告を表示する', async () => {
    await explains('テーマの `dependencies` に、プラグイン本体の依存ルートと同名のパッケージが存在する場合のテストです。`peerDependencies` への移動を促す警告が 1 件だけ表示され、`[warn]` の接頭辞は付かないことを確認します。')
    const dependencyRoot = temporaryRoot('deps-overlap')
    givenStepSync('テーマの依存と同名のパッケージを持つ依存ルートがある', () => {
      seedDependencyRoot(dependencyRoot, ['pecotv-test-theme-dep'])
    })
    const warnings: string[] = []
    await whenStep('警告を集めながらテーマを取得する', async () => {
      await fetchTheme(OK_SPEC, { ...optionsFor('overlap'), dependencyRoot, warn: collect(warnings) })
    })

    thenStepSync('peerDependencies への移動を促す警告が 1 件だけ出ている', () => {
      expect(warnings).toHaveLength(1)
      expect(warnings.join('\n')).toContain('pecotv-test-theme-dep')
      expect(warnings.join('\n')).toContain('peerDependencies')
      // 接頭辞は受け取り側（create・sync）が付ける。ここで付けると二重に出る。
      expect(warnings[0]).not.toMatch(/^\[warn\]/u)
    })
  })

  it('テーマが宣言していない間接的な依存は、プラグイン本体と同名でも警告を表示しない', async () => {
    await explains('テーマで宣言していない間接的な依存を、プラグイン本体の依存ルートと同名にした場合のテストです。`node_modules` 直下に平坦化されて存在しても、警告を表示しないことを確認します。')
    const dependencyRoot = temporaryRoot('deps-transitive')
    const spec = givenStepSync('間接的な依存を持つテーマの取得元と、同名のパッケージを持つ依存ルートがある', () => {
      seedDependencyRoot(dependencyRoot, [DEPENDENCY_NAME])
      return createThemeRepository('transitive', THEME_NAME, 'pecotv-test-theme-wrapper')
    })
    const warnings: string[] = []
    const result = await whenStep('警告を集めながらテーマを取得する', async () => await fetchTheme(spec, { ...optionsFor('transitive'), dependencyRoot, warn: collect(warnings) }))

    thenStepSync('平坦化された間接依存があっても警告が無い', () => {
      // 推移依存が平坦化されて package/node_modules 直下にあっても、宣言していなければ警告しない。
      expect(existsSync(path.join(result.directory, 'node_modules', 'pecotv-test-theme-dep'))).toBe(true)
      expect(warnings).toEqual([])
    })
  })

  it('同名の依存が存在しない場合は、警告を表示しない', async () => {
    await explains('テーマの依存と同名のパッケージが、プラグイン本体の依存ルートに存在しない場合のテストです。警告を表示しないことを確認します。')
    const warnings: string[] = []
    const options = givenStepSync('同名のパッケージが無い依存ルートと、警告を集める受け口がある', () => ({ ...optionsFor('no-overlap'), warn: collect(warnings) }))
    await whenStep('同名のパッケージが無い依存ルートで取得する', async () => {
      await fetchTheme(OK_SPEC, options)
    })
    thenStepSync('警告が無い', () => {
      expect(warnings).toEqual([])
    })
  })
})

describe('fetchTheme（失敗）', () => {
  it('存在しないタグを指定した場合は、tag で失敗し、置き場に何も残さない', async () => {
    await explains('存在しないタグ `v9.9.9` を指定した場合のテストです。理由 `tag` の `ThemeFetchError` が発生し、置き場のディレクトリは作成されないことを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('no-tag'))
    const error = await whenStep('存在しないタグ v9.9.9 で取得する', async () => await failureOf(fetchTheme({ ...OK_SPEC, tag: 'v9.9.9' }, options)))

    thenStepSync('tag の理由の ThemeFetchError で失敗し、メッセージにタグ名が含まれている', () => {
      expect(error).toBeInstanceOf(ThemeFetchError)
      expect(error).toMatchObject({ reason: 'tag' })
      expect(error instanceof Error && error.message).toContain('v9.9.9')
    })
    thenStepSync('置き場のディレクトリが無い', () => {
      const hashDirectory = hashDirectoryFor(options.storeRoot, { ...OK_SPEC, tag: 'v9.9.9' })
      expect(existsSync(hashDirectory)).toBe(false)
    })
  })

  it('別のタグが取得済みの階層で取得に失敗した場合も、取得済みの置き場を残す', async () => {
    await explains('別のタグが取得済みの階層で、存在しないタグの取得に失敗した場合のテストです。取得済みの置き場は削除されず、一時ディレクトリも残らないことを確認します。')
    const options = optionsFor('failure-beside-ready')
    const ready = await givenStep('テーマを取得して置き場がある', async () => await fetchTheme(OK_SPEC, options))
    await whenStep('同じ階層で存在しないタグを取得する', async () => {
      await failureOf(fetchTheme({ ...OK_SPEC, tag: 'v9.9.9' }, options))
    })

    thenStepSync('取得済みの置き場が残り、一時ディレクトリが無い', () => {
      expect(existsSync(path.join(ready.directory, 'package.json'))).toBe(true)
      expect(entries(hashDirectoryOf(ready.directory)).filter(entry => entry.includes('.tmp-'))).toEqual([])
    })
  })

  it('name がパッケージ名として使えない場合は、pnpm の実行前に unknown で止める', async () => {
    await explains('テーマの `name` が `../escape` のようにパッケージ名として不正な場合のテストです。`pnpm install` を実行せず、理由 `unknown` の `ThemeFetchError` が発生することを確認します。')
    const invalid = givenStepSync('name が ../escape のテーマの取得元がある', () => createThemeRepository('invalid-name', '../escape'))
    const counting = countingRunner()
    const error = await whenStep('不正な name のテーマを取得する', async () => await failureOf(fetchTheme(invalid, optionsFor('invalid-name', { runner: counting.runner }))))

    thenStepSync('unknown の失敗と name を含むメッセージと install が起きない', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason: 'unknown' })
      expect(error instanceof Error && error.message).toContain('../escape')
      expect(counting.calls.filter(call => call.includes(' install '))).toEqual([])
    })
  })
})

// 各段の子プロセスが、ロック待ちの超過・時間切れ・起動失敗で終わったときの、対処付きの失敗。
const STAGES: readonly (readonly [string, (command: string, commandArguments: readonly string[]) => boolean, 'connection' | 'install'])[] = [
  ['git', isGitCommand, 'connection'],
  ['pnpm', (command, commandArguments) => !isGitCommand(command, commandArguments) && !isPatchCommand(commandArguments), 'install'],
  ['patch-package', (_command, commandArguments) => isPatchCommand(commandArguments), 'install'],
]

describe.each(STAGES)('fetchTheme（%s の段の子プロセス失敗）', (stage, isTarget, timedOutReason) => {
  it('ロックの待機が上限を超えた場合は、別のプロセスが取得中であることを案内する', async () => {
    await explains(`\`${stage}\` の段の子プロセスがロック待ちの超過で終了した場合のテストです。理由 \`install\` の例外が発生し、メッセージに \`another process is fetching the same theme\` を含むことを確認します。`)
    const options = givenStepSync('ロック待ちの超過で終わる子プロセスを挟む runner がある', () => optionsFor(`lock-${stage}`, { runner: replacingRunner(isTarget, LOCK_CONFLICT) }))
    const error = await whenStep('ロック待ちの超過で終わる子プロセスを挟んで取得する', async () => await failureOf(fetchTheme(OK_SPEC, options)))
    thenStepSync('install の理由で失敗し、別のプロセスが取得中である旨を案内している', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason: 'install' })
      expect(error instanceof Error && error.message).toContain('another process is fetching the same theme')
    })
  })

  it('子プロセスが時間切れになった場合は、時間切れであることを案内する', async () => {
    await explains(`\`${stage}\` の段の子プロセスが、時間切れで終了した場合のテストです。理由 \`${timedOutReason}\` の \`ThemeFetchError\` が発生し、メッセージに \`timed out\` を含むことを確認します。`)
    const options = givenStepSync('時間切れで終わる子プロセスを挟む runner がある', () => optionsFor(`timeout-${stage}`, { runner: replacingRunner(isTarget, TIMED_OUT) }))
    const error = await whenStep('時間切れで終わる子プロセスを挟んで取得する', async () => await failureOf(fetchTheme(OK_SPEC, options)))
    thenStepSync('時間切れの理由で失敗し、時間切れである旨を案内している', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason: timedOutReason })
      expect(error instanceof Error && error.message).toContain('timed out')
    })
  })

  it('子プロセスを起動できない場合は、導入の確認を案内する', async () => {
    await explains(`\`${stage}\` の段の子プロセスを、起動できなかった場合のテストです。理由 \`install\` の \`ThemeFetchError\` が発生し、メッセージに \`check that it is installed\` を含むことを確認します。`)
    const options = givenStepSync('起動できない子プロセスを挟む runner がある', () => optionsFor(`start-${stage}`, { runner: replacingRunner(isTarget, NOT_STARTED) }))
    const error = await whenStep('起動できない子プロセスを挟んで取得する', async () => await failureOf(fetchTheme(OK_SPEC, options)))
    thenStepSync('install の理由で失敗し、導入の確認を促している', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason: 'install' })
      expect(error instanceof Error && error.message).toContain('check that it is installed')
    })
  })
})

interface FixCase {
  readonly name: string
  readonly reason: string
  readonly advice: string
  readonly prepare: () => { readonly spec: GitSpec, readonly options: Parameters<typeof fetchTheme>[1] }
}

const FIX_CASES: readonly FixCase[] = [
  {
    name: '分類できない git の失敗',
    reason: 'unknown',
    advice: '(fix: check that the URL is a git repository that you can access)',
    prepare: () => ({ spec: OK_SPEC, options: optionsFor('fix-git', { runner: replacingRunner(isGitCommand, failed('fatal: unexpected')) }) }),
  },
  {
    name: 'pnpm の失敗',
    reason: 'install',
    advice: '(fix: check dependencies in the package.json of the theme',
    prepare: () => ({ spec: OK_SPEC, options: optionsFor('fix-pnpm', { runner: replacingRunner((_command, commandArguments) => commandArguments.includes('install'), failed('ERR_PNPM')) }) }),
  },
  {
    // pnpm 10.28 の出力
    name: 'pnpm が標準出力だけに出力した、依存の git の認証の失敗',
    reason: 'install',
    advice: '(fix: set up git credentials, a credential helper or an SSH key for the git dependencies of the theme, and retry)',
    prepare: () => ({
      spec: OK_SPEC,
      options: optionsFor('fix-pnpm-auth', {
        runner: replacingRunner((_command, commandArguments) => commandArguments.includes('install'), {
          ...failed(''),
          stdout: 'ERROR  Command failed with exit code 128: git ls-remote https://git.example.com/dependency.git v1.0.0 v1.0.0^{}\nfatal: could not read Username for \'https://git.example.com\': terminal prompts disabled\n',
        }),
      }),
    }),
  },
  {
    name: 'patch を適用できない失敗',
    reason: 'install',
    advice: '(fix: check the files in patches/ of the theme',
    prepare: () => ({ spec: OK_SPEC, options: optionsFor('fix-patch', { runner: replacingRunner((_command, commandArguments) => isPatchCommand(commandArguments), failed('patch failed')) }) }),
  },
  {
    name: 'patches がディレクトリではない失敗',
    reason: 'install',
    advice: '(fix: check the files in patches/ of the theme',
    prepare: () => ({
      spec: registerRepository('patches-file', { 'package.json': JSON.stringify({ name: THEME_NAME }), 'patches': 'x' }),
      options: optionsFor('fix-patches-file'),
    }),
  },
  {
    name: 'テーマの置き場に書き込めない失敗',
    reason: 'unknown',
    advice: '(fix: check the write permission and free space of the data directory CLAUDE_PLUGIN_DATA)',
    prepare: () => {
      const blocked = temporaryRoot('blocked-store')
      writeFileSync(blocked, 'x', 'utf8')
      return { spec: OK_SPEC, options: { ...optionsFor('fix-store'), storeRoot: path.join(blocked, 'themes') } }
    },
  },
]

describe('fetchTheme（対処の案内）', () => {
  it.for(FIX_CASES)('$name では、理由ごとの対処の方法を案内する', async ({ name, reason, advice, prepare }) => {
    await explains(`${name}のテストです。理由 \`${reason}\` の \`ThemeFetchError\` が発生し、メッセージに対処の方法を含むことを確認します。`)
    const { spec, options } = givenStepSync(`${name}が起きる取得元と置き場がある`, () => prepare())
    const error = await whenStep('テーマを取得する', async () => await failureOf(fetchTheme(spec, options)))
    thenStepSync('理由と対処の方法がある', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason })
      expect(error instanceof Error && error.message).toContain(advice)
    })
  })
})

function writeFileTheme(name: string, dependencies: Readonly<Record<string, string>>): string {
  const directory = temporaryRoot('base', name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name, version: '0.0.0', dependencies }), 'utf8')
  return directory
}

describe('fetchTheme（git の例外）', () => {
  it('package.json が存在しないリポジトリを取得した場合は、install で失敗する', async () => {
    await explains('`package.json` が存在しないリポジトリを取得する場合のテストです。理由 `install` の `ThemeFetchError` が発生し、メッセージに `has no package.json` を含むことを確認します。')
    const spec = givenStepSync('package.json の無いリポジトリの取得元がある', () => registerRepository('no-manifest', { 'README.md': 'x' }))
    const error = await whenStep('package.json の無いリポジトリを取得する', async () => await failureOf(fetchTheme(spec, optionsFor('no-manifest'))))
    thenStepSync('install の理由で失敗し、package.json が無い旨を案内している', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason: 'install' })
      expect(error instanceof Error && error.message).toMatch(/has no package\.json at its root \(fix: /u)
    })
  })

  it('取得中に無効な置き場が先に作成されていた場合は、削除して置き直す', async () => {
    await explains('取得の途中で、`stamp.json` が存在しない置き場が先に作成された場合のテストです。その置き場を削除して作り直し、`reused` が `false` になることを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('rename-conflict'))
    const target = themeStoreDirectory(options.storeRoot, OK_SPEC)
    const racingRunner: ThemeStoreRunner = async (command, commandArguments, runnerOptions) => {
      if (commandArguments.includes('fetch')) {
        // 取得の途中で、stamp の無い置き場が先に置かれた状態を作る。
        mkdirSync(target, { recursive: true })
        writeFileSync(path.join(target, 'leftover'), 'x', 'utf8')
      }
      return fakeProcess(command, commandArguments, runnerOptions)
    }
    const racing = givenStepSync('取得の途中で、stamp の無い置き場を先に作る runner がある', () => racingRunner)

    const result = await whenStep('取得の途中で無効な置き場が置かれる状況で取得する', async () => await fetchTheme(OK_SPEC, { ...options, runner: racing }))
    thenStepSync('無効な置き場が置き直され、一時ディレクトリが残らない', () => {
      expect(result).toMatchObject({ name: THEME_NAME, reused: false })
      expect(existsSync(path.join(target, 'leftover'))).toBe(false)
      expect(existsSync(path.join(target, 'package', 'node_modules', '.modules.yaml'))).toBe(true)
      expect(entries(path.dirname(target)).filter(entry => entry.includes('.tmp-'))).toEqual([])
    })
  })

  it('置き場の移動の時点で別の取得が有効な置き場を作成していた場合は、それを再利用する', async () => {
    await explains('`patch` の適用後に、別の取得が有効な置き場を作成し終えた場合のテストです。作成済みの置き場を再利用し、`reused` が `true` になることを確認します。')
    const options = givenStepSync('git の取得元と、空の置き場の根がある', () => optionsFor('rename-adopt'))
    const racingRunner: ThemeStoreRunner = async (command, commandArguments, runnerOptions) => {
      const result = await fakeProcess(command, commandArguments, runnerOptions)
      // patch の後（最後の子プロセスの後）に、別の取得が置き終える。
      if (isPatchCommand(commandArguments)) await fetchTheme(OK_SPEC, options)
      return result
    }
    const racing = givenStepSync('patch の後に、別の取得が有効な置き場を作り終える runner がある', () => racingRunner)
    const result = await whenStep('patch の後に別の取得が置き終える状況で取得する', async () => await fetchTheme(OK_SPEC, { ...options, runner: racing }))
    thenStepSync('作成済みの置き場が再利用された', () => {
      expect(result.reused).toBe(true)
    })
  })

  it('プラグイン本体の依存ルートに node_modules が存在しない場合も、警告を表示せずに取得できる', async () => {
    await explains('プラグイン本体の依存ルートに `node_modules` が存在しない場合のテストです。例外が発生せず、警告も表示されないことを確認します。')
    const warnings: string[] = []
    const noNodeModules = temporaryRoot('deps-without-node-modules')
    givenStepSync('node_modules の無い依存ルートがある', () => {
      mkdirSync(noNodeModules, { recursive: true })
    })
    await whenStep('node_modules の無い依存ルートでテーマを取得する', async () => {
      await fetchTheme(OK_SPEC, { ...optionsFor('base-missing'), dependencyRoot: noNodeModules, warn: collect(warnings) })
    })
    thenStepSync('警告が無い', () => {
      expect(warnings).toEqual([])
    })
  })

  it('プラグイン本体の依存ルートの scope が通常のファイルの場合も、取得できる', async () => {
    await explains('プラグイン本体の依存ルートで、`@broken` の scope がディレクトリではなくファイルになっている場合のテストです。例外が発生せず、警告も表示されないことを確認します。')
    const dependencyRoot = temporaryRoot('deps-broken-scope')
    givenStepSync('scope がファイルになっている依存ルートがある', () => {
      mkdirSync(path.join(dependencyRoot, 'node_modules'), { recursive: true })
      writeFileSync(path.join(dependencyRoot, 'node_modules', '@broken'), 'file', 'utf8')
    })
    const warnings: string[] = []
    await whenStep('scope がファイルの依存ルートでテーマを取得する', async () => {
      await fetchTheme(OK_SPEC, { ...optionsFor('scope-broken'), dependencyRoot, warn: collect(warnings) })
    })
    thenStepSync('警告が無い', () => {
      expect(warnings).toEqual([])
    })
  })
})

describe('fetchTheme（file）', () => {
  it('file 指定の場合は、baseDirectory を基準に実体を指し、install と stamp.json の書き込みを行わない', async () => {
    await explains('`kind: \'file\'` でテーマの相対パスを指定する場合のテストです。`baseDirectory` を基準にした実体の場所を返し、子プロセスの起動と置き場の作成は行わないことを確認します。')
    givenStepSync('依存の無いテーマのディレクトリがある', () => {
      writeFileTheme('file-theme', {})
    })
    const counting = countingRunner()
    const options = optionsFor('file', { runner: counting.runner })
    const result = await whenStep('相対パスの file 指定でテーマを取得する', async () => await fetchTheme({ kind: 'file', path: './file-theme' }, { ...options, baseDirectory: temporaryRoot('base') }))

    thenStepSync('実体の場所と、子プロセス・置き場が作られない', () => {
      expect(result).toEqual({ name: 'file-theme', directory: temporaryRoot('base', 'file-theme'), reused: false })
      expect(counting.calls).toEqual([])
      expect(entries(options.storeRoot)).toEqual([])
    })
  })

  it('依存を宣言しているのに node_modules が存在しない場合は、install の案内で失敗する', async () => {
    await explains('`dependencies` を宣言しているのに、`node_modules` が存在しないテーマのテストです。理由 `install` の `ThemeFetchError` が発生し、メッセージに `fix: run install there` を含むことを確認します。')
    givenStepSync('依存を宣言し node_modules の無いテーマがある', () => {
      writeFileTheme('needs-install', { 'pecotv-test-theme-dep': '1.0.0' })
    })
    const error = await whenStep('node_modules の無いテーマを file 指定で取得する', async () => await failureOf(fetchTheme({ kind: 'file', path: './needs-install' }, { ...optionsFor('file-missing'), baseDirectory: temporaryRoot('base') })))

    thenStepSync('install の理由で失敗し、その場で install する手順を案内している', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason: 'install' })
      expect(error instanceof Error && error.message).toContain('fix: run install there')
    })
  })

  it('依存を宣言していて node_modules も存在する場合は、そのまま使用できる', async () => {
    await explains('`dependencies` を宣言していて、`node_modules` も存在するテーマのテストです。例外が発生せず、指定したディレクトリを返すことを確認します。')
    const directory = givenStepSync('依存を宣言し node_modules もあるテーマがある', () => {
      const themeDirectory = writeFileTheme('installed', { 'pecotv-test-theme-dep': '1.0.0' })
      mkdirSync(path.join(themeDirectory, 'node_modules'))
      return themeDirectory
    })
    const result = await whenStep('導入済みのテーマを絶対パスの file 指定で取得する', async () => await fetchTheme({ kind: 'file', path: path.join(directory) }, { ...optionsFor('file-installed'), baseDirectory: temporaryRoot('base') }))
    thenStepSync('指定したディレクトリが返る', () => {
      expect(result.directory).toBe(directory)
    })
  })

  it('package.json が JSON として解析できない場合は、name が存在しないものとして失敗する', async () => {
    await explains('`package.json` が JSON として解析できない場合のテストです。理由 `unknown` の `ThemeFetchError` が発生し、メッセージに `package.json has no name` を含むことを確認します。')
    givenStepSync('不正な package.json を持つテーマがある', () => {
      mkdirSync(temporaryRoot('base', 'broken-json'), { recursive: true })
      writeFileSync(temporaryRoot('base', 'broken-json', 'package.json'), '{ not json', 'utf8')
    })
    const error = await whenStep('不正な package.json のテーマを取得する', async () => await failureOf(fetchTheme({ kind: 'file', path: './broken-json' }, { ...optionsFor('file-json'), baseDirectory: temporaryRoot('base') })))
    thenStepSync('unknown の理由で失敗し、name が無い旨を案内している', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError', reason: 'unknown' })
      expect(error instanceof Error && error.message).toContain('package.json has no name')
    })
  })

  it('name が存在しない package.json の場合は、失敗する', async () => {
    await explains('`name` を含まない `package.json` のテストです。理由 `unknown` の `ThemeFetchError` が発生することを確認します。')
    givenStepSync('name の無い package.json を持つテーマがある', () => {
      mkdirSync(temporaryRoot('base', 'nameless'), { recursive: true })
      writeFileSync(temporaryRoot('base', 'nameless', 'package.json'), '{}', 'utf8')
    })
    const error = await whenStep('name の無いテーマを取得する', async () => await failureOf(fetchTheme({ kind: 'file', path: './nameless' }, { ...optionsFor('file-nameless'), baseDirectory: temporaryRoot('base') })))
    thenStepSync('unknown の理由で失敗している', () => {
      expect(error).toMatchObject({ reason: 'unknown' })
    })
  })

  it('package.json が存在しない場合は、失敗する', async () => {
    await explains('テーマのディレクトリに `package.json` が存在しない場合のテストです。`ThemeFetchError` が発生し、対処の方法を案内することを確認します。')
    givenStepSync('package.json の無い空のテーマがある', () => {
      mkdirSync(temporaryRoot('base', 'empty'), { recursive: true })
    })
    const error = await whenStep('package.json の無いテーマを取得する', async () => await failureOf(fetchTheme({ kind: 'file', path: './empty' }, { ...optionsFor('file-empty'), baseDirectory: temporaryRoot('base') })))
    thenStepSync('ThemeFetchError で失敗し、テーマのディレクトリの指定を案内している', () => {
      expect(error).toMatchObject({ name: 'ThemeFetchError' })
      expect(error instanceof Error && error.message).toContain('(fix: specify a theme directory that has a package.json')
    })
  })
})
