/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { appendOptions, choosePlacement, copyOption, findOptionByName } from '../field-options.js'

testFeature('PA-ACTION-GITHUB_OPS')

const existing = [
  { id: 'a', name: 'Pending', color: 'GRAY', description: 'p' },
  { id: 'b', name: 'Backlog', color: 'RED', description: 'b' },
  { id: 'c', name: 'Ready', color: 'GREEN', description: 'r' },
]
const blocked = { name: 'Blocked', color: 'ORANGE', description: 'x' }

describe('choosePlacement', () => {
  it('基準の名前が既存の選択肢に存在する最初の候補を選ぶ（大文字と小文字は区別しない）', async () => {
    await explains('挿入位置の候補から、使う位置を選ぶ `choosePlacement` のテストです。複数の候補がある場合に、基準の名前が既存の選択肢に存在する最初の候補を、大文字と小文字を区別せずに選ぶことを確認します。')
    const candidates = givenStepSync('既存の選択肢と、基準が Backlog の小文字と Ready の候補がある', () => [{ after: 'backlog' }, { before: 'Ready' }])
    const result = whenStepSync('挿入位置を選ぶ', () => choosePlacement(existing, candidates))
    thenStepSync('最初の候補を返す', () => {
      expect(result).toEqual({ after: 'backlog' })
    })
  })

  it('先の候補の基準が存在しない場合は、次の候補を選ぶ', async () => {
    await explains('挿入位置の候補から、使う位置を選ぶ `choosePlacement` のテストです。先頭の候補の基準が存在しない場合に、次の候補を選ぶことを確認します。')
    const candidates = givenStepSync('既存の選択肢と、先頭の基準を持たない候補がある', () => [{ after: 'Nothing' }, { before: 'Ready' }])
    const result = whenStepSync('挿入位置を選ぶ', () => choosePlacement(existing, candidates))
    thenStepSync('次の候補を返す', () => {
      expect(result).toEqual({ before: 'Ready' })
    })
  })

  it('どの候補の基準も存在しない場合は、末尾を選ぶ', async () => {
    await explains('挿入位置の候補から、使う位置を選ぶ `choosePlacement` のテストです。どの候補の基準も存在しない場合と、候補が空の場合に、末尾（`end`）を選ぶことを確認します。')
    const candidateLists = givenStepSync('既存の選択肢と、基準がすべて存在しない候補の並びと、空の候補の並びがある', () => [[{ after: 'Nothing' }, { before: 'Nothing' }], []])
    const results = whenStepSync('それぞれの挿入位置を選ぶ', () => candidateLists.map(candidates => choosePlacement(existing, candidates)))
    thenStepSync('どちらも末尾を返す', () => {
      expect(results).toEqual([{ end: true }, { end: true }])
    })
  })
})

describe('copyOption', () => {
  it('id を持つ選択肢は id ごと複製し、id を持たない選択肢には id を追加しない', async () => {
    await explains('選択肢を複製する `copyOption` のテストです。`id` を持つ選択肢は `id` を含めて複製し、`id` を持たない選択肢には `id` を追加しないことを確認します。')
    const withId = givenStepSync('id を持つ選択肢と、id を持たない選択肢がある', () => ({ id: 'a', name: 'Pending', color: 'GRAY', description: 'p' }))
    const copies = whenStepSync('それぞれの選択肢を複製する', () => ({ withId: copyOption(withId), withoutId: copyOption(blocked) }))
    thenStepSync('id を持つ選択肢は id ごと複製し、id を持たない選択肢に id を追加しない', () => {
      expect(copies.withId).toEqual({ id: 'a', name: 'Pending', color: 'GRAY', description: 'p' })
      expect(copies.withoutId).toEqual(blocked)
      expect(copies.withoutId).not.toHaveProperty('id')
    })
  })
})

