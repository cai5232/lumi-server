"""Christmas Tree Workshop: build an offline 3D Christmas tree gift HTML.
Uses only the Python 3.8+ standard library (and delegates to Node 18+ craft.cjs when available).
"""
import argparse
import base64
import json
import math
import re
import shutil
import struct
import subprocess
import sys
import unicodedata
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parent
WORKSHOP = ROOT / "workshop"

HEX_RE = re.compile(r"^#[0-9a-fA-F]{6}$")
ID_RE = re.compile(r"^[a-zA-Z0-9_-]{1,40}$")
BIDI_RE = re.compile(r"[\u200b\u200c\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]")
GOLDEN_ANGLE = math.pi * (3.0 - math.sqrt(5.0))
MAX_GLB_BYTES = 4 * 1024 * 1024
MAX_RECIPE_BYTES = 8 * 1024 * 1024


def require(cond, msg):
    if not cond:
        raise ValueError(msg)


def check_keys(obj, allowed, where):
    require(isinstance(obj, dict), f"{where} must be a JSON object")
    for k in obj.keys():
        require(k not in ("__proto__", "constructor", "prototype"), f"{where} has forbidden key: {k}")
        require(k in allowed, f'{where} has unknown field "{k}"')
    return obj


def check_text(val, max_len, where, multiline=False):
    require(isinstance(val, str), f"{where} must be a string")
    if multiline:
        val = val.replace("\r\n", "\n").replace("\r", "\n")
    require(not BIDI_RE.search(val), f"{where} contains disallowed invisible/BiDi control characters")
    for ch in val:
        if multiline and ch == "\n":
            continue
        code = ord(ch)
        require(code >= 32 and code != 127 and code not in (0x2028, 0x2029), f"{where} contains control characters")
        require(unicodedata.category(ch) not in ("Cc", "Cs", "Zl", "Zp"), f"{where} contains control characters")
    visible = re.sub(r"[\s\u200d\ufe0e\ufe0f]", "", val)
    require(bool(visible) and len(val) <= max_len, f"{where} must be 1–{max_len} visible characters")
    return val


def check_hex(val, where):
    require(isinstance(val, str) and bool(HEX_RE.match(val)), f"{where} must be a 6-digit hex color")
    return val.lower()


def check_num(val, lo, hi, where, exclusive_min=False):
    require(type(val) in (int, float) and math.isfinite(val), f"{where} must be a finite number")
    if exclusive_min:
        require(lo < val <= hi, f"{where} must be in ({lo}, {hi}]")
    else:
        require(lo <= val <= hi, f"{where} must be in [{lo}, {hi}]")
    return float(val)


def check_int(val, lo, hi, where):
    n = check_num(val, lo, hi, where)
    require(int(n) == n, f"{where} must be an integer")
    return int(n)


def check_choice(val, options, where):
    require(isinstance(val, str) and val in options, f"{where} must be one of: {', '.join(options)}")
    return val


def validate_glb_bytes(data):
    require(len(data) >= 20, "GLB file is too small")
    magic, version, total_len = struct.unpack_from("<III", data, 0)
    require(magic == 0x46546C67, 'Invalid GLB header magic (expected "glTF")')
    require(version == 2, f"Unsupported GLB version {version}")
    require(total_len <= len(data), "Truncated GLB file")


def build_tree_tiers(morphology_params, height, tiers, fullness):
    base_y = 0.92
    span_y = height - 0.52
    base_r = height * morphology_params["baseRadiusFactor"] * fullness
    out = []
    for i in range(tiers):
        t = 0.0 if tiers == 1 else i / (tiers - 1)
        y = base_y + span_y * (t * 0.85)
        r = max(0.28, base_r * math.pow(1.0 - t * 0.86, morphology_params["taperPower"]))
        h = max(0.78, (span_y / tiers) * (2.35 - t * 0.65))
        out.append({"y": round(y, 3), "r": round(r, 3), "h": round(h, 3)})
    return out


