import process from 'node:process'

const LEVELS = 'PECOT_TEST_LEVELS'
const ADDED = 'PECOT_ADDED_TESTS'

// CI が PECOT_TEST_LEVELS で渡す、実行するテストレベルの範囲と、タグの式。PR とマージキューは exclude、main と、PR で追加したテストは only を渡す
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
  if (!EXPRESSIONS.has(value)) throw new Error(`${LEVELS} は ${TEST_LEVEL_RANGES.join(' か ')} にします: ${value}`)
  return value
}

/**
範囲の Scenario を選ぶ、Cucumber.js のタグの式。範囲が無ければ空文字
*/
export function testLevelTags(range = testLevelRange()) {
  return EXPRESSIONS.get(range) ?? ''
}

// CI が PECOT_ADDED_TESTS で渡す、PR で追加した Scenario の識別子のタグの式。未設定と空文字は undefined
function addedTags(value = process.env.PECOT_ADDED_TESTS) {
  if (value === undefined || value === '') return
  const ids = JSON.parse(value)
  if (!Array.isArray(ids) || ids.length === 0 || ids.some(id => !/^@[\w-]+$/.test(id))) {
    throw new Error(`${ADDED} は、シナリオの識別子の空でない配列の JSON にします: ${value}`)
  }
  if (testLevelRange() !== 'only-system-integration') throw new Error(`${ADDED} は、${LEVELS}=only-system-integration と一緒に指定します`)
  return `(${ids.join(' or ')})`
}

/**
cucumber.mjs が設定に書く、範囲と、PR で追加した Scenario のタグの式。シナリオが起動するプロセスに指定を引き継がせないよう、環境変数を削除する
*/
export function takeTestLevelTags() {
  const added = addedTags()
  const tags = added === undefined ? testLevelTags() : `${testLevelTags()} and ${added}`
  delete process.env.PECOT_TEST_LEVELS
  delete process.env.PECOT_ADDED_TESTS
  return tags
}
