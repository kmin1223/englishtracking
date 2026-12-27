"""몬스터 사냥의 몬스터(드래곤·바위 골렘·마왕)를 블렌더로 만들기.
  blender --background --factory-startup --python scripts/build_monsters3d.py -- <dragon|golem|demon> <결과 폴더>
정밀한 모델(비늘·근육·바위 결)을 만든 뒤, 가벼운 모델에 법선·명암·빛나는 무늬를 구워 넣음.
재질 이름 A 몸 · B 어두운 부분 · C 뿔·배·뼈 · M 날개막·망토 · G 빛 · K 입속: 색은 web/avatar3d/mon3d.js 가 속성마다 입힘.
좌표는 y 위, z 앞 (three.js와 같음). 마지막에 블렌더 좌표로 바꿈. 움직임도 mon3d.js 에서 뼈를 돌려 만듦."""
import bpy, bmesh, sys, math, os, random
import numpy as np
from mathutils import Vector, Matrix, Euler, noise
from mathutils.kdtree import KDTree
from mathutils.bvhtree import BVHTree
KIND, OUT = sys.argv[sys.argv.index('--') + 1:][:2]
TEX = 1024
random.seed(7); TAU = math.tau
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
JO, PAR = {}, {}        # 뼈대: 이름 → 자리(절대), 부모
PR = []                 # 조각: (재질, 뼈, 점, 면)

def joint(n, parent, x, y, z):
    b = JO[parent] if parent else Vector((0, 0, 0)); JO[n] = b + Vector((x, y, z)); PAR[n] = parent
def add(reg, j, vf):
    v, f = vf; o = JO[j]; PR.append((reg, j, [Vector(p) + o for p in v], f))
def crom(pts, n):       # 부드럽게 이어진 곡선 (값 여러 개를 한꺼번에)
    P = np.array(pts, float)
    if len(P) < 3: return np.array([P[0] + (P[-1] - P[0]) * t for t in np.linspace(0, 1, n + 1)])
    Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]]); out = []
    for t in np.linspace(0, len(P) - 1, n + 1):
        i = min(int(t), len(P) - 2); u = t - i; a, b, c, d = Q[i:i + 4]
        out.append(.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u * u + (3 * b - a - 3 * c + d) * u ** 3))
    return np.array(out)
def tube(pts, seg=20, n=None, ridge=0, rn=10, sq=1):   # pts = x,y,z,가로,세로
    P = [list(p) + ([p[3]] if len(p) == 4 else []) for p in pts]; n = n or max(12, 7 * len(P)); C = crom(P, n); C[:, 3:] = np.maximum(C[:, 3:], .002)
    V, F, side = [], [], None
    for i in range(n + 1):
        t = Vector(C[min(i + 1, n), :3] - C[max(i - 1, 0), :3]).normalized()
        if side is None: side = Vector((0, 0, 1)) if abs(t.x) > .8 else Vector((1, 0, 0))
        side = (side - t * side.dot(t)).normalized(); up = t.cross(side)
        k = 1 + ridge * (abs(math.sin(i / n * rn * math.pi)) - .5) if ridge else 1
        for s in range(seg):
            a = s / seg * TAU; ca, sa = math.cos(a), math.sin(a)
            if sq != 1: ca, sa = math.copysign(abs(ca) ** sq, ca), math.copysign(abs(sa) ** sq, sa)
            V.append(Vector(C[i, :3]) + side * ca * C[i, 3] * k + up * sa * C[i, 4] * k)
    for i in range(n):
        for s in range(seg): a = i * seg + s; b = i * seg + (s + 1) % seg; F.append((a, b, b + seg, a + seg))
    F += [tuple(range(seg - 1, -1, -1)), tuple(range(n * seg, n * seg + seg))]
    return V, F
def horn(pts, r, seg=14, n=26, ridge=.12, rn=12, flat=1):
    C = crom(pts, n); return tube([[*p, r * (1 - (i / n) ** 1.35 * .97), r * flat * (1 - (i / n) ** 1.35 * .97)] for i, p in enumerate(C)], seg, n, ridge, rn)
def xf(vf, p=(0, 0, 0), r=(0, 0, 0), s=(1, 1, 1)):
    M = Matrix.LocRotScale(Vector(p), Euler(r), Vector(s)); return [M @ Vector(v) for v in vf[0]], vf[1]
def ell(p, s, r=(0, 0, 0), u=20):
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=u, v_segments=u // 2, radius=1); v = [x.co.copy() for x in bm.verts]; f = [tuple(q.index for q in x.verts) for x in bm.faces]; bm.free(); return xf((v, f), p, r, s)
def hull(pts):
    bm = bmesh.new(); [bm.verts.new(p) for p in pts]; o = bmesh.ops.convex_hull(bm, input=bm.verts); bmesh.ops.delete(bm, geom=[g for g in o['geom_interior'] if isinstance(g, bmesh.types.BMVert)], context='VERTS'); bm.verts.index_update(); v = [x.co.copy() for x in bm.verts]; f = [tuple(q.index for q in x.verts) for x in bm.faces]; bm.free(); return v, f
def rock(p, s, seed=0, r=(0, 0, 0), n=20, box=.55):    # 각지고 묵직한 바위
    R = random.Random(seed); q = []
    for i in range(n):
        d = Vector((R.gauss(0, 1), R.gauss(0, 1), R.gauss(0, 1))).normalized(); m = max(abs(c) for c in d); q.append(d * (1 - box) + d / m * box * R.uniform(.82, 1.02))
    return xf(hull(q), p, r, s)
def crystal(p, h, w, r=(0, 0, 0), seed=0):
    R = random.Random(seed); v = [Vector((math.cos(i / 6 * TAU) * w * k, y * h, math.sin(i / 6 * TAU) * w * k)) for y, k in ((-.1, .75), (.62, 1), ) for i in range(6)]; v.append(Vector((R.uniform(-.25, .25) * w, h, R.uniform(-.25, .25) * w))); return xf(hull(v), p, r)
