// GitHub サーバのテストダブルが受けた要求の順番の確認。pecot-workflow と actions の step 定義が共有する。
import type { RequestTiming } from './server.js'

/**
前の要求に応答するより前に受けた要求の位置。timings は受けた順に渡す
*/
export function overlappedPositions(timings: readonly RequestTiming[]): readonly number[] {
  const positions: number[] = []
  for (const [index, previous] of timings.entries()) {
    const next = timings.at(index + 1)
    if (next !== undefined && (previous.respondedAt === undefined || next.receivedAt < previous.respondedAt)) positions.push(index + 1)
  }
  return positions
}
