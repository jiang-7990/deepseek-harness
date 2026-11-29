/** Stable tab siblings in one horizontal Grid, including viewport-positioned floats. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { RefObject, ReactNode } from 'react'
import clsx from 'clsx'
import type { DockIntents } from '../contract/adapter.ts'
import type { LayoutState, NodeId, PaneId, PaneNode, SplitId, TabId, TabRecord } from '../contract/types.ts'
import { findTabPane, floatRect, getNode, getPane } from '../engine/tree.ts'
import type { SizePreview } from './PaneTree.tsx'
import type { PaneCallbacks } from './render.ts'
import { FloatHeader, floatStyle, useFloatGestures } from './FloatLayer.tsx'
import { TabBody } from './TabBody.tsx'
import { PaneDropHints, TabPanel, TabStrip } from './TabPanel.tsx'
import css from './dockkit.module.css'

/** Host policy for lazily retaining a tab body without reparenting it. */
export interface TabRetention {
  /** Whether a visited body survives hiding; omitted means visibility-mounted. */
  readonly keepMounted?: (tab: TabRecord) => boolean
  /** Whether this layout's Session is on screen; defaults to true. */
  readonly active?: boolean
}

interface LayoutProps extends TabRetention {
  readonly state: LayoutState
  readonly callbacks: PaneCallbacks
  readonly preview: SizePreview | undefined
  readonly intents: DockIntents
}

interface TabHostProps extends LayoutProps {
  readonly tab: TabRecord
  readonly pane: PaneNode
  readonly column: number
  readonly floats: ReturnType<typeof useFloatGestures>
  readonly focusRequest: RefObject<{ readonly tabId: TabId; readonly origin: Element | null } | undefined>
  /** Chip-box offsets by pane, read and recorded by each selected tab's strip. */
  readonly offsets: Map<PaneId, number>
}

/** A tab's ancestors stay identical across selection, pane moves and floating. */
function TabHost({ state, callbacks, intents, tab, pane, column, floats, focusRequest, offsets, keepMounted,
  active = true }: TabHostProps): ReactNode {
  const floating = pane.host === 'float'
  const selected = floating || pane.activeTabId === tab.id
  const visible = active && selected && (floating || state.expanded)
  const retained = keepMounted?.(tab) ?? false
  const [visited, setVisited] = useState(visible)
  if (visible && !visited) setVisited(true)
  const host = useRef<HTMLElement | null>(null)
  const body = useRef<HTMLDivElement | null>(null)
  useLayoutEffect(() => {
    // Both refs target unconditional descendants attached before these effects.
    const section = host.current as HTMLElement
    section.inert = !visible
    const focused = document.activeElement
    if (!visible && focused instanceof HTMLElement && section.contains(focused)) focused.blur()
    const request = focusRequest.current
    if (!visible || request?.tabId !== tab.id) return
    focusRequest.current = undefined
    // Preserve deliberate focus taken by another control or the newly shown body.
    if (focused !== null && focused !== document.body && focused !== document.documentElement && focused !== request.origin) return
    const strip = section.querySelector('[data-dockkit-strip]')
    const chip = [...strip?.querySelectorAll<HTMLElement>('[data-dockkit-tab]') ?? []]
      .find(element => element.dataset.dockkitTab === tab.id)
    chip?.focus({ preventScroll: true })
  }, [visible, tab.id, focusRequest])
  // Electron emits a non-bubbling focus event on the webview element.
  useEffect(() => {
    const element = body.current as HTMLDivElement
    const focus = (): void => {
      if (!visible) return
      if (floating) floats.raise(pane.id)
      else if (state.activePaneId !== pane.id) callbacks.onFocusPane(pane.id)
    }
    element.addEventListener('focus', focus, true)
    return () => { element.removeEventListener('focus', focus, true) }
  }, [visible, floating, floats, pane.id, state.activePaneId, callbacks])
  const lifted = floating && floats.preview?.paneId === pane.id ? floats.preview.rect : undefined
  const rect = floating ? floats.rectOf(pane.id, floatRect(pane)) : undefined
  const depth = lifted === undefined ? state.floats.indexOf(pane.id) + 1 : state.floats.length + 1
  return (
    <div className={clsx(css.tabCell, floating && css.floatingCell)} hidden={!selected}
      data-dockkit-host={floating ? 'float' : 'dock'} data-dockkit-column={floating ? undefined : column}
      style={{ gridColumn: floating ? 1 : column * 2 + 1, gridRow: 1, order: floating ? depth : 0 }}>
      <section ref={host} tabIndex={-1} className={clsx(css.tabHost, floating ? css.float : css.pane)}
        aria-hidden={!visible || undefined}
        data-dockkit-content={tab.id}
        data-dockkit-pane={!floating && selected ? pane.id : undefined}
        data-dockkit-pane-active={!floating && state.activePaneId === pane.id || undefined}
        data-dockkit-float={floating ? pane.id : undefined}
        data-dockkit-float-active={floating && state.activePaneId === pane.id || undefined}
        data-dockkit-column={!floating ? column : undefined}
        style={rect === undefined ? undefined : floatStyle(rect, lifted !== undefined)}
        onPointerDown={() => { if (floating) floats.raise(pane.id) }}
        onClick={() => { if (!floating && state.activePaneId !== pane.id) callbacks.onFocusPane(pane.id) }}>
        <div className={css.tabHostHeader}>
          {selected && (floating
            ? <FloatHeader paneId={pane.id} tab={tab} labels={callbacks.labels} intents={intents}
              renderTabTitle={callbacks.renderTabTitle} canCloseTab={callbacks.canCloseTab} drag={floats.drag} />
            : <TabStrip state={state} pane={pane} callbacks={callbacks} offsets={offsets} />)}
        </div>
        <div ref={body} className={clsx(css.tabHostBody, floating ? css.floatBody : css.paneBody)}
          data-dockkit-pane-body={floating ? undefined : ''}>
          {visited && (retained || (active && selected)) ? <TabBody tab={tab} renderTab={callbacks.renderTab} /> : null}
          {!floating && <PaneDropHints pane={pane} callbacks={callbacks} />}
        </div>
        {floating && <div className={css.floatResize} data-dockkit-float-resize={pane.id}
          onPointerDown={(event) => { floats.drag('resize', pane.id, event) }} />}
      </section>
    </div>
  )
}

