import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Route, Routes } from 'react-router-dom'
import BlueprintPage from '../../../src/pages/BlueprintPage'
import { usePaperStore } from '../../../src/store/paperStore'
import { blueprintError, type Blueprint, type CreateBlueprintRequest } from '../../../src/api/blueprints'
import { deferredResponse, jsonResponse, renderPage } from './pageTestUtils'

const account = vi.hoisted(() => ({ role: 'admin' }))
vi.mock('../../../src/app/auth/AuthProvider', async original => ({
  ...await original<object>(), useAuth: () => ({ role: account.role, user: null }),
}))
const input: Blueprint = { title: '随堂练习', seed: 'first', sections: [{ qtype: '选择题', count: 1, score: 2, require_answer: false }] }
const selected = { ready: true, requested_count: 1, selected_count: 1, total_score: 2, preview_digest: 'a'.repeat(64), sections: [
  { ...input.sections[0], selected_count: 1, candidate_count: 12, shortage: 0, items: [{ question_id: 9, version: 3, excerpt: '题干示例', source_id: 1, source_name: '校本物理卷' }] },
] }
function mount(route = '/blueprint') {
  return renderPage(<Routes><Route path="/blueprint" element={<BlueprintPage />} /><Route path="/builder" element={<p>已打开编辑器</p>} /></Routes>, { route })
}
function serve(preview: (body: Blueprint) => Promise<Response>, create = vi.fn<(body: CreateBlueprintRequest) => Promise<Response>>()) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, options: RequestInit) => {
    if (url.includes('/search/facets')) return jsonResponse({ dimensions: { subject: { items: [{ key: '数学', count: 12 }, { key: '语文', count: 12 }] } } })
    if (url.includes('/blueprints/options')) return jsonResponse({ qtypes: [{ qtype: '选择题', count: 12 }] })
    const body = JSON.parse(String(options.body))
    if (url.endsWith('/preview')) return preview(body)
    if (url.endsWith('/create')) return create(body)
    throw Error('未知请求 ' + url)
  }))
  return create
}
async function fill() {
  fireEvent.change(screen.getByLabelText('试卷名称'), { target: { value: input.title } })
  fireEvent.mouseDown(await screen.findByRole('combobox', { name: '题型' }))
  fireEvent.click(await screen.findByRole('option', { name: /选择题/ }))
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
beforeEach(() => { account.role = 'admin'; sessionStorage.clear() })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('学科直达隔离全库待办；切换学科后迟到的预览不能成卷', async () => {
  sessionStorage.setItem('qb-blueprint-confirm:local', JSON.stringify({
    blueprint: input, request_id: 'd52962ce-42bb-4fee-a142-635e3646a135', preview_digest: 'a'.repeat(64),
  }))
  const old = deferredResponse()
  const preview = vi.fn((_body: Blueprint) => old.promise)
  const create = serve(preview)
  mount('/blueprint?subject=数学'); await fill(); click('预览配题')
  expect(preview.mock.calls[0][0].subject).toBe('数学')
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '学科' }))
  fireEvent.click(await screen.findByRole('option', { name: /语文/ }))
  await act(async () => old.resolve(jsonResponse(selected)))
  expect(screen.queryByText('题干示例')).toBeNull()
  expect(screen.queryByRole('button', { name: '继续确认' })).toBeNull()
  expect(screen.getByLabelText('试卷名称')).toHaveValue(input.title)
  expect(sessionStorage.getItem('qb-blueprint-confirm:local')).toContain(input.seed)
  expect(create).not.toHaveBeenCalled()
})

it('预览期间更改题数，忽略随后返回的旧候选', async () => {
  const old = deferredResponse()
  const preview = vi.fn(() => old.promise)
  const create = serve(preview)
  mount(); await fill(); click('预览配题')
  await waitFor(() => expect(preview).toHaveBeenCalledOnce())
  fireEvent.change(screen.getByRole('spinbutton', { name: '题数' }), { target: { value: '2' } })
  await act(async () => old.resolve(jsonResponse(selected)))
  expect(screen.queryByText('题干示例')).toBeNull()
  expect(screen.queryByRole('button', { name: '确认生成试卷' })).toBeNull()
  expect(create).not.toHaveBeenCalled()
})

it('普通重算保留抽题顺序标识，换组采用新标识；只读账号可核对不可确认', async () => {
  account.role = 'viewer'
  const preview = vi.fn(async (_: Blueprint) => jsonResponse(selected))
  const create = serve(preview)
  mount(); await fill(); click('预览配题')
  await screen.findByText('题干示例'); click('重新预览')
  await screen.findByText('题干示例'); click('换一组')
  await screen.findByText('题干示例')
  const [first, second, third] = preview.mock.calls.map(([b]) => b.seed)
  expect(first).toBe(second); expect(third).not.toBe(first)
  expect(screen.getByRole('button', { name: '确认生成试卷' })).toBeDisabled()
  expect(screen.getByText(/生成试卷需要编辑权限/)).toBeInTheDocument()
  expect(create).not.toHaveBeenCalled()
})

