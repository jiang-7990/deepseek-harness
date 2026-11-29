/**
 * The notice a rejected open leaves in the panel.
 *
 * A rejection is a decision, not an error: the content is not opened and
 * nothing is recorded, so the panel says why and the user knows to close a page
 * first. The notice holds for {@link SIDEBAR_NOTICE_HOLD_MS} and leaves on its
 * own; the timer is cleared when the request changes or the panel unmounts. A
 * repeat carries a new serial, so identical copy shows again.
 */
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { SidebarRightNotice as SidebarRightNoticeData } from '../service.ts'
import css from './SidebarRight.module.css'

/** How long a notice stays before it leaves. */
export const SIDEBAR_NOTICE_HOLD_MS = 3000

/**
 * Render the latest rejection notice until its hold elapses.
 * @param props.notice - the latest request; a new serial restarts the hold.
 * @returns the notice, or nothing while there is none or after its hold.
 */
export function SidebarRightNotice({ notice }: { readonly notice: SidebarRightNoticeData | undefined }): ReactNode {
  const [dismissed, setDismissed] = useState<number>()
  const serial = notice?.serial
  useEffect(() => {
    if (serial === undefined) return undefined
    const timer = setTimeout(() => { setDismissed(serial) }, SIDEBAR_NOTICE_HOLD_MS)
    return () => { clearTimeout(timer) }
  }, [serial])
  if (notice === undefined || notice.serial === dismissed) return null
  return <p className={css.notice} role="status" data-sidebar-right-notice={notice.serial}>{notice.text}</p>
}
