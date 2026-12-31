"""在此文件所在目录生成两位吉祥物、核对记录和正交检查图。

运行方式
/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python build_mascots.py
"""

from pathlib import Path
from math import pi, cos, sin, sqrt, radians, atan2
from collections import Counter
import json
import struct

import bpy
import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import convex_hull_2d


# ── 尺寸与开关 ─────────────────────────────────────────
# 尺寸依次为宽、高、厚。位置均为身体局部坐标，左负右正、下负上正。
ROOT = Path(__file__).resolve().parent
OUT = ROOT / "shots"
MAKE_SHOTS = True
CHECK_ONLY = False                    # 只读回现有二进制文件，重算验收表
PREVIEW = False                       # 快速试看，交付时关闭
SIDE = 1000
SMALL = 60
FLAT_SAMPLES, CLAY_SAMPLES = 8, 24
BG = "#12173a"
CLAY_BG, CLAY = "#30385a", "#e3e5ec"
RULER = (.66, .44, .275)
PALETTE = {
    "codex": "#8f9cf5", "gemini": "#8fb4f0", "ink": "#07060d",
    "white": "#f7f2ea", "mist": "#a9b7dc", "pink": "#dba0ae",
}
POS = {"codex": (-.6, 0, .4), "gemini": (.6, 0, .4)}
SIZE = {"codex": (.70, .56, .30), "gemini": (.72, .76, .30)}
BUDGET = 9000

# 七个圆心沿椭圆排开。从正下方逆时针，依次给出椭圆参数角与瓣顶半径。
PETAL_AXES = (.210, .137)
PETALS = ((-96, .135), (-53, .135), (-1, .143), (55, .143),
          (104, .157), (153, .145), (216, .138))
NOTCH_RATIO, NOTCH_R, NOTCH_ANGLE = .29, .017, 49  # 凹深占相邻平均半径的比例、圆底半径、半角
SHOULDER = .355                       # 每侧留给过渡曲线的圆弧比例
PETAL_STEPS = (4, 9, 3)               # 圆顶、一侧过渡、半个凹口的段数
CLOUD_STEPS = (4, 4, 4, 4, 4, 2, 2, 2, 2, 1, 1)  # 内圈逐级减少采样
CHEVRON = (-.13, .02, .12, .24)       # 中心、外宽、外高
ELBOW = .036                          # 折角处的中线半径
SIGN_WEIGHT, SIGN_LIFT = .055, .012
DASH_X, DASH_W = .14, .19
CLOUD_SLEEP = (.13, -.03, .12, .05)   # 右眼中心、线长、线宽

# 星芒用四段对称的弧连接四枚圆头。腰点在第一象限的对角线上。
WAIST = .168
TIP_R, TIP_DEPTH = .070, .120
TIP_ANGLE = 70
STAR_N, ARM_ROWS, TIP_ROWS = 32, 8, 7
STAR_EYE = (.085, -.02, .045, .058, .014)  # 右眼中心、宽、高、露出高度
STAR_SLEEP = (.070, .018, .013, .008)       # 外宽、线粗、下弯量、露出高度
BLUSH = (.155, -.07, .06, .006)

# 两顶帽子共用同一个版型，锚点位于翻边中心。弯曲半径由根部逐渐减小。
HAT_AT = {"codex": (-.110, 0, .269), "gemini": (-.013, 0, .355)}
TILT, TURN_TO = 25, 187
CUFF_W, CUFF_D, FUR, DIP = .190, .168, .045, .006
CROWN_R, CROWN_D, CROWN_START = .078, .068, .032
ROLL = ((.024, .073), (.028, .077))   # 翻边上方两圈的高度、半宽
BEND_START, BEND_END, TAPER, NECK = .124, .051, 1.65, .011
POM_D, POM_OFFSET = .070, .026
HAT_N, HAT_ROWS = 32, 22
TAU = 2 * pi
SLOTS = {
    "codex": ("codex",), "codex_eye_open": ("white",),
    "codex_eye_closed": ("white",), "codex_cap": ("white", "mist"),
    "gemini": ("gemini",), "gemini_eye_open": ("ink",),
    "gemini_eye_closed": ("ink",), "gemini_blush": ("pink",),
    "gemini_cap": ("white", "mist")
}


def rgb(hexcode):
    def linear(n):
        c = n / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    return tuple(linear(n) for n in bytes.fromhex(hexcode[1:])) + (1.,)


def palette():
    mats = {}
    for name, value in PALETTE.items():
        m = bpy.data.materials.new(name)
        # 此版软件为新材质自动创建节点树，保留空树，色号仅存于视口属性。
        if m.node_tree:
            m.node_tree.nodes.clear()
        m.diffuse_color, m.roughness, m.metallic = rgb(value), 1., 0.
        mats[name] = m
    return mats


def project(mesh, invert=False):
    # 正背完全共用投影。导出器自带一次纵向翻转，只在导出时预补偿。
    points = np.asarray([v.co[:] for v in mesh.vertices])[:, (0, 2)]
    uv = (points - points.min(0)) / np.ptp(points, axis=0)
    if invert:
        uv[:, 1] = 1 - uv[:, 1]
    layer = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
    loops = np.empty(len(mesh.loops), dtype=np.int32)
    mesh.loops.foreach_get("vertex_index", loops)
    layer.data.foreach_set("uv", uv[loops].astype(np.float32).ravel())
    mesh.update()


