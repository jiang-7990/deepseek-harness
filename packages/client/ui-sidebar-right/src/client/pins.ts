/**
 * The global pinned-tab record.
 *
 * Pins outlive every Session: one record in local storage lists the tabs a user
 * wants in the right Sidebar whatever conversation is on screen, and the side of
 * the conversation that column docks on. The record is validated on every read,
 * so a damaged value is ignored rather than seeded back into the panel state,
 * and every change bumps a revision other windows can read.
 */
import { z } from 'zod'
import type { RightbarSide } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { TabRecord } from '@deepseek-ai/dsh-client-ui-dockkit/client'

/** Storage key of the global record. */
export const PINNED_TABS_KEY = 'dsh.layout.pinned.v1'

/** How many tabs one record may hold, matching the docked grid's nine cells. */
export const MAX_PINNED_TABS = 9

const pinnedTab = z.object({
  kind: z.string().min(1),
  contentId: z.string().min(1),
  title: z.string(),
})

const record = z.object({
  version: z.literal(1),
  revision: z.int().nonnegative(),
  // Absent on records written before the column could dock on the left; those
  // keep their meaning as a right-docked column.
  side: z.enum(['left', 'right']).optional(),
  tabs: z.array(pinnedTab).max(MAX_PINNED_TABS),
})

/** One tab identity the record keeps. */
export type PinnedTab = z.infer<typeof pinnedTab>

/** Validated contents of the global record. */
export interface PinnedSnapshot {
  /** Monotonic write counter, for cross-window comparisons. */
  readonly revision: number
  /** Side of the conversation the docked column sits on; read as `right` when the record predates the field. */
  readonly side: RightbarSide
  /** Pinned tabs in the order they were pinned. */
  readonly tabs: readonly PinnedTab[]
}

/** The empty record a missing or damaged key resolves to. */
function emptyPinned(): PinnedSnapshot {
  return { revision: 0, side: 'right', tabs: [] }
}

/**
 * Read the global pinned record into a validated snapshot.
 *
 * A missing key, unreadable storage, invalid JSON, and a record from another
 * version all resolve to the empty snapshot: pinning is an addition to the
 * Session layout, so it never blocks the Sidebar from opening.
 * @param storage - storage to read; absent keeps the record in memory only.
 * @returns the validated snapshot.
 */
export function readPinned(storage: Storage | undefined): PinnedSnapshot {
  if (storage === undefined) return emptyPinned()
  let raw: string | null
  try {
    raw = storage.getItem(PINNED_TABS_KEY)
  } catch (_storageUnavailable) {
    return emptyPinned()
  }
  if (raw === null) return emptyPinned()
  try {
    const parsed = record.parse(JSON.parse(raw))
    return { revision: parsed.revision, side: parsed.side ?? 'right', tabs: parsed.tabs }
  } catch (_invalidRecord) {
    return emptyPinned()
  }
}

/**
 * Whether a tab is already in a snapshot.
 * @param snapshot - the record to inspect.
 * @param tab - the tab identity to look for.
 * @returns whether the same kind and content are pinned.
 */
export function holdsPinned(snapshot: PinnedSnapshot, tab: Pick<TabRecord, 'kind' | 'contentId'>): boolean {
  return snapshot.tabs.some(entry => entry.kind === tab.kind && entry.contentId === tab.contentId)
}

/**
 * The record with one tab appended.
 * @param snapshot - the record to extend.
 * @param tab - the tab to pin.
 * @returns the new record, or undefined when the tab is already pinned or the record is full.
 */
export function withPinned(snapshot: PinnedSnapshot, tab: PinnedTab): PinnedSnapshot | undefined {
  if (holdsPinned(snapshot, tab) || snapshot.tabs.length >= MAX_PINNED_TABS) return undefined
  return { revision: snapshot.revision + 1, side: snapshot.side, tabs: [...snapshot.tabs, tab] }
}

/**
 * The record with one tab removed.
 * @param snapshot - the record to shrink.
 * @param tab - the tab to unpin.
 * @returns the new record, or undefined when the tab is not pinned.
 */
export function withoutPinned(snapshot: PinnedSnapshot, tab: Pick<TabRecord, 'kind' | 'contentId'>): PinnedSnapshot | undefined {
  if (!holdsPinned(snapshot, tab)) return undefined
  return {
    revision: snapshot.revision + 1,
    side: snapshot.side,
    tabs: snapshot.tabs.filter(entry => entry.kind !== tab.kind || entry.contentId !== tab.contentId),
  }
}

/**
 * The record with every tab released.
 * @param snapshot - the record to clear.
 * @returns the cleared record, or undefined when it was already empty.
 */
export function clearedPinned(snapshot: PinnedSnapshot): PinnedSnapshot | undefined {
  return snapshot.tabs.length === 0 ? undefined : { revision: snapshot.revision + 1, side: snapshot.side, tabs: [] }
}

/**
 * The record docked on one side, keeping its tabs.
 * @param snapshot - the record to re-side.
 * @param side - the side of the conversation the column should dock on.
 * @returns the new record, or the same record when it already names that side.
 */
export function withPinnedSide(snapshot: PinnedSnapshot, side: RightbarSide): PinnedSnapshot {
  return snapshot.side === side ? snapshot : { revision: snapshot.revision + 1, side, tabs: snapshot.tabs }
}

/**
 * Write a snapshot back, ignoring storage failures.
 * @param storage - storage to write; absent keeps the record in memory only.
 * @param snapshot - the record to persist.
 * @returns whether the bytes were stored.
 */
export function writePinned(storage: Storage | undefined, snapshot: PinnedSnapshot): boolean {
  if (storage === undefined) return false
  try {
    storage.setItem(PINNED_TABS_KEY, JSON.stringify({ version: 1, ...snapshot }))
    return true
  } catch (_storageUnavailable) {
    return false
  }
}
