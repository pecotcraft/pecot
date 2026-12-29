// drawio 系のツールが共有する結果の組み立て。

/**
message 末尾の警告件数サフィックス。drawio_create / drawio_export で表記を揃える。
*/
export function warningSuffix(warningCount: number): string {
  return warningCount > 0 ? ` (${String(warningCount)} warnings; see warnings)` : ''
}

/**
実行層の `warnings` は件数。ツールでは warnings を捕捉した文の配列にするため、件数を外す。
*/
export function withoutWarningCount(data: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const { warnings: _count, ...rest } = data
  return rest
}
