import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import SearchPage from '../../../src/pages/SearchPage'
import { addQuestions, getPaper } from '../../../src/api/papers'
import { api, ApiError } from '../../../src/api/client'
import type { Paper } from '../../../src/api/types'
import { usePaperStore } from '../../../src/store/paperStore'
import { useUiStore } from '../../../src/store/uiStore'
import { renderWithProviders } from '../testUtils'

vi.mock('../../../src/api/papers', () => ({ addQuestions: vi.fn(), getPaper: vi.fn(), listPapers: vi.fn(), createPaper: vi.fn() }))
vi.mock('../../../src/hooks/useSearch', () => ({
  useSearchQuery: () => ({ data: { total: 2, items: [11, 12].map(id => ({
    id, number: String(id), plain_text: '测量', labels: [], has_answer: false,
  })) } }),
  useFacetsQuery: () => ({ data: undefined }),
  useCoverageQuery: () => ({ data: null }),
}))

const reply = { id: 33, title: '期末复习', subject: '科学 & 技术', items: [{ id: 1, question_id: 11 }, { id: 2, question_id: 12 }], summary: { item_count: 2 } } as Paper
function holdRequest() {
  let finish!: (paper: Paper) => void
  vi.mocked(addQuestions).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
  return () => act(async () => { finish(reply) })
}
function BuilderSubject() {
  return <h1>{new URLSearchParams(useLocation().search).get('subject')}</h1>
}
function mount() {
  return renderWithProviders(<MemoryRouter initialEntries={['/search?subject=物理']}>
    <Routes>
      <Route path="/search" element={<SearchPage />} />
      <Route path="/builder" element={<BuilderSubject />} />
    </Routes>
  </MemoryRouter>)
}
function check(id: number) { return screen.getByLabelText('选择题 ' + id) }
function addSelected() { fireEvent.click(screen.getByTestId('add-selected')) }

