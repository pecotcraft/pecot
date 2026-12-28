import { hasErrorCode } from '@pecot/workflow-core/infra/os-error.js'

const MISSING_PATH_CODES: ReadonlySet<string> = new Set(['ENOENT', 'ENOTDIR', 'ELOOP'])

// パスが無い・辿れない（ENOENT・ENOTDIR・ELOOP）。Python の Path.exists() が False を返す場合と同じ
export function isMissingPath(error: unknown): boolean {
  return hasErrorCode(error) && MISSING_PATH_CODES.has(error.code)
}
