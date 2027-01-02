/**
@module-tag component
*/
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { JsonValue } from '@pecot/workflow-core/domain/python-format.js'
import { extractIssueSurface, fetchIssueSurfaceSources, GRAPHQL_SCHEMA_URL, restDescriptionUrl } from '../src/infra/issue-surface.js'
import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStep, givenStepSync, thenStep, thenStepSync, whenStep, whenStepSync } from './_helpers/step.js'

testFeature('CI-COMMAND-ISSUE_SURFACE_EXTRACT')

// 公開スキーマの SDL の抜粋。範囲の外の型・項目・mutation も混ぜる
const SDL = `
directive @possibleTypes(concreteTypes: [String!]!, abstractType: String) on INPUT_FIELD_DEFINITION | ARGUMENT_DEFINITION

type Issue { id: ID! }

input CreateIssueInput {
  title: String!
  repositoryId: ID! @possibleTypes(concreteTypes: ["Repository"])
  parentIssueId: ID @possibleTypes(concreteTypes: ["Issue"])
  body: String
}

input UpdateIssueInput {
  id: ID! @possibleTypes(concreteTypes: ["Issue"])
  title: String
}

input ProjectV2FieldValue {
  text: String
  date: Date
}

input AddLabelsToLabelableInput {
  labelableId: ID! @possibleTypes(concreteTypes: ["Discussion", "Issue", "PullRequest"], abstractType: "Labelable")
  labelIds: [ID!]!
}

input CreateIssueTypeInput {
  ownerId: ID! @possibleTypes(concreteTypes: ["Organization"])
  name: String!
}

input AddBlockedByInput {
  issueId: ID! @possibleTypes(concreteTypes: ["Issue"])
  blockingIssueId: ID! @possibleTypes(concreteTypes: ["Issue"])
}

input UpdatePullRequestInput {
  pullRequestId: ID! @possibleTypes(concreteTypes: ["PullRequest"])
}

enum ProjectV2FieldType { TEXT ITERATION }
enum ProjectV2CustomFieldType { TEXT }
enum IssueFieldDataType { NUMBER DATE }
enum IssueState { OPEN CLOSED }

type Mutation {
  updateIssue(input: UpdateIssueInput!): Issue
  addLabelsToLabelable(input: AddLabelsToLabelableInput!): Issue
  createIssueType(input: CreateIssueTypeInput!): Issue
  createIssue(input: CreateIssueInput!): Issue
  addBlockedBy(input: AddBlockedByInput!): Issue
  updatePullRequest(input: UpdatePullRequestInput!): Issue
  noInput: Issue
  unknownInput(input: MissingInput!): Issue
}
`

const EMPTY_SDL = 'type Query { ok: Boolean }'

const CREATE_PATH = '/repos/{owner}/{repo}/issues'

const REST_URL = 'https://raw.githubusercontent.com/github/rest-api-description/main/descriptions/api.github.com/api.github.com.2022-11-28.json'

function openapiOf(requestBody: JsonValue, components: JsonValue = {}): JsonValue {
  return {
    paths: {
      [CREATE_PATH]: { get: {}, post: { requestBody } },
      '/repos/{owner}/{repo}/pulls': { post: { requestBody: { content: { 'application/json': { schema: { properties: { head: {} } } } } } } },
    },
    components,
  }
}

const INLINE_BODY: JsonValue = { content: { 'application/json': { schema: { type: 'object', properties: { title: {}, labels: {}, assignee: {} } } } } }

const SDL_ITEMS = [
  'graphql:CreateIssueInput.body',
  'graphql:CreateIssueInput.parentIssueId',
  'graphql:CreateIssueInput.repositoryId',
  'graphql:CreateIssueInput.title',
  'graphql:ProjectV2FieldValue.date',
  'graphql:ProjectV2FieldValue.text',
  'graphql:UpdateIssueInput.id',
  'graphql:UpdateIssueInput.title',
  'graphql:enum:IssueFieldDataType.DATE',
  'graphql:enum:IssueFieldDataType.NUMBER',
  'graphql:enum:ProjectV2CustomFieldType.TEXT',
  'graphql:enum:ProjectV2FieldType.ITERATION',
  'graphql:enum:ProjectV2FieldType.TEXT',
  'graphql:mutation:addBlockedBy',
  'graphql:mutation:createIssue',
  'graphql:mutation:updateIssue',
]

