import { api } from './client'

export interface BlueprintSection {
  qtype: string
  count: number
  score: number
  require_answer: boolean
}
export interface Blueprint {
  subject?: string
  title: string
  seed: string
  sections: BlueprintSection[]
}
export interface SectionPreview extends BlueprintSection {
  candidate_count: number
  selected_count: number
  shortage: number
  items: {
    question_id: number
    version: number
    excerpt: string
    excerpt_formulas?: { fid: string; latex: string | null }[]
    source_id: number | null
    source_name: string | null
  }[]
}
export interface BlueprintPreview {
  ready: boolean
  requested_count: number
  selected_count: number
  total_score: number
  preview_digest: string
  sections: SectionPreview[]
}
export interface CreateBlueprintRequest {
  blueprint: Blueprint
  preview_digest: string
  request_id: string
}
export const getBlueprintOptions = (subject?: string) => api.get<{ qtypes: { qtype: string; count: number }[] }>(
  '/api/blueprints/options' + (subject === undefined ? '' : '?' + new URLSearchParams({ subject })),
)
export const previewBlueprint = (blueprint: Blueprint) => api.post<BlueprintPreview>('/api/blueprints/preview', blueprint)
export const createBlueprint = (request: CreateBlueprintRequest) => api.post<{ paper_id: number; replayed: boolean }>('/api/blueprints/create', request)

/** getRandomValues 在局域网 HTTP 环境也可用。 */
export function newRequestId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-')
}

export function blueprintError(blueprint: Blueprint): string | undefined {
  if (blueprint.subject !== undefined && (typeof blueprint.subject !== 'string' || !blueprint.subject.trim()
    || Array.from(blueprint.subject.trim()).length > 80 || /[\uD800-\uDFFF]/u.test(blueprint.subject))) return '学科名称需为 1 至 80 个有效字符。'
  if (!blueprint.title.trim() || Array.from(blueprint.title.trim()).length > 200) return '请填写 1 至 200 个字的试卷名称。'
  if (blueprint.sections.length < 1 || blueprint.sections.length > 20) return '请设置 1 至 20 道大题。'
  const types = new Set<string>()
  for (const [i, s] of blueprint.sections.entries()) {
    const row = '第 ' + (i + 1) + ' 道大题'
    if (!s.qtype.trim()) return row + '还没有选择题型。'
    if (types.has(s.qtype)) return '同一题型只能设置一次。'
    types.add(s.qtype)
    if (!Number.isInteger(s.count) || s.count < 1 || s.count > 100) return row + '的题数需为 1 至 100 的整数。'
    if (!Number.isFinite(s.score) || s.score <= 0 || s.score > 100 || !/^\d+(\.\d{1,2})?$/.test(String(s.score))) return row + '的单题分值需大于 0、最多 100 分，可保留两位小数。'
  }
  if (blueprint.sections.reduce((n, s) => n + s.count, 0) > 100) return '一张试卷最多可选 100 题，请减少题数。'
}