def sheet(f, nu, nv, th=.012):     # f(u,v) → 점. 얇은 막 (앞뒤 두께)
    V, F = [], []; g = [[Vector(f(i / nu, j / nv)) for j in range(nv + 1)] for i in range(nu + 1)]
    for side in (0, 1):
        for i in range(nu + 1):
            for j in range(nv + 1):
                a = g[min(i + 1, nu)][j] - g[max(i - 1, 0)][j]; b = g[i][min(j + 1, nv)] - g[i][max(j - 1, 0)]; nrm = a.cross(b); nrm = nrm.normalized() if nrm.length > 1e-9 else Vector((0, 0, 1))
                V.append(g[i][j] + nrm * (th / 2 if side else -th / 2))
    m = (nu + 1) * (nv + 1); I = lambda i, j: i * (nv + 1) + j
    for i in range(nu):
        for j in range(nv): q = (I(i, j), I(i + 1, j), I(i + 1, j + 1), I(i, j + 1)); F.append(tuple(reversed(q))); F.append(tuple(k + m for k in q))
    E = [(I(i, 0), I(i + 1, 0)) for i in range(nu)] + [(I(nu, j), I(nu, j + 1)) for j in range(nv)] + [(I(i + 1, nv), I(i, nv)) for i in reversed(range(nu))] + [(I(0, j + 1), I(0, j)) for j in reversed(range(nv))]
    F += [(a, b, b + m, a + m) for a, b in E]; return V, F
DENT = []   # (가운데, 반지름, 깊이): 눈구멍처럼 파기
def dent(j, p, r, d): DENT.append((JO[j] + Vector(p), r, d))

