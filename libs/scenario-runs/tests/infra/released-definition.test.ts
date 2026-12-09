import { describe, expect, it, onTestFinished } from 'vitest'

import { definitionAt, releaseTagPattern } from '../../src/infra/released-definition.js'
import { explains } from '../_helpers/explains.js'
import { temporaryRepository } from '../_helpers/repository.js'
import type { TemporaryRepository } from '../_helpers/repository.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../_helpers/step.js'
import { thrownMessage } from '../_helpers/thrown.js'

const DEFINITION = 'plugins/pecot-workflow/interface/generated.json'
const TAG = 'pecot-workflow-v1.0.0'

function repositoryWithTag(tools: readonly string[]): TemporaryRepository {
  const repository = temporaryRepository()
  onTestFinished(() => {
    repository.remove()
  })
  repository.write('nx.json', JSON.stringify({ release: { groups: { 'pecot-workflow': { releaseTag: { pattern: 'pecot-workflow-v{version}' } } } } }))
  repository.write(DEFINITION, JSON.stringify({ entries: tools.map(tool => ({ surfaces: { mcp: { tool } } })) }))
  repository.commit('release')
  repository.git('tag', TAG)
  return repository
}

describe('released-definition', () => {
  it('nx.json の project の releaseTag.pattern を返し、無ければ project の名前で失敗する', async () => {
    await explains('タグの形の読み取りのテストです。nx.json に project の releaseTag.pattern がある場合はその形を返し、無い場合は project の名前を含めて失敗することを確認します。')
    const repository = givenStepSync('nx.json に pecot-workflow の releaseTag.pattern がある', () => repositoryWithTag(['board_show']))
    const read = whenStepSync('pecot-workflow と pecot-tools の形を読む', () => ({
      pattern: releaseTagPattern(repository.root, 'pecot-workflow'),
      missing: thrownMessage(() => releaseTagPattern(repository.root, 'pecot-tools')),
    }))
    thenStepSync('pecot-workflow は形を返し、pecot-tools は失敗する', () => {
      expect(read.pattern).toBe('pecot-workflow-v{version}')
      expect(read.missing).toBe('nx.json に pecot-tools の releaseTag.pattern がありません')
    })
  })

  it('手元に無いタグは origin から取得し、そのタグの時点の定義書を返す', async () => {
    await explains('タグの時点の定義書の読み取りのテストです。タグが手元にある場合はそのまま読み、手元に無い場合は origin からタグを取得してから、作業ツリーと違うタグの時点の定義書を返すことを確認します。')
    const origin = givenStepSync('origin にタグ v1.0.0 があり、手元は origin を clone した後に定義書を変えている', () => repositoryWithTag(['board_show']))
    const local = givenStepSync('origin を remote に持つ手元のリポ', () => {
      const created = temporaryRepository()
      onTestFinished(() => {
        created.remove()
      })
      created.git('remote', 'add', 'origin', origin.root)
      created.git('fetch', '--quiet', '--no-tags', 'origin', 'main')
      created.git('checkout', '--quiet', '-B', 'main', 'FETCH_HEAD')
      created.write(DEFINITION, JSON.stringify({ entries: [{ surfaces: { mcp: { tool: 'app_create' } } }] }))
      created.commit('unreleased')
      return created
    })
    const read = whenStepSync('タグの時点の定義書を 2 回読む', () => {
      const readDefinition = definitionAt(local.root, 'pecot-workflow')
      return { first: readDefinition(TAG), second: readDefinition(TAG) }
    })
    thenStepSync('タグを取得し、タグの時点の定義書を返す', () => {
      const expected = { entries: [{ surfaces: { mcp: { tool: 'board_show' } } }] }
      expect(read.first).toEqual(expected)
      expect(read.second).toEqual(expected)
      expect(local.git('tag', '--list').trim()).toBe(TAG)
    })
  })
})
