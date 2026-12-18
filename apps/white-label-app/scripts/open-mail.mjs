import {spawn} from 'node:child_process';
import {personalApp} from '../inbox/personal.js';
const app=personalApp();
const server=app.listen(0,'127.0.0.1',()=>{
  const url='http://127.0.0.1:'+server.address().port+'/';
  console.log('Futuro Social · Private inbox · Open '+url+' on this computer. Close this window to stop.');
  if(!process.argv.includes('--open'))return;
  const [exe,args]=process.platform==='win32'?['rundll32.exe',['url.dll,FileProtocolHandler',url]]:
    process.platform==='darwin'?['open',[url]]:['xdg-open',[url]];
  spawn(exe,args,{windowsHide:true,stdio:'ignore'}).on('error',()=>console.log('Use the address above.'));
});
server.on('close',app.locals.close);
