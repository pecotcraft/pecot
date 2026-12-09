export interface SandboxTarget {
  readonly owner: string
  readonly repo: string
  readonly projectNumber: number
  readonly issue: number
  readonly titlePrefix: string
  readonly branchPrefix: string
}

export interface SandboxTargetInput {
  readonly branch?: string
  readonly environment?: Readonly<Record<string, string | undefined>>
}

export function sandboxTarget(input: SandboxTargetInput = {}): SandboxTarget {
  throw new Error(`not implemented: ${JSON.stringify(input)}`)
}
