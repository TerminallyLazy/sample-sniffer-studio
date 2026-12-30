import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {makeNoise,mix} from './signals.js'
import {checkTool} from '../bridge/tools.mjs'
import {collectionPage} from '../bridge/public-media.mjs'

const read=name=>readFileSync(new URL('../src/'+name,import.meta.url),'utf8')
const {scan,orderSoundPairs,describeSoundPairs,repeatSearchSpan,saveSourceVideos,videoPage,parseCollectionURL,collectionURL,
 indexTitleGroups,lookupTitles,matchedPlaylistTitles,recordingContent,rememberSearch}=Function([
 read('dsp.js'),read('forensics.js'),read('passageScan.js'),
 ...['collectionIndex.ts','research.ts','autoReferences.ts'].map(name=>stripTypeScriptTypes(read(name))),
 'const frame=s=>Math.round(s*44100);return {scan:passageScan.repeats,orderSoundPairs,describeSoundPairs,repeatSearchSpan,saveSourceVideos,videoPage,parseCollectionURL,collectionURL,indexTitleGroups,lookupTitles,matchedPlaylistTitles,recordingContent,rememberSearch}'
].join('\n'))()
const signal=new AbortController().signal
const groups=JSON.parse(read('assets/collections.json'))
const hz=44100
test('A blind repeat search hears reversal, pitch/speed shifts and polarity changes on the target clock',()=>{
 const noise=makeNoise(),source=noise(4),song=noise(34).map(x=>x*.07)
 for(const [at,speed] of [[1,1],[7,1],[16,1.25],[22,-1],[27,.9]])mix(song,at,source,1,1.5/Math.abs(speed),speed,at===27?-1:1)
 const original=song.slice(),pairs=scan(song)
 assert.deepEqual(original,song)
 for(const [at,speed] of [[7,1],[16,1.25],[22,-1]]){
  const pair=pairs.find(r=>Math.abs(r.again[0]-at)<.04)
  assert(pair)
  assert(Math.abs(pair.speed-speed)<.003)
  assert(Math.abs(pair.first[0]-1)<.04)
 }
 assert(pairs.some(r=>Math.abs(r.again[0]-27)<.05&&r.inverted))
 for(const {first:[a,b],again:[c,d]} of pairs)assert(0<=a&&a<b&&b<=c&&c<d&&d<=34)
 const ranked=orderSoundPairs(pairs,[{at:21,duration:3}])
 assert.deepEqual(ranked[0].overlap,[false,false])
 assert(ranked.at(-1).overlap.some(Boolean))
 assert.equal(pairs.length,ranked.length)
})
test('Independent noise, a constant and a short clip have no self-pairs',()=>{
 for(const signal of [makeNoise()(52),new Float32Array(hz*6).fill(.3),new Float32Array(200)])assert.deepEqual(scan(signal),[])
})
test('Research stores distinct canonical pages, strips invalid text and never changes recording references',()=>{
 const project={target:{youtube:{id:'xSdHina-fTk'}},refs:[]}
 const list=groups[1].lists[0]
 const media=list.rows[0]
 const hits=saveSourceVideos(project,[media,{...media,title:'less precise',channel:'',start:12},
  {id:'xSdHina-fTk',title:'Same song'},{id:'bad',title:'Invalid link'}])
 assert.equal(hits.length,1)
 assert.equal(project.sourceVideos[0].title,media.title)
 assert.equal(videoPage(hits[0]),'https://www.youtube.com/watch?v='+media.id+'&t=12')
 assert.deepEqual(project.refs,[])
 assert.equal(project.sourceVideos[0].url,undefined)
})
test('Playlist search is scoped to investigations and does not accept file paths or media options',async()=>{
 const query=(values,agent=true)=>checkTool('search_youtube',{revision:'current',query:'Beat Ballad',...values},agent)
 query({playlistsOnly:true,offset:8})
 assert.throws(()=>query({},false))
 for(const item of [{query:'~/Library'},{query:'http://example.org'},{offset:.1},{download:true},{query:'x\nx'}])assert.throws(()=>query(item))
 for(const entry of [{channel:'../bad'},{channel:'@a/other'},{playlist:'PLc4b1iRQ',channel:'@Soulhawk'},
  {playlist:'https://example.org'},{playlist:'PLc4b1iRQ',start:11},{playlist:'PLc4b1iRQ',format:'bestaudio'}]){
  await assert.rejects(collectionPage(entry,signal))
 }
})
test('Channel, current and legacy playlist links remain collections, never songs',()=>{
 for(const raw of ['https://example.org/@Soulhawk/playlists','https://user@youtube.com/playlist?list=PLc4b1iRQ','https://youtu.be/CIifBCvMemc','https://youtube.com/watch?v=CIifBCvMemc&list=PLc4b1iRQ','https://youtube.com/@bad%2Fpath/playlists']){
  assert.equal(parseCollectionURL(raw),null)
 }
 for(const s of [...groups.map(g=>g.source),{playlist:'PLD1FBD9217E360ACB'}])assert.deepEqual(parseCollectionURL(collectionURL(s)),s)
 assert.deepEqual(parseCollectionURL('https://youtube.com/@Soulhawk/playlists?view=1'),{channel:'@Soulhawk'})
})
test('The bundled title lists retain playlist membership and deduplicate actual uploads',()=>{
 const index=indexTitleGroups(groups)
 const rows=groups.flatMap(g=>g.lists.flatMap(l=>l.rows))
 assert.equal(index.videos.size,new Set(rows.map(r=>r.id)).size)
 assert(index.videos.size>1000)
 assert(index.lists.size>=13)
 for(const r of rows)assert.deepEqual(Object.keys(r).sort(),['channel','id','seconds','title'])
 const intrepids=lookupTitles(index,'Intrepids Just A Picture')
 assert.equal(intrepids[0].id,'CIifBCvMemc')
 assert(intrepids[0].playlists.some(p=>p.id===groups[1].source.playlist))
 assert.equal(lookupTitles(index,'otis leaville love uprising')[0].title,'Otis Leaville Love Uprising')
 assert.equal(lookupTitles(index,'Apollo 11 lunar surface EVA').length,0)
 assert.equal(matchedPlaylistTitles({name:'Transfer 049 [CIifBCvMemc]'},index)[0].id,'CIifBCvMemc')
 assert.equal(matchedPlaylistTitles({name:'Record 043'},index).length,0)
})
test('Incremental checks respond to changed samples, a new target and new cut positions',async()=>{
 const target=makeNoise()(4),a=makeNoise()(8),b=a.slice()
 b[90000]*=-1
 const first=await recordingContent(a)
 assert(first)
 assert.equal(first,await recordingContent(a.slice()))
 assert.notEqual(first,await recordingContent(b))
 rememberSearch(target,'case A').add(first)
 assert(rememberSearch(target,'case A').has(first))
 assert(!rememberSearch(target.slice(),'case A').has(first))
 assert(!rememberSearch(target,'case B').has(first))
 const source={a:{pcm:a},tracks:[{at:1,sourceStart:5,rate:1}]}
 rememberSearch(target,'case B').add(first)
 const quieter=rememberSearch(target,'case B',[source])
 assert(!quieter.has(first))
 quieter.add(first)
 assert(rememberSearch(target,'case B',[source]).has(first))
 source.tracks[0].rate=.98
 assert(!rememberSearch(target,'case B',[source]).has(first))
 rememberSearch(target,'case B',[source]).add(first)
 source.a.pcm=b
 assert(!rememberSearch(target,'case B',[source]).has(first))
 rememberSearch(target,'case B',[source]).add(first)
 assert(!rememberSearch(target,'case B').has(first))
})

