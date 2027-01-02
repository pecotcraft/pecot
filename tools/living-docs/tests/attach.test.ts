/**
@module-tag component-integration
*/
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import type { AttachmentOptions } from 'allure-js-commons'
import type { RuntimeMessage } from 'allure-js-commons/sdk'
import { getGlobalTestRuntime, MessageHolderTestRuntime, setGlobalTestRuntime } from 'allure-js-commons/sdk/runtime'
import type { SyncTestRuntime, TestRuntime } from 'allure-js-commons/sdk/runtime'
import { afterEach, beforeEach, describe, expect, it, TestRunner, vi } from 'vitest'
import { attachContent, attachFile, attachJson, attachJsonInTest, attachOutput, attachText, readOutput } from '../src/vitest/attach.js'
import { givenStepSync, thenStepSync, whenStep } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'
import { testFeature } from '../src/vitest/test-feature.js'

testFeature('LIVING_DOCS-COMMAND-TEST_RUN')

// allure-js-commons 3.15.0 の sync の型（undefined を含む）は、exactOptionalPropertyTypes の下で TestRuntime に合わない。
// attachment は MessageHolderTestRuntime に無いので、allure-vitest の VitestTestRuntime と同じ形で送る。
class HolderRuntime extends MessageHolderTestRuntime {
  override get sync(): SyncTestRuntime {
    const sync = super.sync
    if (sync === undefined) throw new Error('MessageHolderTestRuntime に sync が無い')
    return sync
  }

  override async attachment(name: string, content: Buffer | Uint8Array | string, options: AttachmentOptions): Promise<void> {
    await this.sendMessage({
      type: 'attachment_content',
      data: {
        name,
        content: Buffer.from(content).toString('base64'),
        encoding: 'base64',
        contentType: options.contentType,
        ...(options.fileExtension !== undefined && { fileExtension: options.fileExtension }),
      },
    })
  }
}

interface Attached {
  readonly name: string
  readonly content: string
  readonly contentType: string
  readonly fileExtension: string | undefined
}

// テストスイートの中では、allure-vitest の expect も step を runtime に送るので、attachment_content だけを見る。
function attachments(messages: readonly RuntimeMessage[]): Attached[] {
  const attached: Attached[] = []
  for (const message of messages) {
    if (message.type !== 'attachment_content') continue
    const { name, content, encoding, contentType, fileExtension } = message.data
    attached.push({ name, content: Buffer.from(content, encoding).toString('utf8'), contentType, fileExtension })
  }
  return attached
}