class Shell:
    """用一圈圈的截面缝合封闭表面。相接的环共用顶点。"""
    def __init__(self):
        self.p, self.faces, self.slots = [], [], []

    def v(self, xyz):
        self.p.append(tuple(xyz))
        return len(self.p) - 1

    def face(self, indices, slot=0):
        self.faces.append(tuple(indices))
        self.slots.append(slot)

    def band(self, a, b, slot=0):
        if len(a) > len(b):
            a, b = b, a
        m, n = len(a), len(b)
        assert m == 1 or m == n or m * 2 == n
        for j in range(m if m != 1 else n):
            if m == 1:
                self.face((a[0], b[j], b[(j+1) % n]), slot)
            elif m == n:
                self.face((a[j], b[j], b[(j+1) % n], a[(j+1) % m]), slot)
            else:
                k, nxt = 2*j, a[(j+1) % m]
                self.face((a[j], b[k], b[k+1]), slot)
                self.face((a[j], b[k+1], nxt), slot)
                self.face((nxt, b[k+1], b[(k+2) % n]), slot)

    def ring(self, n, fn):
        return [self.v(fn(TAU*j/n)) for j in range(n)]

    def finish(self, name, mats, parent=None, offset=(0, 0, 0)):
        me = bpy.data.meshes.new(name)
        for key in SLOTS[name]:
            me.materials.append(mats[key])
        me.from_pydata(self.p, [], self.faces)
        me.polygons.foreach_set("material_index", np.array(self.slots, dtype=np.int32))
        assert not me.validate(), f"{name} 存在无效的面"
        bm = bmesh.new()
        bm.from_mesh(me)
        assert all(e.is_manifold for e in bm.edges), name + " 有开口"
        bmesh.ops.recalc_face_normals(bm, faces=list(bm.faces))
        for f in bm.faces:
            f.smooth = True
        assert all(e.is_contiguous for e in bm.edges)
        assert bm.calc_volume(signed=True) > 0
        bm.to_mesh(me)
        bm.free()
        me.update()
        project(me)
        obj = bpy.data.objects.new(name, me)
        bpy.context.collection.objects.link(obj)
        obj.parent = parent
        obj.location = offset
        return obj


def bezier(a, b, c, d, t):
    s = 1-t
    return a*s**3 + 3*b*t*s*s + 3*c*t*t*s + d*t**3


def cloud_edge():
    # 用相邻两瓣的外公切线量凹深，避免侧边圆心靠得近时凹口被抹平。
    centers = np.array([(cos(radians(a)), sin(radians(a))) for a, _ in PETALS])*PETAL_AXES
    joins = []
    for i, (_, r) in enumerate(PETALS):
        j = (i+1) % len(PETALS)
        delta = centers[j]-centers[i]
        length = np.linalg.norm(delta)
        tilt = (r-PETALS[j][1])/length
        normal = (delta*tilt + np.array([delta[1], -delta[0]])*sqrt(1-tilt**2))/length
        joins.append(atan2(normal[1], normal[0]))

    top, flank, bottom = PETAL_STEPS
    spans = [(a-joins[i-1]) % TAU for i, a in enumerate(joins)]
    angle = radians(NOTCH_ANGLE)
    points = []
    for i, (_, r) in enumerate(PETALS):
        j = (i+1) % len(PETALS)
        other = PETALS[j][1]
        for f in np.linspace(SHOULDER, 1-SHOULDER, top, endpoint=False):
            a = joins[i-1] + spans[i]*f
            points.append(centers[i] + r*np.array([cos(a), sin(a)]))
        n = np.array([cos(joins[i]), sin(joins[i])])
        t = np.array([-n[1], n[0]])
        left, right = centers[i]+r*n, centers[j]+other*n
        depth = NOTCH_RATIO*(r+other)/2
        center = (left+right)/2 - n*(depth-NOTCH_R)

        # 两边各用一段相切的曲线，从大圆过渡到凹口底部的小圆弧。
        def shoulder(k, direction):
            phi = SHOULDER*spans[k]
            p = centers[k]+PETALS[k][1]*(cos(phi)*n-sin(phi)*direction)
            q = center-NOTCH_R*(cos(angle)*n + sin(angle)*direction)
            arm = np.linalg.norm(q-p)/(3*cos((phi+angle)/4)**2)
            first = p + arm*(cos(phi)*direction+sin(phi)*n)
            last = q - arm*(cos(angle)*direction-sin(angle)*n)
            return [bezier(p, first, last, q, u/flank) for u in range(flank)]

        points.extend(shoulder(i, t))
        for a in np.linspace(-angle, angle, 2*bottom+1):
            points.append(center + NOTCH_R*(sin(a)*t-cos(a)*n))
        points.extend(shoulder(j, -t)[:0:-1])

    edge = np.array(points)
    return (edge-(edge.max(0)+edge.min(0))/2) * (SIZE["codex"][:2]/np.ptp(edge, axis=0))


def cloud():
    # 中央垫一整个椭球。靠近正背面的眼睛时减弱分瓣，只在外圈留足凹深。
    shape = Shell()
    w, h, d = SIZE["codex"]
    edge = cloud_edge()
    core = edge * .94 / np.linalg.norm(edge/(w/2, h/2), axis=1)[:, None]
    belt = [shape.v((x, 0, z)) for x, z in edge]
    for side in (-1, 1):
        prev = [shape.v((0, side*d/2, 0))]
        for i, step in enumerate(CLOUD_STEPS, 1):
            a = i*pi/(2*(len(CLOUD_STEPS)+1))
            t = sin(a)
            path = t*(core + (edge-core)*t**3.5)
            ring = [shape.v((x, side*cos(a)*d/2, z)) for x, z in path[::step]]
            shape.band(prev, ring)
            prev = ring
        shape.band(prev, belt)
    return shape


