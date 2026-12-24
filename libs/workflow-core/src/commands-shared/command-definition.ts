// MCP のツールの定義の型と defineTool()。ツールのファイルが import する。
// registry.ts が TOOLS を持つために各ツールのファイルを import するので、循環を避けて定義をここに分ける。ツールの入力に repo と directory を合成する。
import { z } from 'zod'

import { BaseError } from '../domain/errors.js'
import { directorySchema } from './directory-option.js'
import type { FailureKind } from './failure-kind.js'
import { COMMAND_VERBS } from './names.js'

/**
ツールが出力を書く先。MCP のサーバは結果の文字列に集め（collectIo）、actions/ は process の stdout・stderr に書く
*/
export interface CommandIo {
  readonly stdout: (text: string) => void
  readonly stderr: (text: string) => void
  /**
  MCP の要求の取り消し。MCP だけが渡す
  */
  readonly signal?: Readonly<AbortSignal>
  /**
  失敗の原因の名前を受け取る。MCP だけが渡す
  */
  readonly failureKind?: (kind: FailureKind) => void
  /**
  結果の行（created: など。改行を含まない）を受け取る。片付けの行は渡さない。MCP だけが渡す
  */
  readonly resultLine?: (line: string) => void
  /**
  成功の data の項目を受け取る。何度も渡されたら浅く重ねる（後の値が勝つ）。MCP だけが渡す
  */
  readonly data?: (fields: Readonly<Record<string, unknown>>) => void
  /**
  warning の文（`warning: ` の前置きを除き、続きの行の字下げは残したもの）を受け取る。MCP だけが渡す
  */
  readonly warning?: (text: string) => void
  /**
  失敗の文（`error: ` の前置きを除き、続きの行の字下げは残したもの）を受け取る。MCP だけが渡す
  */
  readonly error?: (text: string) => void
  /**
  子プロセスの生の出力を受け取る。MCP だけが渡す
  */
  readonly log?: (text: string) => void
  /**
  クライアントへの入力の要求（MCP の Multi Round-Trip Requests）の答えを読む。MCP だけが渡す
  */
  readonly inputs?: CommandInputs
  /**
  長い待ちを、作業ディレクトリと呼び出しの順番を手放して実行する。work の中では作業ディレクトリに頼らない。
  MCP のサーバは、クライアントが tasks に対応していれば、ここで task を返して待ちを続ける。MCP だけが渡す
  */
  readonly background?: <T>(work: () => Promise<T>) => Promise<T>
  /**
  background の待ちが task として返る（クライアントが MCP の tasks に対応している）。MCP だけが渡す
  */
  readonly supportsTasks?: boolean
}

/**
呼び直しで届いた、1 つの入力の要求への答え。url は elicitation の URL モードへの利用者の操作
*/
export type InputAnswer = { readonly kind: 'missing' } | { readonly kind: 'url', readonly action: 'accept' | 'decline' | 'cancel' }

/**
クライアントへの入力の要求の、宣言と答え。要求は InputRequired を投げて出す
*/
export interface CommandInputs {
  /**
  クライアントが elicitation の URL モードを宣言している
  */
  readonly supportsUrl: boolean
  /**
  呼び直しの inputResponses から key の答えを読む。1 回目の呼び出しでは missing
  */
  readonly answer: (key: string) => InputAnswer
  /**
  呼び直しで届いた、検証済みの requestState の中身。1 回目は undefined
  */
  readonly state: string | undefined
}

/**
elicitation の URL モードで利用者に開いてもらう URL と、その案内の文
*/
export interface UrlInputRequest {
  readonly url: string
  readonly message: string
}

/**
クライアントに入力を求めて、呼び直しを待つための例外。MCP のサーバが input_required の結果にする。
state は呼び直しで CommandInputs.state として戻る。署名はサーバが行い、中身は読まれうるので秘密を入れない
*/
export class InputRequired extends BaseError {
  readonly requests: Readonly<Record<string, UrlInputRequest>>
  readonly state: string

  constructor(requests: Readonly<Record<string, UrlInputRequest>>, state: string) {
    super(`input required: ${Object.keys(requests).join(', ')}`)
    this.requests = requests
    this.state = state
  }
}

/**
ツールの途中で、決めた終了コードで止めるための例外。defineTool が包む run の 1 か所で捕まえて、戻り値の終了コードにする。
`error:` の行は出さない（出す行は投げる前に書く）ので、PecotError・InvalidValueError・OsError・UsageError は継がない
*/
export class CommandExit extends BaseError {
  readonly exitCode: number
  readonly kind: FailureKind

  constructor(exitCode: number, kind: FailureKind) {
    super(`exit ${String(exitCode)}`)
    this.exitCode = exitCode
    this.kind = kind
  }
}

