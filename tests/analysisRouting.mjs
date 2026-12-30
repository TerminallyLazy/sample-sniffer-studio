import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'

const ts=name=>strip(readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8'))
const commands=ts('commands')
// Exercise parsing and routing with a loaded song. Stop at the chosen
// intake handler, before any audio is opened or an investigation starts.
const route=Function([
 ts('crates').split('function crateEmbed')[0],
 ts('collectionIndex').split('function collectionURL')[0],
 commands.slice(commands.indexOf('function prepConsole'),commands.indexOf("$('promptForm').onsubmit")),
 `
 const p={target:{pcm:new Float32Array(1)}},studioBridge={codexAvailable:true}
 const busy=false,story=false,analysisDefaults={credits:true}
 const linkBlocked=()=>'',audio=()=>{},$=()=>({})
 const receiveStudioLink=(track,role,raw)=>({role,id:track.id,start:track.start,raw})
 const launchInvestigation=raw=>({role:'current',raw})
 const openTitleLibrary=collection=>({role:'collection',collection})
 const openTransferDesk=()=>({role:'coverage'})
 const message=(text,role)=>({role,text})
 return runLocal
 `
].join('\n'))()

const id='a_bC1-23D45',video='https://youtu.be/'+id+'?t=1m23s&si=unused'
test('One video and explicit analysis requests open a new target with the original cue',()=>{
 for(const raw of [video,'Sniff this song '+video,'Please analyze '+video,
  'Astra, please analyse this track: '+video+'!','Investigate the song\n'+video,
  'Trace this '+video]){
  assert.deepEqual(route(raw),{role:'song',id,start:83,raw},raw)
 }
})
test('Comparison, current-song, reference and ambiguous requests keep the active song',()=>{
 for(const raw of ['Compare this song with '+video,'Analyze the current song using '+video,
  'Please analyze this reference '+video,'Listen to '+video,'Do not sniff this song '+video,
  'Analyze '+video+' against this song',video+' as a reference',
  'Sniff this song '+video+' https://youtu.be/b_bC1-23D45','Analyze '+video+' '+video]){
  assert.deepEqual(route(raw),{role:'current',raw},raw)
 }
})
test('Playlist and invalid links keep their existing routes',()=>{
 const playlist='PLabcdefghij'
 assert.deepEqual(route('https://youtube.com/playlist?list='+playlist),{role:'collection',collection:{playlist}})
 assert.equal(route('Please analyze https://youtu.be/invalid').role,'error')
})
test('Recording coverage opens from Console and one File menu entry without starting an analysis',()=>{
 assert.deepEqual(route('Recording coverage'),{role:'coverage'})
 const html=readFileSync(new URL('../src/index.html',import.meta.url),'utf8')
 const menu=html.split('id="fileActions"')[1].split('</div>')[0]
 const actions=[...menu.matchAll(/<button data-act="(\w+)"><i[^>]*><\/i>Recording coverage…<\/button>/g)]
 assert.equal(actions.length,1)
 const input=ts('input')
 const act=Function('openTransferDesk','const busy=false,getSel=()=>null;'+
  input.slice(input.indexOf('function act('),input.indexOf("document.addEventListener('click'"))+'\nreturn act')
 let opened=0
 act(()=>opened++)(actions[0][1])
 assert.equal(opened,1)
})
