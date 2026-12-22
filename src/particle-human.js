// ParticleHuman — original GPU particle digital human (user approved
// integration 2026-12-15). Samples a skinned GLB humanoid surface into
// luminous particles; avatar-holo3d.js stage controller isay center
// stage mein chalata hai, solid hologram ke saath toggle par.
// Inspiration only from Stonic's publicly visible particle avatar
// concept; no proprietary code.
import * as THREE from "three";

export const PARTICLE_QUALITY = { low: 20000, balanced: 50000, high: 90000 };
// Region ids: 0 body, 1 face/head, 2 eyes, 3 hair-ish (top of head), 4 outfit
const REGION_WEIGHT = { AvatarHead: 6.0, AvatarLeftEyeball: 4.0, AvatarRightEyeball: 4.0,
  AvatarEyelashes: 6.0, AvatarTeethUpper: 0.4, AvatarTeethLower: 0.4,
  AvatarBody: 1.0, outfit_top: 0.85, outfit_bottom: 0.35 };
// outfit_shoes excluded (below waist framing). Outfit meshes ARE sampled so
// shoulders/chest/arms silhouette stays anatomical, but particles carry no
// clothing texture/colour, so no T-shirt/sweater is recognizable.

function mulberry(seed){return()=>{seed|=0;seed=seed+0x6D2B79F5|0;let t=Math.imul(seed^seed>>>15,1|seed);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296;};}

