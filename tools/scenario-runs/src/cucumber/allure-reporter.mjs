import AllureCucumberReporter from 'allure-cucumberjs/reporter'

import { scenarioIdentity } from '../domain/scenario-identity.ts'

// testCaseId と historyId は、step 定義からは変更できない
const scenarioIdentityListener = {
  beforeTestResultWrite(result) {
    const identity = scenarioIdentity(result)
    if (identity === undefined) return
    const { featureTag, ...ids } = identity
    result.labels.push(featureTag)
    Object.assign(result, ids)
  },
}

// 並列の実行では formatOptions が worker に複製され、関数を含められない。listener は、worker で動かない reporter の中で渡す
export default class ScenarioIdentityReporter extends AllureCucumberReporter {
  constructor(options) {
    super({ ...options, parsedArgvOptions: { ...options.parsedArgvOptions, listeners: [scenarioIdentityListener] } })
  }
}