def star():
    # 中央是一颗胖椭球。四个切口各自长出一条臂，臂的宽和厚分别过渡到椭圆头。
    shape = Shell()
    width, height, depth = SIZE["gemini"]
    n = STAR_N // 2
    k = WAIST
    core = depth / 2
    # 正背两片的四个角相接，其余边界作为四个圆截面的根。
    grid = {}
    for side in (-1, 1):
        for i in range(n+1):
            for j in range(n+1):
                u, v = -cos(pi*i/n), -cos(pi*j/n)
                if i in (0, n) and j in (0, n) and side > 0:
                    idx = grid[-1, i, j]
                else:
                    y = side*core*sqrt(max(0, 1 - .5*(u*u+v*v)))
                    idx = shape.v((k*u, y, k*v))
                grid[side, i, j] = idx
                if i*j:
                    shape.face((grid[side,i-1,j-1], grid[side,i,j-1],
                                idx, grid[side,i-1,j]))
    angle = radians(TIP_ANGLE)
    for vertical, length in ((False, width/2), (True, height/2)):
        for sign in (-1, 1):
            def point(x, y, z):
                return (z, y, sign*x) if vertical else (sign*x, y, z)

            edge = n if sign == 1 else 0
            prev = []
            for j in range(2*n):
                side = -1 if j < n else 1
                r = min(j, 2*n-j)
                prev.append(grid[side, r, edge] if vertical else grid[side, edge, r])
            # 厚度先在圆心处收至指定值，正面轮廓再往前一圈才与圆头相切。
            x0 = length - TIP_R
            x1 = x0 + TIP_R*cos(angle)
            arm = (x1-k)/3
            end = TIP_R*sin(angle)
            thick = core/sqrt(2)
            for i in range(1, ARM_ROWS+TIP_ROWS):
                if i < ARM_ROWS:
                    t = i/(ARM_ROWS-1)
                    x = k + (x0-k)*t
                    rz = bezier(k, k-arm, end+arm*cos(angle)/sin(angle), end, (x-k)/(x1-k))
                    ry = bezier(thick, thick*(1-(x0-k)/(3*k)), TIP_DEPTH/2, TIP_DEPTH/2, t)
                else:
                    a = angle * (ARM_ROWS+TIP_ROWS-i)/TIP_ROWS
                    x = x0 + TIP_R*cos(a)
                    rz, ry = TIP_R*sin(a), (TIP_DEPTH/2)*sin(a)
                count = STAR_N//2 if ARM_ROWS+TIP_ROWS-i <= 2 else STAR_N
                row = shape.ring(count, lambda t: point(x, -ry*sin(t), -rz*cos(t)))
                shape.band(prev, row)
                prev = row
            shape.band(prev, [shape.v(point(length, 0, 0))])
    return shape


def front(body):
    mesh = body.data
    mesh.calc_loop_triangles()
    surface = BVHTree.FromPolygons([v.co for v in mesh.vertices],
                                  [t.vertices[:] for t in mesh.loop_triangles],
                                  all_triangles=True)

    def attach(x, z, rise):
        p, _, _, _ = surface.ray_cast((x, -1, z), (0, 1, 0))
        assert p is not None, f"五官超出 {body.name} 的轮廓"
        return x, p.y-rise, z
    return attach


def oval(shape, fn, count, rows, reduce=0):
    # 从贴入身体的那端到露在外面的那端，赤道恰好压在表面。
    prev = [shape.v(fn(0, 0, -1))]
    for i in range(1, rows):
        a = pi*i/rows
        n = count//2 if min(i, rows-i) <= reduce else count
        row = shape.ring(n, lambda t: fn(sin(a)*cos(t), sin(a)*sin(t), -cos(a)))
        shape.band(prev, row)
        prev = row
    shape.band(prev, [shape.v(fn(0, 0, 1))])


def stroke(shape, attach, path, width, lift, count=12, rounds=6):
    # 一笔一条管，截面为椭圆。两端按切线继续做半个椭球。
    r = width/2
    def cap_angles(angle):
        # 斜笔画的圆头加上正左、正上等极值点，保证最下沿对齐。
        t = abs((angle+pi/4) % (pi/2) - pi/4)
        if .4 < t < .78:
            return [t/2, t, pi/2-t, (pi-t)/2, pi/2]
        return [i*pi/(2*rounds) for i in range(1, rounds+1)]

    seq = [(path[0], -a) for a in reversed(cap_angles(path[0][2]))]
    seq.extend((p, 0) for p in path)
    seq.extend((path[-1], a) for a in cap_angles(path[-1][2]))
    prev = []
    for (x, z, a), b in seq:
        px, pz = x+r*cos(a)*sin(b), z+r*sin(a)*sin(b)
        if abs(cos(b)) < 1e-6:
            row = [shape.v(attach(px, pz, 0))]
        else:
            def cross(t):
                dr = r*cos(b)*cos(t)
                return attach(px-dr*sin(a), pz+dr*cos(a), lift*cos(b)*sin(t))
            row = shape.ring(count, cross)
        if prev:
            shape.band(prev, row)
        prev = row


def bar(cx, z, length, weight, segments):
    return [(cx+(length-weight)*(i/segments-.5), z, 0) for i in range(segments+1)]


