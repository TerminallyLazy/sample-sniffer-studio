import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'
const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const setup=Function([
 strip(read('state.ts').split('const getSlice=')[0]),
 strip(read('crates.ts').split('let crateSessionOnly')[0]),
 strip(read('gallery.ts').split('const crateMedia=')[0]),
 strip(read('hardware.ts').split('function sleeveItems()')[1].split('function dragSleeve')[0].replace(/^\s*\{/,'function sleeveItems(){')),
 strip(read('intake.ts')),strip(read('unload.ts')),
 `const noop=()=>{},notes=[],notify=s=>notes.push(s),dialog={open:false,close:noop},cratePanel={open:false}
 const studioFiles=new WeakMap(),crate=blankCrate(),crateView=()=>crate,rows=[],takes=new Map(),data=new Map()
 const localStorage={setItem:(k,v)=>data.set(k,v),getItem:k=>data.get(k)}
 const linkStore={ready:async()=>[...takes.values()],peek:(_,t)=>takes.get(t.id)}
 const crateMedia={ready:async()=>rows,items:()=>rows,add:async files=>{const added=newMediaRows('local',rows,files);rows.push(...added);return added}}
 const decode=async file=>{const a={id:id(),name:file.name,pcm:new Float32Array(44100)};studioFiles.set(a.pcm,file);return a}
 const newWork=()=>{busy=true;return ++generation},finishWork=()=>busy=false,cancelWork=message=>{throw Error(message)}
 const install=q=>{p=q;rememberSong()},resetSniff=noop,render=noop,localAudition={release:noop},linkBlocked=()=>'',stopSniff=noop
 let page='gallery',device='sniff',pending
 const selectDevice=d=>device=d,replaceAfterCheck=fn=>{pending=fn},estimateTakeMusic=noop
 const saveCrates=noop,drawCrate=noop,lookupCrateItems=noop,switchPage=d=>page=d
 const linkedTrackAction=(link,role)=>{notes.push({link,role})}
 return {project:()=>p,load:receiveStudioFiles,restore:restoreStudioSong,notes,crate,rows,dropRole:studioDropRole,link:receiveStudioLink,
   parse:parseCrateLink,promote:promoteReference,change:()=>dirty=true,go:()=>pending(),reset:()=>{p=empty();dirty=false}}
 `
].join('\n'))
const tone=name=>new File(['audio'],name+'.wav',{type:'audio/wav'})
test('Clean boot has no song, seed tracks, startup audio analysis or bundled demo',async()=>{
 const a=setup()
 await a.restore()
 assert.equal(a.project().target.pcm.length,0)
 assert.deepEqual(a.project().refs,[])
 assert.equal(a.rows.length+a.crate.tracks.length,0)
 const runtime=['commands.ts','state.ts','index.html','files.ts','worker.js','input.ts','hardware.ts','../build.mjs'].map(read).join('\n')
 assert.doesNotMatch(runtime,/Midnight Flip|Micro Flip|Try demo|makeDemo\(|demo\.js|sleeves\.webp|runAnalysis\(null/)
})
test('Multiple drops map first file to the song, deduplicate and preserve existing edits on reference import',async()=>{
 const a=setup(),song=tone('Song'),ref=tone('Recording')
 assert.equal(a.dropRole({dataset:{dropRole:'reference'}}),'song')
 await a.load([song,ref,ref],'song')
 const q=a.project()
 assert.equal(q.target.name,song.name)
 assert.deepEqual(q.refs.map(a=>a.name),[ref.name])
 assert.equal(a.dropRole({dataset:{dropRole:'reference'}}),'reference')
 q.clips.push({id:'edited'});a.change()
 await a.load([ref,tone('New')],'reference')
 assert.equal(a.project(),q)
 assert.equal(q.clips[0].id,'edited')
 assert.equal(q.refs.length,2)
 assert.equal(a.rows.length,3)
 a.promote(q.refs[0].id)
 assert.equal(a.project(),q)
 await a.go()
 assert.equal(a.project().target.name,ref.name)
 assert.deepEqual(a.project().refs.map(a=>a.name),[song.name,'New.wav'])
 a.reset()
 await a.restore()
 assert.equal(a.project().target.name,ref.name)
})
test('A new target leaves both pinned references and automatic matches in Crates',async()=>{
 const a=setup()
 await a.load([tone('First'),tone('Pinned'),tone('Discovered')],'song')
 a.project().refs[1].autoCrate=true
 await a.load([tone('Second')],'song')
 assert.deepEqual(a.project().refs.map(r=>r.name),[])
 assert.equal(a.rows.length,4)
})
test('Crate-only import stays out of the editor and an unanswered selection is left alone',async()=>{
 const a=setup()
 await a.load([tone('One'),tone('Two')],'crate')
 await a.restore()
 assert.equal(a.project().target.pcm.length,0)
 a.rows.shift()
 await a.restore()
 assert.equal(a.project().target.name,'Two.wav')
})
test('YouTube link drops reuse the same crate entry and select the correct deck',async()=>{
 const a=setup(),link=a.parse('https://youtu.be/AbcDEFG1234?t=7')
 await a.link(link,'reference')
 assert.equal(a.notes.at(-1).role,'song')
 await a.load([tone('One')],'song')
 await a.link(link,'reference')
 assert.equal(a.notes.at(-1).role,'source')
 assert.equal(a.crate.tracks.length,1)
 assert.equal(a.crate.tracks[0].start,7)
})
