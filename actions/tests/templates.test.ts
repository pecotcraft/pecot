/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはこのリポの雛形と package.json だけ */
// 利用者のリポに置く雛形が、pecot の action を今の版のタグで指し、プラグインの写しと同じことを確かめる。
// 中身の形は、プラグインの写しを読む plugins/pecot-workflow/cli/tests/*-workflow-template.test.ts が確かめる。
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

import { COPY, SOURCE, staleCopies } from '../scripts/sync-plugin-templates.js'
import { pinsOf, syncPins, withPins } from '../scripts/sync-template-pins.js'
import { makeTemporaryDirectory } from '../../libs/workflow-core/tests/_helpers/temporary.js'

const ACTIONS_ROOT = path.resolve(import.meta.dirname, '..')
const PACKAGE: unknown = JSON.parse(readFileSync(path.join(ACTIONS_ROOT, 'package.json'), 'utf8'))
const VERSION = typeof PACKAGE === 'object' && PACKAGE !== null ? String(Reflect.get(PACKAGE, 'version')) : ''
const TEMPLATES = readdirSync(SOURCE).filter(name => name.endsWith('.yml')).toSorted((a, b) => a.localeCompare(b))
const PECOT_ACTION = /uses: pecotcraft\/pecot\/actions\/([a-z-]+)@(\S+)/gu

function read(name: string): string {
  return readFileSync(path.join(SOURCE, name), 'utf8')
}

