import { readdir, readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((x) => x.isFile() && x.name !== 'sw.js')
  .map((x) => (x.parentPath + '/' + x.name).replaceAll('\\', '/').replace(/^dist\//, './'))
  .sort()
const hash = createHash('sha256')
for (const f of files) hash.update(f).update(await readFile('dist/' + f))
const version = 'dinkscope-' + hash.digest('hex').slice(0, 16)
await writeFile(
  'dist/sw.js',
  `
const version=${JSON.stringify(version)}, files=${JSON.stringify(files)}
self.addEventListener('install',e=>e.waitUntil(caches.open(version).then(c=>c.addAll(files))))
self.addEventListener('activate',e=>e.waitUntil((async()=>{
 for(const k of await caches.keys())if(k.startsWith('dinkscope-') && k!==version)await caches.delete(k)
 await self.clients.claim()
})()))
self.addEventListener('fetch',e=>{
 if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return
 const key=e.request.mode==='navigate'?'./index.html':e.request
 e.respondWith(caches.open(version).then(async c=>(await c.match(key,{ignoreVary:true}))||fetch(e.request)))
})`,
)
