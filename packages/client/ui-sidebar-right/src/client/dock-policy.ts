/**
 * How many docked panes one Session's right Sidebar may hold.
 *
 * The kit's engine allows `MAX_DOCK_PANES`; this column keeps a narrower
 * ceiling so every pane stays wide enough to read and so the persisted,
 * horizontally split layout widens by one documented step rather than taking
 * the kit's whole budget. Floating panes do not count.
 */
export const SIDEBAR_MAX_DOCKED_PANES = 3
