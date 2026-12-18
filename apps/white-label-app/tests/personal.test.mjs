import test from 'node:test';
import assert from 'node:assert/strict';
import {personalApp} from '../inbox/personal.js';
import {demoMailbox} from '../inbox/email-demo.js';

async function setup(t,p='google',wrong=false){
  const address=p+'@example.test', profileId='clinic';
  const call=demoMailbox(profileId,p,wrong?'wrong@example.test':address);
  const events=[];
  const state={rows:[]};
  const account=await call('/accounts/'+profileId+'-'+p);
  const app=personalApp(key=>{
    assert.equal(key,'sample-key');
    return async (path,q,b,id)=>{
      events.push({path,q,b,id});
      await state.before?.(path);
      if(path==='/profiles')return {data:[{id:profileId,name:'Clinic'}]};
      if(path==='/accounts'&&!q.platform){
        if(state.offline)throw Error('offline');
        if(q.cursor==='mail')return {data:state.rows};
        const data=[{profileId,platform:'instagram',username:'clinic',status:'connected'}];
        return state.paged?{data,pagination:{hasMore:true,nextCursor:'mail'}}:{data:data.concat(state.rows)};
      }
      if(path==='/accounts/'+account.id && !state.rows.length)state.rows=[account];
      if(path==='/accounts')return {data:[{id:profileId+'-'+p,profileId,platform:p,username:address}]};
      return call(path,q,b,id);
    };
  });
  const srv=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>srv.once('listening',resolve));
  t.after(()=>{srv.close();app.locals.close()});
  const origin='http://127.0.0.1:'+srv.address().port;
  let cookie='',csrf;
  async function get(url,fields,code=200,signal){
    const r=await fetch(origin+url,{signal,redirect:'manual',headers:{cookie,origin},
      ...(fields?{method:'POST',body:new URLSearchParams({csrf,...fields})}:{})});
    const body=await r.text();
    assert.equal(r.status,code,url+' '+body.slice(0,100));
    assert.ok(!body.includes('sample-key'));
    cookie=r.headers.get('set-cookie')?.split(';')[0]??cookie;
    csrf=body.match(/name="csrf" value="([^"]+)"/)?.[1]||csrf;
    return code===303?r.headers.get('location'):body;
  }
  const post=(url,data={})=>get(url,data,303);
  assert.match(await get('/'),/Zernio API key/);
  await post('/setup',{key:'sample-key'});
  assert.match(await get('/'),/Clinic/);
  await post('/choose',{profile:profileId});
  const home=await get('/');
  assert.ok(home.includes('aria-label="Workspace sections"'));
  for (const tab of ['connections','content','calendar','analytics','inbox','automations','report'])
    assert.ok(home.includes('/w/clinic/'+tab+'"'),tab);
  assert.ok(home.includes('id="ws"'));
  assert.match(home,/Connect Gmail/);assert.match(home,/Connect Outlook/);
  const path='/w/clinic/inbox/mail/'+p;
  await get(path);
  return {get,post,path,events,address,state,account};
}
for(const p of ['google','microsoft']){
  test(p+' connect, confirm, read, edit draft, end session',async t=>{
    const {get,post,path,events,address}=await setup(t,p);
    await post(path+'/start',{mode:'connect',address});
    const connection=events.find(e=>e.path==='/connections');assert.equal(connection.b.platform,p);
    assert.deepEqual(connection.b.scopes,['email']);
    assert.equal(connection.b.redirectUrl,undefined);
    assert.match(await get(path),/Finish signing in[\s\S]*data-mail-authorization/);
    assert.equal(await get(path+'/authorize',null,303),'https://zernio.com/');
    await post(path+'/verify');
    assert.match(await get(path),/Load messages/);
    assert.ok(!events.some(x=>x.path==='/email/messages'));
    await post(path+'/list');
    const row=(await get(path)).match(/name="row" value="([^"]+)"/)[1];
    await post(path+'/open',{row});
    const open=await get(path);
    assert.ok(!open.includes('Thanks, Maya.'));
    const revision=open.match(/name="revision" value="([^"]+)"/)[1];
    await post(path+'/draft',{row,revision,text:'Will check.'});
    assert.match(await get(path),/Draft saved in/);
    assert.deepEqual(events.filter(x=>x.b).map(x=>x.path),['/connections','/email/drafts']);
    await post('/end');
    assert.match(await get('/'),/Zernio API key/);
  });
  test(p+' resume connected mailbox with no connection request',async t=>{
    const {get,post,path,events,address}=await setup(t,p);
    await post(path+'/start',{mode:'existing',address});
    assert.match(await get(path),/Load messages/);
    assert.ok(events.every(e=>!e.b));
    await post(path+'/clear');
    assert.match(await get(path),/Mailbox address/);
  });
  test(p+' stop before loading mail on address mismatch',async t=>{
    const {get,post,path,events,address}=await setup(t,p,true);
    await post(path+'/start',{mode:'existing',address});
    assert.match(await get(path),/No mail was opened/);
    assert.ok(!events.some(x=>x.path.startsWith('/email')));
  });
}

