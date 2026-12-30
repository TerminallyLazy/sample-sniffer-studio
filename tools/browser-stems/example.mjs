// SPDX-License-Identifier: MIT
// Build the worker as a same-origin asset. The source files in this project
// are build inputs. No downloaded script is evaluated.
import {browserModelSource} from '../../scripts/browser-models.mjs'
import {mkdirSync,copyFileSync,writeFileSync} from 'node:fs'
mkdirSync('dist/models',{recursive:true})
const source=Function(browserModelSource()+'\nreturn browserModelScript')()
writeFileSync('dist/inference.js',source)
copyFileSync('tools/browser-stems/example.html','dist/browser-tools.html')
console.log('Serve dist/ on localhost and visit /browser-tools.html')
