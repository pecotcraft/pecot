import { randomUUID } from 'node:crypto'
import process from 'node:process'

const USAGE = 'system-pickles.mjs hash <features のディレクトリ> | changed <base> <head> <target>...'
const [command, ...rest] = process.argv.slice(2)

if (command === 'hash' && rest.length === 1) {
  // nx は runtime の入力のコマンドが失敗しても止まらないので、失敗したら毎回違う値を出力し、前の結果を再利用させない。
  // 依存を読み込めない失敗も同じ扱いにするため、try の中で読み込む
  try {
    const { hashOf } = await import('../src/system-pickles.mjs')
    process.stdout.write(`${hashOf(rest[0])}\n`)
  }
  catch (error) {
    process.stderr.write(`system-pickles: ${error instanceof Error ? error.message : String(error)}\n`)
    process.stdout.write(`unreadable-${randomUUID()}\n`)
  }
}
else if (command === 'changed' && rest.length >= 3) {
  const { changedFeatures, laneDirectories, repositoryRoot } = await import('../src/system-pickles.mjs')
  const [base, head, ...targets] = rest
  const root = repositoryRoot(process.cwd())
  const lanes = [...laneDirectories(root, targets)]
  const changed = Object.fromEntries(lanes.map(([lane, directory]) => [lane, changedFeatures(root, base, head, directory)]))
  process.stdout.write(`${JSON.stringify(changed)}\n`)
}
else {
  process.stderr.write(`使い方: ${USAGE}\n`)
  process.exitCode = 2
}
