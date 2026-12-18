import { esc, note, empty, chip, section, ago } from '../views.js';
import { providers } from './email.js';
import { allows, platformsOf } from '../workspace.js';

export function enabled(client, p) {
  return providers.has(p) && allows(platformsOf(client),p);
}
export const pathFor = (client,p) => '/w/'+encodeURIComponent(client.profileId)+'/inbox/mail/'+p;
export const mailIcon = p => p==='google' ?
  '<svg class="mail-icon" aria-hidden="true" viewBox="0 0 24 20"><path fill="#4285f4" d="M1 5l4 3v11H2a1 1 0 0 1-1-1z"/><path fill="#34a853" d="M19 8l4-3v13a1 1 0 0 1-1 1h-3z"/><path fill="#ea4335" d="M1 5V3q0-3 3-2l8 6 8-6q3-1 3 2v2l-11 8z"/><path fill="#fbbc04" d="M19 2l1-1q3-1 3 2v2l-4 3z"/><path fill="#c5221f" d="M1 5V3q0-3 3-2l1 1v6z"/></svg>' :
  '<svg class="mail-icon" aria-hidden="true" viewBox="0 0 24 22"><rect x="6" y="1" width="15" height="19" rx="2" fill="#0976cc"/><path fill="#46b6f4" d="M4 9h19v11H4z"/><path fill="#156bc2" d="M4 9l10 7 9-7v11H4z"/><rect x="0" y="5" width="13" height="13" rx="2" fill="#064cac"/><ellipse fill="none" stroke="#fff" stroke-width="1.6" cx="6.5" cy="11.5" rx="3" ry="3.7"/></svg>';

export const choices = client => [...providers.keys()].filter(p=>enabled(client,p));
export const tabs = (client,active) => choices(client).map(p=>
  `<a class="btn btn-${p===active?'secondary':'ghost'} btn-sm" href="${pathFor(client,p)}" ${p===active?'aria-current="page"':''}>${mailIcon(p)} ${providers.get(p)}</a>`).join('');