describe('actions/templates', () => {
  it('雛形は 4 つで、どれも 1 行目に版の目印を持つ', async () => {
    await explains('利用者のリポに置くワークフローの雛形（`actions/templates/`）のテストです。雛形が 4 つあり、どれも 1 行目に `pecot-workflow-template:` の版の目印を持つことを確認します。')
    await givenStep('雛形のディレクトリがある', () => SOURCE)
    const firstLines = await whenStep('雛形の名前と 1 行目を読み出す', () => TEMPLATES.map(name => read(name).split('\n', 1)[0]))
    await thenStep('雛形が 4 つあり、どれも 1 行目に版の目印がある', () => {
      expect(TEMPLATES).toEqual(['pecot-board-sync.yml', 'pecot-github-ops.yml', 'pecot-handoff.yml', 'pecot-review.yml'])
      for (const line of firstLines) expect(line).toMatch(/^# pecot-workflow-template: [a-z-]+ \d+$/u)
    })
  })

  it.for(TEMPLATES.filter(name => name !== 'pecot-handoff.yml'))('%s は pecot の action を actions/package.json の版のタグで指す', async (name) => {
    await explains(`ワークフローの雛形 \`${name}\` のテストです。pecot の action を 1 つ以上呼び、どれも存在する action を \`actions/package.json\` の版のタグで指していることを確認します。`)
    await givenStep(`雛形 ${name} がある`, () => name)
    const references = await whenStep('雛形から pecot の action の参照を抽出する', () => Array.from(read(name).matchAll(PECOT_ACTION), ([, action = '', tag]) => ({ action, tag })))
    await thenStep('参照が 1 つ以上あり、どれも存在する action を現在の版のタグで指す', () => {
      expect(references.length).toBeGreaterThan(0)
      for (const { action, tag } of references) {
        expect(tag).toBe(`pecot-actions/v${VERSION}`)
        expect(readdirSync(ACTIONS_ROOT)).toContain(action)
      }
    })
  })

  it.for(TEMPLATES)('%s は npx で @pecot/workflow-mcp を取らない', async (name) => {
    await explains(`ワークフローの雛形 \`${name}\` のテストです。npx で取得する \`@pecot/workflow-mcp\` を含まないことを確認します。`)
    await givenStep(`雛形 ${name} がある`, () => name)
    const content = await whenStep('雛形を読み出す', () => read(name))
    await thenStep('npx で取得する MCP のパッケージを含まない', () => {
      expect(content).not.toContain('@pecot/workflow-mcp')
    })
  })

  it.for(TEMPLATES)('%s は、なくなった pecot の CLI のコマンドを案内しない', async (name) => {
    await explains(`ワークフローの雛形 \`${name}\` のテストです。\`pecot workflow install\` のような CLI のコマンドを含まないことを確認します。`)
    await givenStep(`雛形 ${name} がある`, () => name)
    const content = await whenStep('雛形を読み出す', () => read(name))
    await thenStep('CLI のコマンドの案内を含まない', () => {
      expect(content).not.toMatch(/`pecot [a-z]/u)
    })
  })

  it('プラグインの写しが actions/templates と同じ', async () => {
    await explains('pecot-workflow の `cli/templates/workflow/` に置く雛形の写しのテストです。どの写しも `actions/templates/` の雛形と一致することを確認します。')
    await givenStep('雛形とプラグインの写しがある', () => COPY)
    const stale = await whenStep('staleCopies を呼び出す', () => staleCopies())
    await thenStep('違う写しが 1 つも無い', () => {
      expect(stale).toEqual([])
    })
  })

  it('写しが違うファイルと、写しにだけあるファイルを、違うものとして返す', async () => {
    await explains('雛形の写しの差分を求める `staleCopies` のテストです。写しに存在しないファイルと、写しにだけ存在するファイルを、どちらも差分として返すことを確認します。')
    const { source, copy } = await givenStep('写しに無いファイルと、写しにだけあるファイルを持つ 2 つのディレクトリがある', () => {
      const root = makeTemporaryDirectory('pecot-templates-')
      const sourceDirectory = path.join(root, 'source')
      const copyDirectory = path.join(root, 'copy')
      mkdirSync(sourceDirectory)
      mkdirSync(copyDirectory)
      writeFileSync(path.join(sourceDirectory, 'a.yml'), 'a: 1\n')
      writeFileSync(path.join(sourceDirectory, 'b.yml'), 'b: 1\n')
      copyFileSync(path.join(sourceDirectory, 'a.yml'), path.join(copyDirectory, 'a.yml'))
      writeFileSync(path.join(copyDirectory, 'c.yml'), 'c: 1\n')
      return { source: sourceDirectory, copy: copyDirectory }
    })
    const stale = await whenStep('staleCopies を呼び出す', () => staleCopies(source, copy))
    await thenStep('写しに無いファイルと写しにだけあるファイルを返す', () => {
      expect(stale).toEqual(['b.yml', 'c.yml'])
      expect(COPY).toContain(path.join('plugins', 'pecot-workflow', 'cli', 'templates', 'workflow'))
    })
  })
})

// 呼び出しが投げた例外を返す。投げなければ undefined
function thrownBy(call: () => unknown): unknown {
  try {
    call()
  }
  catch (error) {
    return error
  }
  return undefined
}

const CHECKOUT_OLD = 'actions/checkout@1111111111111111111111111111111111111111 # v7.0.0'
const CHECKOUT_NEW = 'actions/checkout@2222222222222222222222222222222222222222 # v7.0.1'

describe('sync-template-pins', () => {
  it('写しの版を雛形へ書き写し、pecot の action の行は変えない', async () => {
    await explains('写しの action の版を雛形へ書き写す `withPins` と `pinsOf` のテストです。写しの版が雛形の同じ action の行に入り、pecot の action をタグで指す行と、写しにだけある `./` の action は変わらないことを確認します。')
    const { template, copy } = await givenStep('古い版の雛形と、新しい版の写しがある', () => ({
      template: [
        '      - uses: ' + CHECKOUT_OLD,
        '        uses: pecotcraft/pecot/actions/board-sync@pecot-actions/v1.3.1',
        '        run: echo uses: x@y',
      ].join('\n'),
      copy: [
        '      - uses: ' + CHECKOUT_NEW,
        '        uses: ./actions/board-sync',
      ].join('\n'),
    }))
    const result = await whenStep('写しの版を withPins で雛形へ書き写す', () => withPins(template, pinsOf(copy)))
    await thenStep('雛形の同じ action の行だけが新しい版になる', () => {
      expect(result).toBe([
        '      - uses: ' + CHECKOUT_NEW,
        '        uses: pecotcraft/pecot/actions/board-sync@pecot-actions/v1.3.1',
        '        run: echo uses: x@y',
      ].join('\n'))
    })
  })

  it('写しの中で同じ action の版が割れていたら止まる', async () => {
    await explains('写しの action の版を集める `pinsOf` のテストです。1 つの写しの中で同じ action が 2 つの版で書かれていると、どちらを書き写すか決められないので、例外で止まることを確認します。')
    const copy = await givenStep('同じ action が 2 つの版で書かれた写しがある', () => `- uses: ${CHECKOUT_OLD}\n- uses: ${CHECKOUT_NEW}\n`)
    const thrown = await whenStep('pinsOf を呼び出す', () => thrownBy(() => pinsOf(copy)))
    await thenStep('版が割れていると例外で止まる', () => {
      expect(String(thrown)).toMatch(/actions\/checkout has two versions/u)
    })
  })

  it('同じ名前の写しがある雛形だけを書き換え、その名前を返す', async () => {
    await explains('雛形のディレクトリに写しの版を書き写す `syncPins` のテストです。同じ名前の写しがある雛形だけが書き換わり、書き換えた雛形の名前が返り、写しの無い雛形は変わらないことを確認します。')
    const { source, workflows } = await givenStep('写しのある雛形 a と写しの無い雛形 b を持つディレクトリがある', () => {
      const root = makeTemporaryDirectory('pecot-template-pins-')
      const sourceDirectory = path.join(root, 'templates')
      const workflowsDirectory = path.join(root, 'workflows')
      mkdirSync(sourceDirectory)
      mkdirSync(workflowsDirectory)
      writeFileSync(path.join(sourceDirectory, 'a.yml'), `- uses: ${CHECKOUT_OLD}\n`)
      writeFileSync(path.join(sourceDirectory, 'b.yml'), `- uses: ${CHECKOUT_OLD}\n`)
      writeFileSync(path.join(workflowsDirectory, 'a.yml'), `- uses: ${CHECKOUT_NEW}\n`)
      return { source: sourceDirectory, workflows: workflowsDirectory }
    })
    const result = await whenStep('syncPins を 2 回呼び出す', () => {
      const first = syncPins(source, workflows)
      const aContent = readFileSync(path.join(source, 'a.yml'), 'utf8')
      const bContent = readFileSync(path.join(source, 'b.yml'), 'utf8')
      return { first, aContent, bContent, second: syncPins(source, workflows) }
    })
    await thenStep('写しのある雛形だけを書き換えてその名前を返し、2 回目は何も返さない', () => {
      expect(result.first).toEqual(['a.yml'])
      expect(result.aContent).toBe(`- uses: ${CHECKOUT_NEW}\n`)
      expect(result.bContent).toBe(`- uses: ${CHECKOUT_OLD}\n`)
      expect(result.second).toEqual([])
    })
  })
})
