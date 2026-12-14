import fs from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createRequire} from 'node:module';
process.chdir(fileURLToPath(new URL('.',import.meta.url)));
const {buildSync}=createRequire(import.meta.url)('../../.art-tools/sculta-village/node_modules/esbuild');
const src=fs.readFileSync('../sculta-village/index.html','utf8');
const data=JSON.parse(src.match(/const WATERFRONT=(.*?),ASSET="/)[1]);
const model=fs.readFileSync('../sculta-village/harbor.glb').toString('base64');
const js=buildSync({entryPoints:['view.js'],bundle:true,format:'iife',minify:true,write:false}).outputFiles[0].text;
const html=fs.readFileSync('shell.html','utf8').replace('<!--credits-->',()=> '<!--'+fs.readFileSync('../../node_modules/three/LICENSE','utf8')+'-->')
.replace('<!--script-->',()=>'<script>const WATERFRONT='+JSON.stringify(data)+',ASSET="'+model+'";'+js.replaceAll('</script','<\\/script')+'</script>');
fs.writeFileSync('index.html',html);console.log('Offline viewer',html.length)