def tree_surface_radius(tiers, y):
    max_r = 0.0
    for tier in tiers:
        if y >= tier["y"] - 0.09 and y < tier["y"] + tier["h"]:
            frac = max(0.0, (y - tier["y"]) / tier["h"])
            cone_r = tier["r"] * (1.0 - frac)
            if cone_r > max_r:
                max_r = cone_r
    return max(0.08, max_r)


def profile_radius_at_y(profile, y):
    if not profile:
        return 0.1
    if y <= profile[0][0]:
        return max(0.08, profile[0][1])
    last = profile[-1]
    if y >= last[0]:
        return max(0.08, last[1])
    for i in range(len(profile) - 1):
        y0, r0 = profile[i]
        y1, r1 = profile[i + 1]
        if y0 <= y <= y1:
            t = 0.0 if y1 <= y0 else (y - y0) / (y1 - y0)
            return max(0.08, r0 + (r1 - r0) * t)
    return 0.1


def envelope_radius_at_y(tree, y):
    profile = tree.get("envelopeProfile")
    if profile and len(profile) >= 2:
        return profile_radius_at_y(profile, y)
    return tree_surface_radius(tree["tierSpecs"], y)


def tree_apex_y(tree):
    profile = tree.get("envelopeProfile")
    if profile and len(profile) >= 2:
        return profile[-1][0]
    tiers = tree["tierSpecs"]
    return max((t["y"] + t["h"] for t in tiers), default=5.5)


def normalize_angle(a):
    out = math.fmod(a, math.pi * 2.0)
    if out > math.pi:
        out -= math.pi * 2.0
    if out < -math.pi:
        out += math.pi * 2.0
    return out


def clamp(v, lo, hi):
    return max(lo, min(hi, v))


def compute_gift_radius(tree, y, box_size):
    depth = box_size * 0.84
    half_h = box_size * 0.42
    mount = tree.get("giftMount", "hanging")
    if mount == "base-ring":
        base_r = max(envelope_radius_at_y(tree, 0.9), envelope_radius_at_y(tree, 1.3), 1.65)
        return base_r + depth * 0.55 + 0.55
    env_r = max(
        envelope_radius_at_y(tree, y),
        envelope_radius_at_y(tree, y - half_h * 0.75),
        envelope_radius_at_y(tree, y + half_h * 0.55),
    )
    extra = 0.42 if mount == "orbiting" else 0.19
    return env_r + depth * 0.55 + extra


