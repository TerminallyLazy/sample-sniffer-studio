// SPDX-License-Identifier: MIT
// Public pages are also readable without a studio session or JavaScript.
// The hosted build places this function alongside the request handler.
function publicStudioPage(path){
 const pages=[
  ['/about','About','About Sample Sniffer'],
  ['/support','Support','Support'],
  ['/privacy','Privacy','Privacy policy'],
  ['/terms','Terms','Terms of use']
 ]
 const page=pages.find(([route])=>route===path)
 if(!page)return
 const title=page[2]
 const site='https://sample-sniffer-studio.terminallylazy.chatgpt.site'
 const repo='https://github.com/TerminallyLazy/sample-sniffer-studio'
 const issues=`<a href="${repo}/issues">GitHub Issues</a>`
 const tidePool='<a href="/Tide-Pool.sniff" download>Download Tide Pool</a>'
 const revoke='Revoke access in <a href="/plugin/connections">Plugin connections</a> or disconnect Sample Sniffer in ChatGPT.'
 const connection='Plugin approval lasts up to 7 days. Each access token lasts up to 30 minutes.'
 const endReview='<strong>End session and delete excerpts</strong>'
 const report='<strong>Evidence → ChatGPT review → Copy report</strong>'
 let content
 if(path==='/about')content=`
  <p class="intro">Find where a sample enters a song, hear the cut and follow it through the arrangement.</p>
  <h2 id="guide">Try a project</h2>
  <p>${tidePool}, then choose <strong>File → Open project</strong> in the studio. The 14-second mix has six cuts from three original sound effects. In <strong>Trace</strong>, listen for the two sounds that overlap at nine seconds. <a href="https://terminallylazy.github.io/sample-sniffer-studio/">Watch the walkthrough</a>.</p>
  <h2>Check what you hear</h2>
  <p>Drop a song into <strong>Sniff</strong> and choose <strong>Analyze</strong>. The browser checks for repeated phrases and compares the sound with catalog fingerprints. Add a reference recording for a direct comparison. Follow each source in <strong>Trace</strong> and listen to the original, the transformed cut and what remains underneath.</p>
  <h2>Review with ChatGPT</h2>
  <p>Copy the report into a chat or <a href="/support#live">start a live review</a> with the Sample Sniffer plugin. For a new scan, choose <strong>Investigator → Astra in ChatGPT</strong>, then <strong>Analyze for ChatGPT</strong>. The browser runs the analysis and asks you to confirm sharing. You start the conversation in ChatGPT.</p>
  <p class="note">The browser studio is free and open source. It needs no Mac, API key or plugin. Optional ChatGPT features depend on your account and plan.</p>`
 if(path==='/support')content=`
  <p class="intro">Open <strong>Sniff</strong>, drop in a WAV or MP3 and choose <strong>Analyze</strong>. If prompted, choose <strong>This browser</strong> and <strong>Investigate</strong>. Open <strong>Evidence</strong> for the results.</p>
  <p>To try a known comparison, ${tidePool} and use <strong>File → Open project</strong>. The <a href="/about#guide">calibration guide</a> describes the six cuts from three original effects.</p>
  <h2 id="live">Start a live ChatGPT review</h2>
  <p>Enable Sample Sniffer in ChatGPT if it is available to you. Choose Astra in the chat if your account offers it. When prompted, sign in to the Site with the same account and approve ChatGPT’s access to reviews. The studio never handles your password or API key. Connecting alone shares no project.</p>
  <ol>
   <li>For a loaded project, choose <strong>File → ChatGPT review</strong>. You can also open <strong>Evidence → ChatGPT review</strong> and expand <strong>Live ChatGPT review</strong>. For a new scan, use the arrow beside <strong>Analyze</strong>, select <strong>Investigator → Astra in ChatGPT</strong> and choose <strong>Analyze for ChatGPT</strong>.</li>
   <li>Read <a href="/privacy#live">what the review shares</a>. Choose <strong>Start live review</strong> and keep the studio tab open.</li>
   <li>Choose <strong>Open ChatGPT</strong>. With Sample Sniffer enabled, ask “Trace my open review.” The directory plugin can find one active review on the same signed-in account. If you have several open, or want to include your original question, use <strong>Copy request</strong> and paste it in the chat. This includes the private review ID.</li>
   <li>Return to the studio to preview proposed edits. Choose <strong>Apply to my arrangement</strong> only for changes you want.</li>
  </ol>
  <h2>Stop sharing</h2>
  <p>Each review expires after 30 minutes. To stop early, open <strong>Activity</strong> in the studio and choose ${endReview}. If removal fails, reconnect and choose <strong>Retry deletion</strong>.</p>
  <p>Ending one review leaves the plugin connected. ${connection} ${revoke}</p>
  <h2>Can’t use live review?</h2>
  <p>Plugin approval, your plan or workspace settings may limit access. After a browser investigation choose ${report}. If sources are mapped, <strong>Save A/B audio</strong> makes a WAV with a mix excerpt followed by its source for each matched recording. The copied guide lists the times. Check what you want to share before attaching or pasting it into <a href="https://chatgpt.com/">ChatGPT</a>. This works without a live session.</p>
  <h2>Get help</h2>
  <p>Contact TerminallyLazy through ${issues}. Include your browser, the steps you took and the error message. Issues are public. Leave out review IDs, media and personal details.</p>`
 if(path==='/privacy')content=`
  <p class="intro">Sample Sniffer analyzes recordings in your browser. Starting a live review shares material from the open project with ChatGPT.</p>
  <h2>On your device</h2>
  <p>With <strong>This browser</strong> selected, the song, file names and analysis question stay on your device during analysis. The browser may download model files from the Site. It can store recordings, catalogs, settings, notes and model files until you remove them or the browser clears them.</p>
  <p>Use <strong>Evidence → Clear this track’s notes</strong> to remove findings. Back up projects before clearing this Site’s browser data. Delete exported files separately.</p>
  <h2>Online lookups</h2>
  <p><strong>Check public archives</strong> starts on. It requests eligible Library of Congress recordings and searches Wikimedia Commons and Internet Archive by public recording name. Use the arrow beside <strong>Analyze</strong> to turn it off. Manual searches send your query to the chosen service. YouTube playback and link lookups use video or playlist IDs.</p>
  <p><strong>Find fingerprint</strong> sends a public MusicBrainz recording ID to this Site for an AcoustID lookup. The Site reuses public results by ID for up to 14 days. Sites you contact receive normal connection information such as your IP address.</p>
  <h2>Plugin connection</h2>
  <p>Sign in to the Site to approve ChatGPT’s access to reviews. The studio never handles your ChatGPT password or API key. ChatGPT Sites stores a pseudonymous account identifier, encrypted authorization data and grant details to check access. ${connection} The Site removes expired grant data in batches on later visits.</p>
  <p>Connecting alone shares no project. ${revoke}</p>
  <p>Directory reviewers use a separate demo login. A secure session cookie keeps each demo isolated for up to two hours. The demo opens only Tide Pool. Ending the demo closes access and deletes the shared example.</p>
  <h2 id="live">Live ChatGPT review</h2>
  <p><strong>Start live review</strong> creates a separate temporary session on ChatGPT Sites. The directory plugin can find a single active review after approval from the same signed-in account. A temporary index pairs that account with a private review ID. With several reviews open, you choose one by copying its request. Other clients need the ID even for one review. The browser saves the ID and expiry for cleanup.</p>
  <p>The Site stores track and reference names, source links, timing, waveforms, measurements, leads, short audio previews and playback state. Through the plugin, ChatGPT can read that material, control playback and the mixer, request comparisons and propose edits. With public archive searches on, ChatGPT can ask the studio to search Wikimedia Commons and Internet Archive and add eligible reference recordings. The session also holds requests, results, activity and proposals.</p>
  <p>ChatGPT can request up to 12 seconds of audio and four video frames per window. Repeated requests can cover a whole recording. Check for private voices, images and file names before sharing.</p>
  <h2>Ending access</h2>
  <p>Choose ${endReview} to stop live control and remove the Site’s review data without disconnecting the plugin. If removal fails, reconnect and choose <strong>Retry deletion</strong>. Review access expires after 30 minutes. If the tab disconnects, expired data can remain until a later request triggers cleanup.</p>
  <p>Ending a review leaves local notes and your ChatGPT conversation in place. Manage the chat and any separately saved files in ChatGPT. OpenAI’s <a href="https://openai.com/policies/privacy-policy/">privacy policy</a> and <a href="https://help.openai.com/en/articles/8983778-chat-and-file-retention-in-chatgpt">retention information</a> cover its services.</p>
  <h2>Other choices</h2>
  <p><strong>Copy report</strong> puts text on the clipboard. <strong>Save A/B audio</strong> saves comparison clips to your device. Your question stays in the browser until you copy it. You choose what to paste or attach. <strong>External MCP access</strong> shares selected cuts, waveforms and previews with a connected client under the same account and time limits.</p>
  <p>The optional Mac helper can send project details, questions and requested media excerpts to OpenAI through Codex for an Astra investigation. Online credit searches may include track details.</p>
  <p>Sample Sniffer uses no advertising or analytics. For privacy questions contact TerminallyLazy through ${issues}. Posts are public and subject to <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">GitHub’s privacy policy</a>. Omit private information and review IDs.</p>`
 if(path==='/terms')content=`
  <p class="intro">These terms cover the Sample Sniffer browser studio and its optional ChatGPT plugin, published by TerminallyLazy.</p>
  <h2>Using the studio</h2>
  <p>The studio is free to use. Sample Sniffer sells no subscriptions or in-app purchases. ChatGPT, Codex and external catalogs have their own terms, availability and usage limits. Some optional features require a qualifying account or plan.</p>
  <h2>Recordings and credits</h2>
  <p>Use material you have permission to analyze, share and export. Check the terms for individual recordings and catalogs before reusing them. A link, fingerprint match or timing estimate gives you no license to use a recording.</p>
  <p>Matches can be incomplete or wrong. Compare the audio and check independent sources before publishing a credit or making a claim about who sampled whom.</p>
  <h2>Live sessions</h2>
  <p>Start reviews only for projects you can share. Protect the review ID and use only your own sessions. Review the <a href="/privacy#live">sharing details</a> before starting. You choose which proposed arrangement edits to apply.</p>
  <h2>Project files and source code</h2>
  <p>Save a project copy before clearing browser storage. For reuse of code, models, fonts and data, check the license notices in the <a href="${repo}">source repository</a>. For help or corrections, visit <a href="/support">Support</a>.</p>`

 const nav=pages.map(([route,label])=>`<a href="${route}"${route===path?' aria-current="page"':''}>${label}</a>`).join('')
 return new Response(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#212120">
<title>${title}${path==='/about'?'':' · Sample Sniffer'}</title>
<link rel="canonical" href="${site}${path}">
<style>
*{box-sizing:border-box}
:root{color-scheme:dark;--ink:#faf5ec;--accent:#ff9961;--edge:#ffffff24}
body{margin:0;background:radial-gradient(ellipse 80% 38rem at 38% 0,#2b2b29,transparent),#141514;color:#d6d4ce;font:1.03rem/1.63 system-ui,sans-serif;overflow-wrap:anywhere}
a{color:var(--accent);text-underline-offset:.21em}
a:hover{color:var(--ink)}
:focus-visible{outline:3px solid #9dffda;outline-offset:4px}
.skip{position:absolute;top:-12rem;color:var(--ink);background:#171817;padding:.5rem}
.skip:focus{top:.5rem;left:1rem}
.wrap{width:min(92%,62rem);margin-inline:auto}
header{background:linear-gradient(#333431,#242522);border-block:1px solid #121310;box-shadow:inset 0 1px #ffffff20,0 3px 8px #0005}
header .wrap,footer{display:flex;align-items:center;justify-content:space-between;gap:.75rem;flex-wrap:wrap;padding-block:1rem}
.brand,.open,nav a{display:inline-flex;align-items:center;text-decoration:none;min-height:2.75rem}
.brand{gap:.45em;color:var(--ink);font-size:clamp(1rem,3.4vw,1.32rem);font-weight:700;letter-spacing:-.052em}
.identity{width:1.74em;height:1.38em;filter:drop-shadow(0 1px 1px #140802)}
.open{background:linear-gradient(#ffa265,#ff793e);color:#251407;border-radius:.48rem;padding:.42rem .95rem;box-shadow:inset 0 1px #ffcb9c,0 1px 4px #000a;font-size:.92rem;font-weight:700;letter-spacing:-.018em}
.open:hover{color:#110a01;background:#ffac70}
.layout{display:grid;grid-template-columns:11rem minmax(0,1fr);gap:clamp(2rem,7vw,5rem);padding-block:clamp(2.25rem,6vw,4.5rem)}
nav{display:flex;flex-direction:column;align-self:start;padding:.25rem;background:#171816;border-radius:.72rem;border:1px solid #0009;box-shadow:0 1px #fff2,inset 0 1px 4px #0008}
nav a{padding:.45rem .9rem;color:#d4d1cb;font-size:.95rem;font-weight:600;border-radius:.46rem}
nav [aria-current]{background:linear-gradient(#403f3c,#323330);color:#ffac72;box-shadow:inset 0 1px #ffffff28,0 2px 4px #0006}
main{max-width:66ch}
h1,h2,strong{color:var(--ink)}
h1,h2{line-height:1.14;text-wrap:balance}
h1{font-size:clamp(2rem,4.5vw,3.1rem);letter-spacing:-.055em;margin:0}
h2{font-size:1.3rem;letter-spacing:-.028em;margin:1.8em 0 .45em;scroll-margin-top:1.5rem}
p,ol{margin:.7em 0 0}
.intro{font-size:1.16rem;line-height:1.52}
ol{padding-left:1.4em}
li{padding-left:.42em;margin:.65em 0}
li::marker{font-weight:700;color:var(--accent)}
.note{border-left:3px solid var(--accent);padding-left:1rem;margin-top:1.8rem}
footer{border-top:1px solid var(--edge);font-size:.9rem;color:#bab9b2}
footer a{color:inherit}
@media(max-width:46rem){
 .layout{display:block;padding-top:1.1rem}
 nav{flex-direction:row;flex-wrap:wrap;margin:0 0 2rem}
 nav a{justify-content:center;flex:1;padding-inline:.38rem;font-size:.88rem}
 header .wrap{padding-block:.65rem}
 .open{padding-inline:.7rem}
}
@media(forced-colors:active){nav [aria-current],.open{outline:1px solid currentColor}}
</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header><div class="wrap">
 <a class="brand" href="/"><svg class="identity" aria-hidden="true" viewBox="0 0 41 26">
   <defs><linearGradient id="caseMark" x2="0" y2="1"><stop stop-color="#ffbc7d"/><stop offset=".14" stop-color="#ff8d41"/><stop offset=".53" stop-color="#ff591b"/><stop offset=".96" stop-color="#f5420a"/></linearGradient></defs>
   <g fill="url(#caseMark)" stroke="#ff7b33" stroke-width=".6" transform="translate(10 2) skewX(-20)">
    <rect width="7.4" height="22" rx="1.2"/><rect x="10.65" width="7.4" height="22" rx="1.2"/><rect x="21.3" width="7.4" height="22" rx="1.2"/>
    <path stroke="#ffdda2" opacity=".7" d="M1 1h5m5.65 0h5m5.65 0h5"/>
   </g>
  </svg>Sample Sniffer</a>
 <a href="/" class="open">Open studio</a>
</div></header>
<div class="wrap layout">
 <nav aria-label="Sample Sniffer">${nav}</nav>
 <main id="content" tabindex="-1"><h1>${title}</h1>${content}</main>
</div>
<footer class="wrap"><span>Published by <a href="https://github.com/TerminallyLazy">TerminallyLazy</a></span><a href="${repo}">Source code</a></footer>
</body>
</html>`,{headers:{
  'Content-Type':'text/html; charset=utf-8',
  'Cache-Control':'no-cache',
  'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'",
  'Referrer-Policy':'no-referrer',
  'X-Content-Type-Options':'nosniff'
 }})
}
