/**
@module-tag component
*/
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { validateDefinitions } from '../src/domain/validate.js'
import { loadJson, loadYaml } from '../src/infra/load.js'
import { givenStepSync, thenStepSync, whenStep } from '../../living-docs/src/vitest/step.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const VALID = path.join(import.meta.dirname, 'fixtures', 'valid', 'plugins', 'pecot-tools', 'interface')

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function record(value: unknown): Record<string, unknown> {
  if (!isRecord(value)) throw new TypeError('record expected')
  return value
}

// hints が undefined なら、mcp.annotations そのものを消す
async function check(id: string, hints: Record<string, unknown> | undefined, kinds: readonly string[], isIdempotent: boolean): Promise<string[]> {
  const generated = await loadJson(path.join(VALID, 'generated.json'))
  const authored = await loadYaml(path.join(VALID, 'authored.yaml'))
  if (generated.kind !== 'ok' || authored.kind !== 'ok') throw new Error('fixture must load')
  const generatedData = record(structuredClone(generated.data))
  const authoredData = record(structuredClone(authored.data))
  const entries = generatedData['entries']
  if (!Array.isArray(entries)) throw new TypeError('entries expected')
  for (const item of entries) {
    if (record(item)['id'] !== id) continue
    const mcp = record(record(item)['mcp'])
    if (hints === undefined) delete mcp['annotations']
    else mcp['annotations'] = hints
  }
  const target = record(record(authoredData['entries'])[id])
  target['effects'] = kinds.map(kind => ({ target: 'aws', kind, what: 'x' }))
  target['idempotent'] = isIdempotent
  return validateDefinitions([{
    name: 'pecot-tools', root: 'plugins/pecot-tools', dirExists: true, mode: 'partial', sources: [],
    generated: { kind: 'ok', data: generatedData }, authored: { kind: 'ok', data: authoredData },
  }]).map(finding => `${finding.scope ?? ''}: ${finding.reason}`)
}

