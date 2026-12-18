// Email lives in the same client workspace as social messages, but uses the v2
// mailbox API. Never pass mail through the social inbox send / webhook paths.
import { createHash, randomUUID } from 'node:crypto';

export class MailNotice extends Error {}
function check(ok, message) { if (!ok) throw new MailNotice(message); }
const validId = id => typeof id === 'string' && id.length > 0 && id.length <= 2048 && !['.', '..'].includes(id);
const part = encodeURIComponent;
const lower = s => typeof s === 'string' ? s.trim().toLowerCase() : '';
export const providers = new Map([['google', 'Gmail'], ['microsoft', 'Outlook']]);

export function mailboxReady(a) {
  return validId(a.id) && providers.has(a.platform) && a.status === 'connected' &&
    a.isActive === true && a.isEnabled !== false && a.needsReconnection === false &&
    Array.isArray(a.requestedScopeAreas) && a.requestedScopeAreas.includes('email') &&
    /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(lower(a.username));
}

export async function profileAccounts(call, profileId, platform) {
  const rows = [], seen = new Set();
  let cursor;
  do {
    const result = await call('/accounts', {profileId, limit:100, ...(platform && {platform}), ...(cursor && {cursor})});
    check(Array.isArray(result.data), 'Could not check connected accounts.');
    rows.push(...result.data.filter(a => a.profileId === profileId && (!platform || a.platform === platform)));
    if (!result.pagination?.hasMore) break;
    cursor = result.pagination.nextCursor;
    check(validId(cursor) && !seen.has(cursor) && seen.size < 50, 'Could not check all accounts.');
    seen.add(cursor);
  } while (cursor);
  return rows;
}

export async function verifyMailbox(call, profileId, provider, id, expected) {
  const a = await call('/accounts/' + part(id));
  check(a.id === id && a.platform === provider && a.profileId === profileId &&
    mailboxReady(a) && lower(a.username) === lower(expected),
    'The connected mailbox does not match this workspace or needs to reconnect. No mail was opened.');
}

export function transport(key, request = fetch) {
  return async (path, query = {}, body, idempotency) => {
    check(key, 'Configure the workspace API key first.');
    const url = new URL('https://api.zernio.com/v2' + path);
    url.search = new URLSearchParams(query);
    const headers = { Authorization: 'Bearer ' + key, Accept: 'application/json' };
    if (body) headers['Content-Type'] = 'application/json';
    if (idempotency) headers['idempotency-key'] = idempotency;
    const response = await request(url, {
      method: body ? 'POST' : 'GET', headers, redirect: 'error',
      body: body && JSON.stringify(body), signal: AbortSignal.timeout(15000)
    });
    check(response.ok, ({
      401: 'Check the workspace API key.', 402: 'Billing approval required. Stop and check with the workspace owner.',
      403: 'Check the profile and email permissions.', 429: 'Rate limited. Try again shortly.'
    })[response.status] || 'Zernio could not confirm the request. Check the mailbox before retrying.');
    return response.json();
  };
}

export function newSession() {
  return { csrf: randomUUID(), saved: new Map(), messages: [], busy: false };
}

