// @vitest-environment jsdom
/** The panel's rejection notice: it announces, holds, replays a new serial, and clears its timer. */
import { afterEach, expect, it, vi } from 'vitest'
import { act, render } from '@testing-library/react'
import { SIDEBAR_NOTICE_HOLD_MS, SidebarRightNotice } from '../src/client/shell/SidebarRightNotice.tsx'

afterEach(() => { vi.useRealTimers() })

it('announces the notice and leaves after its hold', () => {
  vi.useFakeTimers()
  const view = render(<SidebarRightNotice notice={{ serial: 1, text: 'No room' }} />)
  expect(view.getByRole('status').textContent).toBe('No room')
  act(() => { vi.advanceTimersByTime(SIDEBAR_NOTICE_HOLD_MS - 1) })
  expect(view.queryByRole('status')).not.toBeNull()
  act(() => { vi.advanceTimersByTime(1) })
  expect(view.queryByRole('status')).toBeNull()
  // A new serial restarts the hold, even with identical copy.
  view.rerender(<SidebarRightNotice notice={{ serial: 2, text: 'No room' }} />)
  expect(view.getByRole('status').textContent).toBe('No room')
  act(() => { vi.advanceTimersByTime(SIDEBAR_NOTICE_HOLD_MS) })
  expect(view.queryByRole('status')).toBeNull()
})

it('renders nothing without a request', () => {
  vi.useFakeTimers()
  const view = render(<SidebarRightNotice notice={undefined} />)
  expect(view.queryByRole('status')).toBeNull()
  expect(vi.getTimerCount()).toBe(0)
})

it('clears its timer when the notice ends and when the panel unmounts', () => {
  vi.useFakeTimers()
  const view = render(<SidebarRightNotice notice={{ serial: 1, text: 'No room' }} />)
  const held = vi.getTimerCount()
  expect(held).toBeGreaterThan(0)
  view.rerender(<SidebarRightNotice notice={undefined} />)
  expect(vi.getTimerCount()).toBeLessThan(held)
  view.rerender(<SidebarRightNotice notice={{ serial: 2, text: 'No room' }} />)
  expect(vi.getTimerCount()).toBe(held)
  view.unmount()
  expect(vi.getTimerCount()).toBeLessThan(held)
})
