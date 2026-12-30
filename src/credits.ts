// A credit gives us a named reference, never a waveform or source times.
// Keep it with the project until the recording is available. Only measured
// links feed the map paths, audition controls and coverage totals.
function creditWords(text){
 return text.normalize('NFKD').toLowerCase().replace(/\p{M}/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim()
}
function creditArtist(artist){return creditWords(artist).replace(/^the /,'').split(/ (?:ft|feat|featuring) /)[0]}
function creditKey(c){return creditArtist(c.artist)+'|'+creditWords(c.title)}
function creditedAudio(c,project){
 const named=project.refs.find(a=>c.asset&&a.id===c.asset)
 if(named)return named
 const linked=project.refs.filter(a=>a.youtube&&c.urls.some(link=>parseCrateLink(link)?.id===a.youtube.id))
 if(linked.length===1)return linked[0]
 // Match a complete artist AND title, in either tag order. A title
 // alone cannot distinguish two different recordings of the same song.
 const artist=creditArtist(c.artist),title=creditWords(c.title)
 if(!artist||!title)return
 const names=project.refs.filter(a=>{
  const file=creditWords(a.name).replace(/ (19|20)\d\d$/,'').split(/ (?:ft|feat|featuring) /)[0]
  return [artist,'the '+artist].some(name=>file===name+' '+title||file===title+' '+name||
    c.title.includes(':')&&file===name+' '+creditWords(c.title.slice(c.title.indexOf(':')+1)))
 })
 if(names.length===1)return names[0]
}
function missingCredits(project){
 return (project.credits||[]).filter(c=>!creditedAudio(c,project))
}
function recordCredit(project,{recording,confidence,urls}){
 if(!recording)return
 const {artist,title,asset}=recording
 const entry={artist:artist.trim(),title:title.trim(),confidence,urls:[...new Set(urls)],...(asset&&{asset})}
 if(asset&&!project.refs.some(a=>a.id===asset))throw Error('Use an attached reference ID or omit the asset.')
 const list=project.credits||[],key=creditKey(entry)
 const old=list.find(c=>creditKey(c)===key)
 if(old){
  entry.urls=[...new Set([...entry.urls,...old.urls])].slice(0,5)
  if(old.confidence==='published credit'&&confidence!=='published credit'){
   entry.confidence=old.confidence
   entry.urls=[...new Set([...old.urls,...entry.urls])].slice(0,5)
  }
  if(!asset&&old.asset&&project.refs.some(a=>a.id===old.asset))entry.asset=old.asset
 }else if(list.length>=128)throw Error('This project has 128 documented references.')
 project.credits=[entry,...list.filter(c=>c!==old)]
 return creditedAudio(entry,project)?.id
}
function creditRows(project){
 return missingCredits(project).map(c=>`<a class="creditRow" href="${esc(c.urls[0])}" target="_blank" rel="noreferrer noopener" title="${esc(c.artist+' — '+c.title)}">
  <span>${c.confidence==='published credit'?'Credit':'Lead'}</span><strong>${esc(c.artist)} — ${esc(c.title)}</strong><small>Audio needed</small>
 </a>`).join('')
}
function hasSourceMap(){
 return !!p.target.pcm.length
}
