/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStep, whenStepSync } from '../../../tests/_helpers/step.js'
import { z } from 'zod'

import { CommandExit, defineTool, interfaceIdOf } from '@pecot/workflow-core/commands-shared/command-definition.js'
import { BaseError } from '@pecot/workflow-core/domain/errors.js'
import { UsageError } from '@pecot/workflow-core/commands-shared/usage-error.js'
import { capture, exitWith } from './support.js'

testFeature('PW-MCP-COMMON')

// promise が拒否した値。拒否しなければ undefined
async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  }
  catch (error: unknown) {
    return error
  }
  return
}

describe('CommandExit', () => {
  it('ツールの run が CommandExit を投げると、終了コードを返して失敗の種類を通知する', async () => {
    await explains('ツールの定義の `run` が `CommandExit` を投げた場合の、終了処理のテストです。定義の `run` が `CommandExit` に指定した終了コード `2` を返し、失敗の種類 `invalid-input` を通知することを確認します。')
    const tool = givenStepSync('CommandExit を投げる run を持つツールがある', () => defineTool({
      name: 'sample_exit',
      title: 'Test tool',
      writes: { destructive: true, idempotent: false },
      description: '',
      input: z.object({}),
      output: z.strictObject({}),
      run: async () => {
        await exitWith(0)
        throw new CommandExit(2, 'invalid-input')
      },
    }))
    const kinds: string[] = []
    const code = await whenStep('ツールの run を呼ぶ', async () => await tool.run({}, { ...capture(), failureKind: (kind) => {
      kinds.push(kind)
    } }))
    thenStepSync('終了コードが 2 で、失敗の種類 invalid-input が通知される', () => {
      expect(code).toBe(2)
      expect(kinds).toEqual(['invalid-input'])
    })
  })

  it('CommandExit は BaseError を継承し、UsageError を継承しない', async () => {
    await explains('終了コードを運ぶ `CommandExit` クラスのテストです。`BaseError` のインスタンスであり、`UsageError` のインスタンスではなく、渡した `exitCode` と `kind` を保持していることを確認します。')
    const values: { exitCode: number, kind: 'other' } = givenStepSync('終了コード 1 と種類 other がある', () => ({ exitCode: 1, kind: 'other' }))
    const exit = whenStepSync('CommandExit を作る', () => new CommandExit(values.exitCode, values.kind))
    thenStepSync('BaseError を継承し、UsageError を継承せず、渡した値を保持する', () => {
      expect(exit).toBeInstanceOf(BaseError)
      expect(exit).not.toBeInstanceOf(UsageError)
      expect(exit.exitCode).toBe(1)
      expect(exit.kind).toBe('other')
    })
  })

  it('ツールの run が CommandExit 以外の例外を投げると、その例外をそのまま送出する', async () => {
    await explains('ツールの定義の `run` が `CommandExit` 以外の例外を投げた場合のテストです。定義の `run` が例外を終了コードに変換せず、元のメッセージ `boom` のまま送出することを確認します。')
    const tool = givenStepSync('TypeError を投げる run を持つツールがある', () => defineTool({
      name: 'sample_boom',
      title: 'Test tool',
      writes: { destructive: true, idempotent: false },
      description: '',
      input: z.object({}),
      output: z.strictObject({}),
      run: async () => {
        await exitWith(0)
        throw new TypeError('boom')
      },
    }))
    const error = await whenStep('ツールの run を呼ぶ', async () => await rejectionOf(tool.run({}, capture())))
    thenStepSync('元のメッセージ boom の例外が送出される', () => {
      expect(error).toBeInstanceOf(TypeError)
      expect(error).toHaveProperty('message', expect.stringContaining('boom'))
    })
  })
})

