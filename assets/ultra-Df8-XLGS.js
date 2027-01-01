import{a as e,i as t,n,o as r,r as i}from"./realistic-DYXpodNp.js";import{$a as a,$o as o,Ba as s,It as c,Mt as l,Oi as u,Pa as d,Rn as f,Xn as p,ai as m,as as h,ea as g,fs as _,is as v,no as y,oi as b,pn as x,rs as S,vi as C,xn as w,zr as T}from"./road-mesh-COzFBHNc.js";var E=4,D=`
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,O=`
uniform sampler2D uPicture, uShade, uGlow;
uniform vec2 uTexel;
uniform float uSunShare;
void main() {
  vec4 picture = texelFetch(uPicture, ivec2(gl_FragCoord.xy), 0);
  vec3 c = picture.rgb;
  vec2 shade = textureLod(uShade, gl_FragCoord.xy * uTexel, 0.0).rg;
  float sunlit = uSunShare * shade.g * smoothstep(0.3, 0.62, dot(c, vec3(0.2126, 0.7152, 0.0722)));
  float own = step(picture.a, 0.1);
  float kept = pow(mix(shade.r, 1.0, max(0.6 * sunlit, 0.55 * own)), 1.0 / 2.2);
  kept = min(1.0, kept / mix(picture.a, 1.0, own));
  float noise = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  vec3 glow = textureLod(uGlow, gl_FragCoord.xy * uTexel, 0.0).rgb * 0.09;
  float changed = max(1.0 - step(1.0, kept), step(0.0005, glow.g));
  c = pow(pow(c * kept, vec3(2.2)) * (1.0 - glow) + glow, vec3(1.0 / 2.2)); // brighter, and never past white
  gl_FragColor = vec4(c + noise * changed, 1.0);
}`;function k(e,t,n,i=null){let s=new w(1,1,o),u=new _(1,1,{samples:E,depthTexture:s});u.isXRRenderTarget=!0,u.texture.colorSpace=a,u.texture.internalFormat=`RGBA8`,u.storeMultisampledDepthBuffer=!1;let d=new x(new Uint8Array([255,255,255,255]),1,1);d.needsUpdate=!0;let p=new x(new Uint8Array([0,0,0,255]),1,1);p.needsUpdate=!0;let m={uPicture:{value:u.texture},uShade:{value:d},uGlow:{value:p},uTexel:{value:new S(1,1)},uSunShare:r.uSunShare},h=new l;h.setAttribute(`position`,new f([-1,-1,0,3,-1,0,-1,3,0],3));let g=new b(h,new y({uniforms:m,vertexShader:D,fragmentShader:O,depthTest:!1,depthWrite:!1}));g.frustumCulled=!1;let v=new c;return{render(r,a=null){r?.mark?.(t),a?.begin(),e.setRenderTarget(u),e.render(t,n),a?.end(),m.uShade.value=r?.render()??d,m.uGlow.value=i?.render(u)??p,e.setRenderTarget(null),e.render(g,v)},resize(e,t,n){let r=Math.floor(e*n),a=Math.floor(t*n);u.setSize(r,a),i?.resize(r,a),m.uTexel.value.set(1/r,1/a)},depthTexture:s,target:u,get textureBytes(){return u.width*u.height*4*2*5}}}var A=4096,j=A/2,M=[{half:16,step:4,from:8,to:11.5,soft:[.025,.065]},{half:64,step:8,from:40,to:54,soft:[.08,.16]},{half:256,step:16,from:200,to:238,soft:[.28,.45]}],N=60,P={CASCADES:1},F={uShadowAtlas:{value:null},uShadowMats:{value:M.map(()=>new m)},uShadowBoxes:{value:M.map(e=>new h(2*e.half/j,e.from,e.to,0))},uShadowSoft:{value:M.map(e=>new S(...e.soft))},uShadowFrom:{value:new v}};function ee(a,o){let c=new w(A,A);c.compareFunction=515,c.minFilter=c.magFilter=T;let l=new _(A,A,{format:s,depthTexture:c});l.scissorTest=!0;let d=t();F.uShadowAtlas.value=c;let f=M.map((e,t)=>{let n=new u(-e.half,e.half,e.half,-e.half,0,800);return n.layers.set(1),F.uShadowBoxes.value[t].w=0,{...e,i:t,camera:n,texel:2*e.half/j,state:{centre:null,dirtyAt:null,step:e.step},pending:!1}}),p={calls:0,triangles:0},m=new v,h=e=>(t,n,r,i)=>(m.set(t,n,r).applyMatrix4(e.camera.matrixWorldInverse),Math.abs(m.x)<=e.half+i&&Math.abs(m.y)<=e.half+i&&m.z<=i&&m.z>=-800-i);function g(t,n,s,c,u){let f=r.uSunDir.value,{camera:m,i:g}=t,_=i(n,s,c,f,t.texel);m.position.set(_[0]+f.x*400,_[1]+f.y*400,_[2]+f.z*400),m.lookAt(..._),m.updateMatrixWorld(),u?.(h(t));let v=g%2,y=g>>1;l.viewport.set(v*j,y*j,j,j),l.scissor.copy(l.viewport);let b=[],x=[],S=a.getRenderTarget(),C=a.info;e(o,d,b),g===M.length-1&&function(e){o.traverse(t=>{let n=t.isMesh&&/^tree:cast:(\d+)$/.exec(t.name)?.[1],r=n&&o.getObjectByName(`tree:${n}:2`);r&&(e.push([t,t.geometry]),t.geometry=r.geometry)})}(x);let w=b.map(([e])=>e.geometry).filter(e=>e.userData.flat);for(let e of w)e.setDrawRange(e.userData.flat,1/0);a.setRenderTarget(l),a.clear?.();let T=C.autoReset?0:C.render.calls,E=C.autoReset?0:C.render.triangles;a.render(o,m),p.calls+=C.render.calls-T,p.triangles+=C.render.triangles-E,a.setRenderTarget(S);for(let[e,t]of b)e.material=t;for(let[e,t]of x)e.geometry=t;for(let e of w)e.setDrawRange(0,1/0);F.uShadowMats.value[g].set(.25,0,0,.25+v/2,0,.25,0,.25+y/2,0,0,.5,.5,0,0,0,1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse),F.uShadowBoxes.value[g].w=1,t.state.centre=[n,s,c],t.state.dirtyAt=null,t.pending=!1}let y=(e,t,n)=>{F.uShadowFrom.value.set(e,t,n)};return{follow:y,update(e,t,r,i,a,{force:o=!1,before:s}={}){for(let e of f)e.pending&&e.state.dirtyAt===null&&(e.state.dirtyAt=a);let c=o?f:[f.find(o=>n(o.state,e,t,r,i,a))].filter(Boolean);c.length&&(p={calls:0,triangles:0});for(let n of c)g(n,e,t,r,s);return y(e,t,r),c.length>0},dirty(e,t){for(let n of f){let r=n.state.centre;if(r){if(e!==void 0){let i=(e,t)=>Math.max(0,e*256-8-t,t-(e+1)*256-8);if(Math.hypot(i(e,r[0]),i(t,r[2]))>n.half*Math.SQRT2+N)continue}n.pending=!0}}},stats:()=>p,target:l,textureBytes:A*A*5}}var I=[40,60],L=`
void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }`,R=`
uniform highp sampler2D uDepth;
uniform vec2 uClip;            // near and far
ivec2 size_() { return textureSize(uDepth, 0); }
// metres ahead of the eye; the sky is at far
float ahead(ivec2 p) {
  float d = texelFetch(uDepth, clamp(p, ivec2(0), size_() - 1), 0).x;
  return uClip.x * uClip.y / (uClip.x + (1.0 - d) * (uClip.y - uClip.x));
}
float inside(ivec2 p) { return float(all(greaterThanEqual(p, ivec2(0))) && all(lessThan(p, size_()))); }`,z=`
${R}
uniform vec4 uView;            // half the picture's width and height a metre ahead, and where its middle looks
uniform vec3 uSun;             // toward the sun, as the eye has it

