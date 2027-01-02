/**
@module-tag component-integration
*/
// ProjectsApi のテスト。GitHub はサーバのテストダブル（tests/fake-github）にする。
// 対応する Python のテストは cli/tests/core/test_github.py（対応表は .pecot/work/1315/test-map-D2.md）。
// user のクエリが失敗したら organization を試す流れは、GitHub が返す失敗（errors を 200 で返す）で確かめる。
import { describe, expect, it, vi } from 'vitest'
import { explains } from '../../../../tests/_helpers/explains.js'
import { testFeature } from '../../../../tests/_helpers/test-feature.js'
import { givenStep, replayAsync, settledOf, thenStep, whenStep } from '../../../../tests/_helpers/step.js'
import { JSON_NULL } from '../../../domain/json-null.js'
import { GitHubAPIError, GitHubNotFoundError } from '../errors.js'
import type { ProjectViewBody, ProjectViewTarget } from '../projects.js'
import { failure, graphqlData, graphqlError, graphqlRequests, notCompleted, restRequests, restResponse, startClient, useFakeGithub } from './fake-client.js'

testFeature('PA-ACTION-BOARD_SYNC')

useFakeGithub()

function page(nodes: readonly unknown[], hasNextPage: boolean, endCursor: unknown): unknown {
  return { node: { items: { nodes, pageInfo: { hasNextPage, endCursor } } } }
}

// single select の pecot-lane（選択肢 alpha・beta）を持つボードの 1 ページ
function lanePage(endCursor: unknown, hasNextPage: boolean): unknown {
  return { node: { laneField: { options: [{ name: 'alpha' }, { name: 'beta' }] }, items: { nodes: [], pageInfo: { hasNextPage, endCursor } } } }
}

