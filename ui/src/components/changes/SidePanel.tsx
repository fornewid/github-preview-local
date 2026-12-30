import { useMemo, useRef, useState } from 'react'
import { CommentDiscussionIcon, XIcon } from '@primer/octicons-react'
import { Dialog, IconButton, SegmentedControl } from '@primer/react'
import { isThread, shownComments, useStore, viewKey } from '../../store'
import type { ReviewComment } from '../../types'
import { Avatar, Markdown } from '../common'
import { revealFile, Thread, ThreadFooter, ThreadReply } from './DiffEntry'
import { clampSidePanel, setSidePanelWidth, SIDE_PANEL, useSidePanelWidth } from '../../layout'

/**
 * The side panel beside the diffs: the review comments. (github.com also has Overview and Merge
 * status panels; a local review needs neither, see docs/reference.md.)
 */
export function SidePanel({ docked, hidden = false }: { docked: boolean; hidden?: boolean }) {
  const panel = useStore((st) => st.panel)
  const setPanel = useStore((st) => st.setPanel)
  const width = useSidePanelWidth((st) => st.width)
  if (!panel) return null
  const title = 'Comments'
  // Narrower windows: a dialog from the right edge (fullscreen below 768px), titled like the panel.
  if (!docked)
    return (
      <Dialog
        title={title}
        width="xlarge"
        position={{ narrow: 'fullscreen', regular: 'right' }}
        onClose={() => setPanel(null)}
        className="SidePanelDialog"
        renderHeader={({ dialogLabelId }) => (
          <Dialog.Header>
            <div className="SidePanelDialog-headerInner">
              <div className="SidePanelDialog-headerContent">
                <Dialog.Title id={dialogLabelId}>{title}</Dialog.Title>
              </div>
              <Dialog.CloseButton onClose={() => setPanel(null)} />
            </div>
          </Dialog.Header>
        )}
        renderBody={() => (
          <div className="SidePanelDialog-body">
            <CommentsPanel />
          </div>
        )}
      />
    )
  return (
    <aside className="SidePanel" aria-label={title} hidden={hidden} style={{ ['--side-panel-width' as string]: `${width}px` }}>
      <SidePanelDivider width={width} onResizeEnd={setSidePanelWidth} />
      <div className="SidePanel-inner">
        <div className="SidePanel-header">
          <h2 className="SidePanel-title">
            <CommentDiscussionIcon size={16} />
            {title}
          </h2>
          <div className="SidePanel-headerActions">
            <IconButton variant="invisible" icon={XIcon} aria-label="Close comments panel" onClick={() => setPanel(null)} />
          </div>
        </div>
        <div className="SidePanel-body">
          <CommentsPanel />
        </div>
      </div>
    </aside>
  )
}

/**
 * Drag handle on the panel's left edge (Primer's "Draggable pane splitter"): drag, arrow keys
 * (3px steps) or double-click to reset. CSS clamps the width the way github.com clamps it; the
 * handle mirrors that for its ARIA values. Dragging writes the CSS variable directly and commits
 * once, like Primer, so the panel content does not re-render on every pointer move.
 */
function SidePanelDivider({ width, onResizeEnd }: { width: number; onResizeEnd: (w: number) => void }) {
  const ref = useRef<HTMLDivElement>(null)
  // The clamp depends on the window width.
  const max = useSidePanelWidth((st) => st.max)
  const now = Math.round(clampSidePanel(width, max))
  const preview = (w: number) => {
    const aside = ref.current?.closest<HTMLElement>('.SidePanel')
    aside?.style.setProperty('--side-panel-width', `${clampSidePanel(w)}px`)
    ref.current?.setAttribute('aria-valuenow', String(Math.round(clampSidePanel(w))))
  }
  return (
    <div className="SidePanel-divider">
      <div
        ref={ref}
        className="SidePanel-handle"
        role="slider"
        tabIndex={0}
        aria-label="Draggable pane splitter"
        aria-valuemin={SIDE_PANEL.min}
        aria-valuemax={max}
        aria-valuenow={now}
        aria-valuetext={`Pane width ${now} pixels`}
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          const el = e.currentTarget
          el.setPointerCapture(e.pointerId)
          el.dataset.dragging = 'true'
          const startX = e.clientX
          // The rendered width (CSS clamps it), so the panel does not jump when dragging starts.
          const start = el.closest('.SidePanel')?.querySelector<HTMLElement>('.SidePanel-inner')?.getBoundingClientRect().width ?? now
          let last = start
          const move = (ev: PointerEvent) => {
            // The panel is at the end: moving left makes it wider.
            last = start + (startX - ev.clientX)
            preview(last)
          }
          const end = () => {
            delete el.dataset.dragging
            el.removeEventListener('pointermove', move)
            el.removeEventListener('pointerup', end)
            el.removeEventListener('lostpointercapture', end)
            // A click without a drag keeps the saved width (it may be wider than this window allows).
            if (last !== start) onResizeEnd(clampSidePanel(last))
          }
          el.addEventListener('pointermove', move)
          el.addEventListener('pointerup', end)
          el.addEventListener('lostpointercapture', end)
        }}
        onKeyDown={(e) => {
          if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return
          e.preventDefault()
          // From the current width, which may be above what is shown (Primer does the same).
          onResizeEnd(clampSidePanel(width + (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -3 : 3)))
        }}
        onDoubleClick={() => onResizeEnd(SIDE_PANEL.default)}
      />
    </div>
  )
}