describe('appendOptions', () => {
  it('既存の選択肢を id・color・description ごと保持し、存在しない名前の選択肢だけを末尾に追加する', async () => {
    await explains('既存の選択肢の末尾へ、選択肢を追加する `appendOptions` のテストです。既存と同じ名前の選択肢は追加せず、存在しない名前の選択肢だけを末尾に追加し、`added` にその名前を返すことを確認します。')
    const additions = givenStepSync('既存と同じ名前の選択肢と、存在しない名前の選択肢がある', () => [{ name: 'Ready', color: 'BLUE', description: '' }, blocked])
    const result = whenStepSync('既存の選択肢に追加する', () => appendOptions(existing, additions))
    thenStepSync('存在しない名前の選択肢だけを末尾に追加する', () => {
      expect(result.options).toEqual([...existing, blocked])
      expect(result.added).toEqual(['Blocked'])
    })
  })

  it('名前は、大文字と小文字を区別して比較する', async () => {
    await explains('既存の選択肢の末尾へ、選択肢を追加する `appendOptions` のテストです。既存の `Ready` に対して小文字の `ready` を渡した場合に、別の名前として末尾に追加されることを確認します。')
    const lower = givenStepSync('既存の Ready と大文字小文字だけが違う、ready の選択肢がある', () => ({ name: 'ready', color: 'BLUE', description: '' }))
    const result = whenStepSync('既存の選択肢に追加する', () => appendOptions(existing, [lower]))
    thenStepSync('別の名前として末尾に追加する', () => {
      expect(result).toEqual({ options: [...existing, lower], added: ['ready'] })
    })
  })

  it('追加分の中で名前が重複した場合は、先の選択肢だけを追加する', async () => {
    await explains('既存の選択肢の末尾へ、選択肢を追加する `appendOptions` のテストです。追加する選択肢の中に同じ名前が 2 つある場合に、先に指定した選択肢だけが追加されることを確認します。')
    const later = givenStepSync('同じ名前で色だけが違う選択肢がある', () => ({ ...blocked, color: 'RED' }))
    const result = whenStepSync('先の選択肢と後の選択肢を並べて追加する', () => appendOptions(existing, [blocked, later]))
    thenStepSync('先の選択肢だけを追加する', () => {
      expect(result).toEqual({ options: [...existing, blocked], added: ['Blocked'] })
    })
  })

  it('追加する選択肢が存在しない場合は、既存の選択肢の複製と空の added を返す', async () => {
    await explains('既存の選択肢の末尾へ、選択肢を追加する `appendOptions` のテストです。渡した選択肢がすべて既存の名前と重なる場合に、既存の選択肢をそのまま返し、`added` が空になることを確認します。')
    const additions = givenStepSync('既存と同じ名前だけの選択肢がある', () => [{ name: 'Pending', color: 'BLUE', description: '' }])
    const result = whenStepSync('既存の選択肢に追加する', () => appendOptions(existing, additions))
    thenStepSync('既存の選択肢をそのまま返し、追加した名前は空になる', () => {
      expect(result).toEqual({ options: existing, added: [] })
    })
  })
})

describe('findOptionByName', () => {
  it('名前が大文字と小文字まで一致する選択肢を返し、一致しない場合は undefined を返す', async () => {
    await explains('名前で選択肢を探す `findOptionByName` のテストです。大文字と小文字まで一致する名前の場合に、その選択肢を返し、大文字と小文字だけが異なる名前の場合は `undefined` を返すことを確認します。')
    const names = givenStepSync('既存の選択肢と、大文字小文字まで一致する名前と、大文字小文字だけが違う名前がある', () => ({ exact: 'Backlog', lower: 'backlog' }))
    const found = whenStepSync('それぞれの名前で選択肢を探す', () => ({ exact: findOptionByName(existing, names.exact), lower: findOptionByName(existing, names.lower) }))
    thenStepSync('一致する名前では選択肢を返し、違う名前では何も返さない', () => {
      expect(found.exact).toEqual(existing.at(1))
      expect(found.lower).toBeUndefined()
    })
  })
})