function archivedItem(id: string, status: string): unknown {
  return { id, fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-status' }, name: status }] } }
}

function archivedItems(prefix: string, count: number): readonly unknown[] {
  return Array.from({ length: count }, (_unused, index) => archivedItem(`${prefix}${String(index)}`, 'Archived'))
}

describe('listProjectItems', () => {
  it('アイテムが 1 ページに収まる場合は、すべてのアイテムを返し、最初の cursor は null にする', async () => {
    await explains('`listProjectItems` のテストです。アイテムが 1 ページに収まる場合は、すべてのアイテムを返し、最初の `cursor` を `null` にして送信することを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('ListProjectItems', page([{ id: 'item1' }, { id: 'item2' }], false, JSON_NULL))])
      return { client, server }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT_test123'))
    await thenStep('最初の cursor は null にする', () => {
      expect(result).toEqual([{ id: 'item1' }, { id: 'item2' }])
      expect(graphqlRequests(server)).toEqual([{ operation: 'ListProjectItems', variables: { projectId: 'PVT_test123', cursor: JSON_NULL, laneFieldName: 'pecot-lane' } }])
    })
  })

  it('hasNextPage が真の間は、endCursor を次の cursor として送信し、最後のページまで読み取る', async () => {
    await explains('`listProjectItems` のテストです。`hasNextPage` が真の間は、`endCursor` を次の `cursor` として送信し、最後のページまで読み取ることを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        graphqlData('ListProjectItems', page([{ id: 'item1' }], true, 'cursor1')),
        graphqlData('ListProjectItems', page([{ id: 'item2' }], false, JSON_NULL)),
      ])
      return { client, server }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT_test123'))
    await thenStep('2 ページ分のアイテムを 1 つの一覧にして返し、2 回目は cursor1 から取得する', () => {
      expect(result).toEqual([{ id: 'item1' }, { id: 'item2' }])
      expect(graphqlRequests(server).map(({ variables }) => variables)).toEqual([
        { projectId: 'PVT_test123', cursor: JSON_NULL, laneFieldName: 'pecot-lane' },
        { projectId: 'PVT_test123', cursor: 'cursor1', laneFieldName: 'pecot-lane' },
      ])
    })
  })

  it('1 ページ目の laneField の選択肢の名前を、onLaneOptions へ 1 回だけ渡す', async () => {
    await explains('`listProjectItems` の `onLaneOptions` のテストです。複数ページを読み取る場合は、1 ページ目の `laneField` の選択肢の名前を、コールバックへ 1 回だけ渡すことを確認します。')
    const { client, onLaneOptions } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('ListProjectItems', lanePage('cursor1', true)), graphqlData('ListProjectItems', lanePage(JSON_NULL, false))])
      const onLaneOptions = vi.fn()
      return { client, onLaneOptions }
    })
    await whenStep('ボードのアイテムの一覧を取得する', async () => {
      await client.listProjectItems('PVT', { onLaneOptions })
    })
    await thenStep('onLaneOptions へ 1 回だけ渡す', () => {
      expect(onLaneOptions.mock.calls).toEqual([[['alpha', 'beta']]])
    })
  })

  it('laneField が存在しない場合は、onLaneOptions へ undefined を渡す', async () => {
    await explains('`listProjectItems` の `onLaneOptions` のテストです。応答に `laneField` が存在しない場合は、コールバックへ `undefined` を渡すことを確認します。')
    const { client, onLaneOptions } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('ListProjectItems', page([], false, JSON_NULL))])
      const onLaneOptions = vi.fn()
      return { client, onLaneOptions }
    })
    await whenStep('ボードのアイテムの一覧を取得する', async () => {
      await client.listProjectItems('PVT', { onLaneOptions })
    })
    await thenStep('onLaneOptions へ undefined を渡す', () => {
      expect(onLaneOptions.mock.calls).toEqual([[undefined]])
    })
  })

  it('ボードに pecot-lane が存在せず laneField が NOT_FOUND の部分エラーになる場合は、アイテムを返し、onLaneOptions へ undefined を渡す', async () => {
    await explains('`listProjectItems` のテストです。ボードに `pecot-lane` が存在せず、`laneField` が `NOT_FOUND` の部分エラーになる場合は、アイテムを返し、コールバックへ `undefined` を渡すことを確認します。')
    const { client, onLaneOptions } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const data = { node: { laneField: JSON_NULL, items: { nodes: [{ id: 'a' }], pageInfo: { hasNextPage: false, endCursor: JSON_NULL } } } }
      const errors = [{ type: 'NOT_FOUND', path: ['node', 'laneField'], message: 'Could not resolve to a Unions::ProjectV2FieldConfiguration with the name pecot-lane' }]
      const { client } = await startClient([{ match: { operation: 'ListProjectItems' }, respond: { status: 200, body: { data, errors } }, times: 1 }])
      const onLaneOptions = vi.fn()
      return { client, onLaneOptions }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT', { onLaneOptions }))
    await thenStep('onLaneOptions へ undefined を渡す', () => {
      expect(result).toEqual([{ id: 'a' }])
      expect(onLaneOptions.mock.calls).toEqual([[undefined]])
    })
  })

  it('laneField 以外の部分エラーの場合は、例外が発生する', async () => {
    await explains('`listProjectItems` のテストです。`laneField` 以外の部分エラーの場合は、許容せずに例外が発生することを確認します。')
    const { client } = await givenStep('ステータス 200 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const data = { node: { laneField: JSON_NULL, items: JSON_NULL } }
      const errors = [{ type: 'NOT_FOUND', path: ['node', 'items'], message: 'boom' }]
      const { client } = await startClient([{ match: { operation: 'ListProjectItems' }, respond: { status: 200, body: { data, errors } }, times: 1 }])
      return { client }
    })
    const outcome = await whenStep('ボードのアイテムの一覧を取得しようとする', async () => await settledOf(async () => await client.listProjectItems('PVT')))
    await thenStep('boom のメッセージを持つ例外を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toThrow('boom')
    })
  })

  it('limit に達した場合は、次のページを取得せずに切り詰める', async () => {
    await explains('`listProjectItems` の `limit` のテストです。1 ページ目で指定の件数に達した場合は、次のページを取得せず、指定の件数まで切り詰めることを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const nodes = Array.from({ length: 10 }, (_unused, index) => ({ id: `item${String(index)}` }))
      const { client, server } = await startClient([graphqlData('ListProjectItems', page(nodes, true, 'cursor'))])
      return { client, server }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT_test123', { limit: 5 }))
    await thenStep('上限までの 5 件の ID を返し、GraphQL 要求は 1 回だけ送る', () => {
      expect(result.map(item => item['id'])).toEqual(['item0', 'item1', 'item2', 'item3', 'item4'])
      expect(graphqlRequests(server)).toHaveLength(1)
    })
  })

  it('limit が 0 の場合は、件数を制限しない', async () => {
    await explains('`listProjectItems` の `limit` のテストです。`limit` が 0 の場合は、件数を制限せずにすべてのアイテムを返すことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('ListProjectItems', page([{ id: 'a' }, { id: 'b' }], false, JSON_NULL))])
      return { client }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT_test123', { limit: 0 }))
    await thenStep('2 件すべてを返す', () => {
      expect(result).toHaveLength(2)
    })
  })

  it('node が null の場合は、空配列を返す', async () => {
    await explains('`listProjectItems` のテストです。応答の `node` が `null` の場合は、空配列を返すことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('ListProjectItems', { node: JSON_NULL })])
      return { client }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT_invalid'))
    await thenStep('空配列を返す', () => {
      expect(result).toEqual([])
    })
  })

  it('items が存在しない場合は、空配列を返し、次のページを取得しない', async () => {
    await explains('`listProjectItems` のテストです。応答に `items` が存在しない場合は、空配列を返し、次のページを取得しないことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('ListProjectItems', { node: { id: 'PVT' } })])
      return { client }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT'))
    await thenStep('次のページを取得しない', () => {
      expect(result).toEqual([])
    })
  })

  it('オブジェクトでない要素（null）は、結果から除く', async () => {
    await explains('`listProjectItems` のテストです。要素にオブジェクトでない値（`null`）が含まれる場合は、結果から除くことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('ListProjectItems', page([{ id: 'a' }, JSON_NULL], false, JSON_NULL))])
      return { client }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT'))
    await thenStep('ID が a のアイテムを返す', () => {
      expect(result).toEqual([{ id: 'a' }])
    })
  })

  it('excludeArchived は、ID で特定した進行の欄が Archived のアイテムを除き、値の大文字と小文字を区別しない', async () => {
    await explains('`listProjectItems` の `excludeArchived` のテストです。ID で特定した進行の欄が `Archived` のアイテムを除き、値の大文字と小文字は区別しないことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const items = [
        archivedItem('a', 'Archived'),
        archivedItem('b', 'Active'),
        { id: 'c', fieldValues: { nodes: [JSON_NULL, { field: { id: 'F_other', name: 'pecot-status' }, name: 'Archived' }] } },
        { id: 'd' },
        archivedItem('e', 'archived'),
      ]
      const { client } = await startClient([graphqlData('ListProjectItems', page(items, false, JSON_NULL))])
      return { client }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT', { excludeArchived: true, workflowFieldId: 'F_wf' }))
    await thenStep('値の大文字と小文字を区別しない', () => {
      expect(result.map(item => item['id'])).toEqual(['b', 'c', 'd'])
    })
  })

  it('excludeArchived で Archived のアイテムが連続して 50 件続いた場合は、次のページを取得せずに打ち切る', async () => {
    await explains('`listProjectItems` の `excludeArchived` のテストです。`Archived` のアイテムが連続して 50 件続いた場合は、次のページを取得せずに打ち切ることを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const items = [archivedItem('keep', 'Ready'), ...archivedItems('x', 50)]
      const { client, server } = await startClient([graphqlData('ListProjectItems', page(items, true, 'next'))])
      return { client, server }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT', { excludeArchived: true, workflowFieldId: 'F_wf' }))
    await thenStep('条件に合う keep のアイテムだけを返し、GraphQL 要求は 1 回だけ送る', () => {
      expect(result.map(item => item['id'])).toEqual(['keep'])
      expect(graphqlRequests(server)).toHaveLength(1)
    })
  })

  it('Archived でないアイテムが途中に挟まる場合は、連続の数が 0 に戻り、打ち切らずに最後まで読み取る', async () => {
    await explains('`listProjectItems` の `excludeArchived` のテストです。`Archived` でないアイテムが途中に挟まる場合は、連続の数が 0 に戻り、打ち切らずに最後まで読み取ることを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const items = [...archivedItems('a', 49), archivedItem('mid', 'Ready'), ...archivedItems('b', 49)]
      const { client, server } = await startClient([graphqlData('ListProjectItems', page(items, false, JSON_NULL))])
      return { client, server }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT', { excludeArchived: true, workflowFieldId: 'F_wf' }))
    await thenStep('条件に合う mid のアイテムだけを返し、GraphQL 要求は 1 回だけ送る', () => {
      expect(result.map(item => item['id'])).toEqual(['mid'])
      expect(graphqlRequests(server)).toHaveLength(1)
    })
  })
})

describe('listProjectItems の古い GHES への読み直し', () => {
  it.for(['Field \'blockedBy\' doesn\'t exist on type \'Issue\'', 'Cannot query field "parent" on type "Issue"'])('着手の判定に使うフィールド（%s）のスキーマエラーの場合は、追加する前のクエリで先頭から読み直す', async (message) => {
    await explains('`listProjectItems` の古い GHES 対応のテストです。着手の判定に使うフィールドのスキーマエラーの場合は、フィールドを追加する前のクエリで先頭から読み直し、`onLegacy` を 1 回呼び出すことを確認します。')
    const { client, server, onLegacy } = await givenStep('GraphQL のエラー、GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlError('ListProjectItems', message), graphqlData('ListProjectItemsLegacy', page([{ id: 'a' }], false, JSON_NULL))])
      const onLegacy = vi.fn()
      return { client, server, onLegacy }
    })
    const result = await whenStep('ボードのアイテムの一覧を取得する', async () => await client.listProjectItems('PVT', { onLegacy }))
    await thenStep('ID が a のアイテムを返し、旧い形式の通知を 1 回だけ行って旧い形式の query に切り替える', () => {
      expect(result).toEqual([{ id: 'a' }])
      expect(onLegacy).toHaveBeenCalledTimes(1)
      expect(graphqlRequests(server).map(({ operation }) => operation)).toEqual(['ListProjectItems', 'ListProjectItemsLegacy'])
    })
  })

  it('フィールド名ではない箇所に parent を含むスキーマエラーの場合は、読み直さずに例外が発生する', async () => {
    await explains('`listProjectItems` のテストです。フィールド名ではない箇所に `parent` を含むスキーマエラーの場合は、読み直さずに `GitHubAPIError` が発生することを確認します。')
    const { client, server } = await givenStep('GraphQL のエラーを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlError('ListProjectItems', 'Field \'labels\' doesn\'t exist on type \'Issue\' (parent query)')])
      return { client, server }
    })
    const outcome = await whenStep('ボードのアイテムの一覧を取得しようとする', async () => await settledOf(async () => await client.listProjectItems('PVT')))
    await thenStep('読み直さずに例外が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(GitHubAPIError)
      expect(graphqlRequests(server)).toHaveLength(1)
    })
  })
})

