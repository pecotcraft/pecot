// 全ツールが共有する outputSchema の項目・出力捕捉・エラー整形・実行時ガード。
// ハンドラは inputSchema と同じ z.object で引数を parse し直して型を得る (`as` を使わないため)。

import path from 'node:path'
import type { Writable } from 'node:stream'

import { z } from 'zod'
import type { SpawnResult } from '../../domain/_shared/spawn-result.js'
import { SoftwareUnavailableError } from '../../domain/_shared/software-unavailable.js'
import { areRuntimeDependenciesInstalled, runtimeDependencyRoot } from '../../infra/_shared/dependency-root.js'
import { resolvePluginRoot } from '../../infra/_shared/plugin-root.js'
import { installRuntimeDependencies, runtimeInstallStamp, RUNTIME_MANIFEST_DIRECTORY } from '../../infra/_shared/runtime-install.js'
import { browsersRoot, installChromium } from '../../infra/playwright/chromium.js'
import {
  hostDependenciesDefaultDependencies,
  hostDependenciesGuide,
  isMissingHostDependencies,
  type HostDependencies,
} from '../../infra/playwright/host-dependencies.js'
import { launchChromium, launchHeadless, type BrowserChannel } from '../../infra/playwright/launch.js'
import type { CallToolResult } from '@modelcontextprotocol/server'

import { createOutputCapture, joinCapturedText, toCallToolResult, type FailedToolResult, type ToolResult } from '../result.js'
import { warningsOf } from '../warnings.js'
import { toPosixPath } from '../windows-path.js'

/**
パス型パラメータの description 末尾に足す 1 文 (直前の文は句点で閉じてから連結する)。

Windows の MCP クライアントから WSL2 経由で起動すると、
クライアントが渡すパスは Windows 形式になる。受理する形を description に書かないと、
エージェントは「絶対パス」の指示から POSIX パスだけを組み立てようとして詰まる。
変換の実装は src/mcp/windows-path.ts。
*/
export const WINDOWS_PATH_NOTE
  = String.raw`Windows-style paths (C:\... / \\wsl.localhost\<distro>\...) are accepted and `
    + 'converted to an absolute path under /mnt/<drive>/ or inside WSL.'

/**
パス引数を拒んだときの項目 (parsePathArguments が作る)。パス引数を持つツールに混ぜる。
*/
export const PATH_REJECTION_OUTPUT_SHAPE = {
  invalidPaths: z.array(z.string()).optional().describe(
    'Rejected path arguments as <parameter>=<value> (failure only, kind invalid-path)',
  ),
  convertedPaths: z.record(z.string(), z.strictObject({
    from: z.string().describe('Value that was passed'),
    to: z.string().describe('Path it was converted to'),
  })).optional().describe(
    'Windows-style path arguments converted before the rejection, keyed by parameter name '
    + '(failure only, kind invalid-path; omitted when nothing was converted)',
  ),
}

/**
実行時依存かブラウザを準備できずに止めたときの項目 (softwareFailure が作る)。
*/
export const MISSING_RUNTIME_OUTPUT_SHAPE = {
  expectedAt: z.string().optional().describe(
    'Where the missing runtime dependencies or Playwright Chromium are expected '
    + '(failure only, kind runtime-install-failed / chromium-install-failed / chromium-host-deps-missing)',
  ),
}

/**
文面の違反で生成を止めたときの項目。drawio_create と evidence_create に混ぜる。
*/
export const TEXT_VIOLATION_OUTPUT_SHAPE = {
  violations: z.array(z.strictObject({
    item: z.string().describe('Where the text is'),
    ruleId: z.string().describe('ID of the violated rule'),
    message: z.string().describe('What is wrong'),
    text: z.string().describe('The checked text'),
  })).optional().describe('Text rule violations (failure only, kind text-violation)'),
}

/**
複数のツールが使う項目の組の説明に、そのツールでいつ入るか (例: `success only`) を足す。
*/
// zod のスキーマは readonly の型を持たない。
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
export function withPresence(shape: Readonly<Record<string, z.ZodType>>, presence: string): Record<string, z.ZodType> {
  return Object.fromEntries(Object.entries(shape).map(
    ([key, schema]) => [key, schema.describe(`${schema.description ?? ''} (${presence})`)],
  ))
}

