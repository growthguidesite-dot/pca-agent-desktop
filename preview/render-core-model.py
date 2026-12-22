import json,struct,io,math
import numpy as np
from PIL import Image,ImageDraw,ImageFont,ImageFilter

P='/home/hatch/workspace/projects/pca-agent/web-desktop/'
d=open(P+'preview/models/nova.glb','rb').read()
ln=struct.unpack('<I',d[12:16])[0]; j=json.loads(d[20:20+ln])
off=20+ln; bln=struct.unpack('<I',d[off:off+4])[0]; buf=d[off+8:off+8+bln]
def acc(i):
 a=j['accessors'][i]; bv=j['bufferViews'][a['bufferView']]
 dt={5126:np.float32,5123:np.uint16,5125:np.uint32,5121:np.uint8}[a['componentType']]
 n={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}[a['type']]
 arr=np.frombuffer(buf,dtype=dt,count=a['count']*n,offset=bv.get('byteOffset',0)+a.get('byteOffset',0))
 return arr.reshape(a['count'],n).astype(np.float64) if dt==np.float32 else arr.reshape(a['count'],n)
def quat_m(q):
 x,y,z,w=q; return np.array([[1-2*(y*y+z*z),2*(x*y-z*w),2*(x*z+y*w)],[2*(x*y+z*w),1-2*(x*x+z*z),2*(y*z-x*w)],[2*(x*z-y*w),2*(y*z+x*w),1-2*(x*x+y*y)]])
nodes=j['nodes']; parent={}
for i,n in enumerate(nodes):
 for c in n.get('children',[]): parent[c]=i
def local_m(n):
 M=np.eye(4)
 if 'matrix' in n: return np.array(n['matrix']).reshape(4,4).T
 R=quat_m(n.get('rotation',[0,0,0,1])); S=np.diag(n.get('scale',[1,1,1]))
 M[:3,:3]=R@S; M[:3,3]=n.get('translation',[0,0,0]); return M
# rotate arms down: extra local Z rotation on arm bones
extra={}
for i,n in enumerate(nodes):
 if n.get('name') in ('LeftArm','RightArm'):
  a=-1.15 if n['name']=='LeftArm' else 1.15
  Rz=np.eye(4); Rz[:3,:3]=[[math.cos(a),-math.sin(a),0],[math.sin(a),math.cos(a),0],[0,0,1]]
  extra[i]=Rz
world={}
def wm(i):
 if i in world: return world[i]
 M=local_m(nodes[i])
 if i in parent: M=wm(parent[i])@M
 if i in extra:
  p=M[:3,3].copy(); T=np.eye(4); T[:3,3]=p; Ti=np.eye(4); Ti[:3,3]=-p
  M=T@extra[i]@Ti@M
 world[i]=M; return M
for i in range(len(nodes)): wm(i)
# textures
texs=[]
for im in j.get('images',[]):
 bv=j['bufferViews'][im['bufferView']]
 raw=buf[bv.get('byteOffset',0):bv.get('byteOffset',0)+bv['byteLength']]
 texs.append(np.asarray(Image.open(io.BytesIO(raw)).convert('RGB')).astype(np.float64)/255)
def mat_tex(mi):
 m=j['materials'][mi]; pbr=m.get('pbrMetallicRoughness',{})
 if 'baseColorTexture' in pbr:
  return texs[j['textures'][pbr['baseColorTexture']['index']]['source']]
 return None

W,H=1200,1500
# background
yy,xx=np.mgrid[0:H,0:W]
r2=((xx-600)/620)**2+((yy-560)/820)**2
bg=np.zeros((H,W,3))
for c,(a,b) in enumerate([(8,1),(30,4),(92,14)]):
 bg[:,:,c]=(a*np.exp(-r2*1.6)+b)/255