describe('找题页提交反馈', () => {
  beforeEach(() => {
    vi.mocked(addQuestions).mockReset()
    vi.mocked(getPaper).mockReset()
    usePaperStore.setState({ currentPaperId: reply.id, targetSectionId: 8 })
  })

  it('等待中拦住重复提交，保留后来勾选及重新勾选的题', async () => {
    const finish = holdRequest()
    mount()
    fireEvent.click(check(11))
    addSelected()
    expect(screen.getByText('正在加入试卷…')).toBeVisible()
    addSelected()
    fireEvent.click(check(12))
    fireEvent.click(check(11))
    fireEvent.click(check(11))
    await finish()
    expect(addQuestions).toHaveBeenCalledTimes(1)
    expect(addQuestions).toHaveBeenCalledWith(33, { question_ids: [11], section_id: 8 }, { envelopeStatus: 200 })
    expect(screen.getByText('已将 1 道题加入《期末复习》')).toBeVisible()
    expect(check(11)).toBeChecked()
    expect(check(12)).toBeChecked()
  })

  it('失败保留两题供重试，随后按回包卷与学科导航', async () => {
    vi.mocked(addQuestions).mockRejectedValueOnce(new ApiError('该题已移除', 40403, 404, null)).mockResolvedValueOnce(reply)
    mount()
    fireEvent.click(check(12))
    fireEvent.click(check(11))
    addSelected()
    expect(await screen.findByText('该题已移除')).toBeVisible()
    expect(screen.queryByText('查看试卷')).toBeNull()
    expect(check(11)).toBeChecked()
    expect(check(12)).toBeChecked()
    addSelected()
    expect(await screen.findByText('已将 2 道题加入《期末复习》')).toBeVisible()
    expect(addQuestions).toHaveBeenLastCalledWith(33, { question_ids: [12, 11], section_id: 8 }, { envelopeStatus: 200 })
    expect(check(11)).not.toBeChecked()
    expect(check(12)).not.toBeChecked()
    act(() => usePaperStore.setState({ currentPaperId: 34, targetSectionId: 9 }))
    fireEvent.click(screen.getByText('查看试卷'))
    expect(screen.getByRole('heading', { name: reply.subject! })).toBeVisible()
    expect(usePaperStore.getState()).toMatchObject({ currentPaperId: 33, targetSectionId: null })
  })

  it('更改筛选后旧成功仍锁定收题卷的预览，保留新范围的同题选择', async () => {
    const finish = holdRequest()
    useUiStore.setState({ previewFresh: { 33: true } })
    mount()
    fireEvent.click(check(11))
    addSelected()
    fireEvent.change(screen.getByRole('textbox', { name: '关键词' }), { target: { value: '浮力' } })
    await waitFor(() => expect(check(11)).not.toBeChecked())
    fireEvent.click(check(11))
    await finish()
    expect(check(11)).toBeChecked()
    expect(screen.queryByText('查看试卷')).toBeNull()
    expect(useUiStore.getState().previewFresh[33]).toBe(false)
  })

  it('题卡的键盘入口能聚焦批加，提交后接到查看；单加后仍由教师选择是否查看', async () => {
    vi.mocked(addQuestions).mockResolvedValue(reply)
    mount()
    fireEvent.click(check(11))
    fireEvent.click(screen.getByRole('button', { name: '前往选题操作' }))
    expect(screen.getByTestId('add-selected')).toHaveFocus()
    addSelected()
    expect(await screen.findByRole('button', { name: '查看试卷' })).toHaveFocus()

    const single = screen.getAllByRole('button', { name: /^加入$/ })[1]
    act(() => single.focus())
    fireEvent.click(single)
    const shortcut = await screen.findByRole('button', { name: '前往加题回执' })
    expect(single).toHaveFocus()
    fireEvent.click(shortcut)
    expect(screen.getByRole('button', { name: '查看试卷' })).toHaveFocus()
  })

  it.each([
    ['丢失响应', new TypeError('连接中断')],
    ['HTTP 与业务拒绝码不符', new ApiError('题目不可用', 40403, 502, null)],
    ['错卷', { ...reply, id: 99 }],
    ['条目计数不符', { ...reply, summary: { item_count: 7 } }],
    ['缺少卷名', { ...reply, title: '' }],
  ])('%s 时保留勾选，只核对请求目标；查看与重读只发 GET', async (_name, result) => {
    if (result instanceof Error) vi.mocked(addQuestions).mockRejectedValueOnce(result)
    else vi.mocked(addQuestions).mockResolvedValueOnce(result as Paper)
    vi.mocked(getPaper).mockRejectedValueOnce(new TypeError('连接中断')).mockResolvedValueOnce(reply)
    useUiStore.setState({ previewFresh: { 33: true, 99: true } })
    mount()
    fireEvent.click(check(11))
    addSelected()
    expect(await screen.findByText(/未能确认是否已加入/)).toBeVisible()
    expect(screen.queryByTestId('add-selected')).toBeNull()
    expect(check(11)).toBeChecked()
    expect(useUiStore.getState().previewFresh).toMatchObject({ 33: false, 99: true })
    fireEvent.click(screen.getAllByRole('button', { name: /^加入$/ })[0])
    fireEvent.click(screen.getByRole('button', { name: '查看试卷' }))
    fireEvent.click(await screen.findByRole('button', { name: '重新读取试卷' }))
    expect(await screen.findByRole('heading', { name: reply.subject! })).toBeVisible()
    expect(getPaper).toHaveBeenCalledTimes(2)
    expect(getPaper).toHaveBeenLastCalledWith(33, { envelopeStatus: 200 })
    expect(addQuestions).toHaveBeenCalledTimes(1)
  })

  it('关闭未确认回执后，迟到的查看响应不导航；可有意再次加入', async () => {
    vi.mocked(addQuestions).mockRejectedValueOnce(new TypeError('连接中断')).mockResolvedValueOnce(reply)
    let finish!: (paper: Paper) => void
    vi.mocked(getPaper).mockReturnValueOnce(new Promise(resolve => { finish = resolve }))
    mount()
    fireEvent.click(check(11))
    addSelected()
    fireEvent.click(await screen.findByRole('button', { name: '查看试卷' }))
    expect(screen.getByText('正在读取…')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: '关闭反馈' }))
    await act(async () => { finish(reply) })
    expect(screen.getByRole('heading', { name: '找题' })).toBeVisible()
    expect(check(11)).toBeChecked()
    addSelected()
    expect(await screen.findByText('已将 1 道题加入《期末复习》')).toBeVisible()
    expect(addQuestions).toHaveBeenCalledTimes(2)
  })

  it('严格回执拒绝代理裸 HTTP 400 和非 200 的成功信封', async () => {
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('Bad request', { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ code: 0, message: 'ok', data: reply }), { status: 502 }))
    try {
      for (const status of [400, 502]) {
        await expect(api.post('/test', {}, { envelopeStatus: 200 })).rejects.toMatchObject({ status, code: 0 })
      }
    } finally {
      fetch.mockRestore()
    }
  })
})