describe('effects against mcp.annotations', () => {
  it('MCP の annotations のヒントと effects が合っていると、定義書の検証を通す', async () => {
    await explains('定義書の `effects` と、MCP の `annotations` のヒントの整合を検証するテストです。`readOnlyHint` などのヒントが `effects` の種類と合っている場合に、検証エラーが出ないことを確認します。')
    givenStepSync('作用が write と destructive で、ヒントの合う項目がある', () => 'PT-AWS-S3-CP')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-CP', { readOnlyHint: false, destructiveHint: true, idempotentHint: false }, ['write', 'destructive'], false))
    thenStepSync('検証エラーを返さない', () => {
      expect(found).toEqual([])
    })
  })

  it('readOnlyHint が true なのに effects に destructive があると、検証エラーにする', async () => {
    await explains('定義書の `effects` と、MCP の `annotations` のヒントの整合を検証するテストです。`effects` へ `destructive` を含め、`readOnlyHint` を `true` に指定した場合、食い違いを示す検証エラーが出ることを確認します。')
    givenStepSync('作用に destructive があり、readOnlyHint が true の項目がある', () => 'PT-AWS-S3-LS')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-LS', { readOnlyHint: true, destructiveHint: true, idempotentHint: true }, ['read', 'destructive'], true))
    thenStepSync('食い違いを示す検証エラーを返す', () => {
      expect(found)
        .toEqual(['PT-AWS-S3-LS: effects has kind "destructive" but annotations.readOnlyHint is true'])
    })
  })

  it('effects が read だけなのに readOnlyHint が false だと、検証エラーにする', async () => {
    await explains('定義書の `effects` と、MCP の `annotations` のヒントの整合を検証するテストです。`effects` を `read` だけにして `readOnlyHint` を `false` にした場合、食い違いを示す検証エラーが出ることを確認します。')
    givenStepSync('作用が read だけで、readOnlyHint が false の項目がある', () => 'PT-AWS-S3-LS')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-LS', { readOnlyHint: false }, ['read'], true))
    thenStepSync('食い違いを示す検証エラーを返す', () => {
      expect(found)
        .toEqual(['PT-AWS-S3-LS: effects has no kind "write" or "destructive" but annotations.readOnlyHint is false'])
    })
  })

  it('effects が write だけなら、destructiveHint が false でも検証を通す', async () => {
    await explains('定義書の `effects` と、MCP の `annotations` のヒントの整合を検証するテストです。`effects` が `read` と `write` だけの場合に、`destructiveHint` が `false` でも検証エラーが出ないことを確認します。')
    givenStepSync('作用が read と write だけで、destructiveHint が false の項目がある', () => 'PT-AWS-S3-CP')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-CP', { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, ['read', 'write'], true))
    thenStepSync('検証エラーを返さない', () => {
      expect(found).toEqual([])
    })
  })

  it('effects に destructive が無いのに destructiveHint が true だと、検証エラーにする', async () => {
    await explains('定義書の `effects` と、MCP の `annotations` のヒントの整合を検証するテストです。`effects` が `destructive` を持たず、`destructiveHint` が `true` の場合に、食い違いを示す検証エラーが出ることを確認します。')
    givenStepSync('作用が write だけで、destructiveHint が true の項目がある', () => 'PT-AWS-S3-CP')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-CP', { readOnlyHint: false, destructiveHint: true, idempotentHint: true }, ['write'], true))
    thenStepSync('destructive が無いのに destructiveHint が true だという検証エラーを返す', () => {
      expect(found)
        .toEqual(['PT-AWS-S3-CP: effects has no kind "destructive" but annotations.destructiveHint is true'])
    })
  })

  it('effects に destructive があるのに destructiveHint が false だと、検証エラーにする', async () => {
    await explains('定義書の `effects` と、MCP の `annotations` のヒントの整合を検証するテストです。`effects` が `destructive` を持ち、`destructiveHint` が `false` の場合に、食い違いを示す検証エラーが出ることを確認します。')
    givenStepSync('作用が write と destructive で、destructiveHint が false の項目がある', () => 'PT-AWS-S3-CP')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-CP', { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, ['write', 'destructive'], true))
    thenStepSync('destructive があるのに destructiveHint が false だという検証エラーを返す', () => {
      expect(found)
        .toEqual(['PT-AWS-S3-CP: effects has kind "destructive" but annotations.destructiveHint is false'])
    })
  })

  it('idempotentHint が idempotent と食い違うと、検証エラーにする', async () => {
    await explains('定義書の `idempotent` と、MCP の `annotations` のヒントの整合を検証するテストです。`idempotentHint` が `true` で `idempotent` が `false` の場合に、食い違いを示す検証エラーが出ることを確認します。')
    givenStepSync('idempotent が false で、idempotentHint が true の項目がある', () => 'PT-AWS-S3-CP')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-CP', { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, ['write'], false))
    thenStepSync('食い違いを示す検証エラーを返す', () => {
      expect(found)
        .toEqual(['PT-AWS-S3-CP: idempotent is false but annotations.idempotentHint is true'])
    })
  })

  it('書き込む項目が 3 つのヒントのどれかを持たないと、持たないヒントごとの検証エラーを返す', async () => {
    await explains('MCP の `annotations` のヒントの抜けを検証するテストです。`write` か `destructive` の作用を持つ項目でヒントが存在しない場合、3 つのヒントの抜けがそれぞれ検証エラーになることを確認します。')
    const expected = givenStepSync('書き込む項目の、3 つのヒントの抜けを示す検証エラーの一覧がある', () => [
      'PT-AWS-S3-CP: annotations.readOnlyHint is missing',
      'PT-AWS-S3-CP: effects has kind "write" but annotations.destructiveHint is missing',
      'PT-AWS-S3-CP: effects has kind "write" but annotations.idempotentHint is missing',
    ])
    const [empty, absent] = await whenStep('ヒントが空の項目と、annotations の無い項目で、定義書を検証する', async () => [
      await check('PT-AWS-S3-CP', {}, ['write', 'destructive'], false),
      await check('PT-AWS-S3-CP', undefined, ['write', 'destructive'], false),
    ])
    thenStepSync('どちらも、持たないヒントごとの検証エラーを返す', () => {
      expect(empty).toEqual(expected)
      expect(absent).toEqual(expected)
    })
  })

  it('読むだけの項目がヒントを持たないと、readOnlyHint の抜けだけを検証エラーにする', async () => {
    await explains('MCP の `annotations` のヒントの抜けを検証するテストです。`effects` が `read` だけの項目がヒントを持たない場合に、`readOnlyHint` の抜けだけが検証エラーになることを確認します。')
    givenStepSync('作用が read だけで、ヒントの無い項目がある', () => 'PT-AWS-S3-LS')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-LS', {}, ['read'], true))
    thenStepSync('readOnlyHint の抜けだけを検証エラーにする', () => {
      expect(found).toEqual(['PT-AWS-S3-LS: annotations.readOnlyHint is missing'])
    })
  })

  it('読むだけの項目は、readOnlyHint だけを持てば、destructiveHint・idempotentHint の抜けを検証エラーにしない', async () => {
    await explains('MCP の `annotations` のヒントの抜けを検証するテストです。`effects` が `read` だけの項目が `readOnlyHint` だけを持つ場合に、検証エラーが出ないことを確認します。')
    givenStepSync('作用が read だけで、readOnlyHint だけを持つ項目がある', () => 'PT-AWS-S3-LS')
    const found = await whenStep('定義書を検証する', () => check('PT-AWS-S3-LS', { readOnlyHint: true }, ['read'], true))
    thenStepSync('検証エラーを返さない', () => {
      expect(found).toEqual([])
    })
  })
})
