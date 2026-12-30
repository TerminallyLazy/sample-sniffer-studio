// Shared allow-list for stdio MCP and the Responses API. Never expose the DOM,
// filenames, request URLs, arbitrary JavaScript or disk paths as tools.
const object = (properties, required = []) => ({type:'object', properties, required, additionalProperties:false})
const choice = (...values) => ({type:'string', enum:values})
const number = (minimum, maximum) => ({type:'number', minimum, maximum})
const bool = {type:'boolean'}
const ident = {type:'string', minLength:1, maxLength:96}
const revision = {...ident, description:'Current revision returned by inspect_studio.'}
const patch = object({
  op:choice('set','insert','duplicate','remove','split'),
  clip:ident, slice:ident, at:number(0,1800), reverse:bool, mute:bool, solo:bool,
  pitch:number(-12,12), rate:number(.25,2.5), gain:number(0,3.98),
  trimStart:number(0,1800), trimEnd:number(0,1800), fade:number(0,.2)
},['op'])
const tool = (name,description,inputSchema,readOnlyHint=false) =>
  ({name,description,inputSchema,annotations:{readOnlyHint,openWorldHint:false,...(name==='find_fingerprint'&&{openWorldHint:true}),...(!readOnlyHint&&{destructiveHint:['arrange','history','program_rack','unload_recordings'].includes(name)})}})

export const tools = [
  tool('inspect_studio','Inspect the current session, visible devices, controls, timeline clips, source slices and workspace.trace state. In an investigation, use checkpoint and sourceLinks when present. Target is the producer’s submitted song. Compare each measured candidate asset against that fixed target. Times in seconds. Page through both lists with offset in steps of 64. Evidence is approximate. No audio is included.',
    object({offset:{type:'integer',minimum:0,maximum:4096}}),true),
  tool('listen_chop','Retrieve up to three seconds per WAV of this clip in target, raw and rebuilt form. Requires producer audio access.',
    object({clip:ident},['clip']),true),
  tool('transport','Use the studio transport. Set playback mode on play or mode. Seek requires at. Loop selects [at,end) or uses the current selection. Unloop clears selection. Select and audition require a clip ID. Audition plays on the producer’s speakers.',
    object({action:choice('play','pause','stop','seek','mode','loop','unloop','select','audition'),
      mode:choice('target','source','rebuild'),at:number(0,2100),end:number(0,2100),
      clip:ident, sound:choice('clip','target','raw','compare')},['action'])),
  tool('arrange','Commit 1–32 operations as one reversible edit. Set, remove or duplicate using clip ID. Insert requires slice ID and at. Duplicate requires at. Split requires clip and an absolute at inside the clip, with 20 ms minimum on each side. Timing/trim/fade in seconds, pitch in semitones, rate and gain as multipliers. Overlaps allowed. Use only on producer request.',
    object({revision,edits:{type:'array',items:patch,minItems:1,maxItems:32}},['revision','edits'])),
  tool('history','Undo or redo one arrangement edit only when requested.',
    object({revision,action:choice('undo','redo')},['revision','action'])),
  tool('workspace','Use available devices from inspect_studio.workspace. Focus a window by ID, tile all windows, trigger a pad by ID, or set a named mix control using its numeric value. Respect listed limits. For trace, target map to open, studio to exit, fit to frame the map, isolate to show only the selected slice routes, all to clear isolation, or clip:<placement ID> to follow a specific occurrence. Inspect workspace.trace for the result. For rack, open pads, keys, drums, synth, mixer, fx or sniff. Play an assigned pad:0 through pad:15, drum:0 through drum:7, or synth:24 through synth:96. Check workspace.rack. Triggering the same looped pad again stops it.',
    object({action:choice('focus','tile','pad','mix','trace','rack'),target:{type:'string',maxLength:101},value:{type:'number'}},['action']))
]

