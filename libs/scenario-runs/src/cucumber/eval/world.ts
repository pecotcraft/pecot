import { setWorldConstructor, World } from '@cucumber/cucumber'
import type { PickleStep } from '@cucumber/messages'

import type { CaseMock, HistoryTurn, Outcome, Scaffold } from '../../domain/eval-case.js'
import { newRunDirectory } from '../run-directory.js'

/**
@eval の Scenario の step が集めた、claude plugin eval のケースの材料
*/
export class EvalWorld extends World {
  readonly startedAt = new Date().toISOString()
  readonly runDirectory = newRunDirectory()
  readonly pluginCopies: { readonly name: string, readonly path: string }[] = []
  readonly givens: string[] = []
  readonly scaffolds: Scaffold[] = []
  readonly mockDirectories: string[] = []
  readonly mocks: CaseMock[] = []
  readonly systemPrompts: string[] = []
  readonly history: HistoryTurn[] = []
  readonly outcomes: Outcome[] = []
  request: string | undefined
  currentStep: PickleStep | undefined
}

setWorldConstructor(EvalWorld)
