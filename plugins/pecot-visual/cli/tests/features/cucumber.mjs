import path from 'node:path'

import { featureProfiles } from '../../../../../libs/scenario-runs/src/cucumber/profiles.mjs'

export default function profiles() {
  return featureProfiles({
    directory: import.meta.dirname,
    resultsDir: path.resolve(import.meta.dirname, '../../../test-results/test-features-system/allure-results'),
  })
}
