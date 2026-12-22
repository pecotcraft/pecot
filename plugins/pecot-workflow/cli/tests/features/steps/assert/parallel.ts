import { setParallelCanAssign } from '@cucumber/cucumber'

interface Pickle {
  readonly steps: readonly { readonly text: string }[]
}

// pull_request などの契機のワークフローは pecot-sandbox の main のファイルで動くので、main に同じファイルを置く Scenario は 1 本ずつ流す
const MAIN_FILE = /pecot-sandbox の main に、このブランチの (\S+)\.yml をコミットする/u
// 変数を外す Scenario は、同じ変数を読むワークフローの Scenario と重ねない
const LOCKS: readonly (readonly [RegExp, string])[] = [[/PECOT_BOARD_SYNC_APP_CLIENT_ID を Scenario の間だけ削除する/u, 'pecot-board-sync']]
// テスト環境の設定やファイル全体を読む Scenario は、ほかの Scenario と重ねない。
// main の pecot-board-sync.yml の実行は、ほかの Scenario が起こす実行に押し出されるので、それを待つ Scenario も重ねない
const ALONE: readonly RegExp[] = [
  /sandbox-ops の diff/u,
  /result\.(?:secrets|variables)\.complete/u,
  /pecot-sandbox の main に、このブランチの pecot-board-sync\.yml をコミットする/u,
]

function locksOf(pickle: Pickle): ReadonlySet<string> {
  const locks = new Set<string>()
  for (const { text } of pickle.steps) {
    const file = MAIN_FILE.exec(text)?.[1]
    if (file !== undefined) locks.add(file)
    for (const [pattern, lock] of LOCKS) if (pattern.test(text)) locks.add(lock)
  }
  return locks
}

function hasCommonLock(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  for (const lock of left) if (right.has(lock)) return true
  return false
}

function isAlone(pickle: Pickle): boolean {
  return pickle.steps.some(({ text }) => ALONE.some(pattern => pattern.test(text)))
}

setParallelCanAssign((candidate: Pickle, running: readonly Pickle[]) => {
  if (running.length === 0) return true
  if (isAlone(candidate) || running.some(pickle => isAlone(pickle))) return false
  const locks = locksOf(candidate)
  return running.every(pickle => !hasCommonLock(locksOf(pickle), locks))
})
