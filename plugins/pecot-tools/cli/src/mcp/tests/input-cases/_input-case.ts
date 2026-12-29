// ツールの入力の受理・拒否を確かめる表の 1 件の形と、複数のツールが使う入力。

export type Arguments = Readonly<Record<string, unknown>>

export interface InputCase {
  readonly name: string
  /**
  必須だけを満たす最小の入力。
  */
  readonly minimal: Arguments
  /**
  最小の入力に対して spy が受け取るはずの値 (既定値が入る)。省略時は minimal と同じ。
  */
  readonly minimalReceived?: Arguments
  /**
  全パラメータを非既定値で指定した入力。spy にそのまま届く。
  */
  readonly full: Arguments
  /**
  欠落させると拒否される必須パラメータ。
  */
  readonly required: readonly string[]
  /**
  最小の入力へ重ねると拒否される上書き (型不一致・enum 外・範囲外)。
  */
  readonly invalid: Readonly<Record<string, Arguments>>
  /**
  配列の要素に宣言していないキーがあり、拒否される入力。要素が strictObject のツールだけが持つ。
  */
  readonly strictElement?: Arguments
}

export const COMMON_FULL: Arguments = { profile: 'dev-profile', region: 'ap-northeast-1' }
export const PAGING_FULL: Arguments = { max_items: 10, starting_token: 'token-1' }
export const ISO_START = '2026-09-01T00:00:00Z'
export const ISO_END = '2026-09-02T00:00:00Z'
