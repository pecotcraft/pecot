/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
// PATH に置く実行ファイルのテストダブル（gh・nx など）の補助。外部コマンドはこれで差し替える。
//
// 使い方は次のとおり。
// - makeTemporaryDirectory() で bin を作る。
// - installFakeGh(bin, { token }) は、gh auth token が token を出すテストダブルを置く。token を省くと exit 1 になる。
// - installFakeNx(bin, { stdout, stderr, exitCode }) は、指定した出力と終了コードで終わる nx を置く。
// - installFakeExecutable(bin, name, body) は、任意の sh の本体を持つ実行ファイルを置く。
// - installFakeResponses(bin, name, responses) は、決めた引数にだけ応答する実行ファイルを置く。ほかの引数の呼び出しは終了コード 97 になる。
// - unexpectedFakeCalls(bin, name) は、installFakeResponses の応答に無かった呼び出しを返す。製品がエラーを読み捨てても、テストが気付くために使う。
// - prependToPath(bin) は、process.env.PATH の先頭に bin を足す。
// - 元へ戻すのは、useIsolatedEnvironment の afterEach。
// - readFakeCalls(bin, name) は、呼ばれた引数の列を返す。1 呼び出しが 1 要素になる。
// - readFakeTokens(bin, name) は、呼ばれたときの GH_TOKEN を、readFakeCalls と同じ順で返す。
// 呼び出しは bin/name.calls に、1 行ずつ JSON の配列で記録される。GH_TOKEN は bin/name.tokens に、1 行ずつ記録される。
import { chmodSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { stepSync } from './step.js'

export function shellQuote(value: string): string {
  return `'${value.replaceAll('\'', String.raw`'\''`)}'`
}

/**
bin/<name> に sh の実行ファイルを置く。呼び出しの引数は bin/<name>.calls に JSON 配列で、GH_TOKEN は bin/<name>.tokens に、1 行ずつ追記する
*/
export function installFakeExecutable(bin: string, name: string, body: string): string {
  // テストの共通の操作なので、関数の中に step を持つ。name は gh・nx などの固定の名前で、実行ごとに変わらない
  return stepSync(`${name} のテストダブルを置く`, () => {
    const callsFile = path.join(bin, `${name}.calls`)
    // 引数の JSON 化は sh だけで行う。末尾の改行が消えないよう、`.` を足して変換してから外す
    const escape = String.raw`sed -e ':a' -e '$!{' -e 'N' -e 'ba' -e '}' -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\n/\\n/g'`
    const record = `( PATH="$PATH:/usr/bin:/bin"; printf '['; first=1; for a in "$@"; do e=$(printf '%s.' "$a" | ${escape}); if [ $first = 1 ]; then first=0; else printf ','; fi; printf '"%s"' "\${e%.}"; done; printf ']\\n' ) >> ${shellQuote(callsFile)}\nprintf '%s\\n' "$GH_TOKEN" >> ${shellQuote(path.join(bin, `${name}.tokens`))}\n`
    const target = path.join(bin, name)
    writeFileSync(target, `#!/bin/sh\n${record}${body}`)
    chmodSync(target, 0o755)
    return target
  })
}

/**
pattern は、引数を空白でつないだ文字列と比べる sh の case のパターン。文字列そのものと比べるときは shellQuote で囲む。body は応答の sh の本体で、終了コードを決めなければ 0 になる
*/
export interface FakeResponse {
  readonly pattern: string
  readonly body: string
}

// git diff --exit-code や grep の「差分あり」「一致なし」の 1 と区別する
const UNEXPECTED_CALL = 97

function unexpectedFile(bin: string, name: string): string {
  return path.join(bin, `${name}.unexpected`)
}

export function installFakeResponses(bin: string, name: string, responses: readonly FakeResponse[]): string {
  return installFakeExecutable(bin, name, [
    'case "$*" in',
    ...responses.map(({ pattern, body }) => `${pattern})\n${body}\nexit 0 ;;`),
    'esac',
    String.raw`printf '%s\n' "$*" >> ${shellQuote(unexpectedFile(bin, name))}`,
    `echo "${name} のテストダブルに無い呼び出しです: $*" >&2`,
    `exit ${String(UNEXPECTED_CALL)}`,
    '',
  ].join('\n'))
}

export function unexpectedFakeCalls(bin: string, name: string): readonly string[] {
  const file = unexpectedFile(bin, name)
  return existsSync(file) ? readFileSync(file, 'utf8').split('\n').slice(0, -1) : []
}

/**
git の -z の出力のように、値ごとに NUL を付けて出力する sh の文
*/
export function printNul(values: readonly string[]): string {
  return values.length === 0 ? ':' : String.raw`printf '%s\0' ${values.map(value => shellQuote(value)).join(' ')}`
}

export function installFakeGh(bin: string, options: { readonly token?: string } = {}): string {
  const { token } = options
  const body = token === undefined
    ? 'exit 1\n'
    : `if [ "$1" = auth ] && [ "$2" = token ]; then printf '%s\\n' ${shellQuote(token)}; exit 0; fi\nexit 1\n`
  return installFakeExecutable(bin, 'gh', body)
}

export function installFakeNx(bin: string, options: { readonly stdout?: string, readonly stderr?: string, readonly exitCode?: number } = {}): string {
  const { stdout = '', stderr = '', exitCode = 0 } = options
  const body = `printf '%s' ${shellQuote(stdout)}\nprintf '%s' ${shellQuote(stderr)} >&2\nexit ${String(exitCode)}\n`
  return installFakeExecutable(bin, 'nx', body)
}

export function prependToPath(bin: string): void {
  process.env['PATH'] = `${bin}${path.delimiter}${process.env['PATH'] ?? ''}`
}

export function readFakeCalls(bin: string, name: string): readonly (readonly string[])[] {
  const callsFile = path.join(bin, `${name}.calls`)
  const lines = existsSync(callsFile) ? readFileSync(callsFile, 'utf8').split('\n') : []
  // eslint-disable-next-line no-restricted-syntax -- 自分で書いた文字列配列の JSON。直後に使うだけ
  return lines.filter(line => line !== '').map(line => JSON.parse(line) as readonly string[])
}

export function readFakeTokens(bin: string, name: string): readonly string[] {
  const tokensFile = path.join(bin, `${name}.tokens`)
  return existsSync(tokensFile) ? readFileSync(tokensFile, 'utf8').split('\n').slice(0, -1) : []
}
