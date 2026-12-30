// Mô hình 3D dựng theo loại và kích thước (mm). Trục: x rộng, y cao, z sâu (mặt trước +z)
import * as THREE from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {headline, TYPES} from './core.js';

const DEF = {mcb:[18,81,68],mccb:[75,130,68],rcbo:[36,81,68],socket:[86,86,32],switch:[86,86,30],cable:[12,12,160],
  lamp:[70,125,70],fan:[400,400,160],tv:[970,570,70],fridge:[550,1500,600],washer:[600,850,560],ac:[800,285,200],
  waterheater:[560,340,340],pump:[280,200,180],meter:[130,200,75],contactor:[45,80,85],other:[100,100,60]};
export function dims(d) {
  let [w,h,z] = DEF[d.type];
  if (['mcb','rcbo'].includes(d.type) && d.specs.poles) w = 18 * d.specs.poles;
  if (d.type === 'tv' && d.specs.inches) { w = d.specs.inches*22.1; h = d.specs.inches*12.5+25; }
  return {w: d.size.w || w, h: d.size.h || h, d: d.size.d || z, real: !!(d.size.w && d.size.h && d.size.d)};
}
const mat = (color, o = {}) => new THREE.MeshStandardMaterial({color, roughness:.55, metalness:.05, ...o});
function box(g, w,h,d, x,y,z, color, o) { const m = new THREE.Mesh(new THREE.BoxGeometry(w,h,d), mat(color,o)); m.position.set(x,y,z); g.add(m); return m; }
function cyl(g, r,len, x,y,z, color, axis='y', o) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r,r,len,40), mat(color,o)); m.position.set(x,y,z);
  if (axis === 'x') m.rotation.z = Math.PI/2; if (axis === 'z') m.rotation.x = Math.PI/2; g.add(m); return m;
}
function label(g, d, w,h, x,y,z) {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.max(64, Math.min(512, Math.round(512*h/w)));
  const k = c.getContext('2d'); k.fillStyle = '#fff'; k.fillRect(0,0,c.width,c.height);
  k.fillStyle = '#0b2f4a'; k.textAlign = 'center'; k.textBaseline = 'middle';
  const lines = [d.brand, TYPES[d.type].ten.split(' (')[0], ...headline(d).split(' · ')].filter(Boolean).slice(0,5);
  const fs = Math.min(72, c.height/(lines.length+.5));
  lines.forEach((t,i) => { k.font = `bold ${fs}px Tahoma, sans-serif`; k.fillText(t, c.width/2, c.height/2 + (i-(lines.length-1)/2)*fs*1.1, c.width-20); });
  const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w,h), new THREE.MeshBasicMaterial({map:tx})); p.position.set(x,y,z); g.add(p);
}