describe('listProjectItems の cursor', () => {
  it.each([JSON_NULL, 5])('hasNextPage が真で endCursor が %j の場合は、同じページを取得し続けず、GitHubAPIError が発生する', async (endCursor) => {
    await explains('`listProjectItems` の `cursor` のテストです。`hasNextPage` が真で `endCursor` が `null` または数値の場合は、同じページを取得し続けず、`GitHubAPIError` が発生することを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('ListProjectItems', page([{ id: 'a' }], true, endCursor))])
      return { client, server }
    })
    const outcome = await whenStep('ボードのアイテムの一覧を取得しようとする', async () => await settledOf(async () => await client.listProjectItems('PVT')))
    await thenStep('次のページの cursor を取れない旨の GitHubAPIError を発生させ、GraphQL 要求は 1 回だけ送る', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'could not get the cursor for the next page'))
      expect(graphqlRequests(server)).toHaveLength(1)
    })
  })
})

describe('アイテムの追加・更新・削除', () => {
  it('addToProject は、追加したアイテムの ID を返す', async () => {
    await explains('`addToProject` のテストです。Issue の Node ID をボードへ追加した場合に、作成したアイテムの ID を返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('AddToProject', { addProjectV2ItemById: { item: { id: 'PVTI_test123' } } })])
      return { client, server }
    })
    const result = await whenStep('アイテムをプロジェクトに追加する', async () => await client.addToProject('PVT_proj', 'I_issue'))
    await thenStep('追加したアイテムの ID を返す', () => {
      expect(result).toBe('PVTI_test123')
      expect(graphqlRequests(server)).toEqual([{ operation: 'AddToProject', variables: { projectId: 'PVT_proj', contentId: 'I_issue' } }])
    })
  })

  it('addToProject は、item が null の場合に GitHubAPIError が発生する', async () => {
    await explains('`addToProject` の失敗時のテストです。応答の `item` が `null` の場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('AddToProject', { addProjectV2ItemById: { item: JSON_NULL } })])
      return { client }
    })
    const outcome = await whenStep('アイテムをプロジェクトに追加しようとする', async () => await settledOf(async () => await client.addToProject('PVT_proj', 'I_issue')))
    await thenStep('item が null の場合に GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'failed to add the item to the project'))
    })
  })

  it('updateProjectItemField は、更新したアイテムの ID を返す', async () => {
    await explains('`updateProjectItemField` のテストです。選択肢の ID を指定して更新した場合に、更新したアイテムの ID を返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('UpdateProjectItemField', { updateProjectV2ItemFieldValue: { projectV2Item: { id: 'PVTI_test' } } })])
      return { client, server }
    })
    const result = await whenStep('アイテムのフィールドの値を更新する', async () => await client.updateProjectItemField('PVT_proj', 'PVTI_item', 'FIELD_id', 'OPT_id'))
    await thenStep('更新したアイテムの ID を返す', () => {
      expect(result).toBe('PVTI_test')
      expect(graphqlRequests(server)).toEqual([{
        operation: 'UpdateProjectItemField',
        variables: { projectId: 'PVT_proj', itemId: 'PVTI_item', fieldId: 'FIELD_id', optionId: 'OPT_id' },
      }])
    })
  })

  it('updateProjectItemField は、projectV2Item が null の場合に GitHubAPIError が発生する', async () => {
    await explains('`updateProjectItemField` の失敗時のテストです。応答の `projectV2Item` が `null` の場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('UpdateProjectItemField', { updateProjectV2ItemFieldValue: { projectV2Item: JSON_NULL } })])
      return { client }
    })
    const outcome = await whenStep('アイテムのフィールドの値を更新しようとする', async () => await settledOf(async () => await client.updateProjectItemField('PVT_proj', 'PVTI_item', 'FIELD_id', 'OPT_id')))
    await thenStep('projectV2Item が null の場合に GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'failed to update the field'))
    })
  })

  it('deleteProjectItem は、削除したアイテムの ID を返す', async () => {
    await explains('`deleteProjectItem` のテストです。アイテムを削除した場合に、削除したアイテムの ID を返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('DeleteProjectItem', { deleteProjectV2Item: { deletedItemId: 'PVTI_deleted' } })])
      return { client, server }
    })
    const result = await whenStep('プロジェクトのアイテムを削除する', async () => await client.deleteProjectItem('PVT_proj', 'PVTI_item'))
    await thenStep('削除したアイテムの ID を返す', () => {
      expect(result).toBe('PVTI_deleted')
      expect(graphqlRequests(server)).toEqual([{ operation: 'DeleteProjectItem', variables: { projectId: 'PVT_proj', itemId: 'PVTI_item' } }])
    })
  })

  it('deleteProjectItem は、deletedItemId が null の場合に GitHubAPIError が発生する', async () => {
    await explains('`deleteProjectItem` の失敗時のテストです。応答の `deletedItemId` が `null` の場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('DeleteProjectItem', { deleteProjectV2Item: { deletedItemId: JSON_NULL } })])
      return { client }
    })
    const outcome = await whenStep('プロジェクトのアイテムを削除しようとする', async () => await settledOf(async () => await client.deleteProjectItem('PVT_proj', 'PVTI_item')))
    await thenStep('deletedItemId が null の場合に GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'failed to delete the project item'))
    })
  })
})

describe('user のクエリの失敗の扱い', () => {
  it('状態コード 401 でも organization のクエリへ進み、そちらも 401 の場合は GitHubAuthError が発生する', async () => {
    await explains('`getProjectId` のテストです。`user` のクエリが状態コード 401 になる場合も、`organization` のクエリへ進み、そちらも 401 であれば `GitHubAuthError` が発生することを確認します。')
    const { client, server } = await givenStep('ステータス 401 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const unauthorized = { status: 401, text: 'Bad credentials' }
      const { client, server } = await startClient([
        { match: { operation: 'GetProjectIdUser' }, respond: unauthorized, times: 1 },
        { match: { operation: 'GetProjectIdOrg' }, respond: unauthorized, times: 1 },
      ])
      return { client, server }
    })
    const outcome = await whenStep('プロジェクトの ID を取得しようとする', async () => await settledOf(async () => await client.getProjectId('o', 1)))
    await thenStep('GitHubAuthError を発生させ、user と organization の順に問い合わせる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject({ name: 'GitHubAuthError' })
      expect(graphqlRequests(server).map(({ operation }) => operation)).toEqual(['GetProjectIdUser', 'GetProjectIdOrg'])
    })
  })

  it('user のクエリがレート制限になると、organization のクエリを送信せずに RateLimitStop が発生する', async () => {
    await explains('`getProjectId` のテストです。`user` のクエリがレート制限のエラーになる場合、`organization` のクエリを送信せず、`RateLimitStop` が発生することを確認します。')
    const { client, server } = await givenStep('GraphQL のエラーを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        graphqlError('GetProjectIdUser', 'API rate limit exceeded'),
      ])
      return { client, server }
    })
    const outcome = await whenStep('プロジェクトの ID を取得しようとする', async () => await settledOf(async () => await client.getProjectId('o', 1)))
    await thenStep('RateLimitStop を発生させ、user だけに問い合わせる', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject({ name: 'RateLimitStop' })
      expect(graphqlRequests(server).map(({ operation }) => operation)).toEqual(['GetProjectIdUser'])
    })
  })
})