def place_gifts(candidates, tree):
    n = len(candidates)
    tiers = tree["tierSpecs"]
    mount = tree.get("giftMount", "hanging")
    apex = tree_apex_y(tree)
    profile = tree.get("envelopeProfile")
    base_floor = profile[0][0] + 0.45 if (profile and len(profile) >= 2) else tiers[0]["y"] + 0.48
    y_min = max(1.25, base_floor)
    y_max = max(y_min + 0.8, apex - 0.95)
    height_ratio = clamp(tree["height"] / 6.0, 0.78, 1.2)
    density_scale = clamp(1.0 - (n - 10) * 0.032, 0.78, 1.0) if n > 10 else 1.0

    slots = []
    for idx, cand in enumerate(candidates):
        u = 0.42 if n == 1 else (idx + 0.5) / n
        cone_weighted = 1.0 - math.sqrt(1.0 - u * 0.92)
        default_y = y_min + (y_max - y_min) * clamp(cone_weighted, 0.04, 0.96)
        default_angle = (
            normalize_angle((idx / max(1, n)) * math.pi * 2.0 + 0.35)
            if mount == "base-ring"
            else normalize_angle(0.18 + idx * GOLDEN_ANGLE)
        )
        hint = cand.get("placement") or {}
        pinned = bool(hint.get("pinned", False))
        height_frac = 0.0 if mount == "base-ring" else (clamp(hint["y"], y_min, y_max) - y_min if "y" in hint else default_y - y_min) / max(0.01, y_max - y_min)
        taper_mul = 1.0 if mount == "base-ring" else 1.04 - height_frac * 0.16
        size = clamp(cand["wrapping"]["size"] * height_ratio * density_scale * taper_mul, 0.34, 0.64)
        y = 0.22 + size * 0.44 if mount == "base-ring" else (clamp(hint["y"], y_min, y_max) if "y" in hint else default_y)
        angle = normalize_angle(hint["angle"]) if "angle" in hint else default_angle
        slots.append({"cand": cand, "idx": idx, "angle": angle, "y": y, "size": size, "pinned": pinned})

    def pos_of(slot):
        r = compute_gift_radius(tree, slot["y"], slot["size"])
        return r, math.sin(slot["angle"]) * r, slot["y"], math.cos(slot["angle"]) * r

    overlaps_resolved = 0
    for _ in range(120):
        any_overlap = False
        for i in range(n):
            for j in range(i + 1, n):
                a, b = slots[i], slots[j]
                ra, xa, ya, za = pos_of(a)
                rb, xb, yb, zb = pos_of(b)
                dist = math.sqrt((xb - xa) ** 2 + (yb - ya) ** 2 + (zb - za) ** 2)
                required = (a["size"] + b["size"]) * 0.78 + 0.12
                if dist < required:
                    any_overlap = True
                    overlaps_resolved += 1
                    deficit = required - dist
                    d_angle = normalize_angle(b["angle"] - a["angle"])
                    if abs(d_angle) < 0.04:
                        d_angle = 0.25 if (i + j) % 2 == 0 else -0.25
                    avg_r = max(0.55, (ra + rb) * 0.5)
                    angle_step = (1.0 if d_angle >= 0 else -1.0) * ((deficit * (0.9 if mount == "base-ring" else 0.62)) / avg_r)
                    dy = yb - ya
                    y_dir = dy if abs(dy) >= 0.02 else (1.0 if j > i else -1.0)
                    y_step = 0.0 if mount == "base-ring" else (1.0 if y_dir >= 0 else -1.0) * deficit * 0.38
                    if not a["pinned"] and not b["pinned"]:
                        a["angle"] = normalize_angle(a["angle"] - angle_step * 0.5)
                        b["angle"] = normalize_angle(b["angle"] + angle_step * 0.5)
                        if mount != "base-ring":
                            a["y"] = clamp(a["y"] - y_step * 0.5, y_min, y_max)
                            b["y"] = clamp(b["y"] + y_step * 0.5, y_min, y_max)
                    elif not a["pinned"]:
                        a["angle"] = normalize_angle(a["angle"] - angle_step)
                        if mount != "base-ring":
                            a["y"] = clamp(a["y"] - y_step, y_min, y_max)
                    elif not b["pinned"]:
                        b["angle"] = normalize_angle(b["angle"] + angle_step)
                        if mount != "base-ring":
                            b["y"] = clamp(b["y"] + y_step, y_min, y_max)
        if not any_overlap:
            break

    placed = []
    min_branch_clearance = float("inf")
    for s in slots:
        r, x, y, z = pos_of(s)
        env_r = envelope_radius_at_y(tree, y)
        min_branch_clearance = min(min_branch_clearance, (r - s["size"] * 0.42) - env_r)
        placed.append({
            "id": s["cand"]["id"],
            "index": s["idx"],
            "title": s["cand"]["title"],
            "note": s["cand"]["note"],
            "wrapping": {**s["cand"]["wrapping"], "size": round(s["size"], 4)},
            "placement": {
                "angle": round(s["angle"], 4),
                "y": round(y, 4),
                "radius": round(r, 4),
                "x": round(x, 4),
                "z": round(z, 4),
                "pinned": s["pinned"],
            },
            "model": s["cand"]["model"],
        })

    min_pair = float("inf")
    for i in range(len(placed)):
        for j in range(i + 1, len(placed)):
            pa, pb = placed[i]["placement"], placed[j]["placement"]
            dist = math.sqrt((pb["x"] - pa["x"]) ** 2 + (pb["y"] - pa["y"]) ** 2 + (pb["z"] - pa["z"]) ** 2)
            clearance = dist - (placed[i]["wrapping"]["size"] + placed[j]["wrapping"]["size"]) * 0.78
            min_pair = min(min_pair, clearance)
    if len(placed) <= 1:
        min_pair = 1.0

    warnings = []
    if min_pair < 0:
        warnings.append(f"Some pinned gifts remain close together (clearance {min_pair:.3f}).")

    return placed, {
        "giftCount": len(placed),
        "minPairClearance": round(min_pair, 4),
        "minBranchClearance": round(min_branch_clearance, 4),
        "overlapsResolved": overlaps_resolved,
        "warnings": warnings,
    }


