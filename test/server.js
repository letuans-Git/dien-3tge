// Máy chủ thử nghiệm trên máy: kho, Gemini và máy dựng 3D đều là giả lập
import http from 'node:http';
import fs from 'node:fs';
import {make} from '../lib/handlers.js';

const files = new Map(), BASE = 'https://test.public.blob.vercel-storage.com/';
let tag = 0;
const blob = {
  async get(p) { const f = files.get(p); return f && {stream: new Blob([f.body]).stream(), blob:{etag:f.etag}}; },
  async put(p, body, o) {
    await new Promise(r => setTimeout(r, Math.random()*10));
    const f = files.get(p);
    if (f && !o.allowOverwrite) throw new Error('blob already exists');
    if (o.ifMatch && f?.etag !== o.ifMatch) throw new Error('Precondition failed');
    files.set(p, {body: Buffer.from(body), type:o.contentType, etag:String(++tag)});
    return {url: BASE + p};
  },
};
const glb = () => { const j = Buffer.from('{"asset":{"version":"2.0"}}   '.padEnd(28)); const h = Buffer.alloc(20); h.write('glTF'); h.writeUInt32LE(2,4); h.writeUInt32LE(20+j.length,8); h.writeUInt32LE(j.length,12); h.write('JSON',16); return Buffer.concat([h,j]); };
const gradio = async () => ({handle_file: x => x, Client:{connect: async () => ({predict: async ep => ep === '/start_session' ? {} :
  ep === '/preprocess_image' ? {data:[{url:'https://fake.hf/pre.png'}]} : {data:[null, {url:'https://fake.hf/m.glb'}]}})}});
export const mock = {devices: []};
const real = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  u = String(u);
  if (u.startsWith(BASE)) return new Response(files.get(u.slice(BASE.length)).body);
  if (u.startsWith('https://fake.hf/')) return new Response(glb());
  if (u.includes('/models?')) return Response.json({models:[{name:'models/gemini-3.8-flash', supportedGenerationMethods:['generateContent']}]});
  if (u.includes(':generateContent')) {
    const q = o.body, out = q.includes('is_diagram') ? {is_diagram:false, devices:[{type:'switch', name:'Công tắc 3 phím', specs:{gangs:3, current:10}, box:[100,100,800,800]}]} :
      q.includes('inline_data') ? {index:0} : {devices: JSON.parse(process.env.FAKE_PLAN || '[]')};
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(out)}]}}]});
  }
  return real(u, o);
};
const h = make({blob, gradio});
const routes = {'GET /api/library':h.getLibrary, 'POST /api/library':h.postLibrary, 'POST /api/media':h.postMedia, 'POST /api/gemini':h.postGemini, 'POST /api/model3d':h.postModel3d, 'GET /api/status':h.getStatus};
const MIME = {html:'text/html', js:'text/javascript', css:'text/css', png:'image/png', webmanifest:'application/manifest+json'};
http.createServer(async (req, res) => {
  const path = req.url.split('?')[0], fn = routes[req.method + ' ' + path];
  if (fn) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await fn(new Request('http://' + req.headers.host + req.url, {method:req.method, headers:req.headers, body: chunks.length ? Buffer.concat(chunks) : undefined}));
    res.writeHead(r.status, Object.fromEntries(r.headers)); return res.end(Buffer.from(await r.arrayBuffer()));
  }
  if (path.startsWith('/__blob/')) { const f = files.get(path.slice(8)); res.writeHead(f ? 200 : 404, {'content-type': f?.type || 'text/plain'}); return res.end(f?.body); }
  const file = new URL('../public' + (path === '/' ? '/index.html' : path), import.meta.url);
  fs.readFile(file, (e, d) => { res.writeHead(e ? 404 : 200, {'content-type': MIME[file.pathname.split('.').pop()] || 'application/octet-stream'}); res.end(d); });
}).listen(Number(process.env.PORT || 8793), '127.0.0.1', () => console.log('Thử tại http://127.0.0.1:' + (process.env.PORT || 8793)));