export function sampleModel(root, total, seed=7){
  const rand = mulberry(seed), meshes = [];
  root.updateMatrixWorld(true);
  root.traverse(o=>{ if(o.isSkinnedMesh && REGION_WEIGHT[o.name]!==undefined) meshes.push(o); });
  // collect triangles with area * region weight
  const tris = []; let weightSum = 0;
  for(const m of meshes){
    const g = m.geometry, pos = g.attributes.position, nor = g.attributes.normal,
      si = g.attributes.skinIndex, sw = g.attributes.skinWeight, idx = g.index.array;
    const morphs = {};
    for(const name of ["eyeBlinkLeft","eyeBlinkRight","jawOpen","aa","mouthSmileLeft","mouthSmileRight"]){
      const i = m.morphTargetDictionary?.[name];
      if(i!==undefined && g.morphAttributes.position?.[i]) morphs[name]=g.morphAttributes.position[i];
    }
    const w = REGION_WEIGHT[m.name];
    const region = m.name.includes("Eyeball")?2 : m.name==="AvatarHead"?1 : m.name.startsWith("outfit")?4:0;
    for(let t=0;t<idx.length;t+=3){
      const a=idx[t],b=idx[t+1],c=idx[t+2];
      const ax=pos.getX(a),ay=pos.getY(a),az=pos.getZ(a);
      const ux=pos.getX(b)-ax,uy=pos.getY(b)-ay,uz=pos.getZ(b)-az;
      const vx=pos.getX(c)-ax,vy=pos.getY(c)-ay,vz=pos.getZ(c)-az;
      const area=0.5*Math.hypot(uy*vz-uz*vy,uz*vx-ux*vz,ux*vy-uy*vx);
      if(area<=0) continue;
      // fade outfit_bottom below waist: skip deep lower-body triangles
      if(m.name==="outfit_bottom" && (ay+pos.getY(b)+pos.getY(c))/3 < 0.86) continue;
      const tw = area*w; weightSum += tw;
      tris.push({m,pos,nor,si,sw,morphs,a,b,c,tw,region});
    }
  }
  const P=new Float32Array(total*3), N=new Float32Array(total*3),
    SI=new Float32Array(total*4), SW=new Float32Array(total*4),
    blink=new Float32Array(total*3), jaw=new Float32Array(total*3),
    size=new Float32Array(total), sd=new Float32Array(total), reg=new Float32Array(total);
  // cumulative weights for area-proportional picking
  const cum=new Float64Array(tris.length); let acc=0;
  tris.forEach((t,i)=>{acc+=t.tw;cum[i]=acc;});
  for(let i=0;i<total;i++){
    let lo=0,hi=tris.length-1; const r=rand()*acc;
    while(lo<hi){const mid=(lo+hi)>>1; if(cum[mid]<r)lo=mid+1;else hi=mid;}
    const t=tris[lo];
    let u=rand(),v=rand(); if(u+v>1){u=1-u;v=1-v;}
    const w0=1-u-v, vs=[t.a,t.b,t.c], ws=[w0,u,v];
    for(let k=0;k<3;k++){
      let p=0,n=0,bl=0,jw=0;
      for(let q=0;q<3;q++){
        p+=ws[q]*t.pos.array[vs[q]*3+k]; n+=ws[q]*t.nor.array[vs[q]*3+k];
        const bm=t.morphs[k===0?"eyeBlinkLeft":"eyeBlinkLeft"], jm=t.morphs.jawOpen||t.morphs.aa;
        if(bm) bl+=ws[q]*bm.array[vs[q]*3+k];
        if(jm) jw+=ws[q]*jm.array[vs[q]*3+k];
      }
      P[i*3+k]=p; N[i*3+k]=n; blink[i*3+k]=bl; jaw[i*3+k]=jw;
    }
    // skinning from nearest vertex (dominant influence set)
    const nv = ws[0]>=ws[1]&&ws[0]>=ws[2]?t.a:ws[1]>=ws[2]?t.b:t.c;
    for(let k=0;k<4;k++){ SI[i*4+k]=t.si.array[nv*4+k]; SW[i*4+k]=t.sw.array[nv*4+k]; }
    // hair region: top of head gets brighter smaller particles
    let region=t.region;
    if(region===1 && P[i*3+1]>1.66) region=3;
    reg[i]=region; sd[i]=rand();
    size[i]=(region===2?1.5:region===1?1.15:region===3?0.9:1.0)*(0.75+rand()*0.6);
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute("position",new THREE.BufferAttribute(P,3));
  geo.setAttribute("aNormal",new THREE.BufferAttribute(N,3));
  geo.setAttribute("aSkinIndex",new THREE.BufferAttribute(SI,4));
  geo.setAttribute("aSkinWeight",new THREE.BufferAttribute(SW,4));
  geo.setAttribute("aBlink",new THREE.BufferAttribute(blink,3));
  geo.setAttribute("aJaw",new THREE.BufferAttribute(jaw,3));
  geo.setAttribute("aSize",new THREE.BufferAttribute(size,1));
  geo.setAttribute("aSeed",new THREE.BufferAttribute(sd,1));
  geo.setAttribute("aRegion",new THREE.BufferAttribute(reg,1));
  return geo;
}

const VERT=`
attribute vec3 aNormal; attribute vec4 aSkinIndex; attribute vec4 aSkinWeight;
attribute vec3 aBlink; attribute vec3 aJaw;
attribute float aSize; attribute float aSeed; attribute float aRegion;
uniform mat4 uBones[80]; uniform float uTime,uBlink,uJaw,uEnergy,uPixelRatio;
varying float vRegion; varying float vSeed; varying float vFade; varying float vGlow;
mat4 skinMat(){ mat4 m=mat4(0.0);
  m+=uBones[int(aSkinIndex.x)]*aSkinWeight.x; m+=uBones[int(aSkinIndex.y)]*aSkinWeight.y;
  m+=uBones[int(aSkinIndex.z)]*aSkinWeight.z; m+=uBones[int(aSkinIndex.w)]*aSkinWeight.w; return m; }
void main(){
  vec3 p = position + aBlink*uBlink + aJaw*uJaw;
  // subtle organic drift, stronger away from face so features stay crisp
  float drift = aRegion>0.5&&aRegion<2.5 ? 0.0012 : 0.0035;
  p += drift*vec3(sin(uTime*0.9+aSeed*40.0),cos(uTime*0.7+aSeed*31.0),sin(uTime*0.8+aSeed*23.0));
  vec4 wp = modelMatrix * skinMat() * vec4(p,1.0);
  vec3 wn = normalize(mat3(modelMatrix)*mat3(skinMat())*aNormal);
  vec3 viewDir = normalize(cameraPosition - wp.xyz);
  float fres = pow(1.0-abs(dot(wn,viewDir)),2.0);
  vGlow = 0.45+0.55*fres+uEnergy*0.35;
  vFade = smoothstep(0.78,1.02,wp.y)*0.75+0.25; // dissolve below waist
  vRegion=aRegion; vSeed=aSeed;
  vec4 mv = viewMatrix*wp;
  gl_PointSize = aSize*uPixelRatio*(2.6/-mv.z)*(1.0+uEnergy*0.25);
  gl_Position = projectionMatrix*mv;
}`;
const FRAG=`
precision highp float;
uniform float uTime,uEnergy; uniform vec3 uTint;
varying float vRegion; varying float vSeed; varying float vFade; varying float vGlow;
void main(){
  vec2 d=gl_PointCoord-0.5; float r2=dot(d,d);
  if(r2>0.25) discard;
  float soft=smoothstep(0.25,0.02,r2);
  vec3 cyan=vec3(0.05,0.75,1.0), blue=vec3(0.02,0.25,0.95),
       white=vec3(0.85,0.97,1.0), violet=vec3(0.45,0.25,0.95);
  vec3 col=mix(blue,cyan,0.35+0.45*vGlow);
  col=mix(col,uTint,0.30); // state rang (avatar-state profile)
  if(vRegion>2.5&&vRegion<3.5) col=mix(col,violet,0.35);       // hair
  if(vRegion>1.5&&vRegion<2.5) col=mix(col,white,0.75);        // eyes bright
  if(vRegion>0.5&&vRegion<1.5) col=mix(col,white,0.28);        // face readable
  float tw=0.85+0.15*sin(uTime*2.0+vSeed*60.0);
  float a=soft*vFade*tw*(0.55+0.45*vGlow);
  gl_FragColor=vec4(col*(0.75+0.6*vGlow+uEnergy*0.4),a);
}`;

export class ParticleHuman{
  constructor(root,{quality="balanced"}={}){
    this.root=root; this.skeleton=null;
    root.traverse(o=>{ if(o.isSkinnedMesh&&!this.skeleton) this.skeleton=o.skeleton; });
    const count=PARTICLE_QUALITY[quality]||PARTICLE_QUALITY.balanced;
    this.geometry=sampleModel(root,count);
    this.count=count;
    this.uniforms={ uBones:{value:Array.from({length:80},()=>new THREE.Matrix4())},
      uTime:{value:0},uBlink:{value:0},uJaw:{value:0},uEnergy:{value:0},
      uTint:{value:new THREE.Color(0x00d9ff)},
      uPixelRatio:{value:Math.min(globalThis.devicePixelRatio||1,2)} };
    this.material=new THREE.ShaderMaterial({vertexShader:VERT,fragmentShader:FRAG,
      uniforms:this.uniforms,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending});
    this.points=new THREE.Points(this.geometry,this.material);
    this.points.frustumCulled=false;
    this.state="idle"; this.energy=0;
  }
  setState(s,tint){this.state=s;
    if(tint) this.uniforms.uTint.value.set(tint);}
  setPixelRatio(r){this.uniforms.uPixelRatio.value=r;}
  // jaw 0..1 from assistant-audio amplitude (approximation, not phoneme timing)
  update(t,jaw=0){
    const u=this.uniforms; u.uTime.value=t;
    // blink every ~3.4s, 140ms close
    const bt=t%3.4; u.uBlink.value=bt<0.14?Math.sin(bt/0.14*Math.PI):0;
    const jawTarget=this.state==="speaking"?jaw:0;
    // interrupted/awaaz band: munh foran band, naram intezar nahi
    u.uJaw.value+= (jawTarget-u.uJaw.value)*(jawTarget>u.uJaw.value?0.45:0.85);
    if(u.uJaw.value<0.001) u.uJaw.value=0;
    const ENERGY={speaking:0.8,thinking:0.55,listening:0.4,working:0.65,
      approval:0.35,done:0.5,offline:0.05,idle:0.15};
    const target=ENERGY[this.state]??0.15;
    this.energy+=(target-this.energy)*0.05; u.uEnergy.value=this.energy;
    if(this.skeleton){
      this.skeleton.update();
      const bm=this.skeleton.boneMatrices, arr=u.uBones.value;
      for(let i=0;i<Math.min(80,this.skeleton.bones.length);i++)
        arr[i].fromArray(bm,i*16);
    }
  }
  dispose(){this.geometry.dispose();this.material.dispose();}
}
