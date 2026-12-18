#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';

const root=fileURLToPath(new URL('../',import.meta.url));
const windows=process.platform==='win32', mac=process.platform==='darwin';
const run=(exe,args)=>spawnSync(exe,args,{encoding:'utf8',timeout:15000,windowsHide:true});
const read=file=>JSON.parse(fs.readFileSync(path.join(root,file),'utf8'));
export function pythonBin(){
  const home=path.join(os.homedir(),'.local/share/game-dev-team/qa-venv');
  const bin=windows?'Scripts/python.exe':'bin/python3';
  const choices=process.env.PYTHON_BIN?[process.env.PYTHON_BIN]:
    [process.env.VIRTUAL_ENV&&path.join(process.env.VIRTUAL_ENV,bin),path.join(home,bin),'python3','python'];
  return choices.find(exe=>exe&&run(exe,['--version']).status===0);
}
export function blenderBin(){
  if(process.env.BLENDER_BIN)return process.env.BLENDER_BIN;
  if(mac&&fs.existsSync('/Applications/Blender.app/Contents/MacOS/Blender'))return '/Applications/Blender.app/Contents/MacOS/Blender';
  if(windows){
    const base=path.join(process.env.ProgramFiles||'C:/Program Files','Blender Foundation');
    if(fs.existsSync(base)){
      const file=fs.readdirSync(base).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))
        .map(d=>path.join(base,d,'blender.exe')).find(f=>fs.existsSync(f));
      if(file)return file;
    }
  }
  return 'blender';
}
export function chromeBin(){
  return process.env.CHROME_PATH||(mac?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':
    windows?'C:/Program Files/Google/Chrome/Application/chrome.exe':'/usr/bin/google-chrome');
}
async function diagnose(strict,installed){
  const checks=[];
  function check(name,value,match=true,optional=false){
    checks.push({name,value:value??null,required:!optional||strict,status:!value?'missing':match?'ok':'mismatch'});
  }
  const [major,minor]=process.versions.node.split('.').map(Number);
  check('node',process.version,major>20||major===20&&minor>=6);
  const pkg=read('package.json');
  for(const [name,version] of Object.entries({...pkg.dependencies,...pkg.devDependencies})){
    const file='node_modules/'+name+'/package.json';
    const found=fs.existsSync(path.join(root,file))?read(file).version:null;
    check(name,found,found===version);
  }
  const py=pythonBin();
  check('python',py&&run(py,['--version']).stdout.trim());
  for(const line of fs.readFileSync(path.join(root,'scripts/qa-requirements.txt'),'utf8').trim().split(/\r?\n/)){
    const [name,want]=line.split('==');
    const version=py&&run(py,['-c','import importlib.metadata as m,sys;print(m.version(sys.argv[1]))',name]);
    const actual=version?.status===0?version.stdout.trim():null;
    check(name,actual,actual===want);
  }
  const b=run(blenderBin(),['--version']);
  check('Blender',b.status===0?b.stdout.split(/\r?\n/)[0]:null,true,true);
  check('Chrome',fs.existsSync(chromeBin())?chromeBin():null,true,true);
  const fx='.art-tools/pixelfx/', marker=fx+'GAMDEV_SOURCE.json';
  const source=fs.existsSync(path.join(root,marker))?read(marker):null;
  check('PixelFX',source?.revision,source?.repo==='patch-gg/pixelfx'&&source.revision==='a84159688af3ca37a4be05a0d422b94451b2e24e'&&
    fs.existsSync(path.join(root,fx+'tools/lib/fxlib.mjs')),true);
  if(installed){
    const {inspectInstallations}=await import('./check-plugin-version.mjs');
    const r=inspectInstallations(process.cwd(),{source:root,harness:'both'});
    for(const name of ['claude','codex']){
      const entries=r.installations.filter(i=>i.harness===name);
      check(name,entries.length&&!entries.some(i=>i.code===3)?entries.map(i=>i.version).join(','):null,
        entries.every(i=>i.code===0&&i.enabled!==false));
    }
  }
  const exit=checks.some(c=>c.required&&c.status==='mismatch')?1:checks.some(c=>c.required&&c.status==='missing')?3:0;
  return {platform:process.platform,arch:process.arch,checks,exit};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  try{
    const {values:v}=parseArgs({options:{strict:{type:'boolean'},installed:{type:'boolean'}}});
    const report=await diagnose(v.strict,v.installed);
    console.log(JSON.stringify(report,null,2));process.exitCode=report.exit;
  }catch(e){console.error(e.message);process.exitCode=3}
}
