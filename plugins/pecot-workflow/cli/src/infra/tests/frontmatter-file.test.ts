/* eslint-disable security/detect-non-literal-fs-filename -- 触るのは一時ディレクトリ配下のみ */
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'

import { FrontmatterError } from '@pecot/workflow-core/domain/frontmatter.js'
import { makeTemporaryDirectory } from '../../../../../../libs/workflow-core/tests/_helpers/temporary.js'
import { parseIssueFile, parsePullRequestFile } from '../frontmatter-file.js'
import { OsError } from '@pecot/workflow-core/infra/os-error.js'

function writeFile(name: string, content: string): string {
  const file = path.join(makeTemporaryDirectory(), name)
  writeFileSync(file, content, 'utf8')
  return file
}

// run が投げた値。投げなければ undefined
function thrownBy(run: () => unknown): unknown {
  try {
    run()
  }
  catch (error: unknown) {
    return error
  }
  return
}

describe('parseIssueFile', () => {
  it('Issue のファイルを読むと、frontmatter と本文を返す', async () => {
    await explains('Issue のファイルを読み込む `parseIssueFile` のテストです。`title`・`type`・`status` を持つ frontmatter と、`## タスク概要` を含む本文を、分けて返すことを確認します。')
    const file = givenStepSync('frontmatter と本文を持つ Issue のファイルがある', () => writeFile('issue.md', `---
title: ファイルからのテスト
type: task
repository: owner/repo
status: ready
---

## タスク概要

ファイルから読み込んだ本文。
`))
    const result = whenStepSync('Issue のファイルを読む', () => parseIssueFile(file))
    thenStepSync('frontmatter と本文が分かれて返る', () => {
      expect(result.frontmatter.title).toBe('ファイルからのテスト')
      expect(result.frontmatter.type).toBe('task')
      expect(result.frontmatter.status).toBe('ready')
      expect(result.body).toContain('## タスク概要')
    })
  })

  it('CRLF の改行のファイルも読み込める', async () => {
    await explains('Issue のファイルを読み込む `parseIssueFile` のテストです。改行が CRLF のファイルでも、本文を `本文` として返すことを確認します。')
    const file = givenStepSync('改行が CRLF の Issue のファイルがある', () => writeFile('issue.md', '---\r\ntitle: T\r\ntype: task\r\nrepository: o/r\r\nstatus: ready\r\n---\r\n\r\n本文\r\n'))
    const result = whenStepSync('Issue のファイルを読む', () => parseIssueFile(file))
    thenStepSync('本文が 本文 になっている', () => {
      expect(result.body).toBe('本文')
    })
  })

  it('Issue のファイルが存在しない場合は、FrontmatterError を送出する', async () => {
    await explains('存在しないパスを渡した場合の `parseIssueFile` のテストです。`FrontmatterError` が、`file not found: <パス>` のメッセージで発生することを確認します。')
    const file = givenStepSync('存在しない Issue のファイルのパスがある', () => path.join(makeTemporaryDirectory(), 'nonexistent.md'))
    const error = whenStepSync('Issue のファイルを読む', () => thrownBy(() => parseIssueFile(file)))
    thenStepSync('file not found のメッセージの FrontmatterError が発生する', () => {
      expect(error).toBeInstanceOf(FrontmatterError)
      expect(error).toHaveProperty('message', expect.stringContaining(`file not found: ${file}`))
    })
  })

  it('エラーメッセージのパスは、重複した / と . をまとめた形で表示する', async () => {
    await explains('存在しないパスを渡した場合の `parseIssueFile` のテストです。`./no-such//dir/./x.md` を渡した場合に、メッセージのパスが `no-such/dir/x.md` の形にまとめられ、`.` を渡した場合は `OsError` になることを確認します。')
    const paths = givenStepSync('重複した / と . を含む存在しないパスと、. がある', () => ({ relative: './no-such//dir/./x.md', absolute: '/no-such-pecot//x.md', current: '.' }))
    const errors = whenStepSync('それぞれのパスで Issue のファイルを読む', () => ({
      relative: thrownBy(() => parseIssueFile(paths.relative)),
      absolute: thrownBy(() => parseIssueFile(paths.absolute)),
      current: thrownBy(() => parseIssueFile(paths.current)),
    }))
    thenStepSync('メッセージのパスがまとめられ、. は OsError になる', () => {
      expect(errors.relative).toHaveProperty('message', expect.stringContaining('file not found: no-such/dir/x.md'))
      expect(errors.absolute).toHaveProperty('message', expect.stringContaining('file not found: /no-such-pecot/x.md'))
      expect(errors.current).toBeInstanceOf(OsError)
    })
  })

  it('ディレクトリを渡した場合は、読み込めないため OsError を送出する', async () => {
    await explains('ディレクトリを渡した場合の `parseIssueFile` のテストです。ファイルとして読み込めないため、`OsError` が発生することを確認します。')
    const directory = givenStepSync('ディレクトリがある', () => {
      const created = path.join(makeTemporaryDirectory(), 'dir')
      mkdirSync(created)
      return created
    })
    const error = whenStepSync('ディレクトリを Issue のファイルとして読む', () => thrownBy(() => parseIssueFile(directory)))
    thenStepSync('OsError が発生する', () => {
      expect(error).toBeInstanceOf(OsError)
    })
  })
})

describe('parsePullRequestFile', () => {
  it('PR のファイルを読むと、frontmatter と本文を返す', async () => {
    await explains('PR のファイルを読み込む `parsePullRequestFile` のテストです。`owner`・`repo`・`title`・`base`・`head` を持つ frontmatter と、`Refs #42` を含む本文を、分けて返すことを確認します。')
    const file = givenStepSync('frontmatter と本文を持つ PR のファイルがある', () => writeFile('pr.md', `---
title: "ファイルからのPR"
owner: "owner"
repo: "repo"
base: "develop-aist"
head: "feat/test"
---

## Changed — テスト用本文

ファイルから読み込んだ本文。

Refs #42
`))
    const result = whenStepSync('PR のファイルを読む', () => parsePullRequestFile(file))
    thenStepSync('frontmatter と本文が分かれて返る', () => {
      expect(result.frontmatter.title).toBe('ファイルからのPR')
      expect(result.frontmatter.owner).toBe('owner')
      expect(result.frontmatter.repo).toBe('repo')
      expect(result.frontmatter.base).toBe('develop-aist')
      expect(result.frontmatter.head).toBe('feat/test')
      expect(result.body).toContain('## Changed — テスト用本文')
      expect(result.body).toContain('Refs #42')
    })
  })

  it('PR のファイルが存在しない場合は、file not found のエラーにする', async () => {
    await explains('存在しないパスを渡した場合の `parsePullRequestFile` のテストです。`file not found` を含むメッセージで例外が発生することを確認します。')
    const file = givenStepSync('存在しない PR のファイルのパスがある', () => path.join(makeTemporaryDirectory(), 'nonexistent.md'))
    const error = whenStepSync('PR のファイルを読む', () => thrownBy(() => parsePullRequestFile(file)))
    thenStepSync('file not found を含むメッセージの例外が発生する', () => {
      expect(error).toBeInstanceOf(Error)
      expect(error).toHaveProperty('message', expect.stringContaining('file not found'))
    })
  })
})
