// Slidev のプロジェクトのディレクトリの確認。slide_sync と slide_lint が使用する。
// infra の fs の関数を port で受け取り、infra への依存は作らない。

import path from 'node:path'

export type ProjectDirectoryReason = 'relative-dir' | 'dir-not-found' | 'not-a-directory' | 'not-slidev-project'

export class ProjectDirectoryError extends Error {
  constructor(message: string, readonly reason: ProjectDirectoryReason) {
    super(message)
    this.name = 'ProjectDirectoryError'
  }
}

export interface ProjectDirectoryFs {
  readonly projectDirectoryExists: (directory: string) => Promise<{ readonly exists: boolean, readonly isDirectory: boolean }>
  readonly doesSlidesMdExist: (directory: string) => Promise<boolean>
}

/**
絶対パスで、存在するディレクトリで、`slides.md` があることを確かめる。
関係のないディレクトリ（~/Documents など）に、ファイルを作成しないための確認でもある。
*/
export async function assertProjectDirectory(directory: string, fs: Readonly<ProjectDirectoryFs>): Promise<void> {
  if (!path.isAbsolute(directory)) {
    throw new ProjectDirectoryError(`dir must be an absolute path: ${directory}`, 'relative-dir')
  }

  const info = await fs.projectDirectoryExists(directory)
  if (!info.exists) {
    throw new ProjectDirectoryError(
      `directory not found: ${directory} (fix: specify a directory created by slide_create)`,
      'dir-not-found',
    )
  }
  if (!info.isDirectory) {
    throw new ProjectDirectoryError(
      `not a directory: ${directory} (fix: specify a directory created by slide_create, not a file in it)`,
      'not-a-directory',
    )
  }

  if (!await fs.doesSlidesMdExist(directory)) {
    throw new ProjectDirectoryError(
      `not a Slidev project (no slides.md): ${directory}; specify a Slidev project created by slide_create`,
      'not-slidev-project',
    )
  }
}
