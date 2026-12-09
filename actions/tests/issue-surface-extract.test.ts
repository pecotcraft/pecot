/* eslint-disable security/detect-non-literal-fs-filename -- 読むのは一時ディレクトリのファイルだけ */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import type { CommandIo } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { issueSurfaceSchema } from '@pecot/workflow-core/domain/issue-surface.js'
import { DEFAULT_API_VERSION } from '@pecot/workflow-core/infra/github/client.js'
import { makeTemporaryDirectory } from '../../libs/workflow-core/tests/_helpers/temporary.js'
import { run } from '../scripts/issue-surface-extract.js'
import { GRAPHQL_SCHEMA_URL, restDescriptionUrl } from '../src/infra/issue-surface.js'
import { explains } from './_helpers/explains.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

const SDL = `
enum IssueFieldDataType { TEXT DATE }
input CreateIssueInput { title: String! }
`

const OPENAPI = { paths: { '/repos/{owner}/{repo}/issues': { post: { requestBody: { content: { 'application/json': { schema: { properties: { title: {}, body: {} } } } } } } } } }

function capture(): { io: CommandIo, out: string[], error: string[] } {
  const out: string[] = []
  const error: string[] = []
  const io: CommandIo = {
    stdout: (text) => {
      out.push(text)
    },
    stderr: (text) => {
      error.push(text)
    },
  }
  return { io, out, error }
}

function stubSources(): string[] {
  const requested: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    requested.push(url)
    return Promise.resolve(url === GRAPHQL_SCHEMA_URL ? new Response(SDL) : Response.json(OPENAPI))
  })
  return requested
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('issue-surface-extract.ts', () => {
  it.for([
    { name: '--out を指定しない', argv: [] },
    { name: '未定義の引数を指定する', argv: ['--out', 'x.json', '--sdl', 'y'] },
  ])('$name と、usage を出力して終了コード 2 で終了し、取得しない', async ({ argv }) => {
    await explains('`--out` を指定しない場合と、未定義の引数を指定した場合の、`issue-surface-extract.ts` のテストです。どちらの場合も、usage を標準エラーに出力して終了コード 2 で終了し、取得しないことを確認します。')
    const { requested, io, error } = await givenStep('取得先を差し替え、出力を集める入出力がある', () => ({ requested: stubSources(), ...capture() }))
    const code = await whenStep('不正な引数で run を呼び出す', async () => await run(argv, io))
    await thenStep('usage を標準エラーに出力して 2 を返し、取得しない', () => {
      expect(code).toBe(2)
      expect(error.join('')).toBe('error: usage: issue-surface-extract.ts --out <file> [--api-version <version>]\n')
      expect(requested).toEqual([])
    })
  })

  it('--api-version を指定しないと、DEFAULT_API_VERSION の OpenAPI を取得し、並べ替え済みの写しを書く', async () => {
    await explains('`--api-version` を指定せずに `issue-surface-extract.ts` を実行した場合の、写しの作成のテストです。既定の版の OpenAPI を取得し、並べ替え済みの項目を持つ写しを書き出すことを確認します。')
    const { requested, out, captured } = await givenStep('取得先を差し替え、出力先と入出力がある', () => ({ requested: stubSources(), out: path.join(makeTemporaryDirectory(), 'surface.json'), captured: capture() }))
    const code = await whenStep('--out だけを指定して run を呼び出す', async () => await run(['--out', out], captured.io))
    await thenStep('既定の版の OpenAPI を取得し、並べ替え済みの項目を持つ写しを書き出す', () => {
      expect(code).toBe(0)
      expect(requested).toHaveLength(2)
      expect(new Set(requested)).toEqual(new Set([GRAPHQL_SCHEMA_URL, restDescriptionUrl(DEFAULT_API_VERSION)]))
      expect(captured.out.join('')).toBe(`wrote: ${out} (5 items)\n`)
      const written = issueSurfaceSchema.parse(JSON.parse(readFileSync(out, 'utf8')))
      expect(written.sources.fetched_at).toMatch(/^\d{4}-\d{2}-\d{2}T/u)
      expect(written).toEqual({
        sources: { graphql: GRAPHQL_SCHEMA_URL, rest: restDescriptionUrl(DEFAULT_API_VERSION), rest_api_version: DEFAULT_API_VERSION, fetched_at: written.sources.fetched_at },
        items: [
          'graphql:CreateIssueInput.title',
          'graphql:enum:IssueFieldDataType.DATE',
          'graphql:enum:IssueFieldDataType.TEXT',
          'rest:POST /repos/{owner}/{repo}/issues#body',
          'rest:POST /repos/{owner}/{repo}/issues#title',
        ],
      })
    })
  })

  it('--api-version を渡すと、その版の OpenAPI を取得し、写しの版に書き込む', async () => {
    await explains('`--api-version` を指定して `issue-surface-extract.ts` を実行した場合の、写しの作成のテストです。指定した版の OpenAPI を取得し、写しの `rest_api_version` に指定した版が書き込まれることを確認します。')
    const { requested, out } = await givenStep('取得先を差し替え、出力先がある', () => ({ requested: stubSources(), out: path.join(makeTemporaryDirectory(), 'surface.json') }))
    const code = await whenStep('--api-version を指定して run を呼び出す', async () => await run(['--out', out, '--api-version', '2026-03-10'], capture().io))
    await thenStep('指定した版の OpenAPI を取得し、写しにその版を書き込む', () => {
      expect(code).toBe(0)
      expect(requested).toContain(restDescriptionUrl('2026-03-10'))
      expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ sources: { rest_api_version: '2026-03-10' } })
    })
  })

  it('取得先が 503 を返すと、写しを書き出さずに例外を発生させる', async () => {
    await explains('取得先がエラーを返す場合の、`issue-surface-extract.ts` のテストです。取得先が 503 を返したときに、例外が発生し、写しのファイルが作成されないことを確認します。')
    const out = await givenStep('503 を返す取得先と出力先がある', () => {
      vi.stubGlobal('fetch', () => Promise.resolve(new Response('', { status: 503, statusText: 'Service Unavailable' })))
      return path.join(makeTemporaryDirectory(), 'surface.json')
    })
    const [settled] = await whenStep('--out を指定して run を呼び出す', async () => await Promise.allSettled([run(['--out', out], capture().io)]))
    await thenStep('例外を発生させ、写しのファイルを作成しない', () => {
      expect(settled.status).toBe('rejected')
      expect(settled.status === 'rejected' ? String(settled.reason) : '').toMatch(/failed: 503 Service Unavailable/u)
      expect(existsSync(out)).toBe(false)
    })
  })
})
