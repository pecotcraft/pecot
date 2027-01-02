/**
@module-tag component-integration
*/
/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはこのリポのワークフローと package.json だけ */
// 利用者のリポに置くワークフローが、pecot の action を今の版のタグで指すことを確かめる。
// 中身の形は、プラグインの写しを読む plugins/pecot-workflow/cli/tests/*-workflow-template.test.ts が確かめる。
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { testFeature } from './_helpers/test-feature.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

import { SOURCE } from '../bin/sync-plugin-templates.js'
import { registeredSettingNames } from '@pecot/workflow-core/domain/workflow-template.js'

testFeature('PA-WORKFLOW-COMMON')

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..')
const PACKAGE: unknown = JSON.parse(readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'))
const VERSION = typeof PACKAGE === 'object' && PACKAGE !== null ? String(Reflect.get(PACKAGE, 'version')) : ''
const TEMPLATES = readdirSync(SOURCE).filter(name => name.endsWith('.yml')).toSorted((a, b) => a.localeCompare(b))
const PECOT_ACTION = /uses: pecotcraft\/pecot\/(?:packages\/pecot-)?actions\/([a-z-]+)@(\S+)/gu

function read(name: string): string {
  return readFileSync(path.join(SOURCE, name), 'utf8')
}

describe('packages/pecot-actions/workflows', () => {
  it('pecot-github-ops.yml は、workflow_doctor が確かめる名前の登録の有無を、すべて registered に書く', async () => {
    await explains('`pecot-github-ops.yml` が github-ops の action に渡す `registered` のテストです。ワークフローの要件の名前と、前の名前の App の鍵のすべてについて、値があるかの式を書くことを確認します。')
    const text = await givenStep('pecot-github-ops.yml を読み込む', () => read('pecot-github-ops.yml'))
    const written = await whenStep('registered に書いた式の名前を読み出す', () => Array.from(text.matchAll(/^ +"(\w+)": \$\{\{ (vars|secrets)\.(\w+) != '' \}\},?$/gmu), match => `${match[2] === 'vars' ? 'variable' : 'secret'} ${String(match[1])} ${String(match[3])}`))
    await thenStep('workflow-core の一覧の名前と同じになる', () => {
      const expected = registeredSettingNames().map(setting => `${setting.kind} ${setting.name} ${setting.name}`)
      expect(written.toSorted((a, b) => a.localeCompare(b))).toEqual(expected.toSorted((a, b) => a.localeCompare(b)))
    })
  })

  it('先頭のコメントは 1 つの App の鍵の名前を記載し、前の形の鍵の名前と廃止した自動処理を記載しない', async () => {
    await explains('利用者のリポに置く pecot-actions のワークフローの、先頭のコメントのテストです。App を使う 2 つのワークフローが、`PECOT_WORKFLOW_APP_` で始まる 2 つの名前を記載することを確認します。4 つのどれも、`PECOT_AGENT_APP_`・`PECOT_BOARD_SYNC_APP_`・`automated fix workflow` を記載しないことも確認します。')
    await givenStep('ワークフローのディレクトリがある', () => SOURCE)
    const comments = await whenStep('ワークフローごとに、先頭のコメントを読み出す', () => new Map(TEMPLATES.map((name) => {
      const lines = read(name).split('\n')
      const end = lines.findIndex(line => !line.startsWith('#'))
      return [name, lines.slice(0, end === -1 ? lines.length : end).join('\n')]
    })))
    await thenStep('App を使う 2 つが新しい鍵の名前を記載し、どれも前の形の鍵の名前と廃止した自動処理を記載しない', () => {
      for (const name of ['pecot-board-sync.yml', 'pecot-github-ops.yml']) {
        expect(comments.get(name)).toContain('PECOT_WORKFLOW_APP_CLIENT_ID')
        expect(comments.get(name)).toContain('PECOT_WORKFLOW_APP_PRIVATE_KEY')
      }
      for (const comment of comments.values()) {
        expect(comment).not.toContain('PECOT_AGENT_APP_')
        expect(comment).not.toContain('PECOT_BOARD_SYNC_APP_')
        expect(comment).not.toContain('automated fix workflow')
      }
    })
  })

  it('記入欄に置く既定の行は、コメントと、利用者が値を設定する PECOT_REVIEW_EXTRA_ALLOWED_TOOLS だけにする', async () => {
    await explains('利用者が行を追加する記入欄（`:begin` と `:end` のコメントの間）のテストです。更新では記入欄の行を引き継ぐので、後の版で変更する行を記入欄に置いていないことを確認します。')
    await givenStep('ワークフローのディレクトリがある', () => SOURCE)
    const lines = await whenStep('記入欄の、コメントでない行を読み出す', () => TEMPLATES.flatMap(name =>
      Array.from(read(name).matchAll(/# (pecot-[\w-]+:[\w-]+):begin\n([\s\S]*?)# \1:end/gu), match => match[2] ?? '')
        .flatMap(field => field.split('\n').map(line => line.trim()).filter(line => line !== '' && !line.startsWith('#')))))
    await thenStep('値を設定する行だけがある', () => {
      expect(lines).toEqual(['PECOT_REVIEW_EXTRA_ALLOWED_TOOLS: ""'])
    })
  })

  it('ワークフローは 4 つで、どれも 1 行目に版の目印を持つ', async () => {
    await explains('利用者のリポに置く pecot-actions のワークフロー（`packages/pecot-actions/workflows/`）のテストです。ワークフローが 4 つあり、どれも 1 行目に `pecot-workflow-template:` の版の目印を持つことを確認します。')
    await givenStep('ワークフローのディレクトリがある', () => SOURCE)
    const firstLines = await whenStep('ワークフローの名前と 1 行目を読み出す', () => TEMPLATES.map(name => read(name).split('\n', 1)[0]))
    await thenStep('ワークフローが 4 つあり、どれも 1 行目に版の目印がある', () => {
      expect(TEMPLATES).toEqual(['pecot-board-sync.yml', 'pecot-github-ops.yml', 'pecot-handoff.yml', 'pecot-review.yml'])
      for (const line of firstLines) expect(line).toMatch(/^# pecot-workflow-template: [a-z-]+ \d+$/u)
    })
  })

  it.for(TEMPLATES.filter(name => name !== 'pecot-handoff.yml'))('%s は pecot の action を packages/pecot-actions/package.json の版のタグで指す', async (name) => {
    await explains(`pecot-actions のワークフロー \`${name}\` のテストです。pecot の action を 1 つ以上呼び、どれも存在する action を \`packages/pecot-actions/package.json\` の版のタグで指していることを確認します。`)
    await givenStep(`ワークフロー ${name} がある`, () => name)
    const references = await whenStep('ワークフローから pecot の action の参照を抽出する', () => Array.from(read(name).matchAll(PECOT_ACTION), ([, action = '', tag]) => ({ action, tag })))
    await thenStep('参照が 1 つ以上あり、どれも存在する action を現在の版のタグで指す', () => {
      expect(references.length).toBeGreaterThan(0)
      for (const { action, tag } of references) {
        expect(tag).toBe(`pecot-actions/v${VERSION}`)
        expect(readdirSync(PROJECT_ROOT)).toContain(action)
      }
    })
  })

  it.for(TEMPLATES)('%s は npx で @pecot/workflow-mcp を取らない', async (name) => {
    await explains(`pecot-actions のワークフロー \`${name}\` のテストです。npx で取得する \`@pecot/workflow-mcp\` を含まないことを確認します。`)
    await givenStep(`ワークフロー ${name} がある`, () => name)
    const content = await whenStep('ワークフローを読み出す', () => read(name))
    await thenStep('npx で取得する MCP のパッケージを含まない', () => {
      expect(content).not.toContain('@pecot/workflow-mcp')
    })
  })

  it.for(TEMPLATES)('%s は、なくなった pecot の CLI のコマンドを案内しない', async (name) => {
    await explains(`pecot-actions のワークフロー \`${name}\` のテストです。\`pecot workflow install\` のような CLI のコマンドを含まないことを確認します。`)
    await givenStep(`ワークフロー ${name} がある`, () => name)
    const content = await whenStep('ワークフローを読み出す', () => read(name))
    await thenStep('CLI のコマンドの案内を含まない', () => {
      expect(content).not.toMatch(/`pecot [a-z]/u)
    })
  })
})