# ───────────────────────── 드래곤 ─────────────────────────
def dragon():
    for a in [('hips', None, 0, .78, 0), ('chest', 'hips', 0, .3, .02), ('neck', 'chest', 0, .36, .1), ('head', 'neck', 0, .36, .14), ('jaw', 'head', 0, -.07, .02)]: joint(*a)
    add('A', 'hips', tube([[0, -.26, -.05, .17, .16], [0, -.1, -.04, .32, .3], [0, .12, -.01, .345, .32], [0, .34, .02, .35, .3]]))
    add('A', 'chest', tube([[0, -.14, 0, .33, .29], [0, .1, .03, .42, .35], [0, .28, .05, .36, .29], [0, .46, .1, .2, .19]]))
    add('A', 'neck', tube([[0, -.12, -.06, .25, .23], [0, .1, .06, .185, .19], [0, .28, .1, .165, .18], [0, .42, .12, .17, .18]]))
    # 머리: 뒤통수 · 광대 · 긴 주둥이 · 콧구멍
    add('A', 'head', tube([[0, .04, -.25, .13, .12], [0, .09, -.1, .24, .19], [0, .09, .06, .25, .175], [0, .05, .22, .185, .13], [0, .025, .38, .15, .1], [0, .02, .53, .135, .095], [0, 0, .62, .075, .06]], 24))
    for d in (-1, 1):
        add('A', 'head', ell((d * .2, -.01, .04), (.1, .1, .15))); add('A', 'head', ell((d * .085, .085, .53), (.06, .05, .085), (.2, 0, 0))); add('A', 'head', tube([[d * .06, .13, .5, .02], [d * .1, .165, .34, .035], [d * .17, .21, .2, .04]]))
        add('A', 'head', tube([[d * .06, .185, .3, .03, .03], [d * .16, .245, .23, .05, .045], [d * .27, .29, .07, .045, .04], [d * .3, .27, -.08, .03, .03]]))
        dent('head', (d * .19, .13, .2), .085, .05)
        add('G', 'head', ell((d * .172, .128, .178), (.062, .05, .05), (0, d * .5, d * .42))); add('K', 'head', ell((d * .183, .13, .219), (.013, .046, .012), (0, d * .5, d * .2), 12))
        dent('head', (d * .075, .115, .6), .032, .035)
        # 큰 뿔과 작은 뿔들
        add('C', 'head', horn([[d * .15, .19, -.08], [d * .25, .4, -.18], [d * .34, .6, -.4], [d * .27, .9, -.56]], .092, ridge=.2, rn=22, n=44)); add('C', 'head', horn([[d * .22, .1, -.12], [d * .4, .17, -.26], [d * .5, .34, -.42]], .06, ridge=.18, rn=14))
        add('C', 'head', horn([[d * .23, -.02, -.06], [d * .37, -.02, -.17], [d * .46, .06, -.3]], .045)); add('C', 'jaw', horn([[d * .17, -.04, -.02], [d * .28, -.1, -.1], [d * .33, -.08, -.22]], .038)); add('B', 'head', horn([[d * .04, .1, .52], [d * .05, .19, .5], [d * .05, .24, .44]], .03, ridge=0))
        for z, x, h in ((.555, .06, .1), (.49, .105, .085), (.41, .122, .115), (.33, .137, .08), (.25, .155, .07)): add('C', 'head', horn([[d * x, -.045, z], [d * x * 1.04, -.045 - h * .6, z + .012], [d * x, -.045 - h, z - .005]], .021, 8, 8, 0))
        for z, x, h in ((.47, .062, .1), (.385, .09, .07), (.3, .11, .07), (.22, .125, .055)): add('C', 'jaw', horn([[d * x, .0, z], [d * x * 1.05, h * .6, z], [d * x, h, z - .008]], .02, 8, 8, 0))
    add('A', 'jaw', tube([[0, -.03, -.13, .17, .075], [0, -.07, .06, .185, .07], [0, -.065, .28, .135, .05], [0, -.045, .46, .095, .045], [0, -.025, .53, .04, .03]]))
    add('K', 'jaw', tube([[0, .012, -.06, .12, .02], [0, .0, .2, .105, .02], [0, .0, .42, .05, .015]])); add('T', 'jaw', tube([[0, .02, -.02, .07, .022], [0, .035, .2, .06, .02], [0, .03, .36, .04, .014], [0, .06, .44, .008, .006]])); add('K', 'head', tube([[0, -.05, -.02, .12, .015], [0, -.045, .3, .1, .015], [0, -.04, .5, .06, .01]]))
    # 배 갑옷판: 겹쳐지는 넓은 비늘
    for j, y, z, w in (('hips', -.16, .2, .15), ('hips', -.05, .265, .2), ('hips', .06, .3, .235), ('hips', .17, .305, .25), ('hips', .28, .3, .26), ('chest', .09, .345, .27), ('chest', .2, .335, .24), ('chest', .3, .315, .2), ('neck', .0, .185, .165), ('neck', .09, .21, .145), ('neck', .18, .235, .13), ('neck', .27, .25, .12)):
        add('C', j, tube([[-w, y + .03, z - .15, .012, .03], [-w * .72, y + .005, z - .05, .025, .062], [0, y - .015, z + .022, .034, .074], [w * .72, y + .005, z - .05, .025, .062], [w, y + .03, z - .15, .012, .03]], 14))
    for d in (-1, 1):
        s = 'L' if d < 0 else 'R'
        add('A', 'chest', ell((d * .2, .17, .2), (.18, .13, .13), (0, 0, d * .25))); add('A', 'chest', ell((d * .33, .22, -.02), (.16, .17, .19))); add('A', 'chest', ell((d * .17, .28, -.2), (.15, .16, .13)))
        # 날개: 팔뼈 · 손가락뼈 · 부푼 막
        w = 'wing' + s; joint(w, 'chest', d * .2, .26, -.2); W = (d * .44, .64, -.12); T = [(d * 1.0, 1.1, -.2), (d * 1.34, .5, -.26), (d * 1.2, -.08, -.22), (d * .68, -.42, -.12)]; E = (d * .1, -.34, .02)
        add('A', w, tube([[0, -.02, 0, .1, .09], [d * .2, .26, -.03, .085, .075], [*W, .06, .055]])); add('A', w, ell((d * .1, .12, -.01), (.1, .15, .08), (0, 0, -d * .5)))
        for i, t in enumerate(T): m = [(W[k] * .5 + t[k] * .5) for k in range(3)]; add('A', w, tube([[*W, .048 - i * .004], [m[0] + d * .03, m[1] + .05, m[2] + .02, .034], [*t, .01]], 12)); add('C', w, horn([[*t], [t[0] + (t[0] - W[0]) * .08, t[1] + (t[1] - W[1]) * .08 - .015, t[2]], [t[0] + (t[0] - W[0]) * .13, t[1] + (t[1] - W[1]) * .13 - .06, t[2] + .01]], .022, 8, 8, 0))
        add('C', w, horn([[W[0], W[1], W[2]], [W[0] + d * .02, W[1] + .15, W[2] + .06], [W[0] - d * .05, W[1] + .27, W[2] + .13]], .05))
        N = T + [E]
        for i in range(4):
            a, b = Vector(N[i]), Vector(N[i + 1]); c = Vector(W) if i < 3 else None
            def f(u, v, a=a, b=b, i=i):     # u 뼈에서 뼈로, v 손목에서 끝으로
                o = Vector(W) if i < 3 else Vector(W).lerp(Vector((0, -.02, 0)), u); e = a.lerp(b, u); e = e.lerp(Vector(W), .24 * math.sin(u * math.pi)); p = o.lerp(e, v); bulge = math.sin(u * math.pi) * math.sin(min(1, v * 1.1) * math.pi * .8); return p + Vector((0, 0, -.1 * bulge + .008 * math.sin(v * 26 + u * 5) * math.sin(u * math.pi)))
            add('M', w, sheet(f, 14, 26))
        ar = 'arm' + s; joint(ar, 'chest', d * .35, .14, .12)
        add('A', ar, tube([[0, .03, -.02, .12], [d * .1, -.13, .03, .1], [d * .13, -.22, .12, .075], [d * .12, -.23, .24, .068], [d * .09, -.22, .33, .075, .05]])); add('A', ar, ell((d * .07, -.05, .03), (.1, .13, .1), (0, 0, d * .4))); add('B', ar, horn([[d * .15, -.22, .08], [d * .2, -.27, .0], [d * .22, -.27, -.09]], .045, ridge=0))
        for x in (-.055, 0, .055): add('A', ar, tube([[d * .09 + x, -.22, .33, .034], [d * .09 + x * 1.5, -.21, .41, .028], [d * .09 + x * 1.5, -.24, .45, .022]], 10)); add('C', ar, horn([[d * .09 + x * 1.5, -.225, .43], [d * .085 + x * 1.5, -.24, .52], [d * .07 + x * 1.3, -.34, .56]], .028, 10, 12, 0))
        lg = 'leg' + s; joint(lg, None, d * .27, .72, 0)
        add('A', lg, tube([[0, .1, -.02, .15, .18], [d * .05, -.12, .06, .19, .21], [d * .08, -.34, .07, .115, .12], [d * .08, -.48, -.05, .075, .085], [d * .08, -.6, -.03, .075, .08], [d * .08, -.67, .06, .1, .05]])); add('A', lg, ell((d * .06, -.08, .06), (.17, .22, .19))); add('A', lg, tube([[d * .08, -.67, -.02, .09, .045], [d * .08, -.675, .12, .135, .045], [d * .08, -.69, .22, .12, .03]])); add('B', lg, horn([[d * .08, -.45, -.09], [d * .08, -.42, -.19], [d * .08, -.34, -.26]], .05, ridge=0))
        for x in (-.095, 0, .095): add('A', lg, tube([[d * .08 + x * .8, -.665, .16, .048], [d * .08 + x * 1.15, -.65, .26, .045], [d * .08 + x * 1.2, -.675, .32, .035]], 12)); add('C', lg, horn([[d * .08 + x * 1.2, -.655, .29], [d * .08 + x * 1.3, -.635, .39], [d * .08 + x * 1.35, -.71, .47]], .042, 10, 12, 0))
    TL = [(.24, .3), (.17, .32), (.12, .32), (.078, .3), (.03, 0)]; par, at = 'hips', (0, -.1, -.22)
    for i in range(4):
        j = 'tail%d' % i; joint(j, par, *at); r, L = TL[i]; r2 = TL[i + 1][0]; add('A', j, tube([[0, .01, .1, r * 1.05], [0, 0, 0, r], [0, 0, -L / 2, (r + r2) / 2], [0, 0, -L - .04, r2]]))
        for k in (0, .5): add('B', j, horn([[0, r * (1 - k * .3) - .03, -L * k], [0, r * (1 - k * .3) + .1 - i * .008, -L * k - .06], [0, r * (1 - k * .3) + .17 - i * .02, -L * k - .19]], .085 - i * .012, flat=.36, ridge=0))
        par, at = j, (0, 0, -L)
    for d in (-1, 1): add('B', 'tail3', horn([[0, 0, -.24], [d * .12, .02, -.36], [d * .16, .03, -.52], [d * .06, .04, -.7]], .06, flat=.4, ridge=0))
    add('B', 'tail3', horn([[0, 0, -.24], [0, .02, -.5], [0, .05, -.84]], .06, flat=.5, ridge=0))
    for j, y, z, h in (('hips', .06, -.3, .23), ('hips', .22, -.29, .26), ('chest', .1, -.3, .29), ('chest', .27, -.25, .28), ('neck', .02, -.22, .26), ('neck', .16, -.12, .23), ('neck', .3, -.06, .2), ('head', .2, -.2, .18)): add('B', j, horn([[0, y, z + .03], [0, y + h * .45, z - h * .4], [0, y + h * .75, z - h * 1.05]], .1, flat=.3, ridge=0))
    # 재질마다: 촘촘함, 매끈하게, 비늘 간격, 비늘 깊이, 면 수, 빛 무늬
    return dict(A=(.0095, 5, .046, .0085, 7600), B=(0, 0, 0, 0, 1100), C=(0, 0, 0, 0, 4200), M=(0, 0, 0, 0, 1500), G=(0, 0, 0, 0, 160), K=(0, 0, 0, 0, 260), T=(0, 0, 0, 0, 90))

