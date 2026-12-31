// 公式の GitHub MCP の、ボード 1 つと、欄の一覧の続きのページの有無を読む結果の形。型付きの出力と、content の text の形を受ける。
/* eslint-disable @typescript-eslint/prefer-readonly-parameter-types -- zod が推論する結果の型は readonly にできない */
import { z } from 'zod'

import { pageResult } from './official-reads.js'

const PAGE_INFO = z.looseObject({ hasNextPage: z.boolean().optional() })

const PROJECT = z.looseObject({
  id: z.number().int().optional(),
  node_id: z.string().optional(),
  number: z.number().int().optional(),
  title: z.string().optional(),
  owner: z.looseObject({ login: z.string().optional(), profile_url: z.string().optional() }).nullable().optional(),
})

export type ReadProject = z.infer<typeof PROJECT>

/**
projects_get（method: get_project）の structuredContent
*/
export const GET_PROJECT = z.union([z.looseObject({ project: PROJECT }), PROJECT])

export function projectOf(read: z.infer<typeof GET_PROJECT>): ReadProject {
  const wrapped = 'project' in read ? PROJECT.safeParse(read.project) : undefined
  return wrapped?.success === true ? wrapped.data : PROJECT.parse(read)
}

const FIELDS_PAGE_INFO = z.looseObject({ pageInfo: PAGE_INFO.optional() })

const FLAT_FIELDS_PAGE = z.looseObject({ fields: z.array(z.unknown()).nullable(), pageInfo: PAGE_INFO.optional() })

/**
list_project_fields の続きのページの有無。欄の中身は official-reads.ts の PROJECTS_LIST_FIELDS で読む
*/
export const PROJECT_FIELDS_PAGE = pageResult('fields', z.looseObject({ fields: FIELDS_PAGE_INFO }), FLAT_FIELDS_PAGE)