it('确认响应丢失后重新打开蓝图，直到明确续办才重放完全相同的请求', async () => {
  const create = vi.fn<(body: CreateBlueprintRequest) => Promise<Response>>()
    .mockRejectedValueOnce(Error('响应中断')).mockResolvedValueOnce(jsonResponse({ paper_id: 51, replayed: true }))
  serve(async () => jsonResponse(selected), create)
  const view = mount(); await fill(); click('预览配题')
  await screen.findByText('题干示例'); click('确认生成试卷')
  await screen.findByText(/上次生成结果待确认/)
  const first = create.mock.calls[0][0]
  expect(first.request_id).toMatch(/^[0-9a-f-]{36}$/)
  view.unmount(); mount()
  await screen.findByRole('button', { name: '继续确认' })
  expect(create).toHaveBeenCalledTimes(1)
  click('继续确认')
  await screen.findByText('已打开编辑器')
  expect(create.mock.calls[1][0]).toEqual(first)
  expect(usePaperStore.getState().currentPaperId).toBe(51)
  expect(usePaperStore.getState().targetSectionId).toBeNull()
  expect(sessionStorage.getItem('qb-blueprint-confirm:local')).toBeNull()
})

it('配额缺口显示选中、候选及缺题数，并阻断确认', async () => {
  serve(async () => jsonResponse({ ...selected, ready: false, selected_count: 0, sections: [{ ...selected.sections[0], candidate_count: 0, selected_count: 0, shortage: 1, items: [] }] }))
  mount(); await fill(); click('预览配题')
  expect(await screen.findByText(/需 1 题 · 候选 0 题 · 选中 0 题 · 缺 1 题/)).toBeVisible()
  expect(screen.getByRole('button', { name: '确认生成试卷' })).toBeDisabled()
})
it('摘要按引用顺序显示数学量，未知字形、缺式及无效式可回到原题核对', async () => {
  const item = {
    ...selected.sections[0].items[0],
    excerpt: '甲⟦F2⟧、乙⟦F1⟧、再取⟦F2⟧，核对⟦F7⟧⟦F8⟧⟦F9⟧⟦F6⟧',
    excerpt_formulas: [
      { fid: 'F1', latex: '3.34\\times 10^{22}' },
      { fid: 'F2', latex: '1.507\uEF01\\times 10^{22}' },
      { fid: 'F8', latex: '\uEF0A' },
      { fid: 'F9', latex: null },
      { fid: 'F6', latex: '\\frac{3}{' },
    ],
  }
  serve(async () => jsonResponse({ ...selected, sections: [{ ...selected.sections[0], items: [item] }] }))
  mount(); await fill(); click('预览配题')
  const link = await screen.findByRole('link', { name: '新窗口核对题 9 与来源' })
  expect(link).toHaveAttribute('href', '#/question/9')
  const row = link.closest('li')!
  await waitFor(() => expect(row.querySelectorAll('math msup')).toHaveLength(3))
  expect(Array.from(row.querySelectorAll('annotation')).map(node => node.textContent)).toEqual([
    '1.507\\times 10^{22}', '3.34\\times 10^{22}', '1.507\\times 10^{22}',
  ])
  expect(row).toHaveTextContent('未识别字形 U+EF0A，请核对原题')
  expect(row).toHaveTextContent('公式无法显示，请核对原题')
  expect(row.textContent?.match(/缺少公式，请核对原题/g)).toHaveLength(2)
  expect(row).not.toHaveTextContent(/⟦F|\uEF01|\\frac/)
})
it('兼容未附公式的旧响应，截断的标记不进入教师视图', async () => {
  const item = { ...selected.sections[0].items[0], excerpt: '甲⟦F1⟧乙⟦F' }
  serve(async () => jsonResponse({ ...selected, sections: [{ ...selected.sections[0], items: [item] }] }))
  mount(); await fill(); click('预览配题')
  await screen.findByText(/缺少公式，请核对原题/)
  expect(screen.getByRole('link', { name: '新窗口核对题 9 与来源' }).closest('li')).not.toHaveTextContent('⟦F')
})
it('校验整卷上限、分值精度和重复题型', () => {
  const s = input.sections[0]
  expect(blueprintError({ ...input, sections: [s, s] })).toContain('一次')
  expect(blueprintError({ ...input, sections: [{ ...s, score: 0.123 }] })).toContain('两位')
  expect(blueprintError({ ...input, sections: [{ ...s, count: 99 }, { ...s, qtype: '填空题', count: 2 }] })).toContain('最多')
})
