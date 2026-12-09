import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { JSON_NULL } from '../json-null.js'
import { boardItemKey, extractFieldValueById, extractFieldValueByName, fieldNameById, fieldNamesWithValues, formatBoardOutput, formatTableRow, transformItems } from '../format.js'
import type { BoardItem } from '../format.js'
import type { JsonValue } from '../python-format.js'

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

describe('formatBoardOutput', () => {
  it('ステータスの見出しと Ref・Title の表を表示し、プロジェクト名の見出しと 0 件の見出しは表示しない', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。4 つのステータスの項目を渡した場合に、ステータスごとの見出しと `| Ref | Title |` の表を含み、プロジェクト名の見出しと、項目が 0 件のステータスの見出しを含まないことを確認します。')
    const raw = givenStepSync('4 つのステータスの項目がある', () => SAMPLE_RAW_ITEMS)
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(transformItems(raw, 'F_wf')))
    thenStepSync('ステータスごとの見出しと Ref・Title の表を含み、プロジェクト名の見出しと 0 件のステータスの見出しを含まない', () => {
      // プロジェクト名見出しは出力されない
      expect(output).not.toContain('## プロジェクト:')

      // サンプルが持つステータスのみが見出しに出る
      for (const status of ['Active', 'Ready', 'Backlog', 'Archived']) expect(output).toContain(`### ${status}`)
      // サンプルに無いステータスは出ない (0 件セクション抑制)
      expect(output).not.toContain('### In Review')
      expect(output).not.toContain('### Pending')

      // Ref が owner/repo#N 形式で含まれる
      for (const number of [100, 101, 102, 103]) expect(output).toContain(`| test/repo#${String(number)} |`)

      // 2 カラムヘッダ
      expect(output).toContain('| Ref | Title |')
      // 旧 3 カラムヘッダ/旧カラムは残っていない
      expect(output).not.toContain('| # | タイトル | リポジトリ |')
    })
  })

  it('出力の全体が、Python の出力と同じになる（見出し・表・空行）', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。4 つのステータスの項目を渡した場合に、見出し・表・空行を含む出力の全体が、Python の実出力と一致することを確認します。')
    const raw = givenStepSync('4 つのステータスの項目がある', () => SAMPLE_RAW_ITEMS)
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(transformItems(raw, 'F_wf')))
    thenStepSync('見出し・表・空行を含む全体が Python の出力と一致する', () => {
      expect(output).toBe([
        '### Active (1)',
        '| Ref | Title |',
        '|-----|----------|',
        '| test/repo#100 | Active Issue |',
        '',
        '### Ready (1)',
        '| Ref | Title |',
        '|-----|----------|',
        '| test/repo#101 | Ready Issue |',
        '',
        '### Backlog (1)',
        '| Ref | Title |',
        '|-----|----------|',
        '| test/repo#102 | Backlog Issue |',
        '',
        '### Archived (1)',
        '| Ref | Title |',
        '|-----|----------|',
        '| test/repo#103 | Done Issue |',
      ].join('\n'))
    })
  })

  it('項目をステータスごとにまとめて表示する', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。複数のステータスの項目を渡した場合に、ステータスごとの見出しと件数を表示することを確認します。')
    const raw = givenStepSync('4 つのステータスの項目がある', () => SAMPLE_RAW_ITEMS)
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(transformItems(raw, 'F_wf')))
    thenStepSync('ステータスごとの見出しと件数を表示する', () => {
      expect(output).toContain('### Ready (1)')
      expect(output).toContain('### Archived (1)')
    })
  })

  it('項目が存在しないステータスは、表示しない', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。項目が 1 件しかない場合に、その項目があるステータスの見出しだけを表示し、ほかのステータスの見出しと「(なし)」の表示を含まないことを確認します。')
    const items = givenStepSync('Active の項目が 1 件だけある', (): readonly BoardItem[] => [{ id: 'item1', workflow: 'Active', title: 'Test', updatedAt: '2026-01-14T10:00:00Z', content: { number: 1, labels: [] } }])
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('Active の見出しだけを表示し、ほかの見出しと「(なし)」を含まない', () => {
      // 件数のあるステータスのみが見出しに出る
      expect(output).toContain('### Active (1)')
      expect(output).not.toContain('### Backlog')
      expect(output).not.toContain('### Archived')
      // 「(なし)」は廃止
      expect(output).not.toContain('(なし)')
    })
  })

  it('Archived の項目は、更新が新しい 5 件だけを表示する', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。`Archived` の項目が 10 件ある場合に、見出しを `latest 5 of 10` とし、更新日時が新しい 5 件を新しい順に表示して、古い 5 件を含めないことを確認します。')
    const items = givenStepSync('更新日時が異なる Archived の項目が 10 件ある', () => {
      const archived: BoardItem[] = []
      for (let index = 0; index < 10; index += 1) {
        archived.push({ id: `item${String(index)}`, workflow: 'Archived', title: `Archived Issue ${String(index)}`, updatedAt: `2026-01-${String(10 + index).padStart(2, '0')}T10:00:00Z`, content: { number: index, labels: [] } })
      }
      return archived
    })
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('見出しを latest 5 of 10 とし、新しい 5 件を新しい順に表示して古い 5 件を含めない', () => {
      // 10 件中直近 5 件と表示
      expect(output).toContain('### Archived (latest 5 of 10)')
      // 最新の 5 件（番号 9 / 8 / 7 / 6 / 5）が含まれ、新しい順に並ぶ (repository 未設定 → #N)
      expect(output.split('\n').filter(line => line.startsWith('| #'))).toEqual(['| #9 | Archived Issue 9 |', '| #8 | Archived Issue 8 |', '| #7 | Archived Issue 7 |', '| #6 | Archived Issue 6 |', '| #5 | Archived Issue 5 |'])
      // 古い 5 件（番号 4 / 3 / 2 / 1 / 0）は含まれない
      expect(output).not.toContain('| #4 |')
      expect(output).not.toContain('| #0 |')
    })
  })

  it('Archived の項目が 5 件ちょうどの場合は、絞り込まない', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。`Archived` の項目が 5 件の場合に、件数だけの見出し（`Archived (5)`）にし、5 件すべてを表示することを確認します。')
    const items = givenStepSync('Archived の項目が 5 件ある', () => Array.from({ length: 5 }, (_value, index) => ({ id: String(index), workflow: 'Archived', title: 't', updatedAt: String(index), content: { number: index, labels: [] } })))
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('件数だけの見出しにして、5 件すべてを表示する', () => {
      expect(output).toContain('### Archived (5)')
    })
  })

  it('更新日時が同じ Archived の項目は、元の順序を保つ', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。`Archived` の項目 7 件の更新日時がすべて同じ場合に、渡した順のまま先頭の 5 件を表示することを確認します。')
    const items = givenStepSync('更新日時がすべて同じ Archived の項目が 7 件ある', () => Array.from({ length: 7 }, (_value, index) => ({ id: String(index), workflow: 'Archived', title: 't', updatedAt: 'same', content: { number: index, labels: [] } })))
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('渡した順のまま先頭の 5 件を表示する', () => {
      expect(output.split('\n').filter(line => line.startsWith('| #'))).toEqual(['| #0 | t |', '| #1 | t |', '| #2 | t |', '| #3 | t |', '| #4 | t |'])
    })
  })

  it('定義にない workflow のステータスは、どの見出しにも表示しない', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。定義にない `InProgress` のステータスの項目がある場合に、その項目をどの見出しにも表示せず、既知のステータスの項目だけを表示することを確認します。')
    const items = givenStepSync('Active の項目と、定義にない InProgress の項目がある', (): readonly BoardItem[] => [
      { id: 'item1', workflow: 'Active', title: 'Active Item', updatedAt: '2026-01-14T10:00:00Z', content: { number: 1, labels: [] } },
      { id: 'item2', workflow: 'InProgress', title: 'Unknown Status Item', updatedAt: '2026-01-14T10:00:00Z', content: { number: 2, labels: [] } },
    ])
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('Active の項目だけを表示し、定義にないステータスの項目を表示しない', () => {
      // Active のアイテムは表示される (repository 未設定 → #N)
      expect(output).toContain('| #1 |')
      expect(output).toContain('Active Item')

      // 未知のステータスは表示されない
      expect(output).not.toContain('| #2 |')
      expect(output).not.toContain('Unknown Status Item')
    })
  })

  it('workflow が未設定でどのステータスにも項目がない場合は、プレースホルダだけを表示する', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。`workflow` が未設定の項目だけを渡した場合に、すべてのステータスが 0 件になるため、`_No items_` だけを返すことを確認します。')
    const items = givenStepSync('workflow が未設定の項目だけがある', () => [{ id: 'item1', workflow: undefined, title: 'No Workflow Item', updatedAt: '2026-01-14T10:00:00Z', content: { number: 99, labels: [] } }])
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('プレースホルダだけを表示する', () => {
      // 全ステータス 0 件なら 1 行のプレースホルダのみ
      expect(output).toBe('_No items_')
    })
  })

  it('項目が存在しない場合は、プレースホルダだけを表示する', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。項目が空の配列の場合に、`_No items_` だけを返すことを確認します。')
    const items = givenStepSync('項目が 0 件の配列がある', (): readonly BoardItem[] => [])
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('プレースホルダだけを表示する', () => {
      expect(output).toBe('_No items_')
    })
  })

  it('ステータスの表示順を、Active・In Review・Blocked・Ready・Pending・Backlog・Archived とする', async () => {
    await explains('ボードの一覧を Markdown の文字列にする、`formatBoardOutput` のテストです。ステータスの順序がばらばらの項目を渡した場合に、見出しが `Active`・`In Review`・`Blocked`・`Ready`・`Pending`・`Backlog`・`Archived` の順に並ぶことを確認します。')
    const items = givenStepSync('ステータスの順序がばらばらの 7 件の項目がある', () => {
      const statuses = ['Archived', 'Backlog', 'Pending', 'Ready', 'Blocked', 'In Review', 'Active']
      const shuffled: readonly BoardItem[] = statuses.map((workflow, index) => ({ id: String(index), workflow, title: 't', updatedAt: '', content: { number: index, labels: [] } }))
      return shuffled
    })
    const output = whenStepSync('ボードの一覧を文字列にする', () => formatBoardOutput(items))
    thenStepSync('見出しが決まった順に並ぶ', () => {
      expect(output.split('\n').filter(line => line.startsWith('### ')).map(line => line.split(' (', 1)[0])).toEqual(['### Active', '### In Review', '### Blocked', '### Ready', '### Pending', '### Backlog', '### Archived'])
    })
  })
})