export function cards(client){
  if (!choices(client).length) return '';
  return section('Email',`<div class="pgrid">${choices(client).map(p=>`
    <div class="pcell">
      <div class="pcell-top">${mailIcon(p)}<div class="pcell-name">${providers.get(p)}</div></div>
      <div class="pcell-id"><div class="pcell-meta">Read messages and save reply drafts.</div></div>
      <div class="pcell-act"><a class="btn btn-secondary btn-sm" href="${pathFor(client,p)}">Open ${providers.get(p)}</a></div>
    </div>`).join('')}</div>`);
}
export function emailPage({client,p,s,address,demo,workspaceShell,personal=false}) {
  const provider=providers.get(p), url=pathFor(client,p);
  const hidden=(name,value)=>`<input type="hidden" name="${name}" value="${esc(value)}">`;
  const form=(action,content,cls='')=>`<form class="${cls}" method="post" action="${url}/${action}">${hidden('csrf',s.csrf)}${content}</form>`;
  const button=(action,label,kind='secondary')=>form(action,`<button class="btn btn-${kind} btn-sm">${label}</button>`);
  const controls=`<div class="row row-wrap mail-filters">${'<a class="btn btn-ghost btn-sm" href="/w/'+encodeURIComponent(client.profileId)+'/inbox">Social inbox</a>'}${tabs(client,p)}
    <div class="spacer"></div>${demo?chip('warn','Demo data'):s.account?chip('ok','Connected'):''}${s.account||s.pending?button('clear',personal?'Switch mailbox':'Clear session','ghost'):''}</div>`;
  let content;
  if(!address){
    content=empty('Set up '+provider,'Add the expected mailbox in this client’s local email settings before starting sign-in.');
  }else if(!s.account){
    content=`<div class="card card-body mail-intro">${mailIcon(p)}
      <h2 class="h2">${s.pending?'Finish signing in':'Connect '+provider}</h2>
      <p class="sub">${s.pending?'Sign in with the designated mailbox and verify it here.':demo?'Explore the inbox with sample messages. No account or credentials required.':'Use the designated '+provider+' mailbox. Review the email permissions before connecting.'}</p>
      ${s.pending?button('verify','Verify connection','primary'):button('connect',demo?'Try '+provider:'Connect '+provider,'primary')}
    </div>`;
  }else{
    const m=s.open;
    const list=s.messages.map(row=>form('open',hidden('row',row.token)+`
      <button class="thread mail-row" ${m?.token===row.token?'aria-current="true"':''}>
       <span class="av">${esc(row.name.charAt(0).toUpperCase())}<span class="badge">${mailIcon(p)}</span></span>
       <span class="mail-identity"><span class="top"><span class="who truncate">${esc(row.name)}</span><span class="when">${esc(ago(row.date))}</span></span>
       <span class="snippet">${esc(row.subject)}</span><span class="via">${provider} · ${esc(row.sender)}</span></span>
      </button>`)).join('');
    const rowPane=`<div class="inbox-list">
      <div class="inbox-list-head row"><span class="label">Inbox</span><div class="spacer"></div>
        ${button('list',s.loaded?'Refresh':'Load messages',s.loaded?'ghost':'primary')}</div>
      ${list || `<div class="sub mail-pad">${s.loaded?'No messages to show.':'Load your newest conversations.'}</div>`}
      ${s.next?button('more','Load more','ghost'):''}</div>`;
    const history=m && !demo && (m.history===undefined
      ? '<p class="sub">History unavailable. Showing the selected email only.</p>'
      : m.history.map(item=>`<details class="mail-history">
          <summary>${item.draft?'Draft · ':''}${esc(item.name)} <span class="sub">${esc(ago(item.date))}</span></summary>
          <div class="mail-text">${esc(item.text)}</div></details>`).join(''));
    const draft=m && (s.saved.has(m.stamp)
      ? note('ok',demo?'Simulated draft saved':'Draft saved in '+provider,demo?'This example stays in the rehearsal.':'Check the same conversation in Drafts. Nothing was sent.')+
        `<details class="mail-history"><summary>Reply saved this session</summary><div class="mail-text">${esc(s.saved.get(m.stamp))}</div></details>`
      : form('draft',hidden('row',m.token)+hidden('revision',m.revision)+`
      ${m.hasDrafts?'<p class="sub">This conversation already has a draft. Saving here creates a separate draft.</p>':''}
      <label class="label" for="reply-text">Reply to ${esc(m.sender)}</label>
      <textarea required class="input" name="text" id="reply-text" rows="3" maxlength="4000" placeholder="Write your reply…">${esc(demo?m.sample:'')}</textarea>
      <div class="row row-wrap mail-filters"><span class="sub">${demo?'Editable example':'For review in '+provider} · Never sent</span><div class="spacer"></div>
        <button class="btn btn-primary">${demo?'Simulate saving draft':'Save draft in '+provider}</button></div>`));
    const detail=m?`<div class="convo">
        <div class="convo-head">${mailIcon(p)}<div class="mail-identity"><div class="h3">${esc(m.subject)}</div><div class="sub">${esc(m.name)} · ${esc(m.sender)}</div></div></div>
        <div class="convo-body"><div class="mail-text">${esc(m.text)}</div>
        ${history?`<section><h3 class="label">In this conversation</h3>${history}</section>`:''}</div>
        <div class="convo-foot">${draft}</div></div>`:
      `<div class="convo"><div class="convo-empty">${empty('Select a conversation','Open an email to review the conversation and draft a reply.')}</div></div>`;
    content=`<div class="inbox email-inbox">${rowPane}${detail}</div>`;
  }
  return workspaceShell({client,tab:'inbox',subtitle:provider+(s.account?' · '+esc(address):' · Email'),
    body:controls+(s.problem?note('danger','Email',s.problem):'')+content+
      (s.account&&!demo&&!personal?'<p class="sub">Clearing this session leaves saved drafts and provider permissions in place.</p>':'')});
}