/**
MCP の結果の structuredContent の最上位に、output と並べて置く共通の項目の名前
*/
// eslint-disable-next-line no-restricted-syntax -- 配列から型を作るための as const
export const COMMON_OUTPUT_KEYS = ['kind', 'detail', 'log', 'warnings'] as const
export type CommonOutputKey = typeof COMMON_OUTPUT_KEYS[number]

/**
全ツールの入力に足す repo と directory。自分の入力として持つツールには、その項目を足さない
*/
const GLOBAL_SHAPE = {
  repo: z.string().optional().describe('Target repository, given explicitly as \'owner/repo\''),
  directory: directorySchema.optional().describe('Target Git repository (absolute or relative path). Pass the path of its clone when the session directory is not in the target repository'),
}
const GLOBAL_SCHEMA = z.object(GLOBAL_SHAPE)

export type GlobalInput = z.output<typeof GLOBAL_SCHEMA>

export interface ToolSpec<Input extends z.ZodObject, Output extends z.ZodObject> {
  /**
  `board_check`、`issue_dependency_check`。決まりは `<対象>_<動詞>` で、最後の語が動詞（names.ts の toolNameViolations）
  */
  readonly name: string
  /**
  MCP の Tool の最上位の title（表示名）。英語・4 語以内
  */
  readonly title: string
  readonly description: string
  /**
  入力。`repo` と `directory` は全ツールに足す入力の予約名。hasOwnRepo・hasOwnDirectory が真のツールだけ、自分の入力として持てる
  */
  readonly input: Input
  /**
  MCP の成功の data の型（z.strictObject）。run は createOutput<z.input<typeof output>>() の result で項目を渡す。
  `.default()`・transform・z.date() は使わない（定義書への書き出しで形が変わるか、例外になる）
  */
  readonly output: Output
  /**
  自分の `repo` を持つ印。真なら input に `repo` を書ける（説明は `.describe()`、形の検証は input の refine）
  */
  readonly hasOwnRepo?: boolean
  /**
  `repo` を受け付けない印。真なら、共通の repo を入力に足さず、渡された `repo` を知らない入力として止める
  */
  readonly rejectsRepo?: boolean
  /**
  自分の `directory` を持つ印。真なら input に `directory` を書ける（検証は directorySchema）
  */
  readonly hasOwnDirectory?: boolean
  /**
  真なら、共通の repo を使わない。`repo` は自分の入力の値だけになる（hasOwnRepo のツール用）
  */
  readonly ignoresGlobalRepo?: boolean
  /**
  偽なら、外の世界（GitHub など）に触れない印。MCP の openWorldHint: false になる。省けば印を出さない
  */
  readonly openWorld?: false
  /**
  書き込む動詞のツールだけが持つ印。MCP の destructiveHint・idempotentHint になる。
  値は定義書の effects（kind: destructive の有無）と idempotent に合わせる
  */
  readonly writes?: { readonly destructive: boolean, readonly idempotent: boolean }
  /**
  実行して 0 を返す。出力は io に書く。失敗は CommandExit で止め、原因の名前を運ぶ
  */
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- zod の型は変えられない
  readonly run: (input: z.output<Input> & GlobalInput, io: CommandIo) => Promise<0>
}

/**
検証を終えた入力で、本体を呼べる状態のツール
*/
export interface PreparedCommand {
  /**
  入力の directory（共通か自分の入力）を検証した実体の絶対パス。無ければ undefined
  */
  readonly directory: string | undefined
  readonly run: (io: CommandIo) => Promise<number>
}

/**
入力の型を消した定義。一覧の要素の型
*/
export interface ToolDefinition {
  readonly name: string
  readonly title: string
  readonly description: string
  /**
  共通の repo と directory を足した入力
  */
  readonly input: z.ZodObject
  /**
  MCP の成功の data の型
  */
  readonly output: z.ZodObject
  /**
  自分の `repo` を持つか。真のとき、input の repo はツール自身の入力
  */
  readonly hasOwnRepo: boolean
  /**
  自分の `directory` を持つか。真のとき、input の directory はツール自身の入力
  */
  readonly hasOwnDirectory: boolean
  /**
  共通の repo を入力に渡さないか
  */
  readonly ignoresGlobalRepo: boolean
  /**
  動詞が読むだけの印（names.ts の readOnly）を持つか
  */
  readonly readOnly: boolean
  /**
  外の世界に触れないツールだけ false。ほかは undefined
  */
  readonly openWorld?: false
  /**
  書き込むツールだけが持つ。読むだけのツールは undefined
  */
  readonly writes?: { readonly destructive: boolean, readonly idempotent: boolean }
  /**
  検証の段。入力が不正なら ZodError を投げる。本体は呼ばない
  */
  readonly parse: (input: Readonly<Record<string, unknown>>) => PreparedCommand
  /**
  parse してから本体を呼ぶ。本体が投げた ZodError は、検証の誤りと区別できる
  */
  readonly run: (input: Readonly<Record<string, unknown>>, io: CommandIo) => Promise<number>
}

