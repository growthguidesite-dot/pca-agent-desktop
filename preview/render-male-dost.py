"""Preview A (neutral) + B (hologram) — same complete Nova humanoid, head to waist.
Root-cause fix vs render-core-model.py: AvatarBody + outfit meshes are RENDERED,
no sculpted energy torso / sphere primitive is added."""
import json, struct, io, math
import numpy as np
from PIL import Image, ImageFilter

P = '/home/hatch/workspace/projects/pca-agent/web-desktop/'
d = open(P + 'src/assets/avatar/nova.glb', 'rb').read()
ln = struct.unpack('<I', d[12:16])[0]; j = json.loads(d[20:20+ln])
off = 20+ln; bln = struct.unpack('<I', d[off:off+4])[0]; buf = d[off+8:off+8+bln]

def acc(i):
    a = j['accessors'][i]; bv = j['bufferViews'][a['bufferView']]
    dt = {5126: np.float32, 5123: np.uint16, 5125: np.uint32, 5121: np.uint8}[a['componentType']]
    n = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
    arr = np.frombuffer(buf, dtype=dt, count=a['count']*n,
                        offset=bv.get('byteOffset', 0) + a.get('byteOffset', 0))
    return arr.reshape(a['count'], n).astype(np.float64) if dt == np.float32 else arr.reshape(a['count'], n)

