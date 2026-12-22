import { useEffect, useState } from 'react'
import { Button, IconButton, Spinner } from '@primer/react'
import { XIcon } from '@primer/octicons-react'
import { useStore } from '../store'
import type { UpdateInfo } from '../types'

/** The release whose notice was closed: it does not come back for that release. */
const DISMISSED_KEY = 'prv:update-dismissed'
const RELEASES = 'https://github.com/fornewid/github-preview-local/releases/tag/'

function dismissed() {
  try {
    return localStorage.getItem(DISMISSED_KEY)
  } catch {
    return null
  }
}

/**
 * A newer release of gh-prv-local, offered in a corner of the page (not on github.com: there is
 * nothing to install there). *Update* installs it while the review stays open; the next run uses it.
 */
export function UpdateNotice() {
  const transport = useStore((st) => st.transport)
  const loaded = useStore((st) => !!st.snapshot)
  const submitted = useStore((st) => !!st.submitted)
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  // 'left': the review was submitted (the CLI ended) with the install still under way.
  const [state, setState] = useState<'offer' | 'busy' | 'done' | 'left'>('offer')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!loaded || !transport?.checkUpdate) return
    let on = true
    void transport
      .checkUpdate()
      .then((found) => on && found && found.latest !== dismissed() && setInfo(found))
      .catch(() => {})
    return () => {
      on = false
    }
  }, [loaded, transport])

  // After the submit an offer nobody took goes; an install under way, or one that failed, stays.
  if (!info || (submitted && state === 'offer' && !error)) return null
  const close = () => {
    // Only an offer turned down is remembered: not one whose install failed.
    if (state === 'offer' && !error) {
      try {
        localStorage.setItem(DISMISSED_KEY, info.latest)
      } catch {
        /* not remembered */
      }
    }
    setInfo(null)
  }
  const update = async () => {
    setState('busy')
    setError(null)
    try {
      await transport!.installUpdate!(info.latest)
      setState('done')
    } catch (e) {
      // The CLI ends with the submit, and its answer with it; the install goes on by itself.
      if (useStore.getState().submitted) return setState('left')
      setError(String(e instanceof Error ? e.message : e))
      setState('offer')
    }
  }
  return (
    <div className="UpdateNotice" role="status" aria-live="polite">
      <div className="UpdateNotice-head">
        <strong>
          {state === 'done'
            ? `Updated to gh-prv-local ${info.latest}`
            : state === 'left'
              ? `Installing gh-prv-local ${info.latest}`
              : `gh-prv-local ${info.latest} is available`}
        </strong>
        <IconButton variant="invisible" size="small" icon={XIcon} aria-label="Close" onClick={close} disabled={state === 'busy'} />
      </div>
      <div className="UpdateNotice-text">
        {state === 'done'
          ? 'This review keeps working; the next run uses the new version.'
          : state === 'left'
            ? 'The review was submitted; the install goes on in the background.'
          : state === 'busy'
            ? `Installing ${info.latest}… This review keeps working.`
            : `You have ${info.current}. Update installs it now; this review keeps working.`}
      </div>
      {error && <pre className="UpdateNotice-error">{error}</pre>}
      {/* After the submit the CLI is gone: nothing here can start an install. */}
      {(state === 'busy' || (state === 'offer' && !submitted)) && (
        <div className="UpdateNotice-actions">
          <Button size="small" variant="primary" onClick={() => void update()} disabled={state === 'busy'}>
            {state === 'busy' ? (
              <>
                <Spinner size="small" /> Updating…
              </>
            ) : error ? (
              'Try again'
            ) : (
              'Update'
            )}
          </Button>
          {/* A plain link: main.tsx opens another site's address outside the review. */}
          <a href={`${RELEASES}${info.latest}`}>
            What’s new
          </a>
        </div>
      )}
    </div>
  )
}
