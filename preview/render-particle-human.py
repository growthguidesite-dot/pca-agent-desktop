"""Previews A/B/C for male particle digital human.
Software render (headless WebGL blocked on this machine) of the SAME sampling
algorithm as src/particle-human.js: area-weighted surface sampling, region
density weights, outfit sampled for silhouette but no clothing colour.
A = original model neutral, B = particle human (50k), C = final cyan hologram.
"""
import math
import numpy as np
from PIL import Image, ImageFilter

src = open('/home/hatch/workspace/projects/pca-agent/web-desktop/preview/render-digital-human.py').read()
head = src.split("allpos =")[0]           # parse + pose + skin -> tris_all
exec(head)

W, H = 1200, 1500
cam = np.array([0.0, 1.52, 1.58]); look = np.array([0, 1.40, 0])
fov = math.radians(40)
fwd = (look - cam); fwd /= np.linalg.norm(fwd)
right = np.cross(fwd, [0, 1, 0]); right /= np.linalg.norm(right)
up = np.cross(right, fwd)
focal = (H/2) / math.tan(fov/2)

def bg_img():
    yy, xx = np.mgrid[0:H, 0:W]
    r2 = ((xx-600)/720)**2 + ((yy-640)/920)**2
    bg = np.zeros((H, W, 3))
    for c, (a, b) in enumerate([(4, 1), (22, 3), (70, 10)]):
        bg[:, :, c] = (a*np.exp(-r2*1.5) + b)/255
    r3 = ((xx-950)/520)**2 + ((yy-340)/620)**2
    bg[:, :, 0] += 0.05*np.exp(-r3*1.8); bg[:, :, 2] += 0.11*np.exp(-r3*1.8)
    return np.clip(bg, 0, 1)

light = np.array([0.45, 0.65, 0.62]); light /= np.linalg.norm(light)
light2 = np.array([-0.6, 0.25, 0.45]); light2 /= np.linalg.norm(light2)
# ---- Preview A: reuse neutral rasterizer from render-digital-human.py ----
exec(src.split("def render(mode):")[1].split("render('neutral')")[0].join(["def render(mode):", ""]))
render('neutral').save(P + 'screenshots/particle-a-original.png')
print('saved A')

# ---- Particle sampling (mirrors src/particle-human.js) ----
WEIGHT = {'AvatarHead': 6.0, 'AvatarLeftEyeball': 4.0, 'AvatarRightEyeball': 4.0,
          'AvatarEyelashes': 6.0, 'AvatarTeethUpper': 0.4, 'AvatarTeethLower': 0.4,
          'AvatarBody': 1.0, 'outfit_top': 0.85, 'outfit_bottom': 0.35}
# material name -> mesh-ish key
def key(mname):
    for k in WEIGHT:
        if k.lower() in mname.lower() or mname.lower() in k.lower():
            return k
    return None

rng = np.random.default_rng(7)
tri_pool = []   # (verts3x3, normals3x3, weight, region, lum)
for pos, nor, uv, idx, tex, mname in tris_all:
    k = key(mname)
    if k is None:
        print('skip material', mname); continue
    region = 2 if 'Eyeball' in k else 1 if k == 'AvatarHead' else 4 if k.startswith('outfit') else 0
    for t in idx.reshape(-1, 3):
        v = pos[t]
        if k == 'outfit_bottom' and v[:, 1].mean() < 0.86:
            continue
        area = 0.5*np.linalg.norm(np.cross(v[1]-v[0], v[2]-v[0]))
        if area <= 0: continue
        lum = 0.6
        if tex is not None:
            th, tw = tex.shape[:2]
            uu, vv = uv[t].mean(0)
            px = tex[min(th-1, int(vv*th)), min(tw-1, int((uu % 1)*tw))]
            lum = float(px @ [0.299, 0.587, 0.114])
        tri_pool.append((v, nor[t], area*WEIGHT[k], region, lum))
weights = np.array([t[2] for t in tri_pool]); weights /= weights.sum()
print('triangles in pool', len(tri_pool))

def sample(total):
    pick = rng.choice(len(tri_pool), size=total, p=weights)
    P_ = np.zeros((total, 3)); N_ = np.zeros((total, 3))
    R_ = np.zeros(total, int); L_ = np.zeros(total)
    for i, pi in enumerate(pick):
        v, n, _, region, lum = tri_pool[pi]
        u, w = rng.random(2)
        if u + w > 1: u, w = 1-u, 1-w
        bary = np.array([1-u-w, u, w])
        P_[i] = bary @ v; N_[i] = bary @ n
        R_[i] = 3 if (region == 1 and P_[i, 1] > 1.66) else region
        L_[i] = lum
    return P_, N_, R_, L_

def draw_particles(total, final):
    P_, N_, R_, L_ = sample(total)
    rel = P_ - cam; zc = rel @ fwd; xc = rel @ right; yc = rel @ up
    sx = (W/2 + xc/zc*focal).astype(int); sy = (H/2 - yc/zc*focal).astype(int)
    view = (cam - P_); view /= np.linalg.norm(view, axis=1, keepdims=True)
    fres = (1 - np.abs(np.einsum('ij,ij->i', N_/ (np.linalg.norm(N_,axis=1,keepdims=True)+1e-9), view)))**2
    glow = 0.45 + 0.55*fres
    fade = np.clip((P_[:, 1]-0.78)/0.24, 0, 1)*0.75 + 0.25
    img = bg_img()
    order = np.argsort(-zc)  # far first, additive
    cyan = np.array([0.05, 0.75, 1.0]); blue = np.array([0.02, 0.25, 0.95])
    white = np.array([0.85, 0.97, 1.0]); violet = np.array([0.45, 0.25, 0.95])
    for i in order:
        x, y = sx[i], sy[i]
        if not (1 <= x < W-1 and 1 <= y < H-1): continue
        if final:
            col = blue + (cyan-blue)*(0.35+0.45*glow[i])
            if R_[i] == 3: col = col*0.65 + violet*0.35
            if R_[i] == 2: col = col*0.55 + white*0.45
            if R_[i] == 1: col = col*0.72 + white*0.28
            amp = 0.16*(0.55+0.45*glow[i])*fade[i]*(0.18+0.95*L_[i] if R_[i] in (1,3) else 0.35 if R_[i]==2 else 1.0)
        else:
            # B: neutral particle form, luminance-tinted so anatomy reads plainly
            col = np.array([0.55, 0.75, 0.95])*(0.35+0.85*L_[i])
            amp = 0.15*fade[i]
        img[y, x] += col*amp*2.2
        img[y-1:y+2, x-1:x+2] += col*amp*0.28  # soft halo
    im = Image.fromarray((np.clip(img, 0, 1)*255).astype(np.uint8))
    if final:
        glow_im = im.filter(ImageFilter.GaussianBlur(10))
        im = Image.blend(im, Image.blend(im, glow_im, .35), .3)
    return im

draw_particles(50000, final=False).save(P + 'screenshots/particle-b-human.png')
print('saved B 50000')
draw_particles(90000, final=True).save(P + 'screenshots/particle-c-hologram.png')
print('saved C 90000')
