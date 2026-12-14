import type { ScenarioRecord } from './record.js'
import type { ScenarioEntry } from './select.js'

export interface ScenarioStep {
  readonly keyword: 'Given' | 'When' | 'Then'
  readonly text: string
}

export interface ScenarioDefinition extends ScenarioEntry {
  readonly featureName: string
  readonly tags: readonly string[]
  readonly steps: readonly ScenarioStep[]
}

export interface AllureParameter {
  readonly name: string
  readonly value: string
  readonly excluded?: boolean
}

export interface AllureLabel {
  readonly name: string
  readonly value: string
}

export interface AllureStep {
  readonly name: string
  readonly status: string
  readonly stage: 'finished'
  readonly start: number
  readonly stop: number
}

export interface AllureResult {
  readonly uuid: string
  readonly name: string
  readonly fullName: string
  readonly testCaseId: string
  readonly status: 'passed' | 'failed' | 'skipped'
  readonly statusDetails: { readonly message?: string }
  readonly stage: 'finished'
  readonly start: number
  readonly stop: number
  readonly labels: readonly AllureLabel[]
  readonly parameters: readonly AllureParameter[]
  readonly steps: readonly AllureStep[]
}

export interface AllureInput {
  readonly project: string
  readonly scenario: ScenarioDefinition
  readonly record: ScenarioRecord | undefined
  readonly uuid: string
  readonly now: number
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars -- 実装の前の仮の関数
export function allureResult(_input: AllureInput): AllureResult {
  throw new Error('未実装')
}
