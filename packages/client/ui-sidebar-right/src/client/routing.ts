/**
 * Open placement: where new content lands, decided before anything commits.
 *
 * The decision is a pure function over the committed layout, the Session's
 * pinned-tab mirror, and two per-pane queries. It reads no DOM, store, or
 * controller, so the caller can plan an open and only then record it.
 */
import type { LayoutState, PaneId, TabId } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import { dockPaneIds, getPane } from '@deepseek-ai/dsh-client-ui-dockkit/client'
import { SIDEBAR_MAX_DOCKED_PANES, SIDEBAR_PANE_TAB_CAPACITY } from './dock-policy.ts'

/** Everything one open decision reads. */
export interface OpenPlacementRequest {
  /** Layout before the open commits. */
  readonly layout: LayoutState
  /**
   * This Session's pinned tab ids. A pane holding one is fixed: it takes no new
   * content and is never split, so the user's pinned tab stays where they put it.
   */
  readonly pinned: readonly TabId[]
  /** Whether a pane already shows the same content, whose pane is chosen for a reveal. */
  readonly hasSameContent: (paneId: PaneId) => boolean
  /** Pane the caller named; it wins even when fixed or full. */
  readonly explicitPaneId?: PaneId
  /** Pane whose tab action started the open; it leads the candidate order when docked. */
  readonly originPaneId?: PaneId
  /** Current tab count of a pane, compared against {@link SIDEBAR_PANE_TAB_CAPACITY}. */
  readonly tabCount: (paneId: PaneId) => number
}

/** Where an open lands: a pane to use, a pane to split, or no room. */
export type OpenPlacement =
  /** A docked pane that takes the tab, or already shows the content for the caller to reveal. */
  | { readonly kind: 'pane'; readonly paneId: PaneId }
  /** The pane to split so the new content receives a pane of its own. */
  | { readonly kind: 'split'; readonly paneId: PaneId }
  /** No pane can take the content and the column may not split. */
  | { readonly kind: 'reject' }

/**
 * Whether a pane is fixed by holding a pinned tab.
 * @param layout - current layout.
 * @param paneId - the pane to test.
 * @param pinned - this Session's pinned tab ids.
 * @returns true when one of the pane's tabs is pinned.
 */
function holdsPinnedTab(layout: LayoutState, paneId: PaneId, pinned: readonly TabId[]): boolean {
  return getPane(layout, paneId).tabs.some(tabId => pinned.includes(tabId))
}

/**
 * Plan where an open puts new content. The rules apply in this order:
 *
 * 1. An explicit pane wins, even when it is fixed or full.
 * 2. Otherwise the origin pane comes first when it is docked, followed by the
 *    other docked panes in visual order.
 * 3. Fixed panes are skipped: a pane holding a pinned tab never takes new
 *    content.
 * 4. The first remaining candidate already showing the same content is chosen
 *    so the caller reveals its tab instead of adding a copy.
 * 5. Otherwise the first candidate below {@link SIDEBAR_PANE_TAB_CAPACITY}
 *    takes the tab.
 * 6. When every candidate is full and the column holds fewer than
 *    {@link SIDEBAR_MAX_DOCKED_PANES} docked panes, the first unfixed candidate
 *    with at least one tab is split; the origin pane leads that order too.
 * 7. Otherwise the open is rejected.
 * @param request - the layout, pinned mirror, per-pane queries, and named panes.
 * @returns the pane that takes the tab, the pane to split, or a rejection.
 */
export function planOpenPlacement(request: OpenPlacementRequest): OpenPlacement {
  const explicit = request.explicitPaneId
  if (explicit !== undefined) return { kind: 'pane', paneId: explicit }

  const docked = dockPaneIds(request.layout)
  const origin = request.originPaneId
  const candidates = origin !== undefined && docked.includes(origin)
    ? [origin, ...docked.filter(paneId => paneId !== origin)]
    : docked
  const open = candidates.filter(paneId => !holdsPinnedTab(request.layout, paneId, request.pinned))

  const revealed = open.find(paneId => request.hasSameContent(paneId))
  if (revealed !== undefined) return { kind: 'pane', paneId: revealed }

  const seated = open.find(paneId => request.tabCount(paneId) < SIDEBAR_PANE_TAB_CAPACITY)
  if (seated !== undefined) return { kind: 'pane', paneId: seated }

  if (docked.length < SIDEBAR_MAX_DOCKED_PANES) {
    const target = open.find(paneId => request.tabCount(paneId) > 0)
    if (target !== undefined) return { kind: 'split', paneId: target }
  }
  return { kind: 'reject' }
}