const TYPES = [
  { extension: '.png', contentType: 'image/png' },
  { extension: '.svg', contentType: 'image/svg+xml' },
  { extension: '.pdf', contentType: 'application/pdf' },
  { extension: '.pptx', contentType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  { extension: '.xlsx', contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' },
  { extension: '.txt', contentType: 'text/plain' },
  { extension: '.json', contentType: 'application/json' },
  { extension: '.md', contentType: 'text/markdown' },
] as const

interface Recorded<T> {
  readonly messages: readonly RuntimeMessage[]
  readonly value?: T
  readonly error?: unknown
}

// 差し替えの間に呼んだ step は reporter でなくここに入るので、差し替えは操作だけに限り、終わったら戻す。
// When の step の開始と終了は、差し替える前の runtime が受け取る。そのため、この関数は When の step の本体から呼んでよい。
async function recorded<T>(target: string, body: () => T | Promise<T>): Promise<Recorded<T>> {
  const previous: TestRuntime = getGlobalTestRuntime()
  const runtime = new HolderRuntime()
  setGlobalTestRuntime(runtime)
  vi.stubEnv('NX_TASK_TARGET_TARGET', target)
  try {
    const value = await body()
    return { messages: runtime.messages(), value }
  }
  catch (error) {
    return { messages: runtime.messages(), error }
  }
  finally {
    setGlobalTestRuntime(previous)
    vi.unstubAllEnvs()
  }
}

describe('attach', () => {
  let directory: string

  beforeEach(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'living-docs-attach-'))
  })

  afterEach(() => {
    vi.restoreAllMocks()
    rmSync(directory, { recursive: true, force: true })
  })

  describe('Allure の reporter が動くテストスイートの中', () => {
    it.for(TYPES)('attachFile に拡張子 $extension のファイルを渡すと、中身と拡張子と型 $contentType を持つ添付を 1 つ追加する', async ({ extension, contentType }) => {
      await explains(`ファイルを Allure の添付として追加する \`attachFile\` のテストです。拡張子 \`${extension}\` のファイルを渡した場合に、ファイルの中身と型 \`${contentType}\` と拡張子を持つ添付が 1 つだけ追加されることを確認します。`)
      const file = givenStepSync('一時のディレクトリに、その拡張子のファイルがある', () => {
        const created = path.join(directory, `artifact${extension}`)
        writeFileSync(created, `中身 ${extension}`)
        return created
      })
      const { messages } = await whenStep('テストスイートの中で、ファイルを渡して attachFile を呼び出す', () => recorded('test', () => attachFile('作った成果物', file)))
      thenStepSync('ファイルの中身と型と拡張子を持つ添付を 1 つ追加する', () => {
        expect(attachments(messages)).toEqual([
          { name: '作った成果物', content: `中身 ${extension}`, contentType, fileExtension: extension },
        ])
      })
    })

    it('対応表にない拡張子のファイルを渡すと、拡張子を含むメッセージで例外が発生する', async () => {
      await explains('ファイルを Allure の添付として追加する `attachFile` のテストです。`.txt` のように型の対応表にない拡張子のファイルを渡した場合に、拡張子を含むメッセージの例外が発生し、添付が追加されないことを確認します。')
      const file = givenStepSync('一時のディレクトリに、拡張子 .csv のファイルがある', () => {
        const created = path.join(directory, 'artifact.csv')
        writeFileSync(created, '中身')
        return created
      })
      const { messages, error } = await whenStep('テストスイートの中で、ファイルを渡して attachFile を呼び出す', () => recorded('test', () => attachFile('作った成果物', file)))
      thenStepSync('拡張子を含むメッセージの例外が発生し、添付を追加しない', () => {
        expect(String(error)).toContain('.csv')
        expect(attachments(messages)).toEqual([])
      })
    })

    it('attachContent に中身と拡張子を渡すと、その中身を拡張子に対応する型で添付に追加する', async () => {
      await explains('バイト列を Allure の添付として追加する `attachContent` のテストです。中身と `.png` を渡した場合に、その中身が `image/png` の添付として 1 つ追加されることを確認します。')
      const content = givenStepSync('添付する中身のバイト列がある', () => new TextEncoder().encode('画素'))
      const { messages } = await whenStep('テストスイートの中で、中身と拡張子 .png を渡して attachContent を呼び出す', () => recorded('test', () => attachContent('撮った画面', content, '.png')))
      thenStepSync('中身を image/png の添付として 1 つ追加する', () => {
        expect(attachments(messages)).toEqual([
          { name: '撮った画面', content: '画素', contentType: 'image/png', fileExtension: '.png' },
        ])
      })
    })

    it('対応表にない拡張子で attachContent を呼ぶと、拡張子を含むメッセージで例外が発生する', async () => {
      await explains('バイト列を Allure の添付として追加する `attachContent` のテストです。`.jpg` のように型の対応表にない拡張子を渡した場合に、拡張子を含むメッセージの例外が発生し、添付が追加されないことを確認します。')
      const content = givenStepSync('添付する空のバイト列がある', () => new Uint8Array())
      const { messages, error } = await whenStep('テストスイートの中で、拡張子 .jpg を渡して attachContent を呼び出す', () => recorded('test', () => attachContent('撮った画面', content, '.jpg')))
      thenStepSync('拡張子を含むメッセージの例外が発生し、添付を追加しない', () => {
        expect(String(error)).toContain('.jpg')
        expect(attachments(messages)).toEqual([])
      })
    })

    it('渡したファイルが存在しないと、添付を追加せず、例外も発生しない', async () => {
      await explains('ファイルを Allure の添付として追加する `attachFile` のテストです。存在しないファイルを渡した場合に、添付を追加せず、例外も発生しないことを確認します。')
      const file = givenStepSync('一時のディレクトリに存在しないファイルのパスがある', () => path.join(directory, 'missing.png'))
      const { messages, error } = await whenStep('テストスイートの中で、存在しないファイルを渡して attachFile を呼び出す', () => recorded('test', () => attachFile('作った成果物', file)))
      thenStepSync('例外が発生せず、添付を追加しない', () => {
        expect(error).toBeUndefined()
        expect(attachments(messages)).toEqual([])
      })
    })

    it('attachText に文字列を渡すと、待たずにその文字列を拡張子の型で残す', async () => {
      await explains('文字列を Allure の添付として追加する `attachText` のテストです。nx のテストスイートの中で文字列と拡張子 `.json` を渡した場合に、その文字列が `application/json` の添付として 1 つ追加されることを確認します。')
      const text = givenStepSync('添付する JSON の文字列がある', () => '{"a":1}')
      const { messages } = await whenStep('テストスイートの中で、文字列と拡張子 .json を渡して attachText を呼び出す', () => recorded('test', () => {
        attachText('出力', text, '.json')
      }))
      thenStepSync('文字列を application/json の添付として 1 つ追加する', () => {
        expect(attachments(messages)).toEqual([
          { name: '出力', content: '{"a":1}', contentType: 'application/json', fileExtension: '.json' },
        ])
      })
    })

    it('attachJson に値を渡すと、字下げした JSON で残す', async () => {
      await explains('値を JSON の添付として追加する `attachJson` のテストです。nx のテストスイートの中でオブジェクトを渡した場合に、字下げした JSON 文字列が `application/json` の添付として 1 つ追加されることを確認します。')
      const value = givenStepSync('添付するオブジェクトがある', () => ({ isError: true }))
      const { messages } = await whenStep('テストスイートの中で、オブジェクトを渡して attachJson を呼び出す', () => recorded('test', () => {
        attachJson('応答', value)
      }))
      thenStepSync('字下げした JSON を application/json の添付として 1 つ追加する', () => {
        expect(attachments(messages)).toEqual([
          { name: '応答', content: '{\n  "isError": true\n}', contentType: 'application/json', fileExtension: '.json' },
        ])
      })
    })

    it('attachJsonInTest は、動いているテストの中では attachJson と同じく残す', async () => {
      await explains('テストの中で JSON の添付を追加する `attachJsonInTest` のテストです。動作中のテストの中で呼んだ場合に、`attachJson` と同じ内容の添付が 1 つ追加されることを確認します。')
      const value = givenStepSync('添付するオブジェクトがある', () => ({ tools: [] }))
      const { messages } = await whenStep('動いているテストの中で、オブジェクトを渡して attachJsonInTest を呼び出す', () => recorded('test', () => {
        attachJsonInTest('tools/list の結果', value)
      }))
      thenStepSync('attachJson と同じ添付を 1 つ追加する', () => {
        expect(attachments(messages)).toEqual([
          { name: 'tools/list の結果', content: '{\n  "tools": []\n}', contentType: 'application/json', fileExtension: '.json' },
        ])
      })
    })

    it('attachJsonInTest は、テストの外（beforeAll など）では何も残さない', async () => {
      await explains('テストの中で JSON の添付を追加する `attachJsonInTest` のテストです。`beforeAll` のようにテストの外で呼んだ場合に、添付が追加されないことを確認します。')
      const value = givenStepSync('添付するオブジェクトがある', () => ({ tools: [] }))
      const { messages } = await whenStep('テストの外で、オブジェクトを渡して attachJsonInTest を呼び出す', () => recorded('test', () => {
        const current = vi.spyOn(TestRunner, 'getCurrentTest').mockReturnValue(undefined)
        try {
          attachJsonInTest('tools/list の結果', value)
        }
        finally {
          current.mockRestore()
        }
      }))
      thenStepSync('添付を追加しない', () => {
        expect(attachments(messages)).toEqual([])
      })
    })

    it.for([
      { name: 'stdout だけがある', stdout: '出た', stderr: '', expected: [['stdout', '出た']] },
      { name: 'stderr だけがある', stdout: '', stderr: '誤り', expected: [['stderr', '誤り']] },
      { name: '両方ある', stdout: '出た', stderr: '誤り', expected: [['stdout', '出た'], ['stderr', '誤り']] },
      { name: '両方空', stdout: '', stderr: '', expected: [['stdout', '']] },
    ])('attachOutput の出力が $name とき、名前にコマンドと終了コードを持つ添付を残す', async ({ name, stdout, stderr, expected }) => {
      await explains(`コマンドの出力を Allure の添付として追加する \`attachOutput\` のテストです。出力が「${name}」の場合に、コマンドと終了コードを名前に持つ添付が、出力ごとに追加されることを確認します。`)
      givenStepSync('コマンドの標準出力と標準エラーの文字列がある', () => ({ stdout, stderr }))
      const { messages } = await whenStep('テストスイートの中で、コマンド・終了コード・出力を渡して attachOutput を呼び出す', () => recorded('test', () => {
        attachOutput('pecot issue show 12', 1, stdout, stderr)
      }))
      thenStepSync('コマンドと終了コードを名前に持つ添付を、出力ごとに追加する', () => {
        expect(attachments(messages)).toEqual(expected.map(([stream, content]) => (
          { name: `pecot issue show 12（終了コード 1） ${String(stream)}`, content, contentType: 'text/plain', fileExtension: '.txt' }
        )))
      })
    })

    it('attachOutput に終了コードを渡さないと、名前に終了コードを書かない', async () => {
      await explains('コマンドの出力を Allure の添付として追加する `attachOutput` のテストです。終了コードを渡さなかった場合に、添付の名前に終了コードが含まれないことを確認します。')
      const stdout = givenStepSync('コマンドの標準出力の文字列がある', () => '出た')
      const { messages } = await whenStep('テストスイートの中で、終了コードを渡さずに attachOutput を呼び出す', () => recorded('test', () => {
        attachOutput('capture', undefined, stdout, '')
      }))
      thenStepSync('終了コードを含まない名前の添付を追加する', () => {
        expect(attachments(messages).map(item => item.name)).toEqual(['capture stdout'])
      })
    })

    it('attachOutput のコマンドが 200 字を超えると、先頭の 200 字を名前に使う', async () => {
      await explains('コマンドの出力を Allure の添付として追加する `attachOutput` のテストです。コマンドが 200 字を超える場合に、添付の名前にはコマンドの先頭 200 字だけが使われることを確認します。')
      const command = givenStepSync('300 字のコマンドがある', () => 'a'.repeat(300))
      const { messages } = await whenStep('テストスイートの中で、コマンドを渡して attachOutput を呼び出す', () => recorded('test', () => {
        attachOutput(command, 0, '出た', '')
      }))
      thenStepSync('コマンドの先頭 200 字を添付の名前に使う', () => {
        expect(attachments(messages).map(item => item.name)).toEqual([`${'a'.repeat(200)}（終了コード 0） stdout`])
      })
    })

    it.for([
      { file: 'slides.md', extension: '.md', contentType: 'text/markdown' },
      { file: 'result.json', extension: '.json', contentType: 'application/json' },
      { file: 'diagram.svg', extension: '.svg', contentType: 'image/svg+xml' },
      { file: 'vite.config.ts', extension: '.txt', contentType: 'text/plain' },
    ])('readOutput に $file を渡すと、読んだ中身を返し、型 $contentType で残す', async ({ file, extension, contentType }) => {
      await explains(`ファイルを読んで Allure の添付として追加する \`readOutput\` のテストです。\`${file}\` を渡した場合に、読み込んだ中身を返し、型 \`${contentType}\` の添付が 1 つ追加されることを確認します。`)
      const filePath = givenStepSync('一時のディレクトリに、その名前のファイルがある', () => {
        const created = path.join(directory, file)
        writeFileSync(created, `中身 ${file}`)
        return created
      })
      const { messages, value } = await whenStep('テストスイートの中で、ファイルを渡して readOutput を呼び出す', () => recorded('test', () => readOutput(filePath)))
      thenStepSync('読み込んだ中身を返し、その型の添付を 1 つ追加する', () => {
        expect(value).toBe(`中身 ${file}`)
        expect(attachments(messages)).toEqual([
          { name: file, content: `中身 ${file}`, contentType, fileExtension: extension },
        ])
      })
    })

    it('readOutput のファイルが無いと、何も残さず読み込みの誤りを投げる', async () => {
      await explains('ファイルを読んで Allure の添付として追加する `readOutput` のテストです。存在しないファイルを渡した場合に、添付が追加されず、読み込みの例外が発生することを確認します。')
      const file = givenStepSync('一時のディレクトリに存在しないファイルのパスがある', () => path.join(directory, 'missing.md'))
      const { messages, error } = await whenStep('テストスイートの中で、存在しないファイルを渡して readOutput を呼び出す', () => recorded('test', () => readOutput(file)))
      thenStepSync('添付を追加せず、読み込みの例外が発生する', () => {
        expect(String(error)).toContain('ENOENT')
        expect(attachments(messages)).toEqual([])
      })
    })
  })

  it('NX_TASK_TARGET_TARGET が空だと、添付を追加せず、console.log も呼び出さない', async () => {
    await explains('`NX_TASK_TARGET_TARGET` が空のとき、`attachFile` と `attachContent` が添付を追加せず、`console.log` も呼ばないことを確認します。')
    const { log, file } = givenStepSync('一時のディレクトリに添付するファイルがあり、console.log の呼び出しを記録している', () => {
      const created = path.join(directory, 'artifact.png')
      writeFileSync(created, '中身')
      writeFileSync(path.join(directory, 'slides.md'), '中身')
      return { log: vi.spyOn(console, 'log'), file: created }
    })
    const { messages, value } = await whenStep('テストスイートの外で、添付の補助をすべて呼び出す', () => recorded('', async () => {
      await attachFile('作った成果物', file)
      await attachContent('撮った画面', new Uint8Array([1]), '.png')
      attachText('出力', '出た', '.txt')
      attachOutput('pecot', 0, '出た', '誤り')
      return readOutput(path.join(directory, 'slides.md'))
    }))
    thenStepSync('ファイルの中身を返し、添付を追加せず、console.log を呼び出さない', () => {
      expect(value).toBe('中身')
      expect(attachments(messages)).toEqual([])
      expect(log).not.toHaveBeenCalled()
    })
  })
})
