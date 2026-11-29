/**
 * How many docked panes one Session's right Sidebar may hold.
 *
 * The kit's engine allows `MAX_DOCK_PANES`; this column keeps a narrower
 * ceiling so every pane stays wide enough to read and so the persisted,
 * horizontally split layout widens by one documented step rather than taking
 * the kit's whole budget. Floating panes do not count.
 */
export const SIDEBAR_MAX_DOCKED_PANES = 3

/**
 * Tabs one docked pane holds before new content opens a pane of its own.
 *
 * Placement uses this as the seat limit: a pane at capacity still reveals
 * content it already shows, and the column stops splitting at
 * `SIDEBAR_MAX_DOCKED_PANES`.
 */
export const SIDEBAR_PANE_TAB_CAPACITY = 4