def chevron():
    # 用外框和笔画粗细反求折角，使两段直线和中间的小圆弧相切。
    cx, cz, w, h = CHEVRON
    low, high = 0., pi/2
    dx, dz = w-SIGN_WEIGHT, (h-SIGN_WEIGHT)/2
    for _ in range(45):
        a = (low+high)*.5
        if dz*sin(a) + ELBOW*(cos(a)-1) < dx*cos(a):
            low = a
        else:
            high = a
    start = cx-dx/2
    bend = start+dx-ELBOW
    pts = [(start+(dx-ELBOW*(1-cos(a)))*i/4,
            cz+dz-(dz-ELBOW*sin(a))*i/4, a-pi/2) for i in range(4)]
    for i in range(9):
        t = a*(1-i/4)
        pts.append((bend+ELBOW*cos(t), cz+ELBOW*sin(t), t-pi/2))
    return pts + [(x, 2*cz-z, -pi-t) for x,z,t in reversed(pts[:4])]


def face(body, mats):
    name, fit = body.name, front(body)
    awake, sleep = Shell(), Shell()
    if name == "codex":
        stroke(awake, fit, chevron(), SIGN_WEIGHT, SIGN_LIFT)
        z = CHEVRON[1] - (CHEVRON[3]-SIGN_WEIGHT)/2
        stroke(awake, fit, bar(DASH_X, z, DASH_W, SIGN_WEIGHT, 7),
               SIGN_WEIGHT, SIGN_LIFT)
        x, z, w, h = CLOUD_SLEEP
        for sign in (-1, 1):
            stroke(sleep, fit, bar(sign*x, z, w, h, 4), h, SIGN_LIFT)
    else:
        blush = Shell()
        for sign in (-1, 1):
            x, z, w, h, rise = STAR_EYE
            oval(awake, lambda u,v,k: fit(sign*x+u*w/2, z+v*h/2, k*rise), 20, 8)
            wide, line, sag, lift = STAR_SLEEP
            r = ((wide-line)**2/4 + sag**2)/(2*sag)
            a = np.arccos(1-sag/r)
            path = [(sign*x+r*sin(t), z-sag/2+r*(1-cos(t)), t)
                    for t in np.linspace(-a, a, 9)]
            stroke(sleep, fit, path, line, lift)
            x, z, size, rise = BLUSH
            oval(blush, lambda u,v,k: fit(sign*x+u*size/2, z+v*size/2, k*rise), 20, 8, 1)
        blush.finish(name+"_blush", mats, body)
    awake.finish(name+"_eye_open", mats, body)
    sleep.finish(name+"_eye_closed", mats, body)


def cap():
    # 翻边、帽底和帽冠缝成同一层外皮。前后略下垂，让厚翻边贴着额头。
    hat = Shell()
    a, b = radians(TILT), radians(TURN_TO)
    base = Vector((0, 0, 0))

    def section(center, angle, rx, ry, dip, step=1):
        def point(t):
            dx, dy, dz = rx*cos(t), ry*sin(t), -dip*sin(t)**2
            return center+Vector((dx*cos(angle)-dz*sin(angle), dy,
                                  dx*sin(angle)+dz*cos(angle)))
        return hat.ring(HAT_N//step, point)

    r = FUR/2
    prev = [hat.v((sin(a)*r, 0, -cos(a)*r))]
    # 保留截面最外、最上、最下三处的顶点，便于直接量取帽口和翻边。
    for deg in (*range(-90, 1, 18), 22.5, 45, 67.5, 90, 107):
        v = radians(deg)
        offset = Vector((-sin(a), 0, cos(a))) * (r*sin(v))
        row = section(offset, a, CUFF_W/2-r+r*cos(v), CUFF_D/2-r+r*cos(v), DIP)
        hat.band(prev, row)
        prev = row

    for height, width in ROLL:
        offset = Vector((-sin(a), 0, cos(a))) * height
        row = section(offset, a, width, width-(CROWN_R-CROWN_D), DIP)
        hat.band(prev, row, 1)
        prev = row

    # 弧长按弯曲半径积分，截面始终垂直于中线，弯内侧留出足够半径。
    base += Vector((-sin(a), 0, cos(a)))*CROWN_START
    for i in range(HAT_ROWS+1):
        t = i/HAT_ROWS
        angle = a + (b-a)*t
        if i:
            da = (b-a)/HAT_ROWS
            mid = angle-da*.5
            rad = BEND_START + (BEND_END-BEND_START)*(i-.5)/HAT_ROWS
            base += Vector((-sin(mid), 0, cos(mid))) * (rad*da)
        row = section(base, angle, CROWN_R+(NECK-CROWN_R)*t**TAPER,
                      CROWN_D+(NECK-CROWN_D)*t**TAPER, DIP*(1-t)**4, 2 if t>.67 else 1)
        hat.band(prev, row, 1)
        prev = row
    axis = Vector((-sin(b), 0, cos(b)))
    hat.band(prev, [hat.v(base + axis*.01)], 1)
    center = base + axis*POM_OFFSET
    oval(hat, lambda u,v,k: center+Vector((u, k, v))*POM_D/2, 28, 14, 3)
    return hat


def model():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.context.preferences.filepaths.file_preview_type = "NONE"  # 不往用户目录写缩略图
    scene = bpy.context.scene
    scene.name = "小云朵与小星芒"
    mats = palette()
    for name, geometry in (("codex", cloud()), ("gemini", star())):
        body = geometry.finish(name, mats, None, POS[name])
        face(body, mats)
        cap().finish(name+"_cap", mats, body, HAT_AT[name])
    bpy.context.view_layer.update()
    for name in SLOTS:
        obj = bpy.data.objects[name]
        print(f"{name}　{len(obj.data.loop_triangles):,} 个三角面")
    for name in POS:
        count = sum(len(ob.data.loop_triangles) for ob in scene.objects if ob.name.startswith(name))
        print(name, "总计", count)
        assert count <= BUDGET
    return scene


def save(scene):
    # 两套眼睛都要进入二进制文件，源文件打开时只显示睁眼。
    for ob in scene.objects:
        project(ob.data, invert=True)
    bpy.ops.export_scene.gltf(
        filepath=str(ROOT / "mascots.glb"), export_format="GLB", check_existing=False,
        export_yup=True, export_apply=True, export_normals=True, export_texcoords=True,
        export_materials="VIEWPORT", export_cameras=False, export_lights=False,
        export_animations=False, export_skins=False, export_morph=False,
        export_extras=False, export_image_format="NONE", use_visible=False)
    for ob in scene.objects:
        project(ob.data)
        if ob.name.endswith("_closed"):
            ob.hide_set(True)
            ob.hide_render = True
    # 直接打开即为正面正交视图，按占位色显示。
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type != "VIEW_3D":
                continue
            view = area.spaces.active
            view.overlay.show_overlays = False
            view.shading.type = "SOLID"
            view.shading.color_type = "MATERIAL"
            view.shading.light = "FLAT"
            view.region_3d.view_perspective = "ORTHO"
            view.region_3d.view_location = (0, 0, .48)
            view.region_3d.view_distance = 1.6
            view.region_3d.view_rotation = Vector((0, 1, 0)).to_track_quat("-Z", "Y")
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT / "mascots.blend"), check_existing=False)


