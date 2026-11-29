/** The global pinned record: validated reads, additive writes, and a bounded list. */
import { expect, it } from 'vitest'
import {
  MAX_PINNED_TABS, PINNED_TABS_KEY, clearedPinned, holdsPinned, readPinned, withPinned, withPinnedSide,
  withoutPinned, writePinned, type PinnedSnapshot, type PinnedTab,
} from '../src/client/pins.ts'

/** A storage double backed by a map. */
function memory(): Storage {
  const entries = new Map<string, string>()
  return {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value) },
    removeItem: (key) => { entries.delete(key) },
    clear: () => { entries.clear() },
    key: index => [...entries.keys()][index] ?? null,
    get length() { return entries.size },
  }
}

const tab = (index: number): PinnedTab => ({ kind: 'text', contentId: `dsh-resource://file/session/s/${index}`, title: `File ${index}` })

it('reads absence, unreadable storage and damaged records as the empty snapshot', () => {
  expect(readPinned(undefined)).toEqual({ revision: 0, side: 'right', tabs: [] })
  const storage = memory()
  expect(readPinned(storage)).toEqual({ revision: 0, side: 'right', tabs: [] })
  storage.setItem(PINNED_TABS_KEY, 'not json')
  expect(readPinned(storage)).toEqual({ revision: 0, side: 'right', tabs: [] })
  storage.setItem(PINNED_TABS_KEY, JSON.stringify({ version: 2, revision: 1, tabs: [] }))
  expect(readPinned(storage)).toEqual({ revision: 0, side: 'right', tabs: [] })
  storage.setItem(PINNED_TABS_KEY, JSON.stringify({ version: 1, revision: -1, tabs: [] }))
  expect(readPinned(storage)).toEqual({ revision: 0, side: 'right', tabs: [] })
  storage.setItem(PINNED_TABS_KEY, JSON.stringify({ version: 1, revision: 1, tabs: Array.from({ length: MAX_PINNED_TABS + 1 }, (_, index) => tab(index)) }))
  expect(readPinned(storage)).toEqual({ revision: 0, side: 'right', tabs: [] })
  const blocked = { ...memory(), getItem: () => { throw new Error('Storage blocked') } }
  expect(readPinned(blocked)).toEqual({ revision: 0, side: 'right', tabs: [] })
})

it('round-trips a written snapshot and ignores a failed write', () => {
  const storage = memory()
  const snapshot: PinnedSnapshot = { revision: 2, side: 'right', tabs: [tab(1)] }
  expect(writePinned(storage, snapshot)).toBe(true)
  expect(readPinned(storage)).toEqual(snapshot)
  expect(writePinned(undefined, snapshot)).toBe(false)
  const blocked = { ...memory(), setItem: () => { throw new Error('Storage blocked') } }
  expect(writePinned(blocked, snapshot)).toBe(false)
})

it('reads a record without a side as a right-docked column and keeps a recorded one', () => {
  const storage = memory()
  storage.setItem(PINNED_TABS_KEY, JSON.stringify({ version: 1, revision: 5, tabs: [tab(1)] }))
  expect(readPinned(storage)).toEqual({ revision: 5, side: 'right', tabs: [tab(1)] })
  storage.setItem(PINNED_TABS_KEY, JSON.stringify({ version: 1, revision: 6, side: 'left', tabs: [tab(1)] }))
  expect(readPinned(storage)).toEqual({ revision: 6, side: 'left', tabs: [tab(1)] })
})

it('writes the side with every record it stores', () => {
  const storage = memory()
  expect(writePinned(storage, { revision: 0, side: 'left', tabs: [] })).toBe(true)
  expect(JSON.parse(storage.getItem(PINNED_TABS_KEY)!)).toEqual({ version: 1, revision: 0, side: 'left', tabs: [] })
})

it('re-sides a record without touching its tabs, and keeps the record when the side is unchanged', () => {
  const snapshot: PinnedSnapshot = { revision: 2, side: 'right', tabs: [tab(1)] }
  const moved = withPinnedSide(snapshot, 'left')
  expect(moved).toEqual({ revision: 3, side: 'left', tabs: [tab(1)] })
  expect(withPinnedSide(moved, 'left')).toBe(moved)
})

it('matches tabs by kind and content, not by title', () => {
  const snapshot: PinnedSnapshot = { revision: 1, side: 'right', tabs: [tab(1)] }
  expect(holdsPinned(snapshot, { kind: 'text', contentId: 'dsh-resource://file/session/s/1' })).toBe(true)
  expect(holdsPinned(snapshot, { kind: 'text', contentId: 'dsh-resource://file/session/s/2' })).toBe(false)
  expect(holdsPinned(snapshot, { kind: 'terminal', contentId: 'dsh-resource://file/session/s/1' })).toBe(false)
})

it('appends once, refuses duplicates, and stops at the record bound', () => {
  let snapshot: PinnedSnapshot = { revision: 0, side: 'right', tabs: [] }
  for (let index = 0; index < MAX_PINNED_TABS; index += 1) {
    const next = withPinned(snapshot, tab(index))
    expect(next).toBeDefined()
    snapshot = next!
  }
  expect(snapshot.revision).toBe(MAX_PINNED_TABS)
  expect(withPinned(snapshot, tab(0))).toBeUndefined()
  expect(withPinned(snapshot, tab(MAX_PINNED_TABS))).toBeUndefined()
})

it('removes one matching tab, and only one that is pinned', () => {
  const snapshot: PinnedSnapshot = { revision: 1, side: 'right', tabs: [tab(1), tab(2)] }
  const next = withoutPinned(snapshot, { kind: 'text', contentId: 'dsh-resource://file/session/s/1' })
  expect(next?.revision).toBe(2)
  expect(next?.tabs).toEqual([tab(2)])
  expect(withoutPinned(snapshot, { kind: 'text', contentId: 'missing' })).toBeUndefined()
})

it('clears a populated record and reports an already-empty one', () => {
  const cleared = clearedPinned({ revision: 3, side: 'left', tabs: [tab(1)] })
  expect(cleared).toEqual({ revision: 4, side: 'left', tabs: [] })
  expect(clearedPinned({ revision: 4, side: 'right', tabs: [] })).toBeUndefined()
})
