// テスト用に、CDB の形式のファイルを書く（https://cr.yp.to/cdb/cdb.txt）。
import { writeFileSync } from 'node:fs'

function hashOf(key: Readonly<Buffer>): number {
  let value = 5381
  for (const byte of key) value = (((value << 5) + value) >>> 0 ^ byte) >>> 0
  return value
}

function uint32Pair(first: number, second: number): Buffer {
  const buffer = Buffer.alloc(8)
  buffer.writeUInt32LE(first, 0)
  buffer.writeUInt32LE(second, 4)
  return buffer
}

export function writeCdb(file: string, entries: readonly (readonly [string, string])[]): void {
  const records: Buffer[] = []
  const buckets = Array.from({ length: 256 }, (): [number, number][] => [])
  let position = 2048
  for (const [key, value] of entries) {
    const keyBytes = Buffer.from(key, 'utf8')
    const valueBytes = Buffer.from(value, 'utf8')
    const hash = hashOf(keyBytes)
    buckets.at(hash & 255)?.push([hash, position])
    records.push(uint32Pair(keyBytes.length, valueBytes.length), keyBytes, valueBytes)
    position += 8 + keyBytes.length + valueBytes.length
  }
  const header: Buffer[] = []
  const tables: Buffer[] = []
  for (const bucket of buckets) {
    const length = bucket.length * 2
    header.push(uint32Pair(position, length))
    const slots = new Map<number, readonly [number, number]>()
    for (const [hash, record] of bucket) {
      let slot = (hash >>> 8) % length
      while (slots.has(slot)) slot = (slot + 1) % length
      slots.set(slot, [hash, record])
    }
    for (let slot = 0; slot < length; slot++) {
      const [hash, record] = slots.get(slot) ?? [0, 0]
      tables.push(uint32Pair(hash, record))
    }
    position += length * 8
  }
  // eslint-disable-next-line security/detect-non-literal-fs-filename -- テストの一時のディレクトリ
  writeFileSync(file, Buffer.concat([...header, ...records, ...tables]))
}
