import { calculateParametersHash, calculateRetryHash, calculateTestCaseHash, md5Utf8 } from '@allurereport/core-api'

// シナリオの識別子は <製品か project>-<適用する範囲>-<機能>-<要件の番号>-<番号>。scenario-<ファイル名>-<番号> は、リリース済みのタグの .feature で使用している
const SCENARIO_ID = /^@(?:scenario-(?<file>[a-z0-9_-]+)-\d{3,}|(?<feature>[A-Z_]+-[A-Z]+-[A-Z0-9_]+)-\d{3,}-\d{3,})$/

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
  const { file, feature } = match?.groups ?? {}
  const name = file === undefined ? feature : `feature-${file}`
  if (match === undefined || name === undefined) return undefined
  return {
    featureTag: { name: 'tag', value: `@${name}` },
    testCaseId: md5Utf8(match[0]),
    historyId: calculateRetryHash({
      testCaseHash: calculateTestCaseHash(result.testCaseId, result.fullName),
      parametersHash: calculateParametersHash(result.parameters),
    }) ?? undefined,
  }
}