/**
複数のツールが使う項目の組を、そのツールでは省略可にする (例: 失敗のときだけ入る)。
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
export function optionalFields(shape: Readonly<Record<string, z.ZodType>>): Record<string, z.ZodType> {
  return Object.fromEntries(Object.entries(shape).map(([key, schema]) => [key, schema.optional()]))
}

/**
ツールの項目と失敗の項目の組を、宣言に無い項目を拒む object にする。共通の 4 項目と anyOf は result.ts の toolOutputSchema が足す。
*/
// eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types
export function toolOutputFields(...shapes: readonly Readonly<z.ZodRawShape>[]): z.ZodObject {
  const merged: z.ZodRawShape = {}
  for (const shape of shapes) Object.assign(merged, shape)
  return z.strictObject(merged)
}

/**
捕捉した stdout / stderr の文字列。warnings を省くと stderr から取る。
*/
export interface CapturedText {
  readonly stdout: string
  readonly stderr: string
  readonly warnings?: readonly string[]
}

function stringArrayOf(value: unknown): readonly string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : []
}

/**
捕捉した出力を ToolResult の data へ移す。warning の文は warnings へ (既にある文と重ねて重複を除く)、
失敗のときは出力の全体を log へ入れる。
*/
export function withCapturedOutput<Result extends ToolResult>(result: Result, captured: Readonly<CapturedText>): Result {
  const existing = stringArrayOf(result.data['warnings'])
  const warnings = [...new Set([...existing, ...(captured.warnings ?? warningsOf(captured.stderr))])]
  const { log: installLog } = result.data
  const log = result.ok ? '' : joinCapturedText([typeof installLog === 'string' ? installLog : '', captured.stdout, captured.stderr])
  return {
    ...result,
    data: {
      ...result.data,
      ...((warnings.length > 0 || 'warnings' in result.data) && { warnings }),
      ...(log !== '' && { log }),
    },
  }
}

export interface CommandOutput {
  /**
  既存コマンドの deps.stdout / deps.stderr にそのまま渡す。
  */
  readonly stdout: Writable
  readonly stderr: Writable
  /**
  捕捉した出力を withCapturedOutput で result の data へ移し、CallToolResult にする。
  */
  finish(result: Readonly<ToolResult>): CallToolResult
  /**
  捕捉した stderr の warning の文。finish が warnings へ入れる配列と同じ。message の件数を作るときに使う。
  */
  warnings(): string[]
}

/**
MCP サーバの process.stdout は JSON-RPC 専有なので、コマンドの出力は必ずここへ逃がす。
*/
export function captureCommandOutput(): CommandOutput {
  const stdout = createOutputCapture()
  const stderr = createOutputCapture()
  return {
    stdout: stdout.stream,
    stderr: stderr.stream,
    finish: result => toCallToolResult(withCapturedOutput(result, { stdout: stdout.text(), stderr: stderr.text(), warnings: stderr.warnings() })),
    warnings: () => stderr.warnings(),
  }
}

/**
子プロセスの出力を result の data へ移す。warning は切り詰める前の stderr の全体から取る。
*/
export function withSpawnOutput<Result extends ToolResult>(result: Result, spawned: Readonly<SpawnResult>): Result {
  return withCapturedOutput(result, { stdout: spawned.stdout, stderr: spawned.stderr })
}

/**
ツールの失敗の detail に載せる 1 行の理由。
*/
export function formatError(error: unknown): string {
  /* c8 ignore next -- 非 Error 例外は本実装範囲では未発生、false 分岐は防御網のみ */
  return error instanceof Error ? error.message : String(error)
}

/**
文面の違反で生成を止めたときの直し方。drawio_create と evidence_create で同じ文言にする。
*/
export function textViolationMessage(count: number): string {
  return `${count.toString()} text violations; fix the text without loosening the rules, then run again`
}

/**
失敗の detail。文面の違反なら、違反の一覧に直し方の 1 行を足す。
*/
export function failureDetailOf(error: unknown, data: Readonly<Record<string, unknown>>): string {
  const violationCount = violationCountOf(data)
  const detail = formatError(error)
  return violationCount === undefined ? detail : `${detail}\n${textViolationMessage(violationCount)}`
}