vec3 at(ivec2 p) {
  float z = ahead(p);
  vec2 ndc = (vec2(p) + 0.5) / vec2(size_()) * 2.0 - 1.0;
  return vec3((ndc + uView.zw) * uView.xy * z, -z);
}
// The step to the next pixel along the surface: the side that is nearer in depth, so that an edge is not crossed.
vec3 along(ivec2 p, ivec2 step_, vec3 P) {
  vec3 a = at(p + step_) - P, b = P - at(p - step_);
  float in_a = inside(p + step_), in_b = inside(p - step_);
  return in_a * in_b > 0.5 ? (abs(a.z) < abs(b.z) ? a : b) : (in_a > 0.5 ? a : b);
}

void main() {
  ivec2 h = ivec2(gl_FragCoord.xy), p = min(h * 2, size_() - 1);
  vec3 P = at(p);
  vec3 n = normalize(cross(along(p, ivec2(1, 0), P), along(p, ivec2(0, 1), P)));
  float z = -P.z;
  float perMetre = float(size_().y) * 0.5 / (uView.y * z);  // pixels to a metre there
  float reach = min(${1 .toFixed(3)} * perMetre, 0.09 * float(size_().y));
  float radius = reach / perMetre, r2 = radius * radius;
  // sixteen turns in a square of four by four
  int k = (h.x & 3) + (h.y & 3) * 4;
  float turn = float((k * 7) & 15) / 16.0, shift = float((k * 5 + 3) & 15) / 16.0;
  float low = 0.028 + 0.0006 * z;  // lower than this is nothing: depth's own steps, paving on the ground, a car's painted shade
  float sum = 0.0;
  for (int i = 0; i < 14; i++) {
    float f = (float(i) + shift) / 14.0;
    float a = 6.2831853 * (turn + float(i) * 0.6180340);
    ivec2 q = p + ivec2(floor(vec2(cos(a), sin(a)) * (1.0 + f * reach) + 0.5));
    vec3 v = at(q) - P;
    float d2 = dot(v, v);
    sum += inside(q) * max(dot(v, n) - low, 0.0) * inversesqrt(d2 + 0.0025) * max(1.0 - d2 / r2, 0.0);
  }
  float kept = clamp(1.0 - sum * ${(4.4/14).toFixed(5)}, 0.0, 1.0);
  kept = mix(kept, 1.0, smoothstep(${I[0].toFixed(1)}, ${I[1].toFixed(1)}, z));
  float packed_ = floor(clamp(z / ${80 .toFixed(1)}, 0.0, 1.0) * 65535.0 + 0.5);
  gl_FragColor = vec4(kept, floor(packed_ / 256.0) / 255.0, mod(packed_, 256.0) / 255.0, max(dot(n, uSun), 0.0));
}`,B=`
${R}
uniform sampler2D uHalf;

