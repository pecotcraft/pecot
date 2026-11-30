// 置いた pecot-auto.yml の CI の名前を読む。yaml を読むので、github-ops の action に入らないよう workflow-template から分ける
import { parse } from 'yaml'

function recordOf(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : undefined
}

/**
置いた pecot-auto.yml の `on.workflow_run.workflows`。YAML として読めないか、名前の配列が無ければ undefined
*/
export function ciWorkflowNames(text: string): readonly string[] | undefined {
  let document: unknown
  try {
    document = parse(text)
  }
  catch {
    return undefined
  }
  const names = recordOf(recordOf(recordOf(document)?.['on'])?.['workflow_run'])?.['workflows']
  if (typeof names === 'string') return [names]
  return Array.isArray(names) && names.every(name => typeof name === 'string') ? names : undefined
}
