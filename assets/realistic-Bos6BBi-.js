import{$ as e,A as t,At as n,B as r,Bt as i,C as a,Ct as o,D as s,Dt as c,E as l,Et as u,F as d,Ft as f,G as p,H as m,Ht as h,I as g,It as _,J as v,K as y,L as b,Lt as x,M as S,Mt as C,N as w,Nt as T,O as E,Ot as D,P as O,Pt as ee,Q as k,R as A,Rt as j,S as M,St as te,T as ne,Tt as re,U as ie,V as N,Vt as ae,W as oe,X as se,Y as ce,Z as le,_ as ue,_t as de,a as fe,at as pe,b as me,bt as he,c as ge,ct as _e,d as et,dt as P,et as tt,f as nt,ft as rt,g as F,gt as it,h as at,ht as ot,i as st,it as ct,j as lt,jt as ut,k as dt,kt as ft,l as pt,lt as mt,m as ht,mt as gt,n as _t,nt as en,o as tn,ot as nn,p as rn,pt as an,q as on,r as sn,rt as cn,s as ln,st as I,t as un,tt as dn,u as fn,ut as pn,v as mn,vt as hn,w as gn,wt as _n,x as er,xt as tr,y as nr,yt as rr,z as ir,zt as ar}from"./index-CBU_934T.js";var or=-1e4,sr=-1e4,cr=.121,lr=.4,ur=.35,dr=.96,fr=(e,t)=>[e[0]+t[0],e[1]+t[1],e[2]+t[2]],pr=(e,t,n)=>[e[0]+(t[0]-e[0])*n,e[1]+(t[1]-e[1])*n,e[2]+(t[2]-e[2])*n],mr=(e,t)=>({P:new Float64Array(3*e),N:new Float64Array(3*e),F:new Float64Array(4*e),C:new Float64Array(3*e),S:new Float32Array(4*e),M:new Float32Array(3*e),D:new Float32Array(4*e),G:new Float32Array(e),I:new Uint32Array(t),verts:e}),hr=[[`position`,`P`,3],[`normal`,`N`,3],[`color`,`C`,3],[`aFac`,`F`,4],[`aStyle`,`S`,4],[`aMat`,`M`,3],[`aDoor`,`D`,4],[`aGround`,`G`,1]],gr=null,_r=class{constructor(){this.a=gr??mr(16384,32768),gr=null,this.n=0,this.ni=0,this.dress=null,this.layer=null,this.parapetEdges=[]}get P(){return this.a.P.subarray(0,3*this.n)}get N(){return this.a.N.subarray(0,3*this.n)}get C(){return this.a.C.subarray(0,3*this.n)}get F(){return this.a.F.subarray(0,4*this.n)}get M(){return this.a.M.subarray(0,3*this.n)}get D(){return this.a.D.subarray(0,4*this.n)}get G(){return this.a.G.subarray(0,this.n)}get I(){return this.a.I.subarray(0,this.ni)}get empty(){return this.ni===0}begin(e){this.dress=e,this.parapetEdges.length=0}vert(e,t,n,r,i,a=0,o=0,s=0,c=0,l=lt){let u=this.dress,d=this.layer;d===null&&(i===u.trim?d=u.trimLayer:r[1]<-.5?(d=u.trimLayer,i=u.trim):i===u.roof?r[1]>.999?(d=u.flatLayer,i=u.flat):d=u.roofLayer:d=u.wallLayer);let f=this.n;f===this.a.verts&&this.grow(2*f,this.a.I.length);let{P:p,N:m,C:h,F:g,S:_,M:v,D:y,G:b}=this.a,x=3*f,S=4*f;return p[x]=e,p[x+1]=t,p[x+2]=n,m[x]=r[0],m[x+1]=r[1],m[x+2]=r[2],h[x]=i[0],h[x+1]=i[1],h[x+2]=i[2],g[S]=a,g[S+1]=o,g[S+2]=s,g[S+3]=c,_[S]=l[0],_[S+1]=l[1],_[S+2]=l[2],_[S+3]=l[3],v[x]=d,v[x+1]=u.windowType,v[x+2]=u.seed,y[S]=or,y[S+1]=0,y[S+2]=0,y[S+3]=0,b[f]=sr,this.n=f+1,f}grow(e,t){let n=this.a,r=mr(e,t);for(let[,e]of hr)r[e].set(n[e]);r.I.set(n.I),this.a=r}tri(e,t,n){let{P:r,N:i}=this.a,a=3*e,o=3*t,s=3*n,c=r[o]-r[a],l=r[o+1]-r[a+1],u=r[o+2]-r[a+2],d=r[s]-r[a],f=r[s+1]-r[a+1],p=r[s+2]-r[a+2];(l*p-u*f)*i[a]+(u*d-c*p)*i[a+1]+(c*f-l*d)*i[a+2]<0?this.roofTri(e,t,n):this.index(e,t,n)}roofTri(e,t,n){this.index(e,n,t)}index(e,t,n){this.ni+3>this.a.I.length&&this.grow(this.a.verts,2*this.a.I.length);let r=this.a.I;r[this.ni++]=e,r[this.ni++]=t,r[this.ni++]=n}quad(e,t,n,r){this.tri(e,t,n),this.tri(e,n,r)}quad3(e,t,n,r,i,a,o){this.layer=o;let s=this.corner(e,i,a);this.corner(t,i,a),this.corner(n,i,a),this.corner(r,i,a),this.layer=null,this.quad(s,s+1,s+2,s+3)}corner(e,t,n){return this.vert(e[0],e[1],e[2],t,n,0,0,0,4,lt)}box(e,t,n,r,i,a,o=``){let s=(e,t,n,r,s,c)=>{if(o.includes(e))return;let l=n[1]*r[2]-n[2]*r[1],u=n[2]*r[0]-n[0]*r[2],d=n[0]*r[1]-n[1]*r[0],f=1/(Math.sqrt(l*l+u*u+d*d)||1);l*=f,u*=f,d*=f,c*(l*s[0]+u*s[1]+d*s[2])<0&&(l=-l,u=-u,d=-d);let p=fr(t,n);this.quad3(t,p,fr(p,r),fr(t,r),[l,u,d],i,a)};s(`left`,e,n,r,t,-1),s(`right`,fr(e,t),n,r,t,1),s(`bottom`,e,t,r,n,-1),s(`top`,fr(e,n),t,r,n,1),s(`back`,e,t,n,r,-1),s(`front`,fr(e,r),t,n,r,1)}setDoor(e,{x:t,z:n,nx:r,nz:i,half:a,low:o,high:s}){let{P:c,N:l,F:u,D:d}=this.a;for(let f=e;f<this.n;f++){if(u[4*f+3]!==1||l[3*f]*r+l[3*f+2]*i<.999)continue;let e=t-c[3*f],p=n-c[3*f+2];Math.abs(e*r+p*i)>cr||(d[4*f]=u[4*f]+p*r-e*i,d[4*f+1]=a,d[4*f+2]=o,d[4*f+3]=s)}}setGround(e,t){let{P:n,F:r,G:i}=this.a;for(let a=e;a<this.n;a++){let e=r[4*a+3];(e===1||e===2)&&(i[a]=t(n[3*a],n[3*a+2]))}}onPiece(e,{lx:t,lz:n,nx:r,nz:i,len:a}){let{P:o,N:s,F:c}=this.a,l=c[4*e+3];if(l!==1&&l!==2&&l!==3||s[3*e]*r+s[3*e+2]*i<dr)return null;let u=o[3*e]-t,d=o[3*e+2]-n,f=u*i-d*r;return Math.abs(u*r+d*i)>cr||f<-.6||f>a+.6?null:[f,o[3*e+1]]}cutBelow(e,t,n){let{P:r,F:i}=this.a,{lx:a,lz:o,nx:s,nz:c}=t;for(let l=e;l<this.n;l++){if(!this.onPiece(l,t)||r[3*l+1]>=n)continue;let e=(r[3*l]-a)*s+(r[3*l+2]-o)*c;i[4*l+1]+=n-r[3*l+1],r[3*l]-=e*s,r[3*l+1]=n,r[3*l+2]-=e*c}}restyle(e,t,{windowType:n,style:r,datum:i,uStart:a,col:o,layer:s}){let{P:c,C:l,F:u,S:d,M:f}=this.a;for(let p=e;p<this.n;p++){let e=this.onPiece(p,t);if(!e)continue;let m=c[3*p+1]-u[4*p+1],h=u[4*p+2];u[4*p+2]=(h<0?-1:1)*Math.max(.001,Math.abs(h)+m-i),u[4*p]=t.len-e[0]-a,u[4*p+1]=c[3*p+1]-i,u[4*p+3]=3,d.set(r,4*p),f[3*p+1]=n,o&&(l.set(o,3*p),f[3*p]=s)}}lowerTop(e,{lx:t,lz:n,nx:r,nz:i,len:a},o,s={col:this.dress.wall,layer:this.dress.wallLayer},{level:c=3,out:l=lr,side:u=ur}={}){let d=t*r+n*i,f=t*i-n*r,p=[[r,i,c-d],[-r,-i,l+d],[i,-r,u-f],[-i,r,a+u+f]],m=new Set,h=[],g=e=>{let{P:t,F:n}=this.a,r=n[4*e+3];return t[3*e+1]>o||(r===1||r===2||r===3)&&Math.abs(n[4*e+2])>o-t[3*e+1]+n[4*e+1]};for(let t=this.ni-3;t>=0&&this.a.I[t]>=e;t-=3){let e=[this.a.I[t],this.a.I[t+1],this.a.I[t+2]];e.some(g)&&this.split(t,e,p,m,h)}for(let{p:e,q:t,plane:[n,r]}of h){let[i,a]=e[1]>t[1]?[e,t]:[t,e];i[1]<o+.01||Math.hypot(a[0]-i[0],a[2]-i[2])<.01||(a[1]<o&&(a=pr(a,i,(o-a[1])/(i[1]-a[1]))),this.quad3([i[0],o,i[2]],[a[0],o,a[2]],a,i,[n,0,r],s.col,s.layer))}let{P:_,F:v}=this.a;for(let e of m){let t=v[4*e+3],n=t===1||t===2||t===3,r=_[3*e+1]-v[4*e+1];_[3*e+1]>o&&(n&&(v[4*e+1]-=_[3*e+1]-o),_[3*e+1]=o),n&&Math.abs(v[4*e+2])>o-r&&(v[4*e+2]=Math.sign(v[4*e+2])*(o-r))}}split(e,t,n,r,i){let a=e=>{let{P:t}=this.a;return[t[3*e],t[3*e+1],t[3*e+2]]},o=t.map(e=>({i:e,on:null})),s=[];for(let e of n){let[t,n,r]=e,i=o.map(({i:e})=>t*this.a.P[3*e]+n*this.a.P[3*e+2]+r);if(i.every(e=>e>=-1e-6))continue;if(i.every(e=>e<=1e-6))return;let a=[],c=[];o.forEach((t,n)=>{let r=(n+1)%o.length,s=o[r];if(i[n]>=0?a.push(t):c.push(t),i[n]>=0==i[r]>=0)return;let l=i[n]/(i[n]-i[r]);a.push({i:this.between(t.i,s.i,l),on:e}),c.push({i:this.between(t.i,s.i,l),on:null})}),o=a,s.push(c)}let c=[o,...s].flatMap(e=>e.slice(2).map((t,n)=>[e[0].i,e[n+1].i,e[n+2].i]));this.a.I.set(c[0],e);for(let e of c.slice(1))this.index(...e);o.forEach((e,t)=>{let n=o[(t+1)%o.length];r.add(e.i),e.on&&e.on===n.on&&i.push({p:a(e.i),q:a(n.i),plane:e.on})})}between(e,t,n){let r=this.n;r===this.a.verts&&this.grow(2*r,this.a.I.length);for(let[,t,n]of hr){let i=this.a[t];for(let t=0;t<n;t++)i[n*r+t]=i[n*e+t]}for(let[i,a]of[[`P`,3],[`F`,3],[`G`,1]]){let o=this.a[i],s=i===`F`?4:a;for(let i=0;i<a;i++)o[s*r+i]+=(o[s*t+i]-o[s*e+i])*n}return this.n=r+1,r}mesh(e){let t=new mt;for(let[e,n,r]of hr)t.setAttribute(e,new it(this.a[n].subarray(0,r*this.n),r));t.setIndex(new j(this.I,1)),t.computeBoundingSphere();let n=new c(t,e);return n.matrixAutoUpdate=!1,n}release(){gr=this.a,this.a=null}},L={stone:0,brick:1,darkBrick:2,siding:3,plaster:4,concrete:5,metal:6,shingle:7,slate:8,gravel:9},ei=I.materials,ti=e=>new Set(e.split(` `)),ni=ti(`parking stadium`),ri=ti(`industrial warehouse transportation container`),ii=ti(`shed garage garages carport hut kiosk service barn stable cowshed farm_auxiliary pavilion greenhouse`),ai=ti(`garage garages carport`),oi=ti(`church chapel synagogue`),si=ti(`house detached semidetached_house terrace bungalow cabin residential`),ci=ti(`apartments hotel dormitory`),li=ti(`retail commercial`),ui=ti(`house detached semidetached_house terrace bungalow shed garage hut cabin`),di=250,fi=600,pi=.52,mi=e=>[[`brick`,e/2],[`darkBrick`,e/2]],hi={deck:{walls:[[`concrete`,1]],roof:[[`concrete`,1]],windows:0,door:null},industrial:{walls:[[`metal`,70],[`concrete`,30]],roof:[[`metal`,1]],windows:0,door:`garage`},outbuilding:{walls:[[`siding`,60],[`metal`,25],[`brick`,15]],roof:[[`shingle`,70],[`metal`,30]],windows:0,door:null},church:{walls:[[`brick`,65],[`stone`,20],[`siding`,15]],roof:[[`slate`,50],[`shingle`,50]],windows:5,door:`hall`},campusOld:{walls:[[`stone`,1]],roof:[[`slate`,1]],windows:2,door:`hall`},campusBig:{walls:[[`stone`,70],[`darkBrick`,15],[`concrete`,15]],roof:[[`slate`,1]],windows:2,door:`hall`},house:{walls:[[`siding`,70],...mi(25),[`plaster`,5]],roof:[[`shingle`,75],[`metal`,17],[`slate`,8]],windows:1,door:`house`},apartment:{walls:[...mi(70),[`siding`,30]],roof:[[`shingle`,1]],windows:1,door:`hall`},shop:{walls:[...mi(65),[`plaster`,25],[`concrete`,10]],roof:[[`shingle`,60],[`metal`,40]],windows:4,door:`shop`},civic:{walls:[...mi(75),[`concrete`,25]],roof:[[`shingle`,1]],windows:1,door:`hall`}};function gi(e,t,n,r){return ni.has(e)?`deck`:ri.has(e)?`industrial`:ii.has(e)&&!(e===`service`&&t>=di)?`outbuilding`:oi.has(e)?`church`:e===`university`||e===`college`||r&&(e===`dormitory`||e===`yes`&&t>fi)?n||t<=fi?`campusOld`:`campusBig`:si.has(e)||e===`yes`&&t<di?`house`:ci.has(e)?`apartment`:li.has(e)?`shop`:`civic`}function _i(e,t){let n=t*e.reduce((e,t)=>e+t[1],0);for(let[t,r]of e)if((n-=r)<0)return t;return e.at(-1)[0]}var ea=([e,t,n])=>.2126*e+.7152*t+.0722*n;function ta(e,t,n){let r=ui.has(e),i=n>0&&t/n>=2.4&&t/n<=5?n:Math.max(1,Math.round(t/(r?2.9:3.6)),Math.ceil(t/4.4));return Math.min(5,Math.max(2.4,t/i))}function na(e,{height:n,lv:r=0,campus:i=!1}){let a=e.id.indexOf(`_`),o=a<0?e.id:e.id.slice(0,a),c=e=>gn(`${gn(o+e)}${e}`),l=Math.abs(en(e.rings[0])),u=e.roof?.faces??[],d=u.some(e=>!e.flat),f=!e.roof||u.some(e=>e.flat),p=e.main??{area:l,pitched:d},m=gi(e.kind,p.area,p.pitched,i),h=hi[m],g=function(e,t,n){return e&&(t===`campusBig`&&/\b(Hall|Library)\b/.test(e)||(t===`shop`||t===`civic`)&&n&&/Virginia Tech|Conference Center/.test(e))?`stone`:null}(e.name,m,i),_=t(e.dress),v=_?.wall?.mat,y=v?v===`stone`:m===`campusOld`||m===`campusBig`||g===`stone`,b=1+(gn(`${o}j`)-.5)*2*ei.jitter,x=(e,t,n=1)=>w(_i(e,c(t)),n),S=e=>e===`glass`?`plaster`:e,C=v?S(v):g??(e.kind===`greenhouse`?`plaster`:_i(h.walls,c(`W`)));!v&&m===`outbuilding`&&e.name&&C===`metal`&&(C=`siding`);let T=_?.roof?.mat??(y||m===`campusOld`||m===`campusBig`?`slate`:_i(h.roof,c(`r`))),D=c(`f`)<.5,O=C===`siding`||C===`metal`,ee=x(y?ei.trim.campus:O||C===`brick`||C===`darkBrick`?ei.trim.light:ei.trim.other,`m`),k=O?L.plaster:L.concrete,A=_?.windows??(m===`campusBig`&&C!==`stone`?3:h.windows),[j,M]=v===`glass`&&A?s:E[A];m===`deck`&&(j=-1);let te=m===`outbuilding`?ai.has(e.kind)?`garage`:null:h.door,ne=(te===`shop`?ei.door.shop:y?ei.door.campus:ei.door.town).filter(([e])=>function(e,t){let[n,r]=[e,t].map(([e,t,n])=>.2126*e+.7152*t+.0722*n+.05).sort((e,t)=>e-t);return r/n}(w(e),ee)>=2),re=C===`brick`||C===`darkBrick`,ie=_?.windows===0,N=_?.roof&&w(_.roof.hex),ae=N??w(_i(D?ei.roof.membrane:ei.roof.gravel,0),b),oe=(N?ea(N)>.3:D)?L.plaster:L.gravel,se=_?.flat??!1;return{cls:m,wall:v?w(_.wall.hex):x(ei.wall[C],`t`,b),roof:se?[...ae]:N?[...N]:x(ei.roof[T],`u`,b),flat:ae,trim:ee,wallLayer:L[C],roofLayer:se?oe:L[T],flatLayer:oe,trimLayer:k,windowType:A,band:_?.second?{col:w(_.second.hex),layer:L[S(_.second.mat)],where:_.second.where}:null,style:[_?.floors?dt(n,_.floors,e.top-e.base):ta(e.kind,n,r),_?.windows?Math.min(j*(.9+.2*c(`w`)),M-pi):j*(.9+.2*c(`w`)),M,0],seed:c(`s`),door:te&&{type:te,col:x(ne,`d`),layer:L.plaster},glass:{col:x(ei.glass,`g`),layer:L.plaster},step:{col:x(ei.step,`e`),layer:L.concrete},post:{col:ee,layer:L.plaster},porch:!ie&&m===`house`&&l>=50&&l<=300&&c(`p`)<.55,chimney:!ie&&!se&&m===`house`&&d&&c(`h`)<.6?{col:x(ei.chimney,`k`),layer:L.brick}:null,eave:!d||se?0:m===`house`||m===`outbuilding`?.35:.25,cornice:!f||m===`outbuilding`||m===`industrial`?null:m===`shop`&&re?`bracket`:`coping`}}var ra=2.2,ia=1,aa=.6,oa=40,sa=.3,ca=.5,la=6,ua=24,da=1.5;function fa(e){let t=Array.isArray(e)?new Map(e.map(e=>[ce(e.tx,e.tz),e.json])):null,n=t?e=>t.get(e):t=>e.json(t),i=new Map,a=(e,t)=>{let r=ce(e,t),a=i.get(r);if(a)return a;let o=n(r);if(o===void 0)return null;let[s,c]=le(e,t),l=e=>e.map((e,t)=>(t%2?c:s)+e/10);return i.set(r,a={roads:[...o?.p??[],...N(o?.r)].filter(e=>e.k===`road`).map(e=>({pts:l(e.pts),w:e.w})),records:(o?.b??[]).map(e=>({id:e.id,rings:e.r.map(l)})),surface:void 0,*make(){return this.surface===void 0&&(this.surface=o?.r?yield*m(yield*ir(o.r,e,t)):null),this.surface}}),a};function*o(e,t,n,r){for(let i=-1;i<=1;i++)for(let o=-1;o<=1;o++){let[s,c]=le(e+o,t+i);if(n<s-ua||n>s+256+ua||r<c-ua||r>c+256+ua)continue;let l=a(e+o,t+i);l&&(yield l)}}let s=new Map,c=(e,t)=>{let n=ce(e,t),i=s.get(n);if(!i){i={roads:[],records:[]},i.paving=(n,i,a)=>{let s=-1/0;for(let c of o(e,t,n,i)){let e=r(c.make())?.at(n,i,a+da);e&&(e.kind===`walk`||e.kind===`junction`)&&(s=Math.max(s,e.h))}return s===-1/0?a:s},i.use=n=>{let r=a(e,t);r&&n&&r.surface===void 0&&(r.surface=n)},i.prepare=function*(n,r){for(let i of o(e,t,n,r))yield*i.make()};for(let n=-1;n<=1;n++)for(let r=-1;r<=1;r++){let o=a(e+r,t+n);o&&(i.roads.push(...o.roads),i.records.push(...o.records))}s.set(n,i)}return i};return c.forget=(e,t,n)=>{for(let r of[i,s])for(let i of r.keys()){let[a,o]=v(i);Math.max(Math.abs(a-e),Math.abs(o-t))>n&&r.delete(i)}},c}function pa(e,t,n,r,i,a){let o=i-n,s=a-r,c=o*o+s*s,l=c?Math.max(0,Math.min(1,((e-n)*o+(t-r)*s)/c)):0;return[n+o*l,r+s*l]}var ma=(e,t,n,r,i,a)=>{let[o,s]=pa(e,t,n,r,i,a);return Math.hypot(e-o,t-s)};function ha(e,t,n,r){let i=(e,t,n)=>(t[0]-e[0])*(n[1]-e[1])-(t[1]-e[1])*(n[0]-e[0]);return i(e,t,n)*i(e,t,r)<0&&i(n,r,e)*i(n,r,t)<0?0:Math.min(ma(...e,...n,...r),ma(...t,...n,...r),ma(...n,...e,...t),ma(...r,...e,...t))}var ga=(t,n,r)=>(t.gaps??[]).some(t=>{let i=e(t);return ha(n,r,[i.ax,i.az],[i.bx,i.bz])<t.w/2+ia});function _a(e,t){let{x:n,z:r,nx:i,nz:a}=e,o=null;for(let{pts:e,w:s}of t){let t=e[0],c=e[1],l=e[2]-t,u=e[3]-c,d=l*l+u*u,f=d?Math.max(0,Math.min(1,((n-t)*l+(r-c)*u)/d)):0,p=t+l*f-n,m=c+u*f-r,h=o?o.dist:oa;if(p*p+m*m>h*h*1.001)continue;let g=Math.hypot(p,m);g>oa||o&&g>=o.dist||g===0||(p*i+m*a)/g<sa||(o={dist:g,w:s})}return o}function eo(e,t){let{a:n,len:r,nx:i,nz:a}=e,o=-a,s=i,c=1/0;for(let{pts:e,w:l}of t){let t=l/2+ca,u=e[0]-n[0],d=e[1]-n[1],f=e[2]-n[0],p=e[3]-n[1],m=u*o+d*s,h=u*i+d*a,g=f*o+p*s,_=f*i+p*a,v=0,y=1,b=g-m;if(b===0){if(m<-t||m>r+t)continue}else{let e=(-t-m)/b,n=(r+t-m)/b;if(v=Math.max(v,Math.min(e,n)),y=Math.min(y,Math.max(e,n)),v>y)continue}let x=h+(_-h)*v,S=h+(_-h)*y;Math.max(x,S)<=0||(c=Math.min(c,Math.max(0,Math.min(x,S))-t))}return c}var to=new WeakMap;function no(e){let t=to.get(e);if(!t){t=[1/0,1/0,-1/0,-1/0];for(let n=0;n<e.length;n+=2)t[0]=Math.min(t[0],e[n]),t[1]=Math.min(t[1],e[n+1]),t[2]=Math.max(t[2],e[n]),t[3]=Math.max(t[3],e[n+1]);to.set(e,t)}return t}var ro=new WeakMap;function io(e){let t=ro.get(e);return t||(t=new Float64Array(4*e.length),e.forEach((e,n)=>t.set(no(e.rings[0]),4*n)),ro.set(e,t)),t}function ao(e,t,n,r){let i=io(e),[a,o,s,c]=no(t),l=[];for(let t=0,u=0;t<e.length;t++,u+=4)i[u]<s+r&&i[u+2]>a-r&&i[u+1]<c+r&&i[u+3]>o-r&&e[t].id!==n&&l.push(e[t]);return l}var oo=new WeakMap;function so(e){let t=oo.get(e);if(!t){let{pts:n,w:r}=e,i=oa+r/2+ca;t=[];for(let e=0;e+3<n.length;e+=2){let a=n[e],o=n[e+1],s=n[e+2],c=n[e+3];t.push({pts:[a,o,s,c],w:r,x0:Math.min(a,s)-i,z0:Math.min(o,c)-i,x1:Math.max(a,s)+i,z1:Math.max(o,c)+i})}oo.set(e,t)}return t}var co=new WeakMap;function lo(e){let t=co.get(e);if(!t){let n=e.flatMap(so),r=new Float64Array(4*n.length);n.forEach((e,t)=>r.set([e.x0,e.z0,e.x1,e.z1],4*t)),co.set(e,t={all:n,boxes:r})}return t}function uo(e,t){let[n,r,i,a]=no(e),{all:o,boxes:s}=lo(t),c=[];for(let e=0,t=0;e<o.length;e++,t+=4)s[t]>i||s[t+2]<n||s[t+1]>a||s[t+3]<r||c.push(o[e]);return c}function fo(e,t,n){let r=e.rings[0],i=r.length,a=[],o=ao(t.records,r,e.id,aa),s=uo(r,t.roads);for(let t=0;t<i;t+=2){let n=[r[t],r[t+1]],s=[r[(t+2)%i],r[(t+3)%i]],c=Math.hypot(s[0]-n[0],s[1]-n[1]);if(c<ra||ga(e,n,s))continue;let l=(s[1]-n[1])/c+0,u=(n[0]-s[0])/c+0,d=(n[0]+s[0])/2,f=(n[1]+s[1])/2;o.some(e=>dn(e.rings,d+l*aa,f+u*aa))||a.push({x:d,z:f,nx:l,nz:u,len:c,a:n,b:s})}if(!a.length)return null;let c=a.map(e=>({wall:e,road:_a(e,s)}));c.sort((e,t)=>(e.road?.dist??1/0)-(t.road?.dist??1/0)||t.wall.len-e.wall.len);let[l,...u]=c.map(({wall:e,road:t})=>{let r=t?t.dist-t.w/2-ca:la;return{...e,road:t!==null,ground:n(e.x+e.nx*.3,e.z+e.nz*.3),room:Math.max(0,Math.min(r,eo(e,s)))}});return{...l,others:u}}var po={house:{w:.95,h:2.1,edge:.1},hall:{w:2,h:2.6,edge:.25},shop:{w:1.2,h:2.4,edge:.1},garage:{w:2.8,h:2.2,edge:.1}},mo=.12,ho=1.9,go=.17,_o=.3,es=8,ts=3,ns=.25,rs=.12,is=1.4,as=3,os=1.8,ss=1.2,cs=1.6,ls=4,us=9,ds=4.5,fs=.45,ps=2.75,ms=.2,hs=.14,gs=2.6,_s=.1,ec=.14,tc=3,nc=.16,rc=.3,ic=.8,ac=1,oc=.6,sc=.15,cc=.12,lc=.18,R=.3,uc=.14,dc=.25,fc=.24,pc=24,mc=.7,hc=.5,gc=1.5,_c=(e,t,n,r,i,a)=>(n-e)*(a-t)-(r-t)*(i-e),el=(e,t,n,r,i,a)=>_c(e[0],e[1],t[0],t[1],n,r)*_c(e[0],e[1],t[0],t[1],i,a)<0&&_c(n,r,i,a,e[0],e[1])*_c(n,r,i,a,t[0],t[1])<0;function tl(e,t){let[n,r,i,a]=no(t[0]),[o,s,c,l]=e;if(Math.min(o[0],s[0],c[0],l[0])>i||Math.max(o[0],s[0],c[0],l[0])<n||Math.min(o[1],s[1],c[1],l[1])>a||Math.max(o[1],s[1],c[1],l[1])<r)return!1;if(e.some(([e,n])=>dn(t,e,n)))return!0;let u=e.flat();for(let n of t)for(let t=0,r=n.length-2;t<n.length;r=t,t+=2)if(tt(u,n[t],n[t+1])||e.some((i,a)=>el(i,e[(a+1)%4],n[r],n[r+1],n[t],n[t+1])))return!0;return!1}function nl(e,t,n){let r=ao(t,e.rings[0],e.id,6),i=n??[];return{ground:e=>i.every(t=>!tl(e,[t])),free:t=>i.every(e=>!tl(t,[e]))&&!tl(t,e.rings)&&r.every(e=>!tl(t,e.rings)),open:(t,n)=>!i.some(e=>tt(e,t,n))&&!dn(e.rings,t,n)&&!r.some(e=>dn(e.rings,t,n))}}function rl(e,t,n){return t?(r,i)=>Math.max(e(r,i),t.heightAt(r,i,n+gc)):e}function il(e,t,n,r){let i=[t[0]-e[0],t[1]-e[1],t[2]-e[2]],a=[n[0]-e[0],n[1]-e[1],n[2]-e[2]],o=[i[1]*a[2]-i[2]*a[1],i[2]*a[0]-i[0]*a[2],i[0]*a[1]-i[1]*a[0]],s=(o[0]*r[0]+o[1]*r[1]+o[2]*r[2]<0?-1:1)/(Math.hypot(o[0],o[1],o[2])||1);return[o[0]*s,o[1]*s,o[2]*s]}var al=(e,t,n,r,i,a,{col:o,layer:s})=>e.quad3(t,n,r,i,il(t,n,r,a),o,s);function ol(e,t,n){let r=-t.nz,i=t.nx,a=(e,n,a)=>[t.x+r*e+t.nx*a,n,t.z+i*e+t.nz*a],o=(e,t)=>{let r=a(e,0,t);return n(r[0],r[2])};return{at:a,ground:o,plan:(e,t,n,r)=>[[e,n],[t,n],[t,r],[e,r]].map(([e,t])=>{let n=a(e,0,t);return[n[0],n[2]]}),low:(e,t,n,r)=>Math.min(o(e,n),o(t,n),o(e,r),o(t,r),o((e+t)/2,r)),box:(n,o,s,c,l,u,{col:d,layer:f},p)=>e.box(a(n,s,l),[r*(o-n),0,i*(o-n)],[0,c-s,0],[t.nx*(u-l),0,t.nz*(u-l)],d,f,p),pane:(n,r,i,o,s,c)=>al(e,a(n,i,s),a(r,i,s),a(r,o,s),a(n,o,s),[t.nx,0,t.nz],c),face:(n,a,o,s,[c,l,u],d)=>al(e,n,a,o,s,[r*c+t.nx*u,l,i*c+t.nz*u],d)}}function sl(e,t,n,r,i=0){if(!e.roof)return e.top;let a=-t.nz,o=t.nx,s=e.roof.loops[0],c=s.y.length,l=1/0;for(let u=0;u<c;u++){let d=(u+1)%c,[f,p]=[u,d].map(e=>{let n=s.xz[2*e]-t.x,r=s.xz[2*e+1]-t.z;return{s:n*a+r*o,o:n*t.nx+r*t.nz}});if(Math.abs(f.o)>.15||Math.abs(p.o)>.15||Math.abs(p.s-f.s)<1e-6)continue;let m=Math.max(n,Math.min(f.s,p.s)),h=Math.min(r,Math.max(f.s,p.s));if(h-m<.01)continue;let[g,_]=s.y[u],v=e.roof.faces[s.face[u]],y=0;if(i&&!v.flat){let[e,n,r]=v.normal;y=hs+Math.max(0,e*t.nx+r*t.nz)*i/n}for(let e of[m,h])l=Math.min(l,g+(_-g)*(e-f.s)/(p.s-f.s)-y)}return l===1/0?e.top:l}function cl(e,t,n,r,i,a,o){let{edge:s}=po[n],c=r/2+s,l={col:t.trim,layer:t.trimLayer};if(e.box(-c,-r/2,o,o+i,0,mo,l,`back bottom top`),e.box(r/2,c,o,o+i,0,mo,l,`back bottom top`),e.box(-c,c,o+i,o+i+a,0,mo,l,`back`),e.pane(-r/2,r/2,o,o+i,.06,t.door),n===`hall`&&e.pane(-.025,.025,o,o+i,.065,l),n===`shop`&&e.pane(-r/2+.14,r/2-.14,o+.3,o+i-.14,.065,t.glass),n===`garage`)for(let t=1;t<4;t++)e.pane(-r/2,r/2,o+i*t/4,o+i*t/4+.03,.065,l)}var ll=e=>Math.ceil(e/go-1e-6)-1;function ul(e,t,n,r,i,a){let o=Math.min(a?es:ts,Math.floor((i-r+1e-6)/_o));for(;o>0&&!t(e.plan(-n/2,n/2,r+.02,r+o*_o));)o--;return Math.max(0,o)}function dl(e,t){let n=e.style[0],r=.28*n,i=.52*n,a=[];for(let e=0;t-.6-e-r>=.6*i;e+=n)a.push([e+r-.07,e+Math.min(r+i,t-.6-e)+.07]);return a}function fl(e,t,n,r,i,a,o,s){let c=i/2,l=ul(e,t,i,a,o,s);if(l<1)return;let u=1;for(let t=0;t<3;t++)u=Math.max(u,Math.min(l,ll(r-e.low(-c,c,a+u*_o,a+u*_o))));let d=(r-e.low(-c,c,a+u*_o,a+u*_o))/(u+1);for(let t=0;t<u;t++){let i=a+t*_o,o=i+_o,s=r-(t+1)*d,l=e.low(-c,c,i,o)-ns;s>l&&e.box(-c,c,l,s,i,o,n.step,`back bottom`)}}function pl(e,t,n,r,i){if(n.len<ls||n.room<cs)return null;for(let a of n.len<=us?[n.len]:[ds]){let o=a/2,s=t.windowType===1?dl(t,sl(e,n,-o,o)-e.base):[],c=s.length?e.base+s[0][0]:1/0,l=Math.max(e.base,n.ground+go,Math.min(n.ground+fs,c));if(l>c+_s)continue;let u=l-e.base,d=Math.min(ps,sl(e,n,-o,o,t.eave)-l);for(let[e]of s.slice(1))e+_s>u+gs&&(d=Math.min(d,e+_s-u));if(d<2.599||s.slice(1).some(([e,t])=>e+_s<=u+gs&&t-_s>u+d-.25-hs))continue;let f=Math.min(os,n.room),p=Math.min(es,Math.max(1,ll(l-r.ground(0,f+_o))));if(n.room-f<p*_o&&(f=Math.max(ss,n.room-p*_o)),i(r.plan(-o-ms,o+ms,.02,Math.min(n.room,f+ms))))return{half:o,depth:f,D:l,roof:d}}return null}function ml(e,t){let n=e-ec/2;if(!t)return[-n,n];let r=.8,i=n-r>.5?[-n,-.8,r,n]:[-n,n],a=[i[0]];for(let e=1;e<i.length;e++){let t=i[e-1],n=i[e],r=Math.max(1,Math.ceil((n-t)/tc));for(let e=1;e<=r;e++)a.push(t+(n-t)*e/r)}return a}function hl(e,t,n,r,i,a,o){if(i-r<.2)return;let s=(n,r,i,s,c,l)=>o?e.box(n,r,i,s,a-c,a+c,t.post,l):e.box(a-c,a+c,i,s,n,r,t.post,l);s(r,i,n+.86,n+.93,.035,o?`left right`:`front back`),s(r,i,n+.1,n+.15,.025,o?`left right bottom`:`front back bottom`);let c=Math.floor((i-r)/rc);for(let s=1;s<=c;s++){let l=r+(i-r)*s/(c+1);for(let r of[-1,1]){let i=(t,n)=>o?e.at(l+t,n,a+r*.02):e.at(a+r*.02,n,l+t);e.face(i(-.025,n+.15),i(.025,n+.15),i(.025,n+.86),i(-.025,n+.86),o?[0,0,r]:[r,0,0],t.post)}}}function gl(e,t,n,r,{half:i,depth:a,D:o,roof:s},c){let l=i+ms,u=Math.min(r.room,a+ms),d={col:n.roof,layer:n.roofLayer},f=e=>o+s-.25*e/u-hs;e.box(-i,i,e.low(-i,i,0,a)-ns,o,0,a,n.step,`back bottom`);let p=(t,n)=>e.at(t,f(n)+hs,n),m=(t,n)=>e.at(t,f(n),n);e.face(p(-l,0),p(l,0),p(l,u),p(-l,u),[0,1,0],d),e.face(m(-l,0),m(l,0),m(l,u),m(-l,u),[0,-1,0],n.post),e.face(m(-l,u),m(l,u),p(l,u),p(-l,u),[0,0,1],n.post);for(let t of[-1,1])e.face(m(t*l,0),m(t*l,u),p(t*l,u),p(t*l,0),[t,0,0],n.post);let h=a-.12,g=f(h)-nc;e.box(-i,i,g,f(h)+.02,h-ec/2,h+ec/2,n.post,`top`);let _=ml(i,c);for(let t of _)e.box(t-ec/2,t+ec/2,o,g,h-ec/2,h+ec/2,n.post,`top bottom`);if(c){let t=is/2;for(let r=1;r<_.length;r++){let i=_[r-1]+ec/2,a=_[r]-ec/2;a<=-.7||i>=t?hl(e,n,o,i,a,h,!0):(hl(e,n,o,i,-.7,h,!0),hl(e,n,o,t,a,h,!0))}for(let t of[-1,1])hl(e,n,o,.02,h-ec/2,t*(i-ec/2),!1)}fl(e,t,n,o,is,a,r.room,c)}function _l(e,t,n,r,i,a,o){let s=Math.min(ic,r.room),c=i+.2,l=Math.min(a+.28,o-.02);if(s<.3||l-.18<a||!t(e.plan(-c,c,.02,s)))return null;let u=(t,n,r=0)=>e.at(t,l-.1*n/s-r,n);e.face(u(-c,0),u(c,0),u(c,s),u(-c,s),[0,1,0],{col:n.roof,layer:n.roofLayer}),e.face(u(-c,0,.08),u(c,0,.08),u(c,s,.08),u(-c,s,.08),[0,-1,0],n.post),e.face(u(-c,s,.08),u(c,s,.08),u(c,s),u(-c,s),[0,0,1],n.post);for(let t of[-1,1])e.face(u(t*c,0,.08),u(t*c,s,.08),u(t*c,s),u(t*c,0),[t,0,0],n.post);return l}function eu(e,t,n,r){let i=n.len/2-r-sc;if(t.door.type!==`shop`||t.windowType!==4||i<=0)return[0];let a=t.style[2],o=Math.floor((n.len-1)/a),s=r+(a-.5)/2+.2;return[...(gn(`${e.id}e`)<.5?[-i,i]:[i,-i]).filter(e=>Array.from({length:o},(e,t)=>(t+.5-o/2)*a).some(t=>Math.abs(t-e)>=s)),0]}function tu(e,t,n,r,i,a,o){let s=n.door.type,c=po[s],l=s===`garage`?Math.min(c.w,r.len-.6):c.w,u=l/2+c.edge;if(2*u>r.len-.05)return null;for(let d of eu(t,n,r,u)){let f=r.x-r.nz*d,p=r.z+r.nx*d,m=d?{...r,x:f,z:p,ground:i(f+r.nx*.3,p+r.nz*.3)}:r,h=ol(e,m,i),g=!o&&s===`house`&&n.porch?pl(t,n,m,h,a.free):null,_=g?g.D:s===`garage`||o?m.ground:Math.max(t.base,m.ground),v=sl(t,m,-u,u),y=Math.min(c.h,v-_-.15);if(!(y<ho||!a.free(h.plan(-u,u,.02,mo))))return{f:r,g:m,S:h,porch:g,D:_,top:v,h:y,w:l,half:u,type:s}}return null}var nu=(e,t)=>Math.min(e===`hall`?as:is,t);function ru(e,t,n,r,i,a,o){let s=r.map(r=>tu(e,t,n,r,i,a,!1)).filter(Boolean),c=e=>e.porch||e.type===`garage`||e.D-e.g.ground<=rs||ul(e.S,a.free,nu(e.type,e.g.len),0,e.g.room,o)>0,l=e=>(e.type===`shop`||e.type===`hall`)&&e.D-e.g.ground>ac,[u]=s;if(u&&!l(u)&&c(u))return u;let d=e=>e.g.road&&Math.abs(e.g.ground-t.base)<=oc,f=s.find(e=>!l(e)&&c(e)&&(!u||!l(u)||d(e)));if(f)return f;for(let o of u?[u.f,...r]:r){let r=tu(e,t,n,o,i,a,!0);if(r)return r}return null}function iu(e,t,n,r,i,a,o){if(!n.door)return null;let s=ru(e,t,n,r,i,a,o);if(!s)return null;let{g:c,S:l,porch:u,D:d,top:f,h:p,w:m,half:h,type:g}=s,_=g===`house`,v=Math.min(g===`hall`?po[g].edge:.14,f-d-p-.02);cl(l,n,g,m,p,v,d);let y=d+p+v;if(u)gl(l,a.free,n,c,u,o);else if(g!==`garage`){let e=nu(g,c.len);if(d-c.ground>rs)fl(l,a.free,n,d,e,0,c.room,o);else if(_&&c.room>=_o&&a.free(l.plan(-e/2,e/2,.02,_o))){let t=l.low(-e/2,e/2,0,_o);l.box(-e/2,e/2,t-ns,Math.max(d,c.ground+.06),0,_o,n.step,`back bottom`)}let r=l.low(-h,h,0,mo);if(!_&&d-c.ground<=rs&&d-r>.05&&a.free(l.plan(-h,h,.02,mo))&&l.box(-h,h,r-ns,d,0,mo,n.step,`back bottom`),_&&n.porch){let e=sl(t,c,-h-.2,h+.2,n.eave);y=Math.max(y,_l(l,a.free,n,c,h,y,e)??y)}}return{door:{x:c.x,z:c.z,nx:c.nx,nz:c.nz,half:h,low:d-t.base,high:y-t.base},front:s.f}}var au=(e,t,n,r,i)=>e.some(({lx:e,lz:a,nx:o,nz:s,len:c})=>[[t,n],[r,i]].every(([t,n])=>{let r=(t-e)*s-(n-a)*o;return Math.abs((t-e)*o+(n-a)*s)<.15&&r>-.2&&r<c+.2}));function ou({xz:e,y:t,normal:[n,r,i]},a,o){let s=0,c=0,l=0;for(let n=0;n<t.length;n++)s+=e[2*n]/t.length,c+=t[n]/t.length,l+=e[2*n+1]/t.length;return c-(n*(a-s)+i*(o-l))/r}function su(e,t,n,r,i,a){let{roof:o}=t,s=gn(t.id)*.05,c={col:n.roof,layer:n.roofLayer},l={col:n.trim,layer:n.trimLayer};for(let t of o.loops){let u=t.y.length,d=t.xz,f=ne(d,-n.eave),p=t.face.map(e=>o.faces[e]),m=(e,t)=>{let n=(t===e?e+u-1:e+1)%u,r=f[2*t],i=f[2*t+1],a=ou(p[e],r,i);if(p[n].flat)return a;let o=ou(p[n],r,i);return Math.abs(o-a)<.5?(a+o)/2:a};for(let n=0;n<u;n++){let o=(n+1)%u;if(p[n].flat||au(a,d[2*n],d[2*n+1],d[2*o],d[2*o+1]))continue;let h=d[2*n],g=d[2*n+1],_=d[2*o],v=d[2*o+1],y=f[2*n],b=f[2*n+1],x=f[2*o],S=f[2*o+1],C=Math.hypot(_-h,v-g);if(C<.15||(x-y)*(_-h)+(S-b)*(v-g)<=0||![[y,b],[(y+x)/2,(b+S)/2],[x,S]].every(([e,t])=>r.open(e,t)))continue;let w=[h,t.y[n][0]+s,g],T=[_,t.y[n][1]+s,v],E=[x,m(n,o)+s,S],D=[y,m(n,n)+s,b],O=e=>[e[0],e[1]-hs,e[2]],ee=[(v-g)/C,0,-(_-h)/C];al(e,w,T,E,D,[0,1,0],c),al(e,D,E,O(E),O(D),ee,l),i&&al(e,O(w),O(T),O(E),O(D),[0,-1,0],l)}}}function cu(e,t,n,r,i,a){let o={col:t.trim,layer:t.trimLayer},s=e.parapetEdges.map(e=>{let t=Math.hypot(e.x1-e.x0,e.z1-e.z0);return{...e,L:t,n:[(e.z1-e.z0)/t,-(e.x1-e.x0)/t]}}).filter(e=>e.L>=.05&&!au(a,e.x0,e.z0,e.x1,e.z1)),c=(e,t,n)=>`${e.toFixed(2)},${t.toFixed(2)},${n.toFixed(2)}`,l=new Map(s.map(e=>[c(e.x0,e.z0,e.y),e])),u=new Map(s.map(e=>[c(e.x1,e.z1,e.y),e])),d=(e,t)=>{let n=t?1+e[0]*t[0]+e[1]*t[1]:0;return n>.4?[(e[0]+t[0])/n,(e[1]+t[1])/n]:e},f=0;for(let a of s){let{x0:s,z0:p,x1:m,z1:h,y:g,n:_}=a,v=d(_,u.get(c(s,p,g))?.n),y=d(_,l.get(c(m,h,g))?.n),b=(e,t)=>[s+v[0]*e,t,p+v[1]*e],x=(e,t)=>[m+y[0]*e,t,h+y[1]*e],S=[_[0],0,_[1]],C=t.cornice===`bracket`?R:cc;if(!r.ground([[s,p],[m,h],[x(C,g)[0],x(C,g)[2]],[b(C,g)[0],b(C,g)[2]]])||(al(e,b(cc,g),x(cc,g),x(cc,g+lc),b(cc,g+lc),S,o),al(e,b(cc,g+lc),x(cc,g+lc),x(-.3,g+.01),b(-.3,g+.01),[0,1,0],o),al(e,b(0,g),x(0,g),x(cc,g),b(cc,g),[0,-1,0],o),t.cornice!==`bracket`)||(al(e,b(R,g-R),x(R,g-R),x(R,g),b(R,g),S,o),al(e,b(0,g),x(0,g),x(R,g),b(R,g),[0,1,0],o),al(e,b(0,g-R),x(0,g-R),x(R,g-R),b(R,g-R),[0,-1,0],o),!i||!n||_[0]*n.nx+_[1]*n.nz<.99)||Math.abs((s-n.x)*n.nx+(p-n.z)*n.nz)>.1)continue;let w=ol(e,n,()=>0),T=Math.max(.6,n.len/pc),E=(e,t)=>(e-n.x)*-n.nz+(t-n.z)*n.nx,D=E(s,p),O=E(m,h);for(let e=-n.len/2+T/2;e<n.len/2&&f<pc;e+=T)e-uc/2<D||e+uc/2>O||(w.box(e-uc/2,e+uc/2,g-R-dc,g-R,0,fc,o,`back top`),f++)}}function lu(e,t,n,r){let{roof:i}=t,a=null;for(let e of i.faces)e.flat||e.y.forEach((t,n)=>{(!a||t>a[1])&&(a=[e.xz[2*n],t,e.xz[2*n+1]])});if(!a)return;let[o,s]=cn(t.rings[0]),c=t.rings[0],l=Math.hypot(c[2]-c[0],c[3]-c[1])||1,[u,d]=r?[-r.nz,r.nx]:[(c[2]-c[0])/l,(c[3]-c[1])/l],f=mc/2,p=hc/2;for(let r of[.12,.24,.36,.48]){let c=a[0]+(o-a[0])*r,l=a[2]+(s-a[2])*r,m=y(i,c,l);if(m===null)continue;let h=[[-.35,-.25],[f,-.25],[f,p],[-.35,p]].map(([e,t])=>y(i,c+u*e-d*t,l+d*e+u*t));if(h.some(e=>e===null||e<m-.5))continue;let g=gn(t.id)*.05,_=Math.min(m-.4,...h.map(e=>e-.1))+g;e.box([c-u*f+d*p,_,l-d*f-u*p],[u*mc,0,d*mc],[0,a[1]+.9+g-_,0],[-d*hc,0,u*hc],n.chimney.col,n.chimney.layer,`bottom`);return}}function uu(e,t,n,r,{heightAt:i,records:a,plain:o,detail:s,skip:c=[]}){let l=nl(t,a,o),u=iu(e,t,n,r?[r,...r.others??[]]:[],i,l,s);t.roof&&n.eave>0&&su(e,t,n,l,s,c);let d=u?u.front:r;return n.cornice&&cu(e,n,d,l,s,c),t.roof&&n.chimney&&lu(e,t,n,d),u?.door??null}var du=3.6,fu=2.75,pu={low:3.4,high:4.8,out:1.7,flat:4.6},mu=1.7,hu=2.4,gu=2.05,_u=9.3,ed=.085,td=.1,nd=4.65,rd=.87,id=2.25,ad=1.15;function od(e,t,n,r,{detail:i}){let{len:a,mid:o,cut:s,T:c,foot:l}=e,u=a/2,d=(e,t=L.plaster)=>({col:w(I.fronts[e]),layer:t}),f={col:w(I.fronts[r.wall[1]]),layer:L[r.wall[0]]},p={S:e,B:t,dress:n,detail:i,len:a,mid:o,cut:s,T:c,foot:l,c:u,wall:f,shade:e=>({col:f.col.map(t=>t*e),layer:f.layer}),dark:d(`frame`),wood:d(`darkWood`),stone:d(`greyStone`,L.concrete),head:d(`limestone`),brass:d(`awnYellow`,L.metal),board:d(`board`),tin:d(`marquee`,L.metal),bulb:d(`bulb`)};cd(p),ld(p),ud(p),pd(p),md(p);let m=pu.flat/2,h=o+pu.low,g=o+pu.high;return{ground:!0,board:{from:a/2-m+.16,to:a/2+m-.16,board:[h+.27,g-.2,pu.out+.012]}}}function sd({S:e},t,n,r,i=[0,0,1]){for(let a=1;a+1<t.length;a++){let[o,s,c]=[t[0],t[a],t[a+1]].map(([e,t])=>[e,t,n]);e.face([o,s,c,c],i,r)}}function cd(e){let{S:t,detail:n,mid:r,cut:i,foot:a,c:o,len:s,wall:c,shade:l,dark:u,wood:d,stone:f,brass:p,dress:m}=e,h=o-du/2,g=o+du/2,_=Math.max(...[h,o,g].flatMap(e=>[t.paving(e,.05),t.paving(e,.6)]))+.01,v=Math.min(_+fu,r+pu.low-.2);t.quad(0,h,a,i,0,c),t.quad(g,s,a,i,0,c),t.quad(h,g,v,i,0,c),t.face([[h,a,0],[h,a,-2],[h,v,-2],[h,v,0]],[1,0,0],c),t.face([[g,a,0],[g,a,-2],[g,v,-2],[g,v,0]],[-1,0,0],c),t.face([[h,v,0],[g,v,0],[g,v,-2],[h,v,-2]],[0,-1,0],c),t.face([[h,_,0],[g,_,0],[g,_,-2],[h,_,-2]],[0,1,0],f),t.quad(h,g,a,_,0,f);let y=.28,b=v-2*y,x=n?4:2;for(let[n,r]of[[h,1],[g,-1]]){let i=Array.from({length:x+1},(e,t)=>{let i=Math.PI*t/(2*x);return[n+r*y*(1-Math.cos(i)),b+y*Math.sin(i)]});i.push([n+r*y,v]),sd(e,[[n,v],...i],0,c);for(let e=1;e<i.length;e++){let[n,a]=i[e-1],[o,s]=i[e];t.face([[n,a,0],[o,s,0],[o,s,-.3],[n,a,-.3]],[r,-1,0],l(.92))}}let S=Math.min(2.25,v-_-.4);t.quad(h,g,a,v,-2,d);for(let e of[o-.85,o+.85]){t.box(e-.8,e+.8,_+S,_+S+.08,-2,-1.94,d,`back`),t.quad(e-.7,e+.7,_+S+.14,v-.08,-1.988,m.glass);for(let r of[-1,1]){let i=e+(r<0?-.72:.02),a=i+.7;t.box(i,a,_,_+S,-2,-1.96,d,`back bottom`),t.quad(i+.12,a-.12,_+.55,_+S-.14,-1.948,m.glass),t.quad(i+.05,a-.05,_+.05,_+.27,-1.948,p);let o=r<0?a-.1:i+.06;n&&t.box(o,o+.04,_+.9,_+1.25,-1.96,-1.91,p,`back`)}for(let n of[e-.8,e+.74])t.box(n,n+.06,_,v,-2,-1.92,d,`back bottom top`)}let C=(e,n,r,i,a,o,s,c)=>t.face([[e+n*s,a,-r],[e+n*s,a,-i],[e+n*s,o,-i],[e+n*s,o,-r]],[n,0,0],c);C(h,1,.75,1.65,_,_+2.15,.012,l(.7)),C(h,1,1.52,1.58,_+1,_+1.12,.024,u),C(g,-1,.65,1.35,_+.85,_+2,.012,p),C(g,-1,.71,1.29,_+.91,_+1.94,.024,e.board)}function ld(e){let{S:t,detail:n,mid:r,len:i,c:a,wall:o,shade:s,brass:c,board:l}=e,u=a-du/2,d=n?8:4;for(let a of[u/2,i-u/2]){let i=t.paving(a,.6)+.75,u=i+1.3;t.box(a-.45,a+.45,i-.05,u+.05,0,.05,c,`back`),t.quad(a-.37,a+.37,i+.03,u-.03,.062,l);let f=Math.min(u+.3,r+2.45),p=.5;t.box(a-p-.06,a+p+.06,f-.09,f,0,.06,o,`back`);let m=(e,t)=>{let n=Math.PI*e/d;return[a-t*Math.cos(n),f+t*Math.sin(n)]};sd(e,[[a,f],...Array.from({length:d+1},(e,t)=>m(t,p))],.008,s(.82));for(let e=0;e<d;e++){let[n,r,i,s]=[m(e,.43),m(e,p),m(e+1,p),m(e+1,.43)];t.face([n,r,i,s].map(([e,t])=>[e,t,.045]),[0,0,1],o),t.face([[...r,0],[...i,0],[...i,.045],[...r,.045]],[r[0]+i[0]-2*a,r[1]+i[1]-2*f,0],o)}for(let e of n?[1,2,3,4,5]:[1,3,5]){let n=Math.PI*e/6,r=-Math.cos(n),i=Math.sin(n),s=.022,c=(e,t)=>[a+r*e-i*t*s,f+i*e+r*t*s,.03];t.face([c(.08,-1),c(.44,-1),c(.44,1),c(.08,1)],[0,0,1],o)}}}function ud(e){let{S:t,B:n,detail:r,mid:i,len:a,c:o,dark:s,board:c,tin:l,bulb:u,shade:d}=e,f=i+pu.low,p=i+pu.high,m=pu.out,h=pu.flat/2,g=[[.02,.02],[o-h,m],[o+h,m],[a-.02,.02]];for(let[e,n,r]of[[f,-1,d(.95)],[p,1,l]])t.face(g.map(([t,n])=>[t,e,n]),[0,n,0],r);for(let e=0;e<3;e++){let[i,a]=g[e],[o,d]=g[e+1],m=Math.hypot(o-i,d-a),h=(o-i)/m,_=(d-a)/m,v=-_,y=h,b=(e,t,n)=>[i+h*e+v*n,t,a+_*e+y*n],x=(e,n,r,i,a,o)=>t.face([b(e,r,a),b(n,r,a),b(n,i,a),b(e,i,a)],[v,0,y],o);x(0,m,f,p,0,l);let[S,C,w]=e===1?[f+.27,p-.2,.16]:[f+.2,p-.09,.13];if(x(w,m-w,S,C,.012,c),r&&e!==1)for(let e=1;e<4;e++)x(w+.04,m-w-.04,S+(C-S)*e/4-.008,S+(C-S)*e/4+.008,.024,l);x(0,m,f,f+.09,.02,s);let T=r?.26:.5,E=Math.max(1,Math.round((m-.1)/T));for(let e=0;e<E;e++){let i=.05+(m-.1)*(e+.5)/E,a=(e,n,r)=>t.at(...b(i+e,n,-r)),o=.035,s=f-.075,c=(e,r)=>{let o=e.map(([e,t,n])=>a(e,s+t,n)),c=o[1].map((e,t)=>e-o[0][t]),l=o[2].map((e,t)=>e-o[0][t]),d=[c[1]*l[2]-c[2]*l[1],c[2]*l[0]-c[0]*l[2],c[0]*l[1]-c[1]*l[0]],f=t.at(...b(i+r[0],s+r[1],-r[2])).map((e,t)=>e-a(0,s,.08)[t]);d[0]*f[0]+d[1]*f[1]+d[2]*f[2]<0&&(d=d.map(e=>-e));let p=Math.hypot(...d)||1;d=d.map(e=>e/p);let m=[d[0]*.5,d[1]*.5+.85,d[2]*.5],h=Math.hypot(...m),g=d[0]*m[0]+d[1]*m[1]+d[2]*m[2]>.05?m.map(e=>e/h):d;n.quad3(...o,g,u.col,u.layer)},l=.045,d=.115;if(c([[-.035,-.035,l],[o,-.035,l],[o,.07500000000000001,l],[-.035,.07500000000000001,l]],[0,0,-.05500000000000001]),c([[-.035,-.035,l],[o,-.035,l],[o,-.035,d],[-.035,-.035,d]],[0,-.2,.08]),r)for(let e of[-1,1])c([[e*o,-.035,l],[e*o,-.035,d],[e*o,.07500000000000001,d],[e*o,.07500000000000001,l]],[e*.2,0,.08])}}t.face([[o-h,f-.006,m-.34],[o+h,f-.006,m-.34],[o+h,f-.006,m-.4],[o-h,f-.006,m-.4]],[0,-1,0],l);for(let e of[.5,.95])for(let i=0;i<(r?9:5);i++){let a=o-h+.25+(pu.flat-.5)*i/(r?8:4),s=.045,c=[[a-s,e-s],[a+s,e-s],[a+s,e+s],[a-s,e+s]].map(([e,n])=>t.at(e,f-.008,n));n.quad3(...c,dd(t),u.col,u.layer)}for(let e of[o-h,o+h])t.box(e-.13,e+.13,p,p+.1,m-.12,m,l,`bottom`),t.box(e-.06,e+.06,p+.1,p+.17,m-.1,m-.02,l,`bottom`);for(let n of[-1,1]){let a=o+n*gu,c=i+6.5,l=td,u=r?8:6,d=Array.from({length:u},(e,t)=>{let n=2*Math.PI*t/u;return[a+.13*Math.cos(n),c+.13*Math.sin(n)]});sd(e,d,.17,s);for(let e=0;e<u;e++){let[n,r]=[d[e],d[(e+1)%u]];t.face([[n[0],n[1],l],[r[0],r[1],l],[r[0],r[1],.17],[n[0],n[1],.17]],[n[0]+r[0]-2*a,n[1]+r[1]-2*c,0],s)}fd(e,[a,c,.15000000000000002],[a-n*.1,p,1.5]),fd(e,[a,c,.15000000000000002],[a+n*.75,p,.55])}}function dd(e){let t=e.at(0,0,0),n=e.at(0,0,1),r=[n[0]-t[0],-.08,n[2]-t[2]],i=Math.hypot(...r);return r.map(e=>e/i)}function fd({S:e,dark:t},n,r){let i=r.map((e,t)=>e-n[t]),a=Math.hypot(...i),o=[i[1],-i[0],0],s=Math.hypot(...o)||1,c=o.map(e=>e/s*.018),l=[i[1]*c[2]-i[2]*c[1],i[2]*c[0]-i[0]*c[2],i[0]*c[1]-i[1]*c[0]].map(e=>e/a),u=[c,l,c.map(e=>-e),l.map(e=>-e)];for(let i=0;i<4;i++){let a=u[i],o=u[(i+1)%4],s=(e,t)=>e.map((e,n)=>e+t[n]);e.face([s(n,a),s(r,a),s(r,o),s(n,o)],s(a,o),t)}}function pd(e){let{S:t,B:n,dress:r,detail:i,mid:a,T:o,c:s,len:c,wall:l,shade:u,dark:d,stone:f}=e,p=o??t.top,m=a+nd-.45,h=ad,g=1.37,_=a+4.4,v=a+7.25;n.dress={...r,windowType:4},n.layer=l.layer;for(let e=-1;e<=1;e++){let r=t.at(s+e*h+h/2,0,.022),i=t.at(s+e*h-h/2,0,.022);S(n,r[0],r[2],i[0],i[2],_,_,v,v,l.col,3,[3.1,rd,g,g],.1100000000000001,1.26,m,m+3.6,m+3.6)}n.layer=null,n.dress=r;let y=a+nd,b=y+id;for(let e=-1;e<=1;e++){let n=s+e*h,r=rd/2;for(let e of[y+.72,b-.88])t.quad(n-r,n+r,e-.035,e+.035,.032,d);t.box(n-r-.05,n-r,y,b,.022,.07,d,`back`),t.box(n+r,n+r+.05,y,b,.022,.07,d,`back`),t.box(n-r-.05,n+r+.05,b,b+.06,.022,.08,d,`back`),t.box(n-r-.08,n+r+.08,y-.1,y,.022,.12,f,`back`)}t.box(s-mu,s+mu,a+7.2,a+_u,-.3,ed,l,`left right`),t.box(s-mu,s+mu,a+_u,a+_u+.08,-.32,.135,l,`left right bottom`);let x=s-1.55,C=s+1.55,w=a+7.45,T=a+8.5,E=ed,D=.07;t.box(x,C,T,T+D,E,.135,l,`back`),t.box(x,C,w-D,w,E,.135,l,`back`),t.box(x,x+D,w,T,E,.135,l,`back top bottom`),t.box(C-D,C,w,T,E,.135,l,`back top bottom`),t.quad(x+D,C-D,T-.09,T,.093,u(.7)),t.quad(x+D,x+D+.06,w,T-.09,.093,u(.8)),t.quad(x+D+.06,C-D,w,T-.09,.093,u(.93));for(let n of[-1,1]){let r=s+(n<0?-2.4:mu),i=r+hu-mu,o=s+n*gu;t.box(r,i,a+4.4,a+_u+.08,-.3,td,l,`bottom`),t.box(r-.03,i+.03,a+_u+.08,a+_u+.18,-.34,.16,l);for(let e of[-1,0,1])t.quad(o+e*.15-.022,o+e*.15+.022,a+(e?7.25:6.98),a+_u-.1,.10800000000000001,u(.66));sd(e,[[o,a+6.96],[o-.07,a+6.87],[o,a+6.78],[o+.07,a+6.87]],.10800000000000001,u(.66))}let O=(e,n,r,a)=>{let o=i?.13:.32,s=Math.floor((n-e)/o);for(let i=0;i<s;i++){let o=e+(n-e)*(i+.5)/s;t.quad(o-.027,o+.027,r,r+.27,a,u(.68))}t.box(e,n,r-.09,r-.04,a-.02,a+.025,l,`back`)};O(.06,s-hu-.05,p-.4,.022),O(s+hu+.05,c-.06,p-.4,.022),O(s-mu+.04,s+mu-.04,a+8.91,.093)}function md(e){let{S:t,detail:n,mid:r,c:i,dark:a,head:o}=e,s=n?10:8,c=-.05,l=[[0,.15,.13],[.11,.17,.15],[.17,.24,.25],[.5,.31,.25],[.7,.27,.22],[.82,.14,.11],[.86,0,0]];for(let u of[-1,1]){let d=i+u*gu,f=r+_u+.18,p=l.map(([e,t,n])=>Array.from({length:s},(r,i)=>{let a=2*Math.PI*(i+.5)/s+Math.PI/2;return[d+t*Math.cos(a),f+e,c+Math.min(n,t*.95*Math.sin(a))]}));for(let e=1;e<p.length;e++)for(let n=0;n<s;n++){let r=(n+1)%s,i=p[e-1][n],a=p[e-1][r],u=p[e][r],f=p[e][n],m=[(i[0]+a[0])/2-d,l[e][1]<l[e-1][1]?.1:-.05,(i[2]+a[2])/2-c];t.face([i,a,u,f],m,o)}let m=.2,h=(t,n,r)=>sd(e,t.map(([e,t])=>[d+e,f+t]),m+n,r);t.box(d-.21,d+.21,f+.5,f+.56,m,.255,o,`back`);for(let e of[-1,1])h([[e*.14,.47],[e*.05,.47],[e*.055,.43],[e*.13,.43]],.006,a),n&&t.box(d+e*.29-.035,d+e*.29+.035,f+.33,f+.5,-.1,.020000000000000004,o);let g=[d,f+.35,.31],_=[d-.065,f+.34,m],v=[d+.065,f+.34,m],y=[d,f+.5,m];t.face([y,_,g,g],[-1,0,1],o),t.face([y,g,v,v],[1,0,1],o),t.face([_,v,g,g],[0,-1,1],o),h(u<0?[[-.13,.1],[-.09,.24],[0,.3],[.09,.24],[.13,.1],[0,.14]]:[[-.15,.3],[0,.26],[.15,.3],[.09,.16],[0,.13],[-.09,.16]],.008,a)}}var hd=.6,gd=.1,_d=.25,ef=.9,tf=.4,nf=1.3,rf=1,af=2.5,of=2.3,sf=6,cf=.2,lf=.3,uf=2.52,df=1.2,ff={sash:[1,.28,.52],dark:[3,.24,.56],hall:[2,.22,.62],tall:[5,0,0],blank:[0,0,0]},pf={band:[.15,.25],deep:[.45,.5],bracket:[.45,.5]},mf=.8,hf=16,gf=e=>{if(!I.fronts[e])throw Error(`fronts: no colour ${e}`);return w(I.fronts[e])},z=(e,t=L.plaster)=>({col:gf(e),layer:e===`shingle`?L.shingle:t});function _f(e){let t=new Map;for(let n of e)t.has(n.id)||t.set(n.id,[]),t.get(n.id).push(n);return t}function ep(e,t){let n=t.rings[0],r=n.length,i=[];for(let[t,a,o,s]of e.walls){let e=Math.hypot(o-t,s-a),c=(o-t)/e,l=(s-a)/e,u=-l,d=c,f=(e,n)=>(e-t)*c+(n-a)*l,p=(e,n)=>(e-t)*u+(n-a)*d,m=[];for(let t=0;t<r;t+=2){let i=n[t],a=n[t+1],o=n[(t+2)%r],s=n[(t+3)%r],c=Math.hypot(o-i,s-a);if(c<.05)continue;let l=(s-a)/c,h=(i-o)/c;if(l*u+h*d<.99||Math.abs(p(i,a))>hd||Math.abs(p(o,s))>hd)continue;let g=Math.min(f(i,a),f(o,s)),_=Math.max(f(i,a),f(o,s));Math.min(_,e)-Math.max(g,0)<=(_-g)/2||m.push({ax:i,az:a,bx:o,bz:s,nx:l,nz:h,len:c})}if(!m.length)return null;m.sort((e,t)=>t.len-e.len);let h=[];for(let e of m){let t=h.find(t=>e.nx*t.nx+e.nz*t.nz>=.999&&[[e.ax,e.az],[e.bx,e.bz]].every(([e,n])=>Math.abs(e*t.nx+n*t.nz-t.c)<=gd));t||h.push(t={nx:e.nx,nz:e.nz,c:e.ax*e.nx+e.az*e.nz,ends:[]}),t.ends.push([e.ax,e.az],[e.bx,e.bz])}let g=h.map(({nx:e,nz:t,ends:n})=>{let r=n.map(([n,r])=>n*t-r*e),[i,a]=n[r.indexOf(Math.min(...r))],[o,s]=n[r.indexOf(Math.max(...r))],c=Math.hypot(o-i,s-a);return{lx:i,lz:a,rx:o,rz:s,nx:(a-s)/c,nz:(o-i)/c,len:c}});g.sort((e,t)=>f(e.lx,e.lz)-f(t.lx,t.lz)),i.push(...g)}let a=0;for(let e of i)e.s0=a,a+=e.len;return{pieces:i,len:a}}function tp(e,t){let n=t.find(e=>e.flat);return n?{...e,roof:null,top:e.base+n.top-l}:e}function np(e,t){let[n]=t,r=n.wall?{wall:gf(n.wall[1]),wallLayer:L[n.wall[0]]}:{},i=n.trim?{trim:gf(n.trim),trimLayer:z(n.trim).layer}:{},a=n.windows?{windowType:ff[n.windows][0]}:{},o=t.some(e=>e.roof)?{eave:0,chimney:!1}:{};return{...e,...r,...i,...a,...o,door:null,porch:!1}}function rp(e,t,n){let{nx:r,nz:i,len:a}=t,o=ol(e,{x:(t.lx+t.rx)/2,z:(t.lz+t.rz)/2,nx:r,nz:i},n),s=a/2,c=(e,t,n)=>o.at(s-e,t,n);return{piece:t,len:a,at:c,paving:(e,t=.6)=>o.ground(s-e,t),quad:(e,t,n,r,i,a)=>o.pane(s-t,s-e,n,r,i,a),box:(e,t,n,r,i,a,c,l)=>o.box(s-t,s-e,n,r,i,a,c,l),face:([e,t,n,r],[i,a,s],l)=>o.face(c(...e),c(...t),c(...n),c(...r),[-i,a,s],l),flat:(t,n)=>e.quad3(...t.map(e=>c(...e)),[r,0,i],n.col,n.layer),slope(t,n,a,o,s,l,u,d,f){let p=c(t,n,l),m=c(a,o,l);e.box(p,[m[0]-p[0],m[1]-p[1],m[2]-p[2]],[0,s,0],[r*(u-l),0,i*(u-l)],d.col,d.layer,f)}}}function ip(e,t,n){let{I:r}=e,i=[],a=[0,n.len];for(let o=r.length-3;o>=0&&r[o]>=t;o-=3){let t=[];for(let i=0;i<3;i++){let a=e.onPiece(r[o+i],n);a&&t.push(a)}if(t.length===3){i.push(t);for(let[e]of t)e>.01&&e<n.len-.01&&a.push(e)}}a.sort((e,t)=>e-t);let o=e=>{let t=-1/0;for(let n of i)for(let r=0;r<3;r++){let[i,a]=n[r],[o,s]=n[(r+1)%3];e<Math.min(i,o)-1e-4||e>Math.max(i,o)+1e-4||(t=Math.max(t,Math.abs(o-i)<1e-6?Math.max(a,s):a+(s-a)*Math.max(0,Math.min(1,(e-i)/(o-i)))))}return t},s=[];for(let e=1;e<a.length;e++){let t=a[e-1],n=a[e];if(n-t<.05)continue;let r=o(t+.002),i=o(n-.002);r>-1/0&&i>-1/0&&s.push([t,n,r,i])}return{top:o,spans:s,low:Math.min(1/0,...s.flatMap(([,,e,t])=>[e,t]))}}function ap(e,t,n,r,i){let a=z(`frame`),o=Math.max(1,Math.round((n-t)/.42));e.quad(t,n,r-.025,r+.025,.012,a),e.quad(t,n,i-.04,i,.012,a);for(let s=0;s<=o;s++){let c=t+(n-t-.03)*s/o;e.quad(c,c+.03,r,i,.014,a)}}function op(e,t,{dress:n,c:r,wall:i,unit:a,detail:o},s,c){let l=c-s,u=[0,.25,.5,.75,1].map(e=>t.paving(s+l*e)),d=Math.max(1,Math.ceil(l/sf-.01),Math.ceil((Math.max(...u)-Math.min(...u))/cf-.01)),f=l/d;for(let s=0;s<d;s++){let l=c-s*f,u=l-f,p=t.paving((u+l)/2),m=r.cut-p,h=t.at(l,0,0),g=t.at(u,0,0);e.dress={...n,windowType:4},e.layer=i.layer,S(e,h[0],h[2],g[0],g[2],r.foot,r.foot,r.cut,r.cut,i.col,3,[m,0,f,d*f],s*f,(s+1)*f,p,r.cut+.6,r.cut+.6),e.layer=null,e.dress=n,a.bulkhead&&t.box(u,l,p-.35,p+.55,0,.06,z(a.bulkhead),`back bottom`);let _=Math.min(2.7,m-.4);o&&a.transom===`grid`&&_>1.6&&ap(t,u+_d,l-_d,p+_-.5,p+_)}}function sp(e,t,n,r,i,a,o){let s=r-n>1.1?2:1,c=(r-n)/s,l=z(`darkWood`),u=t.glass;for(let t=0;t<s;t++){let r=n+t*c+.03,s=r+c-.06;e.quad(r,s,i,i+a,o,l),e.quad(r+.1,s-.1,i+.35,i+a-.12,o+.008,u)}}function cp(e,{dress:t,c:n,wall:r,detail:i},a,o){let s=i?ef:tf,c=Math.max(...[a,(a+o)/2,o].flatMap(t=>[e.paving(t,.05),e.paving(t,.6)]))+.01,l=Math.min(c+af,n.cut-.1),u=z(`frame`),d=z(`greyStone`,L.concrete);e.quad(a,o,l,n.cut,0,r),e.face([[a,n.foot,0],[a,n.foot,-s],[a,l,-s],[a,l,0]],[1,0,0],r),e.face([[o,n.foot,0],[o,n.foot,-s],[o,l,-s],[o,l,0]],[-1,0,0],r),e.face([[a,l,0],[o,l,0],[o,l,-s],[a,l,-s]],[0,-1,0],r),e.face([[a,c,0],[o,c,0],[o,c,-s],[a,c,-s]],[0,1,0],d),e.quad(a,o,n.foot,c,0,d),e.quad(a,o,n.foot,l,-s,u),sp(e,t,a+.07,o-.07,c,Math.min(of,l-c-.08),-s+.015)}function lp(e,{dress:t,c:n,wall:r,unit:i},a,o){let s=Math.max(e.paving(a,.05),e.paving(o,.05))+.01,c=Math.min(i.high??2.2,n.cut-s-.25),l=i.casing?z(i.casing):{col:t.trim,layer:t.trimLayer},u=c>2.6?c-.55:c;e.quad(a,o,n.foot,n.cut,0,r),e.box(a,a+.09,s,s+c,0,.05,l,`back bottom top`),e.box(o-.09,o,s,s+c,0,.05,l,`back bottom top`),e.box(a,o,s+c,s+c+.12,0,.05,l,`back`),sp(e,t,a+.09,o-.09,s,u,.015),u<c&&(e.quad(a+.09,o-.09,s+u,s+c,.015,t.glass),e.box(a,o,s+u,s+u+.08,0,.05,l,`back`)),i.plaque&&(n.tablet=[s+c+.45,s+c+.95],e.box(a,o,...n.tablet,0,.05,z(i.plaque),`back`))}function up(e,t,n,r,i,a,o,s){let c=(t+n)/2,l=(n-t)/2,u=s?10:8,d=(e,t,n)=>{let i=Math.PI*e/u;return[c-t*Math.cos(i),r+t*Math.sin(i),n]};for(let t=0;t<u;t++)e.face([[c,r,i],d(t,l,i),d(t+1,l,i),[c,r,i]],[0,0,1],a),e.face([d(t,l,i+.02),d(t,l+.14,i+.02),d(t+1,l+.14,i+.02),d(t+1,l,i+.02)],[0,0,1],o)}function dp(e,t,n,r,i,a,o,s){let c=n-t,l=c/2,u=t+l,d=Math.max(2,Math.round(c/.45)),f=Math.max(1,Math.round((i-r)/.55)),p=(i-r)/f;for(let n=0;n<=d;n++){let f=t+(c-.04)*n/d,p=s?Math.sqrt(Math.max(0,l*l-(f+.02-u)**2)):0;e.quad(f,f+.04,r,i+p,a,o)}for(let t=r+p;t<i+(s?l-.15:-.1);t+=p){let n=t>i+.01?Math.sqrt(l*l-(t-i)**2):l;e.quad(u-n,u+n,t-.02,t+.02,a+.002,o)}s&&e.quad(t,n,i-.02,i+.02,a+.002,o)}function fp(e,{dress:t,c:n,detail:r,unit:i},a,o){let s=i.count??Math.max(1,Math.round((o-a)/2)),c=(o-a)/s,l=Math.min(i.wide??1.3,c-.4);if(!s||l<.5)return;let u={col:t.trim,layer:t.trimLayer};for(let o=0;o<s;o++){let s=a+c*o+(c-l)/2,d=e.paving(s+l/2),f=d+(i.sill??.55),p=Math.min(d+(i.head??2.3),n.cut-(i.flat?i.band?.6:.2:l/2+.2));e.quad(s,s+l,f,p,.015,t.glass),e.box(s-.08,s+l+.08,f-.1,f,0,.08,u,`back`),i.flat?e.box(s-.08,s+l+.08,p,p+.12,0,.08,u,`back`):up(e,s,s+l,p,.015,t.glass,u,r),i.bars&&r&&dp(e,s,s+l,f,p,.022,u,!i.flat)}}function pp(e,t,n,r,i,a,o,s=0,c=0){let l=r.at(-1)[0]||1,u=e=>t-s*e/l,d=e=>n+c*e/l,f=o?Math.max(1,Math.round((n-t)/.35)):1,p=[{col:a.col,layer:a.layer},o??a];for(let t=0;t<f;t++){let n=(e,t)=>u(e)+(d(e)-u(e))*t/f,a=p[t%2];for(let i=1;i<r.length;i++){let[o,s]=r[i-1],[c,l]=r[i];e.face([[n(o,t),s,o],[n(o,t+1),s,o],[n(c,t+1),l,c],[n(c,t),l,c]],[0,c-o,s-l],a)}let[o,s]=r.at(-1);i&&e.face([[n(o,t),s-i,o],[n(o,t+1),s-i,o],[n(o,t+1),s,o],[n(o,t),s,o]],[0,0,1],a)}let m=r.at(-1)[1]-i,[h,g]=r.at(-1);e.face([[t,m,0],[n,m,0],[d(h),m,h],[u(h),m,h]],[0,-1,0],a),i&&e.face([[u(h),m,h-.01],[d(h),m,h-.01],[d(h),g,h-.01],[u(h),g,h-.01]],[0,0,-1],a);for(let[t,n]of[[u,-1],[d,1]])for(let i=1;i<r.length;i++){let[o,s]=r[i-1],[c,l]=r[i],u=[[t(o),s,o],[t(o),m,o],[t(c),m,c],[t(c),l,c]];e.face(u,[n,0,0],a),e.face(u,[-n,0,0],a)}}function mp(e,t,n){let r=df;for(;r>.5&&[t,(t+n)/2,n].some(t=>e.paving(t,r+.1)<e.paving(t,.4)-.09);)r-=.2;return r}function hp({F:e},t,n,r){let{piece:i}=e,a=t<0?-1:1,[o,s]=t<0?[i.lx,i.lz]:[i.rx,i.rz],c=a*(i.rx-i.lx)/i.len,l=a*(i.rz-i.lz)/i.len;return[-1.2,0,n/2,n].flatMap(e=>[.6,df].map(t=>r(o-i.nx*e+c*t,s-i.nz*e+l*t)))}function gp(e,t,n,r,i){let{c:a,detail:o}=t,{kind:s}=n.awning,c=n.awning.side??(i.first?-1:1),l=s===`wrap`&&(c<0?i.first:i.last)?c<0?r[0]:r.at(-1):null,u=l?hp(l,c,Math.min(2.5,n.awning.reach??2.5),t.paving):[],d={floor:Math.max(...u,...r.flatMap(({F:e,a:t,b:n})=>[e.paving(t),e.paving((t+n)/2),e.paving(n)])),out:Math.min(...r.map(({F:e,a:t,b:n})=>mp(e,t,n))),side:c};r.forEach((i,a)=>{let o=s===`dome`?.1:s===`pent`?0:.08;_p(e,t,n,i,{...d,turns:i===l,in0:a?0:o,in1:a<r.length-1?0:o})})}function _p(e,t,n,{F:r,a:i,b:a},{floor:o,out:s,side:c,turns:l,in0:u,in1:d}){let{c:f,dress:p,detail:m,paving:h}=t,{kind:g}=n.awning,_=z(n.awning.colour,g===`pent`?L.metal:L.plaster),v=m&&n.awning.stripe?z(n.awning.stripe):null;if(g===`pent`){pp(r,i,a,[[.02,f.cut+.4],[.7,f.cut-.15]],.12,_,null);return}let y=o+uf;if(g===`dome`){let e=Math.min(.85,f.cut-y-.05),t=m?4:2;if(e<.3)return;let n=Array.from({length:t+1},(n,r)=>{let i=Math.PI*r/(2*t);return[.02+s*Math.sin(i),y+e*Math.cos(i)]});pp(r,i+u,a-d,n,0,_,v);return}let b=y+.25,x=[[.02,Math.max(b+.2,Math.min(o+3.3,f.cut-(n.band?.47:.05)))],[s,b]];if(!l){pp(r,i+u,a-d,x,.25,_,v);return}let{piece:S}=r;pp(r,c<0?i:i+u,c<0?a-d:a,x,.25,_,v,c<0?s:0,c>0?s:0);let[C,w]=c<0?[S.lx,S.lz]:[S.rx,S.rz],T=c<0?-(S.rx-S.lx)/S.len:(S.rx-S.lx)/S.len,E=c<0?-(S.rz-S.lz)/S.len:(S.rz-S.lz)/S.len,D=Math.min(2.5,n.awning.reach??2.5),O=C-S.nx*D,ee=w-S.nz*D;pp(rp(e,{...c<0?{lx:O,lz:ee,rx:C,rz:w}:{lx:C,lz:w,rx:O,rz:ee},nx:T,nz:E,len:D},h),0,D,x,.25,_,v,c>0?s:0,c<0?s:0)}function em(e,t,n,r,i){let a=i+uf+.12;pp(e,n,r,[[.04,t.cut+.35],[.55,a]],.12,z(`shingle`),null)}function tm(e,t,n,r){let i=e.wide&&e.shop===`wall`?e.wide:e.shop===`recess`?nf:rf;if(e.door==null)return null;let a=e=>Math.min(_d,(e-i)/2),o=e.door<0?n+a(r-n)+i/2:e.door>0?r-a(r-n)-i/2:(n+r)/2,s=t.filter(({a:e,b:t})=>t-e>=i),c=s.find(({F:e,a:t,b:n})=>o>=e.piece.s0+t&&o<=e.piece.s0+n)??s.sort((e,t)=>t.b-t.a-(e.b-e.a))[0];if(!c)return null;let l=a(c.b-c.a);return{part:c,w:i,a:Math.max(c.a+l,Math.min(c.b-l-i,o-c.F.piece.s0-i/2))}}function nm(e,t,n,r,i){let a=Math.max(1,Math.ceil((r-n)/2)),o=.05,s=t=>{let i=n+(r-n)*t/a;return[i,e.paving(i)+.9]};for(let n=0;n<a;n++){let[r,a]=s(n),[c,l]=s(n+1);e.face([[r,t,o],[c,t,o],[c,l,o],[r,a,o]],[0,0,1],i),e.face([[r,a,0],[c,l,0],[c,l,o],[r,a,o]],[0,1,0],i)}for(let[[n,r],c]of[[s(0),-1],[s(a),1]])e.face([[n,t,0],[n,t,o],[n,r,o],[n,r,0]],[c,0,0],i)}function rm(e,t,n,r,i,a,o,s){let{dress:c,c:l,detail:u}=n,d=t.map(e=>({F:e,a:Math.max(0,i-e.piece.s0),b:Math.min(e.len,a-e.piece.s0)})).filter(({a:e,b:t})=>t-e>1e-6);if(!d.length)return;let f=r.wall?{col:gf(r.wall[1]),layer:L[r.wall[0]]}:n.wall,p={...n,wall:f,unit:r},m=r.shop===`panes`||r.shop===`recess`||r.shop===`mansard`,h=tm(r,d,i,a),g=Math.max(...d.flatMap(({F:e,a:t,b:n})=>[e.paving(t),e.paving(n)]));for(let[t,n]of d.entries()){let{F:i}=n,a=[[n.a,n.b]],o=t===0,_=t===d.length-1;if(h?.part===n){let{a:e,w:t}=h;if((r.shop===`recess`?cp:lp)(i,p,e,e+t),r.shop===`arches`){let n=Math.max(i.paving(e),i.paving(e+t)),a={col:c.trim,layer:c.trimLayer},o=r.wide??t-.18,s=e+t/2,d=Math.min(n+(r.head??2.3),l.cut-o/2-.15);d>n+2.45&&i.quad(s-o/2,s+o/2,n+2.36,d,.055,c.glass),up(i,s-o/2,s+o/2,d,.055,c.glass,a,u),r.bars&&u&&dp(i,s-o/2,s+o/2,d>n+2.45?n+2.36:d,d,.062,a,!0)}a.splice(0,1,[n.a,e],[e+t,n.b])}for(let[t,n]of a)if(!(n-t<1e-6)){if(m&&n-t>=.75)op(e,i,p,t,n);else if(i.quad(t,n,l.foot,l.cut,0,f),r.bulkhead&&!m&&nm(i,l.foot,t,n,z(r.bulkhead)),r.shop===`arches`&&fp(i,p,t,n),r.shop===`boarded`&&n-t>.8){let e=i.paving((t+n)/2);i.quad(t+.25,n-.25,e+.5,Math.min(e+2.7,l.cut-.2),.02,z(`tan`))}}if(r.shop===`porch`&&h?.part===n){let e=i.paving((n.a+n.b)/2);i.box(n.a+(o?.1:0),n.b-(_?.1:0),e-.3,e+.16,0,.24,c.step,`back bottom`)}if(r.shop===`mansard`&&em(i,l,n.a,n.b,g),r.band){let e=n.a+(o&&!s.left?.06:0),t=n.b-(_&&!s.right?.06:0);i.box(e,t,l.cut-.45,l.cut,0,.1,z(r.band),`back`)}}r.awning&&gp(e,p,r,d,o)}function im(e,t,n){let r=t.flatMap(e=>[e.piece.s0,e.piece.s0+e.len]),i=e=>r.find(t=>Math.abs(e-t)<lf)??e,a=e.reduce((e,t)=>e+t.w,0),o=0,s=0;return e.map((t,r)=>{o+=t.w/a*n;let c=r===e.length-1?n:i(o),l={unit:t,from:s,to:c};return s=c,l}).filter(({from:e,to:t})=>t-e>1e-6)}function am(e,t){return e.gaps.flatMap(n=>t.flatMap(({lx:t,lz:r,rx:i,rz:a,s0:o})=>p(t,r,i,a,[n]).filter(e=>e.raised).map(i=>({from:o+Math.hypot(i.x0-t,i.z0-r),to:o+Math.hypot(i.x1-t,i.z1-r),top:n.ceil??e.base+n.c}))))}function om(e,t,n){let r=[[e,t]];for(let{from:e,to:t}of n)r=r.flatMap(([n,r])=>[[n,Math.min(r,e)],[Math.max(n,t),r]].filter(([e,t])=>t-e>.01));return r}function sm(e,t,n,r,i,a){let{c:o}=t,s=n.wall?{col:gf(n.wall[1]),layer:L[n.wall[0]]}:t.wall;for(let{from:t,to:c,top:l}of a)if(!(l>=o.cut))for(let a of e){let e=Math.max(r,t,a.piece.s0)-a.piece.s0,u=Math.min(i,c,a.piece.s0+a.len)-a.piece.s0;u-e<.01||(a.quad(e,u,l,o.cut,0,s),n.band&&a.box(e,u,Math.max(l,o.cut-.45),o.cut,0,.1,z(n.band),`back`))}}function cm(e,t,n,r){let[i,a,o]=ff[e.type],s=e.count??Math.max(1,Math.floor((t-1)/e.bay)),c=(e.at??.5)*t-s*e.bay/2,l=[];for(let t=0;i&&t<(e.rows??(i===5?1:20));t++){let s=n+t*e.floor+(i===5?1.1:a*e.floor),c=Math.min(s+(i===5?3.6:o*e.floor),r-.6);if(c-s<(i===5?1:.6*o*e.floor))break;l.push([s,c])}return{type:i,count:s,start:c,mids:Array.from({length:s},(t,n)=>c+(n+.5)*e.bay),rows:l}}function lm(e,t,n,r,i,a,o,s,c){let{dress:l,c:u}=n,d=r.bay,f=r.wall?{col:gf(r.wall[1]),layer:L[r.wall[0]]}:n.wall,p=Math.max(s,u.cut),m=Math.min(c,s+(r.rows??(i.rows.length||1))*r.floor);if(m-p<.3)return;let h=.022,g=t.at(o,0,h),_=t.at(a,0,h);e.dress={...l,windowType:i.type},e.layer=f.layer,S(e,g[0],g[2],_[0],_[2],p,p,m,m,f.col,3,[r.floor,r.wide,d,i.count*d],0,o-a,s,c,c),e.layer=null,e.dress=l;let v=.14;t.flat([[a-v,p-v,0],[a,p,h],[a,m,h],[a-v,m+v,0]],f),t.flat([[o+v,p-v,0],[o,p,h],[o,m,h],[o+v,m+v,0]],f),t.flat([[a-v,p-v,0],[o+v,p-v,0],[o,p,h],[a,p,h]],f),t.flat([[a-v,m+v,0],[o+v,m+v,0],[o,m,h],[a,m,h]],f)}function um(e,t,n,r,i){let{dress:a,detail:o}=t,s=i-n.wide/2,c=i+n.wide/2;for(let[t,l]of r.rows){if(n.arch){let t={col:a.trim,layer:a.trimLayer};up(e,s,c,l,.034,a.glass,t,o),o&&(e.quad(i-.02,i+.02,l,l+n.wide/2,.042,t),e.quad(s,c,l-.02,l+.02,.044000000000000004,t))}if(n.awning){let t=z(n.awning.colour),r=l+(n.arch?n.wide/2:.15),i=n.awning.kind===`dome`?o?4:2:1,a=Array.from({length:i+1},(e,t)=>{let a=Math.PI*t/(2*i);return n.awning.kind===`dome`?[.05+.45*Math.sin(a),r-.55+.6*Math.cos(a)]:[.05+.5*t,r+.05-.4*t]});pp(e,s-.08,c+.08,a,n.awning.kind===`dome`?0:.1,t,null)}}}function dm(e,t,n,r,i,a,o,s){for(let s of[t+.02,n-.16])e.box(s,s+.14,e.paving(s)-.1,r-.14,.06,.24,o,`top bottom`),e.box(s,s+.14,r,a,i-.16,i-.02,o,`top bottom`);e.box(t,n,a-.14,a,i-.16,i-.02,o),pp(e,t,n,[[.02,a+.45],[i+.1,a]],.1,s,null)}function fm(e,t,n,r,i,a=.7,o=z(`frame`)){e.box(t,n,r-.14,r,0,a,o,`back`),e.box(t,n,r+.92,r+.98,a-.05,a,o);for(let i of[t,n-.05])e.box(i,i+.05,r+.92,r+.98,0,a-.05,o,`front back`);let s=(t,n)=>e.box(t,t+.03,r,r+.93,n,n+.03,o,`top bottom`),c=i?Math.round((n-t)/.16):3;for(let e=0;e<=c;e++)s(t+(n-t-.03)*e/c,a-.04);let l=i?4:2;for(let e=1;e<l;e++)for(let r of[t+.01,n-.04])s(r,(a-.04)*e/l)}var pm=(e,t,n)=>[t<.01?t-.01:t,n>e.len-.01?n+.01:n];function mm(e,t,n,r){let{wall:i}=t,a=.012,o=-.15,s=.45,c=.1;for(let[t,l,u,d]of n){if(Math.min(u,d)>r-.02)continue;let[n,f]=pm(e,t,l),p=Math.min(u,r)-s,m=Math.min(d,r)-s;e.face([[n,p,a],[f,m,a],[f,r,a],[n,r,a]],[0,0,1],i),e.face([[n,p,o],[f,m,o],[f,r,o],[n,r,o]],[0,0,-1],i),e.flat([[n,p-c,0],[f,m-c,0],[f,m,a],[n,p,a]],i),e.face([[n,p,o],[n,p,a],[n,r,a],[n,r,o]],[-1,0,0],i),e.face([[f,m,o],[f,m,a],[f,r,a],[f,r,o]],[1,0,0],i)}}function hm(e,t,n,r,i,a){let o=n.rings[0],s=o.length,c=[];for(let n=0;n<s;n+=2){let l=o[n],u=o[n+1],d=o[(n+2)%s],f=o[(n+3)%s],p=Math.hypot(d-l,f-u);if(p<.05)continue;let m={lx:d,lz:f,rx:l,rz:u,nx:(f-u)/p,nz:(l-d)/p,len:p},h=(e,t,n)=>(t-e.lx)*e.nx+(n-e.lz)*e.nz,g=(e,t,n)=>(t-e.lx)*e.nz-(n-e.lz)*e.nx;if(i.some(e=>m.nx*e.nx+m.nz*e.nz>.99&&Math.abs(h(e,l,u))<.15000000000000002&&Math.abs(h(e,d,f))<.15000000000000002&&Math.min(e.len,g(e,l,u))-Math.max(0,g(e,d,f))>.05))continue;let _=[];for(let e of r){let t=0,n=1;for(let[r,i,a]of[[h,-3,lr],[g,-ur,e.len+ur]]){let o=r(e,d,f),s=r(e,l,u);if(Math.abs(s-o)<1e-6){(o<i||o>a)&&(n=-1);continue}let c=[(i-o)/(s-o),(a-o)/(s-o)].sort((e,t)=>e-t);t=Math.max(t,c[0]),n=Math.min(n,c[1])}(n-t)*p>.05&&_.push([t*p,n*p])}_.sort((e,t)=>e[0]-t[0]);let v=[];for(let e of _)v.length&&e[0]<=v.at(-1)[1]?v.at(-1)[1]=Math.max(v.at(-1)[1],e[1]):v.push(e);if(!v.length)continue;let{top:y}=ip(e,t,m);for(let[e,t]of v)[.02,.5,.98].some(n=>y(e+(t-e)*n)>a+.02)&&c.push({piece:m,a:e<.01?-.07:e,b:t>p-.01?p+.07:t})}return c}function gm(e,t,n,r){let{dress:i,detail:a}=t,o={col:i.trim,layer:i.trimLayer},[s,c]=pf[n];for(let[t,n,i,a]of r)e.slope(t,i-c,n,a-c,c,0,s,o,`back`),c>.3&&e.slope(t,i-c-.14,n,a-c-.14,.14,0,s*.45,o,`back top`);if(n!==`bracket`||!a)return;let[l,u,d,f]=[r[0][0],r.at(-1)[1],r[0][2],r.at(-1)[3]],p=Math.min(hf,Math.floor((u-l)/mf));for(let t=0;t<p;t++){let n=l+(u-l)*(t+.5)/p,i=r.find(([e,t])=>n>=e&&n<=t),a=(i?i[2]+(i[3]-i[2])*(n-i[0])/(i[1]-i[0]):Math.min(d,f))-c-.14;e.box(n-.06,n+.06,a-.25,a,0,s*.66,o,`back top`)}}function _m(e,t,n,r,i,a){let{dress:o,wall:s}=t,c={col:o.trim,layer:o.trimLayer},l=n-r/2,u=n+r/2;e.face([[l,a-.04,.03],[u,a-.04,.03],[n,a+i,.03],[n,a+i,.03]],[0,0,1],s),e.face([[l,a-.04,-.15],[u,a-.04,-.15],[n,a+i,-.15],[n,a+i,-.15]],[0,0,-1],s),e.slope(l,a-.04,n,a+i,.16,-.17,.12,c),e.slope(n,a+i,u,a-.04,.16,-.17,.12,c)}function eh(e,{dress:t},n,r,i,a,o=0){let s={col:t.trim,layer:t.trimLayer};e.quad(n,r,i,a,o+.03,t.glass),e.box(n-.09,n,i,a,o+.012,o+.07,s,`back`),e.box(r,r+.09,i,a,o+.012,o+.07,s,`back`),e.box(n-.09,r+.09,a,a+.1,o+.012,o+.08,s,`back`)}function th(e,t,n,{count:r,wide:i},a){let o=Math.max(...t.parapetEdges.map(e=>e.y)),s=o-l,c={col:n.dress.trim,layer:n.dress.trimLayer},u=s-.4,d=Math.max(n.c.T+.35,u-1.6);for(let t of e)if(t.box(.005,t.len-.005,n.c.T-.05,o,-3.29,-2.99,a,`bottom top`),t.box(-.12,t.len+.12,o,o+.18,-3.3,-2.88,c),!(u-d<.6))for(let e=0;e<r;e++){let a=t.len*(e+.5)/r;eh(t,n,a-i/2,a+i/2,d,u,-2.988),t.box(a-i/2-.12,a+i/2+.12,d-.1,d,-2.988,-2.9,c,`back`)}}function nh(e,t,n){let[r,i]=t.span.map(e=>e*n),a=e.filter(e=>Math.min(i,e.s0+e.len)-Math.max(r,e.s0)>=.05),o=(e,t)=>(e.lx-t.lx)*t.nx+(e.lz-t.lz)*t.nz,s=a.reduce((e,t)=>o(t,e)<0?t:e);return{spanned:a,back:s,out:e=>o(e,s),bays:a.filter(e=>o(e,s)>.3)}}function rh(e,t,n,r){let{mid:i}=t.c,a=z(n.colour),o=z(n.rake,L.metal),[s,c]=n.span.map(e=>e*r),l=i+n.from,u=i+n.peak,d=(s+c)/2,f=e=>u-(u-l)*Math.abs(e-d)/(d-s),{spanned:p,back:m,out:h,bays:g}=nh(e.map(e=>e.piece),n,r),_=e.find(e=>e.piece===m),v=t.entry.roof?.4:g.length?3-Math.min(...g.map(h))+.1:.1,y=[s,d,c];for(let e=1;e<y.length;e++){let t=y[e-1]-m.s0,n=y[e]-m.s0,r=f(y[e-1]),i=f(y[e]),s=[[t,l],[n,l],[n,i],[t,r]],c=i-l<.01?[s[3],s[0],s[1],s[2]]:s;for(let[e,t]of[[.12,1],[-v,-1]])_.face(c.map(([t,n])=>[t,n,e]),[0,0,t],a);_.slope(t,r-.1,n,i-.1,.25,-v-.02,.22,o)}for(let t of p){let n=e.find(e=>e.piece===t),r=Math.max(s,t.s0)-t.s0,i=Math.min(c,t.s0+n.len)-t.s0;n.box(r,i,l-1,l,0,.18,a,`back`),n.box(r,i,l,l+.1,g.includes(t)?-h(t):.12,.3,o,`back`)}if(n.vents)for(let e of[d-.45,d+.25])_.quad(e-m.s0,e-m.s0+.2,u-1.9,u-1.35,.14,z(`frame`));for(let t of n.pilasters){let n=t*r,i=e.find(e=>n<=e.piece.s0+e.len)??e.at(-1),o=n-i.piece.s0;i.box(o-.22,o+.22,i.paving(o)-.2,l-1,0,.18,a,`back bottom top`)}}function ih(e,t,{out:n,colour:r,rail:i,posts:a},o){let s=z(r),c={col:t.dress.trim,layer:t.dress.trimLayer},l=z(i),u=Math.max(...e.flatMap(e=>[e.paving(0),e.paving(e.len)])),d=u+uf+.18,f=a.map(e=>e*o),p=t.detail?.24:.4;for(let t of e){let{s0:e}=t.piece;pp(t,.02,t.len-.02,[[.02,d+.55],[n,d]],0,s,null),t.box(.02,t.len-.02,d-.16,d,n-.08,n,c),t.box(.02,t.len-.02,d-.3,d-.1,0,.24,c,`back`);for(let[n,r]of f.entries()){let i=Math.max(0,Math.min(t.len-.18,r-e-.09));r>=e&&r<=e+t.len&&t.box(i,i+.18,t.paving(i)-.1,d-.1,.06,.24,c,`top bottom`);let a=f[n+1];if(a==null||r<o/2&&a>o/2)continue;let s=Math.max(.02,r-e),m=Math.min(t.len-.02,a-e);if(!(m-s<.3)){t.box(s,m,u+.85,u+.93,.16,.22,l);for(let e=s+p;e<m-.05;e+=p)t.box(e,e+.035,t.paving(e)+.1,u+.86,.17,.205,l,`top bottom`)}}}}function ah(e,t,{at:[n,r],rise:i,colour:a},o){let s=z(a),c=n*o,l=e.find(e=>c<=e.piece.s0+e.len)??e.at(-1),u=c-l.piece.s0,d=Math.min(l.len,r*o-l.piece.s0),f=l.paving(u),p=t.detail?Math.round(i/.22):Math.round(i/.44),m=(d-u)/p,h=i/p;for(let e=0;e<p;e++)l.box(u+m*e,u+m*(e+1),f+h*(e+1)-.07,f+h*(e+1),0,.24,s,`back`);l.slope(u,f-.1,d,f+i-.1,.24,.18,.23,s),l.slope(u,f+.95,d,f+i+.95,.09,.18,.24,s);for(let e=0;e<=4;e++){let t=u+(d-u-.07)*e/4,n=f+i*(t-u)/(d-u);l.box(t,t+.07,n-.05,n+.95,.17,.23,s,`top bottom`)}}function oh(e,t,n,r,i,a){let o=n.piece,s=(o.rx-o.lx)/o.len,c=(o.rz-o.lz)/o.len,l={level:100,out:50};e.lowerTop(t,o,i+r.top,a,{...l,side:100});for(let{s:[n,u],top:d}of r.low??[])e.lowerTop(t,{lx:o.lx+s*n,lz:o.lz+c*n,nx:o.nx,nz:o.nz,len:u-n},i+d,a,{...l,side:0})}function sh(e,t,n,r,i){let{dress:a}=i,o={col:a.trim,layer:a.trimLayer},s={col:gf(t.colour),layer:L[t.layer]};for(let a of t.gables){let[t,c]=a.s,[l,u]=a.o,d=n+a.peak,f=n+a.eave,p=n+a.from;e.quad(t,c,p,f,l-.02,r),e.face([[t,p,u],[c,p,u],[c,f,u],[t,f,u]],[0,0,-1],r);for(let[n,i]of[[t,-1],[c,1]])e.face([[n,p,l-.02],[n,p,u],[n,f,u],[n,f,l-.02]],[i,0,0],r);for(let t of a.windows??[])eh(e,i,t-.45,t+.45,f-1.6,f-.3,l-.02),e.quad(t-.45,t+.45,f-.98,f-.92,l+.02,o);if(a.ridge===`across`){let n=(t+c)/2;e.face([[t,f,l],[n,d,l],[n,d,u],[t,f,u]],[f-d,n-t,0],s),e.face([[c,f,l],[c,f,u],[n,d,u],[n,d,l]],[d-f,c-n,0],s);for(let[i,a]of[[l-.02,1],[u,-1]])e.face([[t,f,i],[c,f,i],[n,d,i],[n,d,i]],[0,0,a],r);e.slope(t,f-.1,n,d-.1,.16,l-.04,l+.12,o),e.slope(n,d-.1,c,f-.1,.16,l-.04,l+.12,o)}else{let n=(l+u)/2;e.face([[t,f,l],[c,f,l],[c,d,n],[t,d,n]],[0,l-n,d-f],s),e.face([[c,f,u],[t,f,u],[t,d,n],[c,d,n]],[0,n-u,f-d],s);for(let[i,a]of[[t,-1],[c,1]])e.face([[i,f,l],[i,f,u],[i,d,n],[i,d,n]],[a,0,0],r);e.box(t,c,f-.14,f,l-.02,l+.14,o,`back`)}}}function ch(e,t,n,r,i,{paving:a,detail:o,line:s=ep(r,n),others:c=[],spaces:l}){if(!s)return 0;let u=e.I.length,{pieces:d,len:f}=s,p=d.map(t=>rp(e,t,a)),m=e=>p.find(t=>e<=t.piece.s0+t.len+1e-6)??p.at(-1),h=e=>{let t=m(e);return t.paving(e-t.piece.s0)},g=h(f/2),_=g;for(let e=0;e<=f;e+=Math.min(1,f/4))_=Math.max(_,h(e));let v=r.top==null?null:g+r.top,y=v===null?0:Math.max(...d.flatMap(n=>ip(e,t,n).spans.flatMap(([,,e,t])=>[e,t]))),b=v===null?0:Math.abs(v+.08-y)<.05?y+.05:v+.08,x=r.wall?{col:gf(r.wall[1]),layer:L[r.wall[0]]}:{col:i.wall,layer:i.wallLayer};r.roof&&oh(e,t,p[0],r.roof,g,x);let S=r.face?{col:gf(r.face[1]),layer:L[r.face[0]]}:x,C=v===null?[]:hm(e,t,n,d,[...d,...c],v);if(v!==null)for(let n of d)e.lowerTop(t,n,v,x);if(r.pediment)for(let n of nh(d,r.pediment,f).bays)e.lowerTop(t,n,g+r.pediment.from,x);let w=d.map(n=>ip(e,t,n)),T=Math.min(...w.map(e=>e.low)),E=Math.max(Math.min(g+r.ground,T),_+2.6),D={cut:E,mid:g,T:v,foot:Math.min(n.foot,g-1)},O={dress:i,entry:r,c:D,wall:S,detail:o,paving:a},ee=r.extras.includes(`theatre`),k=(ee?[]:r.upper??[]).filter(e=>ff[e.type][0]),A=k.length===1&&k[0].rows==null,j=A&&d.length>1&&k[0].count==null,M=j?d.map(e=>{let[t]=k,n=Math.max(Math.floor((e.len-.6)/t.bay),+(e.len>=t.wide+.6));return cm({...t,at:.5,count:n},e.len,g+t.from,v??T)}):null;for(let[n,r]of d.entries()){e.cutBelow(t,r,E);let i=p[n];if(A&&(!j||M[n].count)){let[i]=k,a=j?M[n]:cm(i,f,g+i.from,v??T),o=j?r.len-(a.start+a.count*i.bay):f-(a.start+a.count*i.bay)-(f-r.s0-r.len);e.restyle(t,r,{windowType:a.type,style:[i.floor,i.wide,i.bay,a.count*i.bay],datum:g+i.from,uStart:o,...S})}else e.restyle(t,r,{windowType:0,style:[3.6,0,1,0],datum:E-.6,uStart:0,...S});v!==null&&mm(i,O,w[n].spans,v)}let te={...p[0],faces:p,len:f,...D,top:v??T},ne=ee&&od(te,e,i,r,{detail:o})||{},re=[],ie=[];for(let t of k){let n=g+t.from,r=cm(t,f,n,v??T),i=m((t.at??.5)*f),{s0:a}=i.piece,o=Math.max(.14,r.start-a),s=Math.min(i.len-.14,r.start+r.count*t.bay-a),c=v??Math.min(...[0,.25,.5,.75,1].map(e=>w[p.indexOf(i)].top(o+.01+(s-o-.02)*e))),l=cm(t,f,n,c);A||lm(e,i,O,t,l,o,s,n,c);for(let[e,n]of(j?M:[l]).entries()){let r=(j?d[e].s0:0)+n.start;n.rows.length&&ie.push([r,r+n.count*t.bay,n.rows[0][0]])}for(let e of j?M.flatMap((e,t)=>e.mids.map(e=>d[t].s0+e)):l.mids){re.push(e);let n=m(e);um(n,O,t,l,e-n.piece.s0)}}re.sort((e,t)=>e-t);for(let e of r.piers??[]){if(e<1||e>=re.length)continue;let t=(re[e-1]+re[e])/2,n=m(t),a=t-n.piece.s0;n.box(a-.125,a+.125,E,(v??T)-.12,0,.1,r.pierTrim?{col:i.trim,layer:i.trimLayer}:S,`back bottom`)}if(r.extras.includes(`balcony`)){let e=k.find(e=>e.arch)??k[0];if(e){let t=cm(e,f,g+e.from,v??T),n=m(t.mids[0]),r=t.mids[0]-n.piece.s0,i=e.wide/2+.55;t.rows.length&&fm(n,r-i,r+i,t.rows[0][0],o)}}if(ne.ground)ne.board&&l?.push({unit:0,...ne.board,face:m});else{let t=im(r.units,p,f),i=am(n,d);for(let[n,{unit:r,from:a,to:o}]of t.entries()){let s={left:t[n-1]?.unit.band===r.band,right:t[n+1]?.unit.band===r.band},c=om(a,o,i),u=c.reduce((e,t)=>!e||t[1]-t[0]>e[1]-e[0]?t:e,null);D.tablet=null;for(let i of c){let[c,l]=i,d={first:n===0&&c===a,last:n===t.length-1&&l===o},f={left:c!==a||s.left,right:l!==o||s.right};rm(e,p,O,i===u?r:{...r,door:null},c,l,d,f)}sm(p,O,r,a,o,i),l?.push({unit:n,from:a,to:o,band:r.band?[E-.45,E]:null,floor:h((a+o)/2),face:m,sill:Math.min(v??1/0,...ie.filter(([e,t])=>e<o&&t>a).map(([,,e])=>e)),tablet:D.tablet})}}let N={col:i.trim,layer:i.trimLayer};for(let[e,t]of p.entries()){let n=r.corniceAt==null?v:g+r.corniceAt,i=v===null?w[e].spans:[[0,t.len,n,n]];pf[r.cornice]&&i.length&&gm(t,O,r.cornice,i),r.cornice===`mansard`&&v!==null&&pp(t,0,t.len,[[.04,v],[.45,v-1.5]],.12,z(`shingle`),null),r.cornice===`pent`&&pp(t,0,t.len,[[.02,E+.5],[.65,E-.05]],.1,{...N,layer:L.metal},null),v!==null&&t.box(...pm(t,0,t.len),v-.04,b,-.32,.07,N)}for(let{piece:t,a:n,b:r}of C)rp(e,t,a).box(n,r,v-.04,b,-.32,.125,N);if(r.roof&&sh(p[0],r.roof,g,x,O),r.back&&v!==null&&e.parapetEdges.length&&th(p,e,O,r.back,x),r.pediment&&rh(p,O,r.pediment,f),r.stair&&ah(p,O,r.stair,f),r.porch&&ih(p,O,r.porch,f),r.deck){let{at:[e,t],y:n,out:i,colour:a,roof:s}=r.deck,c=m((e+t)/2*f),l=Math.max(0,e*f-c.piece.s0),u=Math.min(c.len,t*f-c.piece.s0);fm(c,l,u,g+n,o,i,z(a)),s&&dm(c,l,u,g+n,i,g+s.y,z(a),z(s.colour,L.shingle))}if(r.extras.includes(`gable`)){let e=r.gable??{},t=(e.at??.5)*f,n=m(t),i=Math.min(n.len,(e.wide??.5)*f),a=w[p.indexOf(n)],o=t-n.piece.s0,s=v??a.top(o);if(e.eave!=null){s=g+e.eave;let t=Math.max(0,o-i/2),r=Math.min(n.len,o+i/2);mm(n,O,[[t,r,a.top(t+.01),a.top(r-.01)]],s),e.door&&eh(n,O,o-e.door.wide/2,o+e.door.wide/2,g+e.door.from,g+e.door.to)}_m(n,O,o,i,e.rise??Math.min(2,i/4),s)}if(r.extras.includes(`fins`))for(let[e,t]of p.entries()){let n=Math.max(1,Math.round(t.len/1.2));for(let r=0;r<=n;r++){let i=(t.len-.14)*r/n;t.box(i,i+.14,E,v??w[e].low,0,.25,N,`back`)}}return(e.I.length-u)/3}var B=(e,t,n,r={})=>({id:e,at:t,walls:n,from:`rule`,filled:[],wall:null,trim:null,ground:3.6,top:null,upper:[{type:`sash`,floor:3.3,from:3.6,bay:2.2,wide:.95,count:null,at:.5,rows:null}],piers:[],cornice:`band`,units:[{w:1,shop:`recess`,door:0,transom:`bar`,bulkhead:null,band:`limestone`,awning:null}],extras:[],...r}),V=(e,t,n,r={})=>({w:e,shop:t,door:n,transom:`bar`,bulkhead:null,band:null,awning:null,...r}),lh=(e,t,n,r,i={})=>({type:`dark`,floor:2.5,from:3.95,bay:n,wide:r,count:t,at:e,rows:1,...i}),uh={kind:`flat`,colour:`awnYellow`,stripe:null},dh={transom:`grid`,bulkhead:`darkWood`},fh={wall:[`plaster`,`putty`]},ph={wall:[`brick`,`brownRed`]},mh=e=>V(e/14.1,`wall`,null,ph),hh=(e,t,n,r={})=>V(e/14.1,t,n,{wall:[`metal`,`grey`],band:`greyStone`,...r}),gh=(e,t,n)=>({type:`sash`,floor:2.75,from:3.98,bay:n,wide:n-.06,count:t,at:e,rows:1}),_h=[{id:`w1451486546`,at:`109 College Ave`,walls:[[604.5,-328.7,576.5,-305.4]],from:`photo`,filled:[],wall:[`brick`,`darkRed`],trim:`white`,ground:3.6,top:8.7,upper:[{type:`dark`,floor:3.5,from:3.95,bay:3.9,wide:1,count:9,at:.5,rows:null}],piers:[],cornice:`deep`,units:[V(.17,`panes`,null,{bulkhead:`darkWood`,awning:uh}),V(.16,`recess`,0,{bulkhead:`darkWood`,awning:uh}),V(.23,`panes`,null,{...dh,band:`cream`}),V(.22,`panes`,1,{...dh,band:`cream`}),V(.22,`recess`,-1,{...dh,band:`cream`})],extras:[]},{id:`w32935297`,at:`135 College Ave`,walls:[[576.5,-305.4,570.9,-300.7]],from:`photo`,filled:[],wall:[`plaster`,`putty`],trim:`putty`,ground:3.6,top:8.5,upper:[{type:`dark`,floor:4.3,from:3.57,bay:1.15,wide:.87,count:3,at:.5,rows:1}],piers:[],cornice:`none`,units:[V(1,`recess`,0,{bulkhead:`putty`})],extras:[`theatre`]},{id:`w1451486550`,at:`141 College Ave`,walls:[[570.9,-300.7,565.3,-296.1]],from:`photo`,filled:[],wall:[`brick`,`buff`],trim:`limestone`,ground:3.8,top:7,upper:[lh(.25,2,1.15,.85),lh(.73,3,1.1,.8)],piers:[2],cornice:`band`,units:[V(.47,`panes`,null,{...dh,...fh,bulkhead:`putty`}),V(.53,`recess`,0,{...dh,...fh,bulkhead:`putty`})],extras:[]},{id:`w1451486549`,at:`149 College Ave`,walls:[[565.3,-296.1,550.9,-284.1]],from:`photo`,filled:[],wall:[`brick`,`buff`],trim:`limestone`,ground:3.8,top:7.1,upper:[lh(.09,1,1.1,.8),lh(.28,1,1.5,.95,{floor:2.7,from:3.9,arch:!0}),lh(.49,3,1.05,.8),lh(.67,3,1.05,.8),lh(.85,3,1.05,.8)],piers:[1,2,5,8],cornice:`band`,units:[V(.2,`panes`,null,{...dh,...fh,bulkhead:`putty`}),V(.16,`arches`,0,fh),V(.31,`panes`,null,{...dh,...fh,bulkhead:`putty`}),V(.33,`recess`,0,{...dh,...fh,bulkhead:`putty`})],extras:[`balcony`]},{id:`w1451486551`,at:`College Ave, between 149 and 153`,walls:[[552,-282.9,544.7,-276.9]],from:`part`,filled:[`units`],wall:[`brick`,`tan`],trim:`limestone`,ground:3.6,top:7.85,upper:[lh(.14,2,.85,.75,{from:4.1}),lh(.38,2,.85,.75,{from:4.1}),lh(.62,2,.85,.75,{from:4.1}),lh(.86,2,.85,.75,{from:4.1})],piers:[],cornice:`band`,units:[V(1,`recess`,0,{band:`limestone`,awning:{kind:`pent`,colour:`maroon`,stripe:null}})],extras:[]},{id:`w1451486547`,at:`153 College Ave`,walls:[[544.4,-277.3,536,-270.3]],from:`part`,filled:[`ground`,`units`],wall:[`brick`,`tan`],trim:`limestone`,ground:3.6,top:10.6,upper:[{type:`dark`,floor:3.1,from:3.7,bay:2.05,wide:.95,count:5,at:.5,rows:null}],piers:[],cornice:`band`,units:[V(1,`recess`,0,{band:`limestone`})],extras:[]},{id:`w1451506294`,at:`201 College Ave`,walls:[[523.2,-262.1,512.1,-253.3]],from:`photo`,filled:[],wall:[`brick`,`brownRed`],trim:`greyStone`,ground:4.6,top:6.8,upper:[gh(.163,3,1.16),gh(.443,3,1.08),gh(.706,3,1.02),gh(.92,2,.98)],piers:[],cornice:`band`,units:[mh(.45),hh(3.7,`recess`,1),mh(.4),hh(3.4,`panes`,null),mh(.4),hh(3.2,`recess`,-1,{bulkhead:`awnGreen`}),mh(.4),hh(2.15,`recess`,0,{wall:[`metal`,`awnBlue`],awning:{kind:`dome`,colour:`awnBlack`,stripe:null}})],extras:[]},{id:`w1451506295`,at:`209 College Ave`,walls:[[512.1,-253.3,508.2,-250.2]],from:`photo`,filled:[],wall:[`shingle`,`shingle`],trim:`shingle`,ground:3.6,top:7.3,upper:[{type:`dark`,floor:2.15,from:4,bay:2.25,wide:1.6,count:2,at:.5,rows:1}],piers:[],cornice:`mansard`,units:[V(1,`recess`,-1,{...ph,awning:{kind:`flat`,colour:`awnBurgundy`,stripe:null}})],extras:[]},{id:`w1451506297`,at:`215 College Ave`,walls:[[508.2,-250.2,500.2,-244]],from:`photo`,filled:[],wall:[`siding`,`cream`],trim:`greenTrim`,ground:4.15,top:8.3,upper:[{type:`sash`,floor:2.1,from:3.85,bay:3.1,wide:1.05,count:3,at:.5,rows:null}],piers:[],cornice:`band`,units:[V(.16,`recess`,-1,{...ph,band:`greenTrim`}),V(.84,`recess`,1,{...ph,band:`greenTrim`,awning:{kind:`flat`,colour:`awnBlack`,stripe:null}})],extras:[]},{id:`w32935302`,at:`217 College Ave`,walls:[[503,-240.6,500.9,-238.9],[502.1,-237.4,499.1,-235]],from:`photo`,filled:[],wall:[`siding`,`cream`],trim:`greenTrim`,ground:3,top:null,upper:[{type:`sash`,floor:2.6,from:2.75,bay:1.3,wide:.9,count:1,at:.21,rows:1}],piers:[],cornice:`none`,units:[V(.415,`wall`,null),V(.585,`porch`,0)],stair:{at:[.02,.41],rise:3,colour:`greenTrim`},deck:{at:[.415,1],y:3.15,out:1.2,colour:`greenTrim`,roof:{y:5.3,colour:`shingle`}},gable:{at:.706,wide:.587,eave:5.3,rise:1.5,door:{wide:1,from:3.15,to:5}},extras:[`gable`]},B(`w1451486548`,`206 Draper Rd`,[[557.2,-245.1,561.3,-240.2]]),B(`w1451506296`,`211 Draper Rd`,[[549.1,-229.4,534.7,-247.6]]),B(`w32935314`,`110 Draper Rd`,[[622,-187.2,628.1,-180.1]],{upper:null})],H=(e,t,n,r={})=>({w:e,shop:t,door:n,transom:`bar`,bulkhead:null,band:null,awning:null,...r}),U=(e,t,n,r,i,a,o,s={})=>({type:e,floor:o,from:a,bay:r,wide:i,count:n,at:t,rows:1,...s}),eg=(e,t=null)=>({kind:`flat`,colour:e,stripe:t}),tg=(e,t,n,r)=>({id:e,at:t,walls:n,from:`photo`,filled:[],piers:[],extras:[],...r}),ng={bulkhead:`greyStone`},rg={...ng,awning:eg(`teal`)},ig={...ng,awning:eg(`awnGreen`)},ag=e=>[U(`sash`,.5,e,3.2,1.2,3.25,3.4,{awning:{kind:`dome`,colour:`awnGreen`}})],og={bulkhead:`white`,awning:eg(`awnGreen`,`stripe`)},sg={band:`awnYellow`,bulkhead:`greyStone`},cg=(e,t)=>H(e,`arches`,null,{band:`limestone`,bulkhead:`greyStone`,sill:1.2,head:3.4,bars:!0,count:1,...t}),lg={bulkhead:`greyGreen`,sill:1.2,head:4.1,wide:1.1,bars:!0,flat:!0,count:1},ug={flat:!0,sill:.8,head:2.3,wide:.9,bars:!0,count:2},dg=[tg(`w32940218`,`432 N Main St`,[[508.7,-500.5,521.4,-487.2]],{wall:[`siding`,`greyGreen`],trim:`white`,ground:3.5,top:null,upper:[U(`dark`,.5,3,3.9,1.5,3.3,3.2),U(`sash`,.5,3,1.5,.8,6.55,2.4)],cornice:`none`,units:[H(.34,`panes`,null,rg),H(.32,`recess`,0,rg),H(.34,`panes`,null,rg)]}),tg(`w32940217`,`428 N Main St`,[[521.7,-487.1,533.8,-473.8]],{from:`part`,filled:[`units`,`top`],wall:[`plaster`,`tan`],trim:`maroon`,ground:3.3,top:5.2,upper:null,cornice:`none`,units:[H(.5,`panes`,null,{...ng,awning:{kind:`pent`,colour:`awnRed`,stripe:null}}),H(.5,`recess`,0,{...ng,awning:{kind:`pent`,colour:`awnRed`,stripe:null}})]}),tg(`w1444465837`,`424 N Main St`,[[533.7,-471.3,540.5,-463.5]],{wall:[`plaster`,`putty`],trim:`putty`,ground:3.4,top:7.1,upper:ag(3),piers:[1,2],cornice:`band`,units:[H(.55,`panes`,null,ig),H(.45,`recess`,0,ig)]}),tg(`w1444465836`,`420 N Main St`,[[540.5,-463.5,544.8,-458.4]],{wall:[`plaster`,`putty`],trim:`putty`,ground:3.4,top:7.27,upper:ag(2),piers:[1],cornice:`band`,units:[H(1,`recess`,1,ig)]}),tg(`w1444465835`,`418 N Main St`,[[545.6,-459.1,548.8,-455.3],[553.8,-456.1,560.2,-448.7]],{filled:[`roof`],flat:!0,wall:[`plaster`,`white`],trim:`awnRed`,ground:3.2,top:4.4,upper:null,cornice:`band`,units:[H(.34,`panes`,null,{bulkhead:`greyStone`,awning:eg(`awnRed`)}),H(.36,`panes`,null,{bulkhead:`greyStone`,awning:eg(`awnRed`)}),H(.3,`recess`,0,{bulkhead:`greyStone`,awning:eg(`awnRed`)})]}),B(`w32940216`,`414 N Main St`,[[560.2,-448.7,566.5,-441.4]],{upper:null,cornice:`none`}),tg(`w1444465833`,`400 N Main St`,[[562.6,-438.1,575,-423.7]],{wall:[`siding`,`white`],trim:`greenTrim`,ground:3.4,top:null,upper:[U(`sash`,.455,1,1.2,.85,6,1),U(`sash`,.555,1,1.4,.9,5.45,2.8),U(`sash`,.73,1,1.4,.9,5.45,2.8),U(`sash`,.84,1,1.2,.85,6,1),U(`sash`,.43,1,1.5,1,3.05,2.9),U(`sash`,.675,1,1.5,1,3.05,2.9),U(`sash`,.9,1,1.5,1,3.05,2.9)],cornice:`band`,units:[H(.29,`recess`,1,og),H(.36,`recess`,0,og),H(.35,`recess`,0,og)]}),tg(`w32940214`,`322 N Main St`,[[580.6,-416.6,588.9,-407.3]],{wall:[`plaster`,`maroon`],trim:`awnOrange`,ground:3.7,top:null,upper:[U(`dark`,.5,3,3.5,2.5,3.6,3.3,{awning:{kind:`flat`,colour:`awnOrange`}})],cornice:`none`,units:[H(.3,`recess`,0,{band:`awnOrange`,awning:eg(`maroon`)}),H(.7,`arches`,null,{band:`awnOrange`,flat:!0,count:3,sill:.8,head:2.7,wide:1.1})]}),tg(`w32935287`,`220 N Main St`,[[617.1,-339.5,626.6,-328.2]],{wall:[`plaster`,`cream`],trim:`white`,ground:4.5,top:10.6,corniceAt:8.6,upper:[U(`hall`,.5,3,4.6,1.5,4.2,3.25)],piers:[1,2],cornice:`bracket`,units:[H(1,`arches`,null,{...sg,count:3,wide:3.4,sill:.6,head:2.1,bars:!0})]}),tg(`w1455097627`,`210 N Main St`,[[626.6,-328.2,632.8,-320.8]],{wall:[`brick`,`red`],trim:`cream`,ground:3,top:13,upper:[U(`dark`,.5,5,1.6,1.15,2.75,2.85),U(`hall`,.5,3,2,.95,5.75,2.5,{rows:2,wall:[`plaster`,`cream`]})],cornice:`deep`,units:[H(.68,`boarded`,null,{band:`cream`}),H(.32,`wall`,0,{band:`cream`})]}),B(`w1455097626`,`208 N Main St`,[[632.8,-320.8,639.7,-312.6]],{from:`record`,upper:null}),tg(`w493096827`,`200 N Main St`,[[650.9,-300.6,668,-282.4]],{wall:[`concrete`,`greyStone`],face:[`metal`,`frame`],windows:`dark`,trim:`greyStone`,ground:3.5,top:9.4,upper:[U(`dark`,.5,21,1.18,1.1,3.2,2.8,{rows:2})],cornice:`none`,units:[H(.4,`panes`,null,{band:`greyStone`,wall:[`concrete`,`greyStone`]}),H(.2,`recess`,0,{band:`greyStone`,wall:[`concrete`,`greyStone`]}),H(.4,`panes`,null,{band:`greyStone`,wall:[`concrete`,`greyStone`]})],extras:[`fins`]}),tg(`w32935317`,`118 N Main St`,[[681.1,-271.6,693.7,-257]],{wall:[`brick`,`brownRed`],trim:`limestone`,ground:5.2,top:6.4,upper:null,cornice:`band`,units:[cg(.23,{flat:!0,wide:1.2}),cg(.18,{wide:1.9}),cg(.18,{door:0,wide:1.9,count:0}),cg(.18,{wide:1.9}),cg(.23,{flat:!0,wide:1.2})]}),B(`w1454076409`,`114 N Main St`,[[708.9,-231.3,712.2,-227.4]],{upper:null}),B(`w32939075`,`112 N Main St`,[[712.2,-227.4,716.5,-222.1]],{upper:null,cornice:`none`}),tg(`w1454076410`,`102 N Main St`,[[716.5,-222.1,722.5,-214.9]],{wall:[`brick`,`cream`],trim:`greyStone`,ground:3.5,top:7.8,upper:[U(`dark`,.5,4,1.4,1.3,3.8,3.4)],cornice:`band`,back:{count:3,wide:1.2},units:[H(.65,`panes`,null,{...ng,band:`greyStone`,awning:eg(`awnBurgundy`)}),H(.35,`recess`,0,{...ng,band:`greyStone`,awning:eg(`awnBurgundy`)})]}),tg(`w1454076407`,`100 N Main St`,[[723.5,-215.8,730.6,-207.3]],{wall:[`stone`,`limestone`],trim:`limestone`,ground:4.5,top:7.9,upper:[U(`dark`,.5,1,2.9,2.6,3.9,4)],piers:[],cornice:`band`,back:{count:3,wide:1.1},units:[H(.31,`arches`,null,lg),H(.38,`wall`,0,{bulkhead:`greyGreen`}),H(.31,`arches`,null,lg)]}),B(`w54789336`,`S Main St, south of Roanoke St`,[[740.9,-194.2,746.7,-187.4]],{from:`part`,filled:[`trim`,`ground`,`upper`,`cornice`,`units`],wall:[`brick`,`brownRed`],trim:`limestone`}),B(`w1453809488`,`S Main St, north of 105`,[[746.7,-187.4,751.3,-182.1]],{wall:[`brick`,`brownRed`],trim:`limestone`,upper:null}),tg(`w54789333`,`105 S Main St`,[[757.2,-182.3,761.3,-177.6],[759.9,-176.4,764.8,-170.8]],{filled:[`units`,`roof`],wall:[`siding`,`white`],trim:`white`,ground:3,top:null,upper:null,cornice:`none`,roof:{top:3.2,colour:`grey`,layer:`shingle`,gables:[{ridge:`along`,s:[0,13.7],o:[0,-9],from:3.2,eave:5.6,peak:8,windows:[1.7,4.4]},{ridge:`across`,s:[6.2,13.7],o:[1.84,-4.5],from:3.2,eave:5.6,peak:7.9,windows:[8.6,11.4]}]},porch:{out:.9,colour:`grey`,rail:`frame`,posts:[0,.18,.36,.64,.82,1]},units:[H(.36,`arches`,null,ug),H(.28,`porch`,0),H(.36,`arches`,null,ug)]}),B(`w54789337`,`109 S Main St`,[[769.2,-159.9,774.3,-154.1]],{from:`record`,wall:[`siding`,`white`],trim:`white`,cornice:`none`,upper:[{type:`sash`,floor:3.3,from:3.4,bay:1.7,wide:.9,count:3,at:.5,rows:1}]}),tg(`w54789331`,`117 S Main St`,[[785.1,-143.3,789.9,-137.6],[790.4,-135,793.9,-130.8],[795.1,-131.8,799.6,-126.7]],{wall:[`brick`,`brownRed`],trim:`white`,ground:4.2,top:null,upper:null,cornice:`none`,pediment:{span:[.378,1],from:6.3,peak:10.6,colour:`white`,rake:`awnGreen`,pilasters:[.39,.64,.985],vents:!0},roof:{top:6.3,colour:`awnGreen`,layer:`metal`,low:[{s:[-1,9.75],top:3.6}],gables:[{ridge:`across`,s:[9.8,22],o:[-.45,-17.7],from:3.6,eave:6.3,peak:10.6}]},units:[H(.376,`arches`,null,{flat:!0,count:1,wide:.55,sill:1.1,head:2.5,bars:!0,awning:{kind:`pent`,colour:`awnGreen`,stripe:null}}),H(.279,`wall`,null),H(.345,`wall`,0,{wide:1.5,high:3.3,casing:`frame`,plaque:`limestone`})]}),B(`w1319010822`,`104 Jackson St`,[[718.7,-309.3,706,-297.6]]),B(`w54789289`,`105 Roanoke St`,[[755.6,-239.8,764.8,-247.7]]),B(`w1454076408`,`116 N Main St`,[[719.2,-243.6,707,-233.5]])],W=(e,t,n,r={})=>({w:e,shop:t,door:n,transom:`bar`,bulkhead:null,band:null,awning:null,...r}),fg=(e,t=null)=>({kind:`flat`,colour:e,stripe:t}),pg=e=>({kind:`dome`,colour:e,stripe:null}),mg=(e,t,n,r,i,a,o,s={})=>({type:e,floor:t,from:n,bay:a,wide:o,count:i,at:r,rows:1,...s}),hg={wall:[`plaster`,`white`]},gg=e=>mg(`dark`,3.4,3.85,e,2,.72,.64),_g={transom:`grid`,bulkhead:`darkWood`},e_=[{id:`w1451486546`,at:`239 N Main`,walls:[[612.8,-318.8,604.5,-328.7]],from:`photo`,filled:[],wall:[`brick`,`darkRed`],trim:`white`,ground:3.6,top:8.5,upper:[.13,.38,.62,.87].map(gg),piers:[],cornice:`deep`,units:[W(.5,`panes`,-1,{..._g,awning:fg(`awnYellow`)}),W(.5,`recess`,0,{..._g,awning:fg(`awnYellow`)})],extras:[]},{id:`w1451486552`,at:`235 N Main`,walls:[[619.3,-311,612.8,-318.8]],from:`photo`,filled:[],wall:[`brick`,`darkRed`],trim:`white`,ground:3.6,top:8.5,upper:[.3,.73].map(gg),piers:[],cornice:`deep`,units:[W(.15,`wall`,0),W(.85,`recess`,0,_g)],extras:[]},{id:`w1451486553`,at:`221 N Main`,walls:[[625.6,-303.2,619.1,-310.9]],from:`photo`,filled:[],wall:[`brick`,`brownRed`],trim:`brownRed`,ground:3.6,top:8,upper:[mg(`dark`,3.4,3.4,.18,1,1.1,.85),mg(`dark`,3.4,3.4,.43,1,1.1,.85),mg(`dark`,3.4,3.4,.73,2,.95,.9)],piers:[],cornice:`band`,units:[W(.47,`panes`,-1,{bulkhead:`brownRed`,awning:fg(`awnBurgundy`)}),W(.36,`panes`,1,{bulkhead:`brownRed`,band:`board`}),W(.17,`wall`,0)],extras:[]},{id:`w32935293`,at:`215 N Main`,walls:[[632.9,-292.5,627.4,-298.8]],from:`part`,filled:[`units`],wall:[`brick`,`orangeBrick`],trim:`brownRed`,ground:3.5,top:8,upper:[mg(`dark`,3.3,3.65,.5,4,.8,.74)],piers:[],cornice:`band`,units:[W(.62,`panes`,null,{bulkhead:`brownRed`}),W(.38,`wall`,0)],extras:[]},{id:`w1451486554`,at:`207 N Main`,walls:[[644,-282.2,634.2,-293.6]],from:`photo`,filled:[],wall:[`brick`,`buff`],trim:`brownRed`,ground:3.4,top:9,upper:[mg(`dark`,3.3,3.4,.52,5,2.4,.9,{awning:{kind:`dome`,colour:`awnRed`}})],piers:[],cornice:`bracket`,units:[W(.5,`recess`,0,{bulkhead:`greyStone`,awning:fg(`awnRed`,`awnOrange`)}),W(.5,`recess`,-1,{bulkhead:`greyStone`,awning:fg(`awnRed`,`awnOrange`)})],extras:[]},{id:`w32935299`,at:`205 N Main`,walls:[[647.4,-277.7,644,-281.5]],from:`photo`,filled:[],wall:[`stone`,`greyStone`],trim:`limestone`,ground:2.9,top:6,upper:[mg(`hall`,2.2,2.6,.5,3,.85,.72)],piers:[],cornice:`band`,units:[W(1,`panes`,0,{bulkhead:`grey`})],extras:[]},{id:`w1451486555`,at:`201 N Main`,walls:[[653.9,-270.5,647.4,-277.7]],from:`photo`,filled:[],wall:[`brick`,`red`],trim:`maroon`,ground:3.8,top:10,upper:[mg(`dark`,3.2,4,.52,3,2.6,.95,{awning:{kind:`flat`,colour:`awnBurgundy`}})],piers:[],cornice:`bracket`,units:[W(.8,`recess`,-1,{bulkhead:`brownRed`,awning:{kind:`wrap`,colour:`awnBurgundy`,stripe:null,side:-1,reach:2.5}}),W(.2,`wall`,0,{awning:pg(`awnBurgundy`)})],extras:[]},{id:`w32935315`,at:`125 N Main`,walls:[[687.2,-232,662.7,-259.8]],from:`photo`,filled:[],wall:[`brick`,`tan`],trim:`limestone`,ground:3.6,top:6.6,upper:[{type:`sash`,floor:1,from:40,bay:2.45,wide:.1,count:15,at:.5,rows:1}],piers:Array.from({length:14},(e,t)=>t+1),pierTrim:!0,cornice:`band`,units:[W(.21,`recess`,0,{bulkhead:`tan`,awning:fg(`awnRed`)}),W(.21,`recess`,1,{bulkhead:`tan`,awning:fg(`awnRed`)}),W(.2,`recess`,0,{bulkhead:`tan`,awning:fg(`awnRed`)}),W(.19,`recess`,-1,{bulkhead:`tan`,awning:fg(`awnRed`)}),W(.19,`recess`,0,{bulkhead:`tan`,awning:fg(`awnRed`)})],extras:[]},{id:`w32935316`,at:`119 N Main`,walls:[[695.1,-224,689.9,-229.9]],from:`photo`,filled:[],wall:[`siding`,`paleGrey`],trim:`greyStone`,ground:3.6,top:12.4,upper:[{type:`sash`,floor:3.3,from:3.9,bay:1.2,wide:.7,count:1,at:.68,rows:null}],piers:[],cornice:`none`,units:[W(.1,`wall`,null,{wall:[`concrete`,`greyStone`]}),W(.9,`recess`,0)],extras:[]},{id:`w1451287488`,at:`117 N Main`,walls:[[698.6,-219.9,695.1,-224]],from:`photo`,filled:[],wall:[`plaster`,`cream`],trim:`brownRed`,ground:5.4,top:5.9,upper:null,piers:[],cornice:`none`,units:[W(.07,`wall`,null,{wall:[`plaster`,`brownRed`]}),W(.86,`mansard`,0,{transom:`grid`,bulkhead:`brownRed`}),W(.07,`wall`,null,{wall:[`plaster`,`brownRed`]})],extras:[]},{id:`w1451287487`,at:`111 N Main`,walls:[[705.6,-211.9,698.6,-219.9]],from:`photo`,filled:[],wall:[`siding`,`white`],trim:`greyGreen`,ground:3.7,top:10,upper:[mg(`sash`,4.6,3.6,.5,3,2.7,.8),mg(`sash`,1.3,7.9,.5,3,2.7,.6)],piers:[],cornice:`bracket`,units:[W(.22,`recess`,0,{awning:pg(`awnGreen`)}),W(.74,`panes`,0,{transom:`grid`,bulkhead:`teal`,band:`cream`,wall:[`plaster`,`teal`]}),W(.04,`wall`,null,{wall:[`plaster`,`greenTrim`]})],extras:[]},{id:`w1451287485`,at:`109 N Main`,walls:[[710.1,-206.8,705.6,-211.9]],from:`photo`,filled:[],wall:[`brick`,`brownRed`],trim:`brownRed`,ground:3.8,top:5.9,upper:null,piers:[],cornice:`deep`,units:[W(1,`recess`,0,{bulkhead:`darkWood`,awning:fg(`awnBlue`)})],extras:[]},{id:`w1451287484`,at:`101 N Main`,walls:[[718.8,-196.8,710.1,-206.8]],from:`photo`,filled:[],wall:[`brick`,`red`],trim:`grey`,ground:4.1,top:9.4,upper:[mg(`sash`,3.7,4.2,.52,5,2.45,1)],piers:[],cornice:`pent`,units:[W(.035,`wall`,null,hg),W(.15,`recess`,0),W(.035,`wall`,null,hg),W(.4,`recess`,0,{bulkhead:`brownRed`}),W(.38,`panes`,0,{bulkhead:`greyStone`,awning:fg(`awnOrange`)})],extras:[]},{id:`w33533414`,at:`100 S Main`,walls:[[748,-155.6,727,-179.6]],from:`part`,filled:[`upper`,`units`,`cornice`],wall:null,trim:`limestone`,ground:3.6,top:null,upper:null,piers:[],cornice:`band`,units:[W(.4,`panes`,null,{awning:fg(`limestone`)}),W(.2,`recess`,0,{awning:fg(`limestone`)}),W(.4,`panes`,null,{awning:fg(`limestone`)})],extras:[]},B(`w32935310`,`Jackson St, round the corner from 201 N Main`,[[613.2,-243.9,616.6,-247.6],[620.2,-244.2,624.6,-249]],{ground:3}),B(`w32935306`,`Jackson St, 130`,[[579.4,-254.2,583.5,-257.7],[585.1,-255.9,589.6,-259.9],[587.9,-261.9,594.8,-268]]),B(`w1451287486`,`Roanoke St, 106`,[[695.2,-176.3,700.7,-181.1]]),B(`w1451287489`,`Roanoke St, 108`,[[687.9,-170,695.2,-176.3]])],t_=[..._h,...dg,...e_],n_=()=>({value:new i}),G={...ct,uSunDir:{value:new i(0,1,0)},uBounce:n_(),uSunCol:n_(),uSkyAmb:n_(),uGroundAmb:n_(),uZenith:n_(),uHazeCol:n_(),uHazeSun:n_(),uSunGlow:n_(),uHaze:{value:new ar},uExposure:{value:1},uSaturation:{value:1},uNoise:{value:null},uShadowMap:{value:null},uShadowMat:{value:new u},uShadowInfo:n_(),uShadowAt:n_()};function r_(e=256){let t=new Uint8Array(e*e*4).fill(255);for(let n=0;n<3;n++){let r=new Float32Array(e*e),i=.5;for(let t=8;t<=e/2;t*=2,i*=.62){let a=new Float32Array(t*t),o=n*1e3+t;for(let e=0;e<a.length;e++)o=(o*16807+12345)%0x7fffffff,a[e]=o/0x7fffffff;let s=(e,n)=>a[n%t*t+e%t];for(let n=0;n<e;n++)for(let a=0;a<e;a++){let o=a/e*t,c=n/e*t,l=o|0,u=c|0,d=(o-l)*(o-l)*(3-2*(o-l)),f=(c-u)*(c-u)*(3-2*(c-u));r[n*e+a]+=i*((s(l,u)*(1-d)+s(l+1,u)*d)*(1-f)+(s(l,u+1)*(1-d)+s(l+1,u+1)*d)*f-.5)}}for(let i=0;i<e*e;i++)t[4*i+n]=Math.max(0,Math.min(255,128+r[i]*260))}let n=new an(t,e,e);return n.wrapS=n.wrapT=T,n.magFilter=o,n.minFilter=_n,n.generateMipmaps=!0,n.needsUpdate=!0,n}function i_(e){let t=e.realLight,n=re.degToRad(t.sunElevation),r=re.degToRad(t.sunAzimuth);G.uSunDir.value.set(Math.sin(r)*Math.cos(n),Math.sin(n),-Math.cos(r)*Math.cos(n)),G.uSunCol.value.set(...t.sun),G.uSkyAmb.value.set(...t.skyAmbient),G.uGroundAmb.value.set(...t.groundAmbient),G.uBounce.value.set(...t.bounce),G.uZenith.value.set(...t.zenith),G.uHazeCol.value.set(...t.haze),G.uHazeSun.value.set(...t.hazeSun),G.uSunGlow.value.set(...t.sunGlow),G.uHaze.value.set(t.hazeDensity,t.hazeStart),G.uExposure.value=t.exposure,G.uSaturation.value=t.saturation,G.uNoise.value||=r_()}var a_=`
precision highp sampler2DShadow;
uniform vec3 uSunDir, uBounce, uSunCol, uSkyAmb, uGroundAmb, uZenith, uHazeCol, uHazeSun, uSunGlow;
uniform vec2 uHaze;                    // density per metre, and where the haze starts
uniform float uExposure, uSaturation;
uniform sampler2D uNoise;
uniform sampler2DShadow uShadowMap;
uniform mat4 uShadowMat;               // world to the sun's picture, each of x, y and depth from 0 to 1
uniform vec3 uShadowInfo;              // metres a texel, 1 / texels, and 1 once there is a picture
uniform vec3 uShadowAt;                // the player in that picture, and how far from there the shadows end, as out_ has it

// 1 lit, 0 in cast shadow. The point is moved off its surface by one and a half texels, or it would shade itself.
// The taps always run and no branch goes round them: the Direct3D compiler behind Chrome on Windows can take minutes
// over a shader that branches around its fetches.
float rlShadow(vec3 wp, vec3 n) {
  vec3 c = (uShadowMat * vec4(wp + n * (1.5 * uShadowInfo.x), 1.0)).xyz;
  // of 800 m: 3 cm and a texel. A filter this wide reaches onto the step or paving in front of a sunlit face, which
  // stands nearer the sun; much more shows as a lit strip at the foot of a wall
  float z = c.z - 0.00004 - uShadowInfo.x * 0.00125;
  float t = uShadowInfo.y;
  // four taps placed and weighted by where the point falls between texels, so that together they are one smooth filter
  // three texels wide: fixed offsets would let the stair of the texels show along a long edge
  vec2 p = c.xy / t, base = floor(p + 0.5), f = p + 0.5 - base;
  vec2 w0 = 3.0 - 2.0 * f, w1 = 1.0 + 2.0 * f;
  vec2 a = (base - 0.5 + (2.0 - f) / w0 - 1.0) * t, b = (base - 0.5 + f / w1 + 1.0) * t;
  float s = (w0.x * w0.y * texture(uShadowMap, vec3(a, z)) + w1.x * w0.y * texture(uShadowMap, vec3(b.x, a.y, z))
    + w0.x * w1.y * texture(uShadowMap, vec3(a.x, b.y, z)) + w1.x * w1.y * texture(uShadowMap, vec3(b, z))) / 16.0;
  // faded out round the player, so that it has no edge to see, and short of the box's edge: the box moves in steps, and
  // a fade that moved with it would bring shadows in all at once at each one
  float out_ = max(smoothstep(0.8 * uShadowAt.z, uShadowAt.z, 2.0 * max(abs(c.x - uShadowAt.x), abs(c.y - uShadowAt.y))), step(1.0, c.z));
  return mix(1.0, s, uShadowInfo.z * (1.0 - out_));
}

// Light from all round: the sky above, the ground below, what the sunlit ground and walls opposite the sun give back to
// faces turned away from it, and a little warm bounce on walls.
vec3 rlAmbient(vec3 n) {
  vec3 a = mix(uGroundAmb, uSkyAmb, n.y * 0.5 + 0.5);
  a += uGroundAmb * 0.55 * max(0.0, -dot(n.xz, uSunDir.xz));
  return a + uBounce * (1.0 - abs(n.y));
}

// Linear light, before haze and tone. sh is rlShadow's answer; ao darkens the ambient light only.
vec3 rlLit(vec3 albedo, vec3 n, float ao, float sh) {
  return albedo * (uSunCol * (max(dot(n, uSunDir), 0.0) * sh) + rlAmbient(n) * ao);
}

// The colour of the haze in a direction: warmer and paler toward the sun.
vec3 rlHaze(vec3 dir) {
  vec2 d = normalize(dir.xz + 1e-5), s = normalize(uSunDir.xz + 1e-5);
  return mix(uHazeCol, uHazeSun, pow(max(dot(d, s), 0.0), 4.0));
}

// The sky without its clouds, and the glow round the sun. No fetch, so it is safe inside a branch.
vec3 rlSky(vec3 dir) {
  vec3 c = mix(rlHaze(dir), uZenith, pow(clamp(dir.y * 1.35, 0.0, 1.0), 0.55));
  float s = max(dot(normalize(dir), uSunDir), 0.0);
  return c + uSunGlow * ((0.28 * pow(s, 8.0) + 0.9 * pow(s, 200.0)) * smoothstep(0.0, 0.08, dir.y));
}

// Linear light to the colour shown (still linear: <colorspace_fragment> encodes it): exposure, a filmic curve that
// rolls off the highlights, and a little less saturation than the curve leaves.
vec3 rlTone(vec3 c) {
  c *= uExposure;
  c = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
  return mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation);
}

vec3 rlFinishCapped(vec3 c, vec3 wp, float maxHaze) {
  vec3 v = wp - cameraPosition;
  float d = length(v);
  float f = min(1.0 - exp(-uHaze.x * max(d - uHaze.y, 0.0)), maxHaze);
  return rlTone(mix(c, rlHaze(v / max(d, 1e-3)), f));
}
vec3 rlFinish(vec3 c, vec3 wp) { return rlFinishCapped(c, wp, 1.0); }

vec3 rlShade(vec3 albedo, vec3 n, vec3 wp, float ao) { return rlFinish(rlLit(albedo, n, ao, rlShadow(wp, n)), wp); }

// Half a step of noise on a colour already in the output space, so that soft gradients do not band.
vec3 rlDither(vec3 c) {
  return c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
}
`;function o_({uniforms:e,vertexShader:t,fragmentShader:n,defines:r,...i}){return new f({...i,defines:{...r},uniforms:{...G,...e},vertexShader:t,fragmentShader:`${a_}
${n}`})}var s_=`
varying vec3 vCol, vN, vWorld;
void main() {
  gl_FragColor = vec4(rlShade(vCol, normalize(vN), vWorld, 1.0), 1.0);
  
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`,c_=null;function l_(){return c_||=o_({vertexColors:!0,vertexShader:`
      varying vec3 vCol, vN, vWorld;
      #ifdef USE_INSTANCING_COLOR
      attribute float aTint;
      #endif
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
        m = m * instanceMatrix;
        #endif
        vCol = color;
        #ifdef USE_INSTANCING_COLOR
        vCol *= mix(vec3(1.0), instanceColor, aTint);
        #endif
        vec4 wp = m * vec4(position, 1.0); vWorld = wp.xyz;
        vN = normalize(mat3(m) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,fragmentShader:s_})}function u_(e,t,n){return o_({vertexColors:!0,uniforms:{uAng:e,uLift:t},vertexShader:n,fragmentShader:s_})}var K={grass:0,litter:1,asphalt:2,concrete:3,paver:4},d_=[`wood`,`pitch`,`lot`,`paving`,`water`,`road`,`walk`],f_=(e,t,n)=>Math.min(Math.max(e,t),n),p_=e=>Math.round((f_(e/4,-1,1)*.5+.5)*255),m_={round:0,pointed:1,conifer:2,bark:3},h_={smooth:{size:1024,half:48,step:5},detailed:{size:2048,half:64,step:8}},g_={smooth:[18,70],detailed:[30,90]},__=29e4,e1=[150,300],q=264,t1={wood:`wood`,pitch:`pitch`,parking:`lot`,paving:`paving`,water:`water`},n1={road:`road`,walk:`walk`,steps:`walk`,mall:`walk`,stream:`water`},r1=1.4,i1=.3,a1=.45,o1=1.2,s1=.25,c1=1.5,l1=(e,t,n)=>e.map((e,r)=>e/10+4+(r%2?n:t)*256);function u1(e){let t=1/0,n=1/0,r=-1/0,i=-1/0;for(let a of e)for(let e=0;e<a.length;e+=2)t=Math.min(t,a[e]),r=Math.max(r,a[e]),n=Math.min(n,a[e+1]),i=Math.max(i,a[e+1]);return{x0:t,z0:n,x1:r,z1:i}}function d1(e,t,n,r,i,a){let o=Math.max(0,Math.ceil(e-i-.5)),s=Math.min(q-1,Math.floor(n+i-.5)),c=Math.max(0,Math.ceil(t-i-.5)),l=Math.min(q-1,Math.floor(r+i-.5));for(let e=c;e<=l;e++)for(let t=o;t<=s;t++)a(e*q+t,t+.5,e+.5)}function f1(e,t,n,r,i,a){let o=n-e,s=r-t,c=o*o+s*s;d1(Math.min(e,n),Math.min(t,r),Math.max(e,n),Math.max(t,r),i,(n,r,l)=>{let u=c?Math.min(1,Math.max(0,((r-e)*o+(l-t)*s)/c)):0,d=r-e-u*o,f=l-t-u*s,p=Math.sqrt(d*d+f*f);p<i&&a(n,p)})}function p1(e,t,n,r=[]){let i=Math.max(0,Math.ceil(n.z0-.5)),a=Math.min(q-1,Math.floor(n.z1-.5));for(let n=i;n<=a;n++){let i=n+.5;r.length=0;for(let e of t)for(let t=0,n=e.length-2;t<e.length;n=t,t+=2)e[t+1]>i!=e[n+1]>i&&r.push((e[n]-e[t])*(i-e[t+1])/(e[n+1]-e[t+1])+e[t]);r.sort((e,t)=>e-t);for(let t=0;t+1<r.length;t+=2){let i=Math.min(q-1,Math.floor(r[t+1]-.5));for(let a=Math.max(0,Math.ceil(r[t]-.5));a<=i;a++)e[n*q+a]=1}}}var m1=(e,t,n,r)=>e.some(e=>{for(let i=0,a=e.length-2;i<e.length;a=i,i+=2){let o=e[i]-e[a],s=e[i+1]-e[a+1],c=o*o+s*s,l=c?Math.min(1,Math.max(0,((t-e[a])*o+(n-e[a+1])*s)/c)):0,u=t-e[a]-l*o,d=n-e[a+1]-l*s;if(u*u+d*d<=r*r)return!0}return!1});function h1(e,t){let n=new Uint8Array(q*q),r=new Float32Array(q*q).fill(4),i=[];for(let e of t)p1(n,e.rings,e.box);for(let e of t){let n=t.filter(t=>t!==e&&t.box.x0<=e.box.x1+i1&&t.box.x1>=e.box.x0-i1&&t.box.z0<=e.box.z1+i1&&t.box.z1>=e.box.z0-i1);for(let t of e.rings)for(let e=0,a=t.length-2;e<t.length;a=e,e+=2){let o=t[a],s=t[a+1],c=t[e]-o,l=t[e+1]-s,u=Math.max(1,Math.ceil(Math.hypot(c,l)));for(let e=0;e<u;e++){let t=o+c*e/u,a=s+l*e/u,d=o+c*(e+1)/u,f=s+l*(e+1)/u;if(Math.max(t,d)<-4||Math.min(t,d)>q+4||Math.max(a,f)<-4||Math.min(a,f)>q+4)continue;let p=(t+d)/2,m=(a+f)/2,h=n.filter(e=>p>=e.box.x0-i1&&p<=e.box.x1+i1&&m>=e.box.z0-i1&&m<=e.box.z1+i1);h.some(e=>dn(e.rings,p,m))||(h.some(e=>m1(e.rings,p,m,i1))?i.push(t,a,d,f):f1(t,a,d,f,4,(e,t)=>{t<r[e]&&(r[e]=t)}))}}}for(let e=0;e<i.length;e+=4)f1(i[e],i[e+1],i[e+2],i[e+3],i1,e=>{n[e]=1});for(let t=0;t<e.length;t++){let i=n[t]?r[t]:-r[t];i>e[t]&&(e[t]=i)}}function g1(t,n,r){let i=new Float32Array(q*q),a=new Uint8Array(q*q),o=[];for(let s of t){let t=s.tx-n,c=s.tz-r;for(let n of s.json.b||[]){let r=n.r.map(e=>l1(e,t,c)),s=u1(r);if(!(s.x1<-1.2||s.x0>q+o1||s.z1<-1.2||s.z0>q+o1)){p1(a,r,s);for(let e of r)for(let t=0,n=e.length-2;t<e.length;n=t,t+=2)f1(e[n],e[n+1],e[t],e[t+1],o1,(e,t)=>{i[e]=Math.max(i[e],a1*(1-t/o1))});for(let r of n.g||[]){let[n,i]=l1(r.a,t,c),[a,s]=l1(r.b,t,c);o.push({...e({ax:n,az:i,bx:a,bz:s}),half:r.w/2})}}}}for(let e=0;e<i.length;e++)a[e]&&(i[e]=a1);for(let{ax:e,az:t,bx:n,bz:r,half:a}of o){let o=Math.hypot(n-e,r-t)||1,s=(n-e)/o,c=(r-t)/o;d1(Math.min(e,n),Math.min(t,r),Math.max(e,n),Math.max(t,r),a,(n,r,l)=>{let u=(r-e)*s+(l-t)*c,d=(r-e)*c-(l-t)*s;u>=0&&u<=o&&Math.abs(d)<=a&&(i[n]=0)})}for(let e of t){let t=e.json.t||[],a=(e.tx-n)*256+4,o=(e.tz-r)*256+4;for(let e=0;e<t.length;e+=4){let n=t[e]/10+a,r=t[e+1]/10+o;f1(n,r,n,r,c1,(e,t)=>{i[e]=Math.max(i[e],s1*(1-t/c1))})}}return i}function _1(e,t,n,{plain:r=[]}={}){let i=e.filter(e=>Math.abs(e.tx-t)<=1&&Math.abs(e.tz-n)<=1),a=d_.map(()=>new Float32Array(q*q).fill(-4)),o=e=>a[d_.indexOf(e)],s=i.find(e=>e.tx===t&&e.tz===n),c={};for(let e of s?.json.a||[]){let t=t1[e.k];if(!t)continue;let n=e.r.map(e=>l1(e,0,0));(c[t]||=[]).push({rings:n,box:u1(n)})}for(let[e,t]of Object.entries(c))h1(o(e),t);for(let e of i)for(let r of[...e.json.p||[],...N(e.json.r,{cut:!0})]){let i=n1[r.k];if(!i)continue;let a=o(i),s=(i===`walk`?Math.max(r.w,r1):r.w)/2,c=l1(r.pts,e.tx-t,e.tz-n);for(let e=0;e+3<c.length;e+=2)f1(c[e],c[e+1],c[e+2],c[e+3],s+4,(e,t)=>{s-t>a[e]&&(a[e]=s-t)})}let l=g1(i,t,n),u=new Uint8Array(q*q*4),d=new Uint8Array(q*q*4);for(let e=0;e<q*q;e++){for(let t=0;t<4;t++)u[4*e+t]=p_(a[t][e]);for(let t=0;t<3;t++)d[4*e+t]=p_(a[4+t][e]);d[4*e+3]=Math.round(l[e]*255)}let f=t*256-4,p=n*256-4;for(let e of r){let t=e.map((e,t)=>e-(t%2?p:f)),n=u1([t]);d1(n.x0,n.z0,n.x1,n.z1,0,(e,n,r)=>{tt(t,n,r)&&(u.fill(0,4*e,4*e+4),d.fill(0,4*e,4*e+4))})}return{size:q,a:u,b:d}}var e0=[{name:`grass`,colour:`grass`,layer:K.grass,tile:[1.4,1.4],twice:1},{name:`wood`,colour:`litter`,layer:K.litter,tile:[2,2],twice:1},{name:`pitch`,colour:`pitch`,layer:K.grass,tile:[1.4,1.4],twice:1},{name:`lot`,colour:`asphalt`,layer:K.asphalt,tile:[2.5,2.5],twice:1},{name:`paving`,colour:`paver`,layer:K.paver,tile:[1.92,1.92],twice:0},{name:`water`,colour:`water`,layer:K.grass,tile:[1.4,1.4],twice:0},{name:`road`,colour:`asphalt`,layer:K.asphalt,tile:[2.5,2.5],twice:1,shade:.92},{name:`walk`,colour:`concrete`,layer:K.concrete,tile:[2.2,1.1],twice:0}],J=Object.fromEntries(e0.map((e,t)=>[e.name,t])),t0=(e,t)=>`${e}[${e0.length}](${e0.map(t).join(`, `)})`,n0=e=>e.toFixed(4),r0=`
uniform sampler2DArray uSheet;
uniform vec3 uDry, uLush;
const mat2 TURNED = mat2(0.1837, 0.1384, -0.1384, 0.1837); // 0.23 as large, turned 37 degrees

// The picture in a layer as a factor round 1 on a colour. Past a few hundred metres only the colour is left, which a
// picture that small would otherwise turn into a moire.
vec3 sheetAt(float layer, vec2 tile, float twice, vec2 w, vec2 gx, vec2 gy, float dist) {
  vec3 near = textureGrad(uSheet, vec3(w / tile, layer), gx / tile, gy / tile).rgb;
  vec3 wide = textureGrad(uSheet, vec3(TURNED * w / tile + 0.37, layer), TURNED * gx / tile, TURNED * gy / tile).rgb;
  vec3 t = mix(near, wide, twice * mix(0.35, 0.65, smoothstep(20.0, 80.0, dist))) * 2.0;
  return mix(t, vec3(1.0), smoothstep(150.0, 400.0, dist));
}

// Dry and lush patches: c is the lawn's colour with its pattern, green the colour's own green, tidy 1 on grass.
vec3 lawn(vec3 c, float green, float tidy, vec3 nA, vec3 nB, vec3 nC, float foot) {
  float light = c.g / max(green, 1e-3); // the pattern's own light and dark, kept under the other colours
  c = mix(c, uDry * light, smoothstep(0.08, 0.5, nB.r + 0.6 * nA.g + 0.35 * nC.g) * 0.7 * tidy);
  c = mix(c, uLush * light, smoothstep(0.05, 0.4, nB.b - 0.5 * nA.g + 0.3 * nC.b) * 0.75 * tidy);
  return c * (1.0 + 0.2 * (nA.r + nB.g) * tidy + 0.12 * nC.r * (1.0 - smoothstep(0.3, 1.2, foot)));
}
`,i0=`
varying vec3 vN, vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,a0=`
precision highp sampler2DArray;
uniform sampler2D uMapA, uMapB;
uniform vec2 uOrigin;                  // the tile's north-west corner
uniform vec3 uTint[${e0.length}], uMud;
varying vec3 vN, vWorld;
${r0}
const float LAYER_OF[${e0.length}] = ${t0(`float`,e=>n0(e.layer))};
const vec2 TILE_OF[${e0.length}] = ${t0(`vec2`,e=>`vec2(${e.tile.map(n0)})`)};
const float TWICE[${e0.length}] = ${t0(`float`,e=>n0(e.twice))};

vec3 pattern(int s, vec2 w, vec2 gx, vec2 gy, float dist) {
  return sheetAt(LAYER_OF[s], TILE_OF[s], TWICE[s], w, gx, gy, dist);
}

// How much of a pixel a surface covers: coverage() in layout.js. d is the distance inside it, w the width of the edge.
float cover(float byte01, float d, float w) {
  return step(1.5 / 255.0, byte01) * clamp(d / clamp(w, 0.02, 7.5) + 0.5, 0.0, 1.0);
}

// Keeps the two surfaces that show at this point, and how much of it the upper one covers.
void lay(int s, float c, inout int top, inout int under, inout float t) {
  if (c <= 0.0) return;
  if (t > 0.5) under = top;
  top = s;
  t = c;
}

// What is the surface's own: patches in the lawn, mown stripes, stains. nA, nB and nC are noise round 0 at three
// sizes, foot the metres a pixel spans.
vec3 worn(int s, vec3 c, vec2 w, vec3 nA, vec3 nB, vec3 nC, float foot) {
  float patches = nA.r + nB.g;
  if (s == ${J.grass} || s == ${J.pitch}) {
    c = lawn(c, uTint[s].g, s == ${J.grass} ? 1.0 : 0.3, nA, nB, nC, foot);
    // stripes 5 m wide, every other one mown the other way
    float stripe = clamp(sin(w.x * 0.6283) / max(foot * 0.6283, 0.08), -1.0, 1.0);
    c *= 1.0 + (s == ${J.pitch} ? 0.07 * stripe * (1.0 - smoothstep(1.5, 3.0, foot)) : 0.0);
  } else if (s == ${J.lot} || s == ${J.road}) {
    // older and newer asphalt, and the dark drips where cars stand
    c *= 1.0 + 0.16 * patches + 0.08 * nC.g;
    c *= 1.0 - (s == ${J.lot} ? 0.2 : 0.1) * smoothstep(0.22, 0.5, nC.r + 0.5 * nA.b);
  } else {
    c *= 1.0 + 0.11 * patches + 0.09 * nC.g;
  }
  return c;
}

void main() {
  vec3 n = normalize(vN);
  vec2 w = vWorld.xz, gx = dFdx(w), gy = dFdy(w), g = abs(gx) + abs(gy);
  vec3 eye = vWorld - cameraPosition;
  float dist = length(eye);
  vec2 uv = (w - uOrigin + ${n0(4)}) / ${n0(264)};
  vec2 ux = gx / ${n0(264)}, uy = gy / ${n0(264)};
  vec4 a = textureGrad(uMapA, uv, ux, uy), b = textureGrad(uMapB, uv, ux, uy);
  vec3 nA = texture(uNoise, w / 57.0).rgb - 0.5, nB = texture(uNoise, w.yx / 470.0 + 0.3).rgb - 0.5;
  vec3 nC = texture(uNoise, w / 11.0 + 0.61).rgb - 0.5;

  vec4 da = (a * 2.0 - 1.0) * ${n0(4)}, db = (b * 2.0 - 1.0) * ${n0(4)};
  // an edge is as wide as a pixel is across it: the change of the distance itself, so that the side of a walk seen along
  // its length stays sharp. The floor keeps the ridge along a thin walk, where the distance does not change, from
  // sparkling.
  float least = 0.2 * max(g.x, g.y);
  vec4 wa = max(fwidth(da), least), wb = max(fwidth(db), least);
  // the edge of a wood and a shore are ragged; everything built is not
  float wood = da.x + 3.0 * nC.b + 2.0 * nA.g, water = db.x + 0.9 * nC.r;

  int top = 0, under = 0;
  float t = 1.0;
  lay(${J.wood}, cover(a.r, wood, max(wa.x, 0.9)), top, under, t);
  lay(${J.pitch}, cover(a.g, da.y, wa.y), top, under, t);
  lay(${J.lot}, cover(a.b, da.z, wa.z), top, under, t);
  lay(${J.paving}, cover(a.a, da.w, wa.w), top, under, t);
  lay(${J.water}, cover(b.r, water, wb.x), top, under, t);
  lay(${J.road}, cover(b.g, db.y, wb.y), top, under, t);
  lay(${J.walk}, cover(b.b, db.z, wb.z), top, under, t);

  // both are always read, since no branch may go round a fetch
  vec3 high = worn(top, uTint[top] * pattern(top, w, gx, gy, dist), w, nA, nB, nC, max(g.x, g.y));
  vec3 low = worn(under, uTint[under] * pattern(under, w, gx, gy, dist), w, nA, nB, nC, max(g.x, g.y));

  // the rim of a walk is a shade darker, and so is the soil along anything built
  float close_ = 1.0 - smoothstep(0.04, 0.3, max(g.x, g.y));
  if (top == ${J.walk}) high *= 1.0 - 0.16 * (1.0 - smoothstep(0.04, 0.07, db.z)) * close_;
  float built = max(max(da.z, da.w), max(db.y, db.z));
  float soil = 1.0 - 0.3 * (1.0 - smoothstep(0.02, 0.2 + 0.1 * nC.g, -built));
  if (under == ${J.grass}) low *= soil;
  if (top == ${J.grass}) high *= soil;
  float bank = 1.0 - smoothstep(0.1, 1.5, -water);
  if (under == ${J.grass} || under == ${J.wood}) low = mix(low, uMud, bank * 0.8);
  if (top == ${J.grass} || top == ${J.wood}) high = mix(high, uMud, bank * 0.8);

  float ao = 1.0 - b.a;
  float sh = rlShadow(vWorld, n);
  // still water: its own colour from above, the sky's toward the horizon
  vec3 view = eye / dist, ripple = normalize(vec3(0.09 * nC.r, 1.0, 0.09 * nC.g));
  float fresnel = min(0.04 + 0.96 * pow(1.0 - clamp(-dot(view, ripple), 0.0, 1.0), 5.0), 0.6);
  vec3 mirror = mix(rlLit(uTint[${J.water}], n, ao, sh), rlSky(reflect(view, ripple)) * (0.55 + 0.25 * sh), fresnel);

  vec3 litHigh = top == ${J.water} ? mirror : rlLit(high, n, ao, sh);
  vec3 litLow = under == ${J.water} ? mirror : rlLit(low, n, ao, sh);
  gl_FragColor = vec4(rlFinish(mix(litLow, litHigh, t), vWorld), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;function o0(e,t){let n=new an(e,t,t);return n.magFilter=o,n.minFilter=_n,n.generateMipmaps=!0,n.anisotropy=4,n.needsUpdate=!0,tn(n)}var s0=1e4;function c0({near:e,plain:t,limitMs:n=s0,frame:r=e=>requestAnimationFrame(e),onError:i=()=>{},startWorker:a=()=>new Worker(new URL(new URL(`ground-worker-Ddz_w70v.js`,import.meta.url).href,``+import.meta.url),{type:`module`})}){let o=new Map,s=new Map,c=[],l=0,u=!1,d=!1,f=null,p=()=>{if(!o.size)for(let e of c.splice(0))e()},m=e=>{console.warn(`a tile's ground could not be drawn: ${e?.message??e}`),i(e)},h=a(),g=()=>{clearTimeout(f),f=o.size&&!u?setTimeout(()=>v(`no answer in ${n/1e3} s`),n):null},_=()=>{!d&&o.size&&(d=!0,r(()=>{d=!1;let e=o.entries().next().value;if(e){let[n,{tx:r,tz:i,tiles:a,done:s}]=e;o.delete(n);try{s(_1(a,r,i,{plain:t}))}catch(e){m(e)}}p(),_()}))},v=e=>{console.warn(`the ground is drawn without its Worker: ${e}`),u=!0,h.terminate(),g(),_()};return h.onmessage=({data:e})=>{if(u)return;let t=o.get(e.id)?.done;if(o.delete(e.id),e.error)m(Error(e.error));else try{t?.(e)}catch(e){m(e)}g(),p()},h.onerror=e=>{u||v(e.message||`its script did not load`)},h.postMessage({plain:t}),{ask(t,n,r){let i=++l,a=e(t,n);if(o.set(i,{tx:t,tz:n,tiles:a,done:r}),u)_();else{let e=a.filter(e=>!s.has(ce(e.tx,e.tz)));for(let t of e)s.set(ce(t.tx,t.tz),{tx:t.tx,tz:t.tz});h.postMessage({id:i,tx:t,tz:n,add:e}),f===null&&g()}return i},drop(e){o.delete(e),o.size||g(),p()},forget(e,t,n){let r=[];for(let[i,a]of s)Math.max(Math.abs(a.tx-e),Math.abs(a.tz-t))>n&&r.push(i);for(let e of r)s.delete(e);r.length&&!u&&h.postMessage({drop:r})},idle:()=>new Promise(e=>{c.push(e),p()})}}function l0({sheet:e,near:t,plain:n,upload:r=()=>{},onError:i}){let a=e0.map(e=>new P(I.ground[e.colour]).multiplyScalar(e.shade??1)),o={uSheet:{value:e},uTint:{value:a},uDry:{value:new P(I.ground.dryGrass)},uLush:{value:new P(I.ground.lushGrass)},uMud:{value:new P(I.ground.mud)}},s=o0(new Uint8Array(4),1),c=c0({near:t,plain:n,onError:i});return{name:`ground`,build:e=>{let t=new D,n=pt(e);if(!n)return t;let{tx:i,tz:a}=e,l=o_({uniforms:{...o,uMapA:{value:s},uMapB:{value:s},uOrigin:{value:new ar(...le(i,a))}},vertexShader:i0,fragmentShader:a0});return n.material.dispose(),n.material=l,t.userData.id=c.ask(i,a,({size:e,a:n,b:i})=>{t.userData.maps=[o0(n,e),o0(i,e)],t.userData.maps.forEach(r),[l.uniforms.uMapA.value,l.uniforms.uMapB.value]=t.userData.maps}),t},dispose:e=>{c.drop(e.userData.id);for(let t of e.userData.maps??[])t.dispose()},idle:c.idle,forget:c.forget}}var{ground:u0,roadParts:d0}=I,f0=[{name:`grass`,colour:u0.grass,layer:K.grass,tile:[1.4,1.4],twice:1},{name:`asphalt`,colour:u0.asphalt,layer:K.asphalt,tile:[2.5,2.5],twice:1,shade:.92},{name:`walk`,colour:u0.concrete,layer:K.concrete,tile:[2.2,1.1],twice:0},{name:`brick`,colour:u0.paver,layer:K.paver,tile:[1.92,1.92],twice:0},{name:`roadway`,colour:d0.concrete,layer:K.concrete,tile:[2.2,1.1],twice:0},{name:`kerb`,colour:d0.kerb,layer:K.concrete,tile:[2.2,1.1],twice:0},{name:`deck`,colour:d0.deck,layer:K.concrete,tile:[4.4,2.2],twice:0},{name:`gravel`,colour:d0.gravel,layer:K.asphalt,tile:[1.3,1.3],twice:1}],Y=Object.fromEntries(f0.map((e,t)=>[e.name,t])),p0={[st.ASPHALT]:Y.asphalt,[st.CONCRETE]:Y.walk,[st.BRICK]:Y.brick,[st.KERB]:Y.kerb,[st.VERGE]:Y.grass,[st.STRIP]:Y.grass,[st.DECK]:Y.deck,[st.PIER]:Y.deck,[st.GRAVEL]:Y.gravel},m0=e=>e.toFixed(4),h0=(e,t)=>`${e}[${f0.length}](${f0.map(t).join(`, `)})`,g0=Object.values(st).sort((e,t)=>e-t).map(e=>p0[e]),_0=`
attribute vec4 paint, info;
varying vec4 vPaint, vInfo;
varying vec3 vWorld, vView;
void main() {
  vPaint = paint; vInfo = info;
  vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz;
  vec4 view = viewMatrix * wp; vView = view.xyz;
  gl_Position = projectionMatrix * view;
}`,ev=`
precision highp sampler2DArray;
uniform vec3 uTint[${f0.length}], uMud, uWhite, uYellow;
varying vec4 vPaint, vInfo;
varying vec3 vWorld, vView;
${r0}
${un}
const float LAYER_OF[${f0.length}] = ${h0(`float`,e=>m0(e.layer))};
const vec2 TILE_OF[${f0.length}] = ${h0(`vec2`,e=>`vec2(${e.tile.map(m0)})`)};
const float TWICE[${f0.length}] = ${h0(`float`,e=>m0(e.twice))};
const int SURFACE_OF[${g0.length}] = int[${g0.length}](${g0.join(`, `)});

// a number from 0 to 1 of its own for each cell
float cellHash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

void main() {
  int role = int(vPaint.w + 0.5);
  float u = vPaint.x, s = vPaint.y, nom = vPaint.z;
  float fu = max(fwidth(u), 1e-4), fs = max(fwidth(s), 1e-4);
  // the face's own normal, from the camera's side of the numbers so that it is exact far from the origin
  vec3 dx = dFdx(vView), dy = dFdy(vView);
  vec3 face = normalize(cross(dx, dy));
  vec3 n = normalize((vec4(face, 0.0) * viewMatrix).xyz);
  // how far across a road's skirt this is, in metres: its width is not in the mesh, so it is read from how fast u runs
  vec3 run = dFdx(u) * cross(dy, face) + dFdy(u) * cross(face, dx);
  float across = nom < -9.0 ? -10.0 - nom : clamp(abs(dot(dx, cross(dy, face))) / max(length(run), 1e-12), 0.4, 4.0);

  // a level face takes its picture from above; a kerb face or a bridge's side from along it and up
  vec2 w = abs(n.y) > 0.5 ? vWorld.xz : vec2(u + s, vWorld.y);
  vec2 gx = dFdx(w), gy = dFdy(w), g = abs(gx) + abs(gy);
  float foot = max(g.x, g.y);
  float dist = length(vView);
  vec3 nA = texture(uNoise, w / 57.0).rgb - 0.5, nB = texture(uNoise, w.yx / 470.0 + 0.3).rgb - 0.5;
  vec3 nC = texture(uNoise, w / 11.0 + 0.61).rgb - 0.5;

  // ---- what lies here: \`low\`, and over it \`high\` on the share t of the pixel
  int low = SURFACE_OF[clamp(role, 0, ${g0.length-1})], high = ${Y.grass};
  float t = 0.0;
  if (role == ${st.CONCRETE} && nom >= -0.5) low = ${Y.roadway};
  bool carriageway = role < ${st.KERB} && nom > 0.0;
  bool skirt = role == ${st.VERGE};
  bool loose = skirt && (int(vInfo.x + 0.5) & ${b.GRAVEL}) != 0;
  float m = u * across, fm = fu * across;
  float kerb = kerbCover(vPaint);
  if (kerb > 0.0) { high = ${Y.kerb}; t = kerb; }
  else if (skirt && nom < -9.0) { high = ${Y.walk}; t = lipCover(vPaint); }
  else if (skirt) {
    // the asphalt breaks off raggedly into the soil; beside gravel, whose edge is soft already, there is only soil
    high = ${Y.asphalt};
    t = loose ? 0.0 : clamp((0.06 + 0.16 * max(0.0, nC.r + 0.25) - m) / max(fm, 0.02) + 0.5, 0.0, 1.0);
  } else if (role == ${st.GRAVEL} && nom > 0.0) {
    // and thin out into the grass at the sides
    high = ${Y.grass};
    t = smoothstep(nom - 0.55, nom, abs(u) + 0.5 * nC.g);
  } else if (carriageway) { high = ${Y.brick}; t = brickCover(vPaint, vInfo); }

  vec3 pLow = sheetAt(LAYER_OF[low], TILE_OF[low], TWICE[low], w, gx, gy, dist);
  vec3 pHigh = sheetAt(LAYER_OF[high], TILE_OF[high], TWICE[high], w, gx, gy, dist);
  vec3 a = uTint[low] * pLow, b = uTint[high] * pHigh;

  // ---- each surface's own wear
  float patches = nA.r + nB.g;
  float track = 0.0;
  if (low == ${Y.grass}) {
    a = lawn(a, uTint[low].g, 1.0, nA, nB, nC, foot);
    // bare soil at the edge of anything built
    if (skirt && !loose) a = mix(a, uMud * pLow, (1.0 - smoothstep(0.1, 0.4 + 0.25 * nC.g, m)) * (nom < -9.0 ? 0.45 : 0.75));
  } else if (low == ${Y.asphalt}) {
    a *= 1.0 + 0.16 * patches + 0.08 * nC.g;
    a *= 1.0 - 0.1 * smoothstep(0.22, 0.5, nC.r + 0.5 * nA.b);
  } else if (low != ${Y.gravel}) {
    a *= 1.0 + 0.11 * patches + 0.09 * nC.g;
  }
  // darker and paler runs of stone
  float stones = 1.0 + 0.2 * patches + 0.22 * nC.g + 0.18 * (texture(uNoise, w / 2.3).r - 0.5) * (1.0 - smoothstep(0.1, 0.8, foot));
  if (low == ${Y.gravel}) a *= stones;
  if (high == ${Y.gravel}) b *= stones;
  if (high == ${Y.grass}) b = lawn(b, uTint[high].g, 1.0, nA, nB, nC, foot);

#ifdef DETAIL
  if (carriageway) {
    int lanes = int(vInfo.y + 0.5), count = max(lanes / 8 + lanes - 8 * (lanes / 8), 1);
    float lane = 2.0 * nom / float(count);
    // where the wheels run the surface is polished paler, and between them oil darkens it
    float q = mod(u + nom, lane) - 0.5 * lane;
    float inLanes = (1.0 - smoothstep(nom - 0.1, nom + 0.1, abs(u))) * (1.0 - smoothstep(0.15, 0.6, fu));
    track = (1.0 - smoothstep(0.1, 0.5, abs(abs(q) - 0.85))) * inLanes;
    float drip = (1.0 - smoothstep(0.1, 0.55, abs(q))) * inLanes;
    // concrete shows both far less than asphalt
    // the wear fades out towards a junction, whose own surface has none
    float rolled = 1.0 - clamp((vPaint.w - float(role)) / 0.4, 0.0, 1.0);
    a *= 1.0 + (0.13 * track - 0.09 * drip) * rolled * (0.8 + 1.2 * nA.g) * (low == ${Y.roadway} ? 0.4 : 1.0);
    track *= rolled;
    // the outer edge gathers grit and is not rolled by anyone; where a road joins it is rolled
    int bits = int(vInfo.x + 0.5);
    float gritty = (bits & (u < 0.0 ? ${sn[0]} : ${sn[1]})) != 0 ? 0.0 : rolled;
    float edge = smoothstep(nom - 0.6, nom - 0.1, abs(u)) * (1.0 - smoothstep(nom + 0.1, nom + 0.7, abs(u)));
    a *= 1.0 - 0.14 * edge * gritty * clamp(1.0 + 2.0 * nC.r, 0.3, 1.6);
    if (low == ${Y.asphalt}) {
      // here and there older or newer asphalt, a little paler or darker, its edge soft and ragged
      vec2 q = w / 9.0 + 0.27;
      float tone = texture(uNoise, q).b + 0.5 * texture(uNoise, q * 3.7).r - 0.75;
      a *= 1.0 + rolled * (0.07 * smoothstep(0.08, 0.28, tone) - 0.07 * smoothstep(0.08, 0.28, -tone));
    }
  }
#endif

  // joints: across a concrete walk, along the back of its kerb, and in a concrete carriageway
  float joint = 0.0;
  if (low == ${Y.walk}) {
    joint = runs(s, 1.5, 0.016, fs);
    if (nom < -1.5) joint = max(joint, stripe(u, ${m0(A.top)}, 0.014, fu));
    if (nom < -1.5 && u > 2.4) joint = max(joint, runs(u, 1.5, 0.016, fu));
#ifdef DETAIL
    a *= 1.0 + 0.11 * (cellHash(vec2(floor(s / 1.5), floor(nom + 0.5))) - 0.5) * (1.0 - smoothstep(0.3, 1.0, fs));
#endif
  } else if (low == ${Y.roadway}) {
    joint = max(runs(s, 4.5, 0.025, fs), nom > 0.0 ? stripe(u, 0.0, 0.02, fu) : 0.0);
#ifdef DETAIL
    a *= 1.0 + 0.1 * (cellHash(vec2(floor(s / 4.5), step(0.0, u))) - 0.5) * (1.0 - smoothstep(1.0, 3.0, fs));
#endif
  } else if (low == ${Y.deck}) {
    joint = runs(u + s, 3.0, 0.02, fwidth(u + s) + 1e-4);
  }
  a *= 1.0 - 0.34 * joint;
  if (role == ${st.KERB}) a *= 0.82;   // road dirt on the face
  if (high == ${Y.kerb}) {
    // cast stones, their front arris worn pale
    b *= 1.0 + 0.11 * patches - 0.3 * runs(s, 1.8, 0.016, fs) + 0.12 * band(u, -1.0, 0.035, fu);
#ifdef DETAIL
    b *= 1.0 + 0.1 * (cellHash(vec2(floor(s / 1.8), 3.0)) - 0.5) * (1.0 - smoothstep(0.4, 1.2, fs));
#endif
  }
  vec3 albedo = mix(a, b, t);

  // ---- paint, rubbed thin on the stones of the surface and where the wheels cross it
  if (carriageway) {
    vec2 cover = paintCover(vPaint, vInfo);
    float worn = 0.92 - 0.2 * smoothstep(1.0, 1.5, pLow.g) - 0.25 * smoothstep(-0.05, 0.35, nC.b + 0.6 * nA.r) - 0.2 * track;
    albedo = mix(albedo, uWhite * (1.0 + 0.3 * (pLow.g - 1.0)), cover.x * worn);
    albedo = mix(albedo, uYellow * (1.0 + 0.3 * (pLow.g - 1.0)), min(cover.y, 1.0) * worn);
  }

  // a skirt's foot takes the lawn's light, so that no line shows where it ends
  vec3 lit = skirt ? normalize(mix(n, vec3(0.0, 1.0, 0.0), u)) : n;
  gl_FragColor = vec4(rlShade(albedo, lit, vWorld, 1.0), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;function tv(e,t,n){let r=e=>new P(e);return o_({defines:n?{DETAIL:``}:{},uniforms:{uSheet:{value:e},uTint:{value:f0.map(e=>r(e.colour).multiplyScalar(e.shade??1))},uDry:{value:r(t.ground.dryGrass)},uLush:{value:r(t.ground.lushGrass)},uMud:{value:r(t.ground.mud)},uWhite:{value:r(t.roadParts.paint)},uYellow:{value:r(t.roadParts.paintYellow)}},vertexShader:_0,fragmentShader:ev})}var nv={plain:0,pane:1,wood:2,metal:3,ashlar:4,flag:5,polished:6,plant:7,lamp:8,glazing:9},rv=9.4,X=(e,t,n=1,r={})=>({layer:e,finish:nv[t],scale:n,course:0,length:0,datum:0,contrast:1,...r}),iv={hokie:X(0,`plain`,1.35),hokieWarm:X(0,`plain`,1.35),hokieSmall:X(0,`plain`),limestone:X(5,`ashlar`,.6,{course:.4,length:.9,datum:9.12}),carved:X(5,`plain`,.6),slate:X(8,`plain`,.7),flatRoof:X(9,`plain`),glass:X(4,`pane`),doorGlass:X(4,`pane`,0),wood:X(4,`wood`),bronze:X(4,`metal`),void:X(4,`plain`),concrete:X(5,`plain`),plinth:X(0,`plain`),plaster:X(4,`plain`,1,{classic:!0}),hokieDark:X(0,`plain`,1,{classic:!0}),lamp:X(4,`lamp`,1,{classic:!0}),pylon:X(5,`ashlar`,.5,{course:.53,length:1.2,datum:rv}),memorialCarved:X(5,`plain`,.5,{contrast:1.3}),memorialLimestone:X(5,`ashlar`,.6,{length:1.2,datum:rv}),granite:X(5,`plain`,.35),flag:X(5,`flag`),aggregate:X(9,`plain`,.6),memorialConcrete:X(5,`flag`),memorialRiser:X(5,`plain`),memorialRock:X(0,`plain`),memorialDark:X(0,`plain`,.9),polished:X(4,`polished`),vein:X(4,`polished`),memorialWood:X(4,`wood`),memorialBronze:X(4,`metal`),memorialGlass:X(4,`pane`,0),plant:X(9,`plant`,.5,{classic:!0}),soil:X(9,`plain`,.5,{classic:!0}),hokieBuff:X(0,`plain`,1.35),brick:X(1,`plain`),cream:X(5,`plain`),precast:X(5,`plain`),aluminium:X(6,`metal`),aisle:X(4,`plain`),steel:X(4,`metal`),darkSteel:X(4,`metal`),canopyRoof:X(4,`plain`),turf:X(9,`plant`),paint:X(4,`plain`),darkGlass:X(4,`plain`),glazing:X(4,`glazing`),gold:X(4,`plain`),skylight:X(4,`glazing`,1,{classic:!0}),column:X(4,`plain`),orangePanel:X(5,`ashlar`,.6,{course:.9,length:2.4}),soffitPanel:X(5,`ashlar`,.6,{length:1.6}),metalPanel:X(5,`ashlar`,.5,{course:.42,length:3.2}),buffBlock:X(5,`ashlar`,.6,{course:.3,length:.8}),redFin:X(4,`plain`),timber:X(4,`wood`),terracotta:X(1,`plain`),greyBand:X(4,`plain`),planting:X(4,`plain`),greyLouvre:X(4,`plain`),boxGlass:X(4,`glazing`),maroon:X(4,`plain`),tealMetal:X(8,`plain`,.45,{contrast:1.2}),clearGlass:X(4,`glazing`),greyPanel:X(5,`plain`),oldBrick:X(1,`plain`),greySlate:X(8,`plain`,.7),ownBrick:X(1,`plain`,1,{classic:!0}),fieldstone:X(0,`plain`,.8,{classic:!0}),siding:X(3,`plain`,1,{classic:!0}),shingles:X(7,`plain`,1,{classic:!0}),seamRoof:X(6,`plain`,1,{classic:!0})},av=10,ov=[[2.438,2.438],[1.8,.9],[.9,.9],[2.03,1.02],[2,1],[2.2,1.1],[4.5,4.5],[2.32,2.32],[3,3],[1.5,1.5]],sv=[3,4],cv=[[0,0],[.9,0],[.9,0],[.1275,0],[0,0],[0,0],[0,0],[.145,.07],[0,0],[0,0]],lv=[.18,.22,.2,.05,.05,.12,.05,.16,.18,.2];async function uv(e,t,n=av,r=d){let i=new Blob([await g(e,e.slice(e.lastIndexOf(`/`)+1),r)],{type:`image/webp`}),a=await createImageBitmap(i,{colorSpaceConversion:`none`,premultiplyAlpha:`none`}),s=a.width;if(a.height!==s*n)throw Error(`${e} is ${a.width} x ${a.height}`);let c=document.createElement(`canvas`);c.width=a.width,c.height=a.height;let l=c.getContext(`2d`,{willReadFrequently:!0});l.drawImage(a,0,0),a.close();let u=l.getImageData(0,0,c.width,c.height).data,f=new rt(new Uint8Array(u.buffer),s,s,n);return f.colorSpace=ee,f.wrapS=f.wrapT=T,f.magFilter=o,f.minFilter=_n,f.generateMipmaps=!0,f.anisotropy=t,f.needsUpdate=!0,c.width=c.height=0,tn(f)}var dv=`
attribute vec4 aFac;
attribute vec3 aMat;
varying vec3 vWorld, vN, vCol;
varying vec4 vFac;
flat varying vec3 vMat;
#ifndef SURFACE
attribute vec4 aStyle;
attribute vec4 aDoor;
attribute float aGround;       // the height of the ground under a wall's vertex
varying float vAbove;          // how far over that ground the point is
varying vec4 vStyle;
flat varying vec4 vDoor;
#endif
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz; vN = normalize(mat3(modelMatrix) * normal); vCol = color;
  vFac = aFac; vMat = aMat;
#ifndef SURFACE
  vStyle = aStyle; vDoor = aDoor; vAbove = wp.y - aGround;
#endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,fv=`
precision highp sampler2DArray;
${Object.entries(nv).map(([e,t])=>`#define F_${e.toUpperCase()} ${t}`).join(`
`)}
uniform sampler2DArray uMap;
uniform vec2 uTile[${av}], uRow[${av}];
uniform float uWander[${av}];
uniform vec3 uTrim, uBase, uGlass;
varying vec3 vWorld, vN, vCol;
varying vec4 vFac;
flat varying vec3 vMat;
#ifdef SURFACE
uniform vec3 uMuntin;
#else
varying vec4 vStyle;
varying float vAbove;
flat varying vec4 vDoor;
#endif

// how much of a pixel px wide lies on the positive side of an edge d away
float cov(float d, float px) { return clamp(d / px + 0.5, 0.0, 1.0); }
// a line of half width w, x from its middle: thinner than a pixel, it fades instead of flickering
float line(float x, float w, float px) { return cov(w - abs(x), px) * min(1.0, 2.0 * w / px); }
float box(vec2 p, vec2 h, float px) { return cov(h.x - abs(p.x), px) * cov(h.y - abs(p.y), px); }

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y);
}

// The slope of noise(), a cell to the unit.
vec2 noiseSlope(vec2 p) {
  vec2 i = floor(p), f = fract(p), t = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + 1.0);
  return 6.0 * f * (1.0 - f) * vec2(mix(b - a, d - c, t.y), mix(c - a, d - b, t.x));
}

// What a pane mirrors: the sky, and under a ragged horizon the dull tones of the trees and houses across the way.
vec3 mirrored(vec3 r, vec3 at) {
  vec3 sky = rlSky(r);
  float along = atan(r.x, r.z) * 7.0 + (at.x + at.z) * 0.12;
  float edge = 0.02 + 0.2 * noise(vec2(along * 1.3, 3.0));
  vec3 across = uBase * (0.22 + 1.1 * noise(vec2(along * 2.3, r.y * 16.0)));
  return mix(across, sky, smoothstep(edge - 0.02, edge + 0.02, r.y));
}

// roughly the value on the screen of a linear light, haze and tone curve included
vec3 shown(vec3 c) { return pow(rlFinish(c, vWorld), vec3(1.0 / 2.2)); }

void main() {
  vec3 n = normalize(vN);
  vec3 lies = n;                                               // the way the surface faces, which what is laid on it follows
#ifdef SURFACE
  int finish = int(vMat.y + 0.5);
  // a landmark's wall may be lit as though it faced another way; its aFac then holds 10 plus the true heading
  if (finish != F_FLAG && finish != F_PANE && vFac.y > 5.0) lies = vec3(cos(vFac.y - 10.0), 0.0, sin(vFac.y - 10.0));
#endif
  bool level = abs(lies.y) > 0.999;                            // a flat roof, a ceiling, the top of a step
  vec3 T = level ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-lies.z, 0.0, lies.x));
  vec3 Bi = cross(T, lies);                                    // up the wall or up the slope
  vec2 s = vec2(dot(vWorld, T), dot(vWorld, Bi));              // metres on the surface
  vec3 wx = dFdx(vWorld), wy = dFdy(vWorld);
  vec2 gx = vec2(dot(wx, T), dot(wx, Bi)), gy = vec2(dot(wy, T), dot(wy, Bi));
  float px = max(abs(gx.x) + abs(gy.x), abs(gx.y) + abs(gy.y)) + 1e-5;   // metres per pixel
  vec3 ray = normalize(vWorld - cameraPosition);
  float sh = rlShadow(vWorld, n);                              // once, and before any branch
#ifdef SURFACE
  // which way along T a pane's x runs; taken here, as a derivative inside a branch is not to be had
  float sx = dFdx(vFac.x) * gx.x + dFdy(vFac.x) * gy.x < 0.0 ? -1.0 : 1.0;
#endif

  int layer = int(vMat.x + 0.5);
#ifdef SURFACE
  float size = vMat.z > 0.0 ? vMat.z : 1.0;                    // the picture's scale
  float seed = 0.0;
#else
  int type = int(vMat.y + 0.5);
  float seed = vMat.z, kind = vFac.w;
  float u = vFac.x, v = vFac.y, top = abs(vFac.z);
  bool upright = kind > 0.5 && kind < 3.5;                     // a wall of the building itself, not a new shape
  bool glazed = upright && (kind < 1.5 || kind > 2.5) && type > 0;
  float size = 1.0;
#endif

  // ---- the surface: which material, where on it, what colour, which way it faces
  vec3 tint = vCol, nn = n;
  vec2 st = s;
  float ao = 1.0;
  float foot = 1.0;             // a wall sees less of the sky and ground where it meets the ground
  bool plain = true;            // the wall or roof itself, with its own grain, courses and seams
#ifndef SURFACE
  float found = 0.0;
  if (upright) {
    if (vFac.z > 0.0) ao *= mix(0.7, 1.0, smoothstep(0.0, 0.5, top - v));            // under the eave or coping
    // a wall sees less where it meets the ground, which on a slope is far below the floor
    if (kind < 2.5) foot = mix(0.65, 1.0, smoothstep(-0.1, 0.8, vAbove));
    if (kind < 2.5 && layer <= 2) {
      // stone and brick run down to the ground; only a thin course projects under the floor, lit on top, shading below
      found = cov(0.075 - abs(v + 0.075), px);
      tint = mix(tint, layer == 0 ? uTrim * 0.62 : tint * 0.68, found);
      if (found > 0.5) { layer = 5; plain = false; }
      ao *= 1.0 + 0.12 * line(v + 0.02, 0.02, px) - 0.3 * line(v + 0.18, 0.03, px);
    } else if (kind < 2.5) {
      found = cov(0.5 - v, px);
      tint = mix(tint, mix(uBase, uTrim, 0.15), found);
      if (found > 0.5) { layer = 5; plain = false; }
      // laid in blocks: it can stand metres tall on a slope, where one plain face reads as a grey slab
      float drop = (0.5 - v) / 0.2, course = floor(drop);
      float along = s.x / 0.4 + 0.5 * course;
      float joint = max(line((fract(drop + 0.5) - 0.5) * 0.2, 0.008, px), line((fract(along + 0.5) - 0.5) * 0.4, 0.008, px));
      float tone = hash(vec2(floor(along), course)) - 0.5;
      ao *= 1.0 + found * (0.14 * tone - 0.26 * joint) * (1.0 - smoothstep(0.05, 0.12, px));
      ao *= 1.0 - 0.25 * line(v - 0.47, 0.025, px);
    }
  }
  vec3 wallTint = tint;

  // ---- windows: rows as far apart as the floors, bays along the wall
  float on = 0.0, open = 0.0, glass = 0.0, frame = 0.0, casing = 0.0, fraction = 0.0, around = 0.0;
  vec3 frameTint = uTrim, rimTint = uTrim, pane = vec3(0.0);
  float share = 0.0;            // how much of a window its frame and bars take
  vec3 farRoom = vec3(0.0);     // what is behind the glass, on average
  if (glazed) {
    float fh = vStyle.x, bay = vStyle.z, span = vStyle.w;
    float fl = floor(v / fh), base = fl * fh;
    float sill = 0.28 * fh, tall = 0.52 * fh, wide = vStyle.y, rim = 0.07, depth = 0.1, sash = 0.06;
    vec2 panes = vec2(1.0, 2.0), bar = vec2(0.02, 0.03);
    if (type == 2) {
      sill = 0.22 * fh; tall = 0.62 * fh; rim = 0.16; depth = 0.24; sash = 0.05;
      panes = vec2(3.0, 5.0); bar = vec2(0.045, 0.014); frameTint = uTrim * 0.55;
    } else if (type == 3) {
      sill = 0.24 * fh; tall = 0.56 * fh; rim = 0.04; depth = 0.12; sash = 0.045;
      panes = vec2(2.0, 1.0); bar = vec2(0.025, 0.0); frameTint = uTrim * 0.06;
    } else if (type == 4 && fl < 0.5) {
      sill = 0.45; tall = min(2.7, fh - 0.4) - 0.45; wide = bay - 0.5; rim = 0.05; depth = 0.16; sash = 0.05;
      panes = vec2(max(1.0, floor(wide / 1.1 + 0.5)), 1.0); bar = vec2(0.03, 0.0); frameTint = uTrim * 0.05;
    } else if (type == 5) {
      fl = 0.0; base = 0.0; sill = 1.1; tall = min(3.6, top - 1.9); rim = 0.18; depth = 0.22; sash = 0.06;
      panes = vec2(2.0, 8.0); bar = vec2(0.03, 0.014); frameTint = uTrim * 0.3;
    }
    // under the cornice a window gets shorter, and one with too little left is not drawn at all
    float high = min(sill + tall, top - 0.6 - base) - sill;
    float middle = (floor(u / bay) + 0.5) * bay;
    bool row = fl >= 0.0 && high >= (type == 5 ? 1.0 : 0.6 * tall) && u > 0.0 && u < span && v < top - 0.5;
    // a window of any floor makes way for the door: its frame, sill or hood may not reach into it
    if (kind < 1.5 && vDoor.x > -9000.0 && abs(middle - vDoor.x) < vDoor.y + 0.5 * wide + rim + 0.15
      && base + sill - rim - 0.09 < vDoor.w && base + sill + high + rim + 0.12 > vDoor.z) row = false;
    if (row) {
      on = 1.0;
      vec2 half_ = 0.5 * vec2(wide, high);
      vec2 p = vec2(u - middle, v - base - sill - half_.y);
      open = cov(min(half_.x - abs(p.x), half_.y - abs(p.y)), px);

      // on the face of the wall: the surround, toothed for a stone hall, the sill under it and a hood over it
      float teeth = type == 2 ? 0.13 * step(0.5, fract((v - base) / 0.62)) : 0.0;
      float outer = cov(min(half_.x + rim + teeth - abs(p.x), half_.y + rim - abs(p.y)), px);
      float ledge = box(p + vec2(0.0, half_.y + rim + 0.035), vec2(half_.x + rim + 0.06, 0.055), px);   // overlaps the surround: no seam
      float hood = type == 2 || type == 5 ? box(p - vec2(0.0, half_.y + rim + 0.05), vec2(half_.x + rim + 0.1, 0.065), px) : 0.0;
      casing = max(max(outer - open, ledge), hood);
      ao *= 1.0 - 0.35 * box(p + vec2(0.0, half_.y + rim + 0.15), vec2(half_.x + rim + 0.04, 0.06), 2.0 * px);
      ao *= 1.0 - 0.3 * box(p - vec2(0.0, half_.y + rim - 0.03), vec2(half_.x + rim, 0.05), 2.0 * px) * (1.0 - open);

      int trimLayer = type == 2 || type == 5 ? 5 : 4;
      // limestone round a hall's windows, darker than the white paint round a house's
      rimTint = type == 3 || type == 4 && base < 0.5 ? frameTint : uTrim * (type == 2 ? 0.62 : type == 5 ? 0.82 : 1.0);
      if (casing > 0.5) {
        layer = trimLayer; tint = rimTint; plain = false;
        if (ledge > 0.5 || hood > 0.5) ao = 1.04;
      }

      // ---- into the opening: the glass stands back from the face, and the ray may meet the side of the reveal first
      vec3 rt = vec3(dot(ray, T), ray.y, max(-dot(ray, n), 0.04));
#ifdef DETAIL
      // far off, a reveal is thinner than a pixel and would only flicker
      depth *= 1.0 - smoothstep(0.05, 0.12, px);
      vec2 q = p + rt.xy / rt.z * depth;
#else
      vec2 q = p;
#endif
      float inside = min(half_.x - abs(q.x), half_.y - abs(q.y));
      float side = 1.0 - cov(inside, px);
      glass = open * (1.0 - side);
#ifdef DETAIL
      if (open > 0.5 && side > 0.01) {      // also where the pane only shares the pixel: no pale specks
        float tx = abs(rt.x) > 1e-4 ? (sign(rt.x) * half_.x - p.x) / rt.x : 1e9;
        float ty = abs(rt.y) > 1e-4 ? (sign(rt.y) * half_.y - p.y) / rt.y : 1e9;
        float t = max(min(tx, ty), 0.0), back = min(t * rt.z, depth);
        bool jamb = tx < ty;
        st = jamb ? vec2(s.x + back, s.y + rt.y * t) : vec2(s.x + rt.x * t, s.y + back);
        nn = jamb ? -T * sign(rt.x) : vec3(0.0, -sign(rt.y), 0.0);
        ao *= 0.92 - 0.4 * back / max(depth, 1e-4);
        // brick and stone turn into the opening; other walls are lined with trim
        if (vMat.x > 2.5) { layer = trimLayer; tint = rimTint; plain = false; }
        else { layer = int(vMat.x + 0.5); tint = vCol; }
      }
#endif

      // ---- the frame and the bars, as deep as the glass
      float edge = 1.0 - cov(inside - sash, px);
      vec2 cell = 2.0 * half_ / panes;
      vec2 near = (abs(fract((q + half_) / cell + 0.5) - 0.5)) * cell;   // to the nearest bar, up or across
      float bars = max(panes.x > 1.5 ? line(near.x, bar.x, px) : 0.0, panes.y > 1.5 ? line(near.y, bar.y, px) : 0.0);
      if (type == 4 && base < 0.5 && high > 1.6) bars = max(bars, line(q.y - half_.y + 0.5, 0.03, px));
      frame = max(edge, bars);

      // ---- behind the glass: a dim room, a blind or a curtain, and the sky mirrored on the pane
      // by where the window's middle is along the wall, so that every pixel of one window gets the same number
      vec2 id = vec2(floor(u / bay) + seed * 977.0, fl + floor((s.x - u + middle) / 97.0 + 0.5));
      float r1 = hash(id), r2 = hash(id + 17.3);
      bool shop = type == 4 && base < 0.5;
      vec3 room = uBase * (shop ? 0.25 : 0.03 + 0.06 * r2);
#ifdef DETAIL
      float floorAt = -(sill + half_.y), ceilingAt_ = floorAt + fh - 0.25;
      float tx2 = abs(rt.x) > 1e-4 ? (sign(rt.x) * 0.5 * bay - q.x) / rt.x : 1e9;
      float ty2 = abs(rt.y) > 1e-4 ? ((rt.y > 0.0 ? ceilingAt_ : floorAt) - q.y) / rt.y : 1e9;
      float tz = (shop ? 5.0 : 3.5) / rt.z;
      float t2 = max(min(min(tx2, ty2), tz), 0.0);
      room = ty2 <= t2 ? (rt.y < 0.0 ? uBase * 0.22 : uTrim * 0.07) : (tx2 <= t2 ? uBase * 0.05 : uBase * (0.035 + 0.11 * r2));
      if (shop) room = ty2 <= t2 ? room * 2.5 : uTrim * (tx2 <= t2 ? 0.14 : 0.06 + 0.42 * hash(id + floor((q.x + rt.x * t2) / 1.3)));
      room *= 1.0 - 0.6 * clamp(t2 * rt.z / (shop ? 8.0 : 3.5), 0.0, 1.0);
#endif
      if (!shop) room *= 1.8;    // the exposure that suits the sunlit walls would leave rooms black; shops are lit already
      // a blind, down or part of the way; with DETAIL, curtains drawn to the sides of some of the rest
      if (type != 5 && !shop) {
        float cloth = 0.0;
        vec3 clothTint = uTrim * (0.15 + 0.4 * hash(id + 41.0));
        if (r1 < 0.2 || r1 < 0.65 && r2 < 0.6) {
          float drop = r1 < 0.2 ? 0.8 + 0.2 * r2 : 0.15 + 0.7 * r2;
          cloth = cov(q.y - half_.y * (1.0 - 2.0 * drop), px);
          clothTint *= 1.0 - 0.14 * line(fract(q.y / 0.07) - 0.5, 0.15, px / 0.07);
        }
#ifdef DETAIL
        else if (r1 < 0.65) {
          float gather = half_.x * (0.35 + 0.4 * hash(id + 5.0)) + 0.12 * half_.x * q.y / half_.y;
          cloth = cov(abs(q.x) - gather, px);
          clothTint *= 0.85 + 0.15 * sin(q.x * 55.0) * clamp(1.0 - px * 25.0, 0.0, 1.0);
        }
#endif
        room = mix(room, clothTint * (type == 2 ? 0.55 : 1.0), cloth);
      }
      vec3 bent = normalize(n + T * (r2 - 0.5) * 0.035 + vec3(0.0, (r1 - 0.5) * 0.03, 0.0));   // no two panes quite level
      float fresnel = 0.08 + 0.9 * pow(clamp(1.0 - dot(-ray, bent), 0.0, 1.0), 4.0);
      pane = mix(room + uGlass * 0.012, mirrored(reflect(ray, bent), vWorld), fresnel);

      // the same window as one colour, for walls too far off to show it: the averages of the choices above
      vec2 clear = max(2.0 * half_ - 2.0 * sash, 0.0) / (2.0 * half_);
      vec2 barred = min((panes - 1.0) * 2.0 * bar / (2.0 * half_), 1.0);
      share = 1.0 - clear.x * clear.y * (1.0 - barred.x) * (1.0 - barred.y);
#ifdef DETAIL
      farRoom = shop ? uTrim * 0.13 : mix(uBase * 0.1, uTrim * (type == 2 ? 0.18 : 0.33), type == 5 ? 0.0 : 0.35);
#else
      farRoom = shop ? uBase * 0.25 : mix(uBase * 0.11, uTrim * (type == 2 ? 0.19 : 0.34), type == 5 ? 0.0 : 0.28);
#endif
    }
    // what the windows of this floor come to, for walls too far off to show each one
    float area = bay * (type == 5 ? top : fh);
    if (row) {
      fraction = min(wide * high / area, 0.85);
      around = max((wide + 2.0 * rim) * (high + 2.0 * rim) / area - fraction, 0.0);
    }
  }
#endif

  // ---- grain: slide the rows, then the one fetch
  vec2 tile = uTile[layer] * size;
  vec2 rows = uRow[layer] * vec2(size, 1.0);
  vec2 at = st + vec2(seed * 13.7, 0.0);
  if (rows.x > 0.0) at.x += hash(vec2(floor(-at.y / rows.x + rows.y), seed * 89.0)) * tile.x;
  vec2 flip = vec2(1.0, -1.0) / tile;                             // the sheet's rows run downwards
  vec2 uv = at * flip, turn = flip;
  if (layer == 0) {   // which piece of the stone picture lies here
    vec2 count = vec2(${sv[0]}.0, ${sv[1]}.0), size = tile / count;
    float down = -at.y / size.y, course = floor(down);
    float along = (at.x + hash(vec2(course, seed * 89.0)) * tile.x) / size.x;   // each course starts somewhere else
    vec2 id = vec2(floor(along) + seed * 311.0, course);
    vec2 piece = floor(vec2(hash(id), hash(id + 19.7)) * count);
    float x = fract(along);
    if (hash(id + 43.1) < 0.5) { x = 1.0 - x; turn.x = -turn.x; }
    uv = (piece + vec2(x, fract(down))) / count;
  }
  vec3 texel = textureGrad(uMap, vec3(uv, float(layer)), gx * turn, gy * turn).rgb;
  // the stone picture's dark and tan pieces are stronger than the walls': brought a little toward the others
  if (layer == 0) {
    texel += 0.5 * max(0.42 - texel, 0.0);
    texel = mix(vec3(dot(texel, vec3(0.2126, 0.7152, 0.0722))), texel, 0.65);
  }
  float mul = 1.0;
  if (plain) {
    float wander = uWander[layer];
    mul += wander * (noise(st * vec2(0.23, 0.31) + seed * 31.0) - 0.5);
    mul += wander * (noise(st * vec2(1.3, 1.9) + seed * 7.0) - 0.5) * clamp(1.0 - px * 3.0, 0.0, 1.0);
    if (layer == 3 && !level) {                                   // lap siding: each board shades the one below
      float f = fract(-at.y / rows.x);
      float lap = 1.0 - 0.42 * line((f - 0.07) * rows.x, 0.07 * rows.x, px) + 0.1 * (f - 0.5);
      // gone well before two boards share a pixel, or the shadow lines beat against the pixels in long waves
      mul *= mix(lap, 0.94, smoothstep(0.12, 0.35, px / rows.x));
    } else if (layer == 7 && !level) {                            // shingle courses, each tab its own tone
      float course = floor(-at.y / rows.x + rows.y), f = fract(-at.y / rows.x + rows.y);
      float fade = 1.0 - smoothstep(0.3, 0.8, px / rows.x);
      mul *= 1.0 - 0.4 * line((f - 0.5) * rows.x - 0.5 * rows.x + 0.012, 0.012, px) * fade;
      mul *= 1.0 + 0.22 * (hash(vec2(floor(at.x / 0.31 + 0.37 * course), course)) - 0.5) * fade;
    } else if (layer == 6 && !level) {                            // standing seams, over the ribs in the picture
      float x = (fract(at.x / 0.45) - 0.55) * 0.45;
      mul *= 1.0 + 0.45 * line(x + 0.018, 0.016, px) - 0.5 * line(x - 0.018, 0.02, px);
    }
  }
#ifdef SURFACE
  // ---- what each finish does to the grain, and the joints a surface draws itself
  if (finish == F_POLISHED || finish == F_GLAZING) mul = 1.0;
  if (finish == F_PLAIN && size < 0.4) {                        // granite, the finest: speckled
    mul += 0.3 * (noise(st * 28.0) - 0.5) * (1.0 - smoothstep(0.015, 0.035, px));
  } else if (finish == F_WOOD) {                                // the grain stands upright, in place of the wander
    float fine = (noise(st * vec2(32.0, 2.0)) - 0.5) * (1.0 - smoothstep(0.012, 0.035, px));
    mul = 1.0 + 0.36 * (0.6 * fine + 0.8 * (noise(st * vec2(8.0, 0.5) + 3.0) - 0.5));
  } else if (finish == F_PLANT) {
    mul *= 1.0 + 0.5 * (noise(st * 7.0) - 0.5) * (1.0 - smoothstep(0.04, 0.1, px)) + 0.35 * (noise(st * 2.1) - 0.5);
  } else if (finish == F_ASHLAR) {
    // courses counted up from the datum, of three heights in turn; along each, joints a block apart, each moved a little
    bool faint = size < 0.55;                                   // the pylons: fainter joints, blocks that differ more
    float course = vFac.z, long_ = vFac.w, joint = 0.0, row = 0.0;
    if (course > 0.0 && !level) {
      float up = (vWorld.y - vFac.x) / (3.0 * course), group = floor(up), y = (up - group) * 3.0;
      float k = y < 0.85 ? 0.0 : y < 2.02 ? 1.0 : 2.0;
      float from = k < 0.5 ? 0.0 : k < 1.5 ? 0.85 : 2.02, to = k < 0.5 ? 0.85 : k < 1.5 ? 2.02 : 3.0;
      row = 3.0 * group + k;
      joint = line(min(y - from, to - y) * course, 0.006, px);
    }
    float x = dot(vWorld.xz, T.xz) + hash(vec2(row, 7.0)) * long_;
    float i = floor(x / long_);
    i -= step(x, (i + 0.5 * (hash(vec2(i, row)) - 0.5)) * long_);
    i += step((i + 1.0 + 0.5 * (hash(vec2(i + 1.0, row)) - 0.5)) * long_, x);
    float left = (i + 0.5 * (hash(vec2(i, row)) - 0.5)) * long_;
    float right = (i + 1.0 + 0.5 * (hash(vec2(i + 1.0, row)) - 0.5)) * long_;
    joint = max(joint, line(min(x - left, right - x), 0.006, px));
    mul *= 1.0 - (faint ? 0.1 : 0.18) * joint;
    mul *= 1.0 + (faint ? 0.1 : 0.08) * (hash(vec2(i, row) + 31.0) - 0.5) * (1.0 - smoothstep(0.1, 0.3, px));
  } else if (finish == F_FLAG) {                                // a joint round each flag: aFac says where on it
    float edge = min(min(vFac.x, vFac.z - vFac.x), min(vFac.y, vFac.w - vFac.y));
    mul *= 1.0 - 0.18 * line(edge, 0.006, px);
  }
#endif
  vec3 albedo = tint * texel * 2.0 * mul;

  // ---- the rock face of the stone: the surface tipped by bumps a block high, gone before they could shimmer. Gently:
  // the bumps do not follow the blocks, and strong ones smear a wall the sun only grazes
  if (layer == 0) {
    vec2 cell = st / vec2(0.45, 0.27);
    vec2 slope = noiseSlope(cell) + 0.5 * noiseSlope(cell * 2.1 + 17.0);
    nn = normalize(nn - (T * slope.x + Bi * slope.y) * (0.07 * (1.0 - smoothstep(0.05, 0.12, px))));
  }

  // ---- light, then the window over it
  vec3 lit = rlLit(albedo, nn, foot, sh) * ao;
  vec3 col = lit;
  float farness = 0.0;          // how far the wall has gone over to its far colour, and that colour
  vec3 farShown = vec3(0.0);
#ifdef SURFACE
  float facing = clamp(dot(-ray, n), 0.0, 1.0);
  float grazing = pow(1.0 - facing, 4.0);
  if (finish == F_METAL) {
    col = 0.5 * lit + rlSky(reflect(ray, n)) * (0.04 + 0.2 * grazing);
  } else if (finish == F_POLISHED || finish == F_GLAZING) {
    // glazing is one sheet of dark glass, no bars, blind or room: it mirrors more than polished stone. One call to
    // mirrored() for both, as every other one adds a tenth of a second to the shader's compile
    float shine = finish == F_GLAZING ? 0.14 + 0.7 * grazing : 0.04 + 0.46 * grazing;
    col = mix(lit, mirrored(reflect(ray, n), vWorld), shine);
  } else if (finish == F_LAMP) {
    col = tint * 1.6;
  } else if (finish == F_PANE) {
    // ---- a pane, or a window of small panes: aFac is where on it, from its own corner, and its size
    vec2 sizes = vFac.zw, p = vFac.xy;
    vec3 rt = vec3(dot(ray, T) * sx, ray.y, max(-dot(ray, n), 0.04));
#ifdef DETAIL
    vec2 q = p + rt.xy / rt.z * (0.15 * (1.0 - smoothstep(0.05, 0.12, px)));   // the glass stands back
#else
    vec2 q = p;
#endif
    // not + 0.5: a width of 11.5 panes, which a model has, would round either way from one pixel to the next
    vec2 count = max(floor(sizes / vec2(0.2, 0.22) + 0.53), 1.0), cell = sizes / count;
    vec2 id = floor(clamp(q, vec2(0.0), sizes - 0.001) / cell);
    // the same for every pixel of one window: from where its middle and its foot are in the world
    float middle = floor(2.0 * (dot(vWorld.xz, T.xz) - sx * (p.x - 0.5 * sizes.x)) + 0.53);
    vec2 window_ = vec2(middle, floor(2.0 * (vWorld.y - p.y) + 0.53));
    float r1 = hash(window_), r2 = hash(window_ + 17.3);
    vec3 room = uBase * (0.05 + 0.08 * r2) + tint * 0.25;
    if (vMat.z > 0.0 && r1 < 0.2) {                             // a blind, part of the way down
      room = mix(room, uTrim * 0.25, cov(q.y - sizes.y * (0.25 + 0.5 * r2), px));
    }
    vec3 bent = normalize(n + T * (hash(id + window_) - 0.5) * 0.04 + vec3(0.0, (hash(id + window_ + 5.0) - 0.5) * 0.04, 0.0));
    float fresnel = 0.08 + 0.9 * pow(clamp(1.0 - dot(-ray, bent), 0.0, 1.0), 4.0);
    vec3 pane = mix(room, mirrored(reflect(ray, bent), vWorld), fresnel);
    pane *= 1.0 - 0.45 * cov(q.y - (sizes.y - 0.12), px);       // under the head of the opening
    // muntins between the small panes and a sash round all; too fine to see, they average into the pane
    vec2 near = abs(fract(q / cell + 0.5) - 0.5) * cell;
    float bars = max(line(near.x, 0.012, px), line(near.y, 0.012, px));
    vec2 clear = 1.0 - min(0.024 / cell, 1.0);
    bars = mix(bars, 1.0 - clear.x * clear.y, smoothstep(0.03, 0.05, px));
    float sash = 1.0 - cov(min(min(q.x, sizes.x - q.x), min(q.y, sizes.y - q.y)) - 0.04, px);
    // scale 0: dark bars and a dark reveal
    vec3 bar = vMat.z > 0.0 ? uMuntin : uMuntin * 0.2;
    col = mix(pane, rlLit(bar, n, 1.0, sh) * 0.9, max(bars, sash));
    // the side of the reveal, where the line of sight meets it before the glass
    float side = 1.0 - cov(min(min(q.x, sizes.x - q.x), min(q.y, sizes.y - q.y)), px);
#ifdef DETAIL
    col = mix(col, rlLit(uTrim * (vMat.z > 0.0 ? 0.35 : 0.08), n, 0.6, sh * 0.35), side);
#endif
  }
#else
  if (on > 0.5) {
    // where the surround ends inside a pixel the other material is not fetched: its plain colour smooths the edge
    // (on the side of the opening that neighbour is the reveal: brick, stone or trim)
    vec3 beside = open > 0.01 && vMat.x > 2.5 ? rimTint : wallTint;
    if (casing > 0.5) lit = mix(lit, rlLit(beside, n, foot, sh) * ao, 1.0 - casing);
    else lit = mix(lit, rlLit(rimTint, n, foot, sh) * ao, casing);
    vec3 sashLit = rlLit(frameTint, n, foot, sh) * 0.9;
    vec3 near = mix(lit, mix(pane, sashLit, frame), glass);
    float detail = 1.0 - smoothstep(0.12, 0.5, px);
    col = near;
    if (detail < 1.0) {
      vec3 wall = casing > 0.5 || glass > 0.5 || !plain && found < 0.5 ? rlLit(wallTint, n, foot, sh) : lit;
      // a wall mirrors what is as high as the look at it
      vec3 across = mix(uBase * 0.77, rlSky(vec3(ray.x, max(ray.y, 0.15), ray.z)), smoothstep(0.0, 0.25, ray.y));
      vec3 farPane = mix(farRoom + uGlass * 0.012, across, 0.08 + 0.9 * pow(clamp(1.0 - dot(-ray, n), 0.0, 1.0), 4.0));
      // Near, the eye averages the pixels as they are shown, and linear light averaged and then shown comes out paler
      // than that: the far wall is blended from finished colours.
      vec3 surround = mix(shown(wall), shown(rlLit(rimTint, n, foot, sh)), around);
      farShown = mix(surround, mix(shown(farPane), shown(sashLit), share), fraction);
      farness = 1.0 - detail;
    }
  }

  // ---- a parking deck: open floors between the slabs and the columns, dark inside (the rules mark it by a negative width)
  if (upright && type == 0 && vStyle.y < 0.0) {
    float fh = vStyle.x, base = floor(v / fh) * fh, y = v - base;
    float band = cov(y - 1.1, px) * cov(fh - 0.35 - y, px) * step(0.0, base) * step(base + fh - 0.35, top - 0.2);
    float column = line(mod(u, 7.5) - 3.75, 0.25, px);
    col = mix(col, uBase * mix(0.36, 0.09, clamp((y - 1.1) / (fh - 1.45), 0.0, 1.0)), band * (1.0 - column));
  }
#endif

  gl_FragColor = vec4(mix(rlFinish(col, vWorld), pow(farShown, vec3(2.2)), farness), 1.0);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;function pv(e,t,{surface:n=!1}={}){return o_({vertexColors:!0,defines:{...t&&{DETAIL:``},...n&&{SURFACE:``}},uniforms:{uMap:{value:e},uTile:{value:ov.map(e=>new ar(...e))},uRow:{value:cv.map(e=>new ar(...e))},uWander:{value:lv},uTrim:{value:new P(pe.trim)},uBase:{value:new P(pe.base)},uGlass:{value:new P(pe.glass)},uMuntin:{value:new P(I.muntins)}},vertexShader:dv,fragmentShader:fv})}function Z(e,t,n,r,i,a){let o=n.map(([e,n,r])=>t.at(e,n,r)),s=[0,0,0];for(let e=0;e<o.length;e++){let t=o[e],n=o[(e+1)%o.length];s[0]+=(t[1]-n[1])*(t[2]+n[2]),s[1]+=(t[2]-n[2])*(t[0]+n[0]),s[2]+=(t[0]-n[0])*(t[1]+n[1])}let c=Math.hypot(...s);if(c<1e-7)return;let l=[0,1,2].map(e=>t.along[e]*r[0]+(e===1?r[1]:0)+t.out[e]*r[2]),u=s[0]*l[0]+s[1]*l[1]+s[2]*l[2]<0?-c:c;e.poly(o,s.map(e=>e/u),i,void 0,a)}function Q(e,t,n,r,i,a,o=!1){let s=n.reduce((e,t)=>e+t[0],0)/n.length,c=n.reduce((e,t)=>e+t[1],0)/n.length;Z(e,t,n.map(([e,t])=>[e,t,i]),[0,0,1],a),o&&Z(e,t,n.map(([e,t])=>[e,t,r]),[0,0,-1],a);for(let o=0;o<n.length;o++){let[l,u]=[n[o],n[(o+1)%n.length]],d=u[1]-l[1],f=l[0]-u[0];d*((l[0]+u[0])/2-s)+f*((l[1]+u[1])/2-c)<0&&(d=-d,f=-f),Z(e,t,[[l[0],l[1],r],[u[0],u[1],r],[u[0],u[1],i],[l[0],l[1],i]],[d,f,0],a)}}var mv=(e,t,n,r)=>[[e,n],[t,n],[t,r],[e,r]];function $(e,t,n,r,i,a){let o=i.reduce((e,t)=>e+t[0],0)/i.length,s=i.reduce((e,t)=>e+t[1],0)/i.length;for(let c=0;c<i.length;c++){let[l,u]=[i[c],i[(c+1)%i.length]],d=u[1]-l[1],f=l[0]-u[0];d*((l[0]+u[0])/2-o)+f*((l[1]+u[1])/2-s)<0&&(d=-d,f=-f),Z(e,t,[[n,l[1],l[0]],[r,l[1],l[0]],[r,u[1],u[0]],[n,u[1],u[0]]],[0,f,d],a)}for(let[o,s]of[[n,-1],[r,1]])Z(e,t,i.map(([e,t])=>[o,t,e]),[s,0,0],a)}function hv(e,t,n,r,i,a,o,s=.3){let c=(e,t)=>[me(n[e][0],r[e][0],t),me(n[e][1],r[e][1],t)];for(let l=0;l+1<n.length;l++){let u=[r[l][0]+r[l+1][0]-n[l][0]-n[l+1][0],r[l][1]+r[l+1][1]-n[l][1]-n[l+1][1]],d=Math.hypot(...u)||1,f=[u[0]/d,u[1]/d],p=[c(l,s),c(l+1,s)],m=[c(l,1-s),c(l+1,1-s)];Z(e,t,[[...n[l],i],[...n[l+1],i],[...p[1],a],[...p[0],a]],[-f[0],-f[1],.7],o),Z(e,t,[[...p[0],a],[...p[1],a],[...m[1],a],[...m[0],a]],[0,0,1],o),Z(e,t,[[...m[0],a],[...m[1],a],[...r[l+1],i],[...r[l],i]],[f[0],f[1],.7],o)}let l=n.length-1;if(!(Math.hypot(n[l][0]-n[0][0],n[l][1]-n[0][1])<1e-6))for(let[u,d]of[[0,1],[l,l-1]])Z(e,t,[[...n[u],i],[...c(u,s),a],[...c(u,1-s),a],[...r[u],i]],[n[u][0]-n[d][0],n[u][1]-n[d][1],0],o)}function gv(e,t,n,r,i,a,o){let s=Math.hypot(r[0]-n[0],r[1]-n[1]),c=(r[1]-n[1])/s*i/2,l=-(r[0]-n[0])/s*i/2;e.on(t,[[n[0]+c,n[1]+l],[r[0]+c,r[1]+l],[r[0]-c,r[1]-l],[n[0]-c,n[1]-l]],a,o)}var _v=(e,t,n,r,i=2.2)=>n+(r-n)*Math.max(0,1-(Math.abs(e)/t)**+i)**.6;function ey(e,t,n,r,i,a,o=2.2){let s=[[e-t,n]];for(let n=0;n<=a;n++){let c=-t*Math.cos(Math.PI*n/a);s.push([e+c,n===0||n===a?r:_v(c,t,r,i,o)])}return s.push([e+t,n]),s}var ty=e=>e.carve.clone().multiplyScalar(.72);function ny(e,t,n,r,i,a,o){hv(e,n,[[r-a,i-a],[r+a,i-a],[r+a,i+a],[r-a,i+a],[r-a,i-a]],[[r-a-.08,i-a-.08],[r+a+.08,i-a-.08],[r+a+.08,i+a+.08],[r-a-.08,i+a+.08],[r-a-.08,i-a-.08]],0,o+.03,t.trim),e.rect(n,r-a,r+a,i-a,i+a,o-.015,ty(t));for(let[s,c]of[[1,0],[0,1],[-1,0],[0,-1]]){let l=(e,t)=>[r+a*(e*s-t*c),i+a*(e*c+t*s)];e.on(n,[l(.12,0),l(.5,-.32),l(.9,0),l(.5,.32)],o,t.trim)}e.on(n,mv(r-a*.14,r+a*.14,i-a*.14,i+a*.14),o+.01,t.trim)}function ry(e,t,n,r,i,a,o,s,c){let l=Math.max(1,Math.round((r-n)/o)),u=(r-n)/l;for(let r=0;r<l;r++)gv(e,t,[n+r*u,i],[n+(r+1)*u,a],.05,s,c),gv(e,t,[n+r*u,a],[n+(r+1)*u,i],.05,s+.004,c)}var iy=.03,ay=.085,oy=.11,sy={half:1.75,spring:3.55,apex:4.7};function cy(e,t,n){let r=e.dress.fine>1,i=r?16:8,{half:a,spring:o,apex:s}=sy,c=(e,t)=>ey(0,a+e,-.3,o+t,s+t,i);for(let[r,i,a]of[[0,-.1,-.08],[-.1,-.19,-.18]]){let s=c(i,i*.7),l=c(r,r*.7);for(let i=0;i+1<s.length;i++){Z(e,n,[[...s[i],a],[...s[i+1],a],[...l[i+1],a],[...l[i],a]],[0,0,1],r?t.shade:t.trim);let c=-(s[i][0]+s[i+1][0]),u=o-(s[i][1]+s[i+1][1])/2;Z(e,n,[[...s[i],-.3],[...s[i+1],-.3],[...s[i+1],a],[...s[i],a]],[c,u,0],t.shade)}}hv(e,n,c(.02,.02),c(.22,.17),0,.14,t.trim,.35),hv(e,n,c(.4,.3),c(.66,.55),.03,.15,t.trim,.3);for(let r of[-1,1])Q(e,n,mv(r*1.78-(r<0?.66:0),r*1.78+(r>0?.66:0),-.3,.55),0,.2,t.trim);let l=nr(-.02);for(let n of[-.875,.875])Q(e,l,mv(n-.035,n+.035,0,2.95),0,.055,t.door);for(let n of[.45,2.92,3.14])Q(e,l,mv(-1.55,1.55,n-.05,n+.05),0,.065,t.door);if(r){for(let n of[-1.3,-.45,.45,1.3]){let r=e=>[[n-.24-e,.7-e],[n-.24-e,2.3],[n,2.75+e*1.4],[n+.24+e,2.3],[n+.24+e,.7-e],[n-.24-e,.7-e]];hv(e,l,r(0),r(.07),.02,.055,t.door,.3)}for(let n=0;n<=6;n++){let r=-1.74+n*.58,i=_v(Math.min(Math.abs(r),1.7),a,o,s)-.05;e.rect(l,r-.04,r+.04,3.19,i,.05,t.door)}}}function ly(e,t,n){let r=e.dress.fine>1;for(let i of[-1,1])if(ny(e,t,n,i*2.17,4.94,.27,.09),e.on(n,[[i*.75,5.34],[i*1.8,5.02],[i*1.8,5.34]],.075,ty(t)),r)for(let[r,a,o]of[[1.62,5.19,.11],[1.22,5.25,.07],[2.62,5.14,.1]])e.on(n,[[i*r-o*1.6,a],[i*r,a-o],[i*r+o*1.6,a],[i*r,a+o]],.09,t.trim);for(let[r,i]of[[5.68,5.78],[6.5,6.6],[10.93,11.02],[11.62,11.74]]){let a=r<8?2.95:2.65;$(e,n,-a,a,[[0,r],[.15,r+.02],[.15,i-.04],[0,i]],t.trim)}if(e.rect(n,-2.6,2.6,11.02,11.64,.095,ty(t)),ry(e,n,-2.55,2.55,11.04,11.6,r?.5:.85,.11,t.trim),r)for(let r=-4.5;r<=4.5;r++){let i=r*.51;e.on(n,[[i-.11,11.32],[i,11.13],[i+.11,11.32],[i,11.51]],.125,t.trim)}for(let i=-13;i<=13;i++){let a=i*.4;r&&Q(e,n,[[a-.17,11.8],[a+.17,11.8],[a,12.1]],-.05,.08,t.trim,!0)}$(e,n,-5.6,5.6,[[-.02,11.66],[.14,11.7],[.14,11.78],[-.02,11.86]],t.trim);let i=e=>_v(e,1.6,9.95,10.5),a=r?12:6,o=(e,t)=>ey(0,1.6+e,7.4,9.95+t,10.5+t,a);if(hv(e,n,o(.02,.01),o(.34,.27),.04,.2,t.trim,.25),hv(e,n,o(.4,.33),o(.52,.43),.02,.14,t.cap,.3),$(e,n,-2.05,2.05,[[0,6.9],[.2,7],[.2,7.12],[0,7.3]],t.trim),r)for(let r=0;r<5;r++){let a=-1.28+.64*r;for(let r of[-1,1]){e.on(n,[[a+r*.27,9.12],[a+r*.27,8.5],[a+r*.19,8.82],[a+r*.06,9.02],[a,9.12]],.118,t.trim);let o=a+r*.16,s=i(o)-.01;for(let r of[-1,1])e.on(n,[[o+r*.13,s],[o+r*.13,s-.36],[o+r*.075,s-.17],[o,s-.04],[o,s]],.118,t.trim);gv(e,n,[o-.14,9.55],[o,9.72],.035,.112,t.trim),gv(e,n,[o,9.72],[o+.14,9.55],.035,.116,t.trim)}}}function uy(e,t,n){let r=e.dress.fine>1;for(let i of[-1,1]){let a=i*4.2;Q(e,n,[[a-.45,6.05],[a+.45,6.05],[a+.36,6.34],[a-.36,6.34]],0,.27,t.trim,!0);for(let r of[-1,0,1])Q(e,n,[[a+r*.27-.12,6.3],[a+r*.27+.12,6.3],[a+r*.27,6.62]],.2,.27,t.trim,!0);if(Q(e,n,[[a-.2,6.34],[a+.2,6.34],[a+.05,6.85],[a-.05,6.85]],0,.18,t.cap,!0),Q(e,n,[[a,6.8],[a+.09,6.93],[a,7.06],[a-.09,6.93]],.04,.16,t.trim,!0),r)for(let r of[-1,0,1])e.on(n,[[a+r*.27-.07,6.07],[a+r*.27+.07,6.07],[a+r*.27,6.24]],.29,t.shade);for(let r of[-1,1])e.rect(n,a+r*.17-.07,a+r*.17+.07,6.08,6.3,.295,ty(t));e.rect(n,a-.37,a+.37,4.42,6.02,.06,ty(t));for(let r of[-1,1])Q(e,n,mv(a+r*.41-.045,a+r*.41+.045,4.4,6.05),0,.2,t.trim);Q(e,n,[[a-.14,3.85],[a+.14,3.85],[a+.44,4.2],[a-.44,4.2]],0,.18,t.trim,!0),e.as(`bronze`,()=>{Q(e,n,[[a-.23,3.2],[a+.23,3.2],[a+.03,3.46],[a-.03,3.46]],.04,.36,t.dark,!0),Q(e,n,[[a-.03,2.3],[a+.03,2.3],[a+.13,2.55],[a-.13,2.55]],.08,.3,t.dark,!0);for(let r of[-.15,0,.15])e.rect(n,a+r-.018,a+r+.018,2.55,3.2,.39,t.dark);if(r)for(let[r,o]of[[[0,3.46],[.2,3.66]],[[.2,3.66],[.42,3.6]],[[.42,3.6],[.46,3.36]],[[.46,3.36],[.34,3.3]]])gv(e,n,[a+i*r[0],r[1]],[a+i*o[0],o[1]],.035,.05,t.dark)});let o=[[a-.34,7.3],[a-.34,10.55],[a,11],[a+.34,10.55],[a+.34,7.3]];if(hv(e,n,o,[[a-.56,7.3],[a-.56,10.75],[a,11.45],[a+.56,10.75],[a+.56,7.3]],.02,.17,t.trim,.3),e.on(n,o,.07,ty(t)),$(e,n,a-.56,a+.56,[[0,7.08],[.18,7.14],[.18,7.22],[0,7.36]],t.trim),r){Q(e,n,mv(a-.035,a+.035,7.35,10.1),.04,.1,t.trim);for(let r of[-1,1])e.on(n,[[a+r*.34,10.55],[a+r*.34,9.9],[a+r*.22,10.25],[a,10.1],[a,10.55]],.085,t.carved),gv(e,n,[a,10.55],[a+r*.3,10.2],.04,.1,t.trim)}for(let[r,a]of[[3.15,.55],[5.25,.6]]){let o=i*r,s=a/2;$(e,n,o-s-.05,o+s+.05,[[0,-.3],[.36,-.3],[.36,.62],[.26,.8],[0,.8]],t.trim),$(e,n,o-s-.03,o+s+.03,[[0,6.7],[.32,6.7],[0,7.2]],t.trim),$(e,n,o-s+.04,o+s-.04,[[0,9.35],[.27,9.35],[.27,9.45],[.18,9.7],[0,9.7]],t.trim),$(e,n,o-s+.08,o+s-.08,[[-.28,12.35],[.2,12.35],[.2,12.45],[-.05,12.62],[-.28,12.55]],t.cap)}}}function dy(e,t){let n=e.dress.fine>1;for(let r of[-1,1]){let i=r*3.85;ny(e,t,nr(-.4),i,15.3,.36,.07),ny(e,t,nr(.4),i,20.8,.36,.07);let a=nr(-.15),o=e=>[[i-.15-e,17.1-e],[i-.15-e,18.9+e],[i+.15+e,18.9+e],[i+.15+e,17.1-e],[i-.15-e,17.1-e]];if(hv(e,a,o(.01),o(.2),.05,.17,t.trim,.3),e.rect(a,i-.16,i+.16,17.09,18.91,.1,ty(t)),n)for(let n of[-.65,.65])e.rect(nr(.5),r*3.85+n-.09,r*3.85+n+.09,27.95,28.55,.03,t.dark)}let r=nr(.65);for(let[i,a,o]of[[11.8,12.55,1.4],[15.9,16.7,1.2]])$(e,r,-o-.1,o+.1,[[0,i-.08],[.17,i-.03],[.17,i+.04],[0,i+.1]],t.trim),$(e,r,-o-.1,o+.1,[[0,a-.06],[.17,a],[.17,a+.06],[0,a+.12]],t.trim),ry(e,r,-o,o,i+.12,a-.1,n?.4:.8,.11,t.trim)}function fy(e,t){let n=e.dress.fine>1,r=nr(8.7),i=nr(7.7),a=(n,r,i)=>$(e,n,r,i,[[0,.72],[.14,.72],[.14,.79],[0,.93]],t.shade);for(let o of[-1,1]){let s=(e,t)=>o<0?[-t,-e]:[e,t];for(let i of[13,16.2,19.4,22.6,25.8]){let a=o*i;Q(e,r,[[a-.52,13.05],[a+.52,13.05],[a,13.38]],-.38,.09,t.trim,!0),n&&e.on(r,[[a-.2,12.8],[a,12.62],[a+.2,12.8],[a,12.98]],.04,t.carved)}for(let n of[15.95,19.65,23.35,27.1])for(let[i,a]of[[3.85,.37],[7.25,.38]])$(e,r,o*n-.33,o*n+.33,[[0,i],[a,i+.05],[a,i+.1],[0,i+.3]],t.trim);$(e,i,o*11-.42,o*11+.42,[[0,6],[.34,6.05],[.34,6.12],[0,6.4]],t.trim);for(let[e,t]of[[11.45,15.62],[16.28,19.32],[19.98,23.02],[23.68,26.77]])a(r,...s(e,t));a(i,...s(6.4,10.6)),a(i,...s(27.45,o<0?35.15:35.35)),e.rect(i,o*31.35-.15,o*31.35+.15,12.38,14.32,.1,ty(t)),Q(e,i,[[o*31.35-.24,18.4],[o*31.35+.24,18.4],[o*31.35,18.95]],-.14,.14,t.trim,!0)}}function py(e,t){let n=er(101.7),r=.8,i=e.dress.fine>1?14:8;hv(e,n,ey(r,1.34,0,3.02,3.93,i),ey(r,1.62,0,3.3,4.3,i),.08,.2,t.trim,.3),hv(e,n,ey(r,1.82,0,3.55,4.64,i),ey(r,2.02,0,3.72,4.9,i),0,.15,t.cap,.3),e.as(`wood`,()=>{for(let i of[-1.22,-.66,-.1,.1,.66,1.22])Q(e,n,mv(r+i-.045,r+i+.045,0,2.9),.11,.15,t.door);for(let r of[.25,1.2,2.9])Q(e,n,mv(-.47,2.0700000000000003,r-.07,r+.07),.11,.165,t.door)})}function my(e,t,n,r){if(e.dress.fine>1)for(let{b:r,h:i,half:a}of n)$(e,nr(r),-a,a,[[0,i-.055],[.035,i-.045],[.035,i],[0,i]],t.steps);for(let{u0:n,u1:i,a,b:o,top0:s,top1:c}of r){let r=M(0,1),l=Math.sign(i-n)*.07,u=Math.min(n-l,i+l),d=Math.max(n-l,i+l),f=(e,t)=>(e===a?s:c)+t,p=e=>[[a,f(a,-.1),e],[o,f(o,-.1),e],[o,f(o,.05),e],[a,f(a,.05),e]];for(let[n,i]of[[u,-1],[d,1]])Z(e,r,p(n),[0,0,i],t.cap);for(let[n,i]of[[-.1,-1],[.05,1]])Z(e,r,[[a,f(a,n),u],[o,f(o,n),u],[o,f(o,n),d],[a,f(a,n),d]],[0,i,0],t.cap);for(let[n,i]of[[a,1],[o,-1]])Z(e,r,[[n,f(n,-.1),u],[n,f(n,-.1),d],[n,f(n,.05),d],[n,f(n,.05),u]],[i,0,0],t.cap)}}var hy={window:function(e,t,n,r,i,a,o,s={}){let{lights:c=2,tiers:l=2,rise:u=0,frame:d=t.trim,plain:f=!1}=s,p=e.dress.fine>1,m=p&&!f,h=i/2,g=o-u,_=u?p?f?6:8:4:1,v=[...Array(_+1)].map((e,t)=>-h+i*t/_),y=v.map(e=>u?_v(e,h+.001,g,o,2):o),b=e=>{let t=Math.max(0,Math.min(_-1,Math.floor((e+h)/(i/_))));return me(y[t],y[t+1],Math.max(0,Math.min(1,(e-v[t])/(i/_))))},x=(e,t)=>[[r-h-e,a-t],[r+h+e,a-t],...[...v.keys()].reverse().map(t=>[r+v[t]+(t===_?e:t===0?-e:0),y[t]+e])],S=i<.4,C=S?.07:.14,w=x(0,0),T=x(C,.1),E=.045,D=m?x(E,E):w;for(let t=0;t<w.length;t++){let i=(t+1)%w.length;if(!m){e.on(n,[w[t],T[t],T[i],w[i]],ay,d);continue}let s=[T[i][0]-T[t][0],T[i][1]-T[t][1]],c=s[1],l=-s[0];c*(T[t][0]-r)+l*(T[t][1]-(a+o)/2)<0&&(c=-c,l=-l);let u=Math.hypot(c,l)||1;Z(e,n,[[...D[t],ay],[...T[t],ay],[...T[i],ay],[...D[i],ay]],[0,0,1],d),Z(e,n,[[...w[t],iy],[...D[t],ay],[...D[i],ay],[...w[i],iy]],[-c/u,-l/u,.7],d),Z(e,n,[[...T[t],0],[...T[t],ay],[...T[i],ay],[...T[i],0]],[c/u,l/u,0],d)}let O=S?1:c===4?3:c,ee=g-a,k=(l>=3?[.36,.68]:l===2&&ee>.9?[.67]:[]).map(e=>a+e*ee),A=i/O>.45?.035:.025,j=(t,r,i)=>{if(!m)return e.on(n,t.map(e=>e.slice(0,2)),r,d);let[a,o,s,c]=t,l=(e,t)=>[me(e[0],t[0],.28),me(e[1],t[1],.28)],u=l(a,c),f=l(o,s),p=l(s,o),h=l(c,a);Z(e,n,[[...u,r],[...f,r],[...p,r],[...h,r]],[0,0,1],d),Z(e,n,[[...a,iy],[...o,iy],[...f,r],[...u,r]],[-i[0],-i[1],.8],d),Z(e,n,[[...c,iy],[...s,iy],[...p,r],[...h,r]],[i[0],i[1],.8],d)};for(let o=0;o<O;o++){let s=-h+i*o/O,c=-h+i*(o+1)/O,l=[s,...v.filter(e=>e>s+1e-6&&e<c-1e-6),c],u=[a,...k];for(let i=0;i<u.length;i++){let a=i+1<u.length?[[r+c,u[i+1]],[r+s,u[i+1]]]:[...l].reverse().map(e=>[r+e,b(e)]),o=[[r+s,u[i]],[r+c,u[i]],...a];e.on(n,o,iy,t.glass,mn(o))}if(m&&k.length){let i=a+(k[0]-a)/2;e.rect(n,r+s+A,r+c-A,i-.022,i+.022,.045,t.lead)}}for(let e=1;e<O;e++){let t=-h+i*e/O,n=m?a-E:a;j([[r+t-A*1.6,n],[r+t-A*1.6,b(t-A*1.6)],[r+t+A*1.6,b(t+A*1.6)],[r+t+A*1.6,n]],.08,[1,0])}for(let e of k)j([[r-h,e-A*1.5],[r+h,e-A*1.5],[r+h,e+A*1.5],[r-h,e+A*1.5]],.07300000000000001,[0,1]);if(!m)return;let M=a-.1;if($(e,n,r-h-C-.04,r+h+C+.04,[[0,M-.13],[.07,M-.13],[oy,M-.08],[oy,M-.04],[0,M+.015]],d),!(i<1)){if(d===t.trim&&(u>0||a>8.8&&a<9.3||a<1.6)){let r=x(C,0).slice(2).reverse(),i=x(C+.11,0).slice(2).reverse(),a=.3;hv(e,n,[[r[0][0],r[0][1]-a],...r,[r[r.length-1][0],r[r.length-1][1]-a]],[[i[0][0],i[0][1]-a-.11],...i,[i[i.length-1][0],i[i.length-1][1]-a-.11]],0,oy,t.cap,.25)}if(d===t.trim){let i=(g-a)/4;for(let o=0;o<4;o++){let s=o%2?.07:.22;for(let c of[-1,1]){let l=r+c*(h+C),u=l+c*s;e.rect(n,Math.min(l,u),Math.max(l,u),a+o*i+.02,a+(o+1)*i-.02,.04,t.trim)}}}}},merlons:function(e,t,n,r,i,a,o,s,c,l){let u=(i-r-l*s)/(l-1),d=e.dress.fine>1?.09:0;for(let i=0;i<l;i++){let l=r+i*(s+u),f=l+s;e.block(n,l,f,a,o-d,-c,0,t),d&&e.as(`limestone`,()=>$(e,n,l-.04,f+.04,[[-c-.04,o-d],[.05,o-d],[.05,o-.045],[-c/2,o],[-c-.04,o-.045]],t))}},ledge:function(e,t,n,r,i,a,o,s,c){let l=o-a;$(e,n,r,i,[[s,a],[c*.55,a],[c,a+l*.3],[c,o-l*.35],[Math.min(0,c),o],[s,o]],t.trim)},lancets:function(e,t,n,r){let i=e.dress.fine>1;for(let a=-1;a<=1;a++){let o=r+a*.95,s=(e,t,n)=>[[o-e,t],[o-e,n],[o+e,n],[o+e,t]];e.rect(n,o-.28,o+.28,23,26.55,.02,ty(t)),hv(e,n,s(.26,23,26.5),s(.46,22.86,26.8),.015,.18,t.trim,.22);for(let r of[-1,1])e.on(n,[[o+r*.27,26.51],[o+r*.27,25.95],[o+r*.17,26.27],[o,26.51]],.09,t.trim);if(i){e.rect(n,o-.03,o+.03,23,26.45,.055,t.carved);for(let r of[23.9,25])gv(e,n,[o-.26,r-.2],[o+.26,r+.2],.04,.04,t.carved)}}$(e,n,r-1.47,r+1.47,[[0,22.6],[.2,22.74],[.2,22.86],[0,23.02]],t.trim),$(e,n,r-1.47,r+1.47,[[0,26.76],[.22,26.86],[.22,26.96],[0,27.14]],t.trim)},panel:function(e,t,n,r,i){let a=e.dress.fine>1;e.rect(n,r-i,r+i,21,26.5,.025,ty(t));for(let a of[-1,1])Q(e,n,mv(r+a*i-.09,r+a*i+.09,21,26.5),0,.16,t.trim);for(let[a,o]of[[20.9,.24],[24.75,.2],[26.32,.18]])$(e,n,r-i-.1,r+i+.1,[[0,a],[.17,a+.04],[.17,a+o-.07],[0,a+o]],t.trim);let o=(2*i-.18)/5,s=r-i+.09;for(let r=1;r<5;r++)Q(e,n,mv(s+r*o-.06,s+r*o+.06,21.14,24.75),.025,.14,t.trim);for(let r=0;r<5;r++){let i=s+r*o+(r?.05:0),c=s+(r+1)*o-(r<4?.05:0),l=(i+c)/2;for(let[r,a]of[[i,1],[c,-1]])e.on(n,[[r,24.75],[r,24.2],[r+a*.06,24.45],[l,24.68],[l,24.75]],.08,t.trim);if(a)for(let r=21.35;r<23.9;r+=.82)gv(e,n,[i,r],[c,r+.6],.075,.07,t.cap),gv(e,n,[i,r+.6],[c,r],.075,.074,t.cap)}if(a)for(let r=0;r<5;r++){let i=s+(r+.5)*o;e.on(n,[[i-.14,24.75],[i,24.42],[i+.14,24.75]],.1,t.trim)}let c=(2*i-.18)/6;for(let r=0;r<6;r++){let i=s+(r+.5)*c,o=(e,t,n)=>[[i-e,24.95],[i-e,t],[i,n],[i+e,t],[i+e,24.95]];hv(e,n,o(c/2-.09,25.65,26.05),o(c/2,25.72,26.24),.025,.12,t.trim,.25),a&&(e.rect(n,i-.025,i+.025,24.95,25.75,.065,t.trim),gv(e,n,[i-c/2,26.32],[i,26.02],.04,.07,t.trim),gv(e,n,[i,26.02],[i+c/2,26.32],.04,.074,t.trim))}},extras:function(e,t,{treads:n,cheeks:r}){let i=nr(-.3);cy(e,t,i),ly(e,t,i),uy(e,t,i),dy(e,t),fy(e,t),py(e,t),my(e,t,n,r)}},gy=[0,-1,0],_y=.03,e2=.035,t2=.022,n2=.04,r2=(e,t,n)=>{let r=Math.hypot(t[0]-e[0],t[1]-e[1]),i=[(t[1]-e[1])/r,(e[0]-t[0])/r];return i[0]*(e[0]-n[0])+i[1]*(e[1]-n[1])<0?[-i[0],-i[1]]:i};function i2(e,t,n,r,i=0){let a=(n,r)=>e.poly(n,r,t);for(let e=1;e<n.length;e++){let[t,o,s]=n[e-1],[c,l,u]=n[e],d=c-t;a([F([r,t],o),F([r,c],l),F([r,c],u),F([r,t],s)],ue(-1,0)),a([F([r,t],s),F([r,c],u),F([i,c],u),F([i,t],s)],ue(0,(s-u)/d,1)),a([F([r,t],o),F([r,c],l),F([i,c],l),F([i,t],o)],ue(0,(l-o)/d,-1))}for(let[[e,t,o],s]of[[n[0],-1],[n[n.length-1],1]])a([F([r,e],t),F([i,e],t),F([i,e],o),F([r,e],o)],ue(0,s))}var a2={coping:function(e,t,n,r,i){let a=ht(n),o=Math.min(_y,(i-r)/4),s=rn(n,-o),c=e.dress.fine>1?Math.min(e2,(i-r)/3):0,l=t.coping.clone().multiplyScalar(.78);n.forEach((u,d)=>{let f=(d+1)%n.length,p=n[f],[m,h]=r2(u,p,a),g=(t,n,r)=>e.poly([F(u,t),F(p,t),F(p,n),F(u,n)],ue(m,h),r);c&&g(r,r+c,l),g(r+c,i-o,t.coping),e.poly([F(u,i-o),F(p,i-o),F(s[f],i),F(s[d],i)],ue(m,h,1),t.coping)}),e.poly(s.map(e=>F(e,i)),at,t.coping),e.poly(n.map(e=>F(e,r)),gy,t.coping)},nosing:function(e,t,n,r,i){if(e.dress.fine<2)return;let a=Math.hypot(r[0]-n[0],r[1]-n[1]);if(a<.05)return;let o=[(r[0]-n[0])/a,(r[1]-n[1])/a],s=[o[1],-o[0]],c=[n[0]+s[0]*t2,n[1]+s[1]*t2],l=[r[0]+s[0]*t2,r[1]+s[1]*t2],u=i-n2;e.poly([F(n,i),F(r,i),F(l,i),F(c,i)],at,t.granite),e.poly([F(c,u),F(l,u),F(l,i),F(c,i)],ue(...s),t.granite),e.poly([F(n,u),F(r,u),F(l,u),F(c,u)],gy,t.granite);for(let[a,s,d]of[[n,c,-1],[r,l,1]])e.poly([F(a,u),F(s,u),F(s,i),F(a,i)],ue(o[0]*d,o[1]*d),t.granite)},contact:function(e,t,n,r,i,a){let o=e=>t.figure.clone().multiplyScalar(e),s=e.dress.fine>1,c=s?.09:0;if(e.block(n,r,i,a-c-.05,a-c,0,.02,o(.66)),!s)return;e.block(n,r+.02,i-.02,a-c-.11,a-c-.05,0,.015,o(.84));let l=.035,u=.17,d=a-c,[f,,p]=n.out,m=Math.hypot(c,.135);e.poly([n.at(r,d,l),n.at(i,d,l),n.at(i,a,u),n.at(r,a,u)],[f*c/m,-.135/m,p*c/m],o(.8),n.out),e.poly([n.at(r,d,0),n.at(i,d,0),n.at(i,d,l),n.at(r,d,l)],gy,o(.68),n.out);for(let[t,s]of[[r,-1],[i,1]])e.poly([n.at(t,d,0),n.at(t,d,l),n.at(t,a,u),n.at(t,a,0)],n.along.map(e=>e*s),o(.86),n.out)},extras:function(e,t){let n=et,r=fn.surround,i=r+.22,a=e=>n+nt(Math.max(-r,Math.min(r,e)),r,fn.spring,fn.apex),o=[-i-.05,...[...Array(11).keys()].map(e=>-r+2*r*e/10),i+.05];i2(e,t.coping,o.map(e=>[e,a(e)+.17,a(e)+.27]),-.11);for(let n of[-1,1])i2(e,t.coping,[n*(i-.05),n*(i+.05)].sort((e,t)=>e-t).map(e=>[e,a(r)-.12,a(r)+.17]),-.1);if(e.dress.fine<2)return;let s=t.coping.clone().multiplyScalar(.9);i2(e,s,o.slice(1,-1).map(e=>[e,a(e)-.02,a(e)+.04]),-.075,-.05);for(let t of[-1,1])i2(e,s,[t*r,t*(r+.06)].sort((e,t)=>e-t).map(e=>[e,n-.05,a(r)-.02]),-.075,-.05)}};function o2(e,t,n){let r=new Map(Object.entries(iv).map(([t,n])=>{let r=null;if(!n.classic){let n=new P(e.landmarks[t]);r=[n.r,n.g,n.b]}return[t,{...n,rgb:r}]}));return{fine:t?2:1,material:n,vertex(e){let t=r.get(e);if(!t)throw Error(`a landmark polygon of no known material: ${e}`);return t},burruss:hy,memorial:a2}}function s2(e,t){return o_({uniforms:e,vertexShader:t,fragmentShader:`
      varying vec3 vCol, vN, vWorld;
      ${_t}
      void main() {
        door();
        gl_FragColor = vec4(rlShade(vCol, normalize(vN), vWorld, 1.0), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`})}var c2=.02,l2=.3,u2=.52,d2=.12,f2=.5;function p2(e){let t=new n(2,2).rotateX(-Math.PI/2),r=new rr;r.index=t.index,r.setAttribute(`position`,t.attributes.position);let i=new Float32Array(8*e),a=new he(i,8);a.setUsage(ot),r.setAttribute(`aSpot`,new te(a,4,0)),r.setAttribute(`aLie`,new te(a,3,4)),r.instanceCount=0;let o=new c(r,new f({transparent:!0,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-2,polygonOffsetUnits:-2,uniforms:{uSunDir:G.uSunDir},vertexShader:`
      attribute vec4 aSpot; attribute vec3 aLie;
      uniform vec3 uSunDir;
      varying vec2 vAt; varying float vDark;
      void main() {
        vec2 away = -normalize(uSunDir.xz + 1e-5), side = vec2(away.y, -away.x); // this way round, or the quad faces down
        vec2 off = (side * position.x * ${l2.toFixed(3)} + away * (position.z * ${u2.toFixed(3)} + ${d2.toFixed(3)})) * aLie.z;
        vec3 wp = aSpot.xyz + vec3(off.x, ${c2.toFixed(3)} + dot(off, aLie.xy), off.y);
        vAt = position.xz;
        // gone by 140 m, where it is under a pixel and would only darken the haze
        vDark = ${f2.toFixed(3)} * aSpot.w * (1.0 - smoothstep(60.0, 140.0, distance(wp, cameraPosition)));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }`,fragmentShader:`
      varying vec2 vAt; varying float vDark;
      void main() { gl_FragColor = vec4(vec3(0.0), vDark * (1.0 - smoothstep(0.15, 1.0, length(vAt)))); }`}));o.frustumCulled=!1,o.visible=!1;let s={start:0,count:0};return{object:o,set(e,t,n,r,a,o,s,c){let l=8*e;i[l]=t,i[l+1]=n,i[l+2]=r,i[l+3]=a,i[l+4]=o,i[l+5]=s,i[l+6]=c/1.71},commit(e){r.instanceCount=e,o.visible=e>0,e&&(s.count=8*e,a.updateRanges[0]=s,a.needsUpdate=!0)},dispose(){r.dispose(),o.material.dispose()}}}var m2=400,h2=800,g2=1e3,_2=1;function e4(e){let t=Math.hypot(e.x,e.z)||1,n=[e.z/t,0,-e.x/t],r=[-e.x,-e.y,-e.z];return[n,[n[1]*r[2]-n[2]*r[1],n[2]*r[0]-n[0]*r[2],n[0]*r[1]-n[1]*r[0]],r]}function t4(e,t,n,r,i){let a=[0,0,0];return e4(r).forEach((r,o)=>{let s=r[0]*e+r[1]*t+r[2]*n,c=o<2?Math.round(s/i)*i:s;for(let e=0;e<3;e++)a[e]+=r[e]*c}),a}function n4(e,t,n,r,i,a){let o=e.centre;return!o||Math.hypot(t-o[0],n-o[1],r-o[2])>=e.step||e.dirtyAt!==null&&(!i||a-e.dirtyAt>=g2)}var r4=()=>new f({side:2,colorWrite:!1,vertexShader:`
    void main() {
      vec4 p = vec4(position, 1.0);
      #ifdef USE_INSTANCING
      p = instanceMatrix * p;
      #endif
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * p;
    }`,fragmentShader:`void main() { gl_FragColor = vec4(1.0); }`});function i4(e,t,n){let{size:r,half:a,step:s}=h_[n],c=new gt(r,r);c.compareFunction=515,c.minFilter=c.magFilter=o;let l=new h(r,r,{format:C,depthTexture:c}),u=new ft(-a,a,a,-a,0,h2);u.layers.set(_2);let d=r4(),f=2*a/r,p={centre:null,dirtyAt:null,step:s},m=!1,g={calls:0,triangles:0};G.uShadowMap.value=c,G.uShadowInfo.value.set(f,1/r,0);let _=new i,v=(e,t,n,r)=>(_.set(e,t,n).applyMatrix4(u.matrixWorldInverse),Math.abs(_.x)<=a+r&&Math.abs(_.y)<=a+r&&_.z<=r&&_.z>=-800-r);function y(e,t,n){if(!e.visible)return;let r=t||e.name.startsWith(`landmark:`);e.isMesh&&(r||e.userData.cast||e.userData.depth)&&(e.layers.enable(_2),n.push([e,e.material]),e.material=e.userData.depth||d);for(let t of e.children)y(t,r,n)}function b(n,r,i,a){let o=G.uSunDir.value,s=t4(n,r,i,o,f);u.position.set(s[0]+o.x*m2,s[1]+o.y*m2,s[2]+o.z*m2),u.lookAt(...s),u.updateMatrixWorld(),a?.(v);let c=[],d=e.getRenderTarget();y(t,!1,c),e.setRenderTarget(l),e.clear(),e.render(t,u),g={calls:e.info.render.calls,triangles:e.info.render.triangles},e.setRenderTarget(d);for(let[e,t]of c)e.material=t;G.uShadowMat.value.set(.5,0,0,.5,0,.5,0,.5,0,0,.5,.5,0,0,0,1).multiply(u.projectionMatrix).multiply(u.matrixWorldInverse),G.uShadowInfo.value.z=1,p.centre=[n,r,i],p.dirtyAt=null,m=!1}function x(e,t,n){_.set(e,t,n).applyMatrix4(G.uShadowMat.value),G.uShadowAt.value.set(_.x,_.y,1-s/a)}return{follow:x,update(e,t,n,r,i,{force:a=!1,before:o}={}){m&&p.dirtyAt===null&&(p.dirtyAt=i);let s=a||n4(p,e,t,n,r,i);return s&&b(e,t,n,o),x(e,t,n),s},dirty(){m=!0},stats:()=>g}}var a4=[[132,264],[40,80],[15,26]],o4=[[.133,.095],[.236,.169],[.403,.288]],s4=[[6,8],[5,5],[4,4]],c4=[{base:.18,rx:.31,lumps:10,cell:m_.round,seed:11},{base:.15,rx:.25,lumps:10,fat:1.14,cell:m_.pointed,seed:23},{base:.22,rx:.31,lumps:11,cell:m_.pointed,seed:37}],l4=[{base:.14,rx:.3,tiers:12,per:6,taper:.85,rise:-.34,seed:71},{base:.3,rx:.3,tiers:9,per:5,taper:.55,rise:-.1,seed:83}],u4=.85;function d4(e){let t=e*0x9e3779b1>>>0;return()=>{t=t+0x6d2b79f5>>>0;let e=Math.imul(t^t>>>15,1|t);return(((e=e+Math.imul(e^e>>>7,61|e)^e)^e>>>14)>>>0)/4294967296}}var f4=(e,t,n=1)=>[e[0]+t[0]*n,e[1]+t[1]*n,e[2]+t[2]*n],p4=(e,t,n)=>[e[0]+(t[0]-e[0])*n,e[1]+(t[1]-e[1])*n,e[2]+(t[2]-e[2])*n],m4=e=>{let t=Math.hypot(e[0],e[1],e[2])||1;return[e[0]/t,e[1]/t,e[2]/t]},h4=(e,t)=>[e[1]*t[2]-e[2]*t[1],e[2]*t[0]-e[0]*t[2],e[0]*t[1]-e[1]*t[0]],g4=(e,t,n)=>Math.min(Math.max(e,t),n),_4=class{constructor(){this.pos=[],this.nor=[],this.uv=[],this.tint=[],this.ao=[],this.index=[]}vertex(e,t,n,r,i,a){return this.pos.push(...e),this.nor.push(...t),this.uv.push(n,r),this.tint.push(i),this.ao.push(a),this.tint.length-1}card(e,t,n,r,i){let a=r%2/2,o=Math.floor(r/2)/2,s=[];for(let[r,c]of[[-1,-1],[1,-1],[1,1],[-1,1]]){let l=f4(f4(e,t,r),n,c),[u,d]=i(l);s.push(this.vertex(l,u,a+(r+1)/4,o+(c+1)/4,1,d))}this.index.push(s[0],s[1],s[2],s[0],s[2],s[3])}tube(e,t,n,r){let i=this.tint.length,a=m_.bark%2/2,o=Math.floor(m_.bark/2)/2;e.forEach((i,s)=>{let c=m4(f4(e[Math.min(s+1,e.length-1)],e[Math.max(s-1,0)],-1)),l=m4(h4(Math.abs(c[1])>.9?[1,0,0]:[0,1,0],c)),u=h4(c,l);for(let e=0;e<=n;e++){let c=e/n*Math.PI*2,d=f4([l[0]*Math.cos(c),l[1]*Math.cos(c),l[2]*Math.cos(c)],u,Math.sin(c));this.vertex(f4(i,d,t[s]),d,a+.05+e%2*.17,o+.05+s%2*.4,0,r(i[1]))}});for(let t=0;t+1<e.length;t++)for(let e=0;e<n;e++){let r=i+t*(n+1)+e,a=r+n+1;this.index.push(r,r+1,a+1,r,a+1,a)}}arrays(e){let t=0,n=0;for(let e=0;e<this.tint.length;){if(!this.tint[e]){e++;continue}let r=t=>[this.pos[3*(e+t)],this.pos[3*(e+t)+1],this.pos[3*(e+t)+2]],i=p4(r(0),r(2),.5);for(let e=0;e<4;e++){let a=p4(i,p4(r(e),r((e+1)%4),.5),u4);t=Math.max(t,a[1]),n=Math.max(n,Math.hypot(a[0],a[2]))}e+=4}for(let r=0;r<this.pos.length;r+=3)this.pos[r]*=e/n,this.pos[r+1]/=t,this.pos[r+2]*=e/n;return{position:new Float32Array(this.pos),normal:new Float32Array(this.nor),uv:new Float32Array(this.uv),tint:new Float32Array(this.tint),ao:new Float32Array(this.ao),index:Uint16Array.from(this.index)}}};function e3({base:e,rx:t,lumps:n,fat:r=1,seed:i}){let a=d4(i),o=(e+1)/2,s=(1-e)/2,c=[];for(let e=0;e<n-1;e++){let i=e*2.399+a()*.8,l=-.78+1.45*(e+.5)/(n-1)+(a()-.5)*.25,u=Math.sqrt(Math.max(0,1-.75*l*l))*(.54+a()*.22);c.push({c:[Math.cos(i)*t*u,o+s*l*.8,Math.sin(i)*t*u],r:t*(.34+a()*.2)*r})}return c.push({c:[(a()-.5)*.05,o+s*.66,(a()-.5)*.05],r:t*.44*r}),{list:c,cy:o,ry:s}}function t3(e,t){let n=e.reduce((e,t)=>e+t.r*t.r,0),r=t-e.length,i=0,a=0;return e.map(e=>{i+=e.r*e.r/n*r;let t=Math.round(i)-a;return a+=t,t+1})}function n3(e,t,n){let r=c4[e],{base:i,rx:a}=r,{list:o,cy:s,ry:c}=e3(r),l=new _4,u=d4(r.seed*31+t*7+n),d=o4[t][n],f=t3(o,a4[t][n]);o.forEach((e,t)=>{let n=f[t],i=u()*6.283;for(let t=0;t<n;t++){let o=1-2*(t+.5)/n,f=Math.sqrt(1-o*o),p=i+t*2.399,m=[Math.cos(p)*f,o,Math.sin(p)*f],h=t%5==4,g=d*(h?1.1:.8+u()*.4),_=t%7==3?1.22:.65+.45*u(),v=h?e.r*.2:Math.max(0,e.r-.34*g)*_,y=f4(h?p4(e.c,[0,e.c[1],0],.35):e.c,[m[0]*1.08,m[1]*.74,m[2]*1.08],v),b=m4(f4(m4(f4(m,m4([y[0],(y[1]-s)*a/c,y[2]]),.5)),[u()-.5,u()-.3,u()-.5],1.5)),x=m4(h4(Math.abs(b[1])>.95?[1,0,0]:[0,1,0],b)),S=h4(b,x),C=u()*6.283,w=g/2,T=f4([x[0]*Math.cos(C)*w,x[1]*Math.cos(C)*w,x[2]*Math.cos(C)*w],S,Math.sin(C)*w),E=f4([S[0]*Math.cos(C)*w,S[1]*Math.cos(C)*w,S[2]*Math.cos(C)*w],x,-Math.sin(C)*w),D=(h?.55:1)*(.86+u()*.3);l.card(y,T,E,r.cell,t=>{let n=[t[0]/a,(t[1]-s)/c,t[2]/a],r=Math.hypot(...n),i=m4(n),o=m4(f4(t,e.c,-1));return[m4([i[0]*.6+o[0]*.6,i[1]*.6+o[1]*.6+.25,i[2]*.6+o[2]*.6]),g4(.02+.72*Math.min(r,1.1)+.18*i[1]+.22*o[1],.14,1)*D]})}});let p=d4(r.seed+5),m=()=>(p()-.5)*.035,h=i*.98,g=s+c*.3,_=.015,v=[[0,-.02,0],[m()*.3,.035,m()*.3],[m(),h,m()],[m(),(h+g)/2,m()],[m(),g,m()]],y=[_*1.55,_,_*.78,_*.45,_*.14],b=e=>e<i?g4(.7+e*4,.7,1):.65,x=e=>{for(let t=1;t<v.length;t++)if(e<=v[t][1])return p4(v[t-1],v[t],(e-v[t-1][1])/(v[t][1]-v[t-1][1]));return v[v.length-1]},S=t===0?n?[0,1,2,3,4]:[0,1,2,4]:t===1?[0,2,4]:[0,3];if(l.tube(S.map(e=>v[e]),S.map(e=>y[e]),s4[t][n],b),t===2)return l.arrays(a);let C=o.slice(0,-1).sort((e,t)=>Math.hypot(t.c[0],t.c[2])-Math.hypot(e.c[0],e.c[2])).slice(0,t===0?10:6);for(let e of C){let r=x(g4(e.c[1]-.1-p()*.12,h*.86,g-.03)),i=p4(e.c,[0,e.c[1],0],.16),a=[r[0]+(i[0]-r[0])*.54+m(),r[1]+(i[1]-r[1])*.46+m(),r[2]+(i[2]-r[2])*.54+m()];if(t===0){l.tube([r,a,i],[_*.46,_*.3,_*.08],n?4:3,b);for(let t=0;n&&t<2;t++){let t=f4(e.c,m4([p()-.5,p()-.2,p()-.5]),e.r*.55);l.tube([a,t],[_*.2,_*.05],3,b)}}else l.tube([r,i],[_*.44,_*.12],3,b)}return l.arrays(a)}function r3({base:e,rx:t,tiers:n,per:r,taper:i,rise:a,seed:o}){let s=d4(o),c=[];for(let o=0;o<n;o++){let l=o/(n-1),u=e+(.9-e)*l+(s()-.5)*.03,d=t*(1-l)**i*.93+.055;for(let e=0;e<r;e++){let t=(e+s()*.7)/r*6.283+o*2.4,n=d*(.72+s()*.42),i=m4([Math.cos(t),a+l*.45+(s()-.5)*.2,Math.sin(t)]);c.push({root:[0,u+(s()-.5)*.045+.02,0],dir:i,len:n,f:l,roll:s(),tone:.86+s()*.28})}}return c}function i3(e,t,n){let r=l4[e-3],i=r3(r),a=new _4,o=t===2||t===1&&!n,s=o?1:[4,2][t],c=t===2?2:3,l=Math.min(i.length,Math.floor((a4[t][n]-c)/s)),u=g4(Math.sqrt(i.length/l)*(t===2?1.4:t===1?1.15:1),1,2.5),d=e=>t=>{let n=Math.hypot(t[0],t[2]),i=(t[1]-r.base)/(1-r.base),a=r.rx*g4(1-i,0,1)**+r.taper+.05;return[m4([t[0]/(n+.02),.75,t[2]/(n+.02)]),g4(.18+.75*n/a+.15*i,.16,1)*e]};for(let e=0;e<l;e++){let r=i[Math.floor((e+.5)*i.length/l)],s=m4(h4([0,1,0],r.dir)),c=h4(r.dir,s),f=(e,t,n,i,o)=>{let l=r.len*(t-e),f=[s[0]*Math.cos(i)+c[0]*Math.sin(i),s[1]*Math.cos(i)+c[1]*Math.sin(i),s[2]*Math.cos(i)+c[2]*Math.sin(i)],p=f4(r.root,r.dir,r.len*(e+t)/2),m=r.len*n*u/2;a.card(p,[r.dir[0]*l/2,r.dir[1]*l/2,r.dir[2]*l/2],[f[0]*m,f[1]*m,f[2]*m],m_.conifer,d(r.tone*o))};if(o){let i=(e%2?.55:-.55)+(r.roll-.5)*.5,o=Math.atan2(r.dir[2],r.dir[0])+i,s=m4([Math.cos(o),.55,Math.sin(o)]),c=m4(f4([0,-1,0],s,s[1])),l=h4(s,c),f=Math.max(r.len*.5*g4(u,1,1.6),t===2?.095:.06),p=f*(t===2&&!n?1.05:.85);a.card(f4(r.root,r.dir,r.len*.55),[c[0]*f,c[1]*f,c[2]*f],[l[0]*p,l[1]*p,l[2]*p],m_.conifer,d(r.tone*.96));continue}let p=t===0?1.04:1.1;f(-.02,p,.78,(r.roll-.5)*.7,1),f(.08,p*.96,.62,.9+r.roll*.5,.88),t===0&&(f(.02,p*.82,.6,-.9-r.roll*.5,.8),f(.5,1.1,.46,(r.roll-.5)*2,1.12))}for(let e=0;e<c;e++){let n=e/c*Math.PI+.3,r=.075*(t===2?1.4:1);a.card([0,.91,0],[0,.11,0],[Math.cos(n)*r,0,Math.sin(n)*r],m_.conifer,d(1))}let f=e=>e<r.base?1:.5,p=[[0,-.02,0],[0,.04,0],[0,.5,0],[0,.96,0]],m=[[0,1,2,3],[0,2,3],[0,3]][t];if(a.tube(m.map(e=>p[e]),m.map(e=>[.02,.015,.008,.0015][e]),s4[t][n],f),t===0)for(let e=0;e<i.length;e+=n?3:6){let t=i[e];a.tube([t.root,f4(t.root,t.dir,t.len*.5)],[.0055,.0015],3,f)}return a.arrays(r.rx)}function a3(e,t,n=1){return e<3?n3(e,t,n):i3(e,t,n)}var o3=5,s3=3,c3=2,l3=.42,u3=1e9,d3=3,f3=`
uniform sampler2D uMap;
varying vec2 vUv;
float leafAlpha(float a) {
  vec2 d = fwidth(vUv) * float(textureSize(uMap, 0).x);
  float level = clamp(log2(max(max(d.x, d.y), 1.0)) - 0.5, 0.0, 4.0);
  return a * (1.0 + level * 0.24);
}`,p3=`
attribute float aTint;
attribute float aAo;
uniform vec3 uBark;
uniform vec2 uBand;                     // the distances at which this level comes in and goes out
varying vec2 vUv;
varying vec3 vCol, vN, vWorld;
varying float vAo, vLeaf;
varying vec2 vBand;
void main() {
  mat4 m = modelMatrix * instanceMatrix;
  float d = distance(instanceMatrix[3].xyz, cameraPosition);
  // how far the tree has come into this level, and how far it has gone out of it, each 0 to 1
  vBand = clamp((d - uBand + vec2(${2 .toFixed(1)}, 0.0)) / ${2 .toFixed(1)}, 0.0, 1.0);
  vUv = uv;
  vAo = aAo;
  vLeaf = aTint;
  // outer leaves lean to yellow green and the deep ones to blue green
  vec3 leaf = instanceColor * mix(vec3(0.88, 0.97, 1.1), vec3(1.1, 1.03, 0.86), smoothstep(0.35, 1.05, aAo));
  leaf = mix(leaf, vec3(dot(leaf, vec3(0.2126, 0.7152, 0.0722))), 0.1); // the autumn reds would glow
  vCol = mix(uBark, leaf, aTint);
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz;
  vN = normalize(mat3(m) * normal);
  // a tree that this level does not show at all is folded to a point, and costs no pixels
  gl_Position = vBand.x > 0.0 && vBand.y < 1.0 ? projectionMatrix * viewMatrix * wp : vec4(0.0, 0.0, 0.0, 1.0);
}`,m3=`
varying vec3 vCol, vN, vWorld;
varying float vAo, vLeaf;
varying vec2 vBand;
uniform vec4 uSee;                      // a point to be seen through the trees, and how wide a way to it is kept clear
${f3}
void main() {
  if (uSee.w > 0.0) { // nothing of a tree is drawn between the camera and that point
    vec3 to = uSee.xyz - cameraPosition, at = vWorld - cameraPosition;
    float far = length(to), along = dot(at, to) / far;
    if (along < far - ${1.5.toFixed(1)} && length(at - to * (max(along, 0.0) / far)) < uSee.w) discard;
  }
  vec4 texel = texture(uMap, vUv, -0.5);
  // bark is solid, whatever the picture's alpha says
  float a = mix(1.0, leafAlpha(texel.a), step(0.5, vLeaf));
  // a card seen edge on is a streak: fade it away
  vec3 face = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
  a = mix(a, min(a, 1.0) * smoothstep(0.1, 0.44, abs(dot(face, normalize(cameraPosition - vWorld)))), step(0.5, vLeaf));
#ifdef COVERAGE
  float cover = clamp((a - ${l3}) / max(fwidth(a), 0.001) + 0.5, 0.0, 1.0);
#else
  float cover = step(${l3}, a);
#endif
#ifdef COVERAGE
  // Near a switch the coming level fills in, by how many samples it covers, and only once it is whole does the other
  // thin out: were they to share the pixels, a crown half way would be full of holes.
  cover *= vBand.x * (1.0 - vBand.y);
  if (cover <= 0.0) discard;
#else
  // Near a switch the coming level fills in pixel by pixel, and only once it is whole does the other thin out: were
  // they to share the pixels, a crown half way would be full of holes.
  float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.00583715, 0.06711056))));
  if (cover <= 0.0 || noise >= vBand.x || noise < vBand.y) discard;
#endif

  vec3 n = normalize(vN);
  vec3 albedo = texel.rgb * 2.0 * vCol;
  // Leaves take shadow from a little way toward the sun and only in part, or the cards that cast them would speckle
  // them. Wood looks a shorter way: what casts it is a coarser trunk, which would stripe it.
  float sh = rlShadow(vWorld + uSunDir * mix(0.3, 0.5, vLeaf), n);
  vec3 c;
  if (vLeaf > 0.5) {
    sh = mix(0.5, 1.0, sh);
    float ao = clamp(vAo, 0.0, 1.2);
    // leaves are lit round the sides too: they are thin and they scatter
    float w = clamp(dot(n, uSunDir) * 0.6 + 0.4, 0.0, 1.0);
    c = albedo * (uSunCol * (w * w * 1.25 + 0.04) * sh * mix(0.3, 1.0, ao) + rlAmbient(n) * mix(0.3, 1.15, ao));
    // the sun through the leaves, when looking toward it
    float through = pow(max(dot(normalize(vWorld - cameraPosition), uSunDir), 0.0), 2.0);
    c += albedo * uSunCol * vec3(1.35, 1.4, 0.45) * (0.4 * through * ao * sh);
  } else {
    c = rlLit(albedo, n, vAo, sh);
  }
  gl_FragColor = vec4(rlFinish(c, vWorld), cover);
  #include <colorspace_fragment>
  gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
}`;function h3(e,t,n,r){return o_({side:2,...t?{alphaToCoverage:!0,blending:5,blendSrc:201,blendDst:200,blendSrcAlpha:200,blendDstAlpha:201,defines:{COVERAGE:1}}:{},uniforms:{uMap:{value:e},uBark:{value:new P(I.foliage.bark)},uBand:{value:new ar(...n)},uSee:r},vertexShader:p3,fragmentShader:m3})}var g3=e=>new f({side:2,colorWrite:!1,uniforms:{uMap:{value:e}},vertexShader:`
    attribute float aTint;
    varying vec2 vUv;
    varying float vLeaf;
    void main() {
      vUv = uv;
      vLeaf = aTint;
      gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0);
    }`,fragmentShader:`
    ${f3}
    varying float vLeaf;
    void main() {
      if (mix(1.0, leafAlpha(texture(uMap, vUv).a), step(0.5, vLeaf)) < ${l3}) discard;
      gl_FragColor = vec4(1.0);
    }`});function _3(e,t,n){let r=a3(e,t,n),i=new mt;return i.setAttribute(`position`,new _e(r.position,3)),i.setAttribute(`normal`,new _e(r.normal,3)),i.setAttribute(`uv`,new _e(r.uv,2)),i.setAttribute(`aTint`,new _e(r.tint,1)),i.setAttribute(`aAo`,new _e(r.ao,1)),i.setIndex(new _e(r.index,1)),i}function e6(e,t,n,r){let i=new tr(t,n,1);i.name=e,i.frustumCulled=!1,i.visible=!1;let a=0,o=e=>{a=Math.max(32,2*e),i.dispose(),i.instanceMatrix=new hn(new Float32Array(16*a),16),i.instanceColor=new hn(new Float32Array(3*a),3)};return o(0),i.count=0,r.add(i),{mesh:i,fill(e){e.length/2>a&&o(e.length/2);let t=i.instanceMatrix.array,n=i.instanceColor.array;for(let r=0;r<e.length;r+=2){let i=e[r],a=e[r+1],o=r/2;for(let e=0;e<16;e++)t[16*o+e]=i.matrix[16*a+e];for(let e=0;e<3;e++)n[3*o+e]=i.colour[3*a+e]}i.count=e.length/2,i.visible=i.count>0;for(let e of[i.instanceMatrix,i.instanceColor])e.clearUpdateRanges(),e.addUpdateRange(0,i.count*e.itemSize),e.needsUpdate=!0}}}function t6(e,t){let n=e.json?.t??[],r=n.length/4|0,[a,o]=le(e.tx,e.tz),s={count:r,shown:!1,shape:new Uint8Array(r),matrix:new Float32Array(16*r),colour:new Float32Array(3*r),base:new Float32Array(3*r),size:new Float32Array(2*r)},c=new u,l=new ut,d=new i,f=new i,p=new i(0,1,0),m=new P,{leaf:h,warm:g,needle:_}=I.foliage;for(let e=0;e<r;e++){let r=fe(n,4*e,a,o),i=r.kind===1;d.set(r.x,t(r.x,r.z),r.z),l.setFromAxisAngle(p,r.turn),f.set(r.wide,r.tall,r.wide),c.compose(d,l,f).toArray(s.matrix,16*e);let u=i?[_]:r.warm?g:h;m.set(u[Math.floor(r.pick*u.length)%u.length]).multiplyScalar(r.bright).toArray(s.colour,3*e),s.shape[e]=i?3+Math.floor(r.shape*2):Math.floor(r.shape*3),d.toArray(s.base,3*e),s.size[2*e]=r.wide,s.size[2*e+1]=r.tall}return s}function n6({scene:e,atlas:t,heightAt:n,profileName:r}){let a=r===`smooth`?0:1,[o,s]=g_[r],c=[[-1e9,o],[o,s],[s,u3]],l={value:new ae},u=c.map(e=>h3(t,a,e,l)),d=g3(t),f=a?1:2,p=[],m=[];for(let t=0;t<o3;t++){let n=[0,1,2].map(e=>_3(t,e,a));p.push(n.map((n,r)=>e6(`tree:${t}:${r}`,n,u[r],e)));let r=e6(`tree:cast:${t}`,n[f],d,e);r.mesh.userData.depth=d,r.mesh.layers.set(1),m.push(r)}let h=new Map,g=0,_=!0,v=new i,y=Array.from({length:15},()=>[]),b=[];function x(e){let t=h.get(e);t&&(h.delete(e),g-=t.count,_=!0)}return{layer:{name:`trees`,build:e=>{let t=ce(e.tx,e.tz),r=new de;x(t);let i=t6(e,n);return h.set(t,i),g+=i.count,r.userData.key=t,r},dispose:e=>x(e.userData.key),count:()=>g},seeTo(e){e?l.value.set(e.x,e.y+1,e.z,d3):l.value.w=0},show(e){let t=h.get(e);t&&(t.shown=!0,_=!0)},update(e){if(!_&&v.distanceTo(e)<c3)return!1;_=!1,v.copy(e);for(let e of y)e.length=0;b.length=0;let t=0,n=0,r=2+c3;for(let i of h.values())if(i.shown)for(let a=0;a<i.count;a++){let c=Math.hypot(i.base[3*a]-e.x,i.base[3*a+1]-e.y,i.base[3*a+2]-e.z),l=3*i.shape[a];if(c<o+r&&y[l].push(i,a),c>=o-r&&c<s+r&&y[l+1].push(i,a),c<s-r)continue;let u=Math.min(1,Math.max(0,(e1[1]-c)/(e1[1]-e1[0])));b.push(i,a,u),t+=u,n+=1-u}let i=__;p.forEach((e,t)=>[0,1].forEach(n=>{i-=y[s3*t+n].length/2*e[n].mesh.geometry.index.count/3}));let a=i/(p[0][2].mesh.geometry.index.count/3),c=t+n<=a?1:Math.max(0,a-t)/n;for(let e=0;e<b.length;e+=3){let t=b[e],n=b[e+1];(n+1)*.6180339887%1<=b[e+2]+(1-b[e+2])*c&&y[s3*t.shape[n]+2].push(t,n)}return p.forEach((e,t)=>e.forEach((e,n)=>e.fill(y[s3*t+n]))),!0},cast(e){let t=Array.from({length:o3},()=>[]);for(let n of h.values())if(n.shown)for(let r=0;r<n.count;r++){let i=n.size[2*r+1];e(n.base[3*r],n.base[3*r+1]+i/2,n.base[3*r+2],.6*Math.max(i,n.size[2*r]))&&t[n.shape[r]].push(n,r)}m.forEach((e,n)=>e.fill(t[n]))}}}var r6=`
#ifdef HILLS
attribute float aFar, aWood;
varying float vFar, vWood;
#endif
varying vec3 vCol, vN, vWorld;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0); vWorld = wp.xyz; vCol = color;
  vN = normalize(mat3(modelMatrix) * normal);
  #ifdef HILLS
  vFar = aFar; vWood = aWood;
  #endif
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;function i6(e,t=!1,n){let r=e=>({value:new P(e)}),i=e.foliage.warm;return o_({vertexColors:!0,defines:t?{HILLS:1}:n?{DETAIL:1}:{},uniforms:{...!t&&n?{uSheet:{value:n},uGrass:r(e.ground.grass),uLitter:r(e.ground.litter),uDry:r(e.ground.dryGrass),uLush:r(e.ground.lushGrass)}:{},uCanopy:r(e.farCover.wood),uWarmA:r(i[0]),uWarmB:r(i[1]),uWall:r(e.palette.wall),uSlate:r(e.materials.roof.slate[0][0])},vertexShader:r6,fragmentShader:`
      #ifdef DETAIL
      precision highp sampler2DArray;
      uniform vec3 uGrass, uLitter;
      ${r0}
      #endif
      uniform vec3 uCanopy, uWarmA, uWarmB, uWall, uSlate;
      #ifdef HILLS
      varying float vFar, vWood;
      #endif
      varying vec3 vCol, vN, vWorld;
      void main() {
        vec3 n = normalize(vN), col = vCol;
        #ifdef HILLS
        float wood = vWood, far = vFar;
        #else
        float wood = 1.0 - smoothstep(0.01, 0.06, distance(col, uCanopy)), far = 0.0;
        // a level face in the wall colour is the top of a plain box: slate, not stone
        col = mix(col, uSlate, step(0.99, n.y) * (1.0 - step(0.02, distance(col, uWall))));
        #endif
        #ifdef DETAIL
        // the fetches and the noise are the near ground's (ground.js)
        vec2 w = vWorld.xz, gx = dFdx(w), gy = dFdy(w), g = abs(gx) + abs(gy);
        float dist = length(vWorld - cameraPosition);
        vec3 nA = texture(uNoise, w / 57.0).rgb - 0.5, nB = texture(uNoise, w.yx / 470.0 + 0.3).rgb - 0.5;
        vec3 nC = texture(uNoise, w / 11.0 + 0.61).rgb - 0.5;
        // land is coloured on the line from grass to wood; boxes are not
        vec3 span = uCanopy - uGrass;
        float woods = clamp(dot(vCol - uGrass, span) / dot(span, span), 0.0, 1.0);
        float land = (1.0 - smoothstep(0.02, 0.05, distance(vCol, uGrass + woods * span))) * step(0.5, n.y);
        float crowns = smoothstep(110.0, 520.0, dist + 260.0 * nA.b + 120.0 * nC.g);
        float floorHere = smoothstep(0.35, 0.65, woods + 0.6 * nC.b + 0.4 * nA.g); // a wood's ragged edge
        vec3 litter = uLitter * sheetAt(${K.litter}.0, vec2(2.0), 1.0, w, gx, gy, dist) * (1.0 + 0.11 * (nA.r + nB.g) + 0.09 * nC.g);
        vec3 turf = lawn(uGrass * sheetAt(${K.grass}.0, vec2(1.4), 1.0, w, gx, gy, dist), uGrass.g, 1.0, nA, nB, nC, max(g.x, g.y));
        wood *= mix(1.0, crowns, land);
        #endif
        vec3 clump = texture(uNoise, vWorld.xz / 232.0).rgb - 0.5, crown = texture(uNoise, vWorld.xz / 74.0 + 0.37).rgb - 0.5;
        col *= 1.0 + wood * clamp(clump.r * 1.1 + crown.g * 1.6, -0.55, 0.7);
        col = mix(col, mix(uWarmA, uWarmB, step(0.12, crown.b)) * 0.45, wood * 0.45 * smoothstep(0.09, 0.22, clump.g + crown.r * 0.5));
        n = normalize(n + wood * vec3(crown.r, 0.0, crown.b) * 1.8);
        #ifdef DETAIL
        col = mix(col, mix(turf, mix(litter, col, crowns), floorHere), land);
        #endif
        vec3 c = rlLit(col, n, 1.0, 1.0);
        // haze as rlFinishCapped, and on the far ridges more of it, toward the blue of the sky overhead
        vec3 v = vWorld - cameraPosition;
        float d = length(v), f = min(1.0 - exp(-uHaze.x * max(d - uHaze.y, 0.0)), mix(0.6, 0.7, far));
        vec3 air = mix(rlHaze(v / max(d, 1e-3)), uZenith, 0.5 * far);
        gl_FragColor = vec4(rlTone(mix(c, air, f)), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`})}var a6=16,o6=64,s6=8192,c6=[200,420,700,1100,1350,1850];function l6(e,t){let n=[];for(let r=0,i=e;r<t;r++)i=(i*16807+12345)%0x7fffffff,n.push(i/0x7fffffff);return e=>{let r=e*t,i=Math.floor(r),a=r-i,o=a*a*(3-2*a);return n[(i%t+t)%t]*(1-o)+n[(i+1)%t]*o}}var u6=e=>{let t=l6(e,11),n=l6(e+1,23),r=l6(e+2,53);return e=>t(e)*.6+n(e)*.3+r(e)*.1};function d6(e,t){let n=e.farRange,r=n.tx0*256,i=(n.tx1+1)*256,a=n.tz0*256,o=(n.tz1+1)*256,s=2*(i-r+o-a)>s6?o6:a6,l=[];for(let e=r;e<i;e+=s)l.push([e,a]);for(let e=a;e<o;e+=s)l.push([i,e]);for(let e=i;e>r;e-=s)l.push([e,o]);for(let e=o;e>a;e-=s)l.push([r,e]);let u=l.length,d=(r+i)/2,f=(a+o)/2,p=Math.min(i-r,o-a)/2,m=l.map(([t,n])=>e.farHeightAt(t,n)),h=m.reduce((e,t)=>e+t,0)/u,g={...t.palette,...t.farCover},_=new P(g.wood),v=new P,{nx:y,x0:b,z0:x,step:S,cover:C}=e.far,w=u6(11),T=u6(23),E=u6(37),D=u6(51),ee=l6(67,9),k=c6.length+2,A=new Float32Array(k*u*3),j=new Float32Array(k*u*3),M=new Float32Array(k*u),te=new Float32Array(k*u);for(let e=0;e<k;e++){let t=e<2?0:c6[e-2];for(let n=0;n<u;n++){let[r,i]=l[n],a=e*u+n,o=r-d,s=i-f,c=Math.hypot(o,s),k=Math.atan2(s,o)/(2*Math.PI)+.5,ne=t?Math.max(c+t*.7,p+t*1.05)+(ee(k)-.5)*.45*t:c,ie=d+o/c*ne,N=f+s/c*ne,ae=m[n]+(h-m[n])*Math.min(t/900,1),oe=80+320*Math.max(0,w(k)-.2),se=10+110*Math.max(0,T(k)-.25),ce=[0,se*.45,se,se*.35+25*E(k),oe*.74,oe,-40][e<2?0:e-1],le=e===3||e===6?(D(k*6%1)-.5)*22+(n*7919%13-6)*1.1:0;A.set([ie,e===0?m[n]-32:ae+ce+le,N],a*3);let ue=Math.round((i-x)/S)*y+Math.round((r-b)/S),de=e<2?O[C?.[ue]??0]:`wood`;v.set(de===`pitch`?g.pitch:g.grass),de===`wood`&&v.copy(_),j.set([v.r,v.g,v.b],a*3),te[a]=+(de===`wood`),M[a]=re.smoothstep(t,150,1100)}}let ne=new Uint32Array((k-1)*u*6),ie=0;for(let e=0;e<k-1;e++)for(let t=0;t<u;t++){let n=e*u+t,r=e*u+(t+1)%u,i=n+u,a=r+u;ne.set([n,r,i,i,r,a],ie),ie+=6}let N=new mt;N.setAttribute(`position`,new _e(A,3)),N.setAttribute(`color`,new _e(j,3)),N.setAttribute(`aFar`,new _e(M,1)),N.setAttribute(`aWood`,new _e(te,1)),N.setIndex(new _e(ne,1)),N.computeVertexNormals();let ae=new c(N,i6(t,!0));return ae.frustumCulled=!1,ae}var f6=.9,p6=4,m6=.015;function h6(e){let t=new n(f6,f6,p6,p6).rotateX(-Math.PI/2),r=new c(t,new f({transparent:!0,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-2,polygonOffsetUnits:-2,vertexShader:`
      varying vec2 vAt;
      void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`,fragmentShader:`
      varying vec2 vAt;
      void main() { gl_FragColor = vec4(vec3(0.0), 0.45 * (1.0 - smoothstep(0.15, 1.0, length(vAt)))); }`}));r.frustumCulled=!1;let i=t.attributes.position;return{object:r,update({x:t,y:n,z:a}){let o=Math.abs(n-e(t,a,n))<.005;r.position.set(t,n+m6,a);for(let r=0;r<i.count;r++)i.setY(r,o?e(t+i.getX(r),a+i.getZ(r),n)-n:0);i.needsUpdate=!0}}}var g6=6,_6=1e4;function eb({fetchTile:e,has:t,atOnce:n=g6,now:r=()=>performance.now()}){let i=new Map,a=new Map,o=new Map,s=[],c=new Map,l=0,u=()=>{for(;l<n&&s.length;){let e=s.shift();e.abort.signal.aborted||e.start()}};function d(t){let n=o.get(t);return n||(n={key:t,abort:new AbortController,waiting:0},n.promise=new Promise((s,d)=>{n.start=()=>{l++,e(t,n.abort.signal).finally(()=>{l--,u()}).then(e=>{o.get(t)===n&&(o.delete(t),i.set(t,e.json),a.set(t,e.heights)),s()},e=>{o.get(t)===n&&o.delete(t),e?.stalled&&c.set(t,{error:e,until:r()+_6}),d(e)})}}),o.set(t,n),s.push(n),u(),n)}function f(e){o.delete(e.key),e.abort.abort()}return{need:function(e,n,s){let l=()=>Error(`given up`);if(s?.aborted)return Promise.reject(l());let u=[];for(let a=-1;a<=1;a++)for(let o=-1;o<=1;o++){let s=ce(e+o,n+a);if(!t(s)||i.has(s))continue;let l=c.get(s);if(l&&r()<l.until)return Promise.reject(l.error);u.push(s)}let p=()=>{let t=ce(e,n);return i.has(t)?{heights:a.get(t),json:i.get(t)}:void 0},m=u.map(e=>{let t=d(e);return t.waiting++,t});return m.length?new Promise((e,t)=>{let n=!1,r=()=>{n=!0,s?.removeEventListener(`abort`,i);for(let e of m)e.waiting--},i=()=>{r();for(let e of m)!e.waiting&&o.get(e.key)===e&&f(e);t(l())};s?.addEventListener(`abort`,i),Promise.all(m.map(e=>e.promise)).then(()=>{n||(r(),e(p()))},e=>{n||(r(),t(e))})}):Promise.resolve(p())},forget:function(e,t,n){let r=r=>{let[i,a]=v(r);return Math.max(Math.abs(i-e),Math.abs(a-t))>n};for(let e of i.keys())r(e)&&(i.delete(e),a.delete(e));for(let e of o.values())!e.waiting&&r(e.key)&&f(e)},near:function(e,t){let n=[];for(let r=-1;r<=1;r++)for(let a=-1;a<=1;a++){let o=i.get(ce(e+a,t+r));o!==void 0&&n.push({tx:e+a,tz:t+r,json:o})}return n},heights:a,json:e=>i.get(e)}}function tb(e,t,n,r,i,a=e=>e()){let[o,s]=se(n,r);return Promise.all(on(o,s,i,t.manifest.tileRange,t.has).map(t=>a(()=>e.need(...v(t)))))}var nb=[{place:`n937026389`,name:`Green's Grill & Sushi Bar`,of:[`w1451486546`,`109 College Ave`,3],tile:`2_-2`,at:[585.67,10.56,-313.18],n:[-.6396,-.7687],w:7.81,h:.62,board:`fronts.cream`,ink:`dark`,face:`sans`},{place:`w32935297`,name:`The Lyric`,of:[`w32935297`,`135 College Ave`,0],tile:`2_-2`,at:[572.59,10.74,-304.37],n:[-.6429,-.766],w:4.08,h:.93,board:null,ink:`dark`,face:`sans`},{place:`n936994832`,name:`Gillie's`,of:[`w1451486547`,`153 College Ave`,0],tile:`2_-2`,at:[540.13,9.5,-273.89],n:[-.6402,-.7682],w:3.18,h:.62,board:`fronts.limestone`,ink:`dark`,face:`sans`},{place:`n478269122`,name:`Souvlaki`,of:[`w1451506294`,`201 College Ave`,1],tile:`2_-1`,at:[521.32,10.13,-260.75],n:[-.6212,-.7836],w:3.52,h:.41,board:null,ink:`dark`,face:`serif`},{place:`n370923766`,name:`Bollo's Cafe & Bakery`,of:[`w1451486548`,`206 Draper Rd`,0],tile:`2_-1`,at:[559.16,9.47,-242.58],n:[-.7669,.6417],w:6.19,h:.62,board:`fronts.limestone`,ink:`dark`,face:`serif`},{place:`n370934406`,name:`PK's Bar & Grill`,of:[`w32940218`,`432 N Main St`,1],tile:`2_-2`,at:[515.03,20.51,-493.83],n:[-.7232,.6906],w:3.57,h:.5,board:`fronts.white`,ink:`dark`,face:`serif`},{place:`w1444465835`,name:`The Maroon Door`,of:[`w1444465835`,`418 N Main St`,2],tile:`2_-2`,at:[558.74,18.78,-450.37],n:[-.7564,.6542],w:4.23,h:.66,board:`fronts.awnRed`,ink:`light`,face:`sans`},{place:`n370934384`,name:`Hokie House Restaurant`,of:[`w32940214`,`322 N Main St`,0],tile:`2_-2`,at:[581.76,16.82,-415.13],n:[-.7461,.6659],w:3.54,h:.62,board:`fronts.awnOrange`,ink:`dark`,face:`sans`},{place:`n937046994`,name:`Sharkey's`,of:[`w32935287`,`220 N Main St`,0],tile:`2_-2`,at:[621.76,11.67,-333.78],n:[-.7654,.6435],w:3.53,h:.62,board:`fronts.awnYellow`,ink:`dark`,face:`serif`},{place:`n937028542`,name:`Sugar Magnolia`,of:[`w1454076410`,`102 N Main St`,0],tile:`2_-1`,at:[718.36,14.06,-219.69],n:[-.7682,.6402],w:5.26,h:.62,board:`fronts.greyStone`,ink:`dark`,face:`sans`},{place:`w54789333`,name:`The Blacksburg Tavern`,of:[`w54789333`,`105 S Main St`,1],tile:`2_-1`,at:[760.73,15.91,-175.46],n:[-.7526,.6585],w:2.32,h:.66,board:`fronts.white`,ink:`dark`,face:`sans`},{place:`w54789331`,name:`Cabo Fish Taco`,of:[`w54789331`,`117 S Main St`,2],tile:`3_-1`,at:[797.3,14.83,-129.21],n:[-.7498,.6616],w:3.17,h:.6,board:`fronts.white`,ink:`dark`,face:`sans`},{place:`n13093327105`,name:`Namaste Kitchen`,of:[`w1451486546`,`239 N Main`,1],tile:`2_-2`,at:[606.6,10.93,-326.25],n:[.7663,-.6425],w:4.76,h:.66,board:`fronts.white`,ink:`dark`,face:`sans`},{place:`n937022723`,name:`Joe’s Diner`,of:[`w1451486553`,`221 N Main`,1],tile:`2_-2`,at:[621.46,10.72,-308.28],n:[.7641,-.6451],w:3.43,h:.62,board:`fronts.board`,ink:`dark`,face:`sans`},{place:`n937028891`,name:`Campus Emporium`,of:[`w1451486554`,`207 N Main`,0],tile:`2_-2`,at:[641.58,11.1,-285.07],n:[.7583,-.6519],w:4.76,h:.66,board:`fronts.brownRed`,ink:`light`,face:`serif`},{place:`n937066162`,name:`Champs Sportsbar & Cafe`,of:[`w1451287487`,`111 N Main`,0],tile:`2_-1`,at:[704.86,14.26,-212.8],n:[.7526,-.6585],w:2.14,h:.66,board:`fronts.greyGreen`,ink:`dark`,face:`serif`},{place:`w1386665531`,name:`Benny Marzano's Pizza`,of:[`w1386665531`],tile:`2_-1`,at:[607.69,10.47,-210.96],n:[-.6463,-.7631],w:4.56,h:.5,board:`trim.light`,ink:`dark`,face:`sans`},{place:`n359637620`,name:`The Cellar`,of:[`w32935280`],tile:`2_-2`,at:[630.86,11.93,-360.83],n:[.632,.7749],w:2.38,h:.5,board:`trim.other`,ink:`dark`,face:`sans`},{place:`n937083095`,name:`Rivermill Bar and Grill`,of:[`w1451486547`],tile:`2_-2`,at:[551.7,8.99,-251.56],n:[-.7652,.6438],w:4.95,h:.5,board:`fronts.limestone`,ink:`dark`,face:`sans`},{place:`n937004786`,name:`The Little Bookworm`,of:[`w54788999`],tile:`3_0`,at:[958.17,23.56,55.3],n:[-.7494,.6621],w:4.16,h:.5,board:`trim.other`,ink:`dark`,face:`sans`},{place:`n570170276`,name:`Chantilly Lace`,of:[`w51326940`],tile:`-5_-4`,at:[-1070.97,18.64,-1001.11],n:[-.383,-.9237],w:3.17,h:.5,board:`trim.light`,ink:`dark`,face:`sans`},{place:`n936998830`,name:`India Garden`,of:[`w78473602`],tile:`0_-4`,at:[34.15,12.76,-787.13],n:[.6167,.7872],w:2.78,h:.5,board:`trim.light`,ink:`dark`,face:`sans`},{place:`n937036772`,name:`Sushi Factory`,of:[`r1723733`],tile:`-5_-3`,at:[-1068.86,17.32,-702.68],n:[.9235,-.3837],w:2.97,h:.5,board:`trim.light`,ink:`dark`,face:`sans`},{place:`n937060450`,name:`Pupuseria Mari 2`,of:[`w289406980`],tile:`7_4`,at:[1959.7,35.43,1155.8],n:[-.9687,.2483],w:3.57,h:.5,board:`trim.other`,ink:`dark`,face:`sans`},{place:`n937095738`,name:`El Rodeo Restaurant`,of:[`w54787820`],tile:`7_6`,at:[1867.96,25.26,1603.39],n:[.4239,-.9057],w:4.16,h:.5,board:`trim.light`,ink:`dark`,face:`sans`},{place:`n937107931`,name:`Ocean Samurai`,of:[`w54787813`],tile:`7_6`,at:[1828.06,25.26,1647.35],n:[.9419,-.3359],w:2.97,h:.5,board:`trim.other`,ink:`dark`,face:`sans`},{place:`n9831157417`,name:`Kuma Moon`,of:[`r1723738`],tile:`-5_-3`,at:[-1009.89,15.49,-564.93],n:[.9288,-.3706],w:2.18,h:.5,board:`trim.light`,ink:`dark`,face:`serif`},{place:`n13021587939`,name:`Hello Bagel`,of:[`w54787398`],tile:`7_5`,at:[1814.95,28.63,1329.02],n:[.9351,-.3543],w:2.58,h:.5,board:`trim.light`,ink:`dark`,face:`sans`},{place:`w54782261`,name:`Hethwood Market`,of:[`w54782261`],tile:`-9_2`,at:[-2284.98,7.66,669.54],n:[-.4571,-.8894],w:2.89,h:.42,board:`trim.light`,ink:`dark`,face:`sans`},{place:`n14006279525`,name:`The Hatch`,of:[`w784604643`],tile:`7_6`,at:[1926.14,25.39,1561.35],n:[.9712,-.2384],w:2.18,h:.5,board:`trim.other`,ink:`dark`,face:`sans`},{place:`w778973074`,name:`Eastern Divide`,of:[`w778973074`],tile:`11_16`,at:[2832.66,21.88,4109.62],n:[.9257,-.3782],w:3.17,h:.5,board:`trim.light`,ink:`dark`,face:`serif`},{place:`w1293788516`,name:`622 North`,of:[`w1293788516`],tile:`0_-3`,at:[235.22,23.53,-759.87],n:[-.6873,.7263],w:2.18,h:.5,board:`trim.light`,ink:`dark`,face:`serif`},{place:`n937128080`,name:`Vintage Cellar`,of:[`w1537462934`],tile:`6_5`,at:[1801.06,29,1292.05],n:[.9347,-.3554],w:3.17,h:.5,board:`trim.other`,ink:`dark`,face:`sans`},{place:`n937011957`,name:`RunAbout Sports`,of:[`w54787853`],tile:`6_5`,at:[1781.86,26.11,1521.05],n:[.9374,-.3482],w:3.13,h:.66,board:`trim.light`,ink:`dark`,face:`sans`}],rb=192,ib=96,ab=2048,ob=1024,sb=8,cb=.72,lb=.4,ub=.25,db=1.15,fb={serif:`serif`,sans:`sans-serif`},pb=(e,t)=>`600 ${e}px ${fb[t]}`;function mb(e,t,n,r,i){let a=lb*i/cb,o=.94*n,s=t=>Math.min(a,r/(t.length*db),o/Math.max(...t.map(e))),c={lines:[t],px:s([t])};if(c.px*cb>=ub*i)return c;let l=t.split(` `);for(let e=1;e<l.length;e++){let t=[l.slice(0,e).join(` `),l.slice(e).join(` `)],n=s(t);n>c.px&&(c={lines:t,px:n})}return c}function hb(e,t){let n=t?ob:ab,r=e.map((e,t)=>t).sort((t,n)=>e[n].h-e[t].h||t-n);for(let i=Math.min(t?ib:rb,...e.map(e=>n/e.w));;i*=.85){let t=[],a=0,o=0,s=0;for(let c of r){let r=Math.round(e[c].w*i),l=Math.round(e[c].h*i);a+r>n&&(a=0,o+=s+sb,s=0),t[c]=[a,o,r,l],a+=r+sb,s=Math.max(s,l)}let c=1;for(;c<o+s;)c*=2;if(c<=n)return{width:n,height:c,ppm:i,cells:t}}}function gb(e,t){let[n,r]=t.split(`.`);return n===`trim`?e.materials.trim[r][0][0]:e[n][r]}function _b(e,t,n,r){e.width=r.width,e.height=r.height;let i=e.getContext?.(`2d`);return i?(i.textAlign=`center`,n.forEach((e,n)=>{let[a,o,s,c]=r.cells[n];e.board&&(i.fillStyle=gb(t,e.board),i.fillRect(a,o,s,c));let{lines:l,px:u}=mb(t=>(i.font=pb(100,e.face),i.measureText(t).width/100),e.name,s,c,r.ppm);i.font=pb(u,e.face),i.fillStyle=gb(t,`signs.${e.ink}`),l.forEach((e,t)=>i.fillText(e,a+s/2,o+c/2+(t-(l.length-1)/2)*db*u+cb/2*u))}),e):null}function e8({scene:e,style:t,small:n=!1,rows:r=nb,canvas:i=()=>document.createElement(`canvas`)}){let a=new Map,o=new Set;r.forEach((e,t)=>{a.has(e.tile)||a.set(e.tile,[]),a.get(e.tile).push(t)});let s,l;function u(){l=hb(r,n);let a=_b(i(),t,r,l);if(!a)return null;let o=new pn(a);o.flipY=!1,o.premultiplyAlpha=!0,o.anisotropy=n?4:8;let s=new mt,u=r.length;for(let[e,t]of[[`position`,3],[`normal`,3],[`uv`,2],[`aMid`,3]])s.setAttribute(e,new _e(new Float32Array(4*u*t),t));s.setIndex(Array.from({length:u},(e,t)=>[0,1,2,0,2,3].map(e=>4*t+e)).flat());let d=new c(s,function(e){return o_({transparent:!0,premultipliedAlpha:!0,depthWrite:!1,polygonOffset:!0,polygonOffsetFactor:-2,polygonOffsetUnits:-2,uniforms:{uMap:{value:e}},vertexShader:`
      attribute vec3 aMid;
      varying vec2 vAt; varying vec3 vN, vWorld;
      void main() {
        vAt = uv; vN = normal; vWorld = position;
        gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
        if (distance(aMid, cameraPosition) > ${150 .toFixed(1)}) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      }`,fragmentShader:`
      uniform sampler2D uMap;
      varying vec2 vAt; varying vec3 vN, vWorld;
      void main() {
        vec4 t = texture2D(uMap, vAt);
        if (t.a < 0.01) discard;
        vec3 albedo = sRGBTransferEOTF(vec4(t.rgb / t.a, 1.0)).rgb;
        gl_FragColor = vec4(rlShade(albedo, normalize(vN), vWorld, 1.0), 1.0);
        #include <colorspace_fragment>
        gl_FragColor = vec4(rlDither(gl_FragColor.rgb) * t.a, t.a);
      }`})}(o));return d.name=`signs`,d.frustumCulled=!1,e.add(d),d}function d(){let e=[...o].flatMap(e=>a.get(e)),{position:t,normal:n,uv:i,aMid:c}=s.geometry.attributes;e.forEach((e,a)=>{let{at:[o,s,u],n:[d,f],w:p,h:m}=r[e],[h,g,_,v]=l.cells[e];[[-1,-1],[1,-1],[1,1],[-1,1]].forEach(([e,r],y)=>{let b=4*a+y;t.setXYZ(b,o+f*e*p/2,s+r*m/2,u-d*e*p/2),n.setXYZ(b,d,0,f),i.setXY(b,(h+(e>0?_:0))/l.width,(g+(r<0?v:0))/l.height),c.setXYZ(b,o,s,u)})});for(let e of[t,n,i,c])e.needsUpdate=!0;s.geometry.setDrawRange(0,6*e.length),s.visible=e.length>0}return{shown:()=>[...o].flatMap(e=>a.get(e)).map(e=>r[e]),add(e){a.has(e)&&(s===void 0&&(s=u()),s&&(o.add(e),d()))},remove(e){o.delete(e)&&d()},dispose(){s&&=(e.remove(s),s.material.uniforms.uMap.value.dispose(),s.material.dispose(),s.geometry.dispose(),o.clear(),void 0)}}}function t8(e,t){let n=0,r=0;for(let t=0;t<e.length;t+=2)n+=e[t],r+=e[t+1];return dn([t],n/(e.length/2),r/(e.length/2))}function n8(e,t,n){let r=r8(e,t,n),i;do i=r.next();while(!i.done);return i.value}function*r8(e,t,n){let{tx:r,tz:i}=e,o=n.around(r,i),{heightAt:s}=n,c=new Map;for(let t of e.json?.b??[])t.lv&&c.set(t.id,t.lv);o.use(e.roadSurface);let l=new _r;try{for(let r of e.records){if(oe(r.id,t)||!r.rings.length||r.rings[0].length<6)continue;let i=l.n,u,d=(n.fronts?.get(r.id)??[]).map(e=>({entry:e,line:ep(e,r)})).filter(e=>e.line);for(let{line:e}of d)for(let t of e.pieces)yield*o.prepare(t.lx,t.lz),yield*o.prepare(t.rx,t.rz);r=tp(r,d.map(e=>e.entry)),a(l,r,c.get(r.id)||0,(e,t,r)=>{let i=na(e,{height:t,lv:r,campus:t8(e.rings[0],n.campus)});return d.length&&(i={...np(i,d.map(e=>e.entry)),band:null}),u={...i,wall:[...i.wall],roof:[...i.roof],trim:[...i.trim]},l.begin(u),u});let f=rl(s,e.roadSurface,r.base),p=fo(r,o,f),m=d.filter(({entry:e})=>e.cornice!==`none`||e.top!=null||e.pediment).flatMap(e=>e.line.pieces),h=uu(l,r,u,p,{heightAt:f,records:o.records,plain:n.plain,detail:n.detail,skip:m});h&&l.setDoor(i,h);let g=(e,t)=>o.paving(e,t,s(e,t)),_=n.report&&[];for(let{entry:e,line:t}of d){let a=d.filter(e=>e.line!==t&&e.entry.top!=null).flatMap(e=>e.line.pieces),o=_&&[];ch(l,i,r,e,u,{paving:g,detail:n.detail,line:t,others:a,spaces:o}),_?.push({entry:e,spaces:o})}n.report?.(r,{dress:u,door:h,fronts:_}),l.setGround(i,s),yield}let r=l.empty?new de:l.mesh(n.material);return r.userData.cast=!0,r}finally{l.release()}}async function i8(e,t){let n=new Blob([await g(e,`leaves.webp`,t)],{type:`image/webp`}),r=await createImageBitmap(n,{colorSpaceConversion:`none`,premultiplyAlpha:`none`});if(r.width!==r.height)throw Error(`${e} is ${r.width} x ${r.height}`);let i=new x(r);return i.colorSpace=ee,i.flipY=!1,i.needsUpdate=!0,i}var a8=[500,1500],o8=3;async function s8(e){for(let t=0;;t++)try{return await e()}catch(e){if(e.stalled||t===a8.length)throw e;await new Promise(e=>setTimeout(e,a8[t]))}}function c8(e,t,n,r,i){return{heightAt:e.groundFrom(t.heights),around:fa(t),campus:n.campus,plain:n.plainGround,detail:r,material:i,fronts:_f(t_)}}async function l8({base:e,store:t,config:n,profileName:r,renderer:i,scene:a,nearRadius:o,start:s,onError:l}){let u=r===`smooth`?0:1,d=eb({fetchTile:t.fetchTile,has:t.has}),f=(n,r,i)=>s8(()=>uv(`${e}materials/${n}`,r,i,t.idleLimitMs)),[p,m,h]=await Promise.all([f(`walls.webp`,u?4:1,10),f(`ground.webp`,u?8:4,5),s8(()=>i8(`${e}materials/leaves.webp`,t.idleLimitMs)),tb(d,t,s[0],s[1],1,s8)]);i_(I);let g=pv(p,u),v=c8(t,d,n,u,g),{around:y}=v,b=o2(I,u,pv(p,u,{surface:!0})),x=e=>(!e.records?.length&&e.json&&(e.records=ie(e.json,e.tx,e.tz,t.heightAt)),e),S=d6(t,I),C=i6(I,!1,m),w=o_({vertexColors:!0,vertexShader:r6,fragmentShader:`
      varying vec3 vWorld;
      void main() {
        gl_FragColor = vec4(rlTone(rlHaze(vWorld - cameraPosition)), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`}),T=function(e){let t=new c(new _(7e3,32,16),o_({side:1,depthWrite:!1,defines:e?{SHADED:1}:{},vertexShader:`
      varying vec3 vDir;
      void main() { vDir = position; // at the far plane, so that it stands behind land that is farther off than the dome
        gl_Position = (projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0)).xyww; }`,fragmentShader:`
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float y = max(d.y, 0.0);
        // where the line of sight meets a flat layer of cloud, rounded off so that the horizon is not stretched without end
        vec2 p = d.xz / (y + 0.17);
        vec2 at = p * 0.075 + vec2(0.31, 0.57);
        // cloud lies higher up the sky than a point exactly when the point is on its underside
        vec2 above = at - p * 0.022 - uSunDir.xz * 0.008;
        vec3 fine = texture(uNoise, p * 0.27).rgb - 0.5;
        vec2 warp = fine.rg * 0.045;
        float billow = fine.b * 0.34;
        float f = texture(uNoise, at + warp).r + billow;
        #ifdef SHADED
        float over = texture(uNoise, above + warp).r + billow * 0.6;
        float thick = smoothstep(0.51, 0.64, over) * 0.85 + smoothstep(0.62, 0.78, f) * 0.15;
        #else
        float thick = smoothstep(0.57, 0.76, f);
        #endif
        float high = smoothstep(0.02, 0.34, fine.g + (f - 0.5) * 0.3);
        float cover = smoothstep(0.535, 0.665, f) * smoothstep(0.02, 0.17, y);

        vec3 c = rlSky(d);
        float sun = dot(d, uSunDir);
        // thin high cloud first: the low cloud is in front of it
        c = mix(c, uSkyAmb * 0.75 + uSunCol * 0.12, high * 0.22 * smoothstep(0.04, 0.3, y));
        c += uSunCol * (8.0 * smoothstep(0.99993, 0.99998, sun)) * (1.0 - cover);
        vec3 bright = uSunCol * 0.36 + uSkyAmb * 0.85, shade = uSkyAmb * 0.46 + uGroundAmb * 0.12;
        vec3 cloud = mix(bright, shade, thick);
        cloud += uSunCol * (0.25 * pow(max(sun, 0.0), 12.0) * (1.0 - thick));
        // far cloud is seen through more air
        cloud = mix(rlHaze(d), cloud, smoothstep(-0.05, 0.3, y));
        c = mix(c, cloud, cover * 0.95);
        gl_FragColor = vec4(rlTone(c), 1.0);
        #include <colorspace_fragment>
        gl_FragColor.rgb = rlDither(gl_FragColor.rgb);
      }`}));return t.renderOrder=10,t.frustumCulled=!1,{mesh:t,update:e=>t.position.copy(e)}}(u),E=h6((e,n,r)=>k(e,n,r,t.heightAt,t.surfacesNear(e,n))),D=i4(i,a,r),O=l0({sheet:m,near:d.near,plain:n.plainGround,upload:e=>i.initTexture(e),onError:l}),ee=tv(m,I,u),A=n6({scene:a,atlas:h,heightAt:t.heightAt,profileName:r});nn(l_),ge(C),ln({...I.palette,...I.farCover,road:new P(I.ground.asphalt).multiplyScalar(.92)}),a.add(S);let j=!1,M=e=>({...e,dispose:t=>{e.dispose(t),D.dirty()}}),te=(e,t)=>n8(x(e),t,v),ne=e8({scene:a,style:I,small:u===0||globalThis.matchMedia?.(`(pointer: coarse)`).matches}),re=(e,t)=>(t.userData.tile=ce(e.tx,e.tz),t);return{material:g,roadMaterial:ee,shadowDirty:()=>D.dirty(),dress:b,layer:(e=new Set)=>M({name:`buildings`,build:t=>re(t,te(t,e)),*pieces(t){return re(t,yield*r8(x(t),e,v))},dispose:e=>{ne.remove(e.userData.tile),e.geometry&&e.geometry.dispose()}}),signs:ne.shown,fallback:te,ground:M(O),trees:M(A.layer),sky:T,blob:E,avatarMaterial:u_,people:{material:s2,spot:p2},floorMaterial:w,needs:d.need,onCentre(e,t){for(let n of[d,y,O])n.forget(e,t,o+o8)},tileReady(e){A.show(ce(e.tx,e.tz)),ne.add(ce(e.tx,e.tz)),D.dirty()},frame(e,t,n,r=!1,i=null){A.seeTo(i);let a=A.update(t.position);E.update(e),D.follow(e.x,e.y,e.z),a&&j&&!r||(D.update(e.x,e.y,e.z,n,performance.now(),{force:r||!j,before:A.cast}),j=!0)},settled:()=>O.idle(),shadowStats:D.stats}}export{n8 as buildRealisticTile,l8 as loadRealistic,r8 as realisticPieces,c8 as tileContext};