def validate_model(raw, where, recipe_dir):
    require(isinstance(raw, dict), f"{where} must be an object")
    kind = raw.get("kind")
    require(kind in ("procedural", "glb"), f'{where}.kind must be "procedural" or "glb"')
    idle = raw.get("idleAnimation", "spin")
    check_choice(idle, ("spin", "bob", "sway", "pulse", "none"), f"{where}.idleAnimation")
    if kind == "procedural":
        check_keys(raw, ("kind", "parts", "idleAnimation", "scale", "rotation"), where)
        parts = raw.get("parts")
        require(isinstance(parts, list) and 1 <= len(parts) <= 64, f"{where}.parts must have 1–64 nodes")
        for idx, node in enumerate(parts):
            require(isinstance(node, dict) and isinstance(node.get("type"), str), f"{where}.parts[{idx}].type required")
            require(node["type"] in (
                "group", "radialArray", "spiralArray", "box", "sphere", "ellipsoid", "cylinder", "cone", "capsule",
                "torus", "torusKnot", "polyhedron", "lathe", "extrude", "tube", "mesh"
            ), f"{where}.parts[{idx}].type invalid")
        out = {"kind": "procedural", "parts": parts, "idleAnimation": idle}
        if "scale" in raw:
            out["scale"] = check_num(raw["scale"], 0, 4, f"{where}.scale", True)
        if "rotation" in raw:
            out["rotation"] = raw["rotation"]
        return out

    check_keys(raw, ("kind", "src", "dataBase64", "idleAnimation", "scale", "rotation"), where)
    require("src" in raw or "dataBase64" in raw, f"{where} (glb) requires src or dataBase64")
    b64 = raw.get("dataBase64")
    if not b64:
        src = check_text(raw["src"], 240, f"{where}.src")
        require(not re.match(r"^[a-zA-Z]+://", src) and not src.startswith("//"), f"{where}.src must be a local .glb file")
        require(src.lower().endswith(".glb"), f"{where}.src must end with .glb")
        target = (recipe_dir / src).resolve()
        try:
            target.relative_to(recipe_dir.resolve())
        except ValueError:
            raise ValueError(f"{where}.src path traversal blocked: {src}")
        require(target.is_file() and target.stat().st_size <= MAX_GLB_BYTES, f"{where}.src missing or > 4 MiB")
        data = target.read_bytes()
        validate_glb_bytes(data)
        b64 = base64.b64encode(data).decode("ascii")
    else:
        validate_glb_bytes(base64.b64decode(b64, validate=True))
    out = {"kind": "glb", "dataBase64": b64, "idleAnimation": idle}
    if "scale" in raw:
        out["scale"] = check_num(raw["scale"], 0, 4, f"{where}.scale", True)
    if "rotation" in raw:
        out["rotation"] = raw["rotation"]
    return out


