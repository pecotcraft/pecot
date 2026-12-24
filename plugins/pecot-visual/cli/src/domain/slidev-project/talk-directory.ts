// Slidev のプロジェクトのディレクトリの確認。slide_sync と slide_lint が使用する。
// infra の fs の関数を port で受け取り、infra への依存は作らない。

import path from 'node:path'

export type TalkDirectoryReason = 'relative-dir' | 'dir-not-found' | 'not-a-directory' | 'not-talk-dir'

export class TalkDirectoryError extends Error {
  constructor(message: string, readonly reason: TalkDirectoryReason) {
    super(message)
    this.name = 'TalkDirectoryError'
  }
}

export interface TalkDirectoryFs {
  readonly talkDirectoryExists: (directory: string) => Promise<{ readonly exists: boolean, readonly isDirectory: boolean }>
  readonly doesSlidesMdExist: (directory: string) => Promise<boolean>
}

/**
絶対パスで、存在するディレクトリで、`slides.md` があることを確かめる。
関係のないディレクトリ（~/Documents など）に、ファイルを作成しないための確認でもある。
*/
export async function assertTalkDirectory(directory: string, fs: Readonly<TalkDirectoryFs>): Promise<void> {
  if (!path.isAbsolute(directory)) {
    throw new TalkDirectoryError(`dir must be an absolute path: ${directory}`, 'relative-dir')
  }

  const info = await fs.talkDirectoryExists(directory)
  if (!info.exists) {
    throw new TalkDirectoryError(
      `directory not found: ${directory} (fix: specify a directory created by slide_create)`,
      'dir-not-found',
    )
  }
  if (!info.isDirectory) {
    throw new TalkDirectoryError(
      `not a directory: ${directory} (fix: specify a directory created by slide_create, not a file in it)`,
      'not-a-directory',
    )
  }

  if (!await fs.doesSlidesMdExist(directory)) {
    throw new TalkDirectoryError(
      `not a talk-dir (no slides.md): ${directory}; specify a talk-dir created by slide_create`,
      'not-talk-dir',
    )
  }
}
