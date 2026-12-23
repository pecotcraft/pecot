// ワークフローの動く GitHub のホスト。起動のファイル（entry.ts）と commands の両方が使うので、ここに置く。
import process from 'node:process'

/**
ワークフローの動く GitHub（GITHUB_SERVER_URL）のホスト。無いか URL でなければ github.com
*/
export function serverHost(): string {
  return URL.parse(process.env['GITHUB_SERVER_URL'] ?? '')?.hostname ?? 'github.com'
}
