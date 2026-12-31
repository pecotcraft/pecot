// GitHub の公開スキーマのうち、Issue の作成に関する部分。schema-stub.mjs が返す内容にする。
export interface PublicSchema {
  readonly status: number
  readonly sdl: string
  readonly openapi: string
}

/**
CreateIssueInput に issueFields の項目がある公開スキーマ。status が 200 以外なら、取得先がエラーを返す
*/
export function publicSchema(issueFields: readonly string[], status = 200): PublicSchema {
  const sdl = [
    'type Issue { id: ID! }',
    `input CreateIssueInput { ${issueFields.map(field => `${field}: String`).join(' ')} }`,
    'type Mutation { noop: Issue }',
  ].join('\n')
  const openapi = JSON.stringify({ paths: { '/repos/{owner}/{repo}/issues': { post: { requestBody: { content: { 'application/json': { schema: { properties: { title: {} } } } } } } } } })
  return { status, sdl, openapi }
}
