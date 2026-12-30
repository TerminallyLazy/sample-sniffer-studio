import fs from 'node:fs';
import {browserSourceZip} from './scripts/browser-source.mjs'
import {browserModelSource} from './scripts/browser-models.mjs'
import {gzipSync} from 'node:zlib'
import {credits as musicCredits} from './bridge/credit-directory.mjs'
import {transferCommandZip} from './scripts/transfer-download.mjs'
import {transferStudioPage} from './tools/transfer-studio/build.mjs'
import {stripTypeScriptTypes} from 'node:module';
const read=path=>fs.readFileSync('src/'+path,'utf8');
const css=(read('styles.css')+'\n'+read('hardware.css')+'\n'+read('crates.css')+'\n'+read('desk.css')+'\n'+read('trace.css')+'\n'+read('strip.css')+'\n'+read('gallery.css')+'\n'+read('rack.css')+'\n'+read('fx.css')+'\n'+read('native.css')+'\n'+read('youtube.css')+'\n'+read('investigation.css')+'\n'+read('intake.css')+'\n'+read('trim.css')+'\n'+read('progress.css')+'\n'+read('motion.css')+'\n'+read('motionSvg.css')+'\n'+read('displays.css')+'\n'+read('reel.css')+'\n'+read('synthScope.css')+['connect','signalLens','monitor','matrix','sampleScope','rhythmScope','fxScreen','activity','sourceMap','navigation','mediaTube','turntable','instrumentPanel','machining','bench','tracePanel','passages','arrange','guide','recordingCatalog','sourceDesk','transferDesk'].map(n=>'\n'+read(n+'.css')).join('')).replace(/url\(([^)]+\.webp)\)/g,(_,f)=>'url(data:image/webp;base64,'+fs.readFileSync('src/assets/'+f).toString('base64')+')').replace(/url\(([^)]+\.woff)\)/g,(_,f)=>'url(data:font/woff;base64,'+fs.readFileSync('src/assets/'+f).toString('base64')+')');
const credits=fs.readdirSync('src/assets').filter(f=>f.endsWith('license.txt')).map(f=>f+'\n'+read('assets/'+f)).join('\n');
const worker=['dsp.js','forensics.js','passageScan.js','reconcile.js'].map(read).join('\n')+'\n'+read('music.js')+'\n'+read('analysis.js')+'\n'+read('worker.js')
const landmarkWorkerScript=['recordingCodec.js','landmarks.js','landmarkWorker.js'].map(read).join('\n')
new Function(landmarkWorkerScript)
const signatures=JSON.parse(read('assets/fingerprints.json'))
const jukebox=JSON.parse(read('assets/jukebox.json'))
// A release must carry the validated second measurement for every transfer.
{
 const data=JSON.parse(read('assets/jukebox-peaks.json'))
 const check=new Function(read('landmarks.js')+'\nreturn validateLandmarks')()
 if(data.format!=='studio-jukebox-peaks-1'||data.records.length!==jukebox.transfers.length)
  throw Error('Incomplete Jukebox sound peak catalog')
 const rows=new Map(data.records.map(row=>[row.id,row]))
 for(const file of jukebox.transfers){
  const peaks=rows.get(file.id)
  if(!peaks||peaks.sha256!==file.sha256)throw Error('Sound peaks belong to another transfer')
  check(peaks.landmarks,file.secs)
  file.landmarks=peaks.landmarks
 }
}
const signatureScript=['dsp.js','forensics.js','recordingCodec.js','landmarks.js','recordingScan.js'].map(read).join('\n')
new Function(signatureScript)
const creditData={artists:musicCredits.length,records:musicCredits.reduce((n,[,list])=>n+list.length,0),
 gzip:gzipSync(JSON.stringify(musicCredits),{level:9}).toString('base64')}
