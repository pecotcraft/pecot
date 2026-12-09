import { describe, expect, it } from 'vitest'
import { BORROWED_MAP, POSIX_MAP, definedFields, mappedFields } from '../src/domain/field-map.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../src/vitest/step.js'
import { explains } from '../src/vitest/explains.js'

describe('field map', () => {
  it('項目の schema が定義する全フィールドを、一覧で返す', async () => {
    await explains('定義書の項目の schema から欄の一覧を作成する `definedFields` のテストです。`mcp.title` や `surfaces.mcp.tool` のような入れ子のフィールドを含め、全フィールドが名前順に返ることを確認します。')
    givenStepSync('定義書の項目の schema がある', () => definedFields)
    const fields = whenStepSync('schema のフィールドを一覧にする', () => definedFields())
    thenStepSync('全フィールドを名前順に返す', () => {
      expect(fields).toEqual([
        'action.outputs', 'arguments', 'behaviors', 'constraints', 'default_notes', 'deprecated', 'description', 'details',
        'diagnostics', 'effects', 'environment', 'examples', 'exit_status', 'hidden', 'id', 'idempotent',
        'input',
        'mcp.annotations', 'mcp.output', 'mcp.title', 'mcp_output.fields', 'name', 'on_error', 'output', 'prerequisites', 'stdin', 'summary', 'surfaces.action.path', 'surfaces.mcp.tool',
      ])
    })
  })

  it('schema が定義するフィールドは、すべて欄の対応表に含まれる', async () => {
    await explains('schema の欄と、POSIX の節への対応表の整合を検証するテストです。`definedFields` の返すフィールドが、すべて対応表に含まれていることを確認します。')
    const mapped = givenStepSync('欄の対応表のフィールドを読み込む', () => new Set(mappedFields()))
    const missing = whenStepSync('schema のフィールドから、対応表に無いものを抜き出す', () => definedFields().filter(field => !mapped.has(field)))
    thenStepSync('対応表に無いフィールドが 1 つも無い', () => {
      expect(missing).toEqual([])
    })
  })

  it('schema が定義しないフィールドは、欄の対応表に含まれない', async () => {
    await explains('schema の欄と、POSIX の節への対応表の整合を検証するテストです。対応表のフィールドが、すべて `definedFields` の返すフィールドに含まれていることを確認します。')
    const defined = givenStepSync('schema のフィールドを読み込む', () => new Set(definedFields()))
    const extra = whenStepSync('対応表のフィールドから、schema に無いものを抜き出す', () => mappedFields().filter(field => !defined.has(field)))
    thenStepSync('schema に無いフィールドが 1 つも無い', () => {
      expect(extra).toEqual([])
    })
  })

  it('POSIX の節の順を、契約どおりに保つ', async () => {
    await explains('POSIX の節への対応表（`POSIX_MAP`）のテストです。節が `NAME` から `CHANGE HISTORY` まで、契約で決めた順に並んでいることを確認します。')
    givenStepSync('POSIX の節への対応表がある', () => POSIX_MAP)
    const sections = whenStepSync('対応表の節の名前を順に取り出す', () => POSIX_MAP.map(row => row.section))
    thenStepSync('節が契約の順に並ぶ', () => {
      expect(sections).toEqual([
        'NAME', 'SYNOPSIS', 'DESCRIPTION', 'OPTIONS・OPERANDS', 'STDIN', 'INPUT FILES・OUTPUT FILES', 'ENVIRONMENT VARIABLES',
        'ASYNCHRONOUS EVENTS', 'STDOUT', 'STDERR', 'EXIT STATUS', 'CONSEQUENCES OF ERRORS', 'EXAMPLES', 'FUTURE DIRECTIONS', 'CHANGE HISTORY',
      ])
    })
  })

  it('POSIX の節に対応しないフィールドは、すべて出典を含む', async () => {
    await explains('POSIX の節に対応しないフィールドの対応表（`BORROWED_MAP`）のテストです。すべての行が、空でない出典と 1 つ以上のフィールドを持つことを確認します。')
    givenStepSync('POSIX の節に対応しないフィールドの対応表がある', () => BORROWED_MAP)
    const isComplete = whenStepSync('すべての行が出典とフィールドを持つかを判定する', () => BORROWED_MAP.every(row => row.source !== '' && row.fields.length > 0))
    thenStepSync('すべての行が出典とフィールドを持つ', () => {
      expect(isComplete).toBe(true)
    })
  })
})