test('Repeat review subtracts the union of measured times and separate fingerprint cues without promoting either to attribution',()=>{
 const pair={first:[0,6],again:[10,16],speed:1,inverted:false}
 const leads=[
  {print:5,possibleSameRecording:true,cues:[{start:0,end:20}]},
  {print:6,cues:[{start:1.1,end:2.5},{start:11,end:14}]},
  {print:7,cues:[{start:11.5,end:12.4}]}
 ]
 const direct=[{at:10,duration:2},{at:14,duration:3},{at:-5,duration:6.5},{at:1,duration:.8},{at:3.5,duration:.5}]
 const [r]=orderSoundPairs([pair],direct,leads)
 assert.deepEqual(r.overlap,[true,true])
 assert.deepEqual(r.unmapped,[[[1.8,3.5],[4,6]],[[12,14]]])
 assert.deepEqual(r.gaps,[[[2.5,3.5],[4,6]],[]])
 assert(r.needsLead)
 assert.deepEqual(r.listen,[4,6])
 assert.deepEqual(r.nearby.map(it=>it.print),[6,6,7])
 const [open]=orderSoundPairs([pair],[],leads.slice(0,1))
 assert.deepEqual(open.gaps,[[pair.first],[pair.again]])
 assert.equal(open.nearby.length,0)
 assert.equal(open.needsLead,true)
 const [edge]=orderSoundPairs([pair],[{at:0,duration:5.85},{at:9,duration:7}])
 assert.deepEqual(edge.gaps,[[[5.85,6]],[]])
 assert.equal(edge.needsLead,false)
 assert.deepEqual(pair,{first:[0,6],again:[10,16],speed:1,inverted:false})
})

test('A short uncovered gap keeps its own listening clock and offers just its containing occurrence for a sound search',()=>{
 const pair={first:[1,4],again:[8,11],speed:1,inverted:false}
 const gaps=[{at:1,duration:3},{at:8,duration:1.66},{at:10,duration:1}]
 const [brief]=describeSoundPairs({pairs:[pair]},gaps,true).pairs
 assert.deepEqual(brief.listen,[9.66,10])
 assert.deepEqual(brief.search,[8,11])
 assert.deepEqual(repeatSearchSpan(pair,[2,2.41]),[1,4])
 assert.deepEqual(repeatSearchSpan(pair,[9.5,10]),[9.5,10])
 assert.equal(repeatSearchSpan(pair,[5,5.2]),null)
 assert.equal(repeatSearchSpan({first:[0,.35],again:[4,4.35]},[0,.3]),null)
})

test('Astra hears unresolved repeats first without dropping other layers from the full map',()=>{
 const pairs=Array.from({length:20},(_,i)=>({first:[i*3,i*3+1],again:[i*3+1,i*3+2],speed:1,inverted:false}))
 const clues={pairs,catalog:{candidates:[{print:8,cues:[{start:0,end:44}]}]}}
 const full=describeSoundPairs(clues,[])
 assert.equal(full.totalPairs,20)
 assert.equal(full.pairs.length,20)
 assert.equal(full.needsLead,5)
 assert.equal(full.pairs[0].first[0],45)
 const preview=describeSoundPairs(clues,[],true)
 assert.equal(preview.totalPairs,20)
 assert.equal(preview.pairs.length,10)
 assert(preview.pairs.slice(0,5).every(row=>row.needsLead))
 assert.equal(preview.needsLead,5)
 assert(!('gaps' in preview.pairs[0]))
 assert.deepEqual(preview.pairs[0].listen,[45,46])
})
