// 本文を同梱のテンプレートと比べ、外れた所を 1 つずつ返す。出し方は呼ぶ側が決める
import { validateBodyStyle, validateHeadingSummaries, validateSections } from './sections.js'
import type { SectionHeading } from './sections.js'

export type TemplateViolationCode = 'missing-section' | 'heading-summary' | 'body-style'

/**
テンプレートから外れた 1 か所。detail は sections.ts の検証が返す文のまま
*/
export interface TemplateViolation {
  readonly code: TemplateViolationCode
  readonly detail: string
}

/**
比べる相手のテンプレートの見出し
*/
export interface TemplateShape {
  readonly required: readonly SectionHeading[]
}

export const EM_DASH_HINT = 'the em dash must be U+2014; hyphen-minus (-) and EN DASH (U+2013) are not allowed'

function tagged(code: TemplateViolationCode, details: readonly string[]): readonly TemplateViolation[] {
  return details.map(detail => ({ code, detail }))
}

/**
本文がテンプレートから外れた所を、種類の順（不足の見出し・見出しの要約・書式）に返す。合えば空
*/
export function templateViolations(body: string, template: Readonly<TemplateShape>): readonly TemplateViolation[] {
  const { required } = template
  const hasRequired = required.length > 0
  return [
    ...tagged('missing-section', hasRequired ? validateSections(body, required) : []),
    ...tagged('heading-summary', hasRequired ? validateHeadingSummaries(body, required) : []),
    ...tagged('body-style', validateBodyStyle(body)),
  ]
}