/** One docked pane's track in the horizontal grid. */
interface DockedLeaf {
  readonly paneId: PaneId
  /** Track start as a fraction of the docked width. */
  readonly start: number
  /** Track width as a fraction of the docked width. */
  readonly size: number
}

/** The divider between two adjacent leaves, and the split whose sizes it edits. */
interface DockedDivider {
  readonly splitId: SplitId
  /** Child boundary inside that split, which the resize gesture addresses. */
  readonly index: number
  /** Divider track ordinal across the whole docked grid. */
  readonly column: number
}

/** The docked tree flattened into horizontal tracks and the dividers between them. */
interface DockedGrid {
  readonly leaves: readonly DockedLeaf[]
  readonly dividers: readonly DockedDivider[]
}

/**
 * Flatten the docked tree into the horizontal tracks the grid draws.
 *
 * Every split in the docked tree is horizontal, so a nested tree still reads as
 * one row of tracks: each child's fractions are scaled by its parent's. A
 * divider belongs to the split it resizes, so a nested split keeps its own
 * gesture even though its track is positioned by the flattened order.
 * @param state - committed layout.
 * @param preview - in-flight divider sizes, applied to the split being dragged.
 * @returns leaves in visual order and the dividers between them.
 */
function dockedGrid(state: LayoutState, preview: SizePreview | undefined): DockedGrid {
  const leaves: DockedLeaf[] = []
  const dividers: DockedDivider[] = []
  const walk = (id: NodeId, start: number, span: number): void => {
    const node = getNode(state, id)
    if (node.kind === 'pane') {
      leaves.push({ paneId: node.id, start, size: span })
      return
    }
    if (node.axis !== 'row') throw new Error('DockLayout requires horizontal docked splits')
    const sizes = preview?.splitId === node.id ? preview.sizes : node.sizes
    let offset = 0
    node.children.forEach((child, index) => {
      if (index > 0) {
        dividers.push({ splitId: node.id, index: index - 1, column: dividers.length })
      }
      const size = sizes[index]!
      walk(child, start + offset, span * size)
      offset += size
    })
  }
  walk(state.rootId, 0, 1)
  return { leaves, dividers }
}

/**
 * Every docked pane in one horizontal Grid; CSS resolves content sizes from track fractions.
 * @param props - committed layout, gesture preview and body retention policy.
 * @returns stable tab containers, including floating tabs.
 */
export function TabLayout(props: LayoutProps): ReactNode {
  const { state, callbacks, preview } = props
  const focusRequest = useRef<{ readonly tabId: TabId; readonly origin: Element | null }>(undefined)
  // Each pane's strip remounts under the newly selected tab's host.
  const [offsets] = useState(() => new Map<PaneId, number>())
  const tabCallbacks: PaneCallbacks = {
    ...callbacks,
    onFocusTab: (tabId) => {
      // Only changing the selected body replaces its strip; pane-only focus does not.
      focusRequest.current = findTabPane(state, tabId).activeTabId === tabId
        ? undefined : { tabId, origin: document.activeElement }
      callbacks.onFocusTab(tabId)
    },
  }
  const root = getNode(state, state.rootId)
  const { leaves, dividers } = dockedGrid(state, preview)
  const panes = leaves.map(leaf => getPane(state, leaf.paneId))
  const floats = useFloatGestures(state, props.intents)
  const columns = leaves.map(leaf => `minmax(0, ${leaf.size}fr)`).join(' 0px ')
  return (
    <div className={css.tabLayout} data-dockkit-split={root.kind === 'split' ? root.id : undefined}
      style={{ gridTemplateColumns: columns }}>
      {/* Logical order changes must not make React move a connected webview's ancestor. */}
      {Object.values(state.tabs).sort((a, b) => a.id.localeCompare(b.id)).map((tab) => {
        const pane = findTabPane(state, tab.id)
        return <TabHost key={tab.id} {...props} callbacks={tabCallbacks} tab={tab} pane={pane}
          column={panes.findIndex(candidate => candidate.id === pane.id)} floats={floats} focusRequest={focusRequest} offsets={offsets} />
      })}
      {panes.filter(pane => pane.tabs.length === 0).map(pane => (
        <div key={pane.id} className={css.emptyTabHost} data-dockkit-empty style={{ gridColumn: panes.indexOf(pane) * 2 + 1, gridRow: 1 }}>
          <TabPanel state={state} pane={pane} callbacks={callbacks} />
        </div>
      ))}
      {dividers.map(divider => (
        <div key={`${divider.splitId}:${divider.index}`} className={clsx(css.divider, css.tabLayoutDivider)}
          data-dockkit-divider={`${divider.splitId}:${divider.index}`} style={{ gridColumn: divider.column * 2 + 2, gridRow: 1 }}
          onPointerDown={(event) => { callbacks.onDividerPressed(divider.splitId, divider.index, event) }} />
      ))}
    </div>
  )
}
