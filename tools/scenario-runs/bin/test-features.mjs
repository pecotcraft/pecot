import process from 'node:process'

import { register } from 'tsx/esm/api'

// CI が、前回の結果を使用できるかを確かめる実行。nx が前回の結果を使用しないときだけここに来るので、Scenario を実行しない
if (process.env.PECOT_TEST_FEATURES_CACHE_ONLY === '1') {
  process.stderr.write('test-features: 前回の結果を使用できないので、Scenario を実行せずに終了します\n')
  process.exitCode = 75
}
else {
  register()
  const { testFeatures } = await import('../src/test-features.ts')
  try {
    process.exitCode = testFeatures(process.argv.slice(2), process.cwd())
  }
  catch (error) {
    process.stderr.write(`test-features: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
