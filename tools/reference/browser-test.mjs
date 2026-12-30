// The browser tab mode, end to end, with headless Chrome: the server's guards (token, Host, Origin,
// cross-site requests, CSP), the address opened again (a reload, another tab), concurrent saves,
// links, a review submitted from the tab (printed on stdout, the run ends), a closed tab (opened
// again with its comments, then the run ends as "closed") and a tab that closes itself after
// the review ("Don't show this again"). No browser of yours opens
// (GH_PRV_LOCAL_BROWSER=none). Use a scratch repository: the review comments stay out of it, but
// the state of its branch is written.
//
//   node browser-test.mjs <gh-prv-local binary> <repository> [base=main]
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openChrome } from './common.mjs'
const [, , bin, repo, base = 'main'] = process.argv
const results = []
const check = (name, ok, detail = '') => results.push(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ': ' + detail}`)

function start(port, extra = [], env = {}) {
  // No flag: a browser tab is the default; GH_PRV_LOCAL_BROWSER=none only prints the address.
  // GH_PRV_LOCAL_UPDATE_CHECK=0: no look for a newer release (github.com) from the tests.
  const p = spawn(bin, ['-C', repo, '--no-fetch', '--base', base, ...extra], { env: { ...process.env, GH_PRV_LOCAL_PORT: String(port), GH_PRV_LOCAL_BROWSER: 'none', GH_PRV_LOCAL_UPDATE_CHECK: '0', ...env } })
  let out = ''
  let err = ''
  p.stdout.on('data', (d) => (out += d))
  p.stderr.on('data', (d) => (err += d))
  const url = new Promise((res) => p.stderr.on('data', () => { const m = err.match(/http:\/\/127\.0\.0\.1:\d+\/\?code=[0-9a-f]+/); if (m) res(m[0]) }))
  const exit = new Promise((res) => p.on('exit', (code) => res(code)))
  return { p, url, exit, out: () => out, err: () => err }
}
// This run's token, for calls made from here (a page gets it the same way).
const tokenOf = async (url) => (await (await fetch(url.split('/?')[0] + '/api/session', { method: 'POST', headers: { 'X-Prv-Code': url.split('code=')[1] } })).json()).ok

// 1. Submit a review from the tab.
let firstReview = ''
{
  const run = start(19611)
  const url = await run.url
  const origin = url.split('/?')[0]
  const launch = url.split('code=')[1]
  // The page trades the code in the address for this run's token.
  const { browser, ctx, page: tab } = await openChrome({ width: 1440, height: 900 })
  const external = []
  ctx.on('request', (r) => r.url().startsWith(origin) || /^(data|blob):/.test(r.url()) || external.push(r.url()))
  await tab.goto(url)
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  check('page loads over HTTP and keeps its address (it can be opened again)', tab.url() === url, tab.url())
  const token = await tokenOf(url)
  const trade = (c) => fetch(origin + '/api/session', { method: 'POST', headers: { 'X-Prv-Code': c } }).then((r) => r.status)
  check('the code works again in this run', (await trade(launch)) === 200)
  check('a wrong code is refused', (await trade('0'.repeat(32))) === 401)
  check('the code is not the token', !!token && token !== launch)
  // Security: token, Host, Origin, Sec-Fetch-Site.
  const api = (headers, path = '/api/list_checks', method = 'POST') => fetch(origin + path, { method, headers, body: method === 'POST' ? '{}' : undefined }).then((r) => r.status)
  check('no token: 401', (await api({ 'Content-Type': 'application/json' })) === 401)
  check('wrong token: 401', (await api({ 'X-Prv-Token': 'x'.repeat(32) })) === 401)
  check('right token: 200', (await api({ 'X-Prv-Token': token })) === 200)
  check('another Origin: 403', (await api({ 'X-Prv-Token': token, Origin: 'https://evil.example' })) === 403)
  check('cross-site request: 403', (await api({ 'X-Prv-Token': token, 'Sec-Fetch-Site': 'cross-site' })) === 403)
  const notJson = await fetch(origin + '/api/save_state', { method: 'POST', headers: { 'X-Prv-Token': token }, body: '{not json' })
  check('a body that is not JSON: 400 (the state is left alone)', notJson.status === 400, String(notJson.status))
  // Host header (DNS rebinding): raw request, fetch cannot set Host.
  const net = await import('node:net')
  const rebound = await new Promise((res) => {
    const s = net.connect(Number(origin.split(':')[2]), '127.0.0.1', () => s.write(`GET / HTTP/1.1\r\nHost: evil.example:${origin.split(':')[2]}\r\n\r\n`))
    let d = ''
    s.on('data', (c) => (d += c)).on('end', () => res(d.split('\r\n')[0]))
  })
  check('another Host: 403', /403/.test(rebound), rebound)
  const page = await fetch(origin + '/', { headers: { 'Sec-Fetch-Site': 'none' } })
  check('page has CSP with frame-ancestors none', /frame-ancestors 'none'/.test(page.headers.get('content-security-policy') ?? ''), page.headers.get('content-security-policy'))

  // Saves from many threads at once leave a valid state file.
  const save = (i) => fetch(origin + '/api/save_state', { method: 'POST', headers: { 'X-Prv-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ state: { viewed: {}, drafts: [], n: i } }) })
  await fetch(origin + '/api/get_snapshot', { method: 'POST', headers: { 'X-Prv-Token': token }, body: '{}' })
  let broken = 0
  for (let round = 0; round < 20; round++) {
    await Promise.all(Array.from({ length: 16 }, (_, i) => save(i)))
    const st = await (await fetch(origin + '/api/load_state', { method: 'POST', headers: { 'X-Prv-Token': token }, body: '{}' })).json()
    if (!st.ok) broken++
  }
  check('concurrent saves keep the state file valid', broken === 0, String(broken) + ' broken')
  check('connected: commit picker allows ranges', !(await tab.locator('.CommitPicker-note').count()))
  await tab.reload()
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  check('a reload keeps working', (await tab.locator('.App-error').count()) === 0)
  // The address bar's address in another tab: the same review. Without its code, or with an
  // earlier run's: a message that says why.
  const other = await ctx.newPage()
  await other.goto(tab.url())
  await other.waitForSelector('.DiffEntry', { timeout: 20000 })
  check('the address bar address opens the review in another tab', (await other.locator('.App-error').count()) === 0)
  await other.goto(origin + '/')
  const bare = await other.locator('.App-error').innerText({ timeout: 20000 })
  check('the address without its code says it is not complete', /not complete/.test(bare), bare)
  await other.goto(origin + '/?code=' + '0'.repeat(32))
  const wrong = await other.locator('.App-error').innerText({ timeout: 20000 })
  check("another run's address says it is not this review's", /not the address of the review that is running/.test(wrong), wrong)
  await other.close()
  const still = await tab.evaluate(async (token) => (await fetch('/api/list_checks', { method: 'POST', headers: { 'X-Prv-Token': token }, body: '{}' })).status, token)
  check('the first tab keeps working', still === 200 && (await tab.locator('.App-error').count()) === 0, String(still))
  // Links: another site opens in a new tab, a relative link does nothing; the review stays.
  await tab.evaluate(() => {
    const st = window.__prv.getState()
    st.addComment({ path: st.snapshot.files[0].path, side: 'RIGHT', line: 0, body: '[out](https://example.com/) [rel](docs/x.md)' })
  })
  await tab.waitForTimeout(500)
  const before = tab.url()
  await ctx.route('https://example.com/**', (r) => r.fulfill({ body: 'ok' }))
  const popup = ctx.waitForEvent('page', { timeout: 5000 }).catch(() => null)
  await tab.locator('.markdown-body a', { hasText: 'out' }).first().click()
  const opened = await popup
  check('an outside link opens a new tab', !!opened && tab.url() === before, String(opened && opened.url()))
  if (opened) await opened.close()
  await tab.locator('.markdown-body a', { hasText: 'rel' }).first().click()
  await tab.waitForTimeout(500)
  check('a relative link keeps the page', tab.url() === before, tab.url())
  // A file name jumps to its file without a history entry (a tab with one can close itself).
  const entries = await tab.evaluate(() => history.length)
  await tab.locator('.DiffFileHeader-name a').last().click()
  await tab.waitForTimeout(300)
  const jumped = await tab.evaluate(() => ({ n: history.length, hash: location.hash, y: scrollY }))
  check('a file name jumps to the file and keeps one history entry', jumped.n === entries && /^#diff-/.test(jumped.hash) && jumped.y > 0, JSON.stringify({ entries, ...jumped }))
  external.length = 0 // the routed example.com tab above was ours
  await tab.evaluate(() => { const st = window.__prv.getState(); st.deleteComment(st.drafts.at(-1).id) })
  const cell = tab.locator('td.right-side-diff-cell').first()
  await cell.hover()
  await cell.getByRole('button', { name: 'Add comment' }).click()
  await tab.getByRole('textbox', { name: 'Add diff comment' }).fill('From the browser tab')
  await tab.getByRole('button', { name: 'Start a review' }).click()
  await tab.getByRole('button', { name: 'Submit review' }).click()
  await tab.getByRole('textbox', { name: 'Review body' }).fill('Browser review')
  await tab.getByRole('radio', { name: 'Request changes' }).check()
  await tab.locator('.ReviewForm-submit').click()
  const code = await Promise.race([run.exit, new Promise((r) => setTimeout(() => r('timeout'), 15000))])
  check('the CLI exits after the submit', code === 0, String(code))
  check('the review is on stdout', /Changes requested/.test(run.out()) && /From the browser tab/.test(run.out()), run.out().slice(0, 200))
  await tab.waitForTimeout(500)
  check('the tab says it is done', /Review submitted/.test(await tab.locator('.SubmittedDialog').innerText()) && (await tab.locator('.ReviewForm').count()) === 0)
  const dontShow = tab.getByRole('checkbox', { name: "Don't show this again" })
  check('"Don\'t show this again" starts off', (await dontShow.count()) === 1 && !(await dontShow.isChecked()))
  await dontShow.check()
  const saved = await tab.evaluate(() => JSON.parse(localStorage.getItem('prv:settings') ?? '{}').closeTab)
  check('ticking it is saved for the next review (this tab stays)', saved === true && !tab.isClosed())
  check('no request to any other host', external.length === 0, external.join(', '))
  firstReview = run.out()
  await browser.close()
}

// 1b. The agent answers the comment by the id the review printed; the next round shows the comment
// as a thread with the answer under it, and a save from the page keeps the answer.
{
  const id = firstReview.match(/· id `([a-z0-9]+)`/)?.[1]
  check('the review names each comment by an id and says how to answer', !!id && firstReview.includes('gh-prv-local reply <id>'), firstReview.slice(0, 400))
  const reply = (args, input) => spawnSync(bin, ['-C', repo, 'reply', ...args], { input, encoding: 'utf8' })
  const said = reply([id ?? 'none', 'Fixed in the **next** commit.'])
  check('`reply <id> <text>` saves the answer', said.status === 0 && /Reply saved for the comment on `/.test(said.stdout), said.stdout + said.stderr)
  const unknown = reply(['nosuchid', 'x'])
  check('an unknown id is refused', unknown.status === 1 && /no submitted review comment has the id `nosuchid`/.test(unknown.stderr), unknown.stderr)
  const run = start(19616)
  const url = await run.url
  const { browser, page: tab } = await openChrome({ width: 1440, height: 900 })
  await tab.goto(url)
  await tab.waitForSelector(`#comment-${id}`, { timeout: 20000 }).catch(() => {})
  const thread = tab.locator(`#comment-${id}`)
  const text = (await thread.count()) ? await thread.innerText() : ''
  check('the next round shows the comment as a thread with the answer', text.includes('From the browser tab') && text.includes('Fixed in the next commit.') && text.includes('Author') && !text.includes('Pending'), text)
  // From stdin, replacing the first answer, while the page is open: the page's next save keeps it.
  const again = reply([id ?? 'none'], 'Reverted instead.\n')
  await thread.getByRole('button', { name: 'Resolve conversation' }).click()
  await tab.waitForTimeout(800)
  const saved = await tab.evaluate(async (token) => (await (await fetch('/api/load_state', { method: 'POST', headers: { 'X-Prv-Token': token, 'Content-Type': 'application/json' }, body: '{}' })).json()).ok, await tokenOf(url))
  const t = saved.threads.find((x) => x.id === id)
  check('an answer from stdin replaces it, and a save from the open page keeps it', again.status === 0 && t?.resolved === true && t?.reply?.body === 'Reverted instead.', JSON.stringify(t))
  await browser.close()
  run.p.kill()
  await run.exit
}

