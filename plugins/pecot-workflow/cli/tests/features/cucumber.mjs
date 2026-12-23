import path from 'node:path'

import { featureProfiles } from '../../../../../libs/scenario-runs/src/cucumber/profiles.mjs'

export default function profiles() {
  return featureProfiles({
    directory: import.meta.dirname,
    resultsDir: path.resolve(import.meta.dirname, '../../../test-results/test-features-github/allure-results'),
    // テスト環境の run を待つ時間が大半なので、1 つの job の中で 4 本まで同時に流す。重ねない組と、2 つ目のテスト環境で実行する Scenario は steps/assert/parallel.ts が決める
    parallel: 4,
  })
}