# ── 检查图。以下相机、照明和材质只在存完源文件之后临时建立 ──────────
def swatch(name, color, gray=False):
    mat = bpy.data.materials.new(name)
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
    nodes.clear()
    out = nodes.new("ShaderNodeOutputMaterial")
    lit = nodes.new("ShaderNodeEmission")
    link(lit.outputs[0], out.inputs[0])
    lit.inputs[0].default_value = rgb(color)
    if gray:
        # 柔和的左上方大光源，用余弦近似半球照明，再叠上短程环境光遮蔽。
        normal = nodes.new("ShaderNodeNewGeometry").outputs["Normal"]
        dot = nodes.new("ShaderNodeVectorMath")
        dot.operation = "DOT_PRODUCT"
        link(normal, dot.inputs[0])
        dot.inputs[1].default_value = Vector((-.52, -.56, .72)).normalized()
        light = nodes.new("ShaderNodeMath")
        light.operation = "MULTIPLY_ADD"
        link(dot.outputs[1], light.inputs[0])
        light.inputs[1].default_value = .406
        light.inputs[2].default_value = .60
        ao = nodes.new("ShaderNodeAmbientOcclusion")
        ao.samples = 12
        ao.inputs["Distance"].default_value = .11
        multiply = nodes.new("ShaderNodeMath")
        multiply.operation = "MULTIPLY"
        link(ao.outputs["AO"], multiply.inputs[0])
        link(light.outputs[0], multiply.inputs[1])
        link(multiply.outputs[0], lit.inputs[1])
    return mat


def camera_setup(scene):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.use_denoising = False
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.max_bounces = 0
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.render.image_settings.color_depth = "8"
    scene.render.resolution_percentage = 100
    scene.render.dither_intensity = 0
    scene.view_settings.view_transform = "Standard"
    world = bpy.data.worlds.new("检查底色")
    scene.world = world
    cam = bpy.data.cameras.new("检查相机")
    cam.type = "ORTHO"
    scene.camera = bpy.data.objects.new("正交", cam)
    scene.collection.objects.link(scene.camera)
    return world.node_tree.nodes.get("Background")


def compose(scene, bg, tag, objects, angle=0, elevation=0, clay=False, wide=False):
    w, h = ((2400, 960) if wide else (SIDE, SIDE))
    if PREVIEW:
        w, h = w//2, h//2
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.cycles.samples = (4 if clay else 3) if PREVIEW else (CLAY_SAMPLES if clay else FLAT_SAMPLES)
    bg.inputs[0].default_value = rgb(CLAY_BG if clay else BG)
    bpy.context.view_layer.material_override = bpy.data.materials.get("白模") if clay else None
    for ob in scene.objects:
        if ob.type == "MESH":
            ob.hide_render = ob not in objects
    bpy.context.view_layer.update()
    cam = scene.camera
    a, b = radians(angle), radians(elevation)
    direction = Vector((sin(a)*cos(b), -cos(a)*cos(b), sin(b)))
    rot = (-direction).to_track_quat("-Z", "Y")
    inv = rot.inverted()
    pts = np.array([tuple(inv @ (ob.matrix_world @ v.co)) for ob in objects for v in ob.data.vertices])
    middle = (pts.max(0)+pts.min(0))/2
    spans = np.ptp(pts, axis=0)
    cam.rotation_euler = rot.to_euler()
    cam.location = rot @ Vector(middle) + direction*4
    cam.data.ortho_scale = max(spans[0], spans[1]*w/h) * (1.105 if wide else 1.14)
    scene.render.filepath = str(OUT / ("mascot_"+tag+".png"))
    bpy.ops.render.render(write_still=True)


