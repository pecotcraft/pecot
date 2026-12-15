import path from 'node:path'

/**
eval の子の PATH の先頭に置く、mock の gh のディレクトリ
*/
export const GH_MOCK_BIN = path.resolve(import.meta.dirname, '../../bin/gh-mock')

/**
mock の github のディレクトリの、gh api の REST のパスの fixture。order を渡すと、同じパスの order 回目の応答の fixture
*/
export function ghMockFixture(githubMocks: string, restPath: string, order?: number): string {
  return path.join(githubMocks, 'fixtures', 'gh-api', `${restPath}${order === undefined ? '' : `.${String(order)}`}.json`)
}