export function build(d) {
  const g = new THREE.Group(), {w:W,h:H,d:D} = dims(d), f = D/2, t = d.type, white = 0xf1f1ee, dark = 0x2b2f33, metal = {metalness:.8, roughness:.3};
  if (['mcb','rcbo','contactor'].includes(t)) {
    box(g,W,H,D*.65,0,0,-D*.175,white); box(g,W*.98,H*.56,D*.35,0,0,D*.325,white);
    const n = d.specs.poles || Math.max(1, Math.round(W/18));
    for (let i=0;i<n;i++) { const x = -W/2 + W/n*(i+.5);
      for (const y of [H*.42,-H*.42]) cyl(g, Math.min(4,W/n*.25), 3, x,y,D*.16, 0xb9bec4,'z',metal); }
    if (t !== 'contactor') box(g,W*.7,H*.11,D*.16,0,H*.11,f+D*.04, t==='rcbo'?0x1763b6:dark);
    if (t === 'rcbo') box(g,8,8,4,W*.25,-H*.2,f+1,0xe0a100);
    label(g,d,W*.9,H*.24,0,-H*.1,f+.3);
  } else if (t === 'mccb' || t === 'meter' || t === 'other') {
    box(g,W,H,D,0,0,0, t==='meter'?0xd9dde0:0x3a4046); label(g,d,W*.8,H*.42,0,t==='mccb'?-H*.2:0,f+.5);
    if (t==='mccb') { box(g,W*.45,H*.14,D*.2,0,H*.17,f+D*.1,0x111111); for (let i=0;i<(d.specs.poles||3);i++) box(g,W/6,10,D*.4,-W/2+W/(d.specs.poles||3)*(i+.5),H/2+5,0,0xc98d4b,metal); }
  } else if (t === 'socket' || t === 'switch') {
    box(g,W,H,8,0,0,f-4,white); box(g,W*.6,H*.6,D-8,0,0,-4,0xc9ccc6);
    const n = Math.min(6, d.specs.gangs || 1);
    for (let i=0;i<n;i++) { const x = -W*.4 + W*.8/n*(i+.5);
      if (t==='switch') { const r = box(g,W*.8/n*.9,H*.62,5,x,0,f+2,0xffffff); r.rotation.x = .09; box(g,3,8,1,x,H*.2,f+7,0xd33); }
      else { const s = Math.min(1, 2/n); cyl(g,Math.min(19,W*.36/n),2,x,1,f-1,0xdcdfda,'z'); for (const dx of [-9*s,9*s]) cyl(g,3.4*s,3,x+dx,6,f,dark,'z'); box(g,4*s,9,3,x,-13,f,dark); } }
    label(g,d,W*.86,H*.14,0,-H*.41,f+.4);
  } else if (t === 'cable') {
    const n = Math.min(5, d.specs.cores || 1), sec = d.specs.section || 2.5;
    const rc = Math.sqrt(sec/Math.PI), ri = rc + .9, R = n===1 ? ri : ri*(n<3?2.1:2.5), L = D, s = 6/R*2;
    const c = new THREE.Group(); const colors = [0xc62828,0x1565c0,0x2e7d32,0xf9a825,0x222222];
    cyl(c,R,L*.62,0,0,-L*.19,0x30353a,'z');
    for (let i=0;i<n;i++) { const a = i/n*Math.PI*2, o = n===1?0:R-ri-.2, x=Math.cos(a)*o, y=Math.sin(a)*o;
      cyl(c,ri,L*.24,x,y,L*.24,colors[i],'z'); cyl(c,rc,L*.14,x,y,L*.43,0xc87533,'z',metal); }
    c.scale.set(s,s,1); g.add(c); label(g,d,L*.5,L*.14,0,-L*.22,0);
  } else if (t === 'lamp') {
    const b = new THREE.Mesh(new THREE.SphereGeometry(W/2,32,24), mat(0xfff6cf,{emissive:0xffe58a,emissiveIntensity:.35})); b.position.y = H*.22; g.add(b);
    cyl(g,W*.27,H*.3,0,-H*.14,0,white); cyl(g,W*.2,H*.22,0,-H*.39,0,0xaab0b6,'y',metal); label(g,d,W*.8,H*.2,0,-H*.14,W*.29);
  } else if (t === 'fan') {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(W*.47,W*.025,12,60), mat(0xdfe3e6)); g.add(ring);
    for (let i=0;i<3;i++) { const p = new THREE.Group(); box(p,W*.17,W*.33,6,0,W*.22,0,0x4a90c2); p.rotation.z = i*Math.PI*2/3; g.add(p); }
    cyl(g,W*.11,D*.7,0,0,-D*.15,0xdfe3e6,'z'); label(g,d,W*.2,W*.12,0,0,D*.21);
  } else if (t === 'tv') {
    box(g,W,H,D*.5,0,0,0,0x111316); box(g,W*.96,H*.9,2,0,H*.01,D*.25+1,0x1d3b57,{roughness:.2});
    for (const x of [-W*.3,W*.3]) box(g,W*.04,H*.08,D*2.5,x,-H*.54,0,0x222222); label(g,d,W*.45,H*.3,0,0,D*.25+3);
  } else if (t === 'fridge') {
    box(g,W,H,D-20,0,0,-10,0xc7ccd1,{metalness:.4}); box(g,W,H*.3,20,0,H*.345,f-10,0xd5d9dd,{metalness:.4}); box(g,W,H*.67,20,0,-H*.16,f-10,0xd5d9dd,{metalness:.4});
    box(g,14,H*.16,18,-W*.38,H*.3,f+8,dark); box(g,14,H*.3,18,-W*.38,H*0,f+8,dark); label(g,d,W*.45,H*.14,W*.15,H*.05,f+1);
  } else if (t === 'washer') {
    box(g,W,H,D,0,0,0,white); cyl(g,W*.33,30,0,-H*.08,f+8,0x9aa0a6,'z',metal); cyl(g,W*.25,34,0,-H*.08,f+10,0x1d3b57,'z',{roughness:.15});
    box(g,W,H*.14,6,0,H*.42,f+3,0xdadde0); label(g,d,W*.5,H*.12,0,H*.29,f+1);
  } else if (t === 'ac') {
    box(g,W,H,D,0,0,0,white); box(g,W*.9,H*.14,6,0,-H*.32,f+2,0x55606a); label(g,d,W*.45,H*.4,0,H*.1,f+.5);
  } else if (t === 'waterheater') {
    cyl(g,H/2,W*.86,0,0,0,white,'x'); for (const x of [-W*.46,W*.46]) cyl(g,H*.5,W*.08,x,0,0,0xb7c2cc,'x');
    cyl(g,10,H*.22,-W*.2,-H*.58,0,0x1565c0); cyl(g,10,H*.22,W*.2,-H*.58,0,0xc62828); label(g,d,W*.45,H*.4,0,0,H/2+2);
  } else if (t === 'pump') {
    cyl(g,H*.33,W*.55,-W*.15,0,0,0x2f6f8f,'x'); cyl(g,H*.45,W*.22,W*.25,0,0,dark,'x'); cyl(g,H*.11,H*.3,W*.25,H*.5,0,dark);
    box(g,W*.7,H*.12,D*.7,0,-H*.45,0,0x44494e); label(g,d,W*.4,H*.28,-W*.15,0,H*.34);
  }
  return g;
}

