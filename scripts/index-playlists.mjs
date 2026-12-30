// Run explicitly to update the starter title index. A failed read must
// never overwrite an existing complete index. No audio or embeds.
import {readFileSync,writeFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {collectionPage} from '../bridge/public-media.mjs'
const root=new URL('../src/',import.meta.url)
const code=stripTypeScriptTypes(readFileSync(new URL('collectionIndex.ts',root),'utf8'))
const {loadTitleGroup,indexTitleGroups}=Function(code+';return {loadTitleGroup,indexTitleGroups}')()
const groups=[]
for(const source of [{channel:'@Soulhawk'},{playlist:'PLc4b1iRQZV4iSMGC5ZdjSU8lesNA1XfWf'}]){
 const data=await loadTitleGroup(source,collectionPage,line=>console.log(line),new AbortController().signal)
 groups.push(data)
}
const index=indexTitleGroups(groups)
console.log(index.total,'entries',index.lists.size,'lists',index.videos.size,'unique videos')
writeFileSync(new URL('assets/collections.json',root),JSON.stringify(groups)+'\n')
