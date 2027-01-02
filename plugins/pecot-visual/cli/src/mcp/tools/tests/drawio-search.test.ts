/**
@module-tag component-integration
*/
// drawio_search のテスト。代表の例は features/pv-mcp-drawio-search.feature が確かめる。ここでは、件数と、項目の過不足を確かめる。
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AttachingClient } from '../../../../tests/_helpers/attaching-client.js'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { serveDefaultInProcess, type InProcessServer } from '../../../../tests/_helpers/in-process-server.js'
import { isRecord } from '../../../../tests/_helpers/records.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../../tests/_helpers/step.js'

testFeature('PV-MCP-DRAWIO_SEARCH')

interface Found {
  readonly shapes: readonly unknown[]
  readonly total: unknown
}

describe('drawio_search', () => {
  const client = new AttachingClient({ name: 'drawio-search-test', version: '0.0.0' })
  let server: InProcessServer | undefined

  beforeAll(async () => {
    server = await serveDefaultInProcess()
    await client.connect(server.clientTransport)
  })

  afterAll(async () => {
    await client.close()
    await server?.handle.close()
  })

  async function search(arguments_: Readonly<Record<string, unknown>>): Promise<Found> {
    const { structuredContent } = await client.callTool({ name: 'drawio_search', arguments: { ...arguments_ } })
    if (!isRecord(structuredContent) || !Array.isArray(structuredContent['shapes'])) throw new TypeError('shapes がありません')
    return { shapes: structuredContent['shapes'], total: structuredContent['total'] }
  }

  it('total は、limit を超えた分も含む、一致した図形の件数になる', async () => {
    await explains('`drawio_search` の件数のテストです。5 件が一致する `lambda` を `limit` の 2 件で検索した場合に、`shapes` が 2 件、`total` が 5 になることを確認します。')
    const input = givenStepSync('limit が一致する件数より小さい入力がある', () => ({ query: 'lambda', library: 'aws', limit: 2 }))
    const { shapes, total } = await whenStep('検索する', async () => await search(input))
    thenStepSync('shapes が 2 件、total が 5 になる', () => {
      expect({ shapes: shapes.length, total }).toEqual({ shapes: 2, total: 5 })
    })
  })

  it('limit を省略すると、10 件までを返す', async () => {
    await explains('`drawio_search` の件数のテストです。10 件を超える図形が一致する `s3` を、`limit` を省略して検索します。`shapes` が 10 件になることを確認します。')
    const input = givenStepSync('limit の無い入力がある', () => ({ query: 's3' }))
    const { shapes, total } = await whenStep('検索する', async () => await search(input))
    thenStepSync('shapes が 10 件になり、total は 10 を超える', () => {
      expect(shapes).toHaveLength(10)
      expect(total).toBeGreaterThan(10)
    })
  })

  it.each([
    { library: 'aws', query: 'bedrock', keys: ['height', 'library', 'style', 'title', 'width'] },
    { library: 'icon', query: 'server', keys: ['icon', 'library', 'title'] },
  ])('$library の図形は、$keys だけを持つ', async ({ library, query, keys }) => {
    await explains(`\`drawio_search\` の結果の項目のテストです。\`${library}\` の図形を検索した場合に、図に書く値だけが入り、検索用の語などの項目が無いことを確認します。`)
    const input = givenStepSync(`library が ${library} の入力がある`, () => ({ query, library }))
    const { shapes } = await whenStep('検索する', async () => await search(input))
    thenStepSync('先頭の図形の項目が一致する', () => {
      const [first] = shapes
      expect(Object.keys(isRecord(first) ? first : {}).toSorted((left, right) => left.localeCompare(right))).toEqual(keys)
    })
  })

  it('検索の語の前後に空白だけがあると、入力エラーになる', async () => {
    await explains('`drawio_search` の入力のテストです。`query` に空白だけを指定した場合に、すべての図形の検索にはならず、エラーになることを確認します。')
    const input = givenStepSync('query が空白だけの入力がある', () => ({ query: '  ' }))
    const result = await whenStep('検索する', async () => {
      try {
        return await client.callTool({ name: 'drawio_search', arguments: input })
      }
      catch (error) {
        return error
      }
    })
    thenStepSync('エラーになる', () => {
      expect(result instanceof Error || (isRecord(result) && result['isError'] === true)).toBe(true)
    })
  })
})