describe('getProjectId', () => {
  it('user にプロジェクトが存在する場合は、その ID を返す', async () => {
    await explains('`getProjectId` のテストです。`user` にプロジェクトが存在する場合は、その ID を返すことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetProjectIdUser', { user: { projectV2: { id: 'PVT_test123' } } })])
      return { client }
    })
    const result = await whenStep('プロジェクトの ID を取得する', async () => await client.getProjectId('testuser', 1))
    await thenStep('プロジェクトの ID PVT_test123 を返す', () => {
      expect(result).toBe('PVT_test123')
    })
  })

  it('user が null の場合は、organization のプロジェクトの ID を返す', async () => {
    await explains('`getProjectId` のテストです。`user` が `null` の場合は、`organization` のクエリへ進み、そのプロジェクトの ID を返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        graphqlData('GetProjectIdUser', { user: JSON_NULL }),
        graphqlData('GetProjectIdOrg', { organization: { projectV2: { id: 'PVT_org456' } } }),
      ])
      return { client, server }
    })
    const result = await whenStep('プロジェクトの ID を取得する', async () => await client.getProjectId('testorg', 2))
    await thenStep('organization のプロジェクトの ID を返す', () => {
      expect(result).toBe('PVT_org456')
      expect(graphqlRequests(server)).toEqual([
        { operation: 'GetProjectIdUser', variables: { owner: 'testorg', projectNumber: 2 } },
        { operation: 'GetProjectIdOrg', variables: { owner: 'testorg', projectNumber: 2 } },
      ])
    })
  })

  it('user と organization のどちらにもプロジェクトが存在しない場合は、GitHubNotFoundError が発生する', async () => {
    await explains('`getProjectId` の失敗時のテストです。`user` と `organization` のどちらにもプロジェクトが存在しない場合は、`GitHubNotFoundError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        graphqlData('GetProjectIdUser', { user: JSON_NULL }),
        graphqlData('GetProjectIdOrg', { organization: JSON_NULL }),
      ])
      return { client }
    })
    const outcome = await whenStep('プロジェクトの ID を取得しようとする', async () => await settledOf(async () => await client.getProjectId('nobody', 99)))
    await thenStep('GitHubNotFoundError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubNotFoundError, 'project not found: nobody/projects/99'))
    })
  })
})

describe('getItemIdByIssue', () => {
  it('指定のプロジェクトのアイテム ID を返す', async () => {
    await explains('`getItemIdByIssue` のテストです。Issue が複数のプロジェクトに紐づく場合は、指定のプロジェクトのアイテム ID を返すことを確認します。')
    const { client, server } = await givenStep('Issue のプロジェクトのアイテムを返す GitHub サーバのテストダブルとクライアントがある', async () => await startClient([graphqlData('GetIssueProjectItems', { repository: { issue: { projectItems: { nodes: [
      { id: 'PVTI_item1', project: { id: 'PVT_proj' } },
      { id: 'PVTI_item2', project: { id: 'PVT_other' } },
    ] } } } })]))
    const result = await whenStep('Issue のアイテム ID を取得する', async () => await client.getItemIdByIssue('PVT_proj', 'owner', 'repo', 123))
    await thenStep('アイテムの ID PVTI_item1 を返し、owner・repo・number を変数として送る', () => {
      expect(result).toBe('PVTI_item1')
      expect(graphqlRequests(server).map(request => request.variables)).toEqual([{ owner: 'owner', repo: 'repo', number: 123 }])
    })
  })

  it('null のアイテムは、読み飛ばす', async () => {
    await explains('`getItemIdByIssue` のテストです。アイテムの一覧に `null` が含まれる場合は、読み飛ばして指定のプロジェクトのアイテム ID を返すことを確認します。')
    const { client } = await givenStep('Issue のプロジェクトのアイテムを返す GitHub サーバのテストダブルとクライアントがある', async () => await startClient([graphqlData('GetIssueProjectItems', { repository: { issue: { projectItems: { nodes: [JSON_NULL, { id: 'PVTI_item1', project: { id: 'PVT_proj' } }] } } } })]))
    const result = await whenStep('Issue のアイテム ID を取得する', async () => await client.getItemIdByIssue('PVT_proj', 'owner', 'repo', 123))
    await thenStep('アイテムの ID PVTI_item1 を返す', () => {
      expect(result).toBe('PVTI_item1')
    })
  })

  it.each([
    ['Issue が存在しない', { repository: { issue: JSON_NULL } }],
    ['リポジトリが存在しない', { repository: JSON_NULL }],
    ['別のプロジェクトにだけ紐づく', { repository: { issue: { projectItems: { nodes: [{ id: 'PVTI_item1', project: { id: 'PVT_other' } }] } } } }],
    ['どのプロジェクトにも紐づかない', { repository: { issue: { projectItems: { nodes: [] } } } }],
  ])('%s場合は、アイテム ID として undefined を返す', async (_label, response) => {
    await explains('`getItemIdByIssue` のテストです。Issue やリポジトリが存在しない場合、またはプロジェクトに紐づかない場合は、`undefined` を返すことを確認します。')
    const { client } = await givenStep('Issue のプロジェクトのアイテムを返す GitHub サーバのテストダブルとクライアントがある', async () => await startClient([graphqlData('GetIssueProjectItems', response)]))
    const result = await whenStep('Issue のアイテム ID を取得する', async () => await client.getItemIdByIssue('PVT_proj', 'owner', 'repo', 123))
    await thenStep('対応するアイテムがないので undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })
})

function boardItemIssue(projectItems: readonly unknown[]): unknown {
  return { repository: { issue: {
    number: 13,
    title: '課題13',
    state: 'OPEN',
    url: 'https://github.com/acme/other/issues/13',
    repository: { owner: { login: 'acme' }, name: 'other' },
    projectItems: { nodes: projectItems },
  } } }
}

describe('getIssueBoardItem', () => {
  it('指定のプロジェクトの項目 ID と進行の列を、ボードの一覧と同じ形で返す', async () => {
    await explains('`getIssueBoardItem` のテストです。指定のプロジェクトのアイテム ID と進行の列を、ボードの一覧と同じ形で返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('GetIssueBoardItem', boardItemIssue([
        { id: 'PVTI_other', project: { id: 'PVT_other' }, fieldValues: { nodes: [{ field: { id: 'F_wf', name: 'pecot-workflow-x' }, name: 'Ready' }] } },
        JSON_NULL,
        { id: 'PVTI_13', project: { id: 'PVT_proj' }, fieldValues: { nodes: [{}, { field: { id: 'F_other', name: 'Status' }, name: 'Todo' }, { field: { id: 'F_wf', name: 'pecot-workflow-x' }, name: 'Blocked' }] } },
      ]))])
      return { client, server }
    })
    const result = await whenStep('Issue のボードのアイテムを取得する', async () => await client.getIssueBoardItem('PVT_proj', 'acme', 'other', 13, 'F_wf'))
    await thenStep('ボードの一覧と同じ形で返す', () => {
      expect(result).toEqual({
        id: 'PVTI_13',
        workflow: 'Blocked',
        title: '課題13',
        content: { number: 13, state: 'OPEN', url: 'https://github.com/acme/other/issues/13', repository: 'acme/other' },
      })
      expect(graphqlRequests(server)).toEqual([{ operation: 'GetIssueBoardItem', variables: { owner: 'acme', repo: 'other', number: 13 } }])
    })
  })

  it('進行の列に値が存在しない場合は、workflow を null にする', async () => {
    await explains('`getIssueBoardItem` のテストです。進行の列に値が存在しない場合は、`workflow` を `null` にすることを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetIssueBoardItem', boardItemIssue([{ id: 'PVTI_13', project: { id: 'PVT_proj' }, fieldValues: { nodes: [] } }]))])
      return { client }
    })
    const result = await whenStep('Issue のボードのアイテムを取得する', async () => await client.getIssueBoardItem('PVT_proj', 'acme', 'other', 13, 'F_wf'))
    await thenStep('workflow を null にする', () => {
      expect(result).toMatchObject({ id: 'PVTI_13', workflow: JSON_NULL })
    })
  })

  it.each([
    ['Issue が存在しない', { repository: { issue: JSON_NULL } }],
    ['リポジトリが存在しない', { repository: JSON_NULL }],
    ['別のプロジェクトにだけ載っている', boardItemIssue([{ id: 'PVTI_x', project: { id: 'PVT_other' }, workflow: JSON_NULL }])],
    ['どのプロジェクトにも載っていない', boardItemIssue([])],
  ])('%s場合は、ボードの項目として undefined を返す', async (_label, response) => {
    await explains('`getIssueBoardItem` のテストです。Issue やリポジトリが存在しない場合、またはプロジェクトに載っていない場合は、`undefined` を返すことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetIssueBoardItem', response)])
      return { client }
    })
    const result = await whenStep('Issue のボードのアイテムを取得する', async () => await client.getIssueBoardItem('PVT_proj', 'acme', 'other', 13, 'F_wf'))
    await thenStep('対応する値がないので undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })

  it('項目 ID が文字列でない場合は、GitHubAPIError が発生する', async () => {
    await explains('`getIssueBoardItem` の失敗時のテストです。アイテム ID が文字列でない場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetIssueBoardItem', boardItemIssue([{ id: 5, project: { id: 'PVT_proj' }, fieldValues: { nodes: [] } }]))])
      return { client }
    })
    const outcome = await whenStep('Issue のボードのアイテムを取得しようとする', async () => await settledOf(async () => await client.getIssueBoardItem('PVT_proj', 'acme', 'other', 13, 'F_wf')))
    await thenStep('GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'malformed GitHub response: projectItems.nodes.id'))
    })
  })
})