describe('formatBoardOutput の Readiness の列', () => {
  const items = transformItems(SAMPLE_RAW_ITEMS, 'F_wf')

  it('判定の表を渡した場合は、Ready の節だけに Readiness の列を付ける', async () => {
    await explains('ボードの一覧に Readiness の列を付ける、`formatBoardOutput` のテストです。Issue ごとの判定の表を渡した場合に、`Ready` の節だけが `Readiness` の列と判定の値を持ち、ほかの節の表は変わらないことを確認します。')
    const readiness = givenStepSync('Ready の Issue の判定が startable の表がある', () => new Map([['test/repo#101', 'startable']]))
    const output = whenStepSync('判定の表を渡してボードの一覧を文字列にする', () => formatBoardOutput(items, readiness))
    thenStepSync('Ready の節だけが Readiness の列と判定の値を持つ', () => {
      expect(output).toContain('### Ready (1)\n| Ref | Title | Readiness |\n|-----|----------|-----------|\n| test/repo#101 | Ready Issue | startable |')
      expect(output).toContain('### Active (1)\n| Ref | Title |\n')
      expect(output).toContain('### Backlog (1)\n| Ref | Title |\n')
    })
  })

  it('Blocked の節にも列を付け、判定の表に存在しない Issue のセルは - にする', async () => {
    await explains('ボードの一覧に Readiness の列を付ける、`formatBoardOutput` のテストです。`Blocked` の節にも `Readiness` の列を付け、判定の表に存在しない Issue のセルは `-`、存在する Issue のセルは判定の値になることを確認します。')
    const blocked = givenStepSync('Blocked の項目がある', () => transformItems([{
      id: 'b',
      fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-workflow-test' }, name: 'Blocked' }] },
      content: { number: 7, title: 'Blocked Issue', repository: { owner: { login: 'Test' }, name: 'Repo' } },
    }], 'F_wf'))
    const outputs = whenStepSync('空の判定の表と、判定を持つ表のそれぞれでボードの一覧を文字列にする', () => ({
      empty: formatBoardOutput(blocked, new Map()),
      withReadiness: formatBoardOutput(blocked, new Map([['test/repo#7', 'blocked by #3 (waits for merge)']])),
    }))
    thenStepSync('判定が存在しない Issue のセルは - になり、存在する Issue のセルは判定の値になる', () => {
      expect(outputs.empty).toContain('| Test/Repo#7 | Blocked Issue | - |')
      expect(outputs.withReadiness).toContain('| Test/Repo#7 | Blocked Issue | blocked by #3 (waits for merge) |')
    })
  })

  it('判定の表を渡さない場合は、Readiness の列を付けない', async () => {
    await explains('ボードの一覧に Readiness の列を付ける、`formatBoardOutput` のテストです。判定の表を渡さない場合に、出力に `Readiness` が含まれないことを確認します。')
    const board = givenStepSync('4 つのステータスの項目がある', () => items)
    const output = whenStepSync('判定の表を渡さずにボードの一覧を文字列にする', () => formatBoardOutput(board))
    thenStepSync('Readiness を含まない', () => {
      expect(output).not.toContain('Readiness')
    })
  })

  it('boardItemKey は owner/repo#N を小文字にして返し、要素が欠けている場合は undefined を返す', async () => {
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

describe('formatTableRow', () => {
  it('追加のセルを、Title の後ろに追加する', async () => {
    await explains('表の 1 行を作成する、`formatTableRow` のテストです。追加のセル（`startable`）を渡した場合に、`Title` の後ろにセルを追加した行を返すことを確認します。')
    const item = givenStepSync('Ready の項目と、追加のセルがある', () => ({ id: 'item1', workflow: 'Ready', title: 'T', content: { number: 1, labels: [], repository: 'owner/repo' } }))
    const row = whenStepSync('追加のセルを渡して表の行を作る', () => formatTableRow(item, ['startable']))
    thenStepSync('Title の後ろにセルを追加した行を返す', () => {
      expect(row).toBe('| owner/repo#1 | T | startable |')
    })
  })

  it('Ref と Title を並べた表の行を返す', async () => {
    await explains('表の 1 行を作成する、`formatTableRow` のテストです。リポジトリ名と番号を持つ項目を渡した場合に、`| owner/repo#123 | Test Issue |` の形の行を返すことを確認します。')
    const item = givenStepSync('リポジトリ名と番号を持つ項目がある', () => ({ id: 'item1', workflow: 'Active', title: 'Test Issue', updatedAt: '2026-01-14T10:00:00Z', content: { number: 123, labels: ['bug', 'urgent'], repository: 'owner/repo' } }))
    const row = whenStepSync('表の行を作る', () => formatTableRow(item))
    thenStepSync('Ref と Title を並べた行を返す', () => {
      expect(row).toBe('| owner/repo#123 | Test Issue |')
    })
  })

  it('repository と number のどちらも存在しない場合は、Ref を - にする', async () => {
    await explains('表の 1 行を作成する、`formatTableRow` のテストです。リポジトリ名と番号のどちらも存在しない場合に、`Ref` のセルが `-` になることを確認します。')
    const item = givenStepSync('リポジトリ名と番号を持たない項目がある', () => ({ title: 'Test', content: { number: undefined, labels: [], repository: '' } }))
    const row = whenStepSync('表の行を作る', () => formatTableRow(item))
    thenStepSync('Ref を - にした行を返す', () => {
      expect(row).toBe('| - | Test |')
    })
  })

  it('repository だけがある場合は、Ref を repository にする', async () => {
    await explains('表の 1 行を作成する、`formatTableRow` のテストです。リポジトリ名だけがあり、番号が存在しない場合に、`Ref` のセルがリポジトリ名だけになることを確認します。')
    const item = givenStepSync('リポジトリ名だけで番号のない項目がある', () => ({ title: 'Test', content: { labels: [], repository: 'owner/repo' } }))
    const row = whenStepSync('表の行を作る', () => formatTableRow(item))
    thenStepSync('Ref をリポジトリ名だけにした行を返す', () => {
      expect(row).toBe('| owner/repo | Test |')
    })
  })

  it('number が 0 の場合でも、# を付けて表示する', async () => {
    await explains('表の 1 行を作成する、`formatTableRow` のテストです。番号が `0` の場合でも、`#0` のように `#` を付けて表示することを確認します。')
    const item = givenStepSync('番号が 0 の項目がある', () => ({ title: 'Test', content: { number: 0, labels: [] } }))
    const row = whenStepSync('表の行を作る', () => formatTableRow(item))
    thenStepSync('# を付けた #0 の行を返す', () => {
      expect(row).toBe('| #0 | Test |')
    })
  })

  it('title が空の場合は、- を表示する', async () => {
    await explains('表の 1 行を作成する、`formatTableRow` のテストです。`title` が空文字の場合に、`Title` のセルが `-` になることを確認します。')
    const item = givenStepSync('title が空文字の項目がある', () => ({ title: '', content: { number: 1, labels: [], repository: 'owner/repo' } }))
    const row = whenStepSync('表の行を作る', () => formatTableRow(item))
    thenStepSync('Title のセルを - にした行を返す', () => {
      expect(row).toBe('| owner/repo#1 | - |')
    })
  })

  it('フィールドが欠けている場合は、Ref と Title を - にした行を返す', async () => {
    await explains('表の 1 行を作成する、`formatTableRow` のテストです。`content` が空で、`title` も存在しない場合に、`| - | - |` の行を返すことを確認します。')
    const item = givenStepSync('content が空で title も存在しない項目がある', () => ({ content: {} }))
    const row = whenStepSync('表の行を作る', () => formatTableRow(item))
    thenStepSync('Ref と Title を - にした行を返す', () => {
      expect(row).toBe('| - | - |')
    })
  })
})
