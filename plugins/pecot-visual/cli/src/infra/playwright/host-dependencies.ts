// Chromium の起動に要る OS の共有ライブラリの不足の検出と、利用者が実行するコマンドの案内 (#1217、#1538)。
//
// `playwright install` は、libatk / libpango などの OS のライブラリをインストールしない。
// インストールには管理者の権限が要るので、ツールは実行せず、コマンドだけを示す。
// `playwright install-deps` はフォントと headed 用の X サーバも入れ、フォントは描画を変える。
// そのため、install-deps には不足するパッケージの割り出し (--dry-run) だけを任せる。

import type { SpawnResult } from '../../domain/_shared/spawn-result.js'
import { spawnPromise } from '../_shared/process.js'
import { resolvePlaywrightCli } from './chromium.js'

/**
割り出し (--dry-run) の上限時間 (ms)。
*/
const DRY_RUN_TIMEOUT_MS = 60_000

/**
共有ライブラリではないため案内しないパッケージ (headed 用の X サーバ)。
*/
const EXCLUDED_PACKAGES = new Set(['xvfb', 'xserver-common', 'xauth', 'x11-xkb-utils'])

/**
起動前の依存チェック (Playwright が枠付きで出す) で、ライブラリ名が `libxxx.so.N` で並ぶ形か。
*/
function isSharedLibraryName(line: string): boolean {
  return !/\s/.test(line) && /\.so(?:\.|$)/.test(line)
}

/**
Chromium の起動失敗メッセージから、読み込めなかった共有ライブラリ名を取り出す。

形式は 2 つある。
1 つは、実行ファイルが落ちたときの `error while loading shared libraries: <名前>:`。
もう 1 つは、Playwright が起動前にチェックして投げる枠付きの `Missing libraries:` 以下の `<名前>` の列。
*/
export function missingSharedLibraries(message: string): string[] {
  const libraries = new Set<string>()
  for (const match of message.matchAll(/error while loading shared libraries: ([^:\s]+)/g)) {
    const library = match[1]
    if (library !== undefined) libraries.add(library)
  }
  const lines = message.split('\n').map(line => line.replaceAll('║', '').trim())
  const start = lines.indexOf('Missing libraries:')
  if (start !== -1) {
    const followingLines = lines.slice(start + 1)
    for (const line of followingLines) {
      if (!isSharedLibraryName(line)) break
      libraries.add(line)
    }
  }
  return [...libraries]
}

/**
起動失敗が OS のライブラリ不足によるものか。

ライブラリ名を取り出せなくても、Playwright の起動前チェックが出す `Host system is missing dependencies` は、
ライブラリ不足を指す。
パッケージ名の案内だけで、ライブラリ名の列を含まない形がある。
*/
export function isMissingHostDependencies(message: string): boolean {
  return missingSharedLibraries(message).length > 0 || message.includes('Host system is missing dependencies')
}

/**
`playwright install-deps --dry-run chromium` の出力から、入れるべきパッケージを取り出す。

出力は「Missing system dependencies (N):」の見出しに続けて 1 行 1 パッケージを字下げして
並べる形。フォントと X サーバは除く (冒頭のコメントを参照)。
*/
export function hostPackagesFromDryRun(output: string): string[] {
  const lines = output.split('\n')
  const start = lines.findIndex(line => line.startsWith('Missing system dependencies'))
  if (start === -1) return []
  const packages: string[] = []
  const followingLines = lines.slice(start + 1)
  for (const line of followingLines) {
    const name = line.trim()
    if (name === '' || !/^\s+\S+$/.test(line)) break
    if (name.startsWith('fonts-') || name.startsWith('xfonts-') || EXCLUDED_PACKAGES.has(name)) continue
    packages.push(name)
  }
  return packages
}

/**
利用者に示すインストールのコマンド。root の利用者には sudo を付けない。
*/
function aptInstallCommand(packages: readonly string[], isRoot: boolean): string {
  const sudo = isRoot ? '' : 'sudo '
  return `${sudo}apt-get update && ${sudo}apt-get install -y --no-install-recommends ${packages.join(' ')}`
}

export interface HostDependencies {
  /**
  root で動いているか。root なら、案内するコマンドの sudo を省く。
  */
  readonly isRoot: boolean
  readonly nodePath: string
  readonly playwrightCli: () => string
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- signal は mutable 型
  readonly run: (command: string, commandArguments: readonly string[], signal?: AbortSignal) => Promise<SpawnResult>
}

export function hostDependenciesDefaultDependencies(): HostDependencies {
  return {
    isRoot: process.getuid?.() === 0,
    nodePath: process.execPath,
    playwrightCli: resolvePlaywrightCli,
    run: async (command, commandArguments, signal) => await spawnPromise(command, commandArguments, { timeoutMs: DRY_RUN_TIMEOUT_MS, signal }),
  }
}

/**
不足するパッケージの名前。割り出せなければ空。何もインストールしない。
@public bin/chromium-preflight.mjs が dist から読む
*/
export async function missingHostPackages(
  dependencies: Readonly<HostDependencies>,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- signal は mutable 型
  signal?: AbortSignal,
): Promise<string[]> {
  const result = await dependencies.run(dependencies.nodePath, [dependencies.playwrightCli(), 'install-deps', '--dry-run', 'chromium'], signal)
  return hostPackagesFromDryRun(result.stdout)
}

/**
起動失敗のメッセージから、不足するライブラリと、利用者が実行するコマンドの案内を作る。
*/
export async function hostDependenciesGuide(
  message: string,
  dependencies: Readonly<HostDependencies>,
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- signal は mutable 型
  signal?: AbortSignal,
): Promise<string> {
  const libraries = missingSharedLibraries(message)
  const libraryList = libraries.length > 0 ? ` (${libraries.join(', ')})` : ''
  const packages = await missingHostPackages(dependencies, signal)
  const command = packages.length > 0
    ? aptInstallCommand(packages, dependencies.isRoot)
    : `"${dependencies.nodePath}" "${dependencies.playwrightCli()}" install-deps chromium`
  return `OS libraries required to launch Chromium are missing${libraryList}`
    + `; installing them needs administrator rights, so ask the user to run this command, then run again: ${command}`
}