// 1/z goes evenly over a flat surface on the screen: its step to the next pixel, on the side that is nearer.
float slope(ivec2 p, ivec2 step_, float w) {
  float a = 1.0 / ahead(p + step_) - w, b = w - 1.0 / ahead(p - step_);
  return abs(a) < abs(b) ? a : b;
}

void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float z = ahead(p), w = 1.0 / z;
  vec2 g = vec2(slope(p, ivec2(1, 0), w), slope(p, ivec2(0, 1), w));
  ivec2 first = (p - 1) / 2 - 1, last = textureSize(uHalf, 0) - 1;
  vec2 sum = vec2(0.0);
  float weight = 0.0;
  for (int j = 0; j < 4; j++) {
    for (int i = 0; i < 4; i++) {
      ivec2 h = clamp(first + ivec2(i, j), ivec2(0), last);
      vec4 s = texelFetch(uHalf, h, 0);
      float its = (s.g * 65280.0 + s.b * 255.0) / 65535.0 * ${80 .toFixed(1)};
      float off = abs(1.0 / max(its, 0.01) - w - dot(g, vec2(h * 2 - p)));
      float k = max(1.0 - off / (w * 0.025), 0.0) + 1e-5;
      sum += k * s.ra;
      weight += k;
    }
  }
  sum /= weight;
  // past the fade, the sky among it, nothing at all
  gl_FragColor = vec4(mix(sum.x, 1.0, step(${I[1].toFixed(1)}, z)), sum.y, 0.0, 1.0);
}`;function V(e){e.traverse(e=>{if(e.material)for(let t of[e.material].flat())t.alphaToCoverage&&(t.blendSrcAlpha=t.blendDstAlpha=200),t.transparent&&t.blending===1&&(t.blending=5,t.blendSrc=t.premultipliedAlpha?201:204,t.blendDst=205,t.blendSrcAlpha=200,t.blendDstAlpha=t.userData.lettering?201:205)})}function H(e,t,n){let i=e=>new _(1,1,{format:e,depthBuffer:!1,minFilter:C,magFilter:C}),a=i(g),o=i(d),s={uDepth:{value:e},uClip:{value:new S}},u=new l;u.setAttribute(`position`,new f([-1,-1,0,3,-1,0,-1,3,0],3));let p=(e,t)=>{let n=new b(u,new y({uniforms:{...s,...t},vertexShader:L,fragmentShader:e,depthTest:!1,depthWrite:!1}));return n.frustumCulled=!1,n},m=new h,x=new v,w=p(z,{uView:{value:m},uSun:{value:x}}),T=p(B,{uHalf:{value:a.texture}}),E=new c;return{mark:V,targets:[a,o],render(){let e=t.projectionMatrix.elements;return m.set(1/e[0],1/e[5],e[8],e[9]),s.uClip.value.set(t.near,t.far),x.copy(r.uSunDir.value).transformDirection(t.matrixWorldInverse),n.setRenderTarget(a),n.render(w,E),n.setRenderTarget(o),n.render(T,E),o.texture},resize(e,t,n){let r=Math.floor(e*n),i=Math.floor(t*n);o.setSize(r,i),a.setSize(Math.ceil(r/2),Math.ceil(i/2))},get textureBytes(){return a.width*a.height*4+o.width*o.height*2}}}var U=5,W=.72,G=.93,K=`
varying vec2 vUv;
void main() { vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`,q=e=>`
uniform sampler2D uFrom;
uniform vec2 uTexel;
varying vec2 vUv;
${e?`uniform float uSunShare;`:``}
vec4 at(vec2 d) {
  vec3 c = textureLod(uFrom, vUv + d * uTexel, 0.0).rgb;
  ${e?`float top = max(c.r, max(c.g, c.b)), glow = smoothstep(mix(${G.toFixed(2)}, ${W.toFixed(2)}, uSunShare), 1.0, top);
  c = pow(c, vec3(2.2)) * (glow * glow * 1.6);
  return vec4(c, 1.0 / (1.0 + 4.0 * glow));`:`return vec4(c, 1.0);`}
}
void main() {
  vec4 a = at(vec2(-1.0, -1.0)), b = at(vec2(1.0, -1.0)), c = at(vec2(-1.0, 1.0)), d = at(vec2(1.0, 1.0)), e = at(vec2(0.0));
  float w = a.a + b.a + c.a + d.a + 4.0 * e.a;
  gl_FragColor = vec4((a.rgb * a.a + b.rgb * b.a + c.rgb * c.a + d.rgb * d.a + 4.0 * e.rgb * e.a) / w, 1.0);
}`,J=`
uniform sampler2D uFrom, uOver;
uniform vec2 uTexel;
varying vec2 vUv;
vec3 at(float x, float y) { return textureLod(uFrom, vUv + vec2(x, y) * uTexel, 0.0).rgb; }
void main() {
  vec3 wide = (at(-1.0, 0.0) + at(1.0, 0.0) + at(0.0, -1.0) + at(0.0, 1.0)) * 2.0
    + at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0) + at(0.0, 0.0) * 4.0;
  gl_FragColor = vec4(mix(textureLod(uOver, vUv, 0.0).rgb, wide / 16.0, 0.62), 1.0);
}`;function Y(e){let t=()=>new _(1,1,{type:p,depthBuffer:!1}),n=Array.from({length:U},t),i=Array.from({length:4},t),a=new l;a.setAttribute(`position`,new f([-1,-1,0,3,-1,0,-1,3,0],3));let o=e=>new y({uniforms:{uFrom:{value:null},uOver:{value:null},uTexel:{value:new S},uSunShare:r.uSunShare},vertexShader:K,fragmentShader:e,depthTest:!1,depthWrite:!1}),s=o(q(!0)),u=o(q(!1)),d=o(J),m=new b(a,s),h=new c;m.frustumCulled=!1;let g=(t,n,r,i=null)=>{t.uniforms.uFrom.value=n.texture,t.uniforms.uTexel.value.set(1/n.width,1/n.height),t.uniforms.uOver.value=i?.texture??null,m.material=t,e.setRenderTarget(r),e.render(m,h)};return{targets:[...n,...i],render(e){g(s,e,n[0]);for(let e=1;e<U;e++)g(u,n[e-1],n[e]);for(let e=3;e>=0;e--)g(d,e===3?n[e+1]:i[e+1],i[e],n[e]);return i[0].texture},resize(e,t){for(let r of[n,i])r.forEach((n,r)=>n.setSize(Math.max(1,e>>r+1),Math.max(1,t>>r+1)))},get textureBytes(){return[...n,...i].reduce((e,t)=>e+t.width*t.height*8,0)}}}var X=22,Z=1e4,Q=25,te=2e4,$=2,ne=2e3;function re(e){let t=0,n=0,r=!1,i=[];return{frame(a,o){if(r||o||!(a>0)||a>ne||(i.push(a),(n+=a)<(t<$?Z:te)))return!1;let s=i.sort((e,t)=>e-t)[i.length>>1];return i=[],n=0,t<$?(s>X&&e(++t),!1):r=s>Q}}}function ie(e,t){let n=e.getContext(),r=e.getRenderTarget();try{for(let r of t){e.setRenderTarget(r);let t=n.checkFramebufferStatus(n.FRAMEBUFFER);if(t!==n.FRAMEBUFFER_COMPLETE)throw Error(`a ${r.width} x ${r.height} target cannot be made (${t})`)}}finally{e.setRenderTarget(r)}}async function ae({renderer:e,scene:t,camera:n,realistic:r,onFail:i}){let a=Y(e),o=k(e,t,n,a),s=H(o.depthTexture,n,e),{blades:c}=r.ground,l=!1,u=0,d={calls:0,triangles:0};e.info.autoReset=!1,e.info.reset();let f=e=>{u=e,c.shed(u>=1)},p=re(f);return{render(){o.render(u>=2?null:s,r.wetPicture);let{calls:t,triangles:n}=e.info.render;d={calls:t,triangles:n},e.info.reset()},resize(t,n,c){if(o.resize(t,n,c),s?.resize(t,n,c),!l)try{ie(e,[o.target,...s?.targets??[],...a.targets,r.shadows.target])}catch(e){l=!0,i(e)}},shed:f,timing:(e,t)=>p.frame(e,t),stats:()=>({...d,textureBytes:[o,s,a,r.shadows,c].reduce((e,t)=>e+(t?.textureBytes??0),0)})}}export{ee as createShadows,P as defines,ae as loadUltra,F as uniforms};