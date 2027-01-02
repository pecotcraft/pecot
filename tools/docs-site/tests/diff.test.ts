/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'
import { diffGenerated, formatStale } from '../src/domain/diff.js'
import { generatedFileSchema } from '../src/domain/schema.js'
import type { GeneratedFile } from '../src/domain/schema.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../living-docs/src/vitest/step.js'
import { explains } from '../../living-docs/src/vitest/explains.js'
import { testFeature } from '../../living-docs/src/vitest/test-feature.js'

testFeature('DOCS_SITE-COMMAND-INTERFACE_SPEC')

const NAMES = { separator: ' ', positions: [[{ word: 'issue', meaning: 'Issue' }], [{ word: 'show', meaning: 'show one', read_only: true }]], rest: false }

function file(entries: readonly object[], header: object = {}): GeneratedFile {
  return generatedFileSchema.parse({ format: 1, plugin: 'pecot-workflow', prefix: 'PW', names: NAMES, entries, ...header })
}

function entry(id: string, input: object, extra: object = {}): object {
  return {
    id, name: id.toLowerCase(), description: 'x', surfaces: { mcp: { tool: 'x' } }, hidden: false, deprecated: false,
    input: { type: 'object', properties: input, required: [] }, ...extra,
  }
}

function required(names: readonly string[]): object {
  return { input: { type: 'object', properties: {}, required: names } }
}

describe('diffGenerated', () => {
  it('同じ内容の generated.json を比べると、差を返さない', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。同じ内容のファイルを比較した場合に、空の配列を返すことを確認します。')
    const same = givenStepSync('同じ内容の generated.json がある', () => file([entry('PW-A', { a: { type: 'string' } })]))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(same, same))
    thenStepSync('空の配列を返す', () => {
      expect(diff).toEqual([])
    })
  })

  it('入力のプロパティの追加・default の変更・削除があると、それぞれの差の行を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。入力のプロパティが追加・削除された場合と `default` が変わった場合に、項目の ID とフィールドのパスを含む差の行を返すことを確認します。')
    const { before, after } = givenStepSync('入力のプロパティの追加・default の変更・削除がある 2 つの版がある', () => ({
      before: file([entry('PW-ISSUE-CREATE', { draft: { type: 'boolean', default: false }, gone: { type: 'string' } })]),
      after: file([entry('PW-ISSUE-CREATE', { draft: { type: 'boolean', default: true }, label: { type: 'string' } })]),
    }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('項目の ID とフィールドのパスを含む差の行を返す', () => {
      expect(diff).toEqual([
        'PW-ISSUE-CREATE: input.properties.draft.default: false -> true',
        'PW-ISSUE-CREATE: input.properties.gone: removed',
        'PW-ISSUE-CREATE: input.properties.label: added',
      ])
    })
  })

  it('項目の追加と削除があると、id の順に差の行を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。項目が追加された場合と削除された場合に、項目の ID の順で `added` と `removed` の行を返すことを確認します。')
    const { before, after } = givenStepSync('項目の追加と削除がある 2 つの版がある', () => ({
      before: file([entry('PW-B', {}), entry('PW-C', {})]),
      after: file([entry('PW-A', {}), entry('PW-B', {})]),
    }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('ID の順に added と removed の行を返す', () => {
      expect(diff).toEqual(['PW-A: entry: added', 'PW-C: entry: removed'])
    })
  })

  it('配列の要素が変わって増えると、添字で対応づけて、変わった要素と増えた要素の差の行を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。配列の要素が変わり、さらに増えた場合に、添字ごとに変更と追加の差の行が返ることを確認します。')
    const { before, after } = givenStepSync('配列の要素が変わり、後の版で要素の数が増える 2 つの版がある', () => ({
      before: file([entry('PW-A', {}, required(['a', 'b']))]),
      after: file([entry('PW-A', {}, required(['a', 'c', 'd']))]),
    }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('添字ごとに、変更と added の差の行を返す', () => {
      expect(diff).toEqual(['PW-A: input.required[1]: "b" -> "c"', 'PW-A: input.required[2]: added'])
    })
  })

  it('配列の要素が変わって減ると、添字で対応づけて、変わった要素と減った要素の差の行を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。配列の要素が変わり、さらに減った場合に、添字ごとに変更と削除の差の行が返ることを確認します。')
    const { before, after } = givenStepSync('配列の要素が変わり、後の版で要素の数が減る 2 つの版がある', () => ({
      before: file([entry('PW-A', {}, required(['a', 'c', 'd']))]),
      after: file([entry('PW-A', {}, required(['a', 'b']))]),
    }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('添字ごとに、変更と removed の差の行を返す', () => {
      expect(diff).toEqual(['PW-A: input.required[1]: "c" -> "b"', 'PW-A: input.required[2]: removed'])
    })
  })

  it('値の型が変わると、変更前と変更後の値を含む差の行を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。`default` が数値から配列へ変わった場合に、変更前と変更後の値を示す差の行を返すことを確認します。')
    const { before, after } = givenStepSync('default が数値から配列に変わる 2 つの版がある', () => ({
      before: file([entry('PW-A', { a: { type: 'string', default: 1 } })]),
      after: file([entry('PW-A', { a: { type: 'string', default: [1] } })]),
    }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('変更前と変更後の値を含む差の行を返す', () => {
      expect(diff).toEqual(['PW-A: input.properties.a.default: 1 -> [1]'])
    })
  })

  it('ファイルの先頭の項目が変わると、file の行で差を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。先頭の `prefix` が変わった場合に、`file: prefix:` で始まる差の行を返すことを確認します。')
    const { before, after } = givenStepSync('prefix が違う 2 つの版がある', () => ({ before: file([]), after: file([], { prefix: 'PV' }) }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('file の行で差を返す', () => {
      expect(diff).toEqual(['file: prefix: "PW" -> "PV"'])
    })
  })

  it('names の語の追加と read_only の削除があると、names のパスを含む差の行を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。コマンド名の語彙（`names`）に語が追加された場合と `read_only` が削除された場合に、`names.positions` 以下のパスを含む差の行を返すことを確認します。')
    const after = givenStepSync('語を追加し、read_only を削除したコマンド名の語彙がある', () => ({ ...NAMES, positions: [[{ word: 'issue', meaning: 'Issue' }, { word: 'pr', meaning: 'PR' }], [{ word: 'show', meaning: 'show one' }]] }))
    const diff = whenStepSync('語彙を変えた版と元の版の差を求める', () => diffGenerated(file([]), file([], { names: after })))
    thenStepSync('names のパスを含む差の行を返す', () => {
      expect(diff).toEqual([
        'file: names.positions[0][1]: added',
        'file: names.positions[1][0].read_only: removed',
      ])
    })
  })
})