const REST_ITEMS = [
  'rest:POST /repos/{owner}/{repo}/issues#assignee',
  'rest:POST /repos/{owner}/{repo}/issues#labels',
  'rest:POST /repos/{owner}/{repo}/issues#title',
]

function stubFetch(responses: ReadonlyMap<string, Response>): string[] {
  const requested: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    requested.push(url)
    const response = responses.get(url)
    return Promise.resolve(response ?? new Response('missing', { status: 404, statusText: 'Not Found' }))
  })
  return requested
}

// 呼び出しが投げた例外を返す。投げなければ undefined
function thrownBy(call: () => unknown): unknown {
  try {
    call()
  }
  catch (error) {
    return error
  }
  return undefined
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('extractIssueSurface', () => {
  it('対象の型の項目と値、Issue を対象にする mutation、REST の起票の本文の項目を、コードポイントの順に返す', async () => {
    await explains('GitHub の SDL と OpenAPI から Issue に関する項目を取り出す `extractIssueSurface` のテストです。対象の型の項目と enum の値、`mutation`、REST の項目を、`graphql:` と `rest:` の ID にして、コードポイント順に返すことを確認します。')
    givenStepSync('対象の型・mutation を含む SDL と、起票の本文を持つ OpenAPI がある', () => SDL)
    const items = whenStepSync('extractIssueSurface を呼び出す', () => extractIssueSurface(SDL, openapiOf(INLINE_BODY)))
    thenStepSync('対象の項目をコードポイントの順に返す', () => {
      expect(items).toEqual([...SDL_ITEMS, ...REST_ITEMS])
    })
  })

  it('ID の項目が Issue だけを受ける mutation を取り出し、Issue 以外の型も受ける mutation と、Organization を対象にする mutation は取り出さない', async () => {
    await explains('`extractIssueSurface` が取り出す `mutation` のテストです。`addBlockedBy`・`createIssue`・`updateIssue` を取り出し、`addLabelsToLabelable` などは取り出さないことを確認します。')
    givenStepSync('Issue 以外も対象にする mutation を含む SDL がある', () => SDL)
    const mutations = whenStepSync('extractIssueSurface を呼び出し、mutation の項目を抽出する', () => extractIssueSurface(SDL, openapiOf(INLINE_BODY)).filter(id => id.startsWith('graphql:mutation:')))
    thenStepSync('Issue だけを受ける mutation を返し、ほかの mutation を返さない', () => {
      expect(mutations).toEqual(['graphql:mutation:addBlockedBy', 'graphql:mutation:createIssue', 'graphql:mutation:updateIssue'])
    })
  })

  it('対象の外の型と、ほかの REST の path の項目を出力しない', async () => {
    await explains('`extractIssueSurface` の対象外のテストです。`IssueState` などの対象外の型と、`/pulls` などほかの REST の path の項目が、結果に含まれないことを確認します。')
    givenStepSync('対象の外の型とほかの REST の path を含む SDL と OpenAPI がある', () => SDL)
    const excluded = whenStepSync('extractIssueSurface を呼び出し、対象外の項目を抽出する', () => extractIssueSurface(SDL, openapiOf(INLINE_BODY)).filter(id => /IssueState|AddLabelsToLabelableInput|CreateIssueTypeInput|#head$/u.test(id)))
    thenStepSync('対象外の項目が 1 つも無い', () => {
      expect(excluded).toEqual([])
    })
  })

  it('requestBody と schema が $ref のとき、components をたどって本文の項目を読む', async () => {
    await explains('OpenAPI の `requestBody` と `schema` が `$ref` の場合の `extractIssueSurface` のテストです。`components` をたどって、`body` と `type` を REST の起票の本文の項目として取り出すことを確認します。')
    const components = givenStepSync('requestBody と schema を $ref で参照する OpenAPI の components がある', (): JsonValue => ({
      requestBodies: { create: { content: { 'application/json': { schema: { $ref: '#/components/schemas/issue-create' } } } } },
      schemas: { 'issue-create': { properties: { body: {}, type: {} } } },
    }))
    const items = whenStepSync('extractIssueSurface を呼び出す', () => extractIssueSurface(EMPTY_SDL, openapiOf({ $ref: '#/components/requestBodies/create' }, components)))
    thenStepSync('components をたどって本文の項目を返す', () => {
      expect(items).toEqual(['rest:POST /repos/{owner}/{repo}/issues#body', 'rest:POST /repos/{owner}/{repo}/issues#type'])
    })
  })

  it('対象の型と Mutation が SDL に存在しない場合は、エラーにせず、その型の項目を出力しない', async () => {
    await explains('対象の型と `Mutation` を含まない SDL を渡した場合の `extractIssueSurface` のテストです。例外を発生させず、REST の項目だけを返すことを確認します。')
    givenStepSync('対象の型と Mutation を含まない SDL がある', () => EMPTY_SDL)
    const items = whenStepSync('extractIssueSurface を呼び出す', () => extractIssueSurface(EMPTY_SDL, openapiOf(INLINE_BODY)))
    thenStepSync('例外を発生させず REST の項目だけを返す', () => {
      expect(items).toEqual(REST_ITEMS)
    })
  })

  it.for([
    { name: 'path が存在しない', openapi: { paths: {} } },
    { name: 'paths が存在しない', openapi: {} },
    { name: 'post が存在しない', openapi: { paths: { [CREATE_PATH]: { get: {} } } } },
    { name: 'JSON の本文が存在しない', openapi: openapiOf({ content: { 'text/plain': {} } }) },
    { name: 'properties が存在しない', openapi: openapiOf({ content: { 'application/json': { schema: { type: 'string' } } } }) },
    { name: '$ref の先が存在しない', openapi: openapiOf({ $ref: '#/components/requestBodies/missing' }) },
    { name: '$ref が文書の外を指す', openapi: openapiOf({ $ref: 'other.json#/components/requestBodies/create' }) },
  ] satisfies { name: string, openapi: JsonValue }[])('OpenAPI の $name 場合は、REST の項目を出力しない', async ({ openapi }) => {
    await explains('OpenAPI が起票の定義を持たない場合の `extractIssueSurface` のテストです。path・`post`・JSON の本文・`properties` が存在しない場合と、`$ref` の参照先が存在しない場合や文書の外を指す場合のどれでも、REST の項目を出力しないことを確認します。')
    givenStepSync('起票の定義を持たない OpenAPI がある', () => openapi)
    const items = whenStepSync('extractIssueSurface を呼び出す', () => extractIssueSurface(EMPTY_SDL, openapi))
    thenStepSync('REST の項目を返さない', () => {
      expect(items).toEqual([])
    })
  })

  it('$ref の JSON Pointer の ~1 と ~0 を、/ と ~ に戻してたどる', async () => {
    await explains('`$ref` の JSON Pointer を解決する `extractIssueSurface` のテストです。`~1` を `/`、`~0` を `~` に戻して `components` をたどり、`milestone` を REST の項目として取り出すことを確認します。')
    const { components, body } = givenStepSync('名前に / と ~ を含む schema を JSON Pointer で参照する OpenAPI がある', (): { components: JsonValue, body: JsonValue } => ({
      components: { schemas: { 'a/b~c': { properties: { milestone: {} } } } },
      body: { content: { 'application/json': { schema: { $ref: '#/components/schemas/a~1b~0c' } } } },
    }))
    const items = whenStepSync('extractIssueSurface を呼び出す', () => extractIssueSurface(EMPTY_SDL, openapiOf(body, components)))
    thenStepSync('~1 と ~0 を戻してたどり、milestone の項目を返す', () => {
      expect(items).toEqual(['rest:POST /repos/{owner}/{repo}/issues#milestone'])
    })
  })

  it('SDL の構文が誤っている場合は、graphql の parse の例外を送出する', async () => {
    await explains('構文が誤っている SDL を渡した場合の `extractIssueSurface` のテストです。graphql の `parse` が投げる `Syntax Error` の例外が、そのまま発生することを確認します。')
    const invalidSdl = givenStepSync('構文が誤っている SDL がある', () => 'input {')
    const thrown = whenStepSync('extractIssueSurface を呼び出す', () => thrownBy(() => extractIssueSurface(invalidSdl, {})))
    thenStepSync('graphql の Syntax Error の例外が発生する', () => {
      expect(String(thrown)).toMatch(/Syntax Error/u)
    })
  })
})

describe('restDescriptionUrl', () => {
  it('版を、rest-api-description のその版のファイルを指す URL にする', async () => {
    await explains('OpenAPI の取得先を作成する `restDescriptionUrl` のテストです。版 `2022-11-28` を渡した場合に、`rest-api-description` のその版のファイルを指す URL を返すことを確認します。')
    const version = givenStepSync('OpenAPI の版 2022-11-28 がある', () => '2022-11-28')
    const url = whenStepSync('restDescriptionUrl を呼び出す', () => restDescriptionUrl(version))
    thenStepSync('その版のファイルを指す URL を返す', () => {
      expect(url).toBe(REST_URL)
    })
  })
})

describe('fetchIssueSurfaceSources', () => {
  it('SDL と指定した版の OpenAPI を取得し、本文と、取得元の URL・版・日時を返す', async () => {
    await explains('GitHub の SDL と OpenAPI を取得する `fetchIssueSurfaceSources` のテストです。2 つの URL へ要求を送り、SDL の本文と解析した OpenAPI、取得元の URL・版・取得日時を返すことを確認します。')
    const requested = await givenStep('時刻を固定し、SDL と OpenAPI を返す取得先がある', () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(new Date('2026-11-25T01:02:03.000Z'))
      return stubFetch(new Map([
        [GRAPHQL_SCHEMA_URL, new Response('type Query { ok: Boolean }')],
        [REST_URL, new Response('{"paths":{}}')],
      ]))
    })
    const fetched = await whenStep('版 2022-11-28 を指定して fetchIssueSurfaceSources を呼び出す', async () => await fetchIssueSurfaceSources('2022-11-28'))
    await thenStep('2 つの URL へ要求し、本文と取得元の URL・版・日時を返す', () => {
      expect(new Set(requested)).toEqual(new Set([GRAPHQL_SCHEMA_URL, REST_URL]))
      expect(fetched).toEqual({
        sdl: 'type Query { ok: Boolean }',
        openapi: { paths: {} },
        sources: { graphql: GRAPHQL_SCHEMA_URL, rest: REST_URL, rest_api_version: '2022-11-28', fetched_at: '2026-11-25T01:02:03.000Z' },
      })
    })
  })

  it('HTTP の取得に失敗した場合は、URL と状態を含む例外を送出する', async () => {
    await explains('OpenAPI の取得が失敗する場合の `fetchIssueSurfaceSources` のテストです。HTTP の状態が `404` の場合に、`GET <URL> failed: 404 Not Found` のメッセージで例外が発生することを確認します。')
    await givenStep('OpenAPI の取得先が 404 を返す', () => stubFetch(new Map([[GRAPHQL_SCHEMA_URL, new Response('type Query { ok: Boolean }')]])))
    const [settled] = await whenStep('存在しない版を指定して fetchIssueSurfaceSources を呼び出す', async () => await Promise.allSettled([fetchIssueSurfaceSources('2099-01-01')]))
    await thenStep('URL と状態を含む例外が発生する', () => {
      expect(settled.status).toBe('rejected')
      expect(settled.status === 'rejected' ? String(settled.reason) : '').toContain(`GET ${restDescriptionUrl('2099-01-01')} failed: 404 Not Found`)
    })
  })

  it('OpenAPI が JSON でない場合は、例外を送出する', async () => {
    await explains('OpenAPI の本文が JSON でない場合の `fetchIssueSurfaceSources` のテストです。取得した本文を JSON として読めないときに、例外が発生することを確認します。')
    await givenStep('JSON でない OpenAPI の本文を返す取得先がある', () => stubFetch(new Map([[GRAPHQL_SCHEMA_URL, new Response('type Query { ok: Boolean }')], [REST_URL, new Response('{')]])))
    const [settled] = await whenStep('fetchIssueSurfaceSources を呼び出す', async () => await Promise.allSettled([fetchIssueSurfaceSources('2022-11-28')]))
    await thenStep('例外が発生する', () => {
      expect(settled.status).toBe('rejected')
      expect(settled.status === 'rejected' ? settled.reason : undefined).toBeInstanceOf(Error)
    })
  })
})
