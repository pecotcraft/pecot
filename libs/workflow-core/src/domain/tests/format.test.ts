/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { JSON_NULL } from '../json-null.js'
import { boardItemKey, extractFieldValueById, extractFieldValueByName, fieldNameById, fieldNamesWithValues, transformItems } from '../format.js'
import type { BoardItem } from '../format.js'
import type { JsonValue } from '../python-format.js'

testFeature('PA-ACTION-BOARD_SYNC')

type RawItem = Readonly<Record<string, JsonValue>>

const SAMPLE_RAW_ITEMS: readonly RawItem[] = [
  {
    id: 'item1',
    updatedAt: '2026-01-14T10:00:00Z',
    fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-workflow-test' }, name: 'Active' }] },
    content: {
      number: 100,
      title: 'Active Issue',
      state: 'OPEN',
      url: 'https://github.com/test/repo/issues/100',
      labels: { nodes: [{ name: 'bug' }, { name: 'urgent' }] },
      repository: { owner: { login: 'test' }, name: 'repo' },
    },
  },
  {
    id: 'item2',
    updatedAt: '2026-01-13T10:00:00Z',
    fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-workflow-test' }, name: 'Ready' }] },
    content: {
      number: 101,
      title: 'Ready Issue',
      state: 'OPEN',
      url: 'https://github.com/test/repo/issues/101',
      labels: { nodes: [] },
      repository: { owner: { login: 'test' }, name: 'repo' },
    },
  },
  {
    id: 'item3',
    updatedAt: '2026-01-12T10:00:00Z',
    fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-workflow-test' }, name: 'Backlog' }] },
    content: {
      number: 102,
      title: 'Backlog Issue',
      state: 'OPEN',
      url: 'https://github.com/test/repo/issues/102',
      labels: { nodes: [{ name: 'enhancement' }] },
      repository: { owner: { login: 'test' }, name: 'repo' },
    },
  },
  {
    id: 'item4',
    updatedAt: '2026-01-11T10:00:00Z',
    fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-workflow-test' }, name: 'Archived' }] },
    content: {
      number: 103,
      title: 'Done Issue',
      state: 'CLOSED',
      url: 'https://github.com/test/repo/issues/103',
      labels: { nodes: [{ name: 'bug' }] },
      repository: { owner: { login: 'test' }, name: 'repo' },
    },
  },
]

function firstItem(items: readonly BoardItem[]): BoardItem {
  const [item] = items
  if (item === undefined) throw new Error('item がありません')
  return item
}