def thumbnail():
    # 按整张正面图做面积采样，不单独放大脸。按原始色值缩小，保存时只编码一次。
    tiles = []
    for name in POS:
        im = bpy.data.images.load(str(OUT / f"mascot_{name}_front_color.png"))
        im.colorspace_settings.name = "Non-Color"
        k = im.size[0]
        a = np.empty(k*k*4, dtype=np.float32)
        im.pixels.foreach_get(a)
        srgb = a.reshape(k, k, 4)[:, :, :3]
        p = np.arange(k)[None, :]
        q = np.arange(SMALL)[:, None] * (k/SMALL)
        filt = np.maximum(0, np.minimum(p+1, q+k/SMALL)-np.maximum(p, q))*(SMALL/k)
        tiles.append(np.stack([filt @ srgb[:,:,i] @ filt.T for i in range(3)], axis=2))
        bpy.data.images.remove(im)
    out = bpy.data.images.new("六十像素", width=SMALL*2, height=SMALL, alpha=False, float_buffer=True)
    pixels = np.ones((SMALL, SMALL*2, 4), dtype=np.float32)
    c = np.concatenate(tiles, axis=1)
    pixels[:,:,:3] = np.where(c <= .04045, c/12.92, ((c+.055)/1.055)**2.4)
    out.pixels.foreach_set(pixels.ravel())
    out.file_format = "PNG"
    out.filepath_raw = str(OUT / "mascot_small.png")
    out.save()


def pictures(scene):
    OUT.mkdir(exist_ok=True)
    bg = camera_setup(scene)
    flat = {k: swatch("检查色_"+k, v) for k, v in PALETTE.items()}
    swatch("白模", CLAY, True)
    for name, keys in SLOTS.items():
        ob = bpy.data.objects[name]
        ob.hide_set(False)
        for i, key in enumerate(keys):
            ob.data.materials[i] = flat[key]

    def group(name, asleep=False):
        skip = "_open" if asleep else "_closed"
        return [bpy.data.objects[k] for k in SLOTS if k.startswith(name) and not k.endswith(skip)]

    for name in POS:
        compose(scene, bg, name+"_front_color", group(name))
        compose(scene, bg, name+"_asleep_color", group(name, True))
        compose(scene, bg, name+"_34_clay", group(name), -35, 25, True)
        compose(scene, bg, name+"_side_clay", group(name), 90, 0, True)
    # 比例图单独对齐脚底，前面的源文件和二进制文件不受影响。
    bpy.data.objects["codex"].location = (-.82, 0, SIZE["codex"][1]/2)
    bpy.data.objects["gemini"].location = (.11, 0, SIZE["gemini"][1]/2)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(.95, 0, RULER[1]/2))
    cube = bpy.context.object
    cube.dimensions = (RULER[0], RULER[2], RULER[1])
    cube.data.materials.append(swatch("比例尺", "#a2a6b3"))
    compose(scene, bg, "lineup_color", group("codex")+group("gemini")+[cube], wide=True)
    thumbnail()


# ── 从磁盘回读二进制，验收不依赖生成场景 ────────────────────────
def read_glb():
    data = (ROOT / "mascots.glb").read_bytes()
    assert struct.unpack_from("<4sII", data) == (b"glTF", 2, len(data))
    length, kind = struct.unpack_from("<I4s", data, 12)
    assert kind == b"JSON"
    info = json.loads(data[20:20+length])
    size, kind = struct.unpack_from("<I4s", data, 20+length)
    assert kind == b"BIN\0" and size+length+28 == len(data)
    buf = memoryview(data)[28+length:]

    def read(index):
        a = info["accessors"][index]
        v = info["bufferViews"][a["bufferView"]]
        offset = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        dtype = np.dtype({5121: "u1", 5123: "<u2", 5125: "<u4", 5126: "<f4"}[a["componentType"]])
        width = {"VEC3": 3, "VEC2": 2, "SCALAR": 1}[a["type"]]
        return np.ndarray((a["count"], width), dtype, buf, offset,
                          strides=(v.get("byteStride", width*dtype.itemsize), dtype.itemsize))
    return info, read


def solid_test(name, p, indices):
    # 在色号分界处按坐标合并重名顶点，再查每条边是否恰有两个反向的邻面。
    points, inverse = np.unique(p, axis=0, return_inverse=True)
    tri = inverse.reshape(-1)[indices]
    edges = Counter((int(a), int(b)) for row in tri for a, b in zip(row, row[[1,2,0]]))
    assert all(a != b and c == 1 and edges[b,a] == 1 for (a,b), c in edges.items()), name
    # 分别检查每个连通块的有向体积，避免两只眼睛中有一只朝内。
    neighbors = [[] for _ in points]
    for a,b in edges:
        neighbors[a].append(b)
    labels = np.full(len(points), -1)
    parts = 0
    for i in range(len(points)):
        if labels[i] >= 0:
            continue
        todo = [i]
        while todo:
            j = todo.pop()
            if labels[j] == -1:
                labels[j] = parts
                todo.extend(neighbors[j])
        parts += 1
    assert parts == (1 if name in POS else 2), (name, parts)
    trees = []
    for part in range(parts):
        idx = tri[labels[tri[:,0]] == part]
        a,b,c = points[idx].transpose(1,0,2)
        assert np.sum(a * np.cross(b,c)) > 0, name
        tree = BVHTree.FromPolygons(points, idx, all_triangles=True)
        assert all(set(idx[i]) & set(idx[j]) for i,j in tree.overlap(tree)), (name, "表面发生自交")
        trees.append(tree)
    # 毛球与帽尖须交叠，左右眼、两笔记号、两片腮红各自分开。
    if len(trees) == 2:
        assert bool(trees[0].overlap(trees[1])) == name.endswith("_cap"), name
    return trees


