#!/usr/bin/env python3
# 情趣道具索引卡（成人向，仅私聊触发）——「隐藏卡片」
# 与 pose_card.py / play_card.py 同构：深色圆角卡、分类分组、双列布局、中文字体回退、wm 水印。
# 复用 play_card.py 的字体探测与 emoji 处理（那两块踩过坑：缺字体变豆腐块、emoji 混进普通字体）
# 相对玩法卡的差异：
#   · 顶部横幅显示「生效中」的道具与剩余分钟，而不是「当前玩法」
#   · 每格两行：第一行编号/名字/等级/次数/风险/强度，第二行形态·持续·效果
#   · 底部底线改成「限制身体可以，剥夺意愿不行」
# 相对姿势卡的增量：
#   · 每个玩法多一个「风险等级」徽章（低/中/高），中高风险用醒目底色
#   · 顶部有「今日推荐」区块，带执行提示（tip）——这是玩法卡独有的信息
#   · 底部固定一行安全底线提示
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

FONT_CANDIDATES = [
    # Linux / 云端
    '/usr/share/fonts/truetype/wqy/wqy-microhei.ttc',
    '/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc',
    '/usr/share/fonts/truetype/droid/DroidSansFallbackFull.ttf',
    '/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc',
    '/usr/share/fonts/truetype/noto/NotoSansCJK-Regular.ttc',
    # macOS
    '/System/Library/Fonts/PingFang.ttc',
    '/System/Library/Fonts/Hiragino Sans GB.ttc',
    # Windows（本地预览用）
    'C:/Windows/Fonts/msyh.ttc',
    'C:/Windows/Fonts/msyhbd.ttc',
    'C:/Windows/Fonts/simhei.ttf',
    'C:/Windows/Fonts/Deng.ttf',
    'C:/Windows/Fonts/simsun.ttc',
]


def font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


# 彩色 emoji 字体单独找：找不到就让图标留空，绝不画成豆腐块
EMOJI_FONTS = [
    'C:/Windows/Fonts/seguiemj.ttf',
    '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
    '/usr/share/fonts/truetype/noto-emoji/NotoColorEmoji.ttf',
    '/System/Library/Fonts/Apple Color Emoji.ttc',
]


def emoji_font(size):
    for path in EMOJI_FONTS:
        if not os.path.exists(path):
            continue
        try:
            f = ImageFont.truetype(path, size)
            if f.getmask('🐕').size[0] > 0:
                return f
        except Exception:
            continue
    return None


_EMOJI = emoji_font(22)


def draw_icon(draw, xy, icon, fallback_font, fill):
    """有 emoji 字体就画图标，否则跳过（返回这段占用的宽度，0 表示没画）。"""
    if not icon:
        return 0
    if _EMOJI is not None:
        try:
            draw.text(xy, icon, font=_EMOJI, embedded_color=True)
            return 26
        except Exception:
            try:
                draw.text(xy, icon, font=_EMOJI)
                return 26
            except Exception:
                pass
    return 0


def wrap(draw, text, fnt, max_w):
    """按字符折行——中文没有空格，只能逐字量宽。"""
    if not text:
        return []
    lines = []
    cur = ''
    for ch in str(text):
        if ch == '\n':
            lines.append(cur)
            cur = ''
            continue
        t = cur + ch
        if draw.textlength(t, font=fnt) <= max_w:
            cur = t
        else:
            lines.append(cur)
            cur = ch
    if cur:
        lines.append(cur)
    return lines


LEVEL_COLORS = ['#6b7280', '#8ab4f8', '#6cc7a0', '#e5b567', '#e58cc7', '#e87979']
RISK_COLORS = {'低': '#6cc7a0', '中': '#e5b567', '高': '#e87979'}
# 顺序必须与 JS 侧 orderedHiddenList() 完全一致：卡上编号 = 回复编号选中的项。
CAT_ORDER = ['arousal', 'sensory', 'mind', 'body', 'tempo', 'ambience', 'care', 'prop']