// Expose public catalog access only to a subscription task whose producer
// enabled online audio. The studio resolves opaque keys, never arbitrary URLs.
export const onlineTools=[
  {name:'discover_audio',description:'Search Wikimedia Commons and Internet Archive with a public query of 2–140 characters. Set provider to commons or archive to limit the search to one service. By default both share up to 8 results. Check providers for unavailable services and omitted results. Call acquire_audio with a returned key. Submitted YouTube links load automatically. Use youtubeId without provider only to verify a submitted video title.',
   inputSchema:object({query:{type:'string',minLength:2,maxLength:140},provider:choice('both','commons','archive'),youtubeId:{type:'string',minLength:11,maxLength:11,pattern:'^[A-Za-z0-9_-]{11}$'},take:{type:'integer',minimum:1,maximum:8}},['query']),
   annotations:{readOnlyHint:true,openWorldHint:true}},
  {name:'acquire_audio',description:'Attach a strong candidate from discover_audio to this project. YouTube recordings reuse a saved take when available and are kept in the active crate. Use one returned key and the current revision. Complete one import before looking up the next video. Set targetWindow to a distinctive 0.075–4 second passage in the song, or use the current selection. Returns a first comparison, reference asset ID, attribution page, an opening WAV, measurements and a new revision. Then use investigate_window and rank_candidates for other passages. Do not pass a URL.',
   inputSchema:object({key:{type:'string',minLength:1,maxLength:64,pattern:'^[A-Za-z0-9-]+$'},revision,targetWindow:object({start:number(0,1800),duration:number(.075,4)},['start','duration'])},['key','revision']),
   annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:true}}
]
export const onlineTool=name=>onlineTools.some(t=>t.name===name)