def check_outlines(vertices, trees):
    # 二进制文件中正面是 +Z。按正面轮廓的凸包找跨过凹口的弦，量到谷底的垂距。
    cloud = vertices["codex"]
    rim = cloud[np.abs(cloud[:, 2]) < 1e-7, :2]
    rim = rim[np.argsort(np.arctan2(rim[:, 1], rim[:, 0]))]
    hull = sorted(convex_hull_2d([Vector(p) for p in rim]))
    valleys, depths = [], []
    for i, j in zip(hull, hull[1:] + [hull[0]+len(rim)]):
        if j == i+1:
            continue
        arc = rim[np.arange(i, j+1) % len(rim)] - rim[i]
        dx, dy = arc[-1]
        distances = (arc[:, 1]*dx-arc[:, 0]*dy)/np.linalg.norm(arc[-1])
        valleys.append((i+int(distances.argmax())) % len(rim))
        depths.append(distances.max())
    assert len(valleys) == 7 and min(depths) > .03, "云瓣数量或凹深异常"

    # 用谷底分瓣，沿每瓣外缘向正面发射射线。毛球和翻边都计入遮挡。
    valleys.sort()
    covered = []
    for i, j in zip(valleys, valleys[1:] + [valleys[0]+len(rim)]):
        arc = rim[np.arange(i, j+1) % len(rim)]
        if any(tree.ray_cast((x, y, 0), (0, 0, 1))[0] is not None
               for x, y in arc for tree in trees["codex_cap"]):
            covered.append(arc)
    assert len(covered) == 1 and np.isclose(covered[0][:, 1].max(), rim[:, 1].max()), "遮挡了其他云瓣"

    star = vertices["gemini"]
    outline = star[np.abs(star[:, 2]) < 1e-7, :2]
    corners = outline[np.isclose(abs(outline[:, 0]), abs(outline[:, 1]))]
    waist = np.linalg.norm(corners, axis=1).min()
    assert len(corners) == 4 and waist >= .20
    for axis in (0, 1):
        for sign in (-1, 1):
            along = sign*star[:, axis]
            section = star[np.isclose(along, along.max()-TIP_R)]
            assert np.isclose(np.ptp(section[:, 2]), TIP_DEPTH), "圆头厚度异常"
    # 用整顶帽子的最低点作下界，斜边上方仍露出的小段不计入。
    base = corners[:, 1].max()
    visible = (vertices["gemini_cap"][:, 1].min()-base)/(star[:, 1].max()-base)
    assert visible >= .5, "星芒的帽子压得过低"
    print(f"七处凹深 {min(depths):.4f} 至 {max(depths):.4f}，六瓣完整露出")
    print(f"星芒对角线半径 {waist:.4f}，上尖露出至少 {visible:.0%}")
    return min(depths), max(depths), waist, visible


def verify():
    g, read = read_glb()
    nodes, materials = g["nodes"], g["materials"]
    assert not any(g.get(k) for k in ("cameras", "lights", "textures", "images", "animations",
                                      "skins", "extensions", "extensionsUsed"))
    assert len(nodes) == len(g["meshes"]) == len(SLOTS)
    assert {n["name"] for n in nodes} == set(SLOTS)
    assert {m["name"] for m in materials} == set(PALETTE) and len(materials) == len(PALETTE)
    for m in materials:
        props = m["pbrMetallicRoughness"]
        assert np.allclose(props["baseColorFactor"], rgb(PALETTE[m["name"]]), atol=1e-7)
        assert props["metallicFactor"] == 0 and props.get("roughnessFactor", 1) == 1
    parents = {}
    for node in nodes:
        for i in node.get("children", []):
            assert i not in parents
            parents[i] = node["name"]
    assert {nodes[i]["name"] for i in g["scenes"][g["scene"]]["nodes"]} == set(POS)

    rows, trees, vertices = {}, {}, {}
    for i, node in enumerate(nodes):
        name = node["name"]
        assert parents.get(i) == (None if name in POS else name.split("_")[0])
        assert not any(k in node for k in ("matrix", "rotation", "scale"))
        x,y,z = HAT_AT[parents[i]] if name.endswith("_cap") else POS.get(name, (0,0,0))
        tr = np.array(node.get("translation", [0.,0.,0.]))
        assert np.allclose(tr, (x,z,-y), atol=1e-7)
        mesh = g["meshes"][node["mesh"]]
        assert mesh["name"] == name
        ids, points, indices, uv = [], [], [], []
        count = 0
        for prim in mesh["primitives"]:
            assert prim.get("mode", 4) == 4
            ids.append(materials[prim["material"]]["name"])
            attr = prim["attributes"]
            xyz, normal, tex = [read(attr[k]).astype(float) for k in ("POSITION","NORMAL","TEXCOORD_0")]
            assert len(xyz) == len(normal) == len(tex) and np.isfinite(xyz).all()
            assert np.allclose(np.linalg.norm(normal, axis=1), 1, atol=1e-5)
            assert tex.min() >= 0 and tex.max() <= 1
            idx = read(prim["indices"]).astype(int).reshape(-1, 3)
            a,b,c = xyz[idx].transpose(1,0,2)
            dot = np.sum(np.cross(b-a,c-a)*normal[idx].mean(axis=1), axis=1)
            assert np.all(dot > 0), (name, "发现退化面或反向法线", dot.min())
            indices.append(idx+count)
            count += len(xyz)
            points.append(xyz)
            uv.append(tex)
        assert sorted(ids) == sorted(SLOTS[name])
        p, idx, tex = map(np.concatenate, (points, indices, uv))
        offset = tr if name not in POS else np.zeros(3)
        vertices[name] = p + offset
        trees[name] = solid_test(name, p+offset, idx)
        err = None
        if name in POS:
            assert np.allclose(np.ptp(p, axis=0), SIZE[name], atol=1e-7)
            assert np.allclose(p.min(0)+p.max(0), 0, atol=1e-7)
            assert np.all(tex.min(0) == 0) and np.all(tex.max(0) == 1)
            expected = (p[:,:2]-p[:,:2].min(0))/np.ptp(p[:,:2], axis=0)
            err = np.abs(tex-expected).max()
            assert err < 2e-7
        rows[name] = (parents.get(i), ids, len(idx), count, err)
    totals = {}
    for name in POS:
        keys = [k for k in SLOTS if k.startswith(name)]
        total = sum(rows[k][2] for k in keys)
        assert total <= BUDGET
        extent = np.ptp(np.concatenate([vertices[k] for k in keys]), axis=0)
        totals[name] = (total, extent)
        body = trees[name][0]
        for part in keys[1:]:
            contacts = sum(bool(body.overlap(tree)) for tree in trees[part])
            assert contacts == (1 if part.endswith("_cap") else 2), (part, "贴合情况异常")
            for other in keys[1:]:
                if other >= part or ("_eye_" in part and "_eye_" in other):
                    continue
                assert not any(a.overlap(b) for a in trees[part] for b in trees[other]), (part, other)
        print(f"{name} 回读通过，共 {total} 个三角面，身体投影最大误差 {rows[name][4]:.3g}")
    return rows, totals, vertices, check_outlines(vertices, trees)


