/**
@module-tag component
*/
// Archived の削除（pruneArchivedItems）の振る舞い。
import { describe, expect, it, vi } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep } from '../../../tests/_helpers/step.js'

import { pruneArchivedItems } from '@pecot/workflow-core/commands-shared/board-view.js'
import { createOutput } from '@pecot/workflow-core/commands-shared/output.js'
import { capture } from './support.js'
import { parseProjectConfig } from '@pecot/workflow-core/domain/config.js'
import type { BoardItem } from '@pecot/workflow-core/domain/format.js'

testFeature('PA-ACTION-BOARD_SYNC')

const archived = (index: number, id: string | number | undefined): BoardItem => ({ id, workflow: 'Archived', updatedAt: `2026-01-${String(30 - index).padStart(2, '0')}`, content: { number: index, repository: 'o/r' } })

describe('pruneArchivedItems', () => {
  const config = parseProjectConfig({
    host: 'github.com',
    owner: 'o',
    project: { number: 1, id: 'PVT_1', fields: { workflow: { id: 'F', options: {} } } },
    repositories: [],
  })

  it('ID が文字列でないアイテムは、削除を呼ばず、失敗として数えて返す', async () => {
    await explains('Archived のアイテムを削除する `pruneArchivedItems` のテストです。新しい順に 20 件を残して 3 件が対象になり、ID が数値の 1 件は削除せずに失敗として数え、2 件を削除して、結果とカードの番号の警告を表示することを確認します。')
    // 新しい順に 20 件を残し、後ろの 3 件が対象。そのうち 1 件は ID が数値
    const items = givenStepSync('Archived のアイテムが 23 件あり、後ろの 3 件のうち 1 件の ID が数値になっている', () => Array.from({ length: 23 }, (_, index) => archived(index, index === 21 ? 7 : `item-${String(index)}`)))
    const deleteProjectItem = vi.fn().mockResolvedValue(undefined)
    const io = capture()
    const result = await whenStep('Archived のアイテムを削除する', async () => await pruneArchivedItems(createOutput(false, io), { deleteProjectItem }, config, items))
    thenStepSync('2 件を削除し、ID が数値の 1 件を失敗として数え、結果と警告が表示される', () => {
      expect(result).toEqual({ deleted: 2, failed: 1 })
      expect(deleteProjectItem.mock.calls).toEqual([['PVT_1', 'item-20'], ['PVT_1', 'item-22']])
      expect(io.err.join('')).toBe('warning: could not delete the card of o/r#21: the item has no ID\ndeleted: 2 archived items\n')
    })
  })

  it('Archived が 20 件以下の場合は、削除を呼ばず、行を表示しない', async () => {
    await explains('Archived のアイテムを削除する `pruneArchivedItems` のテストです。アイテムが 20 件の場合に、削除を呼ばず、何も表示せず、結果が削除 0 件・失敗 0 件になることを確認します。')
    const items = givenStepSync('Archived のアイテムが 20 件ある', () => Array.from({ length: 20 }, (_, index) => archived(index, `item-${String(index)}`)))
    const deleteProjectItem = vi.fn().mockResolvedValue(undefined)
    const io = capture()
    const result = await whenStep('Archived のアイテムを削除する', async () => await pruneArchivedItems(createOutput(false, io), { deleteProjectItem }, config, items))
    thenStepSync('削除は呼ばれず、何も表示されず、結果が削除 0 件・失敗 0 件になっている', () => {
      expect(result).toEqual({ deleted: 0, failed: 0 })
      expect(deleteProjectItem).not.toHaveBeenCalled()
      expect(io.err.join('') + io.out.join('')).toBe('')
    })
  })
})