/**
ツール名から定義書（interface/）の項目の ID を作る。`session_start` は PW-SESSION-START、`issue_dependency_check` は PW-ISSUE-DEPENDENCY-CHECK
*/
export function interfaceIdOf(name: string): string {
  return `PW-${name.toUpperCase().replaceAll('_', '-')}`
}

/**
共通の入力のうち、ツールが自分の入力として持てるものと、その印
*/
const OWNABLE: readonly { readonly name: keyof typeof GLOBAL_SHAPE, readonly flag: 'hasOwnRepo' | 'hasOwnDirectory' }[] = [
  { name: 'repo', flag: 'hasOwnRepo' },
  { name: 'directory', flag: 'hasOwnDirectory' },
]

async function runToExitCode<Input>(run: (input: Input, io: CommandIo) => Promise<number>, input: Input, io: CommandIo): Promise<number> {
  try {
    return await run(input, io)
  }
  catch (error: unknown) {
    if (!(error instanceof CommandExit)) throw error
    io.failureKind?.(error.kind)
    return error.exitCode
  }
}

/**
型付きの仕様から、型を消した定義を作る。parse が input で検証してから本体を呼ぶので、型を消しても安全に呼べる
*/
export function defineTool<Input extends z.ZodObject, Output extends z.ZodObject>(spec: Readonly<ToolSpec<Input, Output>>): ToolDefinition {
  if (spec.name === '') throw new TypeError('ツールの name が空です')
  const owned = new Set(OWNABLE.filter(item => spec[item.flag] === true).map(item => item.name))
  for (const { name, flag } of OWNABLE) {
    const hasField = Object.hasOwn(spec.input.shape, name)
    if (hasField && !owned.has(name)) throw new TypeError(`input の ${name} は全ツールに足す入力の予約名です`)
    if (!hasField && owned.has(name)) throw new TypeError(`${flag} のツールは input に ${name} が要ります`)
  }
  if (spec.rejectsRepo === true && owned.has('repo')) throw new TypeError('hasOwnRepo のツールは rejectsRepo を持てません')
  // 定義書の data の成功の側を閉じた型（additionalProperties: false）にするため
  if (!(spec.output.def.catchall instanceof z.ZodNever)) throw new TypeError('output は z.strictObject で書きます')
  // 同じ名前だと outputSchema では共通の項目が、失敗の値では output が勝ち、結果が outputSchema に合わなくなる
  const reserved = COMMON_OUTPUT_KEYS.filter(key => Object.hasOwn(spec.output.shape, key))
  if (reserved.length > 0) throw new TypeError(`output の ${reserved.join('・')} は MCP の結果の共通の項目の予約名です`)
  const isReadOnly = COMMAND_VERBS.some(verb => verb.name === spec.name.slice(spec.name.lastIndexOf('_') + 1) && verb.readOnly === true)
  if (!isReadOnly && spec.writes === undefined) throw new TypeError('書き込む動詞のツールは writes が要ります')
  if (isReadOnly && spec.writes !== undefined) throw new TypeError('読むだけの動詞のツールは writes を持てません')
  const isShared = (name: string): boolean => OWNABLE.some(item => item.name === name && !owned.has(item.name)) && !(name === 'repo' && spec.rejectsRepo === true)
  const input = spec.input.safeExtend(Object.fromEntries(Object.entries(GLOBAL_SHAPE).filter(([name]) => isShared(name))))
  const parse = (raw: Readonly<Record<string, unknown>>): PreparedCommand => {
    // 検証は spec.input で行う（全体の refine を保つ）。共通の項目は strictObject が拒むので外し、別に検証する
    const entries = Object.entries(raw)
    const parsed: z.output<Input> & GlobalInput = {
      ...spec.input.parse(Object.fromEntries(entries.filter(([name]) => !isShared(name)))),
      ...GLOBAL_SCHEMA.parse(Object.fromEntries(entries.filter(([name]) => isShared(name)))),
    }
    return { directory: parsed.directory, run: async io => await runToExitCode(spec.run, parsed, io) }
  }
  return {
    name: spec.name,
    title: spec.title,
    description: spec.description,
    input,
    output: spec.output,
    hasOwnRepo: owned.has('repo'),
    hasOwnDirectory: owned.has('directory'),
    ignoresGlobalRepo: spec.ignoresGlobalRepo === true,
    readOnly: isReadOnly,
    ...spec.openWorld === false && { openWorld: false },
    ...spec.writes !== undefined && { writes: spec.writes },
    parse,
    run: async (raw, io) => await parse(raw).run(io),
  }
}