describe('linkRepositoryToProject', () => {
  const projectFound = graphqlData('GetProjectIdUser', { user: { projectV2: { id: 'PVT_proj' } } })
  const repositoryFound = graphqlData('GetRepositoryId', { repository: { id: 'R_repo' } })

  it('リンクに成功した場合は、linked を返す', async () => {
    await explains('`linkRepositoryToProject` のテストです。リンクが成功した場合は、`linked` を返し、プロジェクトとリポジトリの ID を変数にして送信することを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([
        projectFound,
        repositoryFound,
        graphqlData('LinkProjectRepository', { linkProjectV2ToRepository: { repository: { id: 'R_repo', nameWithOwner: 'owner/repo' } } }),
      ])
      return { client, server }
    })
    const result = await whenStep('リポジトリをプロジェクトにリンクする', async () => await client.linkRepositoryToProject('owner', 1, 'owner', 'repo'))
    await thenStep('linked の状態を返し、プロジェクトとリポジトリの ID を取得してから紐付けの要求を送る', () => {
      expect(result).toEqual({ status: 'linked', detail: '' })
      expect(graphqlRequests(server).map(({ operation }) => operation)).toEqual(['GetProjectIdUser', 'GetRepositoryId', 'LinkProjectRepository'])
      expect(graphqlRequests(server).at(2)?.variables).toEqual({ projectId: 'PVT_proj', repositoryId: 'R_repo' })
    })
  })

  it.each(['already linked', 'Repository already exists in project'])('「%s」のエラーは、already_linked にして GitHub のメッセージを detail に含める', async (message) => {
    await explains('`linkRepositoryToProject` のテストです。すでにリンクされているエラーの場合は、`already_linked` を返し、GitHub のメッセージを `detail` に含めることを確認します。')
    const { client } = await givenStep('GraphQL のエラーを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([projectFound, repositoryFound, graphqlError('LinkProjectRepository', message)])
      return { client }
    })
    const result = await whenStep('リポジトリをプロジェクトにリンクする', async () => await client.linkRepositoryToProject('owner', 1, 'owner', 'repo'))
    await thenStep('already_linked の状態と GraphQL のエラー文を返す', () => {
      expect(result).toEqual({ status: 'already_linked', detail: `GraphQL query error: {'message': '${message}'}` })
    })
  })

  it('プロジェクトが存在しない場合は、failed を返し、GitHubNotFoundError と同じメッセージを detail に含める', async () => {
    await explains('`linkRepositoryToProject` のテストです。プロジェクトが存在しない場合は、`failed` を返し、`GitHubNotFoundError` と同じメッセージを `detail` に含めることを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        graphqlData('GetProjectIdUser', { user: JSON_NULL }),
        graphqlData('GetProjectIdOrg', { organization: JSON_NULL }),
      ])
      return { client }
    })
    const result = await whenStep('リポジトリをプロジェクトにリンクする', async () => await client.linkRepositoryToProject('owner', 1, 'owner', 'repo'))
    await thenStep('GitHubNotFoundError と同じメッセージを detail に含める', () => {
      expect(result).toEqual({
        status: 'failed',
        detail: 'project not found: owner/projects/1',
      })
    })
  })

  it('リポジトリが存在しない場合は、failed を返し、存在しないリポジトリを示すメッセージを detail に含める', async () => {
    await explains('`linkRepositoryToProject` のテストです。リポジトリが存在しない場合は、`failed` を返し、存在しないリポジトリを示すメッセージを `detail` に含めることを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([projectFound, graphqlData('GetRepositoryId', { repository: JSON_NULL })])
      return { client }
    })
    const result = await whenStep('リポジトリをプロジェクトにリンクする', async () => await client.linkRepositoryToProject('owner', 1, 'owner', 'nonexistent'))
    await thenStep('存在しないリポジトリを示すメッセージを detail に含める', () => {
      expect(result).toEqual({
        status: 'failed',
        detail: 'repository not found: owner/nonexistent',
      })
    })
  })

  it('その他の API エラーの場合は、failed を返し、GraphQL のエラー文を detail に含める', async () => {
    await explains('`linkRepositoryToProject` のテストです。それ以外の API エラーの場合は、`failed` を返し、GraphQL のエラー文を `detail` に含めることを確認します。')
    const { client } = await givenStep('GraphQL のエラーを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([projectFound, repositoryFound, graphqlError('LinkProjectRepository', 'Some API error')])
      return { client }
    })
    const result = await whenStep('リポジトリをプロジェクトにリンクする', async () => await client.linkRepositoryToProject('owner', 1, 'owner', 'repo'))
    await thenStep('GraphQL のエラー文を detail に含める', () => {
      expect(result).toEqual({
        status: 'failed',
        detail: 'GraphQL query error: {\'message\': \'Some API error\'}',
      })
    })
  })

  it('repository が null の応答は、failed を返し、detail を unexpected response にする', async () => {
    await explains('`linkRepositoryToProject` のテストです。応答の `repository` が `null` の場合は、`failed` を返し、`detail` を `unexpected response` にすることを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([projectFound, repositoryFound, graphqlData('LinkProjectRepository', { linkProjectV2ToRepository: { repository: JSON_NULL } })])
      return { client }
    })
    const result = await whenStep('リポジトリをプロジェクトにリンクする', async () => await client.linkRepositoryToProject('owner', 1, 'owner', 'repo'))
    await thenStep('detail を unexpected response にする', () => {
      expect(result).toEqual({ status: 'failed', detail: 'unexpected response' })
    })
  })

  it('nameWithOwner が存在しない場合も、linked を返す', async () => {
    await explains('`linkRepositoryToProject` のテストです。応答に `nameWithOwner` が存在しない場合も、`linked` を返すことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([projectFound, repositoryFound, graphqlData('LinkProjectRepository', { linkProjectV2ToRepository: { repository: { id: 'R_repo' } } })])
      return { client }
    })
    const result = await whenStep('リポジトリをプロジェクトにリンクする', async () => await client.linkRepositoryToProject('owner', 1, 'owner', 'repo'))
    await thenStep('linked の状態を返す', () => {
      expect(result).toEqual({ status: 'linked', detail: '' })
    })
  })
})

