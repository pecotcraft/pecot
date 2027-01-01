// GitHub とやり取りする git（clone・push）の再実行
import { failureText, sleepSync, WAITS_MS } from './server-error.js'

const TEMPORARY = /The requested URL returned error: 5\d\d\b|early EOF|the remote end hung up|unexpected disconnect|Could not resolve host|Failed to connect/u

/**
GitHub の一時的なエラーで git が失敗したら、待ってからもう一度実行する。実行し直すのは 2 回まで。ほかの失敗はそのまま投げる
*/
export function retryGitRemote<T>(run: () => T, sleep: (milliseconds: number) => void = sleepSync): T {
  for (const wait of WAITS_MS) {
    try {
      return run()
    }
    catch (error) {
      if (!TEMPORARY.test(failureText(error))) throw error
      sleep(wait)
    }
  }
  return run()
}