describe('extractFieldValueByName', () => {
  it('名前の合うフィールドがあるとき、その値を返す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。指定した名前と一致するフィールドがある場合に、その値を返すことを確認します。')
    const item = givenStepSync('workflow のフィールドが Active の値を持つ Issue がある', () => ({ fieldValues: { nodes: [{ field: { name: 'pecot-workflow-test' }, name: 'Active' }] } }))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('Active を返す', () => {
      expect(value).toBe('Active')
    })
  })

  it('どのフィールドの名前も一致しない場合は、undefined を返す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。指定した名前と一致するフィールドが存在しない場合に、`undefined` を返すことを確認します。')
    const item = givenStepSync('名前が違うフィールドだけを持つ Issue がある', () => ({ fieldValues: { nodes: [{ field: { name: 'Priority' }, name: 'High' }] } }))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('値を返さない', () => {
      expect(value).toBeUndefined()
    })
  })

  it('fieldValues が空のとき、undefined を返す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。`fieldValues` のノードが空の場合に、`undefined` を返すことを確認します。')
    const item = givenStepSync('fieldValues のノードが空の Issue がある', () => ({ fieldValues: { nodes: [] } }))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('値を返さない', () => {
      expect(value).toBeUndefined()
    })
  })

  it('fieldValues が存在しない場合は、undefined を返す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。`fieldValues` が存在しない場合に、`undefined` を返すことを確認します。')
    const item = givenStepSync('fieldValues を持たない Issue がある', () => ({}))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('値を返さない', () => {
      expect(value).toBeUndefined()
    })
  })

  it('フィールド名の大文字と小文字を区別せずに探す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。フィールド名が大文字と小文字だけ異なる場合でも、一致するフィールドの値を返すことを確認します。')
    const item = givenStepSync('フィールド名が大文字だけで書かれた Issue がある', () => ({ fieldValues: { nodes: [{ field: { name: 'PECOT-WORKFLOW-TEST' }, name: 'Ready' }] } }))
    const value = whenStepSync('小文字の名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('Ready を返す', () => {
      expect(value).toBe('Ready')
    })
  })

  it('空のノードが混在していても、ワークフローのフィールドの値を取り出す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。空のノードが前後に混在している場合でも、一致するフィールドの値を取り出せることを確認します。')
    const item = givenStepSync('空のノードの間に workflow のフィールドを持つ Issue がある', () => ({ fieldValues: { nodes: [{}, {}, { field: { name: 'pecot-workflow-test' }, name: 'Active' }, {}] } }))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('Active を返す', () => {
      expect(value).toBe('Active')
    })
  })

  it('field が存在しないノードは、読み飛ばして取り出す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。`field` を持たないノードが先頭の場合に、そのノードを無視して、次の一致するフィールドの値を返すことを確認します。')
    const item = givenStepSync('field を持たないノードが先頭にある Issue がある', () => ({ fieldValues: { nodes: [{ name: 'SomeValue' }, { field: { name: 'pecot-workflow-test' }, name: 'Backlog' }] } }))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('先頭のノードを読み飛ばして Backlog を返す', () => {
      expect(value).toBe('Backlog')
    })
  })

  it('null のノードが含まれていても、エラーにならず取り出す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。ノードの一覧に `null` が含まれる場合でも、例外が発生せず、一致するフィールドの値を返すことを確認します。')
    const item = givenStepSync('ノードの一覧に null が含まれる Issue がある', () => ({ fieldValues: { nodes: [JSON_NULL, { field: { name: 'pecot-workflow-test' }, name: 'Done' }] } }))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('例外を発生させず Done を返す', () => {
      expect(value).toBe('Done')
    })
  })

  it('値の名前が null の場合は、最初に見つけた時点で未設定として返す', async () => {
    await explains('ボードの Issue から、フィールドの値を名前で取り出す、`extractFieldValueByName` のテストです。一致するフィールドが 2 つあり、先のフィールドの値の名前が `null` の場合に、後のフィールドは見ず、`undefined`（未設定）を返すことを確認します。')
    const item = givenStepSync('先のフィールドの値の名前が null で、後のフィールドの値が Active の Issue がある', () => ({ fieldValues: { nodes: [{ field: { name: 'pecot-workflow-test' }, name: JSON_NULL }, { field: { name: 'pecot-workflow-test' }, name: 'Active' }] } }))
    const value = whenStepSync('名前でフィールドの値を取り出す', () => extractFieldValueByName(item, 'pecot-workflow-test'))
    thenStepSync('後のフィールドは見ず、未設定として返す', () => {
      expect(value).toBeUndefined()
    })
  })
})

describe('extractFieldValueById', () => {
  it('名前に関係なく、ID が一致するフィールドの値を返す', async () => {
    await explains('ボードの Issue から、フィールドの値を ID で取り出す、`extractFieldValueById` のテストです。フィールドの名前が変更されていても、ID が一致するフィールドの値を返すことを確認します。')
    const item = givenStepSync('改名した workflow のフィールドと、別のフィールドを持つ Issue がある', () => ({ fieldValues: { nodes: [{}, { field: { id: 'F_other', name: 'pecot-status' }, name: 'Todo' }, { field: { id: 'F_wf', name: 'pecot-workflow-old' }, name: 'Ready' }] } }))
    const value = whenStepSync('ID でフィールドの値を取り出す', () => extractFieldValueById(item, 'F_wf'))
    thenStepSync('ID が一致するフィールドの値 Ready を返す', () => {
      expect(value).toBe('Ready')
    })
  })

  it('ID が一致するフィールドが存在しない場合は、undefined を返す', async () => {
    await explains('ボードの Issue から、フィールドの値を ID で取り出す、`extractFieldValueById` のテストです。ID が一致するフィールドが存在しない場合に、`undefined` を返すことを確認します。')
    const item = givenStepSync('ID なしで名前だけ F_wf のフィールドを持つ Issue がある', () => ({ fieldValues: { nodes: [{ field: { name: 'F_wf' }, name: 'Ready' }] } }))
    const value = whenStepSync('ID でフィールドの値を取り出す', () => extractFieldValueById(item, 'F_wf'))
    thenStepSync('値を返さない', () => {
      expect(value).toBeUndefined()
    })
  })
})