for(const p of ['google','microsoft']){
  test(p+' restores one verified mailbox on a fresh visit without opening mail',async t=>{
    const {get,path,events,state,account,address}=await setup(t,p);
    state.paged=true;
    state.rows=[account,{...account,profileId:'other',username:'private@example.test'}];
    const page=await get(path);
    assert.match(page,/chip-ok[^>]*>Connected/);
    assert.match(page,/Load messages/);
    assert.ok(page.includes(address));
    const home=await get('/');
    assert.ok(home.includes(address)&&home.includes('Open inbox'));
    assert.doesNotMatch(home,/private@example|Demo data/);
    assert.ok(events.every(e=>!e.b&&!e.path.startsWith('/email')));
    state.offline=true;
    assert.match(await get('/'),/Status unavailable/);
    assert.doesNotMatch(await get(path),/Load messages|Connected<|Connect Gmail/);
    state.offline=false;
    state.rows=[{...account,needsReconnection:true}];
    assert.match(await get('/'),/Check access/);
    assert.doesNotMatch(await get(path),/Load messages/);
  });
  test(p+' requires a choice for two addresses and ignores calendar-only access',async t=>{
    const {get,path,state,account}=await setup(t,p);
    state.rows=[{...account,requestedScopeAreas:['calendar']}];
    assert.match(await get('/'),/Check access/);
    assert.doesNotMatch(await get(path),/Load messages/);
    state.rows=[account,{...account,id:'second',username:'second@example.test'}];
    assert.match(await get('/'),/2 mailboxes/);
    const page=await get(path);
    assert.match(page,/Choose your/);
    assert.ok(page.includes('second@example.test'));
    assert.doesNotMatch(page,/Load messages/);
  });
  test(p+' completes pending sign-in on dashboard return only after connection check',async t=>{
    const {get,post,path,state,account,address,events}=await setup(t,p);
    await post(path+'/start',{mode:'connect',address});
    assert.match(await get('/'),/Finish sign-in/);
    state.rows=[account];
    assert.match(await get(path),/Load messages/);
    assert.ok(events.some(e=>e.path.startsWith('/connections/')));
    assert.equal(events.filter(e=>e.b).length,1);
  });
}

for(const interrupted of [false,true]){
  test('mail opens after '+(interrupted?'cancelling':'overlapping')+' a slow request',async t=>{
    const {get,post,path,state,account}=await setup(t);
    state.rows=[account];
    await get(path);
    await post(path+'/list');
    const tokens=[...(await get(path)).matchAll(/name="row" value="([^"]+)"/g)].map(m=>m[1]);
    const started=Promise.withResolvers(),release=Promise.withResolvers();
    const controller=new AbortController();
    state.before=async endpoint=>{
      if(!endpoint.startsWith('/email/'))return;
      state.before=null;
      started.resolve();
      await release.promise;
    };
    const first=get(path+'/open',{row:tokens[0]},303,controller.signal);
    await started.promise;
    if(interrupted){
      controller.abort();
      await assert.rejects(first,{name:'AbortError'});
      await new Promise(resolve=>setTimeout(resolve,30));
    }
    const next=post(path+'/open',{row:tokens[1]});
    setTimeout(release.resolve,50);
    assert.equal(await next,path);
    if(!interrupted)await first;
    const body=await get(path);
    assert.match(body,/id="reply-text"/);
    assert.match(body,/Updated brochure/);
    assert.ok(body.includes('name="row" value="'+tokens[1]+'"><input type="hidden" name="revision"'));
  });
}