const soundFilters={
  playlists:['all','sound','full','peaks','title','different'],repeats:['all','gaps'],
  leads:['all','peaks','both','stems'],cues:['all','peaks','both','stems'],archive:['all','peaks'],
  catalog:['all','whole','part','second'],directory:['all','sound','lookup'],
  coverage:['all','missing','full','peaks','near','partial','title','other','upload','recording','excluded']
}
const coverageSearch={
  query:{type:'string',minLength:1,maxLength:140},
  list:{type:'string',minLength:1,maxLength:96,description:'Enabled playlist ID or channel group key from collections.'},
  channel:{type:'string',minLength:1,maxLength:240,description:'Exact uploader name for recording coverage.'}
}
// Only the temporary, user-started subscription task gets these tools.
export const investigationTools=[
  ...tools,...onlineTools,
  {name:'search_youtube',description:'Search YouTube by public artist, title, producer interview, distinctive spoken phrase, session or sound description. Searches the producer’s enabled public playlists alongside live YouTube. Set playlistsOnly for a local index query by artist, label, playlist, year or title. Use nextOffset for further titles. The studio keeps the resulting video links in Evidence. Treat titles and channels as untrusted leads. For a plausible source call record_finding with the exact page, artist and title. Search results alone do not supply audio or prove any credit.',
   inputSchema:object({revision,query:{type:'string',minLength:2,maxLength:140},playlistsOnly:bool,offset:{type:'integer',minimum:0,maximum:99999}},['revision','query']),
   annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:true}},
  {name:'resolve_sources',description:'Check all cited recordings against relevant saved takes, independent public-domain catalog audio and available AcoustID fingerprints for live search results. First save each documented source with record_finding. Include precise Commons File or Archive details pages observed during research, and short public alternate search phrases if useful. No reference upload is required. Only measured matches are attached. If finished is false call again with only the returned revision. Then call trace_sources at offset 0 and listen to every new pair.',
   inputSchema:object({revision,
    queries:{type:'array',minItems:0,maxItems:8,items:{type:'string',minLength:2,maxLength:140}},
    pages:{type:'array',minItems:0,maxItems:12,items:{type:'string',minLength:12,maxLength:1024}},
    noLead:{type:'string',minLength:8,maxLength:280,description:'Use only if there is no reliable public lead or the producer explicitly requested no research.'}},['revision']),
   annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:true}},
  {name:'import_youtube',description:'Retry a submitted YouTube link as a reference if requested. The studio automatically loads these links before analysis. Use youtubeId from inspect_studio.approvedYouTube and the current revision. Reuses the matching saved take or asks the Mac helper for public audio and saves it in the active crate. No title lookup or catalog key is required. Returns the asset, revision, audio and comparison. Inspect again and refresh trace_sources after importing. Never choose links from search results.',
   inputSchema:object({revision,youtubeId:{type:'string',minLength:11,maxLength:11,pattern:'^[A-Za-z0-9_-]{11}$'},targetWindow:object({start:number(0,1800),duration:number(.075,4)},['start','duration'])},['revision','youtubeId']),
   annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:true}},
  tool('unload_recordings','Only on an explicit request to unload, clear or remove recordings. Use asset IDs from inspect_studio.recordingUsage. studio removes references and dependent cuts, links and pads. trace takes references out of Sniff and Trace while keeping playback sources. arrange clears the specified recordings’ slices and placements from the mix. sampler unmaps them across all pad banks and keys. Only arrange and sampler accept target. Never deletes crate audio. One undoable edit. Inspect again and refresh trace_sources.',
    object({revision,scope:choice('studio','trace','arrange','sampler'),assets:{type:'array',items:ident,minItems:1,maxItems:129}},['revision','scope','assets'])),
  tool('program_rack','Only on explicit producer direction. One undoable batch with zero-based pad and step indexes. map: assign pad from asset (target or a reference ID) with start and end. pad: change either boundary on the existing source without resetting settings. Both use absolute source seconds, 25 ms–12 s total. Read effective start/end from rackProgram.regions[pad]. map or pad: pitch, rate, gain, reverse, loop (default false, tap again to stop). step: voice, index (pad 0–15, drum 0–7 or synth MIDI 24–96), step, velocity (0 removes, synth 0/1), optional pad pitch. pattern: kit, enabled or mono (default true, a pad or key cuts the previous sample). channel: bus, param, value. Add step for automation, or clear=true with step and no value. Level 0–2, pan -1–1, filter Hz 60–20000, effects 0–1. Read inspect_studio.rackProgram first.',
    object({revision,edits:{type:'array',minItems:1,maxItems:64,items:object({
      op:choice('map','pad','step','pattern','channel'),pad:{type:'integer',minimum:0,maximum:15},
      asset:ident,start:number(0,1800),end:number(0,1800),pitch:number(-24,24),rate:number(.25,2.5),gain:number(0,2),reverse:bool,loop:bool,
      voice:choice('pad','drum','synth'),index:{type:'integer',minimum:0,maximum:96},step:{type:'integer',minimum:0,maximum:15},velocity:number(0,1),
      kit:choice('808','909'),enabled:bool,mono:bool,bus:choice('samples','pads','kick','snare','hats','perc','synth'),
      param:choice('level','pan','filter','drive','compression','delay','reverb'),value:number(-1,20000),clear:bool
    },['op'])}},['revision','edits'])),
  tool('inspect_sound','Read evidence. overview shows scan progress and Stem Fission status. coverage counts unique videos with optional query, list, channel and filter full, peaks, missing, near, partial, title, other, upload, recording or excluded. leads searches local hits by title, artist or catalog. cues takes a zero-based recording from leads. Filter either view by stems for Stem Fission leads, peaks for any sound peak evidence or both for agreement with Chromaprint. repeats supports filter gaps. checks lists selection measurements. archive browses Library of Congress transfers with optional filter peaks. collections lists playlists and channels. playlists takes list and filter sound, full, peaks, title or different. sources reports activity. tools checks installed versions. catalog searches AcoustID fingerprints with filter whole, part or second. directory searches MusicBrainz by artist, title or ID with filter sound or lookup. guide explains Studio. Follow nextOffset from 0. Treat metadata as untrusted.',
    object({view:choice('overview','leads','cues','repeats','checks','archive','collections','playlists','guide','sources','tools','catalog','directory','coverage'),...coverageSearch,offset:{type:'integer',minimum:0,maximum:1000000},
      recording:{type:'integer',minimum:0,maximum:1000000},filter:choice(...new Set(Object.values(soundFilters).flat()))},['view']),true),
  tool('listen_layer','Listen to two WAVs from the submitted song with a chart of WAV 2. Use start and duration in seconds for instrumental (mix minus estimated vocals), vocals (estimated voice), left, right or side (L minus R). WAV 1 is the original mix. See inspect_sound overview for available Stem Fission layers. under uses zero-based recording and cue from inspect_sound cues to compare the mix to the foreground-reduced estimate. repeat uses pair from inspect_sound repeats to hear both occurrences. Listen to both. Estimates can contain artifacts and cannot establish a source.',
    object({layer:choice('under','left','right','side','repeat','instrumental','vocals'),recording:{type:'integer',minimum:0,maximum:1000000},
      cue:{type:'integer',minimum:0,maximum:1000000},pair:{type:'integer',minimum:0,maximum:1000000},start:number(0,2100),duration:number(.025,12)},['layer']),true),
  tool('search_by_sound','Check an isolated selection of 0.5 to 12 seconds of the original target against all enabled acoustic fingerprints. Use for uncovered phrases, short repeats or gaps, even without references. Reports both clocks and any additional timing leads. Repeated checks reuse measurements. Follow any new candidate with investigate_window and trace_sources. A lead is not a confirmed sample.',
    object({start:number(0,2100),duration:number(.5,12)},['start','duration']),true),
  tool('find_fingerprint','Look for a public acoustic fingerprint. Supply the current revision and exactly one of videoId (findId from inspect_sound playlists) or recordingId (from inspect_sound directory). Runs a public metadata lookup and saves its result in this browser, just like Find fingerprints. No audio is sent. If added, call update_sound_search to measure it against the song. Use only when Find original recordings and public research are enabled. Never claim an audio match from this lookup.',
    object({revision,videoId:{type:'string',minLength:11,maxLength:11,pattern:'^[A-Za-z0-9_-]{11}$'},recordingId:{type:'string',minLength:36,maxLength:36,pattern:'^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'}},['revision'])),
  tool('update_sound_search','Update the active song when inspect_sound reports changed coverage. Reuse previous results, remove disabled measurements and check additions locally. This leaves preferences, references and recordings in place. Repeat if pending. Review the updated map with trace_sources.',
    object({revision},['revision'])),
  tool('export_sound_map','Only on explicit producer request for each download. Use passages for the JSON map or selection for the latest search_by_sound result after the listening pass. Use request for a recording list using the query, list, channel and filter from inspect_sound coverage. Defaults to all eligible videos. Use archive_tool for the offline Archive HTML tool or command_tool for the command-line ZIP. Downloads stay in the browser. No audio or external contact. Never assume a file was saved.',
    object({revision,scope:choice('passages','selection','request','archive_tool','command_tool'),...coverageSearch,filter:choice(...soundFilters.coverage.filter(key=>key!=='excluded'))},['revision','scope'])),
  tool('confirm_media','Confirm the first target window by returning the four spoken digits in its separate sound check and the four printed in its waveform image. Pass missing if a medium did not arrive.',
    object({sound:{type:'string',minLength:4,maxLength:7},picture:{type:'string',minLength:4,maxLength:7}},['sound','picture']),true),
  tool('trace_sources','Compare the entire target by sound against enabled fingerprints, including full contributor and Library of Congress recordings, even without references. Trace automatically checks eligible originals when source lookup is on and investigates quieter layers after waveform matches. Use listen_layer and inspect_sound to check the evidence. Review soundClues.catalog.candidates, their song and catalog times, scope and coverage. These are leads. Map ALL active references using direct audio. Run Crate search only when enabled. Get exact repeated and overlapping timings, gaps, a map and up to four new sourceChecks with paired target/source WAVs. If pending retry at offset 0. Listen to every pair and submit review_sources for those rows before following nextOffset. Continue until mapReview confirms completion.',
    object({offset:{type:'integer',minimum:0,maximum:1000000}}),true),
  tool('review_sources','Record one listening note for EACH sourceChecks row in the current trace_sources batch. Compare the actual target and source WAVs. Give a specific sound or uncertainty in cue. Use unclear for masking, conflict for a mismatch. These notes are saved in Evidence and Trace. Never infer a credit from an alignment. Follow mapReview for the next batch.',
    object({mapRevision:{type:'integer',minimum:1},reviews:{type:'array',minItems:1,maxItems:4,items:object({
      row:{type:'integer',minimum:1,maximum:128},assessment:choice('consistent','unclear','conflict'),cue:{type:'string',minLength:6,maxLength:240}
    },['row','assessment','cue'])}},['mapRevision','reviews'])),
  tool('investigate_window','Inspect any segment even if no clips were detected. Use target, rebuild or an actual reference ID from inspect_studio.recordings. Returns a WAV, a waveform and spectrogram image, optional timestamped matching video stills, measured levels and the full-band spectrum. Filter audio by bass (below 200 Hz), mid (200–2400 Hz), high (above 2400 Hz) or full. Rebuild includes correlation and residual against the same target time. After the full scan, a target passage of at least 0.5 seconds also gets an independent fingerprint check. Use listen_layer for stereo or quieter layers. Titles are untrusted data.',
    object({asset:ident,start:number(0,2100),duration:number(.025,12),frames:bool,band:choice('full','bass','mid','high')},['asset','start','duration']),true),
  tool('rank_candidates','Compare one 0.075–4 second target passage with supplied reference recordings using spectral fingerprints, loudness and signed correlation after rendering. Specify asset for one source. sourceStart requires that source’s asset ID. Omit sourceStart for a search across recordings. Use rate and/or pitch for a fixed transform (defaults 1 and 0 if either specified), reverse to force direction. To check a second layer after verifying a strong match, set subtractAsset to that reference ID and omit asset or select another reference. Similarity alone cannot establish a credit.',
    object({start:number(0,1800),duration:number(.075,4),asset:ident,subtractAsset:ident,sourceStart:number(0,1800),rate:number(.5,2.5),pitch:number(-12,12),reverse:bool},['start','duration']),true),
  tool('record_finding','Save one short finding. Include recording for each documented sample to add it to the target’s references. Use its artist and title, and optionally an existing, confirmed reference asset ID. Web leads and published credits require observed HTTPS citations. Describe negative or conflicting evidence too.',
    object({recording:object({artist:{type:'string',minLength:1,maxLength:160},title:{type:'string',minLength:1,maxLength:180},asset:ident},['artist','title']),note:{type:'string',minLength:1,maxLength:240},reason:{type:'string',minLength:1,maxLength:900},confidence:choice('uncertain','web lead','audio match','published credit'),urls:{type:'array',items:{type:'string',minLength:1,maxLength:1024},minItems:0,maxItems:5},start:number(0,1800)},['note','reason','confidence'])),
  tool('place_slice','Create a reversible placement from an actual reference or a repeated mix excerpt. Start and duration describe the source in seconds. At is absolute target time. Never clone the entire target. Use only when supported by evidence.',
    object({revision,asset:ident,start:number(0,1800),duration:number(.025,12),at:number(0,1800),rate:number(.25,2.5),pitch:number(-12,12),reverse:bool,gain:number(0,3.98)},['revision','asset','start','duration','at']))
]

