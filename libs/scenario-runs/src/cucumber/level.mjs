import process from 'node:process'

// PECOT_TEST_LEVEL（`,` 区切り）のテストレベルの Scenario だけを選ぶ tags。値が無ければ undefined（.claude/rules/test-levels.md）
// interface-env: PECOT_TEST_LEVEL
export function levelTags(environment = process.env) {
  const levels = (environment.PECOT_TEST_LEVEL ?? '').split(',').filter(level => level !== '')
  return levels.length === 0 ? undefined : `(${levels.map(level => `@${level}`).join(' or ')})`
}

// tags の式に、選んだテストレベルの式を and で足す
export function withLevelTags(tags, environment = process.env) {
  const level = levelTags(environment)
  return level === undefined ? tags : `${tags} and ${level}`
}

// Cucumber の設定に広げる。テストレベルを選んだときだけ tags を持つ
export function levelTagsOption(environment = process.env) {
  const tags = levelTags(environment)
  return tags === undefined ? {} : { tags }
}
