/**
@module-tag component
*/
// defineTool が作る定義の形と、run・parse の振る舞いを確かめる。
import { symlinkSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'
import { givenStepSync, outcomeOf, replay, replayAsync, settledOf, thenStep, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { z } from 'zod'

import { capture, exitWith } from '../../../tests/_helpers/captured-io.js'
import { makeTemporaryDirectory } from '../../../tests/_helpers/temporary.js'
import { defineTool, interfaceIdOf } from '../command-definition.js'

testFeature('PW-MCP-COMMON')

describe('interfaceIdOf', () => {
  it('ツール名を大文字にし、_ を - にした定義書の ID を返す', async () => {
    await explains('ツール名から定義書の ID を作成する `interfaceIdOf` のテストです。`session_start` は `PW-SESSION-START` のように、大文字にして `_` を `-` にした ID を返すことを確認します。')
    const names = givenStepSync('ツール名 session_start と pr_attachment_create がある', () => ({ start: 'session_start', attachmentCreate: 'pr_attachment_create' }))
    const ids = whenStepSync('それぞれのツール名から定義書の ID を求める', () => ({ start: interfaceIdOf(names.start), attachmentCreate: interfaceIdOf(names.attachmentCreate) }))
    thenStepSync('大文字にして _ を - にした ID を返す', () => {
      expect(ids.start).toBe('PW-SESSION-START')
      expect(ids.attachmentCreate).toBe('PW-PR-ATTACHMENT-CREATE')
    })
  })
})

describe('defineTool', () => {
  const definition = defineTool({
    name: 'pr_show',
    title: 'Test tool',
    description: 'Issue を読む',
    input: z.object({ issue_ref: z.string(), comment_limit: z.number().default(5) }),
    output: z.strictObject({}),
    run: async (input, io) => {
      io.stdout(`${input.issue_ref} ${String(input.comment_limit)} ${input.repo ?? '-'}\n`)
      return await exitWith(3)
    },
  })

  it('ツールを定義すると、名前・表示名・説明を持ち、動詞から読むだけかを決める', async () => {
    await explains('`defineTool` が作成する定義の、基本的な項目のテストです。指定した名前・表示名・説明が定義に保持され、動詞が `show` のツールは読むだけ（`readOnly`）になることを確認します。')
    const defined = givenStepSync('名前 pr_show・表示名・説明を指定したツールの定義がある', () => definition)
    const summary = whenStepSync('定義の基本的な項目を取り出す', () => ({ ...defined }))
    thenStepSync('指定した名前・表示名・説明を保持し、動詞が show なので読むだけにする', () => {
      expect(summary).toMatchObject({ name: 'pr_show', title: 'Test tool', description: 'Issue を読む', readOnly: true, hasOwnRepo: false, ignoresGlobalRepo: false })
    })
  })

  it('全ツールに共通の repo と directory を、入力に追加する', async () => {
    await explains('全ツールに共通の `repo` と `directory` の入力のテストです。定義の入力に `repo` と `directory` が追加され、文字列の `repo` は受け付け、文字列でない `repo` は拒否することを確認します。')
    const defined = givenStepSync('入力に issue_ref と comment_limit を持つツールの定義がある', () => definition)
    const checked = whenStepSync('入力のキーと、文字列の repo・文字列でない repo の検証結果を求める', () => ({
      keys: Object.keys(defined.input.shape),
      stringRepo: defined.input.safeParse({ issue_ref: 'a/b/1', repo: 'a/b' }).success,
      numberRepo: defined.input.safeParse({ issue_ref: 'a/b/1', repo: 1 }).success,
    }))
    thenStepSync('repo と directory を入力に追加し、文字列の repo は受け付け、文字列でない repo は拒否する', () => {
      expect(checked.keys).toEqual(['issue_ref', 'comment_limit', 'repo', 'directory'])
      expect(checked.stringRepo).toBe(true)
      expect(checked.numberRepo).toBe(false)
    })
  })

  it('入力を検証して既定値を補い、ツールの本体の終了コードを返す', async () => {
    await explains('定義の `run` のテストです。省略した入力の既定値（`comment_limit` の 5）を補ってツールの本体を実行し、本体が返した終了コード 3 を返すことを確認します。')
    const io = givenStepSync('出力を捕捉している', () => capture())
    const code = await whenStep('comment_limit を省略してツールを実行する', async () => await definition.run({ issue_ref: 'a/b/1', repo: 'x/y' }, io))
    thenStepSync('既定値 5 を補って本体を実行し、本体が返した終了コード 3 を返す', () => {
      expect(code).toBe(3)
      expect(io.out).toEqual(['a/b/1 5 x/y\n'])
    })
  })

  it('repo を指定しない場合は、undefined のままツールの本体へ渡す', async () => {
    await explains('`repo` を指定せずに `run` を呼んだ場合のテストです。`repo` に既定値を補わず、ツールの本体には `undefined` として渡されることを確認します。')
    const io = givenStepSync('出力を捕捉している', () => capture())
    await whenStep('repo を指定せずにツールを実行する', async () => {
      await definition.run({ issue_ref: 'a/b/1', comment_limit: 2 }, io)
    })
    thenStepSync('repo に既定値を補わず、本体へ undefined として渡す', () => {
      expect(io.out).toEqual(['a/b/1 2 -\n'])
    })
  })

  it('入力が不正な場合は、ツールの本体を実行せず、ZodError が発生する', async () => {
    await explains('必須の `issue_ref` を指定しない場合のテストです。`ZodError` が発生し、ツールの本体が実行されない（出力が空である）ことを確認します。')
    const io = givenStepSync('出力を捕捉している', () => capture())
    const outcome = await whenStep('必須の issue_ref を指定せずにツールを実行する', async () => await settledOf(async () => await definition.run({ comment_limit: 2 }, io)))
    await thenStep('本体を実行せず、ZodError を発生させる', async () => {
      await expect(replayAsync(outcome)).rejects.toBeInstanceOf(z.ZodError)
      expect(io.out).toEqual([])
    })
  })

  it('書き込む動詞のツールは、読むだけにならない', async () => {
    await explains('動詞が `create` のツールのテストです。定義の `readOnly` が `false` になることを確認します。')
    const writing = givenStepSync('動詞が create のツールを、writes を渡して定義した', () => defineTool({ name: 'pr_create', title: 'Test tool', description: '', writes: { destructive: true, idempotent: false }, input: z.object({}), output: z.strictObject({}), run: async () => await exitWith(0) }))
    const isReadOnly = whenStepSync('定義の readOnly を取り出す', () => writing.readOnly)
    thenStepSync('readOnly が false になる', () => {
      expect(isReadOnly).toBe(false)
    })
  })

  it('書き込む動詞のツールは、渡した writes の印を定義に保持する', async () => {
    await explains('動詞が `create` のツールに `writes` を渡した場合のテストです。定義の `writes` が、渡した `destructive` と `idempotent` の値になることを確認します。')
    const writing = givenStepSync('動詞が create のツールを、destructive が false で idempotent が true の writes を渡して定義した', () => defineTool({ name: 'release_create', title: 'Test tool', description: '', writes: { destructive: false, idempotent: true }, input: z.object({}), output: z.strictObject({}), run: async () => await exitWith(0) }))
    const writes = whenStepSync('定義の writes を取り出す', () => writing.writes)
    thenStepSync('渡した destructive と idempotent の値を保持する', () => {
      expect(writes).toEqual({ destructive: false, idempotent: true })
    })
  })

  it('読むだけの動詞のツールは、writes の印を持たない', async () => {
    await explains('動詞が `show` のツールのテストです。`writes` を渡さずに定義した場合、定義が `writes` の項目を持たないことを確認します。')
    const defined = givenStepSync('動詞が show のツールを、writes を渡さずに定義した', () => definition)
    const hasWrites = whenStepSync('定義が writes の項目を持つかを調べる', () => Object.hasOwn(defined, 'writes'))
    thenStepSync('writes の項目を持たない', () => {
      expect(hasWrites).toBe(false)
    })
  })

  it('書き込む動詞のツールに writes が無い場合は、TypeError が発生する', async () => {
    await explains('動詞が `create` のツールを、`writes` を渡さずに定義した場合のテストです。`writes` が必要であることを示すメッセージの `TypeError` が発生することを確認します。')
    const options = givenStepSync('動詞が create で、writes を持たないツールの指定がある', () => ({ name: 'pr_create', title: 'Test tool', description: '', input: z.object({}), output: z.strictObject({}), run: async () => await exitWith(0) }))
    const outcome = whenStepSync('ツールを定義する', () => outcomeOf(() => defineTool(options)))
    thenStepSync('writes が必要であることを示すメッセージの TypeError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(new TypeError('書き込む動詞のツールは writes が要ります'))
    })
  })

  it('読むだけの動詞のツールに writes がある場合は、TypeError が発生する', async () => {
    await explains('動詞が `show` のツールに `writes` を渡した場合のテストです。読むだけのツールは `writes` を持てないことを示すメッセージの `TypeError` が発生することを確認します。')
    const options = givenStepSync('動詞が show で、writes を持つツールの指定がある', () => ({ name: 'pr_show', title: 'Test tool', description: '', writes: { destructive: false, idempotent: true }, input: z.object({}), output: z.strictObject({}), run: async () => await exitWith(0) }))
    const outcome = whenStepSync('ツールを定義する', () => outcomeOf(() => defineTool(options)))
    thenStepSync('読むだけのツールは writes を持てないことを示すメッセージの TypeError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(new TypeError('読むだけの動詞のツールは writes を持てません'))
    })
  })

  it('グループが 2 語のツールは、最後の語の動詞から読むだけかを決める', async () => {
    await explains('グループが `pr_attachment` のように 2 語のツールのテストです。最後の語が `check` の `pr_attachment_check` の場合に、定義の `readOnly` が `true` になることを確認します。')
    const checking = givenStepSync('グループが 2 語で動詞が check のツール pr_attachment_check を定義した', () => defineTool({ name: 'pr_attachment_check', title: 'Test tool', description: '', input: z.object({}), output: z.strictObject({}), run: async () => await exitWith(0) }))
    const isReadOnly = whenStepSync('定義の readOnly を取り出す', () => checking.readOnly)
    thenStepSync('readOnly が true になる', () => {
      expect(isReadOnly).toBe(true)
    })
  })

  it('hasOwnRepo が true のツールは、共通の repo を追加せず、ツール自身の repo を使う', async () => {
    await explains('自分の `repo` 入力を持つツール（`hasOwnRepo` が `true`）のテストです。定義の入力に共通の `repo` が追加されず、ツール自身の `repo` が本体へ渡され、不正な `repo` は拒否されることを確認します。')
    const received: unknown[] = []
    const own = givenStepSync('自分の repo 入力を持つツールを定義した', () => defineTool({
      name: 'branch_delete',
      title: 'Test tool',
      description: '',
      hasOwnRepo: true,
      writes: { destructive: true, idempotent: false },
      input: z.object({ repo: z.string().optional(), name: z.string() }),
      output: z.strictObject({}),
      run: async (input) => {
        received.push(input)
        return await exitWith(0)
      },
    }))
    const shape = whenStepSync('定義の hasOwnRepo と入力のキーを取り出す', () => ({ hasOwnRepo: own.hasOwnRepo, keys: Object.keys(own.input.shape) }))
    await whenStep('repo と name を指定してツールを実行する', async () => {
      await own.run({ repo: 'a/b', name: 'x' }, capture())
    })
    const invalid = whenStepSync('文字列でない repo を指定して入力を解析する', () => outcomeOf(() => own.parse({ name: 'x', repo: 1 })))
    thenStepSync('共通の repo を追加せず、ツール自身の repo を本体へ渡し、不正な repo は拒否する', () => {
      expect(shape.hasOwnRepo).toBe(true)
      expect(shape.keys).toEqual(['repo', 'name', 'directory'])
      expect(received).toEqual([{ repo: 'a/b', name: 'x' }])
      expect(() => replay(invalid)).toThrow(z.ZodError)
    })
  })

  it('rejectsRepo が true のツールは、共通の repo を追加せず、渡された repo を拒否する', async () => {
    await explains('`repo` を受け付けないツール（`rejectsRepo` が `true`）のテストです。定義の入力に共通の `repo` が追加されず、`repo` を渡すと入力の検証で拒否されることを確認します。')
    const tool = givenStepSync('repo を受け付けないツールを定義した', () => defineTool({
      name: 'pr_show',
      title: 'Test tool',
      description: '',
      rejectsRepo: true,
      input: z.strictObject({ name: z.string() }),
      output: z.strictObject({}),
      run: async () => await exitWith(0),
    }))
    const keys = whenStepSync('入力のキーを取り出す', () => Object.keys(tool.input.shape))
    const rejected = whenStepSync('repo を指定して入力を解析する', () => outcomeOf(() => tool.parse({ name: 'x', repo: 'a/b' })))
    thenStepSync('共通の repo を追加せず、渡された repo を拒否する', () => {
      expect(keys).toEqual(['name', 'directory'])
      expect(() => replay(rejected)).toThrow(z.ZodError)
    })
  })

  it('hasOwnRepo と rejectsRepo を同時に指定すると、TypeError が発生する', async () => {
    await explains('ツールを定義する `defineTool` のテストです。自分の `repo` を持つ印と `repo` を受け付けない印を同時に指定した場合に、`TypeError` が発生することを確認します。')
    const options = givenStepSync('2 つの印を持つツールの指定がある', () => ({ name: 'pr_show', title: 'Test tool', description: '', hasOwnRepo: true, rejectsRepo: true, input: z.object({ repo: z.string() }), output: z.strictObject({}), run: async () => await exitWith(0) }))
    const outcome = whenStepSync('ツールを定義する', () => outcomeOf(() => defineTool(options)))
    thenStepSync('TypeError が発生する', () => {
      expect(() => replay(outcome)).toThrow(new TypeError('hasOwnRepo のツールは rejectsRepo を持てません'))
    })
  })

  it('hasOwnDirectory が true のツールは、共通の directory を追加せず、共通の repo だけを追加する', async () => {
    await explains('自分の `directory` 入力を持つツール（`hasOwnDirectory` が `true`）のテストです。定義の入力に共通の `directory` が追加されず、共通の `repo` だけが追加され、ツール自身の `directory` が本体へそのまま渡されることを確認します。')
    const received: unknown[] = []
    const own = givenStepSync('自分の directory 入力を持つツールを定義した', () => defineTool({
      name: 'session_start',
      title: 'Test tool',
      description: '',
      hasOwnDirectory: true,
      writes: { destructive: false, idempotent: false },
      input: z.object({ directory: z.string() }),
      output: z.strictObject({}),
      run: async (input) => {
        received.push(input)
        return await exitWith(0)
      },
    }))
    const prepared = whenStepSync('directory と repo を指定して入力を解析する', () => own.parse({ directory: 'relative', repo: 'a/b' }))
    await whenStep('解析した入力でツールを実行する', async () => {
      await prepared.run(capture())
    })
    thenStepSync('共通の directory を追加せず、共通の repo だけを追加し、ツール自身の directory を本体へそのまま渡す', () => {
      expect(own.hasOwnDirectory).toBe(true)
      expect(Object.keys(own.input.shape)).toEqual(['directory', 'repo'])
      expect(prepared.directory).toBe('relative')
      expect(received).toEqual([{ directory: 'relative', repo: 'a/b' }])
    })
  })

  it('共通の directory は実体パスに解いて parse の結果に持ち、無いディレクトリは拒否する', async () => {
    await explains('全ツールに共通の `directory` の検証のテストです。あるディレクトリを渡した場合は実体パスに解いて `PreparedCommand` の `directory` に持ち、無いディレクトリを渡した場合は `ZodError` が発生することを確認します。')
    const directory = givenStepSync('一時のディレクトリがある', () => makeTemporaryDirectory())
    const link = givenStepSync('一時のディレクトリへのシンボリックリンクがある', () => {
      const link = path.join(makeTemporaryDirectory(), 'link')
      // eslint-disable-next-line security/detect-non-literal-fs-filename -- 一時ディレクトリの下だけに作る
      symlinkSync(directory, link)
      return link
    })
    const prepared = whenStepSync('シンボリックリンクを渡して入力を解析する', () => definition.parse({ issue_ref: 'a/b/1', directory: link }))
    const withoutDirectory = whenStepSync('directory を指定せずに入力を解析する', () => definition.parse({ issue_ref: 'a/b/1' }))
    const missing = whenStepSync('無いディレクトリを渡して入力を解析する', () => outcomeOf(() => definition.parse({ issue_ref: 'a/b/1', directory: path.join(directory, 'missing') })))
    thenStepSync('あるディレクトリは実体パスに解いて持ち、指定が無ければ持たず、無いディレクトリは拒否する', () => {
      expect(prepared.directory).toBe(directory)
      expect(withoutDirectory.directory).toBeUndefined()
      expect(() => replay(missing)).toThrow(z.ZodError)
    })
  })

  it.for([
    { label: 'hasOwnDirectory なしで directory を持つ', hasOwnDirectory: undefined, input: z.object({ directory: z.string() }), message: 'input の directory は全ツールに足す入力の予約名です' },
    { label: 'hasOwnDirectory ありで directory を持たない', hasOwnDirectory: true, input: z.object({}), message: 'hasOwnDirectory のツールは input に directory が要ります' },
  ])('$label 場合は、TypeError が発生する', async ({ label, hasOwnDirectory, input, message }) => {
    await explains('ツールを定義する `defineTool` が、`input` の `directory` を検証する場合のテストです。`hasOwnDirectory` の印と `input` の `directory` の有無が合わない場合に、`TypeError` が発生することを確認します。')
    const options = givenStepSync(`${label}ツールの指定がある`, () => ({ name: 'pr_show', title: 'Test tool', description: '', ...hasOwnDirectory !== undefined && { hasOwnDirectory }, input, output: z.strictObject({}), run: async () => await exitWith(0) }))
    const outcome = whenStepSync('ツールを定義する', () => outcomeOf(() => defineTool(options)))
    thenStepSync('directory の扱いが合わないことを示すメッセージの TypeError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(new TypeError(message))
    })
  })

  it('入力全体の refine を保持し、strictObject の入力でも repo を受け付ける', async () => {
    await explains('`z.strictObject` と `refine` で入力を定義したツールのテストです。`repo` を追加しても `refine` の検証が維持され、未定義のキーは拒否されることを確認します。')
    const received: unknown[] = []
    const strict = givenStepSync('strictObject と refine で入力を定義したツールを定義した', () => defineTool({
      name: 'pr_create',
      title: 'Test tool',
      description: '',
      writes: { destructive: true, idempotent: false },
      input: z.strictObject({ a: z.string().optional(), b: z.string().optional() }).refine(value => value.a !== undefined || value.b !== undefined, 'a か b が要ります'),
      output: z.strictObject({}),
      run: async (input) => {
        received.push(input)
        return await exitWith(0)
      },
    }))
    const parsed = whenStepSync('repo を加えた入力と、repo だけの入力を検証する', () => ({
      withA: strict.input.safeParse({ a: 'x', repo: 'o/r' }).success,
      withoutAB: strict.input.safeParse({ repo: 'o/r' }).success,
    }))
    await whenStep('a と repo を指定してツールを実行する', async () => {
      await strict.run({ a: 'x', repo: 'o/r' }, capture())
    })
    const empty = whenStepSync('空の入力を解析する', () => outcomeOf(() => strict.parse({})))
    const extra = await whenStep('未定義のキーを指定してツールを実行する', async () => await settledOf(async () => await strict.run({ a: 'x', extra: 1 }, capture())))
    await thenStep('repo を追加しても refine の検証を維持し、未定義のキーは拒否する', async () => {
      expect(parsed).toEqual({ withA: true, withoutAB: false })
      expect(received).toEqual([{ a: 'x', repo: 'o/r' }])
      expect(() => replay(empty)).toThrow(z.ZodError)
      await expect(replayAsync(extra)).rejects.toBeInstanceOf(z.ZodError)
    })
  })

  it('parse は本体を実行せず、検証した入力を持つ実行準備済みのツール（PreparedCommand）を返す', async () => {
    await explains('定義の `parse` のテストです。`parse` の時点ではツールの本体が実行されず、返された `PreparedCommand` の `run` を呼ぶと終了コード 3 を返すことを確認します。')
    const io = givenStepSync('出力を捕捉している', () => capture())
    const prepared = whenStepSync('入力を解析する', () => definition.parse({ issue_ref: 'a/b/1' }))
    const before = whenStepSync('解析の時点の出力を控える', () => [...io.out])
    const code = await whenStep('解析済みのツールを実行する', async () => await prepared.run(io))
    thenStepSync('解析の時点では本体を実行せず、実行すると終了コード 3 を返す', () => {
      expect(before).toEqual([])
      expect(code).toBe(3)
      expect(io.out).toEqual(['a/b/1 5 -\n'])
    })
  })

  it('name が空の場合は、TypeError が発生する', async () => {
    await explains('`name` に空文字を指定した場合のテストです。ツールを定義できず、`TypeError` が発生することを確認します。')
    const options = givenStepSync('名前が空のツールの指定がある', () => ({ name: '', title: 'Test tool', description: '', input: z.object({}), output: z.strictObject({}), run: async () => await exitWith(0) }))
    const outcome = whenStepSync('ツールを定義する', () => outcomeOf(() => defineTool(options)))
    thenStepSync('TypeError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(TypeError)
    })
  })

  it.for(['kind', 'detail', 'log', 'warnings'])('output が MCP の結果の共通の項目名 %s を持つ場合は、TypeError が発生する', async (key) => {
    await explains(`\`output\` が予約名 \`${key}\` を持つ場合のテストです。ツールを定義できず、予約名であることを示すメッセージの \`TypeError\` が発生することを確認します。`)
    const options = givenStepSync(`output に予約名 ${key} を持つツールの指定がある`, () => ({
      name: 'pr_show',
      title: 'Test tool',
      description: '',
      input: z.object({}),
      output: z.strictObject({ name: z.string(), [key]: z.string() }),
      run: async () => await exitWith(0),
    }))
    const outcome = whenStepSync('ツールを定義する', () => outcomeOf(() => defineTool(options)))
    thenStepSync('予約名であることを示すメッセージの TypeError を発生させる', () => {
      expect(() => replay(outcome)).toThrow(new TypeError(`output の ${key} は MCP の結果の共通の項目の予約名です`))
    })
  })

  it('output が共通の項目名に含まれない名前 reason を持つ場合は、ツールを定義できる', async () => {
    await explains('`output` の項目名が予約名（`kind`・`detail`・`log`・`warnings`）と重ならない場合のテストです。`reason` を持つツールを定義でき、`output` のキーが `reason` だけであることを確認します。')
    const tool = givenStepSync('output に reason だけを持つツールを定義した', () => defineTool({ name: 'pr_show', title: 'Test tool', description: '', input: z.object({}), output: z.strictObject({ reason: z.string() }), run: async () => await exitWith(0) }))
    const keys = whenStepSync('定義の output のキーを取り出す', () => Object.keys(tool.output.shape))
    thenStepSync('output のキーが reason だけになる', () => {
      expect(keys).toEqual(['reason'])
    })
  })
})
