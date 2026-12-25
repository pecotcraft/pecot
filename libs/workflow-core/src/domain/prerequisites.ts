// Issue の本文の `## Waits for merge` の節の読み取り（contracts/prerequisite-table.md の 3）。純関数だけを置く。

import { createIssueReference, issueReferenceKey } from './reference-parser.js'
import type { IssueReference } from './reference-parser.js'
import { ValidationFailure } from './python-format.js'
import { createRepositoryReference } from './repository-resolver.js'
import type { RepositoryReference } from './repository-resolver.js'

export const WAITS_FOR_MERGE_HEADING = '## Waits for merge'

export interface WaitsForMergeLine {
  readonly ref: IssueReference
  readonly reason: string
}

/**
absent は節が無いこと。malformed は節が読めないこと（呼ぶ側は前提をすべて merge として扱う）
*/
export type WaitsForMergeReadout
  = | { readonly kind: 'absent' }
    | { readonly kind: 'ok', readonly lines: readonly WaitsForMergeLine[] }
    | { readonly kind: 'malformed', readonly reason: string }

interface Section {
  /**
  見出しの行の位置
  */
  readonly start: number
  /**
  節の終わり（次の `## ` の行か本文の終わり）の位置。含まない
  */
  readonly end: number
}

const SAME_REPOSITORY_REFERENCE = /^#(\d+)$/u
const QUALIFIED_REFERENCE = /^([\w.-]+)\/([\w.-]+)#(\d+)$/u

function locateSections(lines: readonly string[]): readonly Section[] {
  const sections: Section[] = []
  for (const [index, line] of lines.entries()) {
    if (line !== WAITS_FOR_MERGE_HEADING) continue
    const next = lines.findIndex((candidate, position) => position > index && candidate.startsWith('## '))
    sections.push({ start: index, end: next === -1 ? lines.length : next })
  }
  return sections
}

function createReference(repository: () => RepositoryReference, digits: string): IssueReference | undefined {
  const number = Number(digits)
  if (!Number.isSafeInteger(number)) return undefined
  try {
    return createIssueReference(repository(), number)
  }
  catch (error: unknown) {
    if (error instanceof ValidationFailure) return undefined
    throw error
  }
}

function parseReference(raw: string, repository: RepositoryReference): IssueReference | undefined {
  const sameRepositoryNumber = SAME_REPOSITORY_REFERENCE.exec(raw)?.[1]
  if (sameRepositoryNumber !== undefined) return createReference(() => repository, sameRepositoryNumber)
  const [, owner, name, qualifiedNumber] = QUALIFIED_REFERENCE.exec(raw) ?? []
  return owner === undefined || name === undefined || qualifiedNumber === undefined
    ? undefined
    : createReference(() => createRepositoryReference(owner, name), qualifiedNumber)
}

type ParsedLine = { readonly kind: 'blank' } | { readonly kind: 'entry', readonly entry: WaitsForMergeLine } | { readonly kind: 'invalid', readonly reason: string }

function parseLine(text: string, repository: RepositoryReference): ParsedLine {
  if (text.trim() === '') return { kind: 'blank' }
  if (!text.startsWith('- ')) return { kind: 'invalid', reason: `not a list item: ${text}` }
  const rest = text.slice(2)
  const separator = rest.indexOf(': ')
  if (separator === -1) return { kind: 'invalid', reason: `no ': ' separator: ${text}` }
  const reference = parseReference(rest.slice(0, separator), repository)
  if (reference === undefined) return { kind: 'invalid', reason: `invalid issue reference: ${text}` }
  const reason = rest.slice(separator + 2).trim()
  return reason === '' ? { kind: 'invalid', reason: `empty reason: ${text}` } : { kind: 'entry', entry: { ref: reference, reason } }
}

function readSection(lines: readonly string[], section: Section, repository: RepositoryReference): WaitsForMergeReadout {
  const entries: WaitsForMergeLine[] = []
  const seen = new Set<string>()
  const sectionLines = lines.slice(section.start + 1, section.end)
  for (const line of sectionLines) {
    const parsed = parseLine(line, repository)
    if (parsed.kind === 'blank') continue
    if (parsed.kind === 'invalid') return { kind: 'malformed', reason: parsed.reason }
    const key = issueReferenceKey(parsed.entry.ref)
    if (seen.has(key)) return { kind: 'malformed', reason: `duplicate reference: ${key}` }
    seen.add(key)
    entries.push(parsed.entry)
  }
  return { kind: 'ok', lines: entries }
}

/**
本文から `## Waits for merge` の節を読む。repository は `#N` の参照が指すリポ（本文のある Issue のリポ）
*/
export function readWaitsForMerge(body: string, repository: RepositoryReference): WaitsForMergeReadout {
  const lines = body.split(/\r?\n/u)
  const sections = locateSections(lines)
  const [section] = sections
  if (section === undefined) return { kind: 'absent' }
  if (sections.length > 1) return { kind: 'malformed', reason: `${WAITS_FOR_MERGE_HEADING} appears ${String(sections.length)} times` }
  return readSection(lines, section, repository)
}