def quat_m(q):
    x, y, z, w = q
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                     [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                     [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

nodes = j['nodes']; parent = {}
for i, n in enumerate(nodes):
    for c in n.get('children', []): parent[c] = i

def local_m(n):
    M = np.eye(4)
    if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
    M[:3, :3] = quat_m(n.get('rotation', [0, 0, 0, 1])) @ np.diag(n.get('scale', [1, 1, 1]))
    M[:3, 3] = n.get('translation', [0, 0, 0]); return M

# pose: arms lowered naturally (~55deg from T-pose), slight forearm bend forward
extra = {}
for i, n in enumerate(nodes):
    nm = n.get('name')
    if nm in ('LeftArm', 'RightArm'):
        a = -0.98 if nm == 'LeftArm' else 0.98
        Rz = np.eye(4); Rz[:3, :3] = [[math.cos(a), -math.sin(a), 0],
                                      [math.sin(a), math.cos(a), 0], [0, 0, 1]]
        extra[i] = Rz
    if nm in ('LeftForeArm', 'RightForeArm'):
        a = -0.18 if nm == 'LeftForeArm' else 0.18
        Rz = np.eye(4); Rz[:3, :3] = [[math.cos(a), -math.sin(a), 0],
                                      [math.sin(a), math.cos(a), 0], [0, 0, 1]]
        extra[i] = Rz

world = {}
def wm(i):
    if i in world: return world[i]
    M = local_m(nodes[i])
    if i in parent: M = wm(parent[i]) @ M
    if i in extra:
        p = M[:3, 3].copy(); T = np.eye(4); T[:3, 3] = p
        Ti = np.eye(4); Ti[:3, 3] = -p
        M = T @ extra[i] @ Ti @ M
    world[i] = M; return M
for i in range(len(nodes)): wm(i)

texs = []
for im in j.get('images', []):
    bv = j['bufferViews'][im['bufferView']]
    raw = buf[bv.get('byteOffset', 0):bv.get('byteOffset', 0)+bv['byteLength']]
    texs.append(np.asarray(Image.open(io.BytesIO(raw)).convert('RGB')).astype(np.float64)/255)

def mat_tex(mi):
    pbr = j['materials'][mi].get('pbrMetallicRoughness', {})
    if 'baseColorTexture' in pbr:
        return texs[j['textures'][pbr['baseColorTexture']['index']]['source']]
    return None

# collect ALL real meshes except shoes (below waist crop anyway)
tris_all = []
for ni, n in enumerate(nodes):
    if 'mesh' not in n: continue
    mesh = j['meshes'][n['mesh']]
    skin = j['skins'][n['skin']] if 'skin' in n else None
    if skin:
        ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        jm = np.stack([world[jt] @ ibm[k] for k, jt in enumerate(skin['joints'])])
    for prim in mesh['primitives']:
        mname = j['materials'][prim['material']].get('name', '') if 'material' in prim else ''
        if mname == 'outfit_shoes': continue
        pos = acc(prim['attributes']['POSITION']).copy()
        nor = acc(prim['attributes']['NORMAL'])
        names = mesh.get('extras', {}).get('targetNames', [])
        for nm, w in []:  # stationary chehra, mouth animation nahi
            if nm in names and 'targets' in prim:
                ti = names.index(nm)
                if ti < len(prim['targets']) and 'POSITION' in prim['targets'][ti]:
                    pos = pos + acc(prim['targets'][ti]['POSITION']) * w
        uv = acc(prim['attributes']['TEXCOORD_0']) if 'TEXCOORD_0' in prim['attributes'] else np.zeros((len(pos), 2))
        idx = acc(prim['indices']).flatten().astype(int)
        if skin:
            jts = acc(prim['attributes']['JOINTS_0']).astype(int)
            wts = acc(prim['attributes']['WEIGHTS_0'])
            M = np.einsum('nk,nkij->nij', wts, jm[jts])
            pos = np.einsum('nij,nj->ni', M[:, :3, :3], pos) + M[:, :3, 3]
            nor = np.einsum('nij,nj->ni', M[:, :3, :3], nor)
        else:
            M = world[ni]; pos = pos @ M[:3, :3].T + M[:3, 3]; nor = nor @ M[:3, :3].T
        if mname == 'AvatarHead':
            t = 2.4  # breeze ka ek lamha, JS shader wala hi mask
            hm = np.clip((pos[:,1]-1.685)/0.105, 0, 1)**2
            hm *= np.clip((0.10-(pos[:,2]-(pos[:,1]-1.70)*0.9))/0.12, 0, 1)
            br = np.sin(t*1.7+pos[:,1]*22+pos[:,0]*14)*.5+np.sin(t*.9+pos[:,0]*9)*.5
            pos = pos.copy(); pos[:,0] += br*0.0035*hm; pos[:,2] += br*0.0022*hm
            pos[:,1] += np.sin(t*1.3+pos[:,0]*18)*0.0016*hm
        nor /= (np.linalg.norm(nor, axis=1, keepdims=True) + 1e-9)
        tex = mat_tex(prim['material']) if 'material' in prim else None
        tris_all.append((pos, nor, uv, idx, tex, mname))

allpos = np.concatenate([t[0] for t in tris_all])
print('posed bbox min', allpos.min(0).round(3), 'max', allpos.max(0).round(3))
print('meshes rendered:', sorted(set(t[5] for t in tris_all)))

W, H = 1400, 1050
cam = np.array([0.0, 1.60, 1.02]); look = np.array([0, 1.55, 0])
fov = math.radians(40)
fwd = (look - cam); fwd /= np.linalg.norm(fwd)
right = np.cross(fwd, [0, 1, 0]); right /= np.linalg.norm(right)
up = np.cross(right, fwd)
focal = (H/2) / math.tan(fov/2)
light = np.array([0.45, 0.65, 0.62]); light /= np.linalg.norm(light)
light2 = np.array([-0.6, 0.25, 0.45]); light2 /= np.linalg.norm(light2)

def render(mode):
    yy, xx = np.mgrid[0:H, 0:W]
    r2 = ((xx-700)/760)**2 + ((yy-470)/640)**2
    bg = np.zeros((H, W, 3))
    if mode == 'neutral':
        for c, (a, b) in enumerate([(52, 14), (58, 16), (70, 22)]):
            bg[:, :, c] = (a*np.exp(-r2*1.4) + b)/255
    else:
        for c, (a, b) in enumerate([(6, 1), (26, 3), (78, 12)]):
            bg[:, :, c] = (a*np.exp(-r2*1.5) + b)/255
        r3 = ((xx-1080)/560)**2 + ((yy-300)/520)**2
        bg[:, :, 0] += 0.07*np.exp(-r3*1.8); bg[:, :, 2] += 0.13*np.exp(-r3*1.8)
    zbuf = np.full((H, W), 1e9); col = np.zeros((H, W, 3)); alpha = np.zeros((H, W))
    for pos, nor, uv, idx, tex, mname in tris_all:
        if 'Cornea' in mname or 'Eyelashes' in mname: continue  # alpha-card lashes: no alpha map in this rasterizer
        rel = pos - cam; zc = rel @ fwd; xc = rel @ right; yc = rel @ up
        sx = W/2 + xc/zc*focal; sy = H/2 - yc/zc*focal
        for t in idx.reshape(-1, 3):
            if (zc[t] <= 0.05).any(): continue
            x0, x1 = int(max(0, sx[t].min())), int(min(W-1, sx[t].max()))
            y0, y1 = int(max(0, sy[t].min())), int(min(H-1, sy[t].max()))
            if x1 < x0 or y1 < y0 or x1-x0 > 800 or y1-y0 > 800: continue
            xs, ys = np.meshgrid(np.arange(x0, x1+1), np.arange(y0, y1+1))
            (ax, ay), (bx, by), (cx, cy) = [(sx[k], sy[k]) for k in t]
            den = (by-cy)*(ax-cx) + (cx-bx)*(ay-cy)
            if abs(den) < 1e-6: continue
            w0 = ((by-cy)*(xs-cx) + (cx-bx)*(ys-cy))/den
            w1 = ((cy-ay)*(xs-cx) + (ax-cx)*(ys-cy))/den
            w2 = 1 - w0 - w1
            inside = (w0 >= 0) & (w1 >= 0) & (w2 >= 0)
            if not inside.any(): continue
            zz = w0*zc[t[0]] + w1*zc[t[1]] + w2*zc[t[2]]
            sub = zbuf[y0:y1+1, x0:x1+1]; hit = inside & (zz < sub)
            if not hit.any(): continue
            uu = w0*uv[t[0], 0] + w1*uv[t[1], 0] + w2*uv[t[2], 0]
            vv = w0*uv[t[0], 1] + w1*uv[t[1], 1] + w2*uv[t[2], 1]
            nn = w0[..., None]*nor[t[0]] + w1[..., None]*nor[t[1]] + w2[..., None]*nor[t[2]]
            nn /= (np.linalg.norm(nn, axis=2, keepdims=True) + 1e-9)
            if tex is not None:
                th, tw = tex.shape[:2]
                ti = np.clip((vv*th).astype(int), 0, th-1)
                tj = np.clip((uu % 1*tw).astype(int), 0, tw-1)
                base = tex[ti, tj]
            else:
                base = np.ones((y1-y0+1, x1-x0+1, 3)) * .8
            diff = np.clip(nn @ light, 0, 1)[..., None]
            fill = np.clip(nn @ light2, 0, 1)[..., None]
            fres = (1 - np.abs(nn @ np.array([0, 0, 1.0])))**2.6
            is_eye = 'Eyeball' in mname
            is_head = 'AvatarHead' in mname or is_eye or 'Eyelashes' in mname or 'Teeth' in mname
            if mode == 'neutral':
                lit = base * (0.38 + 0.72*diff + 0.18*fill)
                a = np.full(zz.shape, 1.0)
            else:
                lum = (base @ np.array([0.299, 0.587, 0.114]))[..., None]
                if mname.startswith('outfit'):
                    # energy suit: folds from luminance only, knit/denim detail suppressed
                    holo_base = (0.25 + 0.75*lum) * np.array([0.10, 0.55, 0.95])
                    lit = holo_base * (0.38 + 0.72*diff + 0.25*fill)
                else:
                    holo_base = lum * np.array([0.16, 0.52, 0.85]) + base * 0.55
                    lit = holo_base * (0.36 + 0.58*diff + 0.20*fill)
                lit += np.array([0, 0.55, 0.85]) * fres[..., None] * (0.10 if is_eye else 0.55 if mname.startswith('outfit') else 0.38)
                lit += np.array([0.38, 0.18, 0.85]) * fres[..., None] * 0.16
                if is_eye:
                    lit = base * (0.45 + 0.65*diff) + np.array([0, 0.10, 0.22])
                wy = w0*pos[t[0],1] + w1*pos[t[1],1] + w2*pos[t[2],1]
                fade = np.clip((wy - 0.80) / 0.22, 0.25, 1.0)  # dissolve below waist
                a = np.full(zz.shape, 0.96 if is_head else 0.92) * fade
            csub = col[y0:y1+1, x0:x1+1]; asub = alpha[y0:y1+1, x0:x1+1]
            csub[hit] = lit[hit]; asub[hit] = a[hit]; sub[hit] = zz[hit]
    out = np.clip(bg, 0, 1)
    m = alpha > 0
    out[m] = col[m]*alpha[m][..., None] + out[m]*(1-alpha[m][..., None])
    if mode == 'hologram':
        rng = np.random.default_rng(7)
        for _ in range(320):  # JS scene walay hi particles: sar/kandhon gird
            a = rng.random()*2*np.pi; rad = 0.24 + rng.random()**1.4*0.55
            pp = np.array([np.cos(a)*rad, 1.28+rng.random()*0.72,
                           -0.18+np.sin(a)*rad*0.45])
            rel = pp - cam; zc = rel @ fwd
            if zc <= 0.05: continue
            x = int(W/2 + (rel @ right)/zc*focal); y = int(H/2 - (rel @ up)/zc*focal)
            if 2 < x < W-2 and 2 < y < H-2:
                b = 0.35 + rng.random()*0.65
                out[y-2:y+3, x-2:x+3] += np.array([0, .10, .16])*b
                out[y-1:y+2, x-1:x+2] += np.array([.10, .45, .60])*b
                out[y, x] += np.array([.55, .95, 1.0])*b
    im = Image.fromarray((np.clip(out, 0, 1)*255).astype(np.uint8))
    if mode == 'hologram':
        glow = im.filter(ImageFilter.GaussianBlur(14))
        im = Image.blend(im, Image.blend(im, glow, .4), .25)  # restrained bloom
    return im

render('hologram').save(P + 'screenshots/male-dost-running.png')
print('saved male-dost-running')
