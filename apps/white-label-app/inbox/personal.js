// Browser-local setup for a single operator. Mounted only on the dedicated loopback listener.
import express from 'express';
import {randomUUID} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import * as views from '../views.js';
import {createPortal} from '../server.js?factory';
import {createHash} from 'node:crypto';
import {inInbox} from '../workspace.js';
import {esc, note, BRAND} from '../views.js';
import {act, mailboxReady, profileAccounts, verifyMailbox, MailNotice, newSession, transport, providers} from './email.js';
import {mailIcon, pathFor, emailPage, tabs} from './email-view.js';

const limit = 60 * 60 * 1000;
const field = (name,value) => `<input type="hidden" name="${name}" value="${esc(value)}">`;
const profileIdOK = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const form = (u,url,body) => `<form method="post" action="${url}" autocomplete="off">${field('csrf',u.csrf)}${body}</form>`;
const button = (title,kind='primary') => `<button class="btn btn-${kind}">${esc(title)}</button>`;
const ends = u => form(u,'/end',button('End session','ghost'));
function shell(u, title, body, sub='') {
  const brand = esc(BRAND.name);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>${u.client?esc(u.client.name)+' · ':''}${title} · ${brand}</title>
    <link rel="stylesheet" href="/app.css"><link rel="stylesheet" href="/personal.css"></head>
    <body class="personal"><div class="app"><aside class="rail">
    <a class="whoami" href="/"><img width="34" height="34" alt="" src="/agency-face.jpg"><div><strong>${u.client?esc(u.client.name):brand}</strong>${u.client?`<p class="sub">${brand}</p>`:''}</div></a>
    <nav><a href="/" ${title==='Connections'?'aria-current="page"':''}>Connections</a>
    ${u.client?`<a href="/w/${encodeURIComponent(u.client.profileId)}/inbox" ${title==='Social inbox'?'aria-current="page"':''}>Social inbox</a>`:''}
    ${u.client?[...providers].map(([p,n])=>`<a href="${pathFor(u.client,p)}" ${title===n?'aria-current="page"':''}>${mailIcon(p)} ${n}</a>`).join(''):''}</nav>
    <div class="privacy sub">Private session<br>On this computer</div></aside>
    <main class="main"><header class="topbar"><div class="titles"><h1 class="h1">${title}</h1>
    <p class="sub">${esc(sub || u.client?.name || 'Connect your own inbox')}</p></div>
    <div class="actions">${u.call?ends(u):''}</div></header>
    <div class="content">${u.error?note('danger','Check setup',u.error):''}${body}</div></main></div></body></html>`;
}
function bindClient(u,client) {
  Object.assign(u,{client:{...client,personalInbox:true},google:newSession(),microsoft:newSession()});
  u.google.csrf=u.microsoft.csrf=u.csrf;
}
function workspace(u, {tab='inbox',subtitle='',body='',actions='',counts={}}){
  const client=u.client;
  const html=views.app({
    client, clientList:[client], title:client.name, active:tab, tabsFor:client.profileId,
    subtitle, counts, actions:actions+ends(u), body:(u.error?note('danger','Check setup',u.error):'')+body
  });
  return html.replace(/<form\b[^>]*>/gi,m=>m+field('csrf',u.csrf))
    .replaceAll(field('csrf',u.csrf).repeat(2),field('csrf',u.csrf));
}
function getPortal(u) {
  if(!u.portal){
    const instance=createPortal({client:u.client,render:opts=>workspace(u,opts)});
    u.release=()=>instance._inbox.store.close();
    u.portal=instance.app;
  }
  return u.portal;
}
const scriptDigest=createHash('sha256').update(views.SCRIPT.slice(8,-9)).digest('base64');
function workspacePolicy(res){
  res.set('Content-Security-Policy',`default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'sha256-${scriptDigest}'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`);
}
function agencyList(u){
  const client=u.client;
  return views.app({title:'All clients',active:'/',clientList:[client],subtitle:'1 workspace in this session',
    body:`<section class="card card-body stack"><h2 class="h2">${esc(client.name)}</h2><div class="row row-wrap">
      <a class="btn btn-primary" href="/w/${client.profileId}/inbox">Open inbox</a>
      <a class="btn btn-secondary" href="/w/${client.profileId}/connections">Connections</a></div>
      <p class="sub">End this session to use another workspace.</p>${ends(u)}</section>`});
}
// Metadata only. Don't guess across mailboxes or bypass pending OAuth.
async function refreshAccounts(u, provider) {
  try {
    const profileId=u.client.profileId;
    u.accounts=await profileAccounts(u.call,profileId);
    u.accountsError=false;
    await Promise.all((provider?[provider]:[...providers.keys()]).map(async p=>{
      const s=u[p];
      const rows=u.accounts.filter(a=>a.platform===p);
      const ready=rows.filter(mailboxReady);
      s.unavailable=false;
      s.mailboxes=ready.map(a=>a.username);
      s.needsAccess=rows.length>0 && !ready.length;
      if(s.account){
        if(!ready.some(a=>a.id===s.account && a.username.trim().toLowerCase()===s.address)){
          u[p]=Object.assign(newSession(),{csrf:u.csrf,manual:true,mailboxes:s.mailboxes,needsAccess:s.needsAccess});
          u.error='The selected mailbox is no longer available. Check its connection before continuing.';
        }
        return;
      }
      try {
        if(s.pending){
          if(ready.some(a=>a.username.trim().toLowerCase()===s.address)){
            await act(s,'verify',{}, {profileId,provider:p,address:s.address,call:u.call,demo:false});
            s.login=null;
          }
        } else if(!s.manual && ready.length===1){
          const a=ready[0];
          await verifyMailbox(u.call,profileId,p,a.id,a.username);
          s.address=a.username.trim().toLowerCase();
          s.account=a.id;
        }
      } catch {
        if(!s.pending) s.unavailable=true;
      }
    }));
  } catch {
    u.accounts=[];
    u.accountsError=true;
  }
}

function mailOption(u,p,name){
  const s=u[p], addresses=s.mailboxes||[];
  const [kind,status,detail,action]=u.accountsError||s.unavailable ?
    ['warn','Status unavailable','Refresh to check this mailbox','Retry'] :
    s.account ? ['ok','Connected',s.address,'Open inbox'] :
    s.pending ? ['warn','Pending',s.address,'Finish sign-in'] :
    addresses.length ? ['ok','Connected',addresses.length===1?addresses[0]:addresses.length+' mailboxes','Choose mailbox'] :
    s.needsAccess ? ['warn','Check access','Email access needs verification','Review'] :
    ['neutral','Not connected','Connect '+name,'Set up'];
  return `<a class="mail-option mailbox-option" href="${pathFor(u.client,p)}">${mailIcon(p)}
    <div class="mailbox-info"><div class="row row-wrap"><strong>${name}</strong>${views.chip(kind,status)}</div>
    <p class="sub">${esc(detail)}</p></div><span>${action} →</span></a>`;
}

function connections(u){
  const base='/w/'+encodeURIComponent(u.client.profileId)+'/inbox';
  const social=(u.accounts||[]).filter(x=>!['google','microsoft'].includes(x.platform));
  const visible=new Set(['instagram','facebook','twitter','whatsapp','phone','sms','telegram','bluesky','reddit','imessage']);
  const accounts=social.filter(x=>visible.has(x.platform));
  const other=social.filter(x=>!visible.has(x.platform));
  return `<section class="connections">
    <div class="channel-head"><div><h2>Connections</h2><p class="sub">Choose a channel to open your inbox.</p></div><a class="btn btn-secondary btn-sm" href="/">Refresh status</a>
    <a class="btn btn-primary" href="${base}">Open social inbox →</a></div>
    <h3 class="label">Email</h3><div class="channel-grid">
    ${[...providers].map(([p,n])=>mailOption(u,p,n)).join('')}</div>
    <h3 class="label">Social inbox</h3>
    ${u.accountsError?note('warn','Social accounts unavailable','Check the profile or reload this page. You can still open email.'):''}
    <div class="channel-grid">${accounts.map(x=>`<a class="mail-option" href="${base}?ch=${encodeURIComponent(x.platform)}">${views.plogo(x.platform,'plogo-sm')}<div><strong>${esc(views.platformName(x.platform))}</strong><p class="sub">${esc(x.username)}</p></div><span>${x.status==='connected'?'Open':'Check connection'} →</span></a>`).join('')}</div>
    ${!accounts.length&&!u.accountsError?'<p class="sub">Connect a messaging account in Zernio, then reload this page.</p>':''}
    ${other.length?`<h3 class="label">Other accounts on this profile</h3><p class="sub">${other.map(x=>esc(views.platformName(x.platform))).join(' · ')}<br>These accounts don’t appear in this social inbox.</p>`:''}
    <p class="sub">Social replies send when you press Send reply. Email saves drafts for review. Ending your session leaves provider connections in place.</p></section>`;
}

function home(u){
  let body;
  if (!u.call) {
    body = `<div class="providers">${mailIcon('google')}${mailIcon('microsoft')}</div>
      <h2>Bring your inbox into Futuro Social</h2><p class="sub">Choose a Zernio profile, then connect Gmail or Outlook. Read messages and prepare replies for review.</p>
      ${form(u,'/setup',`<label>Zernio API key<input class="input" name="key" type="password" required maxlength="1024" autocomplete="off" placeholder="Paste your key here"></label>
      ${button('Find my profiles')}`)}
      <p class="sub">Use your own key with profile and account access. It stays in local server memory for one hour and goes only to Zernio. Keep this step off camera.</p>
      <a class="link-underline" href="https://docs.zernio.com/quickstart" rel="noopener noreferrer" target="_blank">Where to get a key ↗</a>`;
  } else if (!u.client) {
    body = `<h2>Choose your workspace</h2><p class="sub">Use the profile that owns the inbox. For a recording, use a test profile.</p>
      ${form(u,'/choose',`<label>Zernio profile<select class="input" name="profile" required>
      <option value="">Choose a profile</option>${u.profiles.map(p=>`<option value="${esc(p.profileId)}">${esc(p.name)} · ${esc(p.profileId.slice(-6))}</option>`).join('')}</select></label>${button('Continue')}`)}
      ${u.next?form(u,'/more',button('Load more profiles','ghost')):''}`;
  } else {
    return workspace(u,{tab:'connections',subtitle:'Workspace · Live accounts',body:connections(u)});
  }
  return shell(u,'Connections',`<section class="setup card">${body}</section>`);
}
function inbox(u,p){
  const client=u.client, s=u[p], address=s.address, name=providers.get(p), path=pathFor(client,p);
  if(u.accountsError||s.unavailable) return workspace(u,{subtitle:name+' · Email',body:
    `<section class="setup card">${mailIcon(p)}<h2>Check ${name} status</h2>
    <p class="sub">We couldn’t verify your mailbox. Try again before starting another connection.</p>
    <a class="btn btn-primary" href="${path}">Retry</a><a href="/">Back to connections</a></section>`});
  if(s.account) return emailPage({client,p,address,s,demo:false,personal:true,
    workspaceShell:({body})=>workspace(u,{body,subtitle:name+' · '+esc(address)})});
  const content=s.pending?`<h2>Finish signing in</h2>
    <p class="sub">Open ${name} sign-in and review the requested permissions. When Zernio shows the result, come back to this tab.</p>
    <a class="btn btn-primary" data-mail-authorization target="_blank" rel="noopener noreferrer" href="${path}/authorize">Sign in with ${name} ↗</a>
    ${form(u,path+'/verify',button('Verify connection','secondary'))}
    ${form(u,path+'/clear',button('Start over','ghost'))}`:
    `${s.mailboxes?.length?`<h2>Choose your ${name} mailbox</h2>
    ${s.mailboxes.map(a=>form(u,path+'/start',field('mode','existing')+field('address',a)+button(a,'secondary'))).join('')}
    <h3>Another mailbox</h3>`:`<h2>Connect ${name}</h2>`}
    ${s.needsAccess?note('warn','Check email access','Check the account status and email permission in Zernio before reconnecting.'):''}<p class="sub">Use your primary email address for ${esc(client.name)}. We’ll verify it before opening mail.</p>
    ${form(u,path+'/start',`<label>Mailbox address<input class="input" name="address" type="email" required maxlength="100" placeholder="you@example.com"></label>
    <button class="btn btn-primary" name="mode" value="connect">Connect ${name}</button>
    <button class="btn btn-secondary" name="mode" value="existing">Already connected? Use existing mailbox</button>`)}
    <p class="sub">A new connection can count toward your Zernio plan. Check your account limits first. Use the existing option to look up an inbox without starting a new connection.</p>`;
  return workspace(u,{subtitle:name+' · Email',body:`<div class="row row-wrap mail-filters"><a class="btn btn-ghost btn-sm" href="/w/${client.profileId}/inbox">Social inbox</a>${tabs(client,p)}</div><section class="setup card">${mailIcon(p)}${content}<a class="link-underline" href="/">Back to connections</a></section>`});
}

async function loadProfiles(call,cursor){
  const r=await call('/profiles',{limit:100,...(cursor?{cursor}:{})});
  const rows=r.data.filter(p=>profileIdOK(p.id)).map(p=>({profileId:p.id,name:p.name||'Workspace'}));
  if(!rows.length) throw new MailNotice('No profiles available. Create a profile in Zernio or check key permissions.');
  return {rows,next:r.pagination?.nextCursor};
}

// Serialize account discovery and mail actions per session. A navigation can
// abort the response without stopping the upstream call. Release on settlement
// of the work itself, even on failure, rather than on the response finish event.
function mailboxRoute(handler){
  return async (req,res,next)=>{
    const u=res.locals.u;
    const previous=u.mailTail;
    const {promise,resolve}=Promise.withResolvers();
    u.mailTail=promise;
    try {
      await previous;
      if(res.destroyed)return;
      if(u.ended||u.until<=Date.now())return res.redirect(303,'/');
      if(req.method==='POST')u.error=null;
      await handler(req,res);
    } catch(err){
      if(!res.destroyed)next(err);
    } finally {
      if(u.mailTail===promise)delete u.mailTail;
      resolve();
    }
  };
}

export function personalApp(makeCall=transport, owner=null) {
  const app=express(), sessions=new Map();
  const discard=id=>{
    const u=sessions.get(id);
    if(u){u.ended=true;u.release?.();}
    sessions.delete(id);
  };
  const expire=()=>{for(const [id,u] of sessions) if(u.until<=Date.now()) discard(id)};
  const timer=setInterval(expire,30000);timer.unref();
  app.locals.close=()=>{clearInterval(timer);for(const id of sessions.keys())discard(id)};
  app.disable('x-powered-by');
  app.use((req,res,next)=>{
    res.set({'Cache-Control':'private, no-store','Referrer-Policy':'same-origin','X-Frame-Options':'DENY',
      'Content-Security-Policy':"default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
    if(req.socket.remoteAddress!=='127.0.0.1'||req.headers.host!=='127.0.0.1:'+req.socket.localPort) return res.sendStatus(403);
    if(req.method==='POST'&&(req.headers.origin!=='http://'+req.headers.host || !req.is('application/x-www-form-urlencoded'))) return res.sendStatus(403);
    next();
  });
  app.use(express.static(fileURLToPath(new URL('../public/',import.meta.url)),{index:false}));
  app.use(express.urlencoded({extended:false,limit:'32kb',parameterLimit:10}));
  app.use((req,res,next)=>{
    expire();
    const name='futuro_'+req.socket.localPort;
    let id=req.headers.cookie?.split(/;\s*/).find(v=>v.startsWith(name+'='))?.slice(name.length+1);
    if(!sessions.has(id)){
      if(req.method!=='GET')return res.status(403).send('Session expired. Reopen Connections.');
      if(req.path!=='/')return res.redirect('/');
      if(sessions.size>=64)return res.sendStatus(429);
      id=randomUUID();sessions.set(id,{csrf:randomUUID(),until:Date.now()+limit});
      res.cookie(name,id,{httpOnly:true,sameSite:'strict',maxAge:limit,path:'/'});
    }
    const u=sessions.get(id);
    if(req.method==='POST'){
      if(u.csrf!==req.body.csrf)return res.sendStatus(403);
      if(req.path==='/end'){discard(id);res.clearCookie(name);return res.redirect(303,'/')}
      if(!req.path.startsWith('/w/'+u.client?.profileId+'/inbox/mail/')){
        if(u.busy)return res.sendStatus(409);
        u.busy=true;u.error=null;
        const unlock=()=>{u.busy=false};
        res.once('close',unlock);
      }
    }
    res.locals.u=u;
    if(owner && req.path==='/' && req.method==='GET' && owner.invite && req.query.open===owner.invite){
      const {client,key}=owner;
      owner.invite=null;owner.key=null;
      u.call=makeCall(key);u.withSocial=fn=>inInbox(u.client,key,fn);
      bindClient(u,client);
      return res.redirect(303, owner.openGmail ? pathFor(client,'google') : '/');
    }
    next();
  });
  app.get('/',mailboxRoute(async(req,res)=>{
    const u=res.locals.u;
    if(u.client)await refreshAccounts(u);
    if(u.client)workspacePolicy(res);
    res.send(home(u));
  }));
  app.use((req,res,next)=>{
    const u=res.locals.u;
    if(!u.client)return next();
    workspacePolicy(res);
    const prefix='/w/'+encodeURIComponent(u.client.profileId);
    if(req.method==='GET' && req.path==='/workspaces')return res.send(agencyList(u));
    if(req.method==='GET' && [prefix,prefix+'/connections'].includes(req.path))return res.redirect('/');
    if(req.path.startsWith(prefix+'/inbox/mail/'))return next();
    const agency=['/events','/prove-isolation'].includes(req.path);
    const report='/c/'+encodeURIComponent(u.client.profileId)+'/report';
    const inDesk=req.path.startsWith(prefix+'/') && /^(inbox|content|calendar|analytics|automations|report|accounts|posts)(\/|$)/.test(req.path.slice(prefix.length+1));
    if(!inDesk && !(req.method==='GET' && (agency||req.path===report||req.path.startsWith(report+'/'))))return res.sendStatus(404);
    if(req.method==='POST' && req.path.startsWith(prefix+'/inbox/') && !['/reply','/read','/reconcile'].some(path=>req.path===prefix+'/inbox'+path))return res.sendStatus(405);
    return u.withSocial(()=>getPortal(u)(req,res,next));
  });
  app.post(['/setup','/choose','/more'],async(req,res)=>{
    const u=res.locals.u;
    if(u.client)return res.sendStatus(409);
    if(req.path==='/choose'){
      const client=u.profiles?.find(p=>p.profileId===req.body.profile);
      if(!client)return res.sendStatus(403);
      bindClient(u,client);
    } else {
      const more=req.path==='/more';
      if(more?(!u.call||!u.next):!!u.call)return res.sendStatus(409);
      if(!more&&(typeof req.body.key!=='string'||!/^[!-~]{1,1024}$/.test(req.body.key.trim())))throw new MailNotice('Enter a valid Zernio API key.');
      const key=more?null:req.body.key.trim();
      const call=more?u.call:makeCall(key);
      const {rows,next}=await loadProfiles(call,u.next);
      if(!more)u.withSocial=fn=>inInbox(u.client,key,fn);
      Object.assign(u,{call,profiles:more?u.profiles.concat(rows):rows,next});
    }
    res.redirect(303,'/');
  });
  const root='/w/:profileId/inbox/mail/:provider';
  app.use(root,(req,res,next)=>{
    const u=res.locals.u,p=req.params.provider;
    if(!u.client||req.params.profileId!==u.client.profileId||!providers.has(p))return res.sendStatus(404);
    res.locals.back=pathFor(u.client,p);next();
  });
  app.get(root,mailboxRoute(async(req,res)=>{
    const u=res.locals.u,p=req.params.provider;
    await refreshAccounts(u,p);
    res.send(inbox(u,p));
  }));
  app.get(root+'/authorize',(req,res)=>{
    const s=res.locals.u[req.params.provider];
    if(!s.pending||!s.login)return res.redirect(303,res.locals.back);
    res.redirect(303,s.login);
  });
  app.post(root+'/:action',mailboxRoute(async(req,res)=>{
    const u=res.locals.u,p=req.params.provider,s=u[p];
    let action=req.params.action;
    if(action==='start'){
      if(s.pending||s.account)return res.redirect(303,res.locals.back);
      if(!['existing','connect'].includes(req.body.mode)||typeof req.body.address!=='string'||req.body.address.length>100)throw new MailNotice('Check the mailbox address and try again.');
      s.manual=true;s.address=req.body.address.trim().toLowerCase();action=req.body.mode;
    } else if(!['clear','verify','list','more','open','draft'].includes(action))return res.sendStatus(404);
    if(action==='clear'){
      u[p]=newSession();u[p].csrf=u.csrf;u[p].manual=true;
    }else{
      const login=await act(s,action,req.body,{profileId:u.client.profileId,provider:p,address:s.address,call:u.call,demo:false});
      s.login=s.pending?login:null;
    }
    res.redirect(303,res.locals.back);
  }));
  app.use((err,req,res,next)=>{
    if(!res.locals.u)return res.status(400).send('Invalid request');
    res.locals.u.error=err instanceof MailNotice?err.message:'Could not confirm this step. Check the connection or mailbox before retrying.';
    if(req.method==='GET')return res.status(502).send('Could not load this view. Return to Connections and try again.');
    res.redirect(303,res.locals.back||'/');
  });
  return app;
}