describe('getProjectFields', () => {
  const project = { id: 'PVT_1', title: 'P', url: 'https://github.com/users/u/projects/1', fields: { nodes: [{ id: 'F1', name: 'Status' }] } }

  it('user のプロジェクトとフィールドを返す', async () => {
    await explains('`getProjectFields` のテストです。`user` のプロジェクトが存在する場合は、そのプロジェクトとフィールドを返すことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('GetProjectFieldsUser', { user: { projectV2: project } })])
      return { client, server }
    })
    const result = await whenStep('プロジェクトのフィールドを取得する', async () => await client.getProjectFields('u', 1))
    await thenStep('プロジェクトとフィールドを返し、owner と projectNumber を変数として送る', () => {
      expect(result).toEqual(project)
      expect(graphqlRequests(server)).toEqual([{ operation: 'GetProjectFieldsUser', variables: { owner: 'u', projectNumber: 1 } }])
    })
  })

  it('user が null の場合は、organization のプロジェクトとフィールドを返す', async () => {
    await explains('`getProjectFields` のテストです。`user` が `null` の場合は、`organization` のプロジェクトを返すことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetProjectFieldsUser', { user: JSON_NULL }), graphqlData('GetProjectFieldsOrg', { organization: { projectV2: project } })])
      return { client }
    })
    const result = await whenStep('プロジェクトのフィールドを取得する', async () => await client.getProjectFields('o', 1))
    await thenStep('organization のプロジェクトとフィールドを返す', () => {
      expect(result).toEqual(project)
    })
  })

  it('user と organization のどちらも存在しない場合は、フィールドの取得で undefined を返す', async () => {
    await explains('`getProjectFields` のテストです。`user` と `organization` のどちらも存在しない場合は、`undefined` を返すことを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetProjectFieldsUser', { user: JSON_NULL }), graphqlData('GetProjectFieldsOrg', { organization: JSON_NULL })])
      return { client }
    })
    const result = await whenStep('プロジェクトのフィールドを取得する', async () => await client.getProjectFields('nobody', 1))
    await thenStep('フィールドの取得で undefined を返す', () => {
      expect(result).toBeUndefined()
    })
  })
})

describe('createProjectField', () => {
  const options = [
    { name: 'Backlog', color: 'RED', description: 'Epic置き場' },
    { name: 'Ready', color: 'GREEN', description: '未着手' },
  ]

  it('作成したフィールドを返し、projectId・name・options を変数として送信する', async () => {
    await explains('`createProjectField` のテストです。フィールドを作成した場合は、作成したフィールドを返し、`projectId`・`name`・`options` を変数として送信することを確認します。')
    const { created, client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const created = { id: 'PVTSSF_new123', name: 'pecot-workflow', options: [{ id: 'opt1', name: 'Backlog' }, { id: 'opt2', name: 'Ready' }] }
      const { client, server } = await startClient([graphqlData('CreateProjectField', { createProjectV2Field: { projectV2Field: created } })])
      return { created, client, server }
    })
    const result = await whenStep('プロジェクトのフィールドを作成する', async () => await client.createProjectField('PVT_test123', 'pecot-workflow', options, notCompleted))
    await thenStep('projectId・name・options を変数として送信する', () => {
      expect(result).toEqual(created)
      expect(graphqlRequests(server)).toEqual([{ operation: 'CreateProjectField', variables: { projectId: 'PVT_test123', name: 'pecot-workflow', options } }])
    })
  })

  it('フィールドの作成で projectV2Field が null の場合は、GitHubAPIError が発生する', async () => {
    await explains('`createProjectField` の失敗時のテストです。応答の `projectV2Field` が `null` の場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('CreateProjectField', { createProjectV2Field: { projectV2Field: JSON_NULL } })])
      return { client }
    })
    const outcome = await whenStep('プロジェクトのフィールドを作成しようとする', async () => await settledOf(async () => await client.createProjectField('PVT_test123', 'pecot-workflow', options, notCompleted)))
    await thenStep('GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'failed to create the field'))
    })
  })

  it('フィールドの作成で GraphQL のエラーの場合は、GraphQL のエラー文を含む GitHubAPIError が発生する', async () => {
    await explains('`createProjectField` の失敗時のテストです。GraphQL のエラーの場合は、GraphQL のエラー文を含む `GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のエラーを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlError('CreateProjectField', 'GraphQL error')])
      return { client }
    })
    const outcome = await whenStep('プロジェクトのフィールドを作成しようとする', async () => await settledOf(async () => await client.createProjectField('PVT_test123', 'pecot-workflow', options, notCompleted)))
    await thenStep('GraphQL のエラー文を含む GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(
        failure(GitHubAPIError, 'GraphQL query error: {\'message\': \'GraphQL error\'}'),
      )
    })
  })
})

describe('renameProjectField', () => {
  it('改名後のフィールドを返し、fieldId と name だけを送信して選択肢は送信しない', async () => {
    await explains('`renameProjectField` のテストです。フィールドを改名した場合は、改名後のフィールドを返し、`fieldId` と `name` だけを送信して選択肢は送信しないことを確認します。')
    const { renamed, client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const renamed = { id: 'PVTSSF_f1', name: 'pecot-status' }
      const { client, server } = await startClient([graphqlData('RenameProjectField', { updateProjectV2Field: { projectV2Field: renamed } })])
      return { renamed, client, server }
    })
    const result = await whenStep('プロジェクトのフィールドの名前を変える', async () => await client.renameProjectField('PVTSSF_f1', 'pecot-status', notCompleted))
    await thenStep('fieldId と name だけを送信して選択肢は送信しない', () => {
      expect(result).toEqual(renamed)
      expect(graphqlRequests(server)).toEqual([{ operation: 'RenameProjectField', variables: { fieldId: 'PVTSSF_f1', name: 'pecot-status' } }])
    })
  })

  it('フィールドの改名で projectV2Field が null の場合は、GitHubAPIError が発生する', async () => {
    await explains('`renameProjectField` の失敗時のテストです。応答の `projectV2Field` が `null` の場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('RenameProjectField', { updateProjectV2Field: { projectV2Field: JSON_NULL } })])
      return { client }
    })
    const outcome = await whenStep('プロジェクトのフィールドの名前を変えようとする', async () => await settledOf(async () => await client.renameProjectField('PVTSSF_f1', 'pecot-status', notCompleted)))
    await thenStep('GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'failed to rename the field'))
    })
  })
})

describe('deleteProjectField', () => {
  it('削除したフィールドを返し、fieldId だけを送信する', async () => {
    await explains('`deleteProjectField` のテストです。フィールドを削除した場合は、削除したフィールドを返し、`fieldId` だけを送信することを確認します。')
    const { deleted, client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const deleted = { id: 'PVTSSF_p', name: 'pecot-priority' }
      const { client, server } = await startClient([graphqlData('DeleteProjectField', { deleteProjectV2Field: { projectV2Field: deleted } })])
      return { deleted, client, server }
    })
    const result = await whenStep('プロジェクトのフィールドを削除する', async () => await client.deleteProjectField('PVTSSF_p', notCompleted))
    await thenStep('fieldId だけを送信する', () => {
      expect(result).toEqual(deleted)
      expect(graphqlRequests(server)).toEqual([{ operation: 'DeleteProjectField', variables: { fieldId: 'PVTSSF_p' } }])
    })
  })

  it('フィールドの削除で projectV2Field が null の場合は、GitHubAPIError が発生する', async () => {
    await explains('`deleteProjectField` の失敗時のテストです。応答の `projectV2Field` が `null` の場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('DeleteProjectField', { deleteProjectV2Field: { projectV2Field: JSON_NULL } })])
      return { client }
    })
    const outcome = await whenStep('プロジェクトのフィールドを削除しようとする', async () => await settledOf(async () => await client.deleteProjectField('PVTSSF_p', notCompleted)))
    await thenStep('GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'failed to delete the field'))
    })
  })
})