/**
errorData の data から、文面の違反の件数を取る。違反を持たない失敗は undefined。
*/
export function violationCountOf(data: Readonly<Record<string, unknown>>): number | undefined {
  const violations = data['violations']
  return Array.isArray(violations) ? violations.length : undefined
}

/**
準備の処理が呼び出し元から受け取るもの。ツールの call と context をそのまま渡す。
*/
export interface PreparationContext {
  readonly signal?: AbortSignal | undefined
  /**
  インストールしているソフトウェアを、進捗の通知で利用者に知らせる。
  */
  readonly reportProgress?: ((message: string) => void) | undefined
}

/**
SoftwareUnavailableError を失敗の ToolResult に写す。ほかの例外は undefined。
*/
export function softwareFailure(error: unknown): FailedToolResult | undefined {
  if (!(error instanceof SoftwareUnavailableError)) return undefined
  const result: FailedToolResult = {
    ok: false,
    kind: error.kind,
    detail: error.message,
    data: { event: error.event, expectedAt: error.expectedAt },
  }
  return error.output === undefined ? result : withSpawnOutput(result, error.output)
}

/**
TLS の鎖の検証で失敗したと判断する出力の目印。

前半は node が TLS エラーに付ける OpenSSL の検証コード (npm はこれを err.code として出す)。
`UNABLE_TO_GET_ISSUER_CERT` は部分一致なので `UNABLE_TO_GET_ISSUER_CERT_LOCALLY` も拾う。
後半は playwright の取得が出す OpenSSL の文言 (コードではなく message に出る)。

`CERT` だけのような広い一致は使わない。取得先 URL やパスに文字列として現れるだけで
誤って誘導が付き、無関係な失敗の原因を TLS に見せてしまう。
*/
const TLS_FAILURE_MARKERS: readonly string[] = [
  'unable_to_get_issuer_cert',
  'unable_to_verify_leaf_signature',
  'self_signed_cert_in_chain',
  'depth_zero_self_signed_cert',
  'cert_has_expired',
  'unable to verify the first certificate',
  'unable to get local issuer certificate',
  'self signed certificate in certificate chain',
  'self-signed certificate in certificate chain',
]

/**
TLS 証明書の検証失敗に添える、利用者向けの誘導。
SSL を中継するプロキシの配下では、そのプロキシの CA が必要になる。
pecot は証明書を同梱しないので、利用者が NODE_EXTRA_CA_CERTS で渡す。
*/
const TLS_CERT_HINT
  = '; TLS certificate verification failed. Behind a proxy that intercepts SSL, '
    + 'set NODE_EXTRA_CA_CERTS to the path of a PEM file that contains the proxy\'s CA. '
    + 'If it is already set, check that the PEM contains the proxy\'s CA'

function tlsCertificateHint(result: Readonly<SpawnResult>): string {
  const output = `${result.stdout}\n${result.stderr}`.toLowerCase()
  return TLS_FAILURE_MARKERS.some(marker => output.includes(marker)) ? TLS_CERT_HINT : ''
}

/**
インストールのコマンドの種類ごとの、失敗の文に入れる語。
*/
interface InstallCommand {
  readonly name: string
  /**
  通信の失敗のときに確認する設定。
  */
  readonly networkHint: string
}

const NETWORK_HINT = 'check network reachability and the proxy settings (HTTPS_PROXY / HTTP_PROXY)'
const NPM_INSTALL: InstallCommand = { name: 'npm install', networkHint: `${NETWORK_HINT}, then run again` }
const CHROMIUM_DOWNLOAD: InstallCommand = {
  name: 'the Chromium download command (playwright install)',
  networkHint: `${NETWORK_HINT} and PLAYWRIGHT_DOWNLOAD_HOST, then run again; installing Google Chrome or Microsoft Edge also works`,
}

/**
インストールの失敗の理由と対処の方法。

SpawnResult.exitCode は、起動失敗 (ENOENT) とシグナル終了でも null になる。
`exit null` という無意味な文言を出さないよう、原因ごとに分岐する。
*/
function installFailureDetail(command: Readonly<InstallCommand>, result: Readonly<SpawnResult>): string {
  if (result.timedOut) return `${command.name} timed out; ${command.networkHint}`
  if (result.exitCode === null) {
    return result.signal === null
      ? `could not start ${command.name}: ${result.stderr.trim()}`
      : `${command.name} was interrupted by ${result.signal}; run again`
  }
  return `${command.name} exited with ${String(result.exitCode)} (see log for the output); ${command.networkHint}${tlsCertificateHint(result)}`
}