export async function act(s, action, data, { profileId, provider, address, returnURL, call, demo }) {
  const expected = lower(address);
  check(providers.has(provider) && validId(profileId) && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(expected), 'Check the mailbox setup.');
  check(!s.busy, 'A request is already in progress.');
  s.busy = true;
  try {
    if (action === 'clear') {
      s.saved.clear();
      Object.assign(s, { account: null, pending: null, open: null, messages: [], next: null, loaded: false, csrf: randomUUID() });
      return;
    }
    if (action === 'connect') {
      check(!s.account && !s.pending, 'Finish the current connection or clear the session first.');
      const c = await call('/connections', {}, {
        platform: provider, profileId, scopes: ['email'], loginHint: expected, expectedUsername: expected,
        hostedSelection: true, ...(returnURL ? {redirectUrl: returnURL} : {})
      });
      check(c.profileId === profileId && c.platform === provider && validId(c.id) &&
        c.status === 'awaiting_authorization', 'The connection could not be started.');
      const url = new URL(c.authUrl);
      const domain = provider === 'google' ? 'accounts.google.com' : 'login.microsoftonline.com';
      check(url.protocol === 'https:' && !url.port && !url.username && !url.password &&
        (url.hostname === domain || url.hostname === 'zernio.com' || url.hostname.endsWith('.zernio.com')),
        'Unexpected login destination. Check the provider settings.');
      s.pending = c.id;
      if (!demo) return url.href;
    }
    const verify = id => verifyMailbox(call, profileId, provider, id, expected);
    if (action === 'existing') {
      check(!s.account && !s.pending, 'Clear the current mailbox before changing it.');
      // Only use the ID from the profile's server-side account list.
      const found = await profileAccounts(call, profileId, provider);
      const matches = found.filter(a => lower(a.username) === expected && validId(a.id));
      check(matches.length === 1, 'Could not identify one connected mailbox. Check the profile and address, or connect a new mailbox.');
      const id = matches[0].id;
      await verify(id);
      s.account = id;
      return;
    }
    if (action === 'verify' || action === 'connect') {
      check(s.pending, 'Start the connection in this browser.');
      // Only the locally retained connection ID can establish ownership.
      const c = await call('/connections/' + part(s.pending));
      check(c.id === s.pending && c.profileId === profileId && c.platform === provider &&
        c.status === 'connected' && c.accountIds?.length === 1 && validId(c.accountIds[0]),
        'Finish signing in first. For a canceled or expired login, clear the session and retry.');
      await verify(c.accountIds[0]);
      s.account = c.accountIds[0];
      s.pending = null;
      return;
    }
    const accountId = s.account;
    check(accountId, 'Connect this mailbox first.');
    try { await verify(accountId); }
    catch (e) { s.messages = []; s.saved.clear(); s.open = s.account = s.next = null; throw e; }
    const belongs = m => m && validId(m.id) && validId(m.threadId) && m.provider === provider &&
      m.accountId === accountId && lower(m.from?.email);
    if (action === 'list' || action === 'more') {
      check(action === 'list' || s.next, 'Refresh the inbox first.');
      const result = await call('/email/messages', { accountId, folder: 'inbox', limit: 20,
        sortOrder: 'desc', ...(action === 'more' ? {cursor: s.next} : {}) });
      check(Array.isArray(result.data), 'Could not load mail.');
      const messages = action === 'more' ? [...s.messages] : [];
      for (const m of result.data) {
        if (!belongs(m) || messages.some(x => x.thread === m.threadId)) continue;
        messages.push({ token: randomUUID(), id: m.id, thread: m.threadId,
          sender: lower(m.from.email), name: m.from.name || m.from.email,
          subject: m.subject || '(No subject)', date: m.date });
      }
      s.messages = messages;
      s.loaded = true;
      s.next = messages.length < 200 && result.pagination?.hasMore ? result.pagination.nextCursor : null;
      if (action === 'list') s.open = null;
      return;
    }
    if(action==='open')s.open=null;
    const row = s.messages.find(m => m.token === data.row);
    check(row && ['open', 'draft'].includes(action), 'Refresh the inbox and select a message.');
    // Prefer the real conversation. Some providers cannot return history;
    // in that case show only the independently verified selected message.
    let m, history, hasDrafts=false;
    if(action==='open' && !demo){
      let thread;
      try {thread=await call('/email/threads/'+part(row.thread),{accountId,clean:true});}
      catch { /* Fall back to the message endpoint below. */ }
      if(thread){
        check(thread.id===row.thread && thread.accountId===accountId && thread.provider===provider &&
          Array.isArray(thread.messages) && thread.messages.every(item=>belongs(item)&&item.threadId===row.thread),
          'The conversation did not match this mailbox. Refresh the inbox.');
        m=thread.messages.find(item=>item.id===row.id);
        check(m,'The selected message is no longer in this conversation. Refresh the inbox.');
        hasDrafts=thread.hasDrafts===true;
        history=thread.messages.filter(item=>item.id!==row.id)
          .sort((a,b)=>Date.parse(b.date)-Date.parse(a.date))
          .map(item=>({
            name:lower(item.from.email)===expected?'You':item.from.name||item.from.email,
            date:item.date, draft:!!item.draftId||item.folders?.includes('drafts'),
            text:item.clean?.text?.trim()||item.text?.trim()||'Open the original email to see this content.'
          }));
      }
    }
    m ??= await call('/email/messages/' + part(row.id), {accountId, clean: true});
    check(belongs(m) && m.id === row.id && m.threadId === row.thread && lower(m.from.email) === row.sender,
      'The sender or thread did not match this mailbox.');
    const text = m.clean?.text;
    check(typeof text === 'string' && text.trim() && ['stripped','unchanged'].includes(m.clean.status),
      'Clean message text unavailable. Inspect this email in the original inbox.');
    const stamp = createHash('sha256').update(JSON.stringify([profileId,provider,accountId,row.id,row.thread,row.sender])).digest('hex');
    if (action === 'open') {
      s.open = {...row, text, stamp, history, hasDrafts, revision: randomUUID(), sample: demo ? m.sample : ''};
      return;
    }
    check(s.open?.stamp === stamp && s.open.revision === data.revision && text === s.open.text,
      'The message changed. Open it again before saving.');
    if (s.saved.has(stamp)) return;
    check(!m.replyTo?.length || m.replyTo.every(x=>lower(x.email) === row.sender),
      'This email has a different reply address. Review it directly in the mailbox.');
    check(typeof data.text === 'string' && data.text.trim() && data.text.length <= 4000, 'Enter a reply of up to 4,000 characters.');
    // Check for a newer inbound message before saving a suggestion against an old one.
    const recent = await call('/email/messages', {accountId, folder:'inbox', from: row.sender, limit:1, sortOrder:'desc'});
    const last = recent.data?.[0];
    check(belongs(last) && last.id === row.id && last.threadId === row.thread && lower(last.from.email) === row.sender,
      'Check the latest message from this sender before saving a draft.');
    const draft = await call('/email/drafts', {}, {accountId, inReplyTo:row.id,
      to:[{email:row.sender}], text:data.text.trim()}, 'reply-' + stamp);
    check(draft.accountId === accountId && draft.provider === provider && draft.object === 'draft' &&
      draft.kind === 'reply' && draft.inReplyTo === row.id && draft.threadId === row.thread && validId(draft.id),
      'Could not verify this draft. Check the original mailbox before retrying.');
    s.saved.set(stamp,data.text.trim());
  } finally { s.busy = false; }
}
