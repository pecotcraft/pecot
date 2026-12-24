// 文字列の並び順。ロケールに依存しない

export function compareCodePoints(left: string, right: string): number {
  if (left === right) return 0
  return left < right ? -1 : 1
}
