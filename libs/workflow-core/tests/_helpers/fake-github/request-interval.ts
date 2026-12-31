// GitHub サーバのテストダブルが受けた要求の間隔の確認。pecot-workflow と actions の step 定義が共有する。
const INTERVAL_MILLISECONDS = 1000

/**
隣り合う時刻の差が、どれも 1 秒以上であることを確かめる。times は受けた順に渡す
*/
export function requireInterval(target: string, times: readonly number[]): void {
  const short = times.slice(1).map((time, index) => time - (times.at(index) ?? 0)).filter(interval => interval < INTERVAL_MILLISECONDS)
  if (short.length > 0) throw new Error(`${target}が 1 秒未満です: ${short.map(interval => `${interval.toFixed(1)} ミリ秒`).join('・')}`)
}
