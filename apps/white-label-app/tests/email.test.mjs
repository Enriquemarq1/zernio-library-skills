import test from 'node:test';
import assert from 'node:assert/strict';
import { act, newSession, transport } from '../inbox/email.js';
import { demoMailbox } from '../inbox/email-demo.js';
import { enabled, emailPage } from '../inbox/email-view.js';

function harness(provider='google',alter=(_path,value)=>value,demo=true){
  const s=newSession(), calls=[], profileId='test', address='test@example.test';
  const api=demoMailbox(profileId,provider,address);
  const call=async (...args)=>{calls.push(args);return alter(args[0],await api(...args),args[1])};
  const run=(action,data={})=>act(s,action,data,{provider,profileId,address,call,demo,returnURL:'http://localhost:3000/return'});
  const draft=()=>run('draft',{row:s.open.token,revision:s.open.revision,text:'Thank you.',accountId:'untrusted',to:'other@example.test'});
  async function open(){await run('connect');await run('list');await run('open',{row:s.messages[0].token})}
  return {run,open,draft,s,calls};
}
for (const provider of ['google','microsoft']){
  test(provider+' signed-in profile, cleaned message and draft without sending',async()=>{
    const {s,open,draft,calls,run}=harness(provider);
    await open();await draft();await draft();
    assert.deepEqual(calls[0][2].scopes,['email']);
    assert.equal(calls[0][2].platform,provider);
    assert.equal(calls.find(x=>x[0].startsWith('/email/messages/'))[1].clean,true);
    const posts=calls.filter(x=>x[2]);
    assert.deepEqual(posts.map(x=>x[0]),['/connections','/email/drafts']);
    assert.match(posts[1][3],/^reply-[a-f0-9]{64}$/);
    assert.deepEqual(posts[1][2],{accountId:s.account,inReplyTo:s.open.id,to:[{email:s.open.sender}],text:'Thank you.'});
    await run('clear');assert.equal(s.account,null);assert.equal(s.messages.length,0);
    await assert.rejects(run('list'),/Connect/);
  });
  test(provider+' live-shaped redirect requires an explicit verification step', async()=>{
    const {s,run}=harness(provider,undefined,false);
    assert.equal(await run('connect'),'https://zernio.com/');
    assert.ok(s.pending);assert.ok(!s.account);
    await assert.rejects(run('list'),/Connect/);
    await run('verify');assert.ok(s.account);
  });
}
for(const [field,v] of Object.entries({profileId:'another',username:'wrong@example.test',platform:'microsoft',isActive:false,needsReconnection:true,isEnabled:false,status:'parked'})){
  test('reject account with mismatched '+field, async()=>{
    const {run,s,calls}=harness('google',(path,r)=>path.startsWith('/accounts/')?{...r,[field]:v}:r);
    await assert.rejects(run('connect'),/match/);
    assert.ok(!s.account);assert.ok(!calls.some(([path])=>path.startsWith('/email')));
  });
}
test('unexpected sign-in URL refused',async()=>{
  const {run}=harness('google',(path,r)=>({...r,authUrl:'https://wrong.example.test/'}));
  await assert.rejects(run('connect'),/destination/);
});
test('no pending or disputed account can be read',async()=>{
  const {run}=harness('google',(p,r)=>p.startsWith('/connections/')?{...r,status:'awaiting_selection'}:r);
  await assert.rejects(run('connect'),/signing/);
});
test('refuse foreign row token and stale draft form',async()=>{
  const {open,run,s}=harness();
  await open();
  const selected=s.open.token;
  await assert.rejects(run('open',{row:'bogus'}),/Refresh/);
  assert.equal(s.open,null);
  await run('open',{row:selected});
  await assert.rejects(run('draft',{row:s.open.token,revision:'stale',text:'hi'}),/changed/);
});
test('refuse newer inbound email before draft',async()=>{
  const {open,draft,calls}=harness('google',(p,r,q)=>q?.from?{data:[{...r.data[0],id:'newer'}]}:r);
  await open();await assert.rejects(draft(),/latest/);
  assert.equal(calls.filter(x=>x[0]==='/email/drafts').length,0);
});
test('no draft to a different reply address',async()=>{
  const {open,draft}=harness('google',(p,r)=>({...r,replyTo:[{email:'other@example.test'}]}));
  await open();await assert.rejects(draft(),/different reply/);
});
test('no false saved state for mismatched receipt',async()=>{
  const {open,draft,s}=harness('google',(p,r)=>p==='/email/drafts'?{...r,threadId:'wrong'}:r);
  await open();await assert.rejects(draft(),/verify/);assert.equal(s.saved.size,0);
});
test('revocation purges visible mail',async()=>{
  let revoked=false;
  const {open,draft,s}=harness('google',(p,r)=>revoked?{...r,isActive:false}:r);
  await open();revoked=true;await assert.rejects(draft(),/match/);assert.equal(s.open,null);assert.equal(s.messages.length,0);
});
test('only permitted channels and plain text',async()=>{
  assert.equal(enabled({platforms:['instagram']},'google'),false);
  const {s,open}=harness();await open();s.open.text='<script>unsafe()</script>';
  const body=emailPage({client:{profileId:'test'},p:'google',s,address:'test@example.test',demo:true,workspaceShell:args=>args.body});
  assert.ok(body.includes('&lt;script&gt;'));assert.ok(!body.includes('<script>'));
});
test('transport sends the v2 draft with an idempotency key and hides errors',async()=>{
  const send=transport('dummy',async (url,opts)=>{
    assert.equal(String(url),'https://api.zernio.com/v2/email/drafts');
    assert.equal(opts.method,'POST');assert.equal(opts.headers['idempotency-key'],'unique');assert.equal(opts.redirect,'error');
    return new Response('sensitive',{status:402});
  });
  await assert.rejects(send('/email/drafts',{}, {text:'example'},'unique'),/Billing approval/);
});

for(const p of ['google','microsoft']){
  test(p+' renders verified conversation history and the saved reply as text',async()=>{
    const {s,run,draft}=harness(p,(path,r)=>{
      if(!path.startsWith('/email/threads/'))return r;
      const original=r.messages[0];
      return {...r,messages:[{...original,id:'previous',clean:{text:'Earlier <script>bad()</script>'}},original]};
    },false);
    await run('connect');await run('verify');await run('list');
    await run('open',{row:s.messages[0].token});
    const render=()=>emailPage({client:{profileId:'test'},p,s,address:'test@example.test',demo:false,workspaceShell:args=>args.body});
    assert.match(render(),/Earlier &lt;script&gt;/);
    assert.match(render(),/id="reply-text"/);
    await draft();
    assert.match(render(),/Reply saved this session/);
    assert.match(render(),/Thank you\./);
    assert.doesNotMatch(render(),/id="reply-text"/);
  });
}
test('rejects foreign conversation history and does not keep the previous reply open',async()=>{
  const {s,run}=harness('google',(path,r)=>path.startsWith('/email/threads/')?
    {...r,messages:[...r.messages,{...r.messages[0],accountId:'foreign'}]}:r,false);
  await run('connect');await run('verify');await run('list');
  await assert.rejects(run('open',{row:s.messages[0].token}),/did not match/);
  assert.equal(s.open,null);
});
test('thread unavailable still allows verified individual message',async()=>{
  const {s,run}=harness('google',(path,r)=>{
    if(path.startsWith('/email/threads/'))throw Error('unavailable');
    return r;
  },false);
  await run('connect');await run('verify');await run('list');
  await run('open',{row:s.messages[0].token});
  assert.ok(s.open.text);
  assert.equal(s.open.history,undefined);
});
