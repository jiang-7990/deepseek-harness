/**
 * Placement in the open path: the controller's own opens go through the plan.
 *
 * Every case drives a real registry, controller, and adopted store, because the
 * decision only means something as the store intent it produces: a reveal, a
 * pane taking the tab, a split whose new pane holds the content alone, or a
 * rejection that records nothing at all.
 */
import { describe, expect, it } from 'vitest'
import type { PaneId } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import { dockPaneIds, findTabPane, getPane } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import { SIDEBAR_MAX_DOCKED_PANES, SIDEBAR_PANE_TAB_CAPACITY } from '../src/client/dock-policy.ts'
import { controllerHarness as harness, SESSION } from './controller-harness.client.ts'

const file = (name: string): string => `dsh-resource://file/session/s-test/${name}`
const NOTICE = 'No room in the Sidebar; close a page first'

/** A published Session whose column is expanded and whose root pane is seeded. */
function expanded() {
  const h = harness()
  h.expand()
  h.publish()
  return h
}

/** Fill one pane to the tab capacity through explicit opens, which bypass placement. */
function fill(h: ReturnType<typeof harness>, paneId: PaneId): void {
  for (let count = getPane(h.layout(), paneId).tabs.length; count < SIDEBAR_PANE_TAB_CAPACITY; count += 1) {
    h.controller.openResource(file(`fill-${paneId}-${String(count)}.txt`), { paneId })
  }
}

/** A published Session whose three docked panes are all at the tab capacity. */
function full() {
  const h = expanded()
  h.controller.applyPreset('three')
  const panes = dockPaneIds(h.layout())
  for (const paneId of panes) fill(h, paneId)
  return { ...h, panes }
}

describe('planned opens — the pane a tab started in', () => {
  it('lands an open from a tab in that tab\'s pane, ahead of the active pane', () => {
    const h = expanded()
    const left = dockPaneIds(h.layout())[0]!
    const right = h.controller.split(left)!
    h.controller.openResource(file('source.txt'), { paneId: right })
    const source = h.tabOf('source.txt')
    // The active pane is the other one, so only the tab's own pane can win.
    h.controller.focus(getPane(h.layout(), left).tabs[0]!)
    h.controller.tabDomain.occurrence(SESSION, { id: source }).tabActions.openResource(file('next.txt'))
    expect(findTabPane(h.layout(), h.tabOf('next.txt')).id).toBe(right)
  })

  it('leads an open from outside the column with the active docked pane', () => {
    const h = expanded()
    const left = dockPaneIds(h.layout())[0]!
    const right = h.controller.split(left)!
    // The split focused its new pane; a plain open follows the user there.
    expect(h.layout().activePaneId).toBe(right)
    h.controller.openResource(file('a.txt'))
    expect(findTabPane(h.layout(), h.tabOf('a.txt')).id).toBe(right)
  })

  it('skips a pane holding a pinned tab, from an outside open and from that tab\'s own action', () => {
    const h = expanded()
    h.controller.openResource(file('fixed.txt'))
    const fixed = h.tabOf('fixed.txt')
    h.controller.pinIn(SESSION, fixed)
    const left = findTabPane(h.layout(), fixed).id
    const right = h.controller.split(left)!
    h.controller.focus(fixed)
    h.controller.openResource(file('a.txt'))
    expect(findTabPane(h.layout(), h.tabOf('a.txt')).id).toBe(right)
    h.controller.tabDomain.occurrence(SESSION, { id: fixed }).tabActions.openResource(file('b.txt'))
    expect(findTabPane(h.layout(), h.tabOf('b.txt')).id).toBe(right)
  })
})

