import type { ScenarioRecord } from './record.js'
import { scenarioIdentity } from './scenario-identity.js'
import type { ScenarioEntry } from './select.js'

export interface ScenarioStep {
  readonly keyword: 'Given' | 'When' | 'Then'
  readonly text: string
}

export interface ScenarioDefinition extends ScenarioEntry {
  readonly featureName: string
  /**
  Scenario を含む Rule の文。Rule の外の Scenario は空の文字列
  */
  readonly ruleName: string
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
  readonly testCaseId?: string
  readonly historyId?: string | undefined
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

const NO_RECORD = '実行の記録がありません'
// report-lanes.json の、記録を Allure の結果にするテストスイートの target
const LANE = 'eval-records'
const TEST_LEVEL_TAG = /^@(?:component|component-integration|system-integration|system)$/

type Status = AllureResult['status']

function rate(value: number | null): string {
  return value === null ? 'なし' : String(value)
}

function parametersOf(record: ScenarioRecord | undefined): AllureParameter[] {
  if (record === undefined) return []
  // 実行ごとに変わる値は excluded にし、Allure が同じテストの履歴として読むようにする
  const parameters: AllureParameter[] = [{ name: 'commit', value: record.commit, excluded: true }]
  if (record.eval !== null) {
    parameters.push(
      { name: '通過率', value: rate(record.eval.pass_rate), excluded: true },
      { name: '前回の通過率', value: rate(record.eval.previous_pass_rate), excluded: true },
      { name: '実行の回数', value: String(record.eval.runs), excluded: true },
      { name: '閾値', value: String(record.eval.threshold), excluded: true },
    )
  }
  return parameters
}

function messageOf(record: ScenarioRecord | undefined): string | undefined {
  if (record === undefined) return NO_RECORD
  if (record.result === 'passed') return undefined
  if (record.eval !== null) return `通過率 ${rate(record.eval.pass_rate)} が閾値 ${String(record.eval.threshold)} を下回りました（commit ${record.commit}）`
  return `実行の記録の結果が failed です（commit ${record.commit}）`
}

// 記録はシナリオ全体の結果だけを持つ。failed のときは、どの step で落ちたかが分からないので unknown にする
function stepStatus(status: Status): string {
  return status === 'failed' ? 'unknown' : status
}

/**
@eval の Scenario の実行の記録を、Allure の結果にする。記録が無ければ skipped にする
*/
export function allureResult(input: AllureInput): AllureResult {
  const { project, scenario, record } = input
  const status: Status = record?.result ?? 'skipped'
  const time = record === undefined ? input.now : Date.parse(record.executed_at)
  const level = scenario.tags.find(tag => TEST_LEVEL_TAG.test(tag))
  const labels: AllureLabel[] = [
    { name: 'feature', value: scenario.featureName },
    ...(scenario.ruleName === '' ? [] : [{ name: 'story', value: scenario.ruleName }]),
    { name: 'project', value: project },
    { name: 'lane', value: LANE },
    ...(level === undefined ? [] : [{ name: 'layer', value: level.slice(1) }]),
    ...scenario.tags.map(tag => ({ name: 'tag', value: tag })),
  ]
  const message = messageOf(record)
  const parameters = parametersOf(record)
  // allure-cucumberjs と同じ <project>:<.feature のパス>#<Scenario の名前>
  const fullName = `${project}:${scenario.feature}#${scenario.name}`
  const { featureTag, ...ids } = scenarioIdentity({ fullName, labels, parameters }) ?? {}
  return {
    uuid: input.uuid,
    name: scenario.name,
    fullName,
    ...ids,
    status,
    statusDetails: message === undefined ? {} : { message },
    stage: 'finished',
    start: time,
    stop: time,
    labels: featureTag === undefined ? labels : [...labels, featureTag],
    parameters,
    steps: scenario.steps.map(step => ({ name: `${step.keyword}: ${step.text}`, status: stepStatus(status), stage: 'finished', start: time, stop: time })),
  }
}
