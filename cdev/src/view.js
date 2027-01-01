// Darstellung: Glas, Milchkörper mit echter Oberfläche, Strahl/Tropfen als Metaballs, Pfützen, Raum.
import * as T from 'three';
import { outerR, innerR, BOT, H, WN, MAXP, MOUTH } from './milk.js';
import { FLOOR, TABLE } from './rigid.js';

const V3 = (x, y, z) => new T.Vector3(x, y, z);
const SUN = V3(-.55, .78, .5).normalize();
const MILK = /* glsl */`
  uniform samplerCube env; uniform vec3 sun; uniform mat4 viewMatrixInv;
  vec3 milkShade(vec3 N, vec3 V, float gloss, float occ){
    float d = dot(N, sun), w = clamp((d + .45) / 1.45, 0., 1.);
    vec3 alb = vec3(.97, .96, .93);
    vec3 amb = mix(vec3(.30,.255,.21), vec3(.46,.465,.475), N.y*.5+.5) * occ;
    // Streulicht im Inneren: warme Schattengrenze statt hartem Schwarz
    vec3 sss = vec3(.16,.10,.055) * smoothstep(-.5,.15,d) * smoothstep(.75,.05,d);
    vec3 c = alb * (amb*1.16 + w*w*vec3(.60,.58,.54) + sss);
    float F = .025 + .6*pow(1.-max(dot(N,V),0.),5.);
    c += gloss * F * textureLod(env, reflect(-V,N), 1.5).rgb;
    c += gloss * .55 * pow(max(dot(N, normalize(sun+V)),0.), 160.);
    return c;
  }`;