describe('planned opens — same content', () => {
  it('reveals content the chosen pane already shows instead of opening a copy', () => {
    const h = expanded()
    h.controller.openResource(file('a.txt'))
    const a = h.tabOf('a.txt')
    h.controller.openResource(file('a.txt'))
    expect(Object.values(h.layout().tabs).filter(tab => tab.title === 'a.txt')).toHaveLength(1)
    expect(getPane(h.layout(), h.layout().activePaneId).activeTabId).toBe(a)

    // A reveal in another pane wins over seating the copy in the active pane.
    const left = dockPaneIds(h.layout())[0]!
    const right = h.controller.split(left)!
    h.controller.openResource(file('b.txt'), { paneId: right })
    h.controller.focus(getPane(h.layout(), left).tabs[0]!)
    h.controller.openResource(file('b.txt'))
    expect(findTabPane(h.layout(), h.tabOf('b.txt')).id).toBe(right)
    expect(Object.values(h.layout().tabs).filter(tab => tab.title === 'b.txt')).toHaveLength(1)

    // A page counts as the same content too: its pane is chosen and revealed.
    h.tabs.register({ id: 'test/files', kind: 'files', title: () => 'files' })
    h.controller.openTab('files', { paneId: right })
    const files = h.tabOf('files')
    h.controller.focus(getPane(h.layout(), left).tabs[0]!)
    h.controller.openTab('files')
    expect(Object.values(h.layout().tabs).filter(tab => tab.kind === 'files')).toHaveLength(1)
    expect(getPane(h.layout(), right).activeTabId).toBe(files)
  })

  it('opens a second resource copy when the caller permits duplicates', () => {
    const h = expanded()
    h.controller.openResource(file('a.txt'))
    h.controller.openResource(file('a.txt'), { revealIfOpened: false })
    expect(Object.values(h.layout().tabs).filter(tab => tab.title === 'a.txt')).toHaveLength(2)
  })
})

describe('planned opens — capacity and rejection', () => {
  it('splits a full pane and seats the new content alone there, as one history entry', () => {
    const h = expanded()
    const pane = dockPaneIds(h.layout())[0]!
    fill(h, pane)
    expect(getPane(h.layout(), pane).tabs).toHaveLength(SIDEBAR_PANE_TAB_CAPACITY)
    const before = h.entries()
    h.controller.openResource(file('spill.txt'))
    const landed = findTabPane(h.layout(), h.tabOf('spill.txt'))
    expect(dockPaneIds(h.layout())).toHaveLength(2)
    expect(landed.id).not.toBe(pane)
    expect(landed.tabs).toEqual([h.tabOf('spill.txt')])
    expect(h.entries()).toBe(before + 1)
  })

  it('rejects a full three-pane column, recording nothing and reporting the notice', () => {
    const h = full()
    expect(h.panes).toHaveLength(SIDEBAR_MAX_DOCKED_PANES)
    const before = h.entries()
    const layout = h.layout()
    const notices = h.controller.noticeOf(SESSION)
    h.controller.openResource(file('nowhere.txt'))
    expect(h.layout()).toBe(layout)
    expect(h.entries()).toBe(before)
    expect(h.titles()).not.toContain('nowhere.txt')
    expect(notices.getSnapshot()).toEqual({ serial: 1, text: NOTICE })
    // A repeat replays the same copy under a new serial.
    h.controller.openResource(file('nowhere.txt'))
    expect(notices.getSnapshot()).toEqual({ serial: 2, text: NOTICE })
    // A tab's own action is refused the same way.
    const from = h.panes[0]!
    const tabId = getPane(h.layout(), from).tabs[0]!
    h.controller.tabDomain.occurrence(SESSION, { id: tabId }).tabActions.openResource(file('another.txt'))
    expect(notices.getSnapshot()?.serial).toBe(3)
    expect(h.entries()).toBe(before)
    // Forgetting the Session releases its notice source.
    h.forget(SESSION)
    expect(h.controller.noticeOf(SESSION).getSnapshot()).toBeUndefined()
  })

  it('keeps an explicit pane, a replacement, and an explicit host out of the plan when the column is full', () => {
    const h = full()
    const notices = h.controller.noticeOf(SESSION)
    const [first, second] = h.panes
    if (first === undefined || second === undefined) throw new Error('expected three panes')
    h.controller.openResource(file('explicit.txt'), { paneId: first })
    expect(getPane(h.layout(), first).tabs).toContain(h.tabOf('explicit.txt'))
    expect(notices.getSnapshot()).toBeUndefined()
    h.controller.openResource(file('floating.txt'), { destination: 'float' })
    expect(findTabPane(h.layout(), h.tabOf('floating.txt')).host).toBe('float')
    expect(notices.getSnapshot()).toBeUndefined()
    const replaced = getPane(h.layout(), second).tabs[0]!
    h.controller.openResource(file('replacement.txt'), { replaceTab: replaced })
    expect(h.layout().tabs[replaced]).toBeUndefined()
    expect(h.tabOf('replacement.txt')).toBeDefined()
    expect(notices.getSnapshot()).toBeUndefined()
  })
})
