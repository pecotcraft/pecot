/**
全ツールを同じ手順で確認するテストの、ツール 1 件分のデータ。
*/
export interface ToolCase {
  readonly name: string
  /**
  ツールを成功させるのに要る最小の引数。既定 fixture（<service>-<subcommand>）を読む。
  */
  readonly minimalArguments: Readonly<Record<string, unknown>>
  /**
  minimalArguments で呼んだときに、awscli へ渡るはずの引数配列の全体。
  */
  readonly expectedArguments: readonly string[]
  /**
  既定 fixture でのポジティブなテストケースが確かめる項目の ID。Rule に合意し直したツールと、data の項目を見ない s3 ls は空。
  */
  readonly happyPathIds: readonly string[]
  /**
  応答のうち、pecot-tools が値を置き換えるので、既定 fixture と異なる最上位の項目。
  */
  readonly replacedItems?: Readonly<Record<string, unknown>>
  /**
  NextToken を nextToken へ転記するツール（許可リストで pagination が max-items のもの）だけが持つ。Rule に合意し直したツールの ids は空。
  */
  readonly pagination?: { readonly ids: readonly string[], readonly fixture?: string }
  /**
  許可リストの書式の規則に合わず、invalid-input になる入力。
  */
  readonly invalidFormats?: readonly {
    readonly name: string
    readonly args: Readonly<Record<string, unknown>>
    readonly ids: readonly string[]
  }[]
}