const code=[browserModelSource(),'const browserSourceBase64="'+browserSourceZip().toString('base64')+'";','const archiveCommandBase64="'+transferCommandZip().toString('base64')+'";','const archiveStudioBase64="'+Buffer.from(transferStudioPage()).toString('base64')+'";','const creditData='+JSON.stringify(creditData)+';', 'const builtInSignatures='+JSON.stringify(signatures).replaceAll('<','\\u003c')+';',
 'const jukeboxSignatures='+JSON.stringify(jukebox).replaceAll('<','\\u003c')+';',
 'const signatureScript='+JSON.stringify(signatureScript)+';',read('landmarks.js'),
 'const landmarkWorkerScript='+JSON.stringify(landmarkWorkerScript)+';',
 'const signatureWasm="'+fs.readFileSync('src/assets/signatures.wasm').toString('base64')+'";',
 'const scalarWasm="'+fs.readFileSync('src/assets/signatures-scalar.wasm').toString('base64')+'";',read('recordingCodec.js'),
 fs.readFileSync('bridge/signature-titles.mjs','utf8').replace(/^export /gm,''),
 'const startingCollections='+JSON.stringify(JSON.parse(read('assets/collections.json'))).replaceAll('<','\\u003c')+';', 'const icons='+read('assets/icons.json')+';', 'const workScript='+JSON.stringify(worker)+';',read('dsp.js'),read('music.js'),read('groove.js'),read('forensics.js'),read('vinyl.js'),...['project','state','spectrum','view','transport','files','guide','agent','browserReview','hardware','input','timeline','arrange','crates','bridge','modelClient','investigator/run','desk','console','strip','gallery','linkstore','tabmedia','youtube','fibers','trace','manual','connect','investigate','autoReferences','credits','catalog','jukebox','discovery','sourceLibrary','collectionIndex','collections','creditLibrary','browserCredits','sourceActivity','sourceDesk','transferPack','landmarkPass','stemFission','recordingCatalog','catalogSync','transferDesk','recordingEvidence','research','soundTools','citedPrints','engine','trim','rack','sniff','native','intake','unload','candidates','matrix','signalLens','monitor','mixScreen','sampleScope','rhythmScope','fxScreen','quickscan','progress','reel','synthScope','displays','traceData','perception','motionData','motionSvg','motion','mapViewport','passageLayout','sourceMap','passageEdit','sourceLinks','activity','navigation','nixie','grille','atmosphere','turntable','recordDock','commands'].map(n=>stripTypeScriptTypes(read(n+'.ts')))].join('\n');
new Function(code);
new Function(worker);
let output=read('index.html').replace('/* CSS */',()=>css).replace('/* SCRIPT */',()=>code.replaceAll('</script','<\\/script')).replace('<!-- LICENSES -->',()=>'<!--\n'+credits.replaceAll('--','- -')+'\n-->');
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/index.html',output);
console.log('Built dist/index.html • '+Math.round(output.length/1024)+' kB');
if(process.argv.includes('--host')){
 const {companionZip}=await import('./companion.mjs')
 const {pluginAuthSource}=await import('./scripts/plugin-auth.mjs')
 const calibration=fs.readFileSync('scripts/plugin-fixture.mjs','utf8').split('export async function pluginFixture')[0].replace(/^import .*$/gm,'').replace(/^export /gm,'')
 const example='function calibrationFile(){\n'+read('project.ts')+'\n'+calibration+'\nreturn serializeProject(calibrationProject())\n}\n'
 const context=read('exampleContext.js')
 new Function(context)
 if(!output.includes('/* EXAMPLE CONTEXT */'))throw Error('Missing example startup hook')
 const plugin=pluginAuthSource()+['pluginStorage','reviewerAccess','publicPlugin','publicPages','reviewCleanup'].map(x=>read(x+'.mjs')).join('\n')+'\n'+example+
  'const exampleContext='+JSON.stringify(context)+';\n'
 const manifest=fs.readFileSync('.openai/hosting.json','utf8');
 fs.mkdirSync('dist/server',{recursive:true});
 fs.mkdirSync('dist/.openai',{recursive:true});
 fs.writeFileSync('dist/.openai/hosting.json',manifest)
 const weights=Object.fromEntries(['stems','investigator'].flatMap(name=>JSON.parse(read(name+'/manifest.json')).shards.map(([digest,length])=>[digest,length])))
 const ui=output.split(creditData.gzip)
 if(ui.length!==2)throw Error('Expected a single credit directory.')
 const hostCatalog=['signature-titles','descriptor'].map(file=>fs.readFileSync('bridge/'+file+'.mjs','utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
 const preload='const studioCreditZip='+JSON.stringify(creditData.gzip)+';\n'+hostCatalog+'\n'+read('catalogHost.mjs')+'\n'
 const server=preload+plugin+'const studioWeights='+JSON.stringify(weights)+';\n'+read('modelHost.mjs')+'\nconst helperZip='+JSON.stringify(companionZip().toString('base64'))+';\n'+read('session.mjs')+'\nconst studioPage='+ui.map(x=>JSON.stringify(x)).join('+studioCreditZip+')+';\n'+read('serve.mjs')
 fs.writeFileSync('dist/server/index.js',server)
 fs.unlinkSync('dist/index.html')
}
