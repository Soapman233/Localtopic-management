import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { useLocation } from 'react-router-dom'
import WorkbenchPage from '../../../src/pages/WorkbenchPage'
import { deferredResponse, errorResponse, jsonResponse, renderPage } from './pageTestUtils'
import { usePaperStore } from '../../../src/store/paperStore'

const account = vi.hoisted(() => ({ role: 'admin' }))
vi.mock('../../../src/app/auth/AuthProvider', async original => ({
  ...await original<object>(), useAuth: () => ({ role: account.role }),
}))

function Location() {
  const location = useLocation()
  return <output data-testid="location">{location.pathname + location.search}</output>
}

function fixture(route: string, empty = false, onCreate?: (body: object) => Promise<Response>) {
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === '/api/papers' && init.method === 'POST') {
      if (!onCreate) throw Error('意外建卷')
      return onCreate(JSON.parse(String(init.body)))
    }
    if (url.includes('/api/papers')) return jsonResponse(empty ? [] : [
      { id: 1, title: '作文训练', subject: '语文', item_count: 2, total_score: 12 },
    ])
    if (url.includes('/api/search/facets')) return jsonResponse({
      dimensions: { subject: { items: empty ? [] : [{ key: '数学', count: 4 }, { key: '语文', count: 2 }], missing: 0 } },
      coverage: { questions_total: empty ? 0 : 6, source_files_total: empty ? 0 : 2 },
    })
    throw new Error('意外请求 ' + url)
  }))
  return renderPage(<><WorkbenchPage /><Location /></>, { route })
}

afterEach(() => vi.unstubAllGlobals())
beforeEach(() => {
  account.role = 'admin'
  usePaperStore.setState({ currentPaperId: 1, targetSectionId: 9 })
})

it('学科作用于新卷和手选题范围，继续既有卷时采用该卷自身的学科', async () => {
  fixture('/workbench')
  await screen.findByRole('button', { name: '继续编辑 作文训练' })
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '命题学科' }))
  fireEvent.click(await screen.findByRole('option', { name: '数学 · 4 题' }))
  const encoded = new URLSearchParams({ subject: '数学' })
  expect(screen.getByTestId('location')).toHaveTextContent('/workbench?' + encoded)
  expect(screen.getByRole('link', { name: '按题型组卷' })).toHaveAttribute('href', '/blueprint?' + encoded)
  fireEvent.click(screen.getByRole('button', { name: '手动找题' }))
  const dialog = await screen.findByRole('dialog', { name: '新建试卷' })
  expect(within(dialog).getByText(/选题范围 · 数学/)).toBeInTheDocument()
  fireEvent.click(within(dialog).getByRole('button', { name: '取消' }))
  expect(usePaperStore.getState()).toMatchObject({ currentPaperId: 1, targetSectionId: 9 })
  fireEvent.click(screen.getByRole('button', { name: '继续编辑 作文训练' }))
  expect(screen.getByTestId('location')).toHaveTextContent('/builder?' + new URLSearchParams({ subject: '语文' }))
})

it.each([['语文', '语文'], ['', undefined]])('新建手选卷 %s 同一次提交只建一份，进入搜索前持久化并清除旧大题', async (subject, expected) => {
  const result = deferredResponse()
  const onCreate = vi.fn(() => result.promise)
  fixture('/workbench' + (subject ? '?subject=' + subject : ''), false, onCreate)
  fireEvent.click(screen.getByRole('button', { name: '手动找题' }))
  const dialog = await screen.findByRole('dialog')
  const input = within(dialog).getByLabelText('试卷名称')
  fireEvent.change(input, { target: { value: '　' } })
  expect(within(dialog).getByRole('button', { name: '创建并找题' })).toBeDisabled()
  fireEvent.change(input, { target: { value: '  新的校本练习  ' } })
  fireEvent.submit(input.closest('form')!)
  fireEvent.submit(input.closest('form')!)
  await waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1))
  expect(onCreate).toHaveBeenCalledWith({ title: '新的校本练习', template: '考试', ...(expected ? { subject: expected } : {}) })
  expect(usePaperStore.getState()).toMatchObject({ currentPaperId: 1, targetSectionId: 9 })
  await act(async () => result.resolve(jsonResponse({ id: 31 })))
  await waitFor(() => expect(screen.getByTestId('location').textContent).toBe('/search' + (subject ? '?' + new URLSearchParams({ subject }) : '')))
  expect(JSON.parse(localStorage.getItem('qb-paper-store')!).state).toMatchObject({ currentPaperId: 31, targetSectionId: null })
})

it('明确失败留在命名弹窗，响应中断后可以查看卷名找回', async () => {
  const onCreate = vi.fn(async () => errorResponse(40003, '试卷模板无效'))
    .mockRejectedValueOnce(new TypeError('连接中断'))
  fixture('/workbench?subject=语文', false, onCreate)
  fireEvent.click(screen.getByRole('button', { name: '手动找题' }))
  fireEvent.click(await screen.findByRole('button', { name: '创建并找题' }))
  await screen.findByRole('button', { name: '查看全部试卷' })
  expect(screen.getByRole('button', { name: '创建并找题' })).toBeDisabled()
  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  fireEvent.click(screen.getByRole('button', { name: '手动找题' }))
  fireEvent.click(await screen.findByRole('button', { name: '创建并找题' }))
  await screen.findByText('试卷模板无效')
  expect(screen.getByRole('button', { name: '创建并找题' })).toBeEnabled()
  expect(screen.getByTestId('location')).toHaveTextContent('/workbench')
  expect(usePaperStore.getState()).toMatchObject({ currentPaperId: 1, targetSectionId: 9 })
})

it('只读账号按学科直接浏览，保留原目标卷', async () => {
  account.role = 'viewer'
  fixture('/workbench?subject=语文')
  expect(await screen.findByRole('link', { name: '只读浏览题库' })).toHaveAttribute('href', '/search?' + new URLSearchParams({ subject: '语文' }))
  expect(screen.queryByRole('button', { name: '手动找题' })).toBeNull()
  expect(usePaperStore.getState()).toMatchObject({ currentPaperId: 1, targetSectionId: 9 })
})

it('直达缺少候选的学科仍保持范围，选回全部学科后移除参数', async () => {
  fixture('/workbench?subject=历史')
  await screen.findByRole('button', { name: '继续编辑 作文训练' })
  expect(screen.getByRole('combobox', { name: '命题学科' })).toHaveTextContent('历史')
  fireEvent.mouseDown(screen.getByRole('combobox', { name: '命题学科' }))
  fireEvent.click(await screen.findByRole('option', { name: '全部学科' }))
  expect(screen.getByRole('link', { name: '按题型组卷' })).toHaveAttribute('href', '/blueprint')
  expect(screen.getByTestId('location').textContent).toBe('/workbench')
})

it('空库指向来源接入步骤并显示真实空卷状态', async () => {
  fixture('/workbench', true)
  expect(await screen.findByRole('link', { name: '查看接入步骤' })).toHaveAttribute('href', '/manage/sources?guide=1')
  expect(await screen.findByText('还没有试卷')).toBeInTheDocument()
})