describe('hasOwnRepo', () => {
  const seen: unknown[] = []
  const own = defineTool({
    name: 'sample_own',
    title: 'Test tool',
    writes: { destructive: true, idempotent: false },
    description: '',
    input: z.object({ repo: z.string().optional(), name: z.string() }).refine(value => value.repo === undefined || /^[^/]+\/[^/]+$/u.test(value.repo), { path: ['repo'], error: 'bad' }),
    output: z.strictObject({}),
    hasOwnRepo: true,
    run: async (input) => {
      seen.push(input)
      return await exitWith(0)
    },
  })

  it('hasOwnRepo を指定しないツールの input に repo が存在すると、ツールを定義できない', async () => {
    await explains('ツールを定義する `defineTool` が、`input` の `repo` を検証する場合のテストです。`hasOwnRepo` を指定せずに `repo` を含む `input` を渡した場合に、`TypeError` が発生することを確認します。')
    const input = givenStepSync('hasOwnRepo を指定せず、repo を含む input がある', () => z.object({ repo: z.string().optional() }))
    const error = whenStepSync('ツールを定義する', () => {
      try {
        defineTool({
          name: 'sample_clash',
          title: 'Test tool',
          writes: { destructive: true, idempotent: false },
          description: '',
          input,
          output: z.strictObject({}),
          run: async () => await exitWith(0),
        })
      }
      catch (error_: unknown) {
        return error_
      }
      return
    })
    thenStepSync('TypeError が発生する', () => {
      expect(error).toBeInstanceOf(TypeError)
    })
  })

  it('hasOwnRepo を指定したツールの input に repo が存在しないと、ツールを定義できない', async () => {
    await explains('ツールを定義する `defineTool` が、`input` の `repo` を検証する場合のテストです。`hasOwnRepo` を指定したのに `repo` を含まない `input` を渡した場合に、`TypeError` が発生することを確認します。')
    const input = givenStepSync('hasOwnRepo を指定するが、repo を含まない input がある', () => z.object({}))
    const error = whenStepSync('ツールを定義する', () => {
      try {
        defineTool({
          name: 'sample_missing',
          title: 'Test tool',
          writes: { destructive: true, idempotent: false },
          description: '',
          input,
          output: z.strictObject({}),
          hasOwnRepo: true,
          run: async () => await exitWith(0),
        })
      }
      catch (error_: unknown) {
        return error_
      }
      return
    })
    thenStepSync('TypeError が発生する', () => {
      expect(error).toBeInstanceOf(TypeError)
    })
  })

  it('hasOwnRepo を指定したツールは、repo をツール自身の入力として受け取る', async () => {
    await explains('`hasOwnRepo` を指定したツールを実行する場合のテストです。入力に `repo` の `a/b` を渡した場合に、終了コード `0` を返し、`run` の入力に `repo` の値 `a/b` が含まれることを確認します。')
    const input = givenStepSync('run がまだ呼ばれておらず、repo の a/b を持つ入力がある', () => {
      seen.length = 0
      return { name: 'n', repo: 'a/b' }
    })
    const code = await whenStep('ツールの run を呼ぶ', async () => await own.run(input, capture()))
    thenStepSync('終了コードが 0 で、run の入力に repo の値が含まれる', () => {
      expect(own.hasOwnRepo).toBe(true)
      expect(code).toBe(0)
      expect(seen).toEqual([{ repo: 'a/b', name: 'n' }])
    })
  })

  it('hasOwnRepo を指定しないツールは、repo を共通の入力として受け取る', async () => {
    await explains('`hasOwnRepo` を指定しないツールを実行する場合のテストです。入力に `repo` の `a/b` を渡した場合に、共通の `repo` として検証し、`run` の入力に含めることを確認します。')
    const received: unknown[] = []
    const plain = givenStepSync('hasOwnRepo を指定しないツールがある', () => defineTool({
      name: 'sample_plain',
      title: 'Test tool',
      writes: { destructive: true, idempotent: false },
      description: '',
      input: z.strictObject({ name: z.string() }),
      output: z.strictObject({}),
      run: async (input) => {
        received.push(input)
        return await exitWith(0)
      },
    }))
    const code = await whenStep('repo を付けてツールの run を呼ぶ', async () => await plain.run({ name: 'n', repo: 'a/b' }, capture()))
    thenStepSync('終了コードが 0 で、run の入力に repo が含まれる', () => {
      expect(plain.hasOwnRepo).toBe(false)
      expect(code).toBe(0)
      expect(received).toEqual([{ name: 'n', repo: 'a/b' }])
    })
  })

  it('ツール自身の repo が入力の検証に失敗すると、本体を呼ばずに検証の誤りを投げる', async () => {
    await explains('ツール自身の `repo` を、入力の検証（`refine`）で確認する場合のテストです。`owner/repo` の形でない値 `bad` を渡した場合に、`run` を呼ばずに `ZodError` を投げることを確認します。')
    const input = givenStepSync('run がまだ呼ばれておらず、形の誤った repo を持つ入力がある', () => {
      seen.length = 0
      return { name: 'n', repo: 'bad' }
    })
    const error = await whenStep('ツールの run を呼ぶ', async () => await rejectionOf(own.run(input, capture())))
    thenStepSync('ZodError が投げられ、本体は呼ばれない', () => {
      expect(error).toBeInstanceOf(z.ZodError)
      expect(seen).toEqual([])
    })
  })
})

describe('interfaceIdOf', () => {
  it('ツール名を大文字にし、_ を - に置き換えて、先頭に PW- を付けたインタフェース ID を作成する', async () => {
    await explains('ツール名からインタフェース ID を作成する `interfaceIdOf` のテストです。`session_start` の場合に、`PW-SESSION-START` のように、大文字にして `_` を `-` にした ID を返すことを確認します。')
    const names = givenStepSync('2 つのツール名がある', () => ['session_start', 'pr_attachment_create'])
    const ids = whenStepSync('インタフェース ID を作る', () => names.map(name => interfaceIdOf(name)))
    thenStepSync('ID が大文字で _ を - にし PW- を付けた形となっている', () => {
      expect(ids).toEqual(['PW-SESSION-START', 'PW-PR-ATTACHMENT-CREATE'])
    })
  })
})
