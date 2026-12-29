// 全ツール共通のテストが読む、ツールごとの項目の型と、項目が共有する定数。

import path from 'node:path'

type Arguments = Readonly<Record<string, unknown>>

/**
JSON Schema の scalar 型 (期待する表の「型」列)。integer は z.number().int() が落ちる先。
*/
type ParameterType = 'string' | 'boolean' | 'number' | 'integer'

export interface ToolContract {
  /**
  inputSchema のプロパティ全集合と型。期待する表の行と 1:1 で、CLI の --json は含めない。
  */
  readonly parameters: Readonly<Record<string, ParameterType>>
  /**
  必須パラメータ。
  */
  readonly required: readonly string[]
  /**
  絶対パス必須のパス型パラメータ (*_path / *_dir)。description に「絶対パス」を明記する。
  */
  readonly pathParameters: readonly string[]
  /**
  列挙値を持つパラメータ。zod は z.enum で表現する (JSON Schema の enum になる)。
  */
  readonly enums: Readonly<Record<string, readonly string[]>>
  /**
  既定値を持つパラメータと、その値。ここに無いパラメータは default を持ってはならない。
  */
  readonly defaults: Readonly<Record<string, string | number | boolean>>
  /**
  readOnlyHint の値。書き込むツールは false を明示する。
  */
  readonly readOnly: boolean
  /**
  destructiveHint: true を要求するか。読むだけのツールは destructiveHint を持たない。
  */
  readonly destructive: boolean
  /**
  idempotentHint の値。読むだけのツールは idempotentHint を持たない。
  */
  readonly idempotent: boolean | undefined
  /**
  ネットワーク到達の可能性があるか。false のツールは openWorldHint: false を明示する。
  */
  readonly openWorld: boolean
}

export interface ToolInput {
  /**
  必須パラメータだけの入力。
  */
  readonly minimal: Arguments
  /**
  minimal を受理したとき、ハンドラへ届く値 (既定値の適用後)。
  */
  readonly delivered: Arguments
  /**
  全パラメータを指定した入力。既定値と異なる値を使い、そのままハンドラへ届くことを見る。
  */
  readonly full: Arguments
  /**
  スキーマ違反の入力。ラベルは拒否の理由。
  */
  readonly rejects: readonly (readonly [label: string, arguments_: Arguments])[]
}

export interface PublishedToolCase {
  readonly name: string
  readonly isForHook?: false
  readonly contract: ToolContract
  readonly input: ToolInput
  /**
  spy が返す成功の項目。成功のときに必ず返る項目を持たせ、outputSchema の検証を通す。
  */
  readonly spyData: Arguments
  /**
  実処理に入って即座に失敗する引数。成功する呼び出しは実 build を起こし、e2e 相当の重さになる。
  */
  readonly fastFailure?: Arguments
  /**
  Windows 形式のパスの変換を見る引数。immediateFailure は、パス引数が 1 件のツールが、変換後の空ディレクトリで即座に失敗する kind。
  */
  readonly windows?: { readonly baseArguments: Arguments, readonly immediateFailure?: string }
  /**
  生成の前に、文言を文章規則で確認するツールか。
  */
  readonly checksText?: true
}

/**
フックが呼ぶツール。共通の 4 項目と相対パスの拒否を持たないので、contract を持たない。
*/
export interface HookToolCase {
  readonly name: string
  readonly isForHook: true
  readonly input: ToolInput
}

export type ToolCase = PublishedToolCase | HookToolCase

// src/mcp/tests/tool-cases → cli/。実在しないディレクトリを起点に、実処理が即失敗する入力を作る。
export const MISSING_DIRECTORY = path.resolve(import.meta.dirname, '..', '..', '..', '..', 'no-such-dir-980')

export const SPY_SKIPPED_LINT = { skipped: true, detail: 'spy' }
