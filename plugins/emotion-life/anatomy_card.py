#!/usr/bin/env python3
# 身体状态卡（body-systems.mjs 的 bodyView → PNG）
# 左边是正面人体示意（衣着中性的轮廓 + 器官位置，不适的地方发光并拉出标注），
# 右边是生命体征、正在生的病、各系统状况和最明显的不适。坐标与看板动画共用（viewBox 240×560）。
# 输入：stdin JSON {view, output, age}；输出：PNG 到 output。
import json, os, sys
from PIL import Image, ImageDraw, ImageFont, ImageFilter

FONT_CANDIDATES = [
    '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    '/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    '/System/Library/Fonts/PingFang.ttc',
    '/System/Library/Fonts/Hiragino Sans GB.ttc',
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/msyhbd.ttc',
    'C:/Windows/Fonts/simhei.ttf',
    'C:/Windows/Fonts/Deng.ttf',
    'C:/Windows/Fonts/simsun.ttc',
]
_font_cache = {}


def font(size):
    if size in _font_cache:
        return _font_cache[size]
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                _font_cache[size] = ImageFont.truetype(p, size)
                return _font_cache[size]
            except Exception:
                continue
    _font_cache[size] = ImageFont.load_default()
    return _font_cache[size]


BG = '#0d131c'
PANEL = '#151f2c'
LINE = '#2c3b50'
TEXT = '#eef3f9'
MUTED = '#9aabbf'
OK = '#5fd3b4'
LEVEL = ['#f2c14e', '#f08a4b', '#ec5b67']
SCALE = 1.55          # 示意图缩放
SS = 2                # 超采样倍数，画完再缩小，边缘更平滑


def level_color(lv):
    return OK if lv is None or lv < 0 else LEVEL[min(2, lv)]


def hex_rgba(h, a=255):
    h = h.lstrip('#')
    return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)


def text_w(draw, s, f):
    try:
        return draw.textlength(s, font=f)
    except Exception:
        return len(s) * f.size


def ellipsize(draw, s, f, width):
    if text_w(draw, s, f) <= width:
        return s
    while s and text_w(draw, s + '…', f) > width:
        s = s[:-1]
    return s + '…'


# ── 人体轮廓（中性的人台造型，没有任何身体细节） ──
def figure_layer(w, h, ox, oy):
    k = SCALE * SS
    P = lambda x, y: (ox * SS + x * k, oy * SS + y * k)
    layer = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    fill = hex_rgba('#1d2b3d', 255)
    edge = hex_rgba('#3d5a7a', 255)
    # 头、颈
    d.ellipse([P(88, 8), P(152, 92)], fill=fill, outline=edge, width=int(2 * SS))
    d.rectangle([P(108, 86), P(132, 116)], fill=fill)
    # 躯干
    torso = [P(72, 120), P(168, 120), P(160, 200), P(150, 270), P(154, 316), P(86, 316), P(90, 270), P(80, 200)]
    d.polygon(torso, fill=fill, outline=edge)
    d.ellipse([P(60, 112), P(92, 146)], fill=fill)
    d.ellipse([P(148, 112), P(180, 146)], fill=fill)
    # 手臂（粗线 + 圆角关节）
    for side in (-1, 1):
        cx = 120
        pts = [(cx + side * 46, 128), (cx + side * 56, 205), (cx + side * 66, 275), (cx + side * 72, 300)]
        for (x1, y1), (x2, y2), wd in zip(pts, pts[1:], (26, 22, 18)):
            d.line([P(x1, y1), P(x2, y2)], fill=fill, width=int(wd * k))
            d.ellipse([P(x2 - wd / 2, y2 - wd / 2), P(x2 + wd / 2, y2 + wd / 2)], fill=fill)
        hx, hy = cx + side * 74, 312
        d.ellipse([P(hx - 12, hy - 16), P(hx + 12, hy + 22)], fill=fill)
    # 腿
    for side in (-1, 1):
        cx = 120 + side * 20
        pts = [(cx, 312), (cx + side * 2, 420), (cx + side * 2, 520)]
        for (x1, y1), (x2, y2), wd in zip(pts, pts[1:], (40, 28)):
            d.line([P(x1, y1), P(x2, y2)], fill=fill, width=int(wd * k))
            d.ellipse([P(x2 - wd / 2, y2 - wd / 2), P(x2 + wd / 2, y2 + wd / 2)], fill=fill)
        fx = cx + side * 4
        d.ellipse([P(fx - 16, 526), P(fx + 16, 558)], fill=fill)
    d.rectangle([P(92, 300), P(148, 330)], fill=fill)
    return layer


