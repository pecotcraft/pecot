/* eslint-disable security/detect-non-literal-fs-filename -- 読むのはこのリポのワークフローと package.json だけ */
// 利用者のリポに置くワークフローが、pecot の action を今の版のタグで指し、プラグインの写しと同じことを確かめる。
// 中身の形は、プラグインの写しを読む plugins/pecot-workflow/cli/tests/*-workflow-template.test.ts が確かめる。
import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from './_helpers/explains.js'
import { givenStep, thenStep, whenStep } from './_helpers/step.js'

import { COPY, SOURCE, staleCopies } from '../bin/sync-plugin-templates.js'
import { pinsOf, syncFilePins, syncPins, withPins } from '../bin/sync-template-pins.js'
import { registeredSettingNames } from '@pecot/workflow-core/domain/workflow-template.js'
import { makeTemporaryDirectory } from '../../workflow-core/tests/_helpers/temporary.js'

const PROJECT_ROOT = path.resolve(import.meta.dirname, '..')
const ACTIONS_ROOT = path.resolve(PROJECT_ROOT, '..', '..', 'actions')
const PACKAGE: unknown = JSON.parse(readFileSync(path.join(PROJECT_ROOT, 'package.json'), 'utf8'))
const VERSION = typeof PACKAGE === 'object' && PACKAGE !== null ? String(Reflect.get(PACKAGE, 'version')) : ''
const TEMPLATES = readdirSync(SOURCE).filter(name => name.endsWith('.yml')).toSorted((a, b) => a.localeCompare(b))
const PECOT_ACTION = /uses: pecotcraft\/pecot\/actions\/([a-z-]+)@(\S+)/gu

function read(name: string): string {
  return readFileSync(path.join(SOURCE, name), 'utf8')
}

describe('actions/workflows', () => {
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

  it('ワークフローは 4 つで、どれも 1 行目に版の目印を持つ', async () => {
    await explains('利用者のリポに置く pecot-actions のワークフロー（`actions/workflows/`）のテストです。ワークフローが 4 つあり、どれも 1 行目に `pecot-workflow-template:` の版の目印を持つことを確認します。')
    await givenStep('ワークフローのディレクトリがある', () => SOURCE)
    const firstLines = await whenStep('ワークフローの名前と 1 行目を読み出す', () => TEMPLATES.map(name => read(name).split('\n', 1)[0]))
    await thenStep('ワークフローが 4 つあり、どれも 1 行目に版の目印がある', () => {
      expect(TEMPLATES).toEqual(['pecot-board-sync.yml', 'pecot-github-ops.yml', 'pecot-handoff.yml', 'pecot-review.yml'])
      for (const line of firstLines) expect(line).toMatch(/^# pecot-workflow-template: [a-z-]+ \d+$/u)
    })
  })

  it.for(TEMPLATES.filter(name => name !== 'pecot-handoff.yml'))('%s は pecot の action を libs/actions/package.json の版のタグで指す', async (name) => {
    await explains(`pecot-actions のワークフロー \`${name}\` のテストです。pecot の action を 1 つ以上呼び、どれも存在する action を \`libs/actions/package.json\` の版のタグで指していることを確認します。`)
    await givenStep(`ワークフロー ${name} がある`, () => name)
    const references = await whenStep('ワークフローから pecot の action の参照を抽出する', () => Array.from(read(name).matchAll(PECOT_ACTION), ([, action = '', tag]) => ({ action, tag })))
    await thenStep('参照が 1 つ以上あり、どれも存在する action を現在の版のタグで指す', () => {
      expect(references.length).toBeGreaterThan(0)
      for (const { action, tag } of references) {
        expect(tag).toBe(`pecot-actions/v${VERSION}`)
        expect(readdirSync(ACTIONS_ROOT)).toContain(action)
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

  it('プラグインの写しが actions/workflows と同じ', async () => {
    await explains('pecot-workflow の `cli/workflows/` に置く pecot-actions のワークフローの写しのテストです。どの写しも `actions/workflows/` のワークフローと一致することを確認します。')
    await givenStep('ワークフローとプラグインの写しがある', () => COPY)
    const stale = await whenStep('staleCopies を呼び出す', () => staleCopies())
    await thenStep('違う写しが 1 つも無い', () => {
      expect(stale).toEqual([])
    })
  })

  it('写しが違うファイルと、写しにだけあるファイルを、違うものとして返す', async () => {
    await explains('pecot-actions のワークフローの写しの差分を求める `staleCopies` のテストです。写しに存在しないファイルと、写しにだけ存在するファイルを、どちらも差分として返すことを確認します。')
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
      expect(COPY).toContain(path.join('plugins', 'pecot-workflow', 'cli', 'workflows'))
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
  it('写しの版をワークフローへ書き写し、pecot の action の行は変えない', async () => {
    await explains('写しの action の版をワークフローへ書き写す `withPins` と `pinsOf` のテストです。写しの版がワークフローの同じ action の行に入り、pecot の action をタグで指す行と、写しにだけある `./` の action は変わらないことを確認します。')
    const { template, copy } = await givenStep('古い版のワークフローと、新しい版の写しがある', () => ({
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
    const result = await whenStep('写しの版を withPins でワークフローへ書き写す', () => withPins(template, pinsOf(copy)))
    await thenStep('ワークフローの同じ action の行だけが新しい版になる', () => {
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

  it('同じ名前の写しがあるワークフローだけを書き換え、その名前を返す', async () => {
    await explains('ワークフローのディレクトリに写しの版を書き写す `syncPins` のテストです。同じ名前の写しがあるワークフローだけが書き換わり、書き換えたワークフローの名前が返り、写しの無いワークフローは変わらないことを確認します。')
    const { source, workflows } = await givenStep('写しのあるワークフロー a と写しの無いワークフロー b を持つディレクトリがある', () => {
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
    await thenStep('写しのあるワークフローだけを書き換えてその名前を返し、2 回目は何も返さない', () => {
      expect(result.first).toEqual(['a.yml'])
      expect(result.aContent).toBe(`- uses: ${CHECKOUT_NEW}\n`)
      expect(result.bContent).toBe(`- uses: ${CHECKOUT_OLD}\n`)
      expect(result.second).toEqual([])
    })
  })

  it('1 つのファイルに、別のワークフローの版を書き写す', async () => {
    await explains('1 つのファイルに別のワークフローの版を書き写す `syncFilePins` のテストです。版が違えばファイルを書き換えてそのパスを返し、同じなら書き換えずに空の配列を返すことを確認します。')
    const { file, pinsFile } = await givenStep('古い版のファイルと、新しい版のワークフローがある', () => {
      const root = makeTemporaryDirectory('pecot-file-pins-')
      const target = path.join(root, 'sandbox-ops.yml')
      const pins = path.join(root, 'ci.yml')
      writeFileSync(target, `- uses: ${CHECKOUT_OLD}\n`)
      writeFileSync(pins, `- uses: ${CHECKOUT_NEW}\n`)
      return { file: target, pinsFile: pins }
    })
    const result = await whenStep('syncFilePins を 2 回呼び出す', () => {
      const first = syncFilePins(file, pinsFile)
      return { first, content: readFileSync(file, 'utf8'), second: syncFilePins(file, pinsFile) }
    })
    await thenStep('1 回目だけがファイルを書き換える', () => {
      expect(result.first).toEqual([file])
      expect(result.content).toBe(`- uses: ${CHECKOUT_NEW}\n`)
      expect(result.second).toEqual([])
    })
  })
})
