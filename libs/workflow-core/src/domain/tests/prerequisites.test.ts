/**
@module-tag component
*/
import { describe, expect, it } from 'vitest'

import { explains } from '../../../tests/_helpers/explains.js'
import { testFeature } from '../../../tests/_helpers/test-feature.js'
import { givenStepSync, thenStepSync, whenStepSync } from '../../../tests/_helpers/step.js'
import { readWaitsForMerge, WAITS_FOR_MERGE_HEADING } from '../prerequisites.js'
import { createIssueReference } from '../reference-parser.js'
import { createRepositoryReference } from '../repository-resolver.js'

testFeature('PW-MCP-ISSUE_JUDGE')

const repository_ = createRepositoryReference('acme', 'app')
const other = createRepositoryReference('acme', 'other')
const reference = (number: number, repository = repository_): ReturnType<typeof createIssueReference> => createIssueReference(repository, number)

function sectionBody(...lines: readonly string[]): string {
  return [WAITS_FOR_MERGE_HEADING, '', ...lines].join('\n')
}

function lineOf(number: number, reason: string, repository = repository_): { ref: ReturnType<typeof reference>, reason: string } {
  return { ref: reference(number, repository), reason }
}

describe('readWaitsForMerge', () => {
  it('節が存在しない本文を渡すと、absent を返す', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。本文に節が存在しない場合と、本文が空の場合に、`kind` が `absent` の結果を返すことを確認します。')
    const bodies = givenStepSync('節が存在しない本文と、空の本文がある', () => ['## Goal\n\ntext', ''])
    const results = whenStepSync('それぞれの本文の節を読む', () => bodies.map(body => readWaitsForMerge(body, repository_)))
    thenStepSync('どちらも absent を返す', () => {
      expect(results[0]).toEqual({ kind: 'absent' })
      expect(results[1]).toEqual({ kind: 'absent' })
    })
  })

  it('同じリポジトリの Issue は #N、別のリポジトリの Issue は owner/repo#N の形で読む', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。同じリポジトリの Issue を `#1`、別のリポジトリの Issue を `acme/other#12` の形で書いた場合に、それぞれ参照と理由を読み取ることを確認します。')
    const body = givenStepSync('同じリポジトリの Issue を #1、別のリポジトリの Issue を acme/other#12 の形で書いた節がある', () => sectionBody('- #1: 理由 A', '- acme/other#12: 理由 B'))
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('それぞれの参照と理由を読み取る', () => {
      expect(result).toEqual({ kind: 'ok', lines: [lineOf(1, '理由 A'), lineOf(12, '理由 B', other)] })
    })
  })

  it('同じリポジトリの Issue を owner/repo#N の形で書いた行も読む', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。同じリポジトリの Issue を `acme/app#3` の形で書いた場合にも、参照と理由を読み取ることを確認します。')
    const body = givenStepSync('同じリポジトリの Issue を acme/app#3 の形で書いた節がある', () => sectionBody('- acme/app#3: 理由'))
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('参照と理由を読み取る', () => {
      expect(result).toEqual({ kind: 'ok', lines: [lineOf(3, '理由')] })
    })
  })

  it('空行は読み飛ばし、見出しだけの節は行が空の ok として返す', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。行の間に空行がある場合は無視して読み取り、見出しだけの節の場合は、`kind` が `ok` で `lines` が空の結果を返すことを確認します。')
    const bodies = givenStepSync('行の間に空行がある節と、見出しだけの節がある', () => [`${WAITS_FOR_MERGE_HEADING}\n\n- #1: a\n\n\n- #2: b\n`, WAITS_FOR_MERGE_HEADING])
    const results = whenStepSync('それぞれの本文の節を読む', () => bodies.map(body => readWaitsForMerge(body, repository_)))
    thenStepSync('空行を読み飛ばし、見出しだけの節は行が空の ok を返す', () => {
      expect(results[0]).toEqual({ kind: 'ok', lines: [lineOf(1, 'a'), lineOf(2, 'b')] })
      expect(results[1]).toEqual({ kind: 'ok', lines: [] })
    })
  })

  it('理由は最初の ": " で区切り、後ろの ": " は理由に含める', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。`- #1: a: b` のように `: ` が複数ある行の場合に、最初の `: ` で参照と理由を区切り、残りを理由として読み取ることを確認します。')
    const body = givenStepSync('理由の中に ": " を含む行を持つ節がある', () => sectionBody('- #1: a: b'))
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('最初の ": " で区切り、残りを理由として読み取る', () => {
      expect(result).toEqual({ kind: 'ok', lines: [lineOf(1, 'a: b')] })
    })
  })

  it('節は次の ## の見出しで終わり、### の見出しでは終わらない', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読み取る、`readWaitsForMerge` のテストです。次の `##` の見出しで節が終わって行が空になり、`###` の見出しは節の続きとして扱われて、箇条書きでない行として `malformed` になることを確認します。')
    const bodies = givenStepSync('### の見出しを含む節と、次の ## の見出しで終わる節がある', () => ({
      withSubheading: `${WAITS_FOR_MERGE_HEADING}\n\n- #1: a\n### 小見出し\n- #2: b\n## Next\n- not a line\n`,
      ended: `${WAITS_FOR_MERGE_HEADING}\n\n- #1: a\n\n## Next\nfree text\n`,
    }))
    const results = whenStepSync('それぞれの本文の節を読む', () => ({
      withSubheading: readWaitsForMerge(bodies.withSubheading, repository_),
      ended: readWaitsForMerge(bodies.ended, repository_),
    }))
    thenStepSync('### の見出しは節の続きとして malformed にし、## の見出しで節を終える', () => {
      expect(results.withSubheading.kind).toBe('malformed')
      expect(results.ended).toEqual({ kind: 'ok', lines: [lineOf(1, 'a')] })
    })
  })

  it('改行が \\r\\n の本文も、同じように読む', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。改行が `\\r\\n` の本文の場合にも、`\\n` の本文と同じように行を読み取ることを確認します。')
    const body = givenStepSync('改行が \\r\\n の節を持つ本文がある', () => `## Goal\r\n\r\n${WAITS_FOR_MERGE_HEADING}\r\n\r\n- #1: a\r\n- #2: b\r\n`)
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('\\n の本文と同じように行を読み取る', () => {
      expect(result).toEqual({ kind: 'ok', lines: [lineOf(1, 'a'), lineOf(2, 'b')] })
    })
  })

  it.for([
    { name: '箇条書きでない行', line: 'text' },
    { name: '": " の無い行', line: '- #1' },
    { name: '": " の後ろが無い行', line: '- #1:' },
    { name: '理由が空白だけの行', line: '- #1:  ' },
    { name: '参照が # だけの行', line: '- #: a' },
    { name: '全角数字の参照', line: '- #１: a' },
    { name: '0 番の参照', line: '- #0: a' },
    { name: '安全な整数を超える番号', line: '- #99999999999999999999: a' },
    { name: 'owner だけの参照', line: '- acme/app: a' },
    { name: 'リポ名が . の参照', line: '- acme/.#1: a' },
  ])('$name がある場合は、malformed を返す', async ({ name, line }) => {
    await explains(`Issue の本文の \`## Waits for merge\` 節を読む、\`readWaitsForMerge\` のテストです。節に${name}がある場合に、\`kind\` が \`malformed\` の結果を返すことを確認します。`)
    const body = givenStepSync(`節に${name}を持つ本文がある`, () => sectionBody(line))
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('malformed を返す', () => {
      expect(result.kind).toBe('malformed')
    })
  })

  it('同じ参照の行が 2 行ある場合は、malformed を返す', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。`#1` と `acme/app#1` のように、同じ Issue を指す行が 2 行ある場合に、`kind` が `malformed` の結果を返すことを確認します。')
    const body = givenStepSync('同じ Issue を指す行を 2 行持つ節がある', () => sectionBody('- #1: a', '- acme/app#1: b'))
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('malformed を返す', () => {
      expect(result.kind).toBe('malformed')
    })
  })

  it('見出しが 2 つある場合は、malformed を返す', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。`## Waits for merge` の見出しが 2 つある場合に、`kind` が `malformed` の結果を返すことを確認します。')
    const body = givenStepSync('見出しを 2 つ持つ本文がある', () => `${sectionBody('- #1: a')}\n\n${sectionBody('- #2: b')}`)
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('malformed を返す', () => {
      expect(result.kind).toBe('malformed')
    })
  })

  it('見出しと異なる行は、節の見出しとして扱わない', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。`## Waits for merge now` のように見出しの後ろへ文字が続く行は、節として扱わず、`absent` を返すことを確認します。')
    const body = givenStepSync('見出しの後ろへ文字が続く行を持つ本文がある', () => '## Waits for merge now\n- text')
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('節として扱わず、absent を返す', () => {
      expect(result).toEqual({ kind: 'absent' })
    })
  })
})

describe('節の見出しの見分け', () => {
  it('コードフェンスの中の見出しも、節として読む', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。コードフェンスの中に見出しがある場合に、フェンスの行を箇条書きでない行として扱い、`malformed` を返すことを確認します。')
    const body = givenStepSync('コードフェンスの中に見出しを持つ本文がある', () => '```\n' + sectionBody('- #1: a') + '\n```\n')
    const result = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('フェンスの行を箇条書きでない行として扱い、malformed を返す', () => {
      expect(result).toEqual({ kind: 'malformed', reason: 'not a list item: ```' })
    })
  })

  it('見出しの末尾に空白がある場合は、節として扱わない', async () => {
    await explains('Issue の本文の `## Waits for merge` 節を読む、`readWaitsForMerge` のテストです。見出しの末尾に空白がある場合に、`absent` を返すことを確認します。')
    const body = givenStepSync('見出しの末尾に空白を持つ本文がある', () => `${WAITS_FOR_MERGE_HEADING} \n\n- #1: a\n`)
    const read = whenStepSync('本文の節を読む', () => readWaitsForMerge(body, repository_))
    thenStepSync('absent を返す', () => {
      expect(read).toEqual({ kind: 'absent' })
    })
  })
})
