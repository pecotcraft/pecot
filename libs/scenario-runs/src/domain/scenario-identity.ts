import { calculateParametersHash, calculateRetryHash, calculateTestCaseHash, md5Utf8 } from '@allurereport/core-api'

const SCENARIO_ID = /^@scenario-(?<feature>[a-z0-9_-]+)-\d{3,}$/

interface Label {
  readonly name: string
  readonly value: string
}

interface Parameter {
  readonly name: string
  readonly value?: string
  readonly excluded?: boolean
}

/**
Allure の結果のうち、同じテストの判定に使用する項目
*/
export interface IdentifiedResult {
  readonly fullName?: string
  readonly testCaseId?: string
  readonly labels: readonly Label[]
  readonly parameters: readonly Parameter[]
}

export interface ScenarioIdentity {
  readonly featureTag: Label
  readonly testCaseId: string
  readonly historyId: string | undefined
}

/**
シナリオの識別子のタグがある結果の、機能の識別子のタグと、履歴の照合に使用する ID。タグが無ければ undefined

testCaseId は識別子から計算するので、名前を変更しても同じシナリオになる。
historyId は、識別子を付与する前の履歴のキーにする。Allure は、testCaseId の履歴が無いときに historyId で照合する。
*/
export function scenarioIdentity(result: IdentifiedResult): ScenarioIdentity | undefined {
  const match = result.labels.filter(label => label.name === 'tag').map(label => SCENARIO_ID.exec(label.value)).find(found => found !== null)
  const feature = match?.groups?.['feature']
  if (match === undefined || feature === undefined) return undefined
  return {
    featureTag: { name: 'tag', value: `@feature-${feature}` },
    testCaseId: md5Utf8(match[0]),
    historyId: calculateRetryHash({
      testCaseHash: calculateTestCaseHash(result.testCaseId, result.fullName),
      parametersHash: calculateParametersHash(result.parameters),
    }) ?? undefined,
  }
}