/**
ブラウザの起動とダウンロードを扱う依存。
ダウンロードは 100MB を超えるため、テストからは差し替えられる形にする。
*/
export interface ChromiumDependencies {
  /**
  channel を省くと、Playwright の headless shell を起動する。
  */
  readonly launch: (channel?: BrowserChannel) => Promise<{ close: () => Promise<void> }>
  readonly browsersRoot: () => string | undefined
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変。EventTarget で addEventListener を呼ぶため readonly 化できない
  readonly install: (signal?: AbortSignal) => Promise<SpawnResult>
  readonly host: HostDependencies
}

export function chromiumDefaultDependencies(): ChromiumDependencies {
  return { launch: launchHeadless, browsersRoot, install: installChromium, host: hostDependenciesDefaultDependencies() }
}

/**
ブラウザを起動して閉じる。起動できなければ、その失敗のメッセージを返す。
*/
async function launchFailure(dependencies: Readonly<ChromiumDependencies>): Promise<string | undefined> {
  try {
    const browser = await launchChromium(dependencies.launch)
    await browser.close()
    return undefined
  }
  catch (error: unknown) {
    return formatError(error)
  }
}

function isExecutableMissing(message: string | undefined): boolean {
  return message?.includes('Executable doesn\'t exist') === true
}

/**
ブラウザで描画できる状態にする。準備できなければ SoftwareUnavailableError を投げる。

Chrome・Edge・Playwright の headless shell のどれかを起動できれば、何もしない。
どれも無ければ headless shell をダウンロードする。
OS のライブラリの不足は、利用者の権限が要るため、実行するコマンドを案内する。
ほかの起動の失敗は止めない。描画の処理が、同じ原因を自分の失敗として返す。
*/
export async function ensureChromium(
  label: string,
  dependencies: Readonly<ChromiumDependencies>,
  context: Readonly<PreparationContext> = {},
): Promise<void> {
  const { signal } = context
  let failure = await launchFailure(dependencies)
  const expectedAt = dependencies.browsersRoot() ?? 'the default Playwright browsers directory'

  if (isExecutableMissing(failure)) {
    context.reportProgress?.('downloading Chromium')
    const result = await dependencies.install(signal)
    context.reportProgress?.('running')
    if (result.exitCode === 0) failure = await launchFailure(dependencies)
    if (isExecutableMissing(failure)) {
      const reason = result.exitCode === 0 ? `the download command succeeded, but Chromium is not in ${expectedAt}` : installFailureDetail(CHROMIUM_DOWNLOAD, result)
      throw new SoftwareUnavailableError(
        `cannot run ${label}: downloading Chromium failed: ${reason}`,
        'chromium-install-failed',
        'chromium.unavailable',
        expectedAt,
        result,
      )
    }
  }

  if (failure !== undefined && isMissingHostDependencies(failure)) {
    throw new SoftwareUnavailableError(
      `cannot run ${label}: ${await hostDependenciesGuide(failure, dependencies.host, signal)}`,
      'chromium-host-deps-missing',
      'chromium.unavailable',
      expectedAt,
    )
  }
}

/**
実行時依存 (@slidev/cli / dom-to-pptx / @slidev/parser 等) の取得状態を扱う依存。
*/
export interface RuntimeDependencies {
  readonly isInstalled: () => boolean
  /**
  取得先 (永続層) の場所。表示用で、決められないときは undefined。
  */
  readonly root: () => string | undefined
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- AbortSignal は可変。EventTarget で addEventListener を呼ぶため readonly 化できない
  readonly install: (signal?: AbortSignal) => Promise<SpawnResult>
}

export function runtimeDefaultDependencies(): RuntimeDependencies {
  const manifestPath = path.join(resolvePluginRoot(), RUNTIME_MANIFEST_DIRECTORY, 'package.json')
  return {
    // 永続層は版を持たない固定パスなので、解決の可否だけでなく、install 対象の内容から導く
    // stamp も照らし合わせる (前の版で取得したツリーを、取得済みと誤判定させない)。
    // manifest が読めないか @slidev/cli の宣言を欠くと、stamp が throw する。未取得として install へ進め、失敗を応答に載せる。
    isInstalled: () => {
      let stamp: string
      try {
        stamp = runtimeInstallStamp(manifestPath)
      }
      catch {
        return false
      }
      return areRuntimeDependenciesInstalled(stamp)
    },
    root: runtimeDependencyRoot,
    install: signal => installRuntimeDependencies({ manifestPath, signal }),
  }
}

