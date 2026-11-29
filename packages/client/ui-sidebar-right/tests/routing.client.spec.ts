/** Open placement: explicit and origin panes, fixed panes, capacity, and the split fallback. */
import { describe, expect, it } from 'vitest'
import type {
  LayoutNode, LayoutState, NodeId, PaneId, SplitId, TabId, TabRecord,
} from '@deepseek-ai/dsh-client-ui-dockkit/client'
import { SIDEBAR_MAX_DOCKED_PANES, SIDEBAR_PANE_TAB_CAPACITY } from '../src/client/dock-policy.ts'
import { planOpenPlacement, type OpenPlacementRequest } from '../src/client/routing.ts'

const pane = (id: string): PaneId => id as PaneId
const tab = (id: string): TabId => id as TabId

/** One docked pane in a test layout, with the tab ids its strip holds in order. */
interface PaneSpec {
  readonly id: string
  readonly tabs?: readonly string[]
}

/**
 * Build a docked layout: one pane as the root, or a row split over every pane.
 * @param panes - pane ids and their tabs, left to right.
 * @returns the layout; floats stay empty.
 */
function layoutOf(panes: readonly PaneSpec[]): LayoutState {
  const nodes: Record<NodeId, LayoutNode> = {}
  const tabs: Record<TabId, TabRecord> = {}
  for (const spec of panes) {
    const id = pane(spec.id)
    const tabIds = (spec.tabs ?? []).map(tab)
    for (const [index, tabId] of tabIds.entries()) {
      tabs[tabId] = { id: tabId, kind: 'text', contentId: `${spec.id}:${index}`, title: `${spec.id} ${index}` }
    }
    nodes[id] = { kind: 'pane', id, host: 'dock', tabs: tabIds, activeTabId: tabIds[0], rect: undefined }
  }
  const ids = panes.map(spec => pane(spec.id))
  const first = ids[0]
  if (first === undefined) throw new Error('a test layout needs a pane')
  let rootId: NodeId = first
  if (ids.length > 1) {
    const splitId = 'root-split' as SplitId
    nodes[splitId] = { kind: 'split', id: splitId, axis: 'row', children: ids, sizes: ids.map(() => 1 / ids.length) }
    rootId = splitId
  }
  return { nodes, tabs, rootId, floats: [], activePaneId: first, expanded: true, mode: 'push' }
}

