import { cleanup, fireEvent, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { PaperVersionNotice } from '../../src/components/PaperVersionNotice'
import { refreshSnapshots } from '../../src/api/papers'
import type { Paper } from '../../src/api/types'
import { renderWithTheme } from './testUtils'
import { jsonResponse } from './pages/pageTestUtils'

const paper = { id: 41, title: '力学周练', items: [{ stale: true }, { stale: false }] } as Paper
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('采用新版前表明卷名、条数和内容影响，取消保留原卷', async () => {
  const post = vi.fn(async () => jsonResponse({ refreshed: 1, skipped_version_changed: 0 }))
  vi.stubGlobal('fetch', post)
  renderWithTheme(<PaperVersionNotice paper={paper} canEdit onAdopt={() => { void refreshSnapshots(paper.id, true) }} />)
  const open = () => fireEvent.click(screen.getByRole('button', { name: '采用题库新版本' }))
  open()
  expect(screen.getByRole('dialog')).toHaveTextContent(/《力学周练》有 1 题版本落后.*内容和答案/)
  fireEvent.click(screen.getByRole('button', { name: '取消' }))
  await vi.waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  expect(post).not.toHaveBeenCalled()
  open(); fireEvent.click(screen.getByRole('button', { name: '确认采用' }))
  expect(post).toHaveBeenCalledTimes(1)
  expect(post).toHaveBeenCalledWith('/api/papers/41/refresh-snapshots?force=true', expect.objectContaining({ method: 'POST' }))
  await refreshSnapshots(41)
  expect(post).toHaveBeenLastCalledWith('/api/papers/41/refresh-snapshots', expect.objectContaining({ method: 'POST' }))
})
it('只读账号可看到落后数与权限说明', () => {
  const adopt = vi.fn()
  renderWithTheme(<PaperVersionNotice paper={paper} canEdit={false} onAdopt={adopt} />)
  expect(screen.getByRole('alert')).toHaveTextContent('采用新版需要编辑权限')
  const button = screen.getByRole('button', { name: '采用题库新版本' })
  expect(button).toBeDisabled()
  fireEvent.click(button)
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(adopt).not.toHaveBeenCalled()
})
