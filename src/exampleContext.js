// Loaded inside the studio closure for /demo/studio only. Use transient
// preferences and keep the example away from saved media and directory handles.
const localStorage=(()=>{
 const values=new Map()
 return {getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,String(v)),removeItem:k=>values.delete(k)}
})()
const indexedDB={open(name,v){return window.indexedDB.open('tide-pool-example-'+name,v)}}
const studioExample=(()=>{
 const css=document.createElement('style')
 css.textContent='#tabs [data-page="gallery"],#fileActions>*:not([data-act=chatReview]):not([data-act=save]),#mast .analysisActions{display:none!important}'
 document.head.append(css)
 const exit=document.createElement('form')
 exit.method='post'
 exit.action='/demo/logout'
 exit.innerHTML='<button class="dbtn" type="submit" title="End this demo and remove its shared excerpts">End demo</button>'
 document.querySelector('#mast .actions').append(exit)
 document.title='Tide Pool · Sample Sniffer'
 const block=e=>{
  e.preventDefault()
  e.stopImmediatePropagation()
  notify('This demo uses Tide Pool only.')
 }
 document.addEventListener('click',e=>{if(e.target.closest('input[type=file]'))block(e)},true)
 document.addEventListener('drop',block,true)
 let original=[]
 async function open(){
  const work=newWork()
  try{
   const response=await fetch('/Tide-Pool.sniff',{credentials:'omit'})
   if(!response.ok)throw Error()
   const data=await deserializeProject(new File([await response.blob()],'Tide-Pool.sniff'))
   if(work!==generation)return
   original=[data.target,...data.refs].map(item=>item.pcm)
   finishWork()
   install(data)
   document.querySelector('#tabs [data-page="map"]').click()
   notify('Choose File → ChatGPT review to share Tide Pool.',5200)
  }catch{
   if(work===generation)cancelWork('Could not open Tide Pool. Reload to try again.')
  }
 }
 return {open,current:()=>original.length===4&&p.refs.length===3&&[p.target,...p.refs].every((item,i)=>item.pcm===original[i])}
})()
