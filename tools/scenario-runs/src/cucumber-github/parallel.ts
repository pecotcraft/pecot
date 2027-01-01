import { setParallelCanAssign } from '@cucumber/cucumber'

import { canAssign, isExclusive, mainFileLocks } from '../domain/parallel-assign.js'
import { hasSecondEnvironment, setSecondEnvironmentScenarios } from '../cucumber/assert/second-environment.js'

interface Pickle {
  readonly tags: readonly { readonly name: string }[]
}

const tagsOf = (pickle: Pickle): string[] => pickle.tags.map(({ name }) => name)
const isAlone = (pickle: Pickle): boolean => isExclusive(tagsOf(pickle))
const locksOf = (pickle: Pickle): ReadonlySet<string> => mainFileLocks(tagsOf(pickle))

// 2 つ目のテスト環境があれば、重ねない Scenario をそこで実行し、1 つ目の Scenario と同時に実行する
setSecondEnvironmentScenarios(isAlone)

setParallelCanAssign((candidate: Pickle, running: readonly Pickle[]) => canAssign(candidate, running, { hasSecond: hasSecondEnvironment(), isAlone, locksOf }))
