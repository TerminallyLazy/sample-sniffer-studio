import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes as strip} from 'node:module'

const read=name=>readFileSync(new URL('../src/'+name+'.ts',import.meta.url),'utf8')
const hardware=strip(read('hardware').split('function cueSleeve')[0])
const dock=strip(read('recordDock'))
const crates=read('crates')
const cue=strip(crates.slice(crates.indexOf('function saveCrates('),crates.indexOf('function crateMessage('))+
 crates.slice(crates.indexOf('function cueTrack('),crates.indexOf('function addCrateLinks(')))

// Keep the real shelf, on-change, saved-track and dock handlers. The browser,
// persistence and audio device are isolated fakes. No media gets decoded.
const app=Function(`
 const window={},messages=[],notify=s=>messages.push(s),svg=()=>'',esc=s=>s
 const clamp=(n,lo,hi)=>Math.max(lo,Math.min(n,hi)),renderGallery=()=>{},localAudition={}
 const container=()=>({append(el){el.parentElement=this}})
 const face=container(),seat=container(),holder={parentElement:face,isConnected:true,
  closest:selector=>selector==='#recordSeat'&&holder.parentElement===seat?seat:null}
 const menu={options:[],replaceChildren(...rows){this.options=rows}}
 class Option{constructor(text,value){this.text=text;this.value=value}}
 const dom={deck:{dataset:{},closest:()=>holder},deckRecord:menu,recordSeat:seat,crate:{hidden:false},
  gallery:{hidden:true},shelf:{},recordTitle:{},crateName:{}}
 const $=id=>dom[id],$$=()=>[]
 const p={target:{pcm:new Float32Array(0),id:'target'},refs:[]}
 const crate={name:'Crate',tracks:[],files:[],current:-1},crateView=()=>crate
 const linkStore={peek:(_,track)=>track.saved},crateMedia={items:c=>c.files},studioFiles=new WeakMap()
 const localStorage={setItem(){}},crateLibrary={},crateStorageKey='test',cratePanel={open:true}
 const renderCrateQueue=()=>{},loadCratePlayer=()=>{}
 let page='studio',device='sniff',crateSessionOnly=false
 const phono={on:false,select(item){this.item=item},leave(){this.on=false},toggle(){this.on=!this.on}}
 ${hardware}
 ${cue}
 ${dock}
 return {p,crate,studioFiles,menu,dom,messages,phono,drawCrate,cycleSleeve,spinSleeve,cueTrack,
  chosen:()=>sleeveItems()[shelfAt],titles:()=>menu.options.map(o=>o.text),
  choose(i){menu.selectedIndex=i;menu.onchange()},
  instruments(){returnRecordDock();device='pads'},
  show(next){
   if(next!=='rack')returnRecordDock()
   if(page==='studio'&&next!=='studio')phono.leave()
   page=next;dom.gallery.hidden=page!=='gallery'
   if(page==='rack'){device='sniff';mountRecordDock()}
   if(page==='studio')phono.select(sleeveItems()[shelfAt])
  }
 }
`)
const asset=name=>({name,id:name,pcm:new Float32Array(1)})
const local=title=>({title,id:title,file:{size:1},art:0})
const link=title=>({title,id:title,start:0})

test('A single file loaded in Sniff replaces the empty Arrange sleeve across an Instruments visit',()=>{
 const a=app(),file=local('Deck calibration')
 a.drawCrate();a.show('rack')
 assert.match(a.dom.shelf.innerHTML,/emptyShelf/)
 a.p.target=asset('Deck calibration')
 a.crate.files.push(file)
 a.studioFiles.set(a.p.target.pcm,file.file)
 a.show('rack');a.instruments();a.show('rack');a.show('studio')
 assert.equal(a.phono.item.file,file.file)
 assert.equal(a.phono.item.asset,a.p.target)
 assert.match(a.dom.shelf.innerHTML,/Deck calibration/)
 assert.doesNotMatch(a.dom.shelf.innerHTML,/emptyShelf/)
 assert.match(a.dom.recordTitle.innerHTML,/Deck calibration.*1\/1/)
})

test('Visible sleeves update when a recording deep into a crate is renamed',()=>{
 const a=app()
 a.crate.files=Array.from({length:15},(_,i)=>local('Record '+i))
 a.show('rack')
 a.choose(12)
 a.crate.files[12].title='Renamed take'
 a.drawCrate();a.show('studio')
 assert.equal(a.phono.item.title,'Renamed take')
 assert.match(a.dom.shelf.innerHTML,/Renamed take/)
 assert.match(a.dom.recordTitle.innerHTML,/Renamed take.*13\/15/)
})

test('Target, project references and remaining saved recordings share one ordered menu',()=>{
 const a=app(),song=asset('Song'),one=asset('One'),two=asset('Two'),file=local('File'),bound=local('Bound')
 a.crate.tracks.push(link('Unsaved'),{...link('List'),isPlaylist:true})
 a.crate.current=0
 a.crate.files.push(file,bound)
 a.p.target=song;a.p.refs=[one,two];a.studioFiles.set(two.pcm,bound.file)
 const before=structuredClone(a.p)
 a.drawCrate()
 assert.equal(a.phono.item.asset,song)
 a.show('rack')
 assert.deepEqual(a.titles(),['Song','One','Bound','File'])
 assert.equal(a.menu.selectedIndex,0)
 assert.equal(a.menu.hidden,false)
 a.choose(2)
 assert.equal(a.phono.item.file,bound.file)
 assert.equal(a.phono.item.asset,two)
 assert.equal(a.phono.on,false)
 a.show('studio')
 assert.equal(a.phono.item.asset,two)
 assert.equal(a.chosen().file,bound.file)
 assert.match(a.dom.recordTitle.innerHTML,/Bound/)
 assert.equal(a.crate.current,0)
 assert.deepEqual(a.p,before)
})

