import process from 'node:process'

// CI が PECOT_TEST_LEVELS で渡す、実行するテストレベルの範囲と、タグの式。PR とマージキューは exclude、main は only を渡す
const EXPRESSIONS = new Map([
  ['exclude-system-integration', 'not @system-integration'],
  ['only-system-integration', '@system-integration'],
])

/**
範囲の値のすべて
*/
export const TEST_LEVEL_RANGES = EXPRESSIONS.keys().toArray()

/**
実行するテストレベルの範囲。未設定と空文字は undefined で、すべてのテストレベルを実行する
*/
export function testLevelRange(value = process.env.PECOT_TEST_LEVELS) {
  if (value === undefined || value === '') return
  if (!EXPRESSIONS.has(value)) throw new Error(`PECOT_TEST_LEVELS は ${TEST_LEVEL_RANGES.join(' か ')} にします: ${value}`)
  return value
}

/**
範囲の Scenario を選ぶ、Cucumber.js のタグの式。範囲が無ければ空文字
*/
export function testLevelTags(range = testLevelRange()) {
  return EXPRESSIONS.get(range) ?? ''
}

/**
cucumber.mjs が設定に書く、範囲のタグの式。シナリオが起動するプロセスに範囲を引き継がせないよう、環境変数を削除する
*/
export function takeTestLevelTags() {
  const tags = testLevelTags()
  delete process.env.PECOT_TEST_LEVELS
  return tags
}
