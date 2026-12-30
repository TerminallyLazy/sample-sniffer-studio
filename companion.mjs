// Build the same signed-in Codex relay the Mac studio uses. The download
// contains no studio page, credentials, user media, or saved project data.
import {readFileSync} from 'node:fs'
import {stripTypeScriptTypes} from 'node:module'
import {archiveZip} from './scripts/archive-zip.mjs'

const modules=['server','perception','tools','codex','mcp','vst','public-media','transfer-shelf','stem-fission','signature-titles','descriptor','public-signatures','credit-directory']
function companionScript(){
  const read=path=>readFileSync(new URL('./'+path,import.meta.url),'utf8')
  const embed=(path,src)=>{
    if(src.split('\n').includes('SNIFFER_JS'))throw Error('Reserved launcher delimiter')
    return "cat >"+path+" <<'SNIFFER_JS'\n"+src+(src.endsWith('\n')?'':'\n')+"SNIFFER_JS"
  }
  const files=modules.map(name=>{
    const path='bridge/'+name+'.mjs'
    return embed(path,read(path))
  })
  // Compile the shared validator once so the installed helper only needs JS.
  files.push(embed('bridge/stem_fission_run.py',read('bridge/stem_fission_run.py')),
    embed('src/recordingCodec.js',read('src/recordingCodec.js')),
    embed('src/landmarks.js',read('src/landmarks.js')),
    embed('src/transferPack.js',stripTypeScriptTypes(read('src/transferPack.ts'))))
  const preflight=read('bridge/preflight.sh')
  const landmarksLicense=read('src/assets/landmarks-license.txt').trimEnd().replace(/^/gm,'# ')
  return `#!/bin/bash
set -eu
${landmarksLicense}
${preflight}
export SNIFFER_SITE=1
check_previous_launcher
work=$(mktemp -d "\${TMPDIR:-/tmp}/sample-sniffer.XXXXXXXX")
cd "$work"
echo "Sample Sniffer · Connect Codex · v28"
find_node Cancel || fail "Node.js 22 or later is required. The studio can still scan locally."
mkdir bridge src
echo '<!doctype html><head><title>Sample Sniffer</title></head><p>Return to Sample Sniffer to analyze your track.</p>' >index.html
${files.join('\n')}
setup_codex Cancel || {
  [ "$?" = 2 ] && exit 0
  fail "Could not connect to Codex. Check your installation and ChatGPT Pro sign-in, then reopen this connector."
}
status=$(health)
if [ "$status" = "$ready" ]; then
  echo "Already connected. Return to Sample Sniffer. Keep the first connector window open."
  exit 0
fi
[ -z "$status" ] || fail "Port 8787 is in use. Close the earlier Sample Sniffer launcher, then reopen this connector."
start_relay
echo "Ready. Return to Sample Sniffer. Allow local network access if your browser asks."
keep_open
`
}

// Deterministic Finder launchers. No platform-specific zip utility
// is needed by the site build, or by the user after Finder extracts the file.
export function companionZip(){
  const setup='Set Up Stem Fission.command'
  return archiveZip([['Connect Sample Sniffer.command',companionScript(),true],
    [setup,readFileSync(new URL('./'+setup,import.meta.url)),true]])
}
