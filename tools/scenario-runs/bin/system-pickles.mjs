import { randomUUID } from 'node:crypto'
import process from 'node:process'

const USAGE = 'system-pickles.mjs hash <features のディレクトリ> [<タグ>] | changed <base> <head> <target>... | scenarios <target>... | suites <target>... | added <base> <head> <target>...'
const [command, ...rest] = process.argv.slice(2)

if (command === 'hash' && (rest.length === 1 || rest.length === 2)) {
  // nx は runtime の入力のコマンドが失敗しても止まらないので、失敗したら毎回違う値を出力し、前の結果を再利用させない。
  // 依存を読み込めない失敗も同じ扱いにするため、try の中で読み込む
  try {
    const { hashOf } = await import('../src/system-pickles.mjs')
    process.stdout.write(`${hashOf(...rest)}\n`)
  }
  catch (error) {
    process.stderr.write(`system-pickles: ${error instanceof Error ? error.message : String(error)}\n`)
    process.stdout.write(`unreadable-${randomUUID()}\n`)
  }
}
else if (command === 'changed' && rest.length >= 3) {
  // 値は、変わった Scenario のキーの配列。読めない .feature があるテストスイートは null で、全件を実行する
  const { changedScenarios, laneFeatures, repositoryRoot } = await import('../src/system-pickles.mjs')
  const [base, head, ...targets] = rest
  const root = repositoryRoot(process.cwd())
  const lanes = [...laneFeatures(root, targets)]
  // eslint-disable-next-line unicorn/no-null -- JSON に全件の印として出力する
  const changed = Object.fromEntries(lanes.map(([lane, features]) => [lane, changedScenarios(root, base, head, features) ?? null]))
  process.stdout.write(`${JSON.stringify(changed)}\n`)
}
else if (command === 'scenarios' && rest.length > 0) {
  // 値は、今ある Scenario のキーの配列
  const { laneFeatures, repositoryRoot, scenarioKeys } = await import('../src/system-pickles.mjs')
  const root = repositoryRoot(process.cwd())
  const lanes = [...laneFeatures(root, rest)]
  const scenarios = Object.fromEntries(lanes.map(([lane, features]) => [lane, scenarioKeys(root, features)]))
  process.stdout.write(`${JSON.stringify(scenarios)}\n`)
}
else if (command === 'suites' && rest.length > 0) {
  // 値は、実行するテストがある PECOT_TEST_LEVELS の値の配列
  const { repositoryRoot, suiteRanges } = await import('../src/system-pickles.mjs')
  const root = repositoryRoot(process.cwd())
  const ranges = Object.fromEntries(suiteRanges(root, rest))
  process.stdout.write(`${JSON.stringify(ranges)}\n`)
}
else if (command === 'added' && rest.length >= 3) {
  // 値は、追加したシステム統合テストがあるテストスイートごとの、テストの指定と件数
  const { addedTests } = await import('../src/added-tests.mjs')
  const { repositoryRoot } = await import('../src/system-pickles.mjs')
  const [base, head, ...targets] = rest
  const root = repositoryRoot(process.cwd())
  const added = Object.fromEntries(addedTests(root, base, head, targets))
  process.stdout.write(`${JSON.stringify(added)}\n`)
}
else {
  process.stderr.write(`使い方: ${USAGE}\n`)
  process.exitCode = 2
}