describe('fieldNameById', () => {
  it('値が入った最初の Item から、ID が一致するフィールドの現在の名前を返す', async () => {
    await explains('ID からフィールドの現在の名前を返す、`fieldNameById` のテストです。値が入っていない Item を飛ばし、値が入った最初の Item にある、ID が一致するフィールドの名前を返すことを確認します。')
    const items = givenStepSync('値のない Item と、値のある Item がある', () => [{ fieldValues: { nodes: [] } }, { fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-workflow-old' }, name: 'Ready' }] } }])
    const name = whenStepSync('ID からフィールドの現在の名前を求める', () => fieldNameById(items, 'F_wf'))
    thenStepSync('値が入った Item のフィールドの名前を返す', () => {
      expect(name).toBe('pecot-workflow-old')
    })
  })

  it('どの Item にも値が入っていない場合は、undefined を返す', async () => {
    await explains('ID からフィールドの現在の名前を返す、`fieldNameById` のテストです。どの Item にも値が入っていない場合に、`undefined` を返すことを確認します。')
    const items = givenStepSync('値が入っていない Item だけがある', () => [{ fieldValues: { nodes: [] } }])
    const name = whenStepSync('ID からフィールドの現在の名前を求める', () => fieldNameById(items, 'F_wf'))
    thenStepSync('名前を返さない', () => {
      expect(name).toBeUndefined()
    })
  })
})

describe('fieldNamesWithValues', () => {
  it('どれかの Item に値が入っている名前だけを、渡した名前の順に返す', async () => {
    await explains('値が入っているフィールドの名前を選ぶ、`fieldNamesWithValues` のテストです。渡した名前のうち、どれかの Item に値が入っているものだけを、渡した順に返すことを確認します。')
    const items = givenStepSync('size の値を持つ Item と、priority の値を持つ Item がある', () => [
      { fieldValues: { nodes: [{ field: { id: 'F_s', name: 'pecot-size' }, name: 'M' }] } },
      { fieldValues: { nodes: [{ field: { id: 'F_p', name: 'pecot-priority' }, name: 'High' }, {}] } },
    ])
    const names = whenStepSync('値が入っているフィールドの名前を選ぶ', () => fieldNamesWithValues(items, ['pecot-priority', 'pecot-size', 'pecot-other']))
    thenStepSync('値が入っている名前だけを、渡した順に返す', () => {
      expect(names).toEqual(['pecot-priority', 'pecot-size'])
    })
  })

  it('どの Item にも値が入っていない場合は、空の配列を返す', async () => {
    await explains('値が入っているフィールドの名前を選ぶ、`fieldNamesWithValues` のテストです。どの Item にも値が入っていない場合に、空の配列を返すことを確認します。')
    const items = givenStepSync('値が入っていない Item だけがある', () => [{ fieldValues: { nodes: [] } }])
    const names = whenStepSync('値が入っているフィールドの名前を選ぶ', () => fieldNamesWithValues(items, ['pecot-priority']))
    thenStepSync('空の配列を返す', () => {
      expect(names).toEqual([])
    })
  })
})

describe('transformItems', () => {
  it('GraphQL の項目を、workflow・title・番号・ラベルを持つ項目に変換する', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。GraphQL で取得した 4 件の項目を渡した場合に、`workflow`・`title`・Issue の番号・ラベルの一覧を持つ項目へ変換することを確認します。')
    const raw = givenStepSync('GraphQL で取得した 4 件の項目がある', () => SAMPLE_RAW_ITEMS)
    const items = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('4 件の項目を返す', () => {
      expect(items).toHaveLength(4)
    })
    thenStepSync('先頭の項目が workflow・title・番号・ラベルの一覧を持つ', () => {
      const item = firstItem(items)
      expect(item.workflow).toBe('Active')
      expect(item.title).toBe('Active Issue')
      expect(item.content.number).toBe(100)
      expect(item.content.labels).toEqual(['bug', 'urgent'])
    })
  })

  it('出力のキーを、id・workflow・lane・title・updatedAt・content の順に並べる', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。変換した項目を JSON へ出力した場合に、キーが `id`・`workflow`・`lane`・`title`・`updatedAt`・`content` の順に並ぶことを確認します。')
    const raw = givenStepSync('GraphQL で取得した 4 件の項目がある', () => SAMPLE_RAW_ITEMS)
    const [item] = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('JSON にした項目のキーが id・workflow・lane・title・updatedAt・content の順に並ぶ', () => {
      expect(JSON.stringify(item)).toBe(JSON.stringify({
        id: 'item1',
        workflow: 'Active',
        lane: JSON_NULL,
        title: 'Active Issue',
        updatedAt: '2026-01-14T10:00:00Z',
        content: {
          number: 100,
          state: 'OPEN',
          url: 'https://github.com/test/repo/issues/100',
          labels: ['bug', 'urgent'],
          repository: 'test/repo',
        },
      }))
    })
  })

  it('項目に値が存在しない場合は、JSON にすると null として出力する', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。`title` しかない項目を渡した場合に、存在しない値は `null`、`labels` は空の配列、`updatedAt` と `repository` は空文字で出力されることを確認します。')
    const raw = givenStepSync('title しかない項目がある', () => [{ id: 'x', content: { title: 't' } }])
    const [item] = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('JSON にすると、存在しない値は null、labels は空の配列、updatedAt と repository は空文字になる', () => {
      expect(JSON.stringify(item)).toBe('{"id":"x","workflow":null,"lane":null,"title":"t","updatedAt":"","content":{"number":null,"state":null,"url":null,"labels":[],"repository":""}}')
    })
  })

  it('Item に lane の値がある場合は、その名前を lane に設定する', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。Item に `lane` の値がある場合に、その名前が変換後の `lane` に入ることを確認します。')
    const raw = givenStepSync('lane の値が alpha の項目がある', () => [{ id: 'x', lane: { name: 'alpha' }, content: { title: 't' } }])
    const [item] = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('lane に alpha が入る', () => {
      expect(item?.lane).toBe('alpha')
    })
  })

  it('ラベルが存在しない場合は、labels を空の配列にする', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。ラベルを持たない項目を変換した場合に、`content.labels` が空の配列になることを確認します。')
    const raw = givenStepSync('ラベルを持たない項目を含む 4 件の項目がある', () => SAMPLE_RAW_ITEMS)
    const ready = whenStepSync('項目を変換して、Ready の項目を取り出す', () => transformItems(raw, 'F_wf').find(item => item.workflow === 'Ready'))
    thenStepSync('labels が空の配列になる', () => {
      expect(ready?.content.labels).toEqual([])
    })
  })

  it('content が存在しない項目は、変換せず除外する', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。下書きのように `content` が `null` の項目を渡した場合に、結果から除外されることを確認します。')
    const raw = givenStepSync('content が null の下書きの項目がある', () => [{ id: 'draft', fieldValues: { nodes: [] }, content: JSON_NULL }])
    const items = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('結果から除外する', () => {
      expect(items).toHaveLength(0)
    })
  })

  it('content が空の項目も、変換せず除外する', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。`content` が空のオブジェクトの項目を渡した場合に、結果から除外されることを確認します。')
    const raw = givenStepSync('content が空のオブジェクトの項目がある', () => [{ id: 'x', content: {} }])
    const items = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('結果から除外する', () => {
      expect(items).toHaveLength(0)
    })
  })

  it('不正なラベルのノードは、読み飛ばす', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。ラベルのノードに、名前がないものや名前が空文字のものが含まれる場合に、それらを除いた名前だけを `labels` に入れることを確認します。')
    const raw = givenStepSync('名前のないラベルと、名前が空文字のラベルを含む項目がある', () => [{
      id: 'item1',
      updatedAt: '2026-01-14T10:00:00Z',
      fieldValues: { nodes: [] },
      content: {
        number: 100,
        title: 'Test',
        state: 'OPEN',
        url: 'https://example.com',
        labels: { nodes: [{ name: 'valid' }, {}, { name: '' }, { other: 'field' }, { name: 'also-valid' }] },
      },
    }])
    const items = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('不正なラベルを除いた名前だけを labels に入れる', () => {
      expect(firstItem(items).content.labels).toEqual(['valid', 'also-valid'])
    })
  })

  it('空の fieldValue のノードがあっても、エラーにならず変換する', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。`fieldValues` に空のノードが含まれている場合でも、例外が発生せず、`workflow` の値を取り出せることを確認します。')
    const raw = givenStepSync('fieldValues に空のノードを含む項目がある', () => [{
      id: 'item1',
      updatedAt: '2026-01-14T10:00:00Z',
      fieldValues: { nodes: [{}, {}, { field: { id: 'F_wf', name: 'pecot-status' }, name: 'Active' }, {}] },
      content: { number: 100, title: 'Test', state: 'OPEN', url: 'https://example.com', labels: { nodes: [] } },
    }])
    const items = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('例外を発生させず、workflow の値 Active を取り出す', () => {
      expect(firstItem(items).workflow).toBe('Active')
    })
  })

  it('labels のフィールドが存在しなくても、エラーにならず変換する', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。`content` に `labels` が存在しない場合でも、例外が発生せず、`labels` が空の配列になることを確認します。')
    const raw = givenStepSync('content に labels が存在しない項目がある', () => [{
      id: 'item1',
      updatedAt: '2026-01-14T10:00:00Z',
      fieldValues: { nodes: [] },
      content: { number: 100, title: 'Test', state: 'OPEN', url: 'https://example.com' },
    }])
    const items = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('例外を発生させず、labels が空の配列になる', () => {
      expect(firstItem(items).content.labels).toEqual([])
    })
  })

  it('リポジトリの owner か名前が欠けている場合は、repository を空文字にする', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。`repository` に owner と名前のどちらか一方しかない場合に、変換後の `repository` が空文字になることを確認します。')
    const raw = givenStepSync('repository に owner しかない項目と、名前しかない項目がある', () => [
      { id: 'a', content: { number: 1, repository: { owner: { login: 'o' } } } },
      { id: 'b', content: { number: 2, repository: { name: 'n' } } },
    ])
    const items = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('どちらも repository が空文字になる', () => {
      expect(items.map(item => item.content.repository)).toEqual(['', ''])
    })
  })

  it('欠けているキーは、既定値にする（id・title・updatedAt は空文字、ほかは null）', async () => {
    await explains('GraphQL で取得したボードの項目を変換する、`transformItems` のテストです。必須ではないキーが欠けている項目を渡した場合に、`id`・`title`・`updatedAt` は空文字、`workflow`・`lane`・`state`・`url` は `null` になることを確認します。')
    const raw = givenStepSync('number しか持たない項目がある', () => [{ content: { number: 1 } }])
    const [item] = whenStepSync('項目を変換する', () => transformItems(raw, 'F_wf'))
    thenStepSync('id・title・updatedAt は空文字、ほかの欠けたキーは null になる', () => {
      expect(item).toEqual({ id: '', workflow: JSON_NULL, lane: JSON_NULL, title: '', updatedAt: '', content: { number: 1, state: JSON_NULL, url: JSON_NULL, labels: [], repository: '' } })
    })
  })
})

describe('boardItemKey', () => {
  it('owner/repo#N を小文字にして返し、要素が欠けている場合は undefined を返す', async () => {
    await explains('ボードの項目から判定の表を引くキーを作成する、`boardItemKey` のテストです。owner・リポジトリ名・番号がそろっている場合は `acme/app#5` のように小文字で返し、どれかが欠けている場合は `undefined` を返すことを確認します。')
    const raw = givenStepSync('owner が Acme でリポジトリ名が App で番号 5 の項目がある', () => [{ content: { number: 5, title: 't', repository: { owner: { login: 'Acme' }, name: 'App' } } }])
    const keys = whenStepSync('項目から判定の表を引くキーを作る', () => {
      const [first] = transformItems(raw, 'x')
      return { complete: first === undefined ? undefined : boardItemKey(first), withoutRepository: boardItemKey({ content: { number: 5 } }), withoutNumber: boardItemKey({ content: { repository: 'a/b' } }) }
    })
    thenStepSync('そろっている場合は小文字で返し、欠けている場合は何も返さない', () => {
      expect(keys.complete).toBe('acme/app#5')
      expect(keys.withoutRepository).toBeUndefined()
      expect(keys.withoutNumber).toBeUndefined()
    })
  })
})
