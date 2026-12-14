import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

export async function checkServer(pkg,out){
  await readFile(path.resolve(pkg,'bin/sculta-mcp.mjs'));
  await mkdir(out,{recursive:true});
  const child=spawn(process.execPath,[path.resolve(pkg,'bin/sculta-mcp.mjs')],{cwd:out,windowsHide:true,stdio:['pipe','pipe','inherit']});
  const rl=createInterface({input:child.stdout}),it=rl[Symbol.asyncIterator]();
  let id=0;
  const send=m=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',...m})+'\n');
  const call=async(method,params)=>{
    send({id:++id,method,params});
    for(;;){
      const {done,value}=await it.next();
      if(done)throw Error('Sculta MCP closed before reply');
      const msg=JSON.parse(value);
      if(msg.id!==id)continue;
      if(msg.error||msg.result?.isError)throw Error(JSON.stringify(msg.error||msg.result.content).slice(0,500));
      return msg.result;
    }
  };
  const timer=setTimeout(()=>child.kill(),30000);
  try{
    const info=await call('initialize',{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'game-dev-team',version:'1.0'}});
    send({method:'notifications/initialized',params:{}});
    const names=(await call('tools/list',{})).tools.map(t=>t.name);
    for(const n of ['eval','inspect','tx','export'])assert.ok(names.includes(n));
    const result=await call('tools/call',{name:'eval',arguments:{code:'plinth = box(1,1,0.25) | bevel(vertical,0.06) | move(0,0,0.125)',strict:true,scene:true,out:['plinth.glb']}});
    const inspect=await call('tools/call',{name:'inspect',arguments:{part:'plinth'}});
    const b=await readFile(path.join(out,'plinth.glb'));
    assert.equal(b.toString('ascii',0,4),'glTF');
    assert.equal(b.readUInt32LE(8),b.length);
    const report={server:info.serverInfo,protocol:info.protocolVersion,tools:names,bytes:b.length,eval:result.content[0].text,inspect:inspect.content[0].text};
    await writeFile(path.join(out,'mcp.json'),JSON.stringify(report,null,2));
    console.log('Sculta MCP',report.server,names,report.bytes);
  }finally{clearTimeout(timer);rl.close();child.stdin.end();child.kill()}
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const usage = "Usage: node skills/asset-3d-pipeline/scripts/sculta-mcp-check.mjs PACKAGE_DIR [OUTPUT_DIR]";
  if (process.argv.length === 2 || process.argv.slice(2).some(arg => arg === "--help" || arg === "-h")) {
    console.log(usage);
  } else {
    try {
      if (process.argv[2].startsWith("-") || process.argv.length > 4) throw Error(usage);
       await checkServer(process.argv[2]||'.art-tools/sculta/node_modules/sculta-3d',path.resolve(process.argv[3]||'out/sculta-lab/mcp'));
    } catch (err) {
      const message = String(err?.message ?? err).split(/\r?\n/, 1)[0];
      console.error("Sculta mcp-check: " + message);
      process.exitCode = 3;
    }
  }
}
