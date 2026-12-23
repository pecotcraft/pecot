import { setParallelCanAssign } from '@cucumber/cucumber'

import { hasSecondEnvironment, setSecondEnvironmentScenarios } from '../../../../../../../libs/scenario-runs/src/cucumber/assert/second-environment.js'

interface Pickle {
  readonly steps: readonly { readonly text: string }[]
}

// pull_request などの契機のワークフローはテスト環境のリポの main のファイルで動くので、main に同じファイルを置く Scenario は 1 本ずつ流す
const MAIN_FILE = /テスト環境のリポの main に、このブランチの (\S+)\.yml をコミットする/u
// テスト環境の設定やファイル全体を読む Scenario は、ほかの Scenario と重ねない。
// main の pecot-board-sync.yml の実行は、ほかの Scenario が起こす実行に押し出されるので、それを待つ Scenario も重ねない
const ALONE: readonly RegExp[] = [
  /sandbox-ops の diff/u,
  /result\.(?:secrets|variables)\.complete/u,
  /テスト環境のリポの main に、このブランチの pecot-board-sync\.yml をコミットする/u,
]

function locksOf(pickle: Pickle): ReadonlySet<string> {
  const locks = new Set<string>()
  for (const { text } of pickle.steps) {
    const file = MAIN_FILE.exec(text)?.[1]
    if (file !== undefined) locks.add(file)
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

// 2 つ目のテスト環境があれば、重ねない Scenario をそこで実行し、1 つ目の Scenario と同時に実行する
setSecondEnvironmentScenarios(isAlone)

setParallelCanAssign((candidate: Pickle, running: readonly Pickle[]) => {
  const alone = running.filter(pickle => isAlone(pickle))
  if (!hasSecondEnvironment()) {
    if (running.length > 0 && (isAlone(candidate) || alone.length > 0)) return false
  }
  else if (isAlone(candidate)) {
    return alone.length === 0
  }
  const locks = locksOf(candidate)
  return running.filter(pickle => !alone.includes(pickle)).every(pickle => !hasCommonLock(locksOf(pickle), locks))
})
