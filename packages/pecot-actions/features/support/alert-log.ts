// release-check が出力したログを、確認した alert の種類ごとに読み取る
import type { AlertKind } from './security-alerts.js'

// 字下げの無い行から始まり、次の字下げの無い行の前までを 1 つのまとまりにする
function blocksOf(log: string): readonly string[] {
  return log.split(/\n(?=\S)/u)
}

/**
種類の名前が最初の行にあるまとまり。prefix は、行の先頭の語
*/
export function blocksAbout(log: string, kind: AlertKind, prefix: 'count' | 'error' | 'skipped' | 'warning'): readonly string[] {
  return blocksOf(log).filter((block) => {
    const [first = ''] = block.split('\n', 1)
    return first.startsWith(`${prefix}: `) && first.includes(kind)
  })
}

/**
ログに出力された、種類の alert の番号
*/
export function alertNumbersIn(log: string, kind: AlertKind): readonly number[] {
  const blocks = [...blocksAbout(log, kind, 'error'), ...blocksAbout(log, kind, 'warning')]
  return blocks.flatMap(block => Array.from(block.matchAll(/^ +#(\d+)\b/gmu), match => Number(match[1])))
}