# ───────────────────────── 바위 골렘 ─────────────────────────
def golem():
    for a in [('hips', None, 0, .62, 0), ('chest', 'hips', 0, .28, 0), ('head', 'chest', 0, .6, .26), ('jaw', 'head', 0, -.12, .06), ('core', 'chest', 0, .27, .5)]: joint(*a)
    add('B', 'hips', rock((0, .02, 0), (.27, .2, .23), 3)); add('A', 'hips', rock((0, -.1, .1), (.17, .16, .14), 4)); add('A', 'hips', rock((-.22, .0, .05), (.13, .15, .16), 6)); add('A', 'hips', rock((.22, .0, .05), (.13, .15, .16), 7))
    add('B', 'chest', rock((0, .26, -.02), (.5, .42, .36), 1, n=26)); add('A', 'chest', rock((0, .5, -.16), (.52, .28, .32), 2, n=26))
    for d in (-1, 1):
        add('A', 'chest', rock((d * .34, .4, .2), (.27, .22, .24), 10 + d, (0, d * .25, -d * .2))); add('A', 'chest', rock((d * .3, .1, .2), (.2, .17, .2), 14 + d, (0, d * .2, d * .3))); add('A', 'chest', rock((d * .17, -.1, .16), (.15, .12, .17), 18 + d)); add('C', 'chest', rock((d * .3, .62, .02), (.2, .13, .22), 22 + d, (.2, 0, -d * .35)))
    for i in range(8): t = i / 8 * TAU; add('C', 'chest', rock((math.sin(t) * .215, .27 + math.cos(t) * .215, .42), (.09, .065, .085), 80 + i, (0, 0, -t)))   # 심장을 두른 돌고리
    # 머리: 이마가 튀어나온 바위 투구
    add('A', 'head', rock((0, .08, -.02), (.25, .22, .23), 21, n=24)); add('C', 'head', rock((0, .17, .13), (.27, .085, .17), 24, (.3, 0, 0))); add('C', 'head', rock((0, .02, .25), (.055, .1, .06), 25)); add('B', 'head', rock((0, .02, .1), (.21, .12, .13), 23))
    add('A', 'jaw', rock((0, -.03, .1), (.235, .1, .17), 27, n=24)); add('C', 'jaw', rock((0, -.05, .22), (.12, .08, .09), 28))
    for d in (-1, 1):
        s = 'L' if d < 0 else 'R'
        add('G', 'head', xf(rock((0, 0, 0), (.07, .034, .03), 29), (d * .11, .055, .235), (0, d * .25, d * .3))); add('A', 'head', rock((d * .22, -.02, .08), (.08, .14, .14), 31 + d)); add('C', 'jaw', horn([[d * .14, .0, .22], [d * .17, .12, .27], [d * .15, .24, .26]], .05, ridge=.1, rn=5)); add('C', 'head', horn([[d * .19, .14, .0], [d * .4, .2, .0], [d * .5, .38, .06], [d * .45, .58, .12]], .1, ridge=.16, rn=9))
        ar, fi = 'arm' + s, 'fist' + s; joint(ar, 'chest', d * .74, .48, .02)
        add('A', ar, rock((d * .02, .07, 0), (.36, .3, .34), 30 + d, n=26)); add('C', ar, rock((d * .06, .26, .04), (.27, .12, .27), 36 + d, (0, 0, -d * .22))); add('B', ar, rock((d * .06, -.2, .03), (.17, .2, .17), 34 + d)); add('A', ar, rock((d * .1, -.38, .06), (.21, .18, .22), 38 + d)); add('A', ar, rock((d * .25, -.02, .1), (.17, .19, .2), 41 + d))
        for p, h, w, r in (((d * .08, .3, -.05), .42, .08, (-.1, 0, -d * .2)), ((d * .24, .22, -.02), .32, .062, (0, 0, -d * .65)), ((-d * .07, .28, -.12), .28, .055, (-.45, 0, d * .15)), ((d * .16, .27, .1), .22, .045, (.35, 0, -d * .35))): add('G', ar, crystal(p, h, w, r, int(h * 100)))
        joint(fi, ar, d * .12, -.62, .1); add('A', fi, rock((0, -.03, 0), (.3, .24, .28), 44 + d, n=26)); add('C', fi, rock((0, .13, .02), (.26, .1, .25), 47 + d))
        for i in range(4): add('A', fi, rock(((i - 1.5) * .14, -.06, .25), (.074, .1, .11), 50 + i + d, box=.7)); add('B', fi, rock(((i - 1.5) * .135, -.2, .2), (.066, .08, .1), 56 + i + d, box=.7)); add('C', fi, crystal(((i - 1.5) * .14, .02, .3), .13, .042, (1.1, 0, 0), i))
        add('C', fi, rock((-d * .29, -.05, .13), (.085, .16, .1), 60 + d, (.3, 0, d * .4)))
        lg = 'leg' + s; joint(lg, None, d * .29, .5, 0); add('B', lg, rock((d * .02, -.06, .02), (.17, .2, .18), 62 + d)); add('A', lg, rock((d * .03, -.17, .1), (.17, .14, .13), 64 + d)); add('A', lg, rock((d * .05, -.38, .07), (.23, .13, .28), 66 + d, (0, d * .12, 0), n=26))
        for x in (-.13, .0, .13): add('C', lg, rock((d * .05 + x, -.42, .33), (.068, .08, .08), int(70 + x * 10)))
    for p, h, w, r in (((0, .66, -.26), .72, .115, (-.35, 0, 0)), ((-.2, .62, -.28), .52, .085, (-.4, 0, .4)), ((.22, .62, -.28), .56, .09, (-.4, 0, -.42)), ((-.08, .6, -.36), .42, .07, (-.8, 0, .15)), ((.12, .58, -.38), .38, .065, (-.95, 0, -.2)), ((-.38, .56, -.2), .34, .06, (-.3, 0, .8)), ((.4, .56, -.2), .3, .06, (-.3, 0, -.85))): add('G', 'chest', crystal(p, h, w, r, int(h * 100)))
    return dict(A=(.0105, 3, .2, .011, 6400), B=(.013, 3, .16, .008, 2000), C=(.0085, 2, 0, 0, 4600), G=(0, 0, 0, 0, 700))