def check_images():
    # 核对保存后的图片尺寸和底色，包含由两张原图缩成的六十像素拼图。
    test = {f"{k}_{s}": (SIDE, SIDE) for k in POS
            for s in ("front_color", "asleep_color", "34_clay", "side_clay")}
    test.update(lineup_color=(2400, 960), small=(2*SMALL, SMALL))
    for name, dims in test.items():
        path = OUT / ("mascot_"+name+".png")
        with path.open("rb") as f:
            assert struct.unpack_from(">II", f.read(24), 16) == dims
        im = bpy.data.images.load(str(path))
        im.colorspace_settings.name = "Non-Color"
        expected = CLAY_BG if name.endswith("clay") else BG
        assert bytes(round(x*255) for x in im.pixels[:3]).hex() == expected[1:], name
        bpy.data.images.remove(im)
    print("十张检查图的尺寸、底色均已核对")


def report(rows, totals, vertices, outlines):
    # 交付说明中保留手写的观察和接入提示，只刷新两条标记之间的实测表。
    path = ROOT / "交付说明-吉祥物.md"
    start, end = "<!-- 回读开始 -->", "<!-- 回读结束 -->"
    def dims(xyz):
        return " × ".join(f"{v:.3f}" for v in xyz)

    body = ["| 角色 | 身体宽 × 高 × 厚 | 戴帽后总宽 × 高 × 厚 | 全部三角面 |",
            "|---|---|---|---:|"]
    for k in POS:
        total, extent = totals[k]
        size = dims(np.ptp(vertices[k], axis=0))
        body.append(f"| `{k}` | {size} | {dims(extent)} | {total:,} |")
    shallow, deep, waist, visible = outlines
    body += ["", "两套眼睛都计入总数，每位均在 9,000 面以内。", "",
             f"- 小云朵的七处凹口深 {shallow:.4f} 至 {deep:.4f}。取横跨每处凹口的外公切线，量到凹底的垂直距离。沿轮廓检查帽子遮挡，只有左上瓣被遮住一部分，另六瓣完整露出。",
             f"- 小星芒在四条 45° 斜线上的轮廓距中心 {waist:.4f}。上尖从两侧凹边的对角点高度起算，到整顶帽子的最低点为止，至少露出 {visible:.0%}。四个圆头在距尖端 {TIP_R:.3f} 处都厚 {TIP_DEPTH:.3f}。", "",
             "| 物体 | 父物体 | 色号 | 三角面 | 法线和 UV |", "|---|---|---|---:|---|"]
    for name in SLOTS:
        parent, slots, count, _, _ = rows[name]
        label = f"`{parent}`" if parent else "场景根部"
        colors = "、".join(f"`{s}`" for s in slots)
        body.append(f"| `{name}` | {label} | {colors} | {count:,} | 有 |")
    body += ["", "按文件中实际存储的顶点和 UV 逐一对照，两个身体的 U、V 都从 0 到 1。", ""]
    for name in POS:
        _, _, _, count, err = rows[name]
        body.append(f"- `{name}` 共 {count:,} 个顶点，投影最大绝对误差为 {err:.2e}。")
    text = "\n".join(body)
    if path.exists():
        head, mark1, rest = path.read_text(encoding="utf-8").partition(start)
        _, mark2, tail = rest.partition(end)
        if not mark1 or not mark2:
            print(text)
            return
    else:
        head, tail = "# 吉祥物模型回读结果\n\n", "\n"
    path.write_text(head+start+"\n\n"+text+"\n\n"+end+tail, encoding="utf-8")


if __name__ == "__main__":
    if not CHECK_ONLY:
        scene = model()
        save(scene)
    report(*verify())
    if MAKE_SHOTS and not CHECK_ONLY:
        pictures(scene)
        if not PREVIEW:
            check_images()

