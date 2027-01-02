// テストレベルのタグの定義と、CI が PECOT_TEST_LEVELS で渡す範囲に合わせるカバレッジの閾値。範囲のテストの選択は bin/vitest-level-args.sh。
import process from 'node:process'

const RANGES = ['exclude-system-integration', 'only-system-integration'] as const

export type TestLevelRange = typeof RANGES[number]

/**
vitest の設定の最上位の test.tags に記載する定義。定義に無いタグのあるファイルは、vitest がエラーにする
*/
export const testLevelTags = ['component', 'component-integration', 'system', 'system-integration'].map(name => ({ name }))

/**
PECOT_TEST_LEVELS の値を範囲にする。未設定と空文字は undefined で、すべてのテストレベルを実行する
*/
export function testLevelRange(value: string | undefined): TestLevelRange | undefined {
  if (value === undefined || value === '') return undefined
  const range = RANGES.find(name => name === value)
  if (range === undefined) throw new Error(`PECOT_TEST_LEVELS は ${RANGES.join(' か ')} にします: ${value}`)
  return range
}

/**
システム統合テストだけの実行では、カバレッジの閾値を確かめない。ほかのテストの分が欠けるため
*/
export function coverageThresholds<Thresholds extends object>(thresholds: Thresholds, value = process.env['PECOT_TEST_LEVELS']): { readonly thresholds?: Thresholds } {
  return testLevelRange(value) === 'only-system-integration' ? {} : { thresholds }
}
