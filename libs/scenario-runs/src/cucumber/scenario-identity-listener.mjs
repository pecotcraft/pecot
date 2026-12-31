import { scenarioIdentity } from '../domain/scenario-identity.ts'

// allure-cucumberjs の formatOptions.listeners に渡す。testCaseId と historyId は、step 定義からは変更できない
export const scenarioIdentityListener = {
  beforeTestResultWrite(result) {
    const identity = scenarioIdentity(result)
    if (identity === undefined) return
    const { featureTag, ...ids } = identity
    result.labels.push(featureTag)
    Object.assign(result, ids)
  },
}