describe('updateProjectFieldOptions', () => {
  const options = [
    { id: 'opt1', name: 'Backlog', color: 'RED', description: 'Epic置き場' },
    { name: 'Blocked', color: 'ORANGE', description: '待ち' },
  ]

  it('更新後のフィールドを返し、id を持つ選択肢をそのまま送信する', async () => {
    await explains('`updateProjectFieldOptions` のテストです。選択肢を更新した場合は、更新後のフィールドを返し、`id` を持つ選択肢をそのまま送信することを確認します。')
    const { updated, client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const updated = { id: 'PVTSSF_f1', name: 'pecot-workflow', options: [{ id: 'opt1', name: 'Backlog' }, { id: 'opt9', name: 'Blocked' }] }
      const { client, server } = await startClient([graphqlData('UpdateProjectField', { updateProjectV2Field: { projectV2Field: updated } })])
      return { updated, client, server }
    })
    const result = await whenStep('プロジェクトのフィールドの選択肢を更新する', async () => await client.updateProjectFieldOptions('PVTSSF_f1', options))
    await thenStep('id を持つ選択肢をそのまま送信する', () => {
      expect(result).toEqual(updated)
      expect(graphqlRequests(server)).toEqual([{ operation: 'UpdateProjectField', variables: { fieldId: 'PVTSSF_f1', options } }])
    })
  })

  it('選択肢の更新で projectV2Field が null の場合は、GitHubAPIError が発生する', async () => {
    await explains('`updateProjectFieldOptions` の失敗時のテストです。応答の `projectV2Field` が `null` の場合は、`GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('UpdateProjectField', { updateProjectV2Field: { projectV2Field: JSON_NULL } })])
      return { client }
    })
    const outcome = await whenStep('プロジェクトのフィールドの選択肢を更新しようとする', async () => await settledOf(async () => await client.updateProjectFieldOptions('PVTSSF_f1', options)))
    await thenStep('GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'failed to update the field'))
    })
  })

  it('選択肢の更新で GraphQL のエラーの場合は、GraphQL のエラー文を含む GitHubAPIError が発生する', async () => {
    await explains('`updateProjectFieldOptions` の失敗時のテストです。GraphQL のエラーの場合は、GraphQL のエラー文を含む `GitHubAPIError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のエラーを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlError('UpdateProjectField', 'GraphQL error')])
      return { client }
    })
    const outcome = await whenStep('プロジェクトのフィールドの選択肢を更新しようとする', async () => await settledOf(async () => await client.updateProjectFieldOptions('PVTSSF_f1', options)))
    await thenStep('GraphQL のエラー文を含む GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(
        failure(GitHubAPIError, 'GraphQL query error: {\'message\': \'GraphQL error\'}'),
      )
    })
  })
})

function fieldValue(fieldId: unknown): unknown {
  return { field: { id: fieldId } }
}

describe('getItemSetFieldIds', () => {
  it('指定のプロジェクトの指定のアイテムについて、値が設定されているフィールドの ID を返す', async () => {
    await explains('`getItemSetFieldIds` のテストです。指定のプロジェクトの指定のアイテムについて、値が設定されているフィールドの ID だけを返すことを確認します。')
    const { client, server } = await givenStep('Issue のプロジェクトのアイテムを返す GitHub サーバのテストダブルとクライアントがある', async () => await startClient([graphqlData('GetIssueProjectItems', { repository: { issue: { projectItems: { nodes: [
      { id: 'PVTI_other', project: { id: 'PVT_proj' }, fieldValues: { nodes: [fieldValue('F_other')] } },
      { id: 'PVTI_item', project: { id: 'PVT_other' }, fieldValues: { nodes: [fieldValue('F_wrong_project')] } },
      { id: 'PVTI_item', project: { id: 'PVT_proj' }, fieldValues: { nodes: [fieldValue('F_workflow'), {}, JSON_NULL, fieldValue(1), fieldValue('F_priority')] } },
    ] } } } })]))
    const result = await whenStep('アイテムの設定済みのフィールドの ID を取得する', async () => await client.getItemSetFieldIds('PVT_proj', 'owner', 'repo', 123, 'PVTI_item'))
    await thenStep('値が設定されているフィールドの ID を返す', () => {
      expect(result).toEqual(new Set(['F_workflow', 'F_priority']))
      expect(graphqlRequests(server).map(request => request.variables)).toEqual([{ owner: 'owner', repo: 'repo', number: 123 }])
    })
  })

  it.each([
    ['Issue が存在しない', { repository: { issue: JSON_NULL } }],
    ['リポジトリが存在しない', { repository: JSON_NULL }],
    ['アイテムが存在しない', { repository: { issue: { projectItems: { nodes: [] } } } }],
    ['値が設定されていない', { repository: { issue: { projectItems: { nodes: [{ id: 'PVTI_item', project: { id: 'PVT_proj' }, fieldValues: { nodes: [] } }] } } } }],
  ])('%s場合は、空の集合を返す', async (_label, response) => {
    await explains('`getItemSetFieldIds` のテストです。Issue・リポジトリ・アイテムが存在しない場合や、値が設定されていない場合は、空の集合を返すことを確認します。')
    const { client } = await givenStep('Issue のプロジェクトのアイテムを返す GitHub サーバのテストダブルとクライアントがある', async () => await startClient([graphqlData('GetIssueProjectItems', response)]))
    const result = await whenStep('アイテムの設定済みのフィールドの ID を取得する', async () => await client.getItemSetFieldIds('PVT_proj', 'owner', 'repo', 123, 'PVTI_item'))
    await thenStep('空の集合を返す', () => {
      expect(result.size).toBe(0)
    })
  })
})