r3=((xx-920)/520)**2+((yy-340)/620)**2
bg[:,:,0]+=0.10*np.exp(-r3*1.8); bg[:,:,2]+=0.16*np.exp(-r3*1.8)
r4=((xx-240)/460)**2+((yy-980)/700)**2
bg[:,:,1]+=0.05*np.exp(-r4*1.8); bg[:,:,2]+=0.12*np.exp(-r4*1.8)
img=(np.clip(bg,0,1)*255).astype(np.uint8)
zbuf=np.full((H,W),1e9); col=np.zeros((H,W,3)); alpha=np.zeros((H,W))
# camera chest-up
cam=np.array([0.42,1.64,1.45]); look=np.array([0,1.42,0]); fov=math.radians(36)
fwd=(look-cam); fwd/=np.linalg.norm(fwd); right=np.cross(fwd,[0,1,0]); right/=np.linalg.norm(right); up=np.cross(right,fwd)
stage_x0,stage_x1=0,1200; sw=stage_x1-stage_x0
focal=(H/2)/math.tan(fov/2)
light=np.array([0.45,0.65,0.62]); light/=np.linalg.norm(light)
tris_all=[]
for ni,n in enumerate(nodes):
 if 'mesh' not in n: continue
 mesh=j['meshes'][n['mesh']]
 skin=j['skins'][n['skin']] if 'skin' in n else None
 if skin:
  ibm=acc(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)
  jm=np.stack([world[jt]@ibm[k] for k,jt in enumerate(skin['joints'])])
 for prim in mesh['primitives']:
  pos=acc(prim['attributes']['POSITION']).copy(); nor=acc(prim['attributes']['NORMAL'])
  names=mesh.get('extras',{}).get('targetNames',[])
  for nm,w in [('mouthSmileLeft',.28),('mouthSmileRight',.28),('browInnerUp',.15),('cheekSquintLeft',.15),('cheekSquintRight',.15)]:
   if nm in names and 'targets' in prim:
    ti=names.index(nm)
    if ti<len(prim['targets']) and 'POSITION' in prim['targets'][ti]:
     pos=pos+acc(prim['targets'][ti]['POSITION'])*w
  uv=acc(prim['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in prim['attributes'] else np.zeros((len(pos),2))
  idx=acc(prim['indices']).flatten().astype(int)
  if skin:
   jts=acc(prim['attributes']['JOINTS_0']).astype(int); wts=acc(prim['attributes']['WEIGHTS_0'])
   M=np.einsum('nk,nkij->nij',wts,jm[jts])
   pos=np.einsum('nij,nj->ni',M[:,:3,:3],pos)+M[:,:3,3]
   nor=np.einsum('nij,nj->ni',M[:,:3,:3],nor)
  else:
   M=world[ni]; pos=pos@M[:3,:3].T+M[:3,3]; nor=nor@M[:3,:3].T
  nor/= (np.linalg.norm(nor,axis=1,keepdims=True)+1e-9)
  tex=mat_tex(prim['material']) if 'material' in prim else None
  mname=j['materials'][prim['material']].get('name','') if 'material' in prim else ''
  tris_all.append((pos,nor,uv,idx,tex,mname))

# custom sculpted energy torso (kapray ki geometry istemal nahi)
prof=[(1.52,0.070,0.060),(1.485,0.115,0.085),(1.465,0.140,0.095),(1.43,0.175,0.100),(1.395,0.205,0.110),(1.35,0.225,0.120),(1.29,0.230,0.125),(1.21,0.215,0.120),(1.13,0.190,0.110),(1.05,0.155,0.095)]
NU=64; verts=[]; norms=[]
for (yy,rx,rz) in prof:
 for iu in range(NU):
  a=iu/NU*2*math.pi; x=math.sin(a)*rx; z=math.cos(a)*rz+0.005
  verts.append([x,yy,z]); n=np.array([math.sin(a)/rx,0.25,math.cos(a)/rz]); norms.append(n/np.linalg.norm(n))
verts=np.array(verts); norms=np.array(norms); faces=[]
for iv in range(len(prof)-1):
 for iu in range(NU):
  a=iv*NU+iu; b=iv*NU+(iu+1)%NU; c=(iv+1)*NU+iu; d2=(iv+1)*NU+(iu+1)%NU
  faces += [a,c,b, b,c,d2]
tris_all.append((verts,norms,np.zeros((len(verts),2)),np.array(faces),None,'EnergyTorso'))
for pos,nor,uv,idx,tex,mname in tris_all:
 if 'Cornea' in mname or 'Eyelashes' in mname or mname.startswith('outfit') or mname=='AvatarBody': continue
 rel=pos-cam; zc=rel@fwd; xc=rel@right; yc=rel@up
 sx=stage_x0+sw/2+xc/zc*focal; sy=H/2-yc/zc*focal
 T=idx.reshape(-1,3)
 for t in T:
  if (zc[t]<=0.05).any(): continue
  x0,x1=int(max(stage_x0,sx[t].min())),int(min(stage_x1-1,sx[t].max()))
  y0,y1=int(max(0,sy[t].min())),int(min(H-1,sy[t].max()))
  if x1<x0 or y1<y0 or x1-x0>700 or y1-y0>700: continue
  xs,ys=np.meshgrid(np.arange(x0,x1+1),np.arange(y0,y1+1))
  (ax,ay),(bx,by),(cx,cy)=[(sx[k],sy[k]) for k in t]
  den=(by-cy)*(ax-cx)+(cx-bx)*(ay-cy)
  if abs(den)<1e-6: continue
  w0=((by-cy)*(xs-cx)+(cx-bx)*(ys-cy))/den; w1=((cy-ay)*(xs-cx)+(ax-cx)*(ys-cy))/den; w2=1-w0-w1
  inside=(w0>=0)&(w1>=0)&(w2>=0)
  if not inside.any(): continue
  zz=w0*zc[t[0]]+w1*zc[t[1]]+w2*zc[t[2]]
  sub=zbuf[y0:y1+1,x0:x1+1]; hit=inside&(zz<sub)
  if not hit.any(): continue
  uu=w0*uv[t[0],0]+w1*uv[t[1],0]+w2*uv[t[2],0]
  vv=w0*uv[t[0],1]+w1*uv[t[1],1]+w2*uv[t[2],1]
  nn=w0[...,None]*nor[t[0]]+w1[...,None]*nor[t[1]]+w2[...,None]*nor[t[2]]
  nn/= (np.linalg.norm(nn,axis=2,keepdims=True)+1e-9)
  wy=w0*pos[t[0],1]+w1*pos[t[1],1]+w2*pos[t[2],1]
  if tex is not None:
   th,tw=tex.shape[:2]
   ti=np.clip((vv*th).astype(int),0,th-1); tj=np.clip((uu%1*tw).astype(int),0,tw-1)
   base=tex[ti,tj]
  else: base=np.ones((y1-y0+1,x1-x0+1,3))*.8
  diff=np.clip(nn@light,0,1)[...,None]
  view=np.array([0,0,1.0])
  fres=(1-np.abs(nn@view))**2.3
  is_eye='Eyeball' in mname or 'Cornea' in mname
  lit=base*(0.30+0.85*diff)+np.array([0.0,0.18,0.34])*(0.35+0.65*diff)
  # subtle hologram tint + cyan fresnel + violet rim + scanlines
  holo=np.array([0.10,0.62,0.95])
  mix=0.03 if is_eye else (0.26 if 'AvatarHead' in mname else 0.92)
  lit=lit*(1-mix)+ (holo*(0.25+0.75*diff))*mix
  lit+=np.array([0,0.85,1.0])*fres[...,None]*(0.05 if is_eye else 0.62)
  lit+=np.array([0.45,0.2,0.95])*fres[...,None]*0.30
  flow=0.5+0.5*np.sin(wy*46+np.sin(wy*9)*2.2)
  scan=0.5+0.5*np.sin(wy*340)
  if 'AvatarHead' in mname or is_eye:
   lit*= (1-0.04*scan[...,None]); lit+=np.array([0,0.5,0.8])*scan[...,None]*0.03
  else:
   lit+=np.array([0.05,0.75,1.0])*(flow**3)[...,None]*0.55
   lit+=np.array([0.45,0.25,0.95])*(1-flow)[...,None]*0.10
   lit*= (1-0.10*scan[...,None])
  fade=np.clip((wy-1.24)/0.30,0.0,1)
  base_a=0.96 if 'AvatarHead' in mname or 'Eyeball' in mname else 0.40 if 'outfit' in mname else 0.55
  a=np.full(zz.shape,base_a)*(0.06+0.94*fade)
  csub=col[y0:y1+1,x0:x1+1]; asub=alpha[y0:y1+1,x0:x1+1]
  csub[hit]=lit[hit]; asub[hit]=a[hit]; sub[hit]=zz[hit]

out=img.astype(np.float64)/255
m=alpha>0
out[m]=col[m]*alpha[m][...,None]+out[m]*(1-alpha[m][...,None])
# fine particles around body
rng=np.random.default_rng(7)
for _ in range(260):
 x,y=int(rng.normal(600,300)),int(rng.normal(650,480))
 if 0<x<1200 and 0<y<1500:
  out[max(0,y-1):y+1,max(0,x-1):x+1]+=np.array([0,.25,.35])
im=Image.fromarray((np.clip(out,0,1)*255).astype(np.uint8))
# soft glow composite
glow=im.filter(ImageFilter.GaussianBlur(18))
im=Image.blend(im,Image.blend(im,glow,.55),.35)
dr=ImageDraw.Draw(im,'RGBA')
def font(sz,bold=False):
 p='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf' if bold else '/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
 return ImageFont.truetype(p,sz)
im.convert('RGB').save(P+'screenshots/core-model-preview.png')
print('saved core model')
