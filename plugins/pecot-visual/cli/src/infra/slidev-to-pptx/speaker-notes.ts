// 発表者ノートの原文を slides.md から読み、build 済みのスライドと対応することを確かめる。
import path from 'node:path'

import type { Page } from 'playwright'

/* eslint-disable unicorn/name-replacements -- visibility.ts の定数の名前に合わせる */
import { readSlidevNotedSlidesFn } from '../../domain/slidev-to-pptx/visibility.js'
import { slidevParserLoad } from './cache-store.js'

const UNREADABLE = 'cannot read the speaker notes; the PPTX has no speaker notes'
const MISMATCHED = 'the speaker notes in slides.md do not match the built slides (setup/preparser.ts may change the slides); the PPTX has no speaker notes'

export type SpeakerNotesResult
  = | { readonly notes: ReadonlyMap<number, string> }
    | { readonly warning: string }

async function notesInMarkdown(projectDirectory: string): Promise<ReadonlyMap<number, string>> {
  const loadDeck = await slidevParserLoad()
  const deck = await loadDeck(
    { roots: [projectDirectory], userRoot: projectDirectory },
    path.join(projectDirectory, 'slides.md'),
  )
  const notes = new Map<number, string>()
  for (const [index, slide] of deck.slides.entries()) {
    if (slide.note !== undefined && slide.note !== '') notes.set(index + 1, slide.note)
  }
  return notes
}

/**
スライド番号ごとの発表者ノートを返す。読めない場合と、build 済みのスライドと対応しない場合は、警告を返す。
*/
export async function readSpeakerNotes(
  // eslint-disable-next-line @typescript-eslint/prefer-readonly-parameter-types -- Page は mutable 型
  page: Page,
  projectDirectory: string,
): Promise<SpeakerNotesResult> {
  try {
    const notedSlides: unknown = await page.evaluate(`(${readSlidevNotedSlidesFn})()`)
    if (!Array.isArray(notedSlides)) return { warning: UNREADABLE }
    const notes = await notesInMarkdown(projectDirectory)
    return notes.keys().toArray().join(',') === notedSlides.join(',') ? { notes } : { warning: MISMATCHED }
  }
  catch {
    return { warning: UNREADABLE }
  }
}