const loader = new GLTFLoader();
export function viewer(el) {
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(35, 1, .01, 1e5);
  const r = new THREE.WebGLRenderer({antialias:true, preserveDrawingBuffer:true}); r.setClearColor(0xeef2f5); r.setPixelRatio(Math.min(2, devicePixelRatio)); el.appendChild(r.domElement);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x667788, 2.2)); const sun = new THREE.DirectionalLight(0xffffff, 1.4); sun.position.set(1,2,3); scene.add(sun);
  const ctl = new OrbitControls(cam, r.domElement); ctl.autoRotate = true; ctl.autoRotateSpeed = 2; ctl.enableDamping = true;
  ctl.addEventListener('start', () => ctl.autoRotate = false);
  let obj;
  const resize = () => { const w = el.clientWidth, h = el.clientHeight; if (w && h) { r.setSize(w,h); cam.aspect = w/h; cam.updateProjectionMatrix(); } };
  const ro = new ResizeObserver(resize); ro.observe(el);
  r.setAnimationLoop(() => { ctl.update(); r.render(scene, cam); });
  const free = o => o?.traverse(m => { m.geometry?.dispose(); [].concat(m.material || []).forEach(x => { x.map?.dispose(); x.dispose(); }); });
  return {
    async show(d, glb) {
      let o;
      if (glb) o = (await loader.parseAsync(await glb.arrayBuffer(), '')).scene;
      else o = build(d);
      if (obj) { scene.remove(obj); free(obj); }
      const b = new THREE.Box3().setFromObject(o), c = b.getCenter(new THREE.Vector3()), s = b.getSize(new THREE.Vector3()).length();
      o.position.sub(c); obj = o; scene.add(o);
      cam.position.set(s*.75, s*.45, s*1.35); cam.near = s/100; cam.far = s*20; cam.updateProjectionMatrix(); ctl.target.set(0,0,0); resize();
    },
    spin() { ctl.autoRotate = !ctl.autoRotate; },
    dispose() { r.setAnimationLoop(null); ro.disconnect(); ctl.dispose(); free(obj); r.dispose(); r.forceContextLoss(); r.domElement.remove(); },
  };
}