# ───────────────────────── 마왕 ─────────────────────────
def demon():
    for a in [('hips', None, 0, .92, 0), ('chest', 'hips', 0, .3, 0), ('head', 'chest', 0, .58, .1), ('jaw', 'head', 0, -.1, .05), ('cape', 'chest', 0, .4, -.2)]: joint(*a)
    R = random.Random(5); add('A', 'hips', tube([[0, -.35, 0, .2, .2], [0, -.1, 0, .25, .21], [0, .12, .01, .215, .17], [0, .3, .01, .25, .19]]))
    # 겹겹이 갈라진 옷자락
    for ring, (n, r0, r1, L0, reg) in enumerate(((11, .2, .46, .78, 'B'), (8, .235, .4, .56, 'A'), (5, .25, .36, .36, 'M'))):
        for i in range(n):
            t0 = (i + ring * .5) / n * TAU; L = L0 * R.uniform(.82, 1.12); wd = TAU / n * 1.45
            def f(u, v, t0=t0, L=L, r0=r0, r1=r1, wd=wd):
                t = t0 + (u - .5) * wd * (1 - (max(0, v - .6) / .4) ** 1.6 * .97) + .1 * v * v; r = r0 + (r1 - r0) * v ** 1.2 + (.03 * math.sin(u * math.pi * 3) + .02 * (i % 2)) * v; return (math.sin(t) * r, .1 - L * v, math.cos(t) * r * .88 - .1 * v * v)
            add(reg, 'hips', sheet(f, 9, 18, .022))
    add('C', 'hips', tube([[math.sin(t) * .25, .1, math.cos(t) * .21, .035, .045] for t in np.linspace(0, TAU, 17)], 12)); add('C', 'hips', rock((0, .09, .235), (.1, .1, .05), 3, box=.2)); add('G', 'hips', ell((0, .09, .275), (.05, .062, .03)))
    add('A', 'chest', tube([[0, -.14, 0, .2, .16], [0, .06, .02, .3, .22], [0, .26, .02, .36, .25], [0, .4, 0, .27, .2], [0, .52, .02, .12, .12]], 24)); add('B', 'chest', tube([[0, .4, .03, .13], [0, .6, .1, .1]]))
    for d in (-1, 1):
        add('A', 'chest', ell((d * .16, .24, .16), (.17, .13, .1), (0, 0, d * .2)))
        for y, x, z in ((-.06, .22, .2), (.04, .28, .24), (.14, .32, .27)): add('C', 'chest', horn([[d * .02, y, z + .005], [d * x * .55, y + .02, z], [d * x, y + .09, z * .45], [d * x * .98, y + .15, -.02]], .036, 12, 18, 0))
        # 어깨 갑옷: 겹판 + 가시
        for k, (p, s, r) in enumerate((((.4, .4, 0), (.2, .12, .19), -.35), ((.5, .3, .01), (.17, .1, .17), -.75), ((.32, .47, -.01), (.16, .09, .16), -.1))): add('M' if k == 1 else 'A', 'chest', ell((d * p[0], p[1], p[2]), s, (0, 0, d * r)))
        add('C', 'chest', tube([[d * (.4 + math.sin(t) * .2 * .92), .4 - abs(math.sin(t)) * .06, math.cos(t) * .2, .018] for t in np.linspace(0, TAU, 13)], 8))
        for p, q, r, w in (((.36, .47, .02), (.4, .68, .0), (.34, .95, .06), .06), ((.5, .42, .02), (.64, .6, 0), (.66, .86, .05), .055), ((.58, .32, .02), (.78, .4, 0), (.88, .6, .04), .045)): add('C', 'chest', horn([[d * p[0], *p[1:]], [d * q[0], *q[1:]], [d * r[0], *r[1:]]], w, ridge=.14, rn=9))
        ar, ha = ('armL', 'handL') if d < 0 else ('armR', 'handR'); joint(ar, 'chest', d * .44, .3, .02); joint(ha, ar, d * .28, -.38, .36)
        add('B', ar, tube([[0, .02, 0, .1], [d * .12, -.16, .06, .095], [d * .2, -.27, .18, .1, .1], [d * .25, -.35, .29, .085, .08]])); add('A', ar, tube([[d * .13, -.15, .08, .1, .1], [d * .2, -.27, .19, .14, .13], [d * .24, -.35, .28, .185, .165]], 20)); add('C', ar, tube([[d * .245 + math.sin(t) * .165, -.355 + math.cos(t) * .13, .285 + math.cos(t) * .09, .022] for t in np.linspace(0, TAU, 15)], 8))
        for k in range(3): add('B', ar, horn([[d * (.15 + k * .04), -.13 - k * .08, .04 + k * .07], [d * (.24 + k * .05), -.1 - k * .07, -.02 + k * .05], [d * (.31 + k * .05), -.02 - k * .06, -.05 + k * .03]], .04, ridge=0))
        add('C', ha, ell((0, 0, .0), (.085, .05, .1)))
        for i in range(4): x = (i - 1.5) * .056; add('C', ha, tube([[x, .01, .06, .026], [x * 1.7, .05, .15, .022], [x * 2, .055, .19, .029], [x * 2.2, .02, .27, .02]], 10)); add('K', ha, horn([[x * 2.2, .025, .25], [x * 2.3, .0, .36], [x * 2.0, -.11, .43]], .03, 10, 14, 0))
        add('C', ha, tube([[-d * .06, 0, .0, .028], [-d * .15, .03, .06, .025], [-d * .18, .02, .13, .02]], 10)); add('K', ha, horn([[-d * .175, .02, .11], [-d * .18, .0, .2], [-d * .13, -.07, .26]], .028, 10, 12, 0))
        # 해골 얼굴: 광대 · 눈구멍 · 큰 뿔
        add('C', 'head', tube([[d * .05, .0, .245, .028], [d * .14, -.005, .2, .04], [d * .205, .03, .08, .035], [d * .2, .05, -.02, .03]], 12)); add('C', 'head', tube([[d * .02, .125, .262, .022], [d * .1, .165, .235, .038], [d * .19, .2, .13, .035]], 12)); dent('head', (d * .098, .075, .25), .075, .085)
        add('K', 'head', ell((d * .096, .072, .188), (.066, .06, .04), (0, d * .35, 0))); add('G', 'head', ell((d * .098, .072, .212), (.048, .03, .03), (0, d * .4, d * .4)))
        add('B', 'head', horn([[d * .15, .2, -.02], [d * .4, .27, -.07], [d * .62, .47, -.04], [d * .6, .78, .06], [d * .42, .98, .16]], .118, 18, 56, .2, 26)); add('M', 'head', tube([[d * .235 + math.cos(t) * .03 * d, .235 + math.sin(t) * .105, -.03 + math.cos(t) * .1, .022] for t in np.linspace(0, TAU, 15)], 8)); add('B', 'head', horn([[d * .19, .08, -.06], [d * .33, .06, -.14], [d * .43, .14, -.24]], .055, ridge=.12, rn=10))
        for x, h, z in ((.022, .06, .278), (.06, .1, .262), (.1, .055, .235)): add('C', 'head', horn([[d * x, -.075, z], [d * x, -.075 - h * .6, z + .008], [d * x, -.075 - h, z - .004]], .019, 8, 8, 0))
        for x, h, z in ((.03, .045, .235), (.07, .075, .215)): add('C', 'jaw', horn([[d * x, -.03, z], [d * x, h * .6 - .03, z + .004], [d * x, h - .02, z]], .017, 8, 8, 0))
    add('C', 'head', tube([[0, .03, -.2, .12, .11], [0, .11, -.1, .215, .19], [0, .13, .06, .215, .175], [0, .09, .19, .16, .12], [0, .01, .235, .1, .09], [0, -.045, .24, .085, .045]], 24)); dent('head', (0, -.005, .315), .035, .04); add('C', 'jaw', tube([[0, .0, -.08, .15, .045], [0, -.05, .08, .13, .045], [0, -.075, .2, .085, .045], [0, -.075, .235, .05, .035]])); add('K', 'jaw', ell((0, .0, .08), (.1, .035, .12)))
    # 두건과 등 뒤 높은 깃
    add('B', 'head', tube([[0, -.12, -.13, .2, .13], [0, .1, -.15, .245, .19], [0, .26, -.08, .19, .13], [0, .32, .04, .1, .05]], 24)); 
    for i in range(5):
        t = (i - 2) * .36
        def f(u, v, t=t): a = t + (u - .5) * .36 * (1 - v * .85); r = .27 + .2 * v; return (math.sin(a) * r * 1.25, .38 + .5 * v * math.cos(t * .5), -.12 - math.cos(a) * r * .55)
        add('M', 'chest', sheet(f, 8, 14, .03)); add('C', 'chest', tube([[math.sin(t) * (.27 + .2 * v) * 1.25, .38 + .5 * v * math.cos(t * .5), -.1 - math.cos(t) * (.27 + .2 * v) * .55, .02 * (1 - v * .8)] for v in np.linspace(0, 1.06, 7)], 8))
    for i in range(7):   # 찢어진 망토
        x0 = (i - 3) / 3.5; L = 1.12 + R.uniform(-.1, .18)
        def f(u, v, x0=x0, L=L): x = x0 + (u - .5) * .42 * (1 - (max(0, v - .7) / .3) ** 1.5 * .95); return (x * (.34 + v * .46), .02 - L * v, -.05 - v * .4 + x * x * (.14 + v * .22) + .03 * math.sin(x * 14) * v)
        add('B', 'cape', sheet(f, 9, 28, .02))
    return dict(A=(.0095, 3, .11, .006, 3600), B=(0, 0, 0, 0, 4600), C=(.0062, 2, 0, 0, 6200), M=(0, 0, 0, 0, 1200), G=(0, 0, 0, 0, 260), K=(0, 0, 0, 0, 500))

