// git の remote のリポを読む。origin を先に、残りの remote を git remote の順に当てる
import type { RemoteLocation } from '@pecot/workflow-core/domain/git-url.js'
import { listRemotes, remoteRepository } from '@pecot/workflow-core/infra/git.js'

function orderedRemotes(cwd: string): readonly string[] {
  const remotes = listRemotes(cwd) ?? []
  return remotes.includes('origin') ? ['origin', ...remotes.filter(remote => remote !== 'origin')] : remotes
}

/**
URL を読める remote と、その host・owner・repository。origin を先に、残りを git remote の順に並べる
*/
export function readRemoteLocations(cwd: string): readonly { readonly remote: string, readonly location: RemoteLocation }[] {
  const read: { readonly remote: string, readonly location: RemoteLocation }[] = []
  for (const remote of orderedRemotes(cwd)) {
    const location = remoteRepository(cwd, remote)
    if (location !== undefined) read.push({ remote, location })
  }
  return read
}