/**
実行時依存を使える状態にする。準備できなければ SoftwareUnavailableError を投げる。

slide_create / slide_convert / slide_sync / slide_dev が、入力と Slidev のプロジェクトを確かめた後に呼ぶ。
プラグインとして導入した場合、実行時依存は同梱されているため、何もしない。
*/
export async function ensureRuntimeDependencies(
  label: string,
  dependencies: Readonly<RuntimeDependencies>,
  context: Readonly<PreparationContext> = {},
): Promise<void> {
  if (dependencies.isInstalled()) return

  context.reportProgress?.('installing runtime dependencies (@slidev/cli, dom-to-pptx, etc.; about 680 MB)')
  const result = await dependencies.install(context.signal)
  context.reportProgress?.('running')
  // 成功を返しても、必要なパッケージを解決できるかを改めて確かめる。
  if (result.exitCode === 0 && dependencies.isInstalled()) return

  const expectedAt = dependencies.root() ?? '<data-dir>/mcp-dist'
  const reason = result.exitCode === 0
    ? `npm install succeeded, but the packages cannot be resolved from ${expectedAt}; delete that directory, then run again`
    : installFailureDetail(NPM_INSTALL, result)
  throw new SoftwareUnavailableError(
    `cannot run ${label}: installing the runtime dependencies failed: ${reason}`,
    'runtime-install-failed',
    'runtime-dependencies.unavailable',
    expectedAt,
    result,
  )
}

/**
`file:` 形式のテーマの指定の接頭辞。
*/
const FILE_THEME_PREFIX = 'file:'
const GIT_THEME_PREFIX = 'git+'

export type NormalizedThemeArgument = { readonly ok: true, readonly theme: string } | { readonly ok: false, readonly detail: string }

/**
テーマの指定のパスを、MCP サーバが読める絶対パスにそろえる。

サーバの cwd は利用者の cwd ではない。相対パスは基準を決められないため拒む。
Windows 形式のパスは、他のパス引数と同じく POSIX パスへ変換する。
subject は拒む文言の主語（どの形の指定かを示す）。
*/
function absoluteThemePath(filePath: string, subject: string, original: string): { readonly ok: true, readonly path: string } | { readonly ok: false, readonly detail: string } {
  const conversion = toPosixPath(filePath)
  if (conversion.kind === 'unsupported') {
    return { ok: false, detail: `cannot resolve ${subject} path: ${conversion.reason}` }
  }
  const resolved = conversion.kind === 'converted' ? conversion.path : filePath
  if (!path.isAbsolute(resolved)) {
    return {
      ok: false,
      detail: `${subject} must be an absolute path: ${original}`
        + ' (the MCP server working directory differs from the caller, so relative paths cannot be resolved)',
    }
  }
  return { ok: true, path: resolved }
}

/**
MCP の `theme` 引数を、MCP サーバが読める形にそろえる。
`file:` のパスは絶対パスにする。git の指定はそのまま返す。
allowPath を true にすると、`file:` でも `git+` でもない値を Slidev のプロジェクトかテーマ root のパスとして絶対パスにする（drawio_create）。
slide_create はパスを受けないため、その値はそのまま返し、後段の指定の解釈に任せる。
*/
export function normalizeThemeArgument(theme: string, options: Readonly<{ allowPath?: boolean }> = {}): NormalizedThemeArgument {
  if (theme.startsWith(FILE_THEME_PREFIX)) {
    const absolute = absoluteThemePath(theme.slice(FILE_THEME_PREFIX.length), 'theme file:', theme)
    return absolute.ok ? { ok: true, theme: `${FILE_THEME_PREFIX}${absolute.path}` } : absolute
  }
  if (options.allowPath !== true || theme.startsWith(GIT_THEME_PREFIX)) return { ok: true, theme }
  const absolute = absoluteThemePath(theme, 'theme', theme)
  return absolute.ok ? { ok: true, theme: absolute.path } : absolute
}