describe('getProjectViewTarget', () => {
  const project = {
    url: 'https://github.com/orgs/acme/projects/3',
    views: { nodes: [{ number: 1, name: 'Board' }, JSON_NULL] },
    fields: { nodes: [{ databaseId: 11, name: 'pecot-status' }, {}, { databaseId: 22, name: 'pecot-lane' }, { databaseId: 33, name: 'pecot-lane' }] },
  }

  it('組織のボードは、所有者の種類・URL・ビュー・single select の欄の databaseId を返し、同じ名前の欄は後のものを使う', async () => {
    await explains('`getProjectViewTarget` のテストです。組織のボードの場合は、所有者の種類・URL・ビュー・single select の欄の `databaseId` を返し、同じ名前の欄は後のものを使うことを確認します。')
    const { client, server } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([graphqlData('GetProjectViewTarget', { repositoryOwner: { __typename: 'Organization', projectV2: project } })])
      return { client, server }
    })
    const result = await whenStep('ビューの作成先を取得する', async () => await client.getProjectViewTarget('acme', 3))
    await thenStep('同じ名前の欄は後のものを使う', () => {
      expect(result).toEqual({
        owner: 'acme',
        number: 3,
        ownerKind: 'Organization',
        userId: undefined,
        url: 'https://github.com/orgs/acme/projects/3',
        views: [{ number: 1, name: 'Board' }],
        fieldDatabaseIds: new Map([['pecot-status', 11], ['pecot-lane', 33]]),
      })
      expect(graphqlRequests(server)).toEqual([{ operation: 'GetProjectViewTarget', variables: { owner: 'acme', projectNumber: 3 } }])
    })
  })

  it('個人のボードは、User の数値の ID を userId に含める', async () => {
    await explains('`getProjectViewTarget` のテストです。個人のボードの場合は、`User` の数値の ID を `userId` に含めることを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([graphqlData('GetProjectViewTarget', { repositoryOwner: { __typename: 'User', databaseId: 4242, projectV2: project } })])
      return { client }
    })
    const result = await whenStep('ビューの作成先を取得する', async () => await client.getProjectViewTarget('someone', 3))
    await thenStep('User の数値の ID を userId に含める', () => {
      expect(result).toMatchObject({ ownerKind: 'User', userId: 4242 })
    })
  })

  it('所有者またはボードが存在しない場合は、それぞれを示すメッセージの GitHubNotFoundError が発生する', async () => {
    await explains('`getProjectViewTarget` の失敗時のテストです。所有者またはボードが存在しない場合は、それぞれを示すメッセージの `GitHubNotFoundError` が発生することを確認します。')
    const { client } = await givenStep('GraphQL のデータを返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        graphqlData('GetProjectViewTarget', { repositoryOwner: JSON_NULL }),
        graphqlData('GetProjectViewTarget', { repositoryOwner: { __typename: 'Organization', projectV2: JSON_NULL } }),
      ])
      return { client }
    })
    const missingOwner = await whenStep('存在しない所有者のボードのビューの作成先を取得しようとする', async () => await settledOf(async () => await client.getProjectViewTarget('nobody', 3)))
    const missingProject = await whenStep('存在しないボードのビューの作成先を取得しようとする', async () => await settledOf(async () => await client.getProjectViewTarget('acme', 3)))
    await thenStep('所有者が無い場合と、ボードが無い場合で、それぞれ別のメッセージの GitHubNotFoundError を発生させる', async () => {
      await expect(replayAsync(missingOwner)).rejects.toMatchObject(failure(GitHubNotFoundError, 'owner not found: nobody'))
      await expect(replayAsync(missingProject)).rejects.toMatchObject(failure(GitHubNotFoundError, 'project not found: acme/projects/3'))
    })
  })
})

describe('createProjectView', () => {
  const body: ProjectViewBody = { name: 'Lanes', layout: 'board', vertical_group_by: [11], group_by: [22] }
  const view = { id: 7, number: 2, name: 'Lanes', layout: 'board', html_url: 'https://github.com/orgs/acme/projects/3/views/2' }
  const target = { owner: 'acme', number: 3, url: 'https://github.com/orgs/acme/projects/3', views: [], fieldDatabaseIds: new Map<string, number>() }

  it('組織のボードは、/orgs/{org}/projectsV2/{number}/views へ本文の 4 つの項目を POST し、作成したビューを返す', async () => {
    await explains('`createProjectView` のテストです。組織のボードの場合は、`/orgs/{org}/projectsV2/{number}/views` へ本文の 4 つの項目を POST し、作成したビューを返すことを確認します。')
    const { client, server } = await givenStep('ステータス 201 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('POST', '/orgs/acme/projectsV2/3/views', { status: 201, body: view })])
      return { client, server }
    })
    const result = await whenStep('プロジェクトのビューを作成する', async () => await client.createProjectView({ ...target, ownerKind: 'Organization', userId: undefined }, body))
    await thenStep('作成したビューを返す', () => {
      expect(result).toEqual(view)
      expect(restRequests(server).map(({ method, path, body: sent }) => ({ method, path, body: sent }))).toEqual([{ method: 'POST', path: '/orgs/acme/projectsV2/3/views', body }])
    })
  })

  it('個人のボードは、/users/{user_id}/projectsV2/{number}/views へ数値の ID を使って POST する', async () => {
    await explains('`createProjectView` のテストです。個人のボードの場合は、`/users/{user_id}/projectsV2/{number}/views` へ数値の ID を使って POST することを確認します。')
    const { client, server } = await givenStep('ステータス 201 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('POST', '/users/4242/projectsV2/3/views', { status: 201, body: view })])
      return { client, server }
    })
    await whenStep('プロジェクトのビューを作成する', async () => {
      await client.createProjectView({ ...target, owner: 'someone', ownerKind: 'User', userId: 4242 }, body)
    })
    await thenStep('ユーザーの数値の ID を含むパスで要求を送る', () => {
      expect(restRequests(server).map(request => request.path)).toEqual(['/users/4242/projectsV2/3/views'])
    })
  })

  it('組織の名前に空白が含まれる場合は、パスの 1 区間として符号化して送信する', async () => {
    await explains('`createProjectView` のテストです。組織の名前に空白が含まれる場合は、パスの 1 区間として符号化して送信することを確認します。')
    const { client, server } = await givenStep('ステータス 201 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([restResponse('POST', '/orgs/a%20b/projectsV2/3/views', { status: 201, body: view })])
      return { client, server }
    })
    await whenStep('プロジェクトのビューを作成する', async () => {
      await client.createProjectView({ ...target, owner: 'a b', ownerKind: 'Organization', userId: undefined }, body)
    })
    await thenStep('パスの 1 区間として符号化して送信する', () => {
      expect(restRequests(server).map(request => request.path)).toEqual(['/orgs/a%20b/projectsV2/3/views'])
    })
  })

  it('個人のボードで userId が存在しない場合は、リクエストを送信せず、GitHubAPIError が発生する', async () => {
    await explains('`createProjectView` の失敗時のテストです。個人のボードで `userId` が存在しない場合は、リクエストを送信せず、`GitHubAPIError` が発生することを確認します。')
    const { client, server } = await givenStep('応答を用意しない GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client, server } = await startClient([])
      return { client, server }
    })
    const outcome = await whenStep('プロジェクトのビューを作成しようとする', async () => await settledOf(async () => await client.createProjectView({ ...target, ownerKind: 'User', userId: undefined }, body)))
    await thenStep('GitHubAPIError が発生する', async () => {
      await expect(replayAsync(outcome)).rejects.toMatchObject(failure(GitHubAPIError, 'could not read the user id of acme'))
      expect(restRequests(server)).toEqual([])
    })
  })

  it('404 の場合は GitHubNotFoundError、403 の場合は状態コードを保持した GitHubAPIError が発生する', async () => {
    await explains('`createProjectView` の失敗時のテストです。状態コード 404 の場合は `GitHubNotFoundError`、403 の場合は状態コードを保持した `GitHubAPIError` が発生することを確認します。')
    const { client, organization } = await givenStep('ステータス 404・403 の応答を返す GitHub サーバのテストダブルとクライアントがある', async () => {
      const { client } = await startClient([
        restResponse('POST', '/orgs/acme/projectsV2/3/views', { status: 404, body: { message: 'Not Found' } }),
        restResponse('POST', '/orgs/acme/projectsV2/3/views', { status: 403, body: { message: 'Resource not accessible by integration' } }),
      ])
      const organization: ProjectViewTarget = { ...target, ownerKind: 'Organization', userId: undefined }
      return { client, organization }
    })
    const notFound = await whenStep('404 が返るビューの作成を試みる', async () => await settledOf(async () => await client.createProjectView(organization, body)))
    const denied = await whenStep('403 が返るビューの作成を試みる', async () => await settledOf(async () => await client.createProjectView(organization, body)))
    await thenStep('404 の場合は GitHubNotFoundError、403 の場合は状態コードを保持した GitHubAPIError が発生する', async () => {
      await expect(replayAsync(notFound)).rejects.toMatchObject({ name: 'GitHubNotFoundError', statusCode: 404 })
      await expect(replayAsync(denied)).rejects.toMatchObject(failure(GitHubAPIError, 'access denied', { statusCode: 403 }))
    })
  })
})