/** Tab ids belonging to one pane, numbered from one. */
function tabsOf(paneName: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${paneName}-${index + 1}`)
}

/**
 * Add one empty floating pane on top of the float stack.
 * @param layout - docked layout to extend.
 * @param floatId - the floating pane's id.
 * @returns the layout with the floating pane.
 */
function withFloatPane(layout: LayoutState, floatId: string): LayoutState {
  const id = pane(floatId)
  return {
    ...layout,
    nodes: {
      ...layout.nodes,
      [id]: {
        kind: 'pane', id, host: 'float', tabs: [], activeTabId: undefined,
        rect: { x: 0, y: 0, width: 320, height: 240 },
      },
    },
    floats: [id],
  }
}

interface RequestOptions {
  readonly pinned?: readonly string[]
  readonly explicit?: string
  readonly origin?: string
  readonly sameContent?: readonly string[]
}

/** Build a placement request; tab counts come from the layout's panes. */
function requestOf(layout: LayoutState, options: RequestOptions = {}): OpenPlacementRequest {
  const sameContent = new Set((options.sameContent ?? []).map(pane))
  const explicit = options.explicit
  const origin = options.origin
  return {
    layout,
    pinned: (options.pinned ?? []).map(tab),
    hasSameContent: paneId => sameContent.has(paneId),
    tabCount: (paneId) => {
      const node = layout.nodes[paneId]
      return node?.kind === 'pane' ? node.tabs.length : 0
    },
    ...(explicit === undefined ? {} : { explicitPaneId: pane(explicit) }),
    ...(origin === undefined ? {} : { originPaneId: pane(origin) }),
  }
}

describe('planOpenPlacement', () => {
  it('uses an explicit pane even when it is fixed, full, and another pane shows the content', () => {
    const layout = layoutOf([
      { id: 'left', tabs: tabsOf('left', SIDEBAR_PANE_TAB_CAPACITY) },
      { id: 'right', tabs: ['right-1'] },
    ])
    const placement = planOpenPlacement(requestOf(layout, {
      pinned: ['left-1'],
      explicit: 'left',
      sameContent: ['right'],
    }))
    expect(placement).toEqual({ kind: 'pane', paneId: pane('left') })
  })

  it('leads with a docked origin pane, then follows docked order', () => {
    const layout = layoutOf([
      { id: 'left', tabs: ['left-1'] },
      { id: 'middle', tabs: ['middle-1'] },
      { id: 'right', tabs: ['right-1'] },
    ])
    expect(planOpenPlacement(requestOf(layout, { origin: 'right' })))
      .toEqual({ kind: 'pane', paneId: pane('right') })
    expect(planOpenPlacement(requestOf(layout)))
      .toEqual({ kind: 'pane', paneId: pane('left') })

    const floating = withFloatPane(layout, 'float')
    expect(planOpenPlacement(requestOf(floating, { origin: 'float' })))
      .toEqual({ kind: 'pane', paneId: pane('left') })
  })

  it('skips a fixed pane and takes the next unfixed docked pane', () => {
    const layout = layoutOf([
      { id: 'left', tabs: ['left-1'] },
      { id: 'right', tabs: ['right-1'] },
    ])
    expect(planOpenPlacement(requestOf(layout, { pinned: ['left-1'], origin: 'left' })))
      .toEqual({ kind: 'pane', paneId: pane('right') })
  })

  it('chooses the pane already showing the content, ahead of capacity and fixed panes', () => {
    const full = layoutOf([
      { id: 'left', tabs: tabsOf('left', SIDEBAR_PANE_TAB_CAPACITY) },
      { id: 'right', tabs: tabsOf('right', SIDEBAR_PANE_TAB_CAPACITY) },
    ])
    expect(planOpenPlacement(requestOf(full, { origin: 'left', sameContent: ['right'] })))
      .toEqual({ kind: 'pane', paneId: pane('right') })

    const mixed = layoutOf([
      { id: 'left', tabs: ['left-1'] },
      { id: 'right', tabs: ['right-1'] },
    ])
    expect(planOpenPlacement(requestOf(mixed, { pinned: ['left-1'], origin: 'left', sameContent: ['left'] })))
      .toEqual({ kind: 'pane', paneId: pane('right') })
  })

  it('seats below the tab capacity and spills a full pane into the next one', () => {
    const below = layoutOf([{ id: 'only', tabs: tabsOf('only', SIDEBAR_PANE_TAB_CAPACITY - 1) }])
    expect(planOpenPlacement(requestOf(below)))
      .toEqual({ kind: 'pane', paneId: pane('only') })

    const full = layoutOf([
      { id: 'left', tabs: tabsOf('left', SIDEBAR_PANE_TAB_CAPACITY) },
      { id: 'right', tabs: tabsOf('right', SIDEBAR_PANE_TAB_CAPACITY - 1) },
    ])
    expect(planOpenPlacement(requestOf(full)))
      .toEqual({ kind: 'pane', paneId: pane('right') })
  })

  it('splits a filled pane while the column has room, preferring the origin', () => {
    const layout = layoutOf([
      { id: 'left', tabs: tabsOf('left', SIDEBAR_PANE_TAB_CAPACITY) },
      { id: 'right', tabs: tabsOf('right', SIDEBAR_PANE_TAB_CAPACITY) },
    ])
    expect(planOpenPlacement(requestOf(layout, { origin: 'right' })))
      .toEqual({ kind: 'split', paneId: pane('right') })
    expect(planOpenPlacement(requestOf(layout)))
      .toEqual({ kind: 'split', paneId: pane('left') })
  })

  it('rejects when every docked pane is full and the column has no room', () => {
    const layout = layoutOf(Array.from({ length: SIDEBAR_MAX_DOCKED_PANES }, (_, index) => ({
      id: `pane-${index + 1}`,
      tabs: tabsOf(`pane-${index + 1}`, SIDEBAR_PANE_TAB_CAPACITY),
    })))
    expect(planOpenPlacement(requestOf(layout, { origin: 'pane-2' })))
      .toEqual({ kind: 'reject' })
  })

  it('never splits a fixed pane and rejects when every pane is fixed', () => {
    const allFixed = layoutOf([
      { id: 'left', tabs: ['left-1'] },
      { id: 'right', tabs: ['right-1'] },
    ])
    expect(planOpenPlacement(requestOf(allFixed, {
      pinned: ['left-1', 'right-1'],
      origin: 'left',
    }))).toEqual({ kind: 'reject' })

    const oneFixed = layoutOf([
      { id: 'left', tabs: ['left-1'] },
      { id: 'right', tabs: tabsOf('right', SIDEBAR_PANE_TAB_CAPACITY) },
    ])
    expect(planOpenPlacement(requestOf(oneFixed, { pinned: ['left-1'], origin: 'left' })))
      .toEqual({ kind: 'split', paneId: pane('right') })
  })
})
