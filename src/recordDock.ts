// There is one record player. Moving it with the workspace preserves pointer
// handlers and keeps the meters and audio connected to the same hardware.
const recordDock=$('deck').closest('.dock'),crateFace=recordDock.parentElement
let deckSelection=null,deckSong=null,browsedLink=null
function recordDeckVisible(){
 return recordDock.isConnected&&(page==='studio'?!$('crate').hidden:
  page==='rack'&&device==='sniff'&&!!recordDock.closest('#recordSeat'))
}
function returnRecordDock(){
 // Browsing a playlist in Crates should not unload the last playable sleeve.
 if(browsedLink){browsedLink=null;drawCrate()}
 if(recordDock.parentElement===crateFace)return
 phono.leave()
 crateFace.append(recordDock)
 $('deck').dataset.dropRole='crate'
 $('deckRecord').hidden=true
 $('deckRecord').onchange=null
 drawCrate()
}
function mountRecordDock(){
 const seat=$('recordSeat')
 if(!seat||page!=='rack'||device!=='sniff')return
 if(recordDock.parentElement!==seat)seat.append(recordDock)
 $('deck').dataset.dropRole=p.target.pcm.length?'crate':'song'
 drawCrate()
}
function isDeckRecording(item){
 return !!item&&!item.isPlaylist&&!!(item.file?.size||item.asset?.pcm?.length)
}
function deckRows(items){
 // The menu follows project order. Keep real shelf indices for drag and drop.
 const project=new Map([p.target,...p.refs].map((asset,i)=>[asset,i]))
 const rank=row=>project.get(row.item.asset)??project.size
 return items.map((item,index)=>({item,index})).filter(row=>isDeckRecording(row.item))
  .sort((a,b)=>rank(a)-rank(b))
}
function resolveDeckSleeve(items,fallback,requested?:number){
 if(deckSong!==p.target.pcm){deckSelection=null;browsedLink=null;deckSong=p.target.pcm}
 const choice=items[requested]
 if(page!=='gallery')browsedLink=null
 if(choice){
  if(isDeckRecording(choice)){deckSelection=choice;browsedLink=null}
  else if(page==='gallery')browsedLink=choice.link
 }
 if(browsedLink){
  const index=items.findIndex(item=>item.link===browsedLink)
  if(index>=0&&!isDeckRecording(items[index]))return index
  browsedLink=null
 }
 // Remember only a deliberate choice. A late crate read or a reordered list
 // may change the index or add a file wrapper to an existing project asset.
 if(deckSelection){
  const index=items.findIndex(item=>isDeckRecording(item)&&(
   (deckSelection.file&&item.file===deckSelection.file)||
   (deckSelection.asset&&item.asset?.pcm===deckSelection.asset.pcm)))
  if(index>=0){deckSelection=items[index];return index}
  deckSelection=null
 }
 const first=deckRows(items)[0]
 if(!first?.item.asset&&isDeckRecording(items[fallback]))return fallback
 return first?.index??requested??fallback
}
function syncDeckMenu(items){
 const rows=deckRows(items)
 const index=rows.findIndex(row=>row.index===shelfAt),item=rows[index]?.item
 const list=$('deckRecord')
 if(list.options.length!==rows.length||rows.some(({item},i)=>list.options[i].text!==item.title)){
  list.replaceChildren(...rows.map(({item},i)=>new Option(item.title,String(i))))
 }
 list.hidden=rows.length<2
 list.selectedIndex=index
 list.title=item?.title||''
 list.onchange=()=>{
  const selected=rows[list.selectedIndex]
  if(selected)drawCrate(undefined,selected.index)
 }
 phono.select(item)
}
function spinSleeve(index:number){
 const item=sleeveItems()[index]
 if(!isDeckRecording(item))return notify('Choose a recording saved in Crates.')
 if(!recordDeckVisible())return
 drawCrate(undefined,index)
 if(!phono.on)phono.toggle()
}