describe('diffGenerated の resources', () => {
  const RESOURCE = { uri: 'pecot-template://issue/task', name: 'issue-task', mimeType: 'text/markdown' }

  it('resources の要素の値が変わり、要素が増えると、file の行で変更と追加の差を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。`resources` の要素の値が変わり、要素が追加された場合に、`file: resources[…]` の形の変更と追加の差の行を返すことを確認します。')
    const { before, after } = givenStepSync('resources の要素の変更と追加がある 2 つの版がある', () => ({
      before: file([], { resources: [RESOURCE] }),
      after: file([], { resources: [{ ...RESOURCE, mimeType: 'text/plain' }, { uri: 'pecot-template://pr/default', name: 'pr-default' }] }),
    }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('file: resources[…] の形の、変更と追加の差の行を返す', () => {
      expect(diff).toEqual([
        'file: resources[0].mimeType: "text/markdown" -> "text/plain"',
        'file: resources[1]: added',
      ])
    })
  })

  it('resources の要素がすべて無くなると、file の行で削除の差を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。`resources` の要素が削除された場合に、`file: resources[…]: removed` の差の行を返すことを確認します。')
    const { before, after } = givenStepSync('後の版で resources の要素が無い 2 つの版がある', () => ({ before: file([], { resources: [RESOURCE] }), after: file([]) }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('file: resources[…] の形の、削除の差の行を返す', () => {
      expect(diff).toEqual(['file: resources[0]: removed'])
    })
  })

  it('resources の要素が無い版に要素が加わると、file の行で追加の差を返す', async () => {
    await explains('`generated.json` の 2 つの版の差を求める `diffGenerated` のテストです。`resources` の要素が無い版に要素が追加された場合に、`file: resources[…]: added` の差の行を返すことを確認します。')
    const { before, after } = givenStepSync('前の版で resources の要素が無い 2 つの版がある', () => ({ before: file([]), after: file([], { resources: [RESOURCE] }) }))
    const diff = whenStepSync('2 つの版の差を求める', () => diffGenerated(before, after))
    thenStepSync('file: resources[…] の形の、追加の差の行を返す', () => {
      expect(diff).toEqual(['file: resources[0]: added'])
    })
  })
})

describe('formatStale', () => {
  it('差の行を字下げし、error の行と run の行で挟んで返す', async () => {
    await explains('古い `generated.json` を報告する `formatStale` のテストです。差の行がある場合に、2 つの空白で字下げした差の行を、`error:` の行と `run:` の行で挟んで返すことを確認します。')
    const lines = givenStepSync('差の行が 2 つある', () => ['PW-A: entry: added', 'PW-B: entry: removed'])
    const report = whenStepSync('古い generated.json を報告する行を作成する', () => formatStale('plugins/x/interface/generated.json', lines, 'do --write'))
    thenStepSync('字下げした差の行を、error の行と run の行で挟んで返す', () => {
      expect(report).toEqual([
        'error: plugins/x/interface/generated.json is stale',
        '  PW-A: entry: added',
        '  PW-B: entry: removed',
        '  run: do --write',
      ])
    })
  })

  it('差の行が存在しなくても、error の行と run の行を返す', async () => {
    await explains('古い `generated.json` を報告する `formatStale` のテストです。差の行が 0 件の場合でも、`error:` の行と `run:` の行の 2 行を返すことを確認します。')
    const lines = givenStepSync('差の行が無い', (): string[] => [])
    const report = whenStepSync('古い generated.json を報告する行を作成する', () => formatStale('f.json', lines, 'cmd'))
    thenStepSync('error の行と run の行を返す', () => {
      expect(report).toEqual(['error: f.json is stale', '  run: cmd'])
    })
  })
})
