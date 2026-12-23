export interface AssignRules<T> {
  readonly hasSecond: boolean
  readonly isAlone: (pickle: T) => boolean
  readonly locksOf: (pickle: T) => ReadonlySet<string>
}

function hasCommonLock(left: ReadonlySet<string>, right: ReadonlySet<string>): boolean {
  for (const lock of left) if (right.has(lock)) return true
  return false
}

/**
実行中の Scenario と同時に、候補の Scenario を実行できるか。
2 つ目のテスト環境があれば、ほかと重ねない Scenario はそこで 1 本ずつ実行し、1 つ目の Scenario とは重ねる
*/
export function canAssign<T>(candidate: T, running: readonly T[], rules: AssignRules<T>): boolean {
  const alone = running.filter(pickle => rules.isAlone(pickle))
  if (!rules.hasSecond) {
    if (running.length > 0 && (rules.isAlone(candidate) || alone.length > 0)) return false
  }
  else if (rules.isAlone(candidate)) {
    return alone.length === 0
  }
  const locks = rules.locksOf(candidate)
  return running.filter(pickle => !alone.includes(pickle)).every(pickle => !hasCommonLock(rules.locksOf(pickle), locks))
}

/**
Scenario の書き先のテスト環境。2 つ目が無ければ、どの Scenario も 1 つ目にする
*/
export function environmentFor<E>(isOnSecond: boolean, first: E, second: E | undefined): E {
  return second !== undefined && isOnSecond ? second : first
}