function canvasTex(w, h, draw, rep) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(...rep); } return t;
}
const rnd = (() => { let s = 7; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

function wood(g, w, h) {
  const P = 5, ph = h / P;
  for (let p = 0; p < P; p++) {
    const b = 150 + rnd() * 22; g.fillStyle = `rgb(${b + 22},${b - 24},${b - 74})`; g.fillRect(0, p * ph, w, ph);
    g.save(); g.beginPath(); g.rect(0, p * ph, w, ph); g.clip();
    const k = rnd() * 9, kx = rnd() * w, ky = (p + .3 + rnd() * .4) * ph;
    for (let i = 0; i < 95; i++) {
      const y = p * ph + i / 95 * ph * 1.1; g.strokeStyle = `rgba(${80 + rnd() * 40},${42 + rnd() * 20},12,${.05 + rnd() * .17})`; g.lineWidth = .6 + rnd() * 2.4; g.beginPath();
      for (let x = 0; x <= w; x += 16) { const d = Math.exp(-((x - kx) ** 2) / 9000) * 26 * Math.sign(y - ky) * Math.exp(-Math.abs(y - ky) / 40); g.lineTo(x, y + Math.sin(x * .004 + k) * 7 + Math.sin(x * .013 + k * 2) * 2 + d); } g.stroke();
    }
    g.restore(); g.fillStyle = 'rgba(40,20,6,.55)'; g.fillRect(0, p * ph, w, 1.6);
  }
}
function tiles(g, w, h) {
  g.fillStyle = '#8d867b'; g.fillRect(0, 0, w, h); const n = 4, s = w / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const d = (i + j) % 2, b = (d ? 66 : 196) + rnd() * 9; g.fillStyle = d ? `rgb(${b},${b + 22},${b + 26})` : `rgb(${b + 10},${b + 4},${b - 10})`; g.fillRect(i * s + 2, j * s + 2, s - 4, s - 4);
    for (let k = 0; k < 260; k++) { g.fillStyle = `rgba(${d ? '255,255,255' : '90,70,50'},${rnd() * .07})`; g.fillRect(i * s + 3 + rnd() * (s - 8), j * s + 3 + rnd() * (s - 8), 1 + rnd() * 3, 1 + rnd() * 3); }
  }
}
function label(g, w, h) {
  g.clearRect(0, 0, w, h); g.textAlign = 'center'; g.fillStyle = '#1d4f91'; const x = w / 2;
  g.font = `900 ${h * .36}px "Arial Rounded MT Bold","Nunito",system-ui,sans-serif`; g.fillText('Milch', x, h * .43);
  g.fillRect(x - w * .2, h * .53, w * .4, h * .018);
  g.font = `700 ${h * .105}px system-ui,sans-serif`; g.fillText('3,8 % Fett', x, h * .7); g.font = `600 ${h * .085}px system-ui,sans-serif`; g.fillText('1 Liter', x, h * .84);
}

export class View {
  constructor(canvas, sim) {
    this.sim = sim; const r = this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    r.shadowMap.enabled = true; r.shadowMap.type = T.PCFSoftShadowMap; r.toneMapping = T.NeutralToneMapping; r.toneMappingExposure = .95; r.autoClear = true;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const s = this.scene = new T.Scene(); s.background = new T.Color('#d9b99a'); s.fog = new T.Fog('#d9b99a', 15, 34);
    this.cam = new T.PerspectiveCamera(34, 1, .3, 60); this.yaw = .32; this.pitch = .3; this.dist = 8.6; this.look = V3(0, 1.05, 0);
    this.environment(); this.room(); this.makeMilk(); this.makeGlass(); this.makeLid(); this.makeDrops(); this.makeFilms(); this.makeShards(); this.resize();
  }
  environment() {
    const e = new T.Scene(), add = (c, k, x, y, z, w, h, d) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(k), side: T.DoubleSide })); m.position.set(x, y, z); e.add(m); };
    add('#a98467', .75, 0, 0, 0, 30, 20, 30); add('#5d4634', .6, 0, -9.5, 0, 29, .5, 29); add('#e9dfd2', .8, 0, 9.5, 0, 29, .5, 29);
    for (const a of [-1, 1]) for (const b of [-1, 1]) add('#eaf3ff', 7.5, -14, 2.4 + b * 2.5, 4 + a * 2.6, .2, 4.5, 4.7);          // Sprossenfenster links
    add('#fff0dc', 2.6, 14, 2, -3, .2, 9, 3); add('#ffe2b8', 5, 3, 9, 6, 5, .2, 2.2); add('#3b2a20', .5, 4, -3, 14, 12, 9, .3);
    const rt = new T.WebGLCubeRenderTarget(256, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, type: T.HalfFloatType });
    const tm = this.r.toneMapping; this.r.toneMapping = T.NoToneMapping; new T.CubeCamera(.1, 100, rt).update(this.r, e); this.r.toneMapping = tm; this.env = rt.texture;
    const pm = new T.PMREMGenerator(this.r); this.scene.environment = pm.fromScene(e, .03).texture; this.scene.environmentIntensity = .62; pm.dispose();
  }
  room() {
    const s = this.scene, sh = m => { m.castShadow = m.receiveShadow = true; s.add(m); return m; };
    const sun = this.sun = new T.DirectionalLight('#fff0d8', 2.5); sun.castShadow = true; sun.shadow.mapSize.set(1536, 1536); const c = sun.shadow.camera; c.left = -6; c.right = 6; c.top = 6; c.bottom = -6; c.near = 1; c.far = 40; sun.shadow.bias = -.0006; sun.shadow.normalBias = .02; sun.shadow.radius = 4; s.add(sun, sun.target);
    s.add(new T.HemisphereLight('#fff4e6', '#b08a68', .55));
    const ft = canvasTex(1024, 1024, tiles, [7.5, 7.5]), fl = new T.Mesh(new T.PlaneGeometry(90, 90), new T.MeshStandardMaterial({ map: ft, roughness: .42 })); fl.rotation.x = -Math.PI / 2; fl.position.y = FLOOR; fl.receiveShadow = true; s.add(fl);
    const wm = new T.MeshStandardMaterial({ map: canvasTex(1024, 768, wood), roughness: .5 }), side = new T.MeshStandardMaterial({ color: '#9c683c', roughness: .6 });
    const top = sh(new T.Mesh(new T.BoxGeometry(TABLE.x * 2, TABLE.th, TABLE.z * 2), [side, side, wm, side, side, side])); top.position.y = -TABLE.th / 2;
    const leg = new T.CylinderGeometry(.2, .13, -FLOOR - TABLE.th, 20); for (const a of [-1, 1]) for (const b of [-1, 1]) { const m = sh(new T.Mesh(leg, side)); m.position.set(a * (TABLE.x - .45), (FLOOR - TABLE.th) / 2, b * (TABLE.z - .45)); }
    for (const b of [-1, 1]) { const m = sh(new T.Mesh(new T.BoxGeometry(TABLE.x * 2 - .9, .5, .12), side)); m.position.set(0, -.6, b * (TABLE.z - .45)); }
  }
  makeMilk() {
    const pts = []; for (let i = 0; i <= 70; i++) { const y = BOT + (H - BOT) * i / 70; pts.push(new T.Vector2(i === 0 ? .36 : Math.min(innerR(y), y > 2.2 ? MOUTH : outerR(y) - .012) + (y < 2.2 && y > .14 ? .014 : 0), y)); }
    pts.unshift(new T.Vector2(.0001, BOT)); pts.push(new T.Vector2(.0001, H));
    const g = new T.LatheGeometry(pts, 128);
    this.hTex = new T.DataTexture(new Uint16Array(WN * WN), WN, WN, T.RedFormat, T.HalfFloatType); this.hTex.minFilter = this.hTex.magFilter = T.LinearFilter;
    const rt = new T.DataTexture(new Uint16Array(128).map((_, i) => T.DataUtils.toHalfFloat(Math.max(.02, innerR((i + .5) / 128 * H)))), 128, 1, T.RedFormat, T.HalfFloatType); rt.minFilter = rt.magFilter = T.LinearFilter; rt.needsUpdate = true;
    this.mu = { rT: { value: rt }, env: { value: this.env }, sun: { value: SUN }, U: { value: V3(0, 1, 0) }, T1: { value: V3(1, 0, 0) }, T2: { value: V3(0, 0, 1) }, C: { value: V3() }, D: { value: 0 }, L: { value: .5 }, hT: { value: this.hTex }, eye: { value: V3() }, on: { value: 1 } };
    const surf = `uniform vec3 U,T1,T2,C; uniform float D,L,on; uniform sampler2D hT;
      float hh(vec3 p){ vec3 q=p-C; return texture2D(hT, vec2(dot(q,T1),dot(q,T2))/(2.*L)+.5).r; }
      float above(vec3 p){ return dot(p,U)-D-hh(p); }`;
    const m = new T.ShaderMaterial({ uniforms: this.mu, side: T.DoubleSide, vertexShader: `varying vec3 vL,vN; void main(){ vL=position; vN=normal; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `${MILK} ${surf} uniform sampler2D rT; uniform vec3 eye; uniform mat4 projectionMatrix, modelMatrix; varying vec3 vL,vN;
      void main(){
        if(on<.5||above(vL)>0.) discard;
        vec3 rd=normalize(vL-eye), p=vL, N=normalize(vN); float occ=1.;
        if(!gl_FrontFacing){
          float dn=dot(rd,U); if(abs(dn)<1e-4) discard; float t=(D-dot(eye,U))/dn;
          for(int i=0;i<4;i++){ p=eye+rd*t; t=(D+hh(p)-dot(eye,U))/dn; } p=eye+rd*t;
          if(t<0.||length(p.xz)>texture2D(rT,vec2(p.y/2.42,.5)).r+.016||p.y>2.43||p.y<0.) discard;
          float e=L/${WN}.*1.3; float gx=(hh(p+T1*e)-hh(p-T1*e))/(2.*e), gy=(hh(p+T2*e)-hh(p-T2*e))/(2.*e);
          N=normalize(U-T1*gx-T2*gy); if(dot(N,rd)>0.) N=-N; occ=.9;
        } else { if(dot(N,rd)>0.) N=-N; occ=mix(.86,1.,smoothstep(0.,-.06,above(p))); }
        vec4 cp=projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.); gl_FragDepth=clamp(cp.z/cp.w*.5+.5,0.,1.);
        vec3 Nw=normalize(mat3(modelMatrix)*N), Vw=-normalize(mat3(modelMatrix)*rd);
        gl_FragColor=vec4(milkShade(Nw,Vw,gl_FrontFacing?.15:1.,occ),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    this.milk = new T.Mesh(g, m); this.milk.castShadow = true; this.milk.frustumCulled = false; this.milk.matrixAutoUpdate = false;
    this.milk.customDepthMaterial = new T.ShaderMaterial({ uniforms: this.mu, side: T.DoubleSide, vertexShader: `varying vec3 vL; void main(){ vL=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: `#include <packing>
      ${surf} varying vec3 vL; void main(){ if(on<.5||above(vL)>0.) discard; gl_FragColor=packDepthToRGBA(gl_FragCoord.z); }` });
    this.scene.add(this.milk);
  }
  makeGlass() {
    const pts = []; for (let i = 0; i <= 90; i++) pts.push(new T.Vector2(outerR(H * i / 90), H * i / 90)); pts.unshift(new T.Vector2(.3, .035), new T.Vector2(.37, .005)); pts.unshift(new T.Vector2(.0001, .05));
    for (let i = 0; i <= 6; i++) { const a = i / 6 * Math.PI; pts.push(new T.Vector2(.2 + .025 * Math.cos(a), H + .018 * Math.sin(a))); } for (let i = 0; i <= 8; i++) pts.push(new T.Vector2(MOUTH + .002, H - .02 - i * .028));
    const g = this.glassGeo = new T.LatheGeometry(pts, 80);
    const FW = 64, FH = 72; this.film = { w: FW, h: FH, a: new Float32Array(FW * FH), b: new Uint8Array(FW * FH) };
    this.fTex = new T.DataTexture(this.film.b, FW, FH, T.RedFormat, T.UnsignedByteType); this.fTex.minFilter = this.fTex.magFilter = T.LinearFilter; this.fTex.wrapS = T.RepeatWrapping;
    this.film.dir = Array.from({ length: FW }, (_, i) => { const a = (i + .5) / FW * 2 * Math.PI; return [Math.sin(a), Math.cos(a)]; });
    const lab = canvasTex(1024, 512, label);
    const mk = (side, back, isShard) => new T.ShaderMaterial({ side, transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor, uniforms: { env: { value: this.env }, sun: { value: SUN }, fT: { value: this.fTex }, lab: { value: lab } },
      vertexShader: `varying vec3 vP,vN,vL; void main(){ vL=${isShard ? 'position+offs' : 'position'}; vec4 w=modelMatrix*vec4(position,1.); vP=w.xyz; vN=mat3(modelMatrix)*normal; gl_Position=projectionMatrix*viewMatrix*w; }`.replace('void main', (isShard ? 'uniform vec3 offs; ' : '') + 'void main'),
      fragmentShader: `uniform samplerCube env; uniform vec3 sun; uniform sampler2D fT,lab; varying vec3 vP,vN,vL;
      float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); vec4 h=fract(sin(vec4(dot(i,vec2(12.98,78.2)),dot(i+vec2(1,0),vec2(12.98,78.2)),dot(i+vec2(0,1),vec2(12.98,78.2)),dot(i+1.,vec2(12.98,78.2))))*43758.5); return mix(mix(h.x,h.y,f.x),mix(h.z,h.w,f.x),f.y); }
      void main(){
        vec3 V=normalize(cameraPosition-vP),N=normalize(vN); if(dot(N,V)<0.) N=-N; float nv=dot(N,V);
        float F=.04+.96*pow(1.-nv,5.), edge=pow(1.-nv,2.2);
        vec3 R=reflect(-V,N); vec3 c=textureLod(env,R,.4).rgb*F*1.15 + textureLod(env,normalize(R+vec3(.05,-.04,.03)),1.6).rgb*F*.45;
        c+=(${back ? '.25' : '1.'})*pow(max(dot(N,normalize(sun+V)),0.),420.)*2.2;
        float base=smoothstep(.16,.0,vL.y)*.28${isShard ? '+.12' : ''};
        float a=edge*${back ? '.34' : '.42'}+base; vec3 tint=mix(vec3(.50,.60,.56),vec3(.16,.24,.215),edge);
        c=c+tint*a*.8; a=min(a+F*.5,1.);
        float an=atan(vL.x,vL.z)/6.28318+1.; float f=texture2D(fT,vec2(an,vL.y/${H.toFixed(2)})).r;
        float st=n2(vec2(an*46.,vL.y*2.2+1.))*.6+n2(vec2(an*130.,vL.y*7.))*.4; f*=smoothstep(1.02-f*1.15,1.35-f*.9,st+f*.35);
        f*=.5*${back ? '.75' : '1.'}; c=c*(1.-f*.2)+vec3(.74,.715,.66)*f; a=a+f*(1.-a);
        ${back ? '' : `vec2 lu=vec2((fract(an+.5)-.5)*6.28318*.465/1.16+.5,(vL.y-.42)/.58); if(lu.x>0.&&lu.x<1.&&lu.y>0.&&lu.y<1.${isShard ? '' : '&&gl_FrontFacing'}){ float l=texture2D(lab,lu).a; c=mix(c,vec3(.018,.075,.27)+c*.35,l); a=mix(a,1.,l); }`}
        a=clamp(max(a,max(c.r,max(c.g,c.b))),.0001,1.); gl_FragColor=vec4(c/a,a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor.rgb*=a;
      }` });
    this.gm = mk(T.DoubleSide, false, true); this.glass = new T.Group(); this.glass.matrixAutoUpdate = false;
    const bk = new T.Mesh(g, mk(T.BackSide, true)), fr = new T.Mesh(g, mk(T.FrontSide, false)); bk.renderOrder = 3; fr.renderOrder = 6; fr.castShadow = true;
    this.glassDepth = new T.ShaderMaterial({ side: T.DoubleSide, vertexShader: 'void main(){ gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `#include <packing>
      void main(){ vec2 q=mod(floor(gl_FragCoord.xy),3.); if(q.x+q.y*3.>1.5) discard; gl_FragColor=packDepthToRGBA(gl_FragCoord.z); }` });
    fr.customDepthMaterial = this.glassDepth; this.glass.add(bk, fr); this.scene.add(this.glass);
    this.pick = new T.Mesh(new T.CylinderGeometry(.55, .68, 2.9, 10), new T.MeshBasicMaterial()); this.pick.geometry.translate(0, 1.2, 0); this.pick.matrixAutoUpdate = false;
  }
  makeLid() {
    const g = new T.CylinderGeometry(.252, .262, .15, 96, 1), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x, z); if (r > .1) { const k = 1 + .012 * Math.cos(Math.atan2(x, z) * 24); p.setX(i, x * k); p.setZ(i, z * k); } } g.computeVertexNormals();
    const top = canvasTex(256, 256, (c, w) => { c.fillStyle = '#1d4f91'; c.fillRect(0, 0, w, w); c.strokeStyle = '#f4efe4'; c.lineWidth = 7; c.beginPath(); c.arc(w / 2, w / 2, w * .37, 0, 7); c.stroke(); c.fillStyle = '#f4efe4'; c.textAlign = 'center'; c.font = `800 ${w * .2}px system-ui,sans-serif`; c.fillText('Milch', w / 2, w * .57); });
    const blue = new T.MeshStandardMaterial({ color: '#1d4f91', metalness: .45, roughness: .3, envMapIntensity: 1.5 });
    this.lid = new T.Mesh(g, [blue, new T.MeshStandardMaterial({ map: top, metalness: .3, roughness: .32, envMapIntensity: 1.5 }), new T.MeshStandardMaterial({ color: '#e9e4da', roughness: .6 })]); this.lid.castShadow = true; this.scene.add(this.lid);
  }
  makeDrops() {
    const g = this.dg = new T.BufferGeometry(); this.dp = new T.BufferAttribute(this.sim.drops.pos, 3).setUsage(T.DynamicDrawUsage); this.dr = new T.BufferAttribute(this.sim.drops.r, 1).setUsage(T.DynamicDrawUsage); g.setAttribute('position', this.dp); g.setAttribute('rad', this.dr);
    this.pm = new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneFactor, uniforms: { S: { value: 1 } },
      vertexShader: `attribute float rad; uniform float S; varying float vZ,vR; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*m; vZ=-m.z; vR=rad*1.8; gl_PointSize=max(2.,S*vR/vZ); }`,
      fragmentShader: `varying float vZ,vR; void main(){ vec2 q=gl_PointCoord*2.-1.; q.y=-q.y; float r=dot(q,q); if(r>1.) discard; float w=(1.-r)*(1.-r); gl_FragColor=vec4(q*w,(vZ-vR*.6*sqrt(1.-r))*w,w); }` });
    this.pts = new T.Points(g, this.pm); this.pts.frustumCulled = false; this.ps = new T.Scene(); this.ps.add(this.pts);
    this.rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false });
    const q = new T.BufferGeometry(); q.setAttribute('position', new T.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    this.cu = { env: { value: this.env }, sun: { value: SUN }, tx: { value: this.rt.texture }, P: { value: new T.Matrix4() }, Pi: { value: new T.Matrix4() }, VI: { value: new T.Matrix4() } };
    const m = new T.ShaderMaterial({ uniforms: this.cu, transparent: true, vertexShader: 'varying vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: `${MILK} uniform sampler2D tx; uniform mat4 P,Pi,VI; varying vec2 u; void main(){ vec4 s=texture2D(tx,u); if(s.w<.16) discard; vec2 n=s.xy/s.w*1.25; float z=s.z/s.w; vec3 N=normalize(vec3(n,sqrt(max(.06,1.-dot(n,n)))));
        vec4 c=P*vec4(0.,0.,-z,1.); gl_FragDepth=clamp(c.z/c.w*.5+.5,0.,1.); vec4 e=Pi*vec4(u*2.-1.,1.,1.); vec3 V=-normalize(e.xyz/e.w);
        gl_FragColor=vec4(milkShade(normalize(mat3(VI)*N),normalize(mat3(VI)*V),.9,1.),smoothstep(.16,.24,s.w));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` });
    this.comp = new T.Mesh(q, m); this.comp.frustumCulled = false; this.comp.renderOrder = 4; this.scene.add(this.comp);
  }
  makeFilms() {
    this.films = [this.sim.drops.table, this.sim.drops.floor].map(f => {
      const t = new T.DataTexture(new Uint16Array(f.nx * f.nz), f.nx, f.nz, T.RedFormat, T.HalfFloatType); t.minFilter = t.magFilter = T.LinearFilter;
      const m = new T.MeshStandardMaterial({ color: '#e6e9ea', roughness: .13, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      m.onBeforeCompile = s => {
        s.uniforms.hT = { value: t }; s.uniforms.tx = { value: new T.Vector2(f.nx, f.nz) }; s.uniforms.cell = { value: f.dx };
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vU;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU=vec2(uv.x,1.-uv.y);');
        s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
          varying vec2 vU; uniform sampler2D hT; uniform vec2 tx; uniform float cell;
          float bic(vec2 u){ vec2 p=u*tx-.5,i=floor(p),f=p-i; vec2 a=(1.-f)*(1.-f)*(1.-f)/6.,b=(4.-6.*f*f+3.*f*f*f)/6.,d=f*f*f/6.,c=1.-a-b-d; vec2 g0=a+b,g1=c+d,o0=(i-.5+b/g0)/tx,o1=(i+1.5+d/g1)/tx;
            return g0.y*(g0.x*texture2D(hT,o0).r+g1.x*texture2D(hT,vec2(o1.x,o0.y)).r)+g1.y*(g0.x*texture2D(hT,vec2(o0.x,o1.y)).r+g1.x*texture2D(hT,o1).r); }`)
          .replace('#include <map_fragment>', 'vec2 e0=.95/tx; float h0=.25*(bic(vU+e0)+bic(vU-e0)+bic(vU+vec2(e0.x,-e0.y))+bic(vU+vec2(-e0.x,e0.y))); diffuseColor.a=smoothstep(.0022,.0062,h0)*mix(.82,1.,smoothstep(.006,.014,h0)); if(diffuseColor.a<.01) discard;')
          .replace('#include <normal_fragment_maps>', `vec2 e=.8/tx; float gx=(bic(vU+vec2(e.x,0.))-bic(vU-vec2(e.x,0.)))/(1.6*cell), gz=(bic(vU+vec2(0.,e.y))-bic(vU-vec2(0.,e.y)))/(1.6*cell);
            normal=normalize((viewMatrix*vec4(normalize(vec3(-gx,1.,-gz)*vec3(1.9,1.,1.9)),0.)).xyz);`);
      };
      const g = new T.PlaneGeometry(f.hx * 2, f.hz * 2); g.rotateX(-Math.PI / 2); const o = new T.Mesh(g, m); o.position.y = f.y + .012; o.receiveShadow = true; o.renderOrder = 1; o.visible = false; this.scene.add(o); return { f, t, o };
    });
  }
  // Scherben vorab als Voronoi-Zellen auf der Glasfläche
  makeShards() {
    this.gm.uniforms.env.value = null; const g = this.glassGeo, pos = g.attributes.position, idx = g.index.array, seeds = [], defs = this.sim.shardDefs = [];
    seeds.push([0, .03, 0]); for (let i = 0; i < 46; i++) { const y = .12 + 2.2 * (i + .5) / 46 + (rnd() - .5) * .1, a = i * 2.39996 + rnd() * .9, r = outerR(y); seeds.push([Math.sin(a) * r, y, Math.cos(a) * r]); }
    const cells = seeds.map(() => []), P = i => [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let t = 0; t < idx.length; t += 3) {
      const a = P(idx[t]), b = P(idx[t + 1]), c = P(idx[t + 2]), m = [0, 1, 2].map(k => (a[k] + b[k] + c[k]) / 3); let bi = 0, bd = 1e9;
      seeds.forEach((s, i) => { let d = Math.hypot(m[0] - s[0], (m[1] - s[1]) * .8, m[2] - s[2]); if (i === 0) d = Math.hypot(m[0], m[2]) < .36 && m[1] < .1 ? -1 : 9; if (d < bd) { bd = d; bi = i; } }); cells[bi].push([a, b, c]);
    }
    const key = p => p.map(x => Math.round(x * 2000)).join();
    for (const tris of cells) {
      if (tris.length < 4) continue; const c = [0, 0, 0]; for (const t of tris) for (const p of t) for (let k = 0; k < 3; k++) c[k] += p[k] / tris.length / 3;
      const inn = p => { const r = Math.hypot(p[0], p[2]), k = r > .04 ? Math.max(.2, (r - .034) / r) : 1; return p[1] < .06 ? [p[0], p[1] + .06, p[2]] : [p[0] * k, p[1], p[2] * k]; };
      const v = [], put = (...ps) => { for (const p of ps) v.push(p[0] - c[0], p[1] - c[1], p[2] - c[2]); }, ed = new Map();
      for (const t of tris) { put(...t); put(inn(t[0]), inn(t[2]), inn(t[1])); for (let k = 0; k < 3; k++) { const a = t[k], b = t[(k + 1) % 3], ka = key(a), kb = key(b); if (ka === kb) continue; if (ed.has(kb + '|' + ka)) ed.delete(kb + '|' + ka); else ed.set(ka + '|' + kb, [a, b]); } }
      for (const [a, b] of ed.values()) put(a, inn(a), b, b, inn(a), inn(b));
      const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.Float32BufferAttribute(v, 3)); geo.computeVertexNormals(); geo.computeBoundingSphere();
      const pts = []; for (const d of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [-1, -1, 0], [0, 1, 1], [0, -1, -1]]) { let b = -1e9, q; for (let i = 0; i < v.length; i += 3) { const x = v[i] * d[0] + v[i + 1] * d[1] + v[i + 2] * d[2]; if (x > b) { b = x; q = [v[i], v[i + 1], v[i + 2]]; } } pts.push(q); }
      const R = geo.boundingSphere.radius, mass = Math.max(.004, .42 * tris.length * 3 / idx.length), I = mass * R * R * .3, mat = this.gm.clone(); mat.uniforms.env.value = this.env; mat.uniforms.fT.value = this.fTex; mat.uniforms.lab = this.gm.uniforms.lab; mat.uniforms.sun = this.gm.uniforms.sun; mat.uniforms.offs = { value: V3(...c) };
      const mesh = new T.Mesh(geo, mat); mesh.visible = false; mesh.castShadow = true; mesh.customDepthMaterial = this.glassDepth; mesh.renderOrder = 5; this.scene.add(mesh); defs.push({ c, points: pts, mass, inertia: [I, I, I], mesh });
    }
  }
  resize() {
    const w = innerWidth, h = innerHeight; this.r.setPixelRatio(this.dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix();
    const k = this.dpr > 1.3 ? .6 : 1; this.rt.setSize(Math.round(w * this.dpr * k), Math.round(h * this.dpr * k)); this.pm.uniforms.S.value = this.rt.height / Math.tan(this.cam.fov * Math.PI / 360); this.h = h; this.w = w;
  }
  camera(dt, fast) {
    const c = this.sim.center(), b = this.sim, l = this.look, floorish = c[1] < -2.5;
    const tl = b.broken ? 0 : Math.sin(Math.min(2, Math.max(-2, b.tilt + b.twist))) * .7, cy = Math.cos(this.yaw), sy = Math.sin(this.yaw);
    if (b.script) { const w = Math.sign(b.script.to[0]) * .5; this.yaw += Math.atan2(Math.sin(w - this.yaw), Math.cos(w - this.yaw)) * (1 - Math.exp(-dt * 3)); }
    this.zo = (this.zo || 0) + ((Math.abs(tl) * .3) - (this.zo || 0)) * (1 - Math.exp(-dt * 3));
    const ty = b.broken ? b.breakY + .9 : c[1] > 0 ? Math.max(.95, c[1] * .75 + .15 - Math.abs(tl) * .45) : c[1] + .2, k = 1 - Math.exp(-dt * (fast ? 99 : b.drag ? 1.6 : c[1] < 0 || b.bottle.v[1] < -12 ? 13 : 3.2));
    l.x += (c[0] + tl * cy - l.x) * k; l.y += (ty - l.y) * k; l.z += (c[2] - tl * sy - l.z) * k;
    const nar = Math.max(1, .62 / Math.max(.3, this.cam.aspect) * .92), D = this.dist * nar * (b.broken ? 1.12 : 1 + this.zo), p = Math.max(.04, this.pitch + (this.tip ||= 0)); this.tip += ((floorish ? .22 : 0) - this.tip) * (1 - Math.exp(-dt * 3));
    this.cam.position.set(l.x + D * Math.sin(this.yaw) * Math.cos(p), Math.max(FLOOR + .5, l.y + D * Math.sin(p)), l.z + D * Math.cos(this.yaw) * Math.cos(p));
    // Platz für die Bedienleiste unten lassen
    this.cam.setViewOffset(this.w, this.h, 0, Math.round(this.h * .055), this.w, this.h); this.cam.lookAt(l); this.cam.updateMatrixWorld();
    this.sun.target.position.copy(l); this.sun.position.copy(l).addScaledVector(SUN, 18); this.sun.target.updateMatrixWorld();
  }
  wet(dt) { // Milchfilm an der Glaswand: entsteht, wo Milch war, und läuft ab
    const S = this.sim.slosh, F = this.film, u = S.ul, k1 = Math.exp(-dt / 2.6), k2 = Math.exp(-dt / 20); 
    for (let j = 0; j < F.h; j++) {
      const y = (j + .5) / F.h * H, r = Math.max(.1, innerR(y));
      for (let i = 0; i < F.w; i++) { const d = F.dir[i], k = j * F.w + i, x = S.vol > 0 ? d[0] * r * u[0] + y * u[1] + d[1] * r * u[2] - S.d : 1; let a = F.a[k]; a = x < .01 ? 1 : a * (a > .42 ? k1 : k2); F.a[k] = a; F.b[k] = (x < -.02 ? .15 : a) * 255; }
    }
    this.fTex.needsUpdate = true;
  }
  clearWet() { this.film.a.fill(0); this.wet(0); }
  render(dt) {
    const s = this.sim, b = s.bottle, S = s.slosh, q = new T.Quaternion(...b.q), M = this.glass.matrix.compose(V3(...b.p), q, V3(1, 1, 1)); this.pick.matrix.copy(M); this.pick.matrixWorld.copy(M);
    this.glass.visible = !s.broken; this.glass.matrixWorldNeedsUpdate = true; this.milk.visible = !s.broken && S.vol > 0; this.milk.matrix.copy(M); this.milk.matrixWorldNeedsUpdate = true;
    const m = this.mu; if (this.milk.visible && S.c) { m.U.value.set(...S.ul); m.T1.value.set(...S.t1); m.T2.value.set(...S.t2); m.C.value.set(...S.c); m.D.value = S.d; m.L.value = S.L; m.eye.value.copy(this.cam.position).applyMatrix4(M.clone().invert()); const d = this.hTex.image.data; for (let i = 0; i < d.length; i++) d[i] = T.DataUtils.toHalfFloat(S.h[i]); this.hTex.needsUpdate = true; }
    if (!s.broken) { this.wa = (this.wa || 0) + dt; if (this.wa > .03) { this.wet(this.wa); this.wa = 0; } }
    this.lid.position.set(...s.lid.p); this.lid.quaternion.set(...s.lid.q);
    for (const d of s.shardDefs) d.mesh.visible = false; for (const x of s.shards) { const o = x.def.mesh; o.visible = true; o.position.set(...x.p); o.quaternion.set(...x.q); }
    for (const { f, t, o } of this.films) if (f.dirty) { const d = t.image.data, h = f.h; for (let i = 0; i < d.length; i++) d[i] = h[i] ? T.DataUtils.toHalfFloat(h[i]) : 0; t.needsUpdate = true; f.dirty = false; o.visible = f.b[2] >= f.b[0]; }
    const n = s.drops.n; this.comp.visible = n > 0;
    if (n) {
      this.dg.setDrawRange(0, n); for (const [a, k] of [[this.dp, 3], [this.dr, 1]]) { a.clearUpdateRanges(); a.addUpdateRange(0, n * k); a.needsUpdate = true; }
      const c = this.cam; this.cu.P.value.copy(c.projectionMatrix); this.cu.Pi.value.copy(c.projectionMatrixInverse); this.cu.VI.value.copy(c.matrixWorld);
      this.r.setRenderTarget(this.rt); this.r.setClearColor(0, 0); this.r.clear(); this.r.render(this.ps, c); this.r.setRenderTarget(null);
    }
    this.r.render(this.scene, this.cam);
  }
}