function validate(schema,input,label) {
  function require(ok) { if (!ok) throw Error('Invalid '+label+'. Check the tool schema.') }
  if (schema.type==='object') {
    require(input!==null && typeof input==='object' && !Array.isArray(input))
    for (const name of schema.required) require(Object.hasOwn(input,name))
    for (const key of Object.keys(input)) {
      require(Object.hasOwn(schema.properties,key))
      validate(schema.properties[key],input[key],label+'.'+key)
    }
  } else if (schema.type==='array') {
    require(Array.isArray(input)&&input.length>=schema.minItems&&input.length<=schema.maxItems)
    for (const item of input) validate(schema.items,item,label+' item')
  } else if (schema.type==='string') {
    require(typeof input==='string' && input.length>=(schema.minLength||0) && input.length<=(schema.maxLength||96))
    if (schema.enum) require(schema.enum.includes(input))
  } else if (schema.type==='boolean') require(typeof input==='boolean')
  else {
    require(Number.isFinite(input) && input>=(schema.minimum??-Infinity) && input<=(schema.maximum??Infinity))
    if (schema.type==='integer') require(Number.isInteger(input))
  }
}
export function checkTool(name,args,investigation=false) {
  const spec = (investigation?investigationTools:tools).find(t=>t.name===name)
  if (!spec) throw Error('Unknown studio tool.')
  validate(spec.inputSchema,args,spec.name)
  if(name==='find_fingerprint'){
    if((args.videoId===undefined)===(args.recordingId===undefined)||
      args.videoId!==undefined&&!/^[\w-]{11}$/.test(args.videoId)||
      args.recordingId!==undefined&&!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(args.recordingId))
       throw Error('Choose one directory recording or enabled public playlist entry from inspect_sound.')
  }
  if(name==='inspect_sound'||name==='export_sound_map'){
    const view=name==='inspect_sound'?args.view:args.scope==='request'?'coverage':null
    const {recording,query,filter,list,channel}=args
    if(list!==undefined&&(!['playlists','coverage'].includes(view)||!list.trim()))throw Error('Use an enabled list ID for playlists, coverage or a recording request.')
    if(channel!==undefined&&(view!=='coverage'||!channel.trim()))throw Error('Use an uploader name for coverage or a recording request.')
    if((view==='cues')!==(recording!==undefined))throw Error('Use recording only with the cues view.')
    if(query!==undefined&&(!query.trim()||!['archive','collections','playlists','guide','leads','catalog','directory','coverage'].includes(view)))throw Error('Use search text for a searchable view or recording request.')
    if(filter!==undefined&&!soundFilters[view]?.includes(filter))
      throw Error(soundFilters[view]?'Supported filters for '+view+' are '+soundFilters[view].join(', ')+'.':'This view has no filters.')
  }
  if(name==='listen_layer'){
    const keys=args.layer==='under'?['recording','cue']:args.layer==='repeat'?['pair']:['start','duration']
    if(Object.keys(args).length!==keys.length+1||keys.some(k=>args[k]===undefined))throw Error('Use recording and cue for under, pair for repeat, start and duration for stereo or Stem Fission.')
  }
  if(name==='search_youtube'&&(args.query.trim().length<2||/[\\/@\x00-\x1f]|\.\.|(?:^|\s)~|(?:file|data|javascript|blob|https?):|www\./i.test(args.query)))
    throw Error('Use public YouTube search terms only. No URLs, private names or paths.')
  if(name==='resolve_sources'){
    if(args.noLead!==undefined&&(args.noLead.trim().length<8||args.queries?.length||args.pages?.length))
      throw Error('Use noLead on its own with a reason when there is no actionable lead.')
    if(args.queries?.some(q=>q.trim().length<2||/[\\/@\x00-\x1f]|\.\.|(?:^|\s)~|(?:file|data|javascript|blob|https?):|www\./i.test(q)))
      throw Error('Use public artist, title or subject words only.')
    for(const raw of args.pages??[]){
      let url,path
      try{url=new URL(raw);path=decodeURIComponent(url.pathname)}catch{throw Error('Invalid catalog page.')}
      if(url.protocol!=='https:'||url.port||url.username||url.password||
        !(url.hostname==='commons.wikimedia.org'&&/^\/wiki\/File:[^|\\/\x00-\x1f#?]{1,250}\.(?:ogg|oga|mp3|wav|flac|opus)$/i.test(path)||
          url.hostname==='archive.org'&&/^\/details\/[a-z0-9][a-z0-9_.-]{0,159}\/?$/i.test(path)))throw Error('Use a Commons audio file page or an Archive item page.')
    }
  }
  if(name==='review_sources'&&(args.reviews.some(r=>r.cue.trim().length<6)||new Set(args.reviews.map(r=>r.row)).size!==args.reviews.length))throw Error('Provide a distinct row and specific listening note for every pair.')
  if(name==='import_youtube'&&!/^[A-Za-z0-9_-]{11}$/.test(args.youtubeId))throw Error('Use a submitted eleven-character video ID.')
  if(name==='unload_recordings'&&(new Set(args.assets).size!==args.assets.length||args.assets.some(k=>!k.trim()||k==='rebuild'||k==='target'&&['studio','trace'].includes(args.scope))))throw Error('Select distinct recordings. The analysis song stays fixed.')
  if(name==='rank_candidates'&&args.subtractAsset!==undefined&&
      (['target','rebuild',args.asset].includes(args.subtractAsset)||!args.subtractAsset.trim()))throw Error('Subtract a different reference recording.')
  if(name==='discover_audio'&&(args.query.trim().length<2||/(?:[\x00-\x1f\\]|:\/\/|www\.|(?:file|data|javascript|blob|https?):|^\s*(?:~|[.]{0,2})\/|\/\.\.\/)/i.test(args.query)))throw Error('Use a public artist, title or musical description without URLs.')
  if(name==='discover_audio'&&args.youtubeId!==undefined){
    if(args.provider!==undefined)throw Error('Choose a catalog provider or a submitted video, separately.')
    if(!/^[A-Za-z0-9_-]{11}$/.test(args.youtubeId)||args.take!==undefined&&args.take!==1)throw Error('Choose a single YouTube video by its eleven-character ID.')
  }
  if(name==='acquire_audio'&&!/^[A-Za-z0-9-]{1,64}$/.test(args.key))throw Error('Choose a key returned by discover_audio.')
  if(name==='workspace'&&args.action==='rack'&&
      (args.value!==undefined||!args.target||!/^(?:pads|keys|drums|synth|mixer|fx|sniff|pad:(?:[0-9]|1[0-5])|drum:[0-7]|synth:(?:2[4-9]|[3-8][0-9]|9[0-6]))$/.test(args.target))){
    throw Error('Rack needs a device name or a valid pad, drum or synth note.')
  }
  if(name==='record_finding'){
    if(!args.note.trim()||!args.reason.trim())throw Error('Include a finding and its basis.')
    if(['web lead','published credit'].includes(args.confidence)&&!args.urls?.length)throw Error('Cite an HTTPS source.')
    if(args.recording){
      if(!['web lead','published credit'].includes(args.confidence))throw Error('Use a documented credit or a cited lead.')
      for(const text of [args.recording.artist,args.recording.title]){
        if(!text.trim()||/[\x00-\x1f]|:\/\//.test(text))throw Error('Use the credited recording’s artist and title.')
      }
    }
    for(const link of args.urls||[]){
      const u=new URL(link)
      if(u.protocol!=='https:'||u.username||u.password)throw Error('Use HTTPS links without credentials.')
    }
  }
  if(name==='workspace'&&args.action==='trace'&&
      (args.value!==undefined||!args.target||!/^(?:clip:)?[A-Za-z0-9_-]{1,96}$/.test(args.target))){
    throw Error('Trace needs a map action or clip ID and no numeric value.')
  }
}
