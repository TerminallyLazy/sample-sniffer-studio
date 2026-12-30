// SPDX-License-Identifier: MIT
import {readFileSync} from 'node:fs'

// The Site artifact is a standalone module, also loaded by Node for release
// checks. Use the library's exported-object handlers only. The native base
// class is used solely to recognize class handlers, which we don't register.
export function pluginAuthSource(){
 const dependency=readFileSync(new URL('../node_modules/@cloudflare/workers-oauth-provider/dist/oauth-provider.js',import.meta.url),'utf8')
 const header='import { WorkerEntrypoint } from "cloudflare:workers";'
 if(!dependency.startsWith(header)||!dependency.includes('export { AuthorizationError,')||
    dependency.split('instanceof WorkerEntrypoint').length!==3)throw Error('Review the OAuth runtime bundle for this provider release.')
 const body=dependency.slice(header.length,dependency.lastIndexOf('export { AuthorizationError,'))
 const license=readFileSync(new URL('../src/assets/workers-oauth-provider-license.txt',import.meta.url),'utf8')
 return '/*! '+license+' */\nconst StudioOAuthProvider=(()=>{const WorkerEntrypoint=globalThis.WorkerEntrypoint;\n'+body+'\nreturn OAuthProvider\n})();\n'
}
