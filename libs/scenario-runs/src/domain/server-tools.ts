/**
作業ツリーの定義書を指す ref。git show の `<ref>:<path>` の ref と同じく、読む先を選びます
*/
export const WORKTREE = 'HEAD'

/**
サーバの接続の確かめに渡すもの
*/
export interface ServerToolsOptions {
  readonly plugin: string
  readonly server: string
  readonly tagPattern: string
  readonly readDefinition: (reference: string) => unknown
}

/**
確かめの結果。ref は比べた定義書のタグです
*/
export interface ServerToolsResult {
  readonly ref: string
  readonly missing: readonly string[]
}

/**
system/init の tools に無い、読み込んだ版の定義書のツールを返します
*/
export function missingServerTools(init: unknown, options: Readonly<ServerToolsOptions>): ServerToolsResult {
  throw new Error(`missingServerTools は未実装です: ${options.plugin}、${typeof init}`)
}