test('Arrange selection survives both directions, late crate reads, rename and changed reference order',()=>{
 const a=app(),song=asset('Song'),one=asset('One'),file=local('Personal')
 a.p.target=song;a.p.refs=[one];a.crate.files.push(file)
 a.drawCrate()
 a.cycleSleeve(-1)
 assert.equal(a.chosen().file,file.file)
 a.show('rack')
 assert.equal(a.phono.item.file,file.file)
 a.crate.files.unshift(local('Another'))
 a.crate.name='Renamed'
 a.p.refs.unshift(asset('Two'))
 a.drawCrate()
 assert.deepEqual(a.titles(),['Song','Two','One','Another','Personal'])
 assert.equal(a.menu.selectedIndex,4)
 a.show('studio')
 assert.equal(a.phono.item.file,file.file)
 a.p.target=asset('Song') // Same ID and title, different recording.
 a.drawCrate()
 assert.equal(a.phono.item.asset,a.p.target)
 a.show('rack')
 assert.equal(a.menu.selectedIndex,0)
})

test('Explicit file picks, removal, and late attachment of a file to a reference keep the sleeve valid',()=>{
 const a=app(),ref=asset('Ref'),other=local('Other')
 a.p.target=asset('Song');a.p.refs=[ref]
 a.show('rack')
 a.choose(1)
 const file=local('Saved')
 a.crate.files.push(file)
 a.studioFiles.set(ref.pcm,file.file)
 a.drawCrate()
 assert.equal(a.phono.item.file,file.file)
 assert.equal(a.menu.title,'Saved')
 a.crate.files.push(other);a.drawCrate(other.id)
 assert.equal(a.phono.item.file,other.file)
 a.crate.files.pop();a.drawCrate()
 assert.equal(a.phono.item.asset,a.p.target)
})

test('The gallery can browse metadata without stranding either deck on an unplayable entry',()=>{
 const a=app(),saved=local('Saved')
 a.p.target=asset('Song')
 a.crate.tracks.push(link('Metadata'),{...link('Playlist'),isPlaylist:true},{...link('Take'),saved})
 a.drawCrate()
 a.cycleSleeve(1)
 assert.equal(a.phono.item.file,saved.file)
 a.show('gallery')
 a.cycleSleeve(-1)
 assert.equal(a.chosen().isPlaylist,true)
 a.drawCrate()
 assert.equal(a.chosen().isPlaylist,true)
 a.show('studio')
 assert.equal(a.phono.item.file,saved.file)
 a.show('rack')
 a.choose(0);a.cueTrack(2)
 assert.equal(a.phono.item.file,saved.file)
 a.cueTrack(0)
 assert.equal(a.phono.item.file,saved.file)
 assert.equal(a.crate.current,0)
})

test('With no active project, a cued saved take wins over another file but never over a new song',()=>{
 const a=app(),first=local('First'),second=local('Second')
 a.crate.tracks.push({...link('First'),saved:first},{...link('Second'),saved:second})
 a.crate.current=1
 a.show('rack')
 assert.equal(a.phono.item.file,second.file)
 a.p.target=asset('Song')
 a.drawCrate()
 assert.equal(a.phono.item.asset,a.p.target)
 assert.equal(a.crate.current,1)
})

test('A dragged record uses its shelf index even when the menu sorts it differently',()=>{
 const a=app(),file=local('Other')
 a.crate.files.push(file);a.crate.tracks.push(link('Metadata'));a.p.target=asset('Song')
 a.show('rack')
 a.spinSleeve(0)
 assert.equal(a.messages.length,1)
 assert.equal(a.phono.on,false)
 a.spinSleeve(1)
 assert.equal(a.phono.on,true)
 assert.equal(a.menu.selectedIndex,1)
 assert.equal(a.phono.item.file,file.file)
 a.show('studio')
 assert.equal(a.chosen().file,file.file)
 a.spinSleeve(2)
 assert.equal(a.phono.item.asset,a.p.target)
 a.show('rack')
 assert.equal(a.menu.selectedIndex,0)
})

test('Empty and metadata-only shelves acquire a playable file, then prefer available project audio',()=>{
 const a=app()
 a.drawCrate();a.show('rack')
 assert.equal(a.menu.selectedIndex,-1)
 assert.equal(a.menu.hidden,true)
 assert.equal(a.phono.item,undefined)
 a.crate.tracks.push(link('Metadata'))
 a.drawCrate()
 assert.deepEqual(a.titles(),[])
 a.crate.files.push(local('First'))
 a.drawCrate()
 assert.equal(a.menu.title,'First')
 assert.equal(a.menu.hidden,true)
 a.p.refs.push(asset('Ref'));a.drawCrate()
 assert.equal(a.menu.title,'Ref')
 a.p.target=asset('Song');a.drawCrate()
 assert.equal(a.menu.title,'Song')
})
