/**
yaml の例外の message から、理由と位置の 1 行目だけを取り出す。2 行目からは、該当の行の抜粋になる。
*/
export function yamlErrorSummary(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  return (message.split('\n', 1)[0] ?? '').replace(/:$/u, '')
}
