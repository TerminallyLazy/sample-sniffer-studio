import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import assert from 'node:assert/strict'

const src=stripTypeScriptTypes(readFileSync(new URL('../src/crates.ts',import.meta.url),'utf8'))
new Function(src)
const {parseCrateLink:parse, crateEmbed:embed,crateLink:link,blankCrate:blank,restoreCrates:restore,insertCrateTracks:add,changeCrateOrder:move}=new Function(
 src.split('let crateSessionOnly')[0]+';return {parseCrateLink,crateEmbed,crateLink,blankCrate,restoreCrates,insertCrateTracks,changeCrateOrder};'
)()
const v='a_B-1234567',w='b01-1234567',list='PL_Aabbccdd1234567890'
for(const input of [
 'https://www.youtube.com/watch?v='+v,'https://m.youtube.com/watch?v='+v,'music.youtube.com/watch?v='+v,
 'youtube.com/live/'+v,'youtube.com/shorts/'+v,'youtube-nocookie.com/embed/'+v,'youtu.be/'+v+'?si=abc'
]){
 const item=parse(input)
 assert.equal(item.id,v)
 assert.equal(item.isPlaylist,false)
 assert.equal(item.thumb,'https://i.ytimg.com/vi/'+v+'/hqdefault.jpg')
}
for(const bad of ['javascript:alert(1)','data:video/mp4,123','https://example.com/watch?v='+v,
 'https://youtube.com.evil.test/watch?v='+v,'https://evil.test@youtube.com/watch?v='+v,
 'https://youtube.com:8080/watch?v='+v,'https://youtu.be/abc','youtube.com/watch?v=%3Cimg%20src=x%3E',
 'https://youtube.com/playlist?list=../x','https://youtu.be/'+v+'/bad','https://www.youtube.com/shorts/'+v+'\\x'
])assert.equal(parse(bad),null,bad)
const one=parse('https://youtube.com/watch?v='+v+'&list='+list+'&t=1h2m3s')
const two=parse('https://youtu.be/'+w+'#t=13')
const group=parse('https://www.youtube.com/playlist?list='+list)
assert.equal(one.start,3723)
assert.equal(two.start,13)
assert.equal(one.isPlaylist,false)
assert.equal(group.isPlaylist,true)
assert.equal(parse('https://youtube.com/watch?v='+v+'&list='+list,true).id,list)
assert.deepEqual(parse(link(one)),one)
assert.deepEqual(parse(link(group)),group)
const origin='https://example.test'
const view=new URL(embed(one,origin,true)),queue=new URL(embed(group,origin))
assert.equal(view.origin,'https://www.youtube.com')
assert.equal(view.pathname,'/embed/'+v)
assert.equal(view.searchParams.get('start'),'3723')
assert.equal(view.searchParams.get('autoplay'),'1')
assert.equal(view.searchParams.get('origin'),origin)
assert.equal(queue.searchParams.get('listType'),'playlist')
assert.equal(queue.searchParams.get('list'),list)
assert.equal(queue.searchParams.has('autoplay'),false)
const c=blank('Digging')
assert.equal(c.current,-1)
assert.equal(add(c,[one,two,two,group]).length,3)
assert.equal(c.current,0)
move(c,0,1)
assert.equal(c.current,1)
assert.equal(c.tracks[c.current],one)
move(c,0,0)
assert.equal(c.tracks[c.current],one)
move(c,0,0)
assert.equal(c.tracks[c.current],group)
move(c,0,0)
assert.equal(c.current,-1)
const malicious={...one,thumb:'javascript:alert(1)'}
const data=restore(JSON.stringify({active:1,crates:[c,{name:'Second',current:4,tracks:[malicious,{id:'../bad'},two]}]}))
assert.equal(data.active,1)
assert.equal(data.crates[1].tracks.length,2)
assert.equal(data.crates[1].tracks[0].thumb,one.thumb)
assert.equal(data.crates[1].current,1)
assert.deepEqual(restore('corrupt'),restore(null))
assert.deepEqual(restore(JSON.stringify(data)),data)
console.log('Crates passed URL validation, timestamps, playlist embeds, deduplication, queue edits and storage recovery.')

// Simulate the official iframe callback surface offline. No YouTube requests.
let currentEvents,iframe,destroyed=0
class YoutubePlayer {
 constructor(frame,{events}){iframe=frame;currentEvents=events}
 getPlaylist(){return [v,'invalid',w]}
 destroy(){destroyed++}
}
const element=()=>({setAttribute(){},addEventListener(){},replaceChildren(){},appendChild(){}})
const elements={crateScreen:element(),crateExpand:element(),crateHint:element()}
const doc={createElement:element,body:{append(){}}}
const win={YT:{Player:YoutubePlayer},addEventListener(){}}
const net={onLine:true}
const app=new Function('document','window','navigator','location','localStorage','$','svg',
 src+';return {loadCratePlayer,stopCratePlayer,crateView,playlist:()=>crateVideoIds};')(
 doc,win,net,{origin,protocol:'https:'},{getItem:()=>null,setItem(){}},id=>elements[id],()=>'<svg></svg>')
const saved=app.crateView()
add(saved,[group,one])
app.loadCratePlayer()
await Promise.resolve()
assert.equal(new URL(iframe.src).searchParams.get('list'),list)
const previous=currentEvents
currentEvents.onReady({target:new YoutubePlayer(iframe,{events:previous})})
assert.deepEqual(app.playlist(),[v,w])
assert.equal(saved.tracks[0].thumb,one.thumb)
assert.equal(elements.crateExpand.disabled,false)
saved.current=1
app.loadCratePlayer(true)
await Promise.resolve()
assert.equal(destroyed,1)
assert.equal(new URL(iframe.src).searchParams.get('autoplay'),'1')
currentEvents.onError({data:150})
assert.match(elements.crateHint.textContent,/Embedding is blocked/)
previous.onReady({target:{}})
assert.match(elements.crateHint.textContent,/Embedding is blocked/)
net.onLine=false
app.loadCratePlayer()
assert.match(elements.crateScreen.innerHTML,/Offline/)
app.stopCratePlayer()
console.log('Mocked player callbacks passed playlist extraction, cover art, player replacement, stale events, blocked embeds and offline mode.')