# 主要器官画成形状，其余用点
SHAPES = {
    'brain': ('ellipse', (100, 18, 140, 54)),
    'lungs': ('pair', ((82, 140, 112, 200), (128, 140, 158, 200))),
    'heart': ('ellipse', (120, 158, 142, 184)),
    'liver': ('ellipse', (84, 202, 124, 228)),
    'stomach': ('ellipse', (128, 202, 156, 230)),
    'smallint': ('ellipse', (100, 246, 140, 278)),
    'largeint': ('ring', (92, 238, 148, 288)),
    'kidneys': ('pair', ((92, 240, 106, 262), (134, 240, 148, 262))),
    'bladder': ('ellipse', (110, 292, 130, 310)),
    'uterus': ('ellipse', (112, 280, 128, 296)),
}


def organ_overlay(w, h, ox, oy, organs):
    k = SCALE * SS
    P = lambda x, y: (ox * SS + x * k, oy * SS + y * k)
    base = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    glow = Image.new('RGBA', (w * SS, h * SS), (0, 0, 0, 0))
    d = ImageDraw.Draw(base)
    g = ImageDraw.Draw(glow)
    for o in organs:
        lv = o.get('level', -1)
        is_part = o.get('system') == 'parts'
        if is_part and lv < 0:
            continue
        col = level_color(lv)
        alpha = 230 if lv >= 0 else (60 if o.get('hidden') else 110)
        shape = SHAPES.get(o['id'])
        if shape and not is_part:
            kind, spec = shape
            boxes = spec if kind == 'pair' else (spec,)
            for b in boxes:
                box = [P(b[0], b[1]), P(b[2], b[3])]
                if kind == 'ring':
                    d.ellipse(box, outline=hex_rgba(col, alpha), width=int(5 * SS))
                else:
                    d.ellipse(box, fill=hex_rgba(col, int(alpha * 0.55)), outline=hex_rgba(col, alpha), width=int(1.5 * SS))
                if lv >= 0:
                    g.ellipse([P(b[0] - 6, b[1] - 6), P(b[2] + 6, b[3] + 6)], fill=hex_rgba(col, 150))
        else:
            r = (7 if is_part else 3.2) + (lv + 1) * 1.3
            for (x, y) in o.get('xy') or []:
                if is_part:
                    d.ellipse([P(x - r, y - r), P(x + r, y + r)], outline=hex_rgba(col, alpha), width=int(2 * SS))
                else:
                    d.ellipse([P(x - r, y - r), P(x + r, y + r)], fill=hex_rgba(col, alpha))
                if lv >= 0:
                    rr = r + 9
                    g.ellipse([P(x - rr, y - rr), P(x + rr, y + rr)], fill=hex_rgba(col, 140))
    glow = glow.filter(ImageFilter.GaussianBlur(10 * SS))
    return Image.alpha_composite(glow, base)