def slugify_id(title, idx):
    ascii_part = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:28]
    return f"{ascii_part}-{idx + 1}" if ascii_part else f"gift-{idx + 1}"


def assemble_python(args, catalog):
    path = args.recipe
    require(path.is_file() and path.stat().st_size <= MAX_RECIPE_BYTES, "Recipe JSON missing or too large")
    raw = json.loads(path.read_text(encoding="utf-8-sig"))
    check_keys(raw, ("schemaVersion", "meta", "scene", "tree", "lighting", "decorations", "wrapping", "gifts"), "recipe")
    if args.scene:
        raw["scene"] = args.scene

    scene_id = check_choice(raw.get("scene", "nordic-night"), catalog["scenes"], "recipe.scene")
    preset = catalog["scenePresets"][scene_id]

    meta_in = check_keys(
        raw.get("meta"),
        ("title", "subtitle", "recipient", "sender", "dateLabel", "locationLabel", "language", "allowCustomize"),
        "recipe.meta",
    )
    meta = {
        "title": check_text(meta_in.get("title"), 64, "recipe.meta.title"),
        "subtitle": check_text(meta_in.get("subtitle", "Winter Keepsakes"), 80, "recipe.meta.subtitle"),
        "recipient": check_text(meta_in["recipient"], 40, "recipe.meta.recipient") if "recipient" in meta_in else "",
        "sender": check_text(meta_in.get("sender"), 40, "recipe.meta.sender"),
        "dateLabel": check_text(meta_in.get("dateLabel", "DEC 2026"), 32, "recipe.meta.dateLabel"),
        "locationLabel": check_text(meta_in.get("locationLabel", "WORKSHOP"), 32, "recipe.meta.locationLabel"),
        "language": check_choice(meta_in.get("language", "zh-Hans"), ("zh-Hans", "en", "ja"), "recipe.meta.language"),
        "allowCustomize": bool(meta_in.get("allowCustomize", True)),
    }

    tree_in = check_keys(
        raw.get("tree", {}),
        (
            "morphology", "height", "tiers", "fullness", "snowDusting", "foliageColors",
            "trunkColor", "topper", "topperColor", "seed", "body", "topperModel",
            "plinthModel", "giftMount", "envelopeProfile",
        ),
        "recipe.tree",
    )
    morphology = check_choice(tree_in.get("morphology", "classic"), catalog["morphologies"], "recipe.tree.morphology")
    mp = catalog["morphologyParams"][morphology]
    height = check_num(tree_in.get("height", mp["defaultHeight"]), 4.2, 8.0, "recipe.tree.height")
    tiers = check_int(tree_in.get("tiers", mp["defaultTiers"]), 5, 12, "recipe.tree.tiers")
    fullness = check_num(tree_in.get("fullness", 1.0), 0.7, 1.35, "recipe.tree.fullness")
    tier_specs = build_tree_tiers(mp, height, tiers, fullness)
    gift_mount = check_choice(tree_in.get("giftMount", "hanging"), ("hanging", "orbiting", "base-ring"), "recipe.tree.giftMount")
    tree = {
        "morphology": morphology,
        "height": height,
        "tiers": tiers,
        "fullness": fullness,
        "snowDusting": check_num(tree_in.get("snowDusting", preset["snowDusting"]), 0, 1, "recipe.tree.snowDusting"),
        "foliageColors": [check_hex(c, "foliageColors") for c in tree_in.get("foliageColors", preset["foliageColors"])],
        "trunkColor": check_hex(tree_in.get("trunkColor", preset["trunkColor"]), "recipe.tree.trunkColor"),
        "topper": check_choice(tree_in.get("topper", preset["topper"]), catalog["toppers"], "recipe.tree.topper"),
        "topperColor": check_hex(tree_in.get("topperColor", preset["topperColor"]), "recipe.tree.topperColor"),
        "seed": check_int(tree_in.get("seed", 20261225), 1, 2147483647, "recipe.tree.seed"),
        "tierSpecs": tier_specs,
        "giftMount": gift_mount,
    }
    for custom_key in ("body", "topperModel", "plinthModel"):
        if custom_key in tree_in:
            tree[custom_key] = validate_model(tree_in[custom_key], f"recipe.tree.{custom_key}", path.parent)
    if "envelopeProfile" in tree_in:
        tree["envelopeProfile"] = tree_in["envelopeProfile"]

    light_in = check_keys(
        raw.get("lighting", {}),
        ("fairyLights", "lightColors", "twinkleSpeed", "garland", "garlandColor", "exposure"),
        "recipe.lighting",
    )
    lighting = {
        "fairyLights": bool(light_in.get("fairyLights", True)),
        "lightColors": [check_hex(c, "lightColors") for c in light_in.get("lightColors", preset["lightColors"])],
        "twinkleSpeed": check_num(light_in.get("twinkleSpeed", 1.0), 0, 4, "recipe.lighting.twinkleSpeed"),
        "garland": bool(light_in.get("garland", True)),
        "garlandColor": check_hex(light_in.get("garlandColor", preset["garlandColor"]), "recipe.lighting.garlandColor"),
        "exposure": check_num(light_in.get("exposure", preset["exposure"]), 0.7, 1.6, "recipe.lighting.exposure"),
    }

    deco_in = check_keys(
        raw.get("decorations", {}),
        ("ornamentCount", "ornamentColors", "ornamentFinish", "snowfall", "snowDensity"),
        "recipe.decorations",
    )
    decorations = {
        "ornamentCount": check_int(deco_in.get("ornamentCount", 52), 0, 120, "recipe.decorations.ornamentCount"),
        "ornamentColors": [check_hex(c, "ornamentColors") for c in deco_in.get("ornamentColors", preset["ornamentColors"])],
        "ornamentFinish": check_choice(
            deco_in.get("ornamentFinish", preset["ornamentFinish"]), catalog["ornamentFinishes"], "recipe.decorations.ornamentFinish"
        ),
        "snowfall": bool(deco_in.get("snowfall", True)),
        "snowDensity": check_int(deco_in.get("snowDensity", preset["snowDensity"]), 0, 300, "recipe.decorations.snowDensity"),
    }

    wrap_in = check_keys(raw.get("wrapping", {}), ("defaultPattern", "palette"), "recipe.wrapping")
    default_pat = check_choice(wrap_in["defaultPattern"], catalog["patterns"], "wrapping.defaultPattern") if "defaultPattern" in wrap_in else None
    wrap_palette = wrap_in.get("palette", preset["wrappingPalette"])

    raw_gifts = raw.get("gifts")
    require(isinstance(raw_gifts, list) and 1 <= len(raw_gifts) <= 16, "recipe.gifts must contain 1–16 gifts")
    seen_ids = set()
    candidates = []
    for idx, g in enumerate(raw_gifts):
        where = f"recipe.gifts[{idx}]"
        check_keys(g, ("id", "title", "note", "wrapping", "placement", "model"), where)
        title = check_text(g.get("title"), 64, f"{where}.title")
        note = check_text(g.get("note"), 1800, f"{where}.note", True)
        gid = g.get("id") or slugify_id(title, idx)
        require(isinstance(gid, str) and bool(ID_RE.match(gid)) and gid not in seen_ids, f"Invalid or duplicate gift id: {gid}")
        seen_ids.add(gid)
        fb = wrap_palette[idx % len(wrap_palette)]
        w_in = check_keys(g.get("wrapping", {}), ("boxColor", "ribbonColor", "pattern", "size"), f"{where}.wrapping")
        default_size = max(0.38, min(0.55, 0.56 - len(raw_gifts) * 0.008))
        wrapping = {
            "boxColor": check_hex(w_in.get("boxColor", fb["boxColor"]), f"{where}.wrapping.boxColor"),
            "ribbonColor": check_hex(w_in.get("ribbonColor", fb["ribbonColor"]), f"{where}.wrapping.ribbonColor"),
            "pattern": check_choice(w_in.get("pattern", default_pat or fb.get("pattern", "solid")), catalog["patterns"], f"{where}.wrapping.pattern"),
            "size": check_num(w_in.get("size", default_size), 0.34, 0.66, f"{where}.wrapping.size"),
        }
        placement = g.get("placement")
        if placement is not None:
            check_keys(placement, ("angle", "y", "pinned"), f"{where}.placement")
        model = validate_model(g.get("model"), f"{where}.model", path.parent)
        candidates.append({"id": gid, "title": title, "note": note, "wrapping": wrapping, "placement": placement, "model": model})

    placed, diagnostics = place_gifts(candidates, tree)
    resolved = {
        "schemaVersion": "1.0",
        "meta": meta,
        "scene": scene_id,
        "tree": tree,
        "lighting": lighting,
        "decorations": decorations,
        "gifts": placed,
        "diagnostics": diagnostics,
    }

    template = (WORKSHOP / "template.html").read_text(encoding="utf-8")
    payload = json.dumps(resolved, ensure_ascii=False, allow_nan=False, separators=(",", ":")).replace("<", r"\u003c")
    script_tag = f'<script id="workshop-recipe" type="application/json">{payload}</script>'
    html = template.replace("__WORKSHOP_TITLE__", escape(meta["title"]), 1)
    html = re.sub(r'<meta name="theme-color" content="[^"]*"\s*/?>', f'<meta name="theme-color" content="{preset["themeColor"]}" />', html, count=1)
    html = html.replace("<!--WORKSHOP_RECIPE-->", script_tag, 1)

    suffix = f"-{scene_id}" if args.scene else ""
    out = args.out or Path("dist", "Gifts", f"tree-{path.stem}{suffix}")
    if out.suffix.lower() != ".html":
        out = out / "Christmas-Tree.html"
    if not args.dry_run:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(html, encoding="utf-8")
    print(f"Scene: {scene_id} · Gifts: {len(placed)} · Min pair clearance: {diagnostics['minPairClearance']} (Python stdlib mode)")
    print(out.resolve())


