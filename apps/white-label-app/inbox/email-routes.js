import { randomUUID } from 'node:crypto';
import { currentKey } from '../workspace.js';
import { act, MailNotice, newSession, transport } from './email.js';
import { emailPage, enabled, pathFor } from './email-view.js';
import { demoMailbox } from './email-demo.js';

// This portal is single-operator. Never use a profile or account from a posted form.
export default function registerMail(app, {findClient, workspaceShell}) {
  const sessions = new Map();
  const root = '/w/:profileId/inbox/mail/:provider';
  const handler = async (req,res) => {
    res.set({'Cache-Control':'private, no-store','Referrer-Policy':'same-origin','X-Frame-Options':'DENY'});
    const client = findClient(req,res);
    if (!client) return;
    const p = req.params.provider;
    if (!enabled(client,p)) return res.sendStatus(404);
    const demo = process.env.DEMO_MODE === '1';
    const profileId = client.profileId;
    const address = demo ? p+'.'+(profileId==='demo_creator'?'creator':profileId)+'@example.test' : client.mailboxes?.[p];
    const page = pathFor(client,p);
    const port = req.socket.localPort;
    if (!['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress) ||
      !['localhost:'+port,'127.0.0.1:'+port].includes(req.headers.host)) return res.sendStatus(403);
    const origin='http://'+req.headers.host;
    const name='mail_'+port;
    const token=req.headers.cookie?.split(/;\s*/).find(v=>v.startsWith(name+'='))?.slice(name.length+1);
    for(const [id,item] of sessions) if(item.until<=Date.now())sessions.delete(id);
    let session=sessions.get(token);
    if(session && (session.address!==address || session.p!==p || session.profileId!==profileId))session=null;
    if(req.method==='POST'){
      if(req.headers.origin!==origin || !session || req.body?.csrf!==session.state.csrf) return res.sendStatus(403);
      if(!address)return res.sendStatus(409);
      const s=session.state;
      try{
        const call=demo?demoMailbox(profileId,p,address):transport(currentKey());
        const context={profileId,provider:p,address,returnURL:origin+page+'/return',call,demo};
        const redirect=await act(s,req.params.action,req.body,context);
        if (demo && req.params.action==='connect') await act(s,'list',{},context);
        s.problem=null;
        return res.redirect(303,redirect||page);
      }catch(e){
        s.problem=e instanceof MailNotice?e.message:'Could not confirm the request. Check the mailbox before retrying.';
        return res.redirect(303,page);
      }
    }
    if(req.path.endsWith('/return'))return res.redirect(303,page);
    if(!session){
      if(sessions.size>=128)return res.sendStatus(429);
      const sid=randomUUID();
      session={state:newSession(),profileId,p,address,until:Date.now()+3600000};
      if (demo && profileId==='demo_creator') {
        const context={profileId,provider:p,address,call:demoMailbox(profileId,p,address),demo:true};
        await act(session.state,'connect',{},context);
        await act(session.state,'list',{},context);
      }
      sessions.set(sid,session);
      res.cookie(name,sid,{httpOnly:true,sameSite:'lax',path:page,maxAge:3600000});
    }
    res.send(emailPage({client,p,s:session.state,address,demo,workspaceShell}));
  };
  app.get(root,handler);
  app.get(root+'/return',handler);
  app.post(root+'/:action',handler);
}