def main():
    data = json.loads(sys.stdin.read() or '{}')
    view = data.get('view') or {}
    out = data.get('output')
    systems = view.get('systems') or []
    organs = [dict(o, system=s.get('id')) for s in systems for o in (s.get('organs') or [])]
    vit = view.get('vitals') or {}
    ails = view.get('ailments') or []
    syms = view.get('symptoms') or []

    width = 1500
    fig_w, fig_h = int(240 * SCALE) + 160, int(560 * SCALE) + 40
    right_x = 40 + fig_w + 30
    right_w = width - right_x - 40
    rows = len(systems)
    height = max(fig_h + 230, 230 + 150 + (110 if ails else 70) + 60 + rows * 44 + 60 + max(1, min(8, len(syms))) * 34 + 110)

    img = Image.new('RGBA', (width, height), hex_rgba(BG))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((20, 20, width - 20, height - 20), radius=24, fill=PANEL, outline=LINE, width=2)
    draw.text((52, 40), 'BODY SYSTEMS // LIVE', fill=OK, font=font(17))
    draw.text((52, 66), '身体状态', fill=TEXT, font=font(40))
    sub = f"{view.get('organCount', 0)} 个器官 · {view.get('partCount', 0)} 个身体部位 · 模拟身体，不是真实医疗信息"
    draw.text((54, 120), sub, fill=MUTED, font=font(19))
    # 健康感 / 疼痛
    hx = width - 360
    for i, (label, value, good) in enumerate((('健康感', view.get('health', 0), True), ('疼痛', view.get('pain', 0), False))):
        x = hx + i * 165
        v = int(value or 0)
        bad = (100 - v) if good else v
        col = OK if bad < 30 else LEVEL[0] if bad < 50 else LEVEL[1] if bad < 70 else LEVEL[2]
        draw.text((x, 46), label, fill=MUTED, font=font(18))
        draw.text((x, 70), f"{v}", fill=col, font=font(48))
        draw.text((x + text_w(draw, f"{v}", font(48)) + 6, 96), '/100', fill=MUTED, font=font(18))

    # 左：人体示意
    fx, fy = 40 + 80, 170
    panel = (40, 160, 40 + fig_w, 160 + fig_h)
    draw.rounded_rectangle(panel, radius=18, fill='#111a26', outline=LINE, width=1)
    layer_w, layer_h = width, height
    fig = figure_layer(layer_w, layer_h, fx, fy)
    over = organ_overlay(layer_w, layer_h, fx, fy, organs)
    combo = Image.alpha_composite(fig, over).resize((layer_w, layer_h), Image.LANCZOS)
    img = Image.alpha_composite(img, combo)
    draw = ImageDraw.Draw(img)
    # 标注：最明显的不适拉线到两侧
    labeled = sorted([o for o in organs if o.get('level', -1) >= 0 and not o.get('hidden')], key=lambda o: -o.get('d', 0))[:8]
    left_slots, right_slots = [], []
    for o in labeled:
        x, y = (o.get('xy') or [[120, 280]])[0]
        (left_slots if x < 120 else right_slots).append((o, x, y))
    top_limit, bottom_limit = panel[1] + 40, panel[3] - 70
    for slots, side in ((left_slots, -1), (right_slots, 1)):
        slots.sort(key=lambda t: t[2])
        placed, last_y = [], top_limit - 60
        for o, x, y in slots[:5]:
            px, py = fx + x * SCALE, fy + y * SCALE
            ly = max(py, last_y + 58, top_limit)
            placed.append([o, px, py, ly])
            last_y = ly
        overflow = (placed[-1][3] - bottom_limit) if placed else 0
        if overflow > 0:
            for i in range(len(placed) - 1, -1, -1):
                placed[i][3] -= overflow
                if i and placed[i - 1][3] > placed[i][3] - 58:
                    overflow = placed[i - 1][3] - (placed[i][3] - 58)
                else:
                    break
        for o, px, py, ly in placed:
            tx = (panel[0] + 14) if side < 0 else (panel[2] - 14)
            elbow = tx + (96 if side < 0 else -96)
            col = level_color(o.get('level'))
            draw.line([(px, py), (elbow, ly), (tx, ly)], fill=col, width=1)
            draw.ellipse((px - 3, py - 3, px + 3, py + 3), fill=col)
            name = o.get('name', '')
            word = ellipsize(draw, o.get('word', ''), font(14), 104)
            if side < 0:
                draw.text((tx, ly - 24), name, fill=col, font=font(17))
                draw.text((tx, ly + 4), word, fill=MUTED, font=font(14))
            else:
                draw.text((tx - text_w(draw, name, font(17)), ly - 24), name, fill=col, font=font(17))
                draw.text((tx - text_w(draw, word, font(14)), ly + 4), word, fill=MUTED, font=font(14))
    # 图例
    ly = panel[3] - 34
    lx = panel[0] + 20
    for label, col in (('正常', OK), ('有点不适', LEVEL[0]), ('明显不适', LEVEL[1]), ('很难受', LEVEL[2])):
        draw.ellipse((lx, ly + 4, lx + 14, ly + 18), fill=col)
        draw.text((lx + 20, ly), label, fill=MUTED, font=font(15))
        lx += 30 + text_w(draw, label, font(15)) + 14

    # 右：生命体征
    y = 170
    tiles = [
        ('体温', f"{vit.get('bodyTemp', '-')}", '℃', (vit.get('bodyTemp') or 36.6) >= 37.3),
        ('心率', f"{vit.get('heartRate', '-')}", '次/分', (vit.get('heartRate') or 70) >= 100),
        ('血压', f"{vit.get('bloodPressure', '-')}", 'mmHg', False),
        ('呼吸', f"{vit.get('breathRate', '-')}", '次/分', (vit.get('breathRate') or 14) >= 22),
        ('血氧', f"{vit.get('spo2', '-')}", '%', (vit.get('spo2') or 98) < 96),
        ('血糖', f"{vit.get('bloodSugar', '-')}", 'mmol/L', (vit.get('bloodSugar') or 5) < 3.9),
        ('抵抗力', f"{vit.get('immunity', '-')}", '/100', (vit.get('immunity') or 80) < 55),
        ('缺觉', f"{vit.get('sleepDebt', '-')}", '小时', (vit.get('sleepDebt') or 0) >= 4),
        ('耐力', f"{vit.get('endurance', '-')}", '/100', (vit.get('endurance') or 85) < 45),
        ('专注力', f"{vit.get('focus', '-')}", '/100', (vit.get('focus') or 85) < 45),
    ]
    cols = 5
    tw = (right_w - (cols - 1) * 12) / cols
    for i, (label, value, unit, warn) in enumerate(tiles):
        cx = right_x + (i % cols) * (tw + 12)
        cy = y + (i // cols) * 82
        draw.rounded_rectangle((cx, cy, cx + tw, cy + 70), radius=12, fill='#1b2737', outline=(LEVEL[1] if warn else LINE), width=2 if warn else 1)
        draw.text((cx + 14, cy + 8), label, fill=MUTED, font=font(15))
        draw.text((cx + 14, cy + 30), value, fill=(LEVEL[1] if warn else TEXT), font=font(26))
        draw.text((cx + 18 + text_w(draw, value, font(26)), cy + 42), unit, fill=MUTED, font=font(13))
    y += 82 * 2 + 14

    # 正在生的病
    draw.text((right_x, y), '正在生的病 / 受的伤', fill='#f4a261', font=font(22))
    y += 36
    if ails:
        for a in ails[:2]:
            draw.rounded_rectangle((right_x, y, right_x + right_w, y + 42), radius=10, fill='#22202a', outline='#5a3b44')
            prog = max(0.0, min(1.0, 1 - (a.get('remainingH', 0) / max(1, a.get('remainingH', 0) + a.get('day', 1) * 24))))
            draw.text((right_x + 14, y + 9), f"{a.get('name')} · 第 {a.get('day')} 天 · {a.get('stageName')}{' · 看过医生' if a.get('doctor') else ''}", fill=TEXT, font=font(18))
            cause = ellipsize(draw, f"诱因：{a.get('cause', '')}", font(15), right_w * 0.38)
            draw.text((right_x + right_w - 14 - text_w(draw, cause, font(15)), y + 12), cause, fill=MUTED, font=font(15))
            y += 50
    else:
        draw.text((right_x, y), '没有生病或受伤。', fill=OK, font=font(18))
        y += 34
    y += 12

    # 各系统
    draw.text((right_x, y), '各系统状况', fill='#8ab4f8', font=font(22))
    y += 38
    name_w = 150
    for s in systems:
        cond = int(s.get('condition', 100))
        worst = sorted([o for o in s.get('organs') or [] if o.get('level', -1) >= 0], key=lambda o: -o.get('d', 0))
        lv = worst[0]['level'] if worst else -1
        col = level_color(lv)
        draw.text((right_x, y), s.get('name', ''), fill=TEXT, font=font(17))
        x0, x1 = right_x + name_w, right_x + name_w + 230
        draw.rounded_rectangle((x0, y + 4, x1, y + 22), radius=9, fill='#26354a')
        draw.rounded_rectangle((x0, y + 4, x0 + max(4, (x1 - x0) * cond / 100), y + 22), radius=9, fill=col)
        draw.text((x1 + 10, y), f"{cond}", fill=TEXT, font=font(16))
        detail = '、'.join(f"{o['name']}{o['word'] and '·' + o['word']}" for o in worst[:2]) if worst else f"{len(s.get('organs') or [])} 项都正常"
        draw.text((x1 + 56, y + 1), ellipsize(draw, detail, font(15), right_x + right_w - x1 - 60), fill=(MUTED if not worst else col), font=font(15))
        y += 44
    y += 8

    # 最明显的不适
    draw.text((right_x, y), '最明显的不适', fill='#e9a6c9', font=font(22))
    y += 36
    if syms:
        for sym in syms[:8]:
            col = level_color(sym.get('level'))
            draw.ellipse((right_x, y + 6, right_x + 12, y + 18), fill=col)
            line = f"{sym.get('name')}：{sym.get('word')}" + (f"（{sym.get('cause')}）" if sym.get('cause') else '')
            draw.text((right_x + 22, y), ellipsize(draw, line, font(17), right_w - 30), fill=TEXT, font=font(17))
            y += 34
    else:
        draw.text((right_x, y), '全身舒服，没有哪里不适。', fill=OK, font=font(18))
        y += 34

    foot = '照顾她：量体温、吃药、多喝水、早点睡、揉揉肩、热敷、穿暖点、煮粥、陪她看医生'
    draw.text((52, height - 58), foot, fill=MUTED, font=font(16))
    img.convert('RGB').save(out, 'PNG', optimize=True)
    print(out)


if __name__ == '__main__':
    main()
