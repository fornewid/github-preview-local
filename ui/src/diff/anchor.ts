// Where a saved comment belongs in the code as it is now: on its line, on another line the same
// code moved to, or nowhere (github.com's "Outdated").

import type { ReviewComment } from '../types'
import type { Hunk } from './parse'

/** Lines kept before and after the commented ones, to tell the same code apart elsewhere. */
export const CONTEXT_LINES = 3
/** A comment's snippet holds at most this many lines (DiffEntry's snippetFrom). */
export const SNIPPET_LINES = 40

export type Placement =
  /** The commented code is at these lines now (the saved ones, or where it moved to). */
  | { line: number; startLine: number | null }
  /** The code is gone or changed. */
  | 'outdated'
  /** Not known (the file's text is not available and the diff does not show these lines). */
  | 'unknown'

/** The lines around `start..end` (1-based) of a file, as saved with a comment. */
export function contextOf(lines: string[], start: number, end: number): [string[], string[]] {
  return [lines.slice(Math.max(0, start - 1 - CONTEXT_LINES), start - 1), lines.slice(end, end + CONTEXT_LINES)]
}

const same = (a: string[], b: string[]) => a.length === b.length && a.every((t, i) => t === b[i])

/**
 * Places a line comment in its side's text. `lines` is the whole file on the comment's side, or
 * null when it is not available; then `hunks` (the file's diff) answers for the lines it shows.
 */
export function place(c: ReviewComment, lines: string[] | null, hunks: Hunk[]): Placement {
  const here = { line: c.line, startLine: c.startLine ?? null }
  const code = c.snippet.map((l) => l.slice(1))
  if (c.line === 0 || !code.length) return here
  const start = c.startLine ?? c.line
  const count = c.line - start + 1
  // A range over lines the diff did not show has a snippet with holes: only its last line is known.
  const whole = code.length === Math.min(count, SNIPPET_LINES)
  if (!lines) {
    const shown = new Map<number, string>()
    for (const h of hunks)
      for (const l of h.lines) {
        const no = c.side === 'LEFT' ? (l.type === 'add' ? null : l.oldNo) : l.type === 'del' ? null : l.newNo
        if (no != null) shown.set(no, l.text)
      }
    const wanted = whole ? code.map((t, i) => [start + i, t] as const) : count <= SNIPPET_LINES ? [[c.line, code[code.length - 1]] as const] : []
    if (!wanted.length || wanted.some(([no]) => !shown.has(no))) return 'unknown'
    return wanted.every(([no, t]) => shown.get(no) === t) ? here : 'outdated'
  }
  // The file ends before the comment's last line.
  if (c.line > lines.length) return 'outdated'
  if (!whole) return count > SNIPPET_LINES || lines[c.line - 1] === code[code.length - 1] ? here : 'outdated'
  const at = (i: number) => code.every((t, k) => lines[i + k] === t)
  const around = (i: number) => {
    if (!c.context) return false
    const [b, a] = contextOf(lines, i + 1, i + count)
    return same(b, c.context[0]) && same(a, c.context[1])
  }
  const stays = at(start - 1)
  // Where it was, with the same lines around it (or none saved to tell by).
  if (stays && (!c.context || around(start - 1))) return here
  // The same code at one other place, or at one place with the same lines around it. Code that is
  // still on its line stays there unless exactly one other place has its surroundings (a `}` that
  // another `}` moved onto).
  const found: number[] = []
  for (let i = 0; i + count <= lines.length; i++) if (at(i)) found.push(i)
  const alike = found.filter(around)
  // A lone match with other lines around it is taken for the same code only when it can hardly be
  // other code: several lines, a long line, or half of its surroundings (a lone `}` could be any).
  const likely = (i: number) => {
    if (!c.context || code.length > 1 || code[0].trim().length >= 20) return true
    const [b, a] = contextOf(lines, i + 1, i + count)
    return (c.context[0].length > 0 && same(b, c.context[0])) || (c.context[1].length > 0 && same(a, c.context[1]))
  }
  const to = alike.length === 1 ? alike[0] : stays ? start - 1 : found.length === 1 && likely(found[0]) ? found[0] : -1
  if (to < 0) return 'outdated'
  return { line: to + count, startLine: c.startLine == null ? null : to + 1 }
}