def main():
    data = json.loads(sys.stdin.read() or '{}')
    items_in = data.get('items') or []
    categories = data.get('categories') or {}
    used_kinds = int(data.get('usedKinds') or 0)
    total_count = int(data.get('totalCount') or 0)
    active = data.get('active') or []
    today_pick = data.get('todayPick') or None
    libido = int(data.get('libido') or 0)
    date = data.get('date') or ''
    idea = data.get('idea') or ''
    out = data.get('output')

    width = 1180
    # 只分组、绝不重排（重排会让卡上编号与回复编号对不上）
    grouped = {c: [] for c in CAT_ORDER}
    for p in items_in:
        grouped.setdefault(p.get('cat') or 'arousal', []).append(p)

    cat_count = len([c for c in grouped if grouped[c]])
    per_cat_rows = sum((len(grouped[c]) + 1) // 2 for c in CAT_ORDER if grouped.get(c))
    title = font(36); subtitle = font(19); label = font(20); small = font(15); tiny = font(14)
    body = font(16)

    probe = Image.new('RGB', (width, 10), '#000000')
    pdraw = ImageDraw.Draw(probe)
    PICK_W = width - 58 * 2 - 40
    pick_desc_lines = wrap(pdraw, (today_pick or {}).get('desc') or '', body, PICK_W) if today_pick else []
    pick_tip_lines = wrap(pdraw, ('提示：' + (today_pick or {}).get('tip', '')) if today_pick else '', small, PICK_W) if today_pick else []
    pick_h = 0
    if today_pick:
        pick_h = 44 + 26 + len(pick_desc_lines) * 22 + len(pick_tip_lines) * 20 + 18

    HEAD = 300
    BANNER = 78
    SAFETY = 34
    FOOT = 46
    ROW_H = 48
    height = HEAD + BANNER + pick_h + 14 + SAFETY + per_cat_rows * ROW_H + cat_count * 40 + FOOT

    image = Image.new('RGB', (width, height), '#12101f')
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22, fill='#1a1428', outline='#4a3163', width=2)
    draw.text((58, 42), 'HIDDEN // PRIVATE ONLY', fill='#c58ce5', font=tiny)
    draw.text((58, 70), '情趣道具 · 隐藏库', fill='#f7f2fb', font=title)
    draw.text((60, 120), f"{date}  ·  共使用 {total_count} 次  ·  解锁 {used_kinds}/{len(items_in)} 种  ·  性欲 {libido}",
              fill='#b8a8d8', font=subtitle)

    # ── 生效中横幅 ──
    y = 152
    draw.rounded_rectangle((58, y, width - 58, y + BANNER), radius=14,
                           fill='#2c1f3d' if active else '#221c33',
                           outline='#7a4f9e' if active else '#3a2f52', width=2)
    if active:
        names = '、'.join(f"{a.get('name','')}（剩 {a.get('remainMin',0)} 分）" for a in active[:4])
        draw.text((78, y + 12), f'生效中：{names}', fill='#f0a8d8', font=label)
        eff = (active[0].get('effect') or '')
        draw.text((78, y + 44), f'{eff[:52]}　—— 效果仍然在起作用，描写里要体现出来', fill='#cbb8dd', font=small)
    else:
        draw.text((78, y + 12), '当前没有生效中的道具', fill='#8a7ba0', font=label)
        draw.text((78, y + 44), '道具改变身体状态，玩具是器具，姿势定动作，玩法定场景——四层可以叠加', fill='#8a7ba0', font=small)
    y += BANNER + 14

    # ── 今日推荐 ──
    if today_pick:
        block_h = pick_h - 14
        draw.rounded_rectangle((58, y, width - 58, y + block_h), radius=14, fill='#1d2a30', outline='#3f6f78', width=2)
        pick_cat = (categories.get(today_pick.get('cat') or '') or {}).get('label') or ''
        risk = today_pick.get('risk') or '低'
        fresh = '未用过' if today_pick.get('fresh') else '已用过'
        form = today_pick.get('form') or ''
        draw.text((78, y + 12), f"今日推荐：{today_pick.get('name','')}  （{pick_cat}｜{form}｜{fresh}｜风险 {risk}）",
                  fill='#8bd3c7', font=label)
        ty = y + 44
        for line in pick_desc_lines:
            draw.text((78, ty), line, fill='#cfe8e4', font=body)
            ty += 22
        for line in pick_tip_lines:
            draw.text((78, ty), line, fill='#e5b567', font=small)
            ty += 20
        y += block_h + 14

    # ── 底线 ──
    draw.text((60, y), '底线：所有道具都以「她全程清醒、随时能说停」为前提——限制身体可以，剥夺意愿不行。',
              fill='#e87979', font=small)
    y += SAFETY

    # ── 分类列表 ──
    LEFT_X = 58
    COL_W = (width - 58 * 2 - 16) // 2
    COL2_X = LEFT_X + COL_W + 16

    def draw_cell(p, idx, x, yy, w):
        name = p.get('name') or ''
        icon = p.get('icon') or ''
        count = int(p.get('count') or 0)
        lv = int(p.get('level') or 0)
        intensity = int(p.get('intensity') or 1)
        minlib = int(p.get('minLibido') or 0)
        risk = p.get('risk') or '低'
        need = int(p.get('need') if p.get('need') is not None else minlib)
        form = p.get('form') or ''
        dur = int(p.get('duration') or 0)
        effect = p.get('effect') or ''
        color = LEVEL_COLORS[min(5, lv)]
        locked = libido < need and count == 0

        bg = '#221c33'
        draw.rounded_rectangle((x, yy, x + w, yy + ROW_H - 4), radius=9, fill=bg, outline='#2f2545', width=1)

        # 编号徽章：编号是选择入口，未解锁也必须看得清
        badge_fill = '#3d2f5c' if locked else '#2f4a52'
        badge_edge = '#5a4a7d' if locked else '#4d7d8a'
        draw.rounded_rectangle((x + 8, yy + 6, x + 42, yy + 30), radius=6, fill=badge_fill, outline=badge_edge, width=1)
        num_text = f'{idx:02d}'
        nb = draw.textbbox((0, 0), num_text, font=small)
        draw.text((x + 25 - (nb[2] - nb[0]) / 2, yy + 9), num_text, fill='#ffffff' if not locked else '#c9b8e0', font=small)

        icon_w = draw_icon(draw, (x + 50, yy + 6), icon, label, '#f7f2fb')
        draw.text((x + 50 + icon_w, yy + 7), name, fill='#7b6f96' if locked else '#f7f2fb', font=label)
        draw.text((x + 176, yy + 9), f'Lv{lv}', fill=color if not locked else '#a898c0', font=small)
        draw.text((x + 216, yy + 9), f'{count}次', fill='#fdf2f8' if not locked else '#a898c0', font=small)

        if risk in ('中', '高'):
            rc = RISK_COLORS.get(risk, '#e5b567')
            draw.rounded_rectangle((x + 258, yy + 7, x + 296, yy + 29), radius=7, fill='#2a2240', outline=rc, width=1)
            rb = draw.textbbox((0, 0), risk, font=small)
            draw.text((x + 277 - (rb[2] - rb[0]) / 2, yy + 9), risk, fill=rc if not locked else '#8f83a8', font=small)

        draw.text((x + 306, yy + 9), '●' * intensity, fill='#e87979' if not locked else '#6f6390', font=small)
        if need > 0:
            draw.text((x + 366, yy + 10), f'需{need}', fill='#c9a227' if locked else '#8f83a8', font=tiny)

        # 第二行：形态 · 持续 · 效果
        meta = form + (f' · {dur}分钟' if dur > 0 else ' · 即时')
        draw.text((x + 50, yy + 28), meta, fill='#7d7099', font=tiny)
        mw = draw.textlength(meta, font=tiny)
        draw.text((x + 56 + mw, yy + 28), effect[:26], fill='#9a8fbb', font=tiny)

    idx = 0
    for c in CAT_ORDER:
        items = grouped.get(c) or []
        if not items:
            continue
        meta = categories.get(c) or {}
        cat_label = meta.get('label') or c
        cat_icon = meta.get('icon') or ''
        cat_w = draw_icon(draw, (LEFT_X, y - 3), cat_icon, label, '#9d8fc4')
        draw.text((LEFT_X + cat_w, y), cat_label, fill='#9d8fc4', font=label)
        draw.line((LEFT_X, y + 30, width - 58, y + 30), fill='#2f2545', width=1)
        y += 40
        for i, p in enumerate(items):
            idx += 1
            col = i % 2
            x = LEFT_X if col == 0 else COL2_X
            draw_cell(p, idx, x, y, COL_W)
            if col == 1 or i == len(items) - 1:
                y += ROW_H
        y += 2

    draw.text((60, y + 4), f'本次提示：{idea[:70]}', fill='#8bd3c7', font=subtitle)

    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'items': len(items_in)},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