def main():
    catalog = json.loads((WORKSHOP / "catalog.json").read_text(encoding="utf-8"))
    parser = argparse.ArgumentParser(description="Christmas Tree Workshop · Build an offline 3D Christmas tree gift.")
    parser.add_argument("recipe", type=Path, help="UTF-8 JSON recipe file")
    parser.add_argument("--out", "-o", type=Path, help="Output directory or .html file path")
    parser.add_argument("--scene", help="Override scene: " + " / ".join(catalog["scenes"]))
    parser.add_argument("--preview-svg", nargs="?", const="", default=None, help="Write 2D layout preview SVG (Node mode)")
    parser.add_argument("--dry-run", action="store_true", help="Validate without writing HTML")
    parser.add_argument("--python-only", action="store_true", help="Force pure Python stdlib builder")
    args = parser.parse_args()

    node = None if args.python_only else shutil.which("node")
    if node and (ROOT / "craft.cjs").is_file():
        try:
            ver = subprocess.run([node, "--version"], capture_output=True, timeout=5, check=True)
            major = int(ver.stdout.lstrip(b"v").split(b".")[0])
        except (OSError, ValueError, subprocess.SubprocessError):
            major = 0
        if major >= 18:
            forwarded = [a for a in sys.argv[1:] if a != "--python-only"]
            return subprocess.call([node, str(ROOT / "craft.cjs"), *forwarded])

    assemble_python(args, catalog)
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (OSError, ValueError, KeyError, json.JSONDecodeError) as exc:
        sys.exit("Christmas Tree Workshop: " + str(exc))