SPEC = {'dragon': dragon, 'golem': golem, 'demon': demon}[KIND]()
B = lambda p: Vector((p[0], -p[2], p[1]))   # y위·z앞 → 블렌더 z위·-y앞

def mesh_obj(name, V, F):
    me = bpy.data.meshes.new(name); me.from_pydata([B(p) for p in V], [], F); me.validate(); me.update(); o = bpy.data.objects.new(name, me); S.collection.objects.link(o)
    bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); return o
def active(o):
    for x in bpy.data.objects: x.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o
def mod(o, t, **k):
    m = o.modifiers.new('m', t); [setattr(m, a, b) for a, b in k.items()]; active(o); bpy.ops.object.modifier_apply(modifier=m.name)
def verts(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('co', a); return a.reshape(-1, 3)
def normals(o): a = np.empty(len(o.data.vertices) * 3); o.data.vertices.foreach_get('normal', a); return a.reshape(-1, 3)
def attr(o, name, v): a = o.data.attributes.new(name, 'FLOAT', 'POINT'); a.data.foreach_set('value', np.asarray(v, np.float32))
def ss(a, b, x): x = np.clip((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x)

highs, lows, MAT = [], [], {}
for n in 'ABCMGKT': m = bpy.data.materials.new(n); m.use_nodes = True; MAT[n] = m
for reg, (vox, smo, cell, depth, faces) in SPEC.items():
    V, F = [], []
    for r, j, v, f in PR:
        if r == reg: k = len(V); V += v; F += [tuple(i + k for i in q) for q in f]
    o = mesh_obj('H_' + reg, V, F)
    if vox: mod(o, 'REMESH', mode='VOXEL', voxel_size=vox); mod(o, 'SMOOTH', factor=.5, iterations=smo) if smo else None
    P = verts(o); N = normals(o); n = len(P)
    for c, r, d in DENT:
        if reg in ('A', 'C') and vox: c = np.array(B(c)); D = np.linalg.norm(P - c, axis=1); P -= N * (d * ss(r, r * .35, D))[:, None] if False else N * (d * (1 - ss(r * .4, r, D)))[:, None]
    low_co = P.copy(); shade, glow = np.ones(n), np.zeros(n)
    big = np.array([noise.noise(Vector(p) * 3.1) for p in P]); fine = np.array([noise.noise(Vector(p) * 17) for p in P])
    if cell:    # 비늘·바위 결: 씨앗 점까지 거리 차이로 홈 만들기
        R = np.random.default_rng(3); area = sum(p.area for p in o.data.polygons); idx = R.permutation(n)[:min(n, 9 * int(area / cell ** 2))]; kd = KDTree(len(idx)); seeds = []; taken = KDTree(1)
        cells = {}
        for i in idx:   # 서로 너무 가깝지 않게
            q = tuple((P[i] / cell).astype(int)); s = cell * (.62 if KIND == 'dragon' and P[i][2] > 1.6 else 1) * .82
            if any(np.linalg.norm(P[k] - P[i]) < s for a in (-1, 0, 1) for b in (-1, 0, 1) for c in (-1, 0, 1) for k in cells.get((q[0] + a, q[1] + b, q[2] + c), ())): continue
            cells.setdefault(q, []).append(i); seeds.append(i)
        kd = KDTree(len(seeds)); [kd.insert(P[i], k) for k, i in enumerate(seeds)]; kd.balance(); wob = cell * (.35 if KIND == 'golem' else .12)
        e = np.empty(n); cid = np.empty(n, int)
        for i in range(n):
            p = Vector(P[i]); p += Vector((noise.noise(p * 9), noise.noise(p * 9 + Vector((5, 0, 0))), noise.noise(p * 9 + Vector((0, 7, 0))))) * wob; a, b = kd.find_n(p, 2); e[i] = (b[2] - a[2]) / cell; cid[i] = a[1]
        if KIND == 'dragon': h = ss(0, .55, e); P += N * (depth * (h - .6))[:, None]; shade = .5 + .5 * ss(0, .4, e); glow = (1 - ss(.02, .2, e)) * ss(.02, .3, big) * .55
        elif KIND == 'golem': h = ss(0, .1, e); P += N * (depth * (h - 1) + fine * .004)[:, None]; keep = ss(-.12, .12, big + .12 * (reg == 'A')); shade = .62 + .38 * h; glow = (1 - ss(.02, .085, e)) * keep if reg == 'A' else glow
        else: h = ss(0, .09, e); P += N * (depth * (h - 1))[:, None]; shade = .55 + .45 * h; glow = (1 - ss(.02, .1, e)) * ss(-.02, .2, big) * .8
        shade *= 1 + (R.random(len(seeds))[cid] - .5) * .22
    zz = (P[:, 2] - P[:, 2].min()) / max(1e-6, np.ptp(P[:, 2]))
    shade = shade * (.9 + .16 * big + .1 * fine)
    if reg == 'C': shade *= .86 + .18 * fine * 2 if KIND == 'golem' else 1 + .12 * np.sin(P[:, 2] * 90 + fine * 4) * .4
    if reg == 'M': glow = np.clip(1 - np.abs(np.array([noise.noise(Vector(p) * 5) for p in P])) * 14, 0, 1) * .55; shade *= .8 + .35 * ss(-.2, .4, big)
    if reg == 'B' and KIND == 'demon': shade *= .85 + .3 * zz
    # 가벼운 모델: 무늬를 넣기 전 모양에서 면을 줄임
    lo = o.copy(); lo.data = o.data.copy(); lo.name = 'L_' + reg; S.collection.objects.link(lo); lo.data.vertices.foreach_set('co', low_co.ravel()); lo.data.update()
    mod(lo, 'TRIANGULATE'); t = len(lo.data.polygons); mod(lo, 'DECIMATE', ratio=min(1, faces / t)) if faces < t else None
    o.data.vertices.foreach_set('co', P.ravel()); attr(o, 'shade', np.clip(shade, 0, 1.3)); attr(o, 'glow', np.clip(glow, 0, 1)); o.data.update()
    # 뼈 무게: 가까운 원래 조각의 뼈를 따라감
    clouds = {}
    for r, j, v, f in PR:
        if r == reg: clouds.setdefault(j, []).extend(v)
    trees = {}
    for j, v in clouds.items(): k = KDTree(len(v)); [k.insert(B(p), i) for i, p in enumerate(v)]; k.balance(); trees[j] = k
    soft = .045 if KIND == 'dragon' and reg == 'A' else .012 if KIND == 'demon' and reg == 'A' else .0015
    for j in trees: lo.vertex_groups.new(name=j)
    for v in lo.data.vertices:
        D = {j: k.find(v.co)[2] for j, k in trees.items()}; m = min(D.values()); w = sorted(((math.exp(-(x - m) / soft), j) for j, x in D.items()), reverse=True)[:4]; s = sum(a for a, _ in w)
        for a, j in w:
            if a / s > .02: lo.vertex_groups[j].add([v.index], a / s, 'REPLACE')
    for x, c in ((o, highs), (lo, lows)): x.data.materials.clear(); x.data.materials.append(MAT[reg]); c.append(x); x.data.polygons.foreach_set('use_smooth', [True] * len(x.data.polygons)); x.data.polygons.foreach_set('material_index', [0] * len(x.data.polygons)); x.data.update()
    print('REG', reg, 'high', len(o.data.polygons), 'low', len(lo.data.polygons), flush=True)

for L, nm in ((highs, 'HIGH'), (lows, 'LOW')):
    active(L[0]); [x.select_set(True) for x in L]; bpy.ops.object.join(); L[0].name = nm; L[0].data.name = nm
H, L = highs[0], lows[0]
if KIND == 'golem': mod(L, 'WEIGHTED_NORMAL', weight=60)
active(L); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=.004, area_weight=.3); bpy.ops.uv.pack_islands(margin=.004); bpy.ops.object.mode_set(mode='OBJECT')

# ── 굽기 ──
S.render.engine = 'CYCLES'; S.cycles.device = 'CPU'; S.cycles.samples = 24; S.render.bake.use_selected_to_active = True; S.render.bake.cage_extrusion = .018; S.render.bake.max_ray_distance = .045; S.render.bake.margin = 6
IM = {k: bpy.data.images.new(KIND + '_' + k, TEX, TEX, is_data=(k == 'n')) for k in 'dng'}
hm = bpy.data.materials.new('HM'); hm.use_nodes = True; nt = hm.node_tree; nt.nodes.clear(); N_ = nt.nodes.new; out = N_('ShaderNodeOutputMaterial'); em = N_('ShaderNodeEmission'); nt.links.new(em.outputs[0], out.inputs[0])
sh = N_('ShaderNodeAttribute'); sh.attribute_name = 'shade'; gl = N_('ShaderNodeAttribute'); gl.attribute_name = 'glow'; ao = N_('ShaderNodeAmbientOcclusion'); ao.samples = 8; ao.inputs['Distance'].default_value = .22
pw = N_('ShaderNodeMath'); pw.operation = 'POWER'; pw.inputs[1].default_value = 1.25; mu = N_('ShaderNodeMath'); mu.operation = 'MULTIPLY'; nt.links.new(ao.outputs['AO'], pw.inputs[0]); nt.links.new(pw.outputs[0], mu.inputs[0]); nt.links.new(sh.outputs['Fac'], mu.inputs[1])
H.data.materials.clear(); H.data.materials.append(hm); H.data.polygons.foreach_set('material_index', [0] * len(H.data.polygons)); H.data.update()
for m in MAT.values():
    t = m.node_tree.nodes.new('ShaderNodeTexImage'); t.name = 'BAKE'; m.node_tree.nodes.active = t
def bake(k, kind, src=None):
    for m in MAT.values(): m.node_tree.nodes['BAKE'].image = IM[k]
    if src: nt.links.new(src, em.inputs[0])
    active(L); H.select_set(True); bpy.context.view_layer.objects.active = L; bpy.ops.object.bake(type=kind); print('BAKED', k, flush=True)
bake('n', 'NORMAL'); bake('d', 'EMIT', mu.outputs[0]); S.cycles.samples = 4; bake('g', 'EMIT', gl.outputs['Fac'])

# ── 뼈대 붙이고 내보내기 ──
arm = bpy.data.objects.new('Rig', bpy.data.armatures.new('Rig')); S.collection.objects.link(arm); active(arm); bpy.ops.object.mode_set(mode='EDIT')
for j, p in JO.items(): b = arm.data.edit_bones.new(j); b.head = B(p); b.tail = b.head + Vector((0, .08, 0)); b.parent = arm.data.edit_bones[PAR[j]] if PAR[j] else None
bpy.ops.object.mode_set(mode='OBJECT'); L.parent = arm; md = L.modifiers.new('Armature', 'ARMATURE'); md.object = arm; bpy.data.objects.remove(H)
for m in MAT.values():
    nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); b = nt.nodes.new('ShaderNodeBsdfPrincipled'); nt.links.new(b.outputs[0], o.inputs[0]); T = {}
    for k in 'dng': T[k] = nt.nodes.new('ShaderNodeTexImage'); T[k].image = IM[k]
    nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(T['n'].outputs[0], nm.inputs['Color']); nt.links.new(nm.outputs[0], b.inputs['Normal']); nt.links.new(T['d'].outputs[0], b.inputs['Base Color']); nt.links.new(T['g'].outputs[0], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = 1
IM['g'].scale(512, 512)
for im in IM.values(): im.pack()
os.makedirs(OUT, exist_ok=True); active(L); arm.select_set(True)
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'mon_%s.glb' % KIND), export_format='GLB', use_selection=True, export_image_format='WEBP', export_image_quality=76, export_animations=False, export_yup=True, export_tangents=False)
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'mon_%s.blend' % KIND), compress=True)
print('DONE', KIND, len(L.data.polygons), os.path.getsize(os.path.join(OUT, 'mon_%s.glb' % KIND)), flush=True)
