// Only used under the portal's built-in DEMO_MODE. No network or real account IDs.
export function demoMailbox(profileId,platform,username) {
  const accountId=profileId+'-'+platform;
  const conn={id:'sim-'+accountId,platform,profileId};
  const rows=(platform==='google' ? [
    ['Maya R.','Re: Your quote','Thanks for sending the quote. Friday would work better for me. Do you have anything in the morning?', 'Thanks, Maya. Let me check Friday morning and get back to you.'],
    ['Tom B.','Updated brochure','Can you share the new brochure before our meeting?', 'I’ll check which version is ready to share.'],
    ['Lena K.','Launch date','Do we have a launch date yet?', 'I’ll confirm the timeline and follow up.']
  ] : [
    ['Sam Lee','Campaign review','Could we move the review to Tuesday morning?', 'I’ll check the team’s calendar and get back to you.'],
    ['Alex Rivera','New creative','Are the new images ready to review?', 'I’ll check on the images and send you an update.']
  ]).map(([name,subject,text,sample],i)=>({
    id:accountId+'-'+i,threadId:'thread-'+accountId+'-'+i,provider:platform,accountId,
    from:{name,email:name.split(' ')[0].toLowerCase()+'@example.test'},subject,
    date:new Date(Date.now()-3600000*(i+1)).toISOString(),clean:{status:'stripped',text},sample
  }));
  return async (path,q={},body)=>{
    if(path==='/connections')return {...conn,status:'awaiting_authorization',authUrl:'https://zernio.com/'};
    if(path==='/connections/'+conn.id)return {...conn,status:'connected',accountIds:[accountId]};
    if(path==='/accounts/'+accountId)return {id:accountId,profileId,platform,username,status:'connected',isActive:true,needsReconnection:false,requestedScopeAreas:['email']};
    if(path==='/email/messages')return {data:rows.filter(r=>!q.from||r.from.email===q.from),pagination:{hasMore:false}};
    const selected=rows.find(r=>path==='/email/threads/'+r.threadId);
    if(selected)return {id:selected.threadId,accountId,provider:platform,messages:[selected]};
    const row=rows.find(r=>path==='/email/messages/'+r.id || body?.inReplyTo===r.id);
    if(!row)throw Error('Unknown fixture operation');
    if(path==='/email/drafts')return {id:'draft-'+row.id,accountId,provider:platform,threadId:row.threadId,kind:'reply',object:'draft',inReplyTo:row.id};
    return row;
  };
}