// 2. Close the tab: the run goes on and says where to open the page again; opened again, the
// comments are there; with no page for GH_PRV_LOCAL_CLOSE_AFTER seconds the CLI ends with "closed".
{
  const run = start(19612, [], { GH_PRV_LOCAL_CLOSE_AFTER: '30' })
  const url = await run.url
  const open = async () => {
    const { browser, page: tab } = await openChrome({ width: 1200, height: 800 })
    await tab.goto(url)
    await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
    return { browser, tab }
  }
  const first = await open()
  const had = await first.tab.evaluate(() => window.__prv.getState().drafts.length)
  await first.tab.evaluate(() => {
    const st = window.__prv.getState()
    st.addComment({ path: st.snapshot.files[0].path, side: 'RIGHT', line: 0, body: 'Kept over a closed tab' })
  })
  await first.tab.waitForTimeout(800)
  await first.browser.close()
  for (let i = 0; i < 250 && !/the page was closed/.test(run.err()); i++) await new Promise((r) => setTimeout(r, 100))
  check('a closed tab: the run goes on and says where to open the page again', run.p.exitCode === null && run.err().includes(`the page was closed. Open ${url} again`), run.err())
  const second = await open()
  const drafts = await second.tab.evaluate(() => window.__prv.getState().drafts.map((d) => d.body))
  check('opened again: the review is there with its comments', drafts.length === had + 1 && drafts.includes('Kept over a closed tab'), JSON.stringify(drafts))
  await second.tab.evaluate(() => { const st = window.__prv.getState(); for (const d of st.drafts.filter((d) => d.body === 'Kept over a closed tab')) st.deleteComment(d.id) })
  await second.tab.waitForTimeout(800)
  const t0 = Date.now()
  await second.browser.close()
  const code = await Promise.race([run.exit, new Promise((r) => setTimeout(() => r('timeout'), 60000))])
  const took = Math.round((Date.now() - t0) / 1000)
  check(`no page for the set time ends the run as closed (${took}s)`, code === 0 && /closed/.test(run.out()) && took >= 25, `${code} ${run.out()}`)
  if (code === 'timeout') run.p.kill()
}
// 3–4. "Don't show this again": the tab closes itself once the review is submitted, unless the
// browser refuses (a tab it did not open by script, with more than one history entry).
async function submitWithCloseTab(port, { extraEntry }) {
  const run = start(port)
  const url = await run.url
  const { browser, ctx, page: blank } = await openChrome({ width: 1200, height: 800 })
  // A tab opened at the address, as gh-prv-local opens it (newPage's about:blank would be a second
  // history entry): one history entry, and not opened by a script.
  const { targetInfo } = await (await ctx.newCDPSession(blank)).send('Target.getTargetInfo')
  const opened = ctx.waitForEvent('page')
  await (await browser.newBrowserCDPSession()).send('Target.createTarget', { url, browserContextId: targetInfo.browserContextId })
  const tab = await opened
  await blank.close()
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  await tab.evaluate(() => localStorage.setItem('prv:settings', JSON.stringify({ closeTab: true })))
  await tab.reload()
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  await tab.locator('.DiffFileHeader-name a').first().click()
  if (extraEntry) await tab.evaluate(() => history.pushState(null, '', '#elsewhere'))
  const entries = await tab.evaluate(() => history.length)
  // Waited for from before the submit (the close may come right after it); the dialog shows only
  // once the browser has kept the tab open.
  const closed = Promise.race([
    tab.waitForEvent('close', { timeout: 20000 }).then(() => true, () => false),
    tab.waitForSelector('.SubmittedDialog', { timeout: 20000 }).then(() => false, () => new Promise(() => {})),
  ])
  await tab.getByRole('button', { name: 'Submit review' }).click()
  await tab.getByRole('textbox', { name: 'Review body' }).fill('Closing review')
  await tab.locator('.ReviewForm-submit').click()
  const code = await Promise.race([run.exit, new Promise((r) => setTimeout(() => r('timeout'), 15000))])
  if (code === 'timeout') run.p.kill()
  return { browser, tab, entries, closed: await closed, code, out: run.out() }
}
{
  const r = await submitWithCloseTab(19613, { extraEntry: false })
  check('"Don\'t show this again": the review goes out and the tab closes itself', r.code === 0 && /Closing review/.test(r.out) && r.closed, JSON.stringify({ code: r.code, closed: r.closed, entries: r.entries }))
  await r.browser.close()
}
{
  const r = await submitWithCloseTab(19614, { extraEntry: true })
  const text = r.closed ? '' : await r.tab.locator('.SubmittedDialog').innerText().catch(() => '')
  const ticked = !r.closed && (await r.tab.getByRole('checkbox', { name: "Don't show this again" }).isChecked().catch(() => false))
  check('a tab the browser keeps open shows the dialog instead (still ticked)', r.code === 0 && !r.closed && /close it yourself/.test(text) && ticked, JSON.stringify({ code: r.code, closed: r.closed, entries: r.entries, text }))
  await r.browser.close()
}
// 5. Confirm without --publish: the approval goes to stdout and nothing is pushed (the server
// refuses to publish in this run).
{
  const run = start(19615)
  const url = await run.url
  const origin = url.split('/?')[0]
  const { browser, page: tab } = await openChrome({ width: 1200, height: 800 })
  await tab.goto(url)
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  const token = await tokenOf(url)
  const refused = await (await fetch(origin + '/api/publish', { method: 'POST', headers: { 'X-Prv-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify({ req: { title: 't', body: '', draft: false } }) })).json()
  check('without --publish the server does not push', /does not push/.test(refused.error ?? ''), JSON.stringify(refused))
  await tab.getByRole('button', { name: 'Submit review' }).click()
  await tab.getByRole('radio', { name: 'Confirm' }).check()
  await tab.getByRole('textbox', { name: 'Review body' }).fill('Ship it')
  await tab.locator('.ReviewForm-submit').click()
  const code = await Promise.race([run.exit, new Promise((r) => setTimeout(() => r('timeout'), 15000))])
  if (code === 'timeout') run.p.kill()
  check('Confirm: the approval on stdout, ending the review (no push, no pull request asked for)', code === 0 && /Pull request preview: Confirmed/.test(run.out()) && /nothing was pushed/.test(run.out()) && !/open the pull request into/.test(run.out()) && /Ship it/.test(run.out()), `${code} ${run.out().slice(0, 300)}`)
  await browser.close()
}
// 6. Head is the base branch: nothing to review, said before the page opens and in the page.
{
  const run = start(19616, ['--head', base], { GH_PRV_LOCAL_CLOSE_AFTER: '5' })
  const url = await run.url
  // stdout and stderr arrive separately: wait for the note.
  for (let i = 0; i < 50 && !/nothing to review/.test(run.out()); i++) await new Promise((r) => setTimeout(r, 100))
  check('nothing to review: said on stdout before the page opens', /# Pull request preview: nothing to review/.test(run.out()) && new RegExp(`\`${base}\` is the base branch`).test(run.out()) && /gh-prv-local -C <path>/.test(run.out()), run.out().slice(0, 300))
  const { browser, page: tab } = await openChrome({ width: 1200, height: 800 })
  await tab.goto(url)
  const text = await tab.locator('.NothingToCompare').innerText({ timeout: 20000 })
  check('nothing to review: the page says why and what to do', /There isn.t anything to compare/.test(text) && /is the base branch/.test(text) && /--head <branch>/.test(text), text)
  await browser.close()
  const code = await Promise.race([run.exit, new Promise((r) => setTimeout(() => r('timeout'), 45000))])
  if (code === 'timeout') run.p.kill()
  check('nothing to review: a closed tab ends the run after the set time', code === 0 && /closed/.test(run.out()), `${code} ${run.out().slice(-200)}`)
}
// 6b. The address the browser is started with (it may show on a command line) works once; the
// page then has the run's own address, and two pages of the review share its comments. A stand-in
// for the browser command (`open` on a Mac, `google-chrome` elsewhere) records that address.
if (process.platform !== 'win32') {
  const shim = mkdtempSync(join(tmpdir(), 'prv-browser-'))
  for (const name of ['open', 'google-chrome']) {
    writeFileSync(join(shim, name), `#!/bin/sh\nfor a in "$@"; do echo "$a"; done > "${shim}/args.part" && mv "${shim}/args.part" "${shim}/args"\n`)
    chmodSync(join(shim, name), 0o755)
  }
  const run = start(19618, [], { GH_PRV_LOCAL_BROWSER: 'chrome', PATH: `${shim}:${process.env.PATH}`, GH_PRV_LOCAL_CLOSE_AFTER: '5' })
  const url = await run.url
  for (let i = 0; i < 50 && !existsSync(join(shim, 'args')); i++) await new Promise((r) => setTimeout(r, 100))
  const given = (existsSync(join(shim, 'args')) ? readFileSync(join(shim, 'args'), 'utf8') : '').split('\n').find((a) => a.startsWith('http')) ?? ''
  check('the browser is started with another address than the printed one', /\?code=[0-9a-f]{32}$/.test(given) && given !== url, given)
  const { browser, ctx, page: tab } = await openChrome({ width: 1200, height: 800 })
  await tab.goto(given)
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  check("the page it opens shows the run's address, which works again", tab.url() === url, tab.url())
  const again = await fetch(url.split('/?')[0] + '/api/session', { method: 'POST', headers: { 'X-Prv-Code': given.split('code=')[1] } })
  check('the address the browser was started with works once', again.status === 401, String(again.status))
  // Two pages: a comment made in one is in the other, and a later save from the other keeps it.
  const other = await ctx.newPage()
  await other.goto(tab.url())
  await other.waitForSelector('.DiffEntry', { timeout: 20000 })
  const had = await tab.evaluate(() => window.__prv.getState().drafts.length)
  await other.evaluate(() => {
    const st = window.__prv.getState()
    st.addComment({ path: st.snapshot.files[0].path, side: 'RIGHT', line: 0, body: 'From the second page' })
  })
  await tab.waitForFunction((n) => window.__prv.getState().drafts.length === n + 1, had, { timeout: 5000 }).catch(() => {})
  check('a comment made in one page shows in the other', (await tab.evaluate(() => window.__prv.getState().drafts.map((d) => d.body))).includes('From the second page'))
  await tab.evaluate(() => { const st = window.__prv.getState(); st.toggleViewed(st.snapshot.files[0]) })
  await tab.waitForTimeout(800)
  const token = await tokenOf(url)
  const saved = (await (await fetch(url.split('/?')[0] + '/api/load_state', { method: 'POST', headers: { 'X-Prv-Token': token }, body: '{}' })).json()).ok
  check('a later save from the first page keeps it', saved.drafts.some((d) => d.body === 'From the second page') && Object.keys(saved.viewed).length > 0, JSON.stringify(saved).slice(0, 300))
  await other.evaluate(() => { const st = window.__prv.getState(); st.deleteComment(st.drafts.at(-1).id); st.toggleViewed(st.snapshot.files[0]) })
  await other.waitForTimeout(800)
  await browser.close()
  run.p.kill()
}
// 7. A newer release: the notice, an update that fails and then works, and closing it for that
// release. The CLI's answers are stood in for here (the real ones ask github.com and install).
{
  const run = start(19617, [], { GH_PRV_LOCAL_CLOSE_AFTER: '5' })
  const url = await run.url
  const token = await tokenOf(url)
  const call = (name, args) => fetch(url.split('/?')[0] + '/api/' + name, { method: 'POST', headers: { 'X-Prv-Token': token, 'Content-Type': 'application/json' }, body: JSON.stringify(args) }).then((r) => r.json())
  check('update check turned off: the CLI offers nothing', (await call('check_update', {})).ok === null)
  const refused = await call('install_update', { version: 'v9.9.9' })
  check('the CLI installs only the release it offered', /not the release this review offered/.test(refused.error ?? ''), JSON.stringify(refused))
  const { browser, ctx, page: tab } = await openChrome({ width: 1200, height: 800 })
  await tab.goto(url)
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  await tab.waitForTimeout(500)
  check('no newer release: no notice', (await tab.locator('.UpdateNotice').count()) === 0)
  let installs = 0
  const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) })
  await ctx.route('**/api/check_update', (r) => r.fulfill(json({ ok: { current: 'v0.0.1', latest: 'v9.9.9' } })))
  await ctx.route('**/api/install_update', (r) => r.fulfill(++installs === 1 ? json({ error: 'cannot download v9.9.9' }, 500) : json({ ok: 'Updated' })))
  await tab.reload()
  const notice = tab.locator('.UpdateNotice')
  const offered = await notice.innerText({ timeout: 20000 })
  check('a newer release: the notice names both versions', /gh-prv-local v9\.9\.9 is available/.test(offered) && /You have v0\.0\.1/.test(offered) && /What.s new/.test(offered), offered)
  const box = await notice.boundingBox()
  check('the notice is in the bottom right corner', !!box && box.x + box.width > 1200 - 40 && box.y + box.height > 800 - 40, JSON.stringify(box))
  await notice.getByRole('button', { name: 'Update' }).click()
  await notice.getByRole('button', { name: 'Try again' }).waitFor({ timeout: 5000 })
  check('a failed update shows its reason and can be tried again', /cannot download v9\.9\.9/.test(await notice.innerText()))
  await notice.getByRole('button', { name: 'Try again' }).click()
  await tab.waitForFunction(() => /Updated to gh-prv-local v9\.9\.9/.test(document.querySelector('.UpdateNotice')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => {})
  const done = await notice.innerText()
  check('an update that worked says so; the review is still there', /Updated to gh-prv-local v9\.9\.9/.test(done) && /next run/.test(done) && (await tab.locator('.DiffEntry').count()) > 0 && installs === 2, done)
  await tab.reload()
  await notice.getByRole('button', { name: 'Close' }).click({ timeout: 20000 })
  await tab.reload()
  await tab.waitForSelector('.DiffEntry', { timeout: 20000 })
  await tab.waitForTimeout(500)
  check('a closed notice stays closed for that release', (await notice.count()) === 0)
  await browser.close()
  run.p.kill()
}
console.log(results.join('\n'))
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0)
