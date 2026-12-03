// 京都大学格フレーム（KNP の辞書の dict/ebcf）を読む。
// cf.db（述語 → cf.dat の位置）と mrph2id.db（語 → ID）は CDB の形式。cf.dat は用法ごとに、格と用例（ID:頻度）を NUL で区切って並べる。
import { closeSync, openSync, readSync } from 'node:fs'
import path from 'node:path'

function cdbKeyCode(key: Readonly<Uint8Array>): number {
  let value = 5381
  for (const byte of key) value = (((value << 5) + value) >>> 0 ^ byte) >>> 0
  return value
}

function readAt(fd: number, position: number, length: number): Buffer {
  const buffer = Buffer.alloc(length)
  readSync(fd, buffer, 0, length, position)
  return buffer
}

// CDB から、キーのすべての値を返す。
export function cdbGetAll(file: string, key: string): string[] {
  const keyBytes = Buffer.from(key, 'utf8')
  const keyCode = cdbKeyCode(keyBytes)
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- 導入先の辞書のファイル
  const fd = openSync(file, 'r')
  try {
    const header = readAt(fd, (keyCode & 255) * 8, 8)
    const table = header.readUInt32LE(0)
    const slots = header.readUInt32LE(4)
    const values: string[] = []
    for (let index = 0; index < slots; index++) {
      const slot = readAt(fd, table + ((((keyCode >>> 8) % slots) + index) % slots) * 8, 8)
      const slotCode = slot.readUInt32LE(0)
      const record = slot.readUInt32LE(4)
      if (record === 0) break
      if (slotCode !== keyCode) continue
      const lengths = readAt(fd, record, 8)
      const keyLength = lengths.readUInt32LE(0)
      if (Buffer.compare(readAt(fd, record + 8, keyLength), keyBytes) !== 0) continue
      values.push(readAt(fd, record + 8 + keyLength, lengths.readUInt32LE(4)).toString('utf8'))
    }
    return values
  }
  finally {
    closeSync(fd)
  }
}

// 格ごとの用例。用例は「ID:頻度」で、ID は複数の語の ID を記号でつないだものもある。
export type Frame = ReadonlyMap<string, readonly string[]>

export interface CaseFrames {
  // 述語（例: 書く/かく）の用法ごとの格フレーム。キーは用法の ID（例: 書く/かく:動1）
  framesOf: (predicate: string) => ReadonlyMap<string, Frame>
  // 語（例: スキル/すきる）の ID。格フレームに無い語は空
  idsOf: (word: string) => readonly string[]
}

function parseFrame(fields: readonly string[]): Frame {
  const frame = new Map<string, string[]>()
  for (const [index, field] of fields.entries()) {
    const kase = field.replace(/＊$/u, '')
    const next = fields.at(index + 1)
    if (kase === '' || next === undefined || index < 4 || kase.includes(':') || frame.has(kase)) continue
    frame.set(kase, next.split(' ').filter(example => example !== ''))
  }
  return frame
}

export function openCaseFrames(directory: string): CaseFrames {
  const cache = new Map<string, ReadonlyMap<string, Frame>>()
  const ids = new Map<string, readonly string[]>()
  return {
    framesOf(predicate) {
      const cached = cache.get(predicate)
      if (cached) return cached
      const frames = new Map<string, Frame>()
      const [locations] = cdbGetAll(path.join(directory, 'cf.db'), predicate)
      if (locations !== undefined) {
        // eslint-disable-next-line security/detect-non-literal-fs-filename -- 導入先の辞書のファイル
        const fd = openSync(path.join(directory, 'cf.dat'), 'r')
        try {
          for (const location of locations.split('/')) {
            const [offset = 0, length = 0] = location.split(':').map(Number)
            const fields = readAt(fd, offset, length).toString('utf8').split('\0')
            frames.set(fields[0] ?? '', parseFrame(fields))
          }
        }
        finally {
          closeSync(fd)
        }
      }
      cache.set(predicate, frames)
      return frames
    },
    idsOf(word) {
      const cached = ids.get(word)
      if (cached) return cached
      const found = cdbGetAll(path.join(directory, 'mrph2id.db'), word)
      ids.set(word, found)
      return found
    },
  }
}