function CommentsPanel() {
  const drafts = useStore((st) => st.drafts)
  const threads = useStore((st) => st.threads)
  const [filter, setFilter] = useState(1)
  // Pending comments first, then the threads, the latest review first.
  const all = useMemo(() => [...drafts, ...[...threads].sort((a, b) => b.round - a.round)], [drafts, threads])
  // Every comment is the reviewer's own ("Mine"); a resolved thread is not "Unresolved".
  const shown = filter === 1 ? all.filter((c) => !(isThread(c) && c.resolved)) : all
  return (
    <div className="CommentsPanel">
      <div className="CommentsPanel-filters">
        <SegmentedControl aria-label="Filter comments" size="small" onChange={setFilter}>
          <SegmentedControl.Button selected={filter === 0}>All</SegmentedControl.Button>
          <SegmentedControl.Button selected={filter === 1}>Unresolved</SegmentedControl.Button>
          <SegmentedControl.Button selected={filter === 2}>Mine</SegmentedControl.Button>
        </SegmentedControl>
      </div>
      {shown.length === 0 ? (
        <div className="CommentsPanel-empty">
          <CommentDiscussionIcon size={24} />
          <h3>{all.length ? 'No unresolved comments' : 'No review comments yet'}</h3>
          <p>{all.length ? 'Every conversation is resolved.' : 'Click + on a line to add a comment for your AI agent.'}</p>
        </div>
      ) : (
        <ul className="CommentsPanel-list">
          {shown.map((c) => (
            <PanelComment key={c.id} c={c} />
          ))}
        </ul>
      )}
    </div>
  )
}

/**
 * A comment in the panel. One shown on the diff is a link to it. An outdated one (its code changed
 * or is gone), or one made on other commits than the ones shown, opens here instead, with the
 * code it was made on.
 */
function PanelComment({ c }: { c: ReviewComment }) {
  const author = useStore((st) => st.snapshot?.author ?? 'you')
  const outdated = useStore((st) => st.outdated[c.id])
  const onDiff = useStore((st) => shownComments(st, c.path, viewKey(st.range)).some((x) => x.id === c.id))
  const [open, setOpen] = useState(false)
  const thread = isThread(c) ? c : null
  return (
    <li>
      <button
        type="button"
        className="CommentsPanel-item"
        aria-expanded={onDiff ? undefined : open}
        onClick={() => {
          if (!onDiff) return setOpen(!open)
          useStore.getState().setTab('files')
          revealFile(c.path, `comment-${c.id}`)
        }}
      >
        <span className="CommentsPanel-path">
          {c.path}
          {c.line > 0 && <span className="fgColor-muted"> {c.side === 'LEFT' ? 'L' : 'R'}{c.line}</span>}
        </span>
        <span className="CommentsPanel-meta">
          <Avatar name={author} size={16} />
          <strong>{author}</strong>
          {!thread && <span className="Label Label--attention">Pending</span>}
          {outdated && <span className="Label Label--attention">Outdated</span>}
          {thread?.resolved && <span className="Label Label--secondary">Resolved</span>}
          {thread?.reply && <span className="CommentsPanel-replied">1 reply</span>}
        </span>
        {(!open || onDiff) && <span className="CommentsPanel-body">{c.body.split('\n')[0]}</span>}
      </button>
      {open && !onDiff && (
        <div className="CommentsPanel-detail">
          {c.snippet.length > 0 && <pre className="CommentsPanel-code">{c.snippet.join('\n')}</pre>}
          {thread ? (
            <>
              <Markdown source={c.body} />
              {thread.reply && <ThreadReply reply={thread.reply} />}
              <ThreadFooter thread={thread} />
            </>
          ) : (
            // A pending comment: with its menu (Edit, Delete), as on the diff.
            <Thread c={c} />
          )}
        </div>
      )}
    </li>
  )
}
