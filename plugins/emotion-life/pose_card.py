#!/usr/bin/env python3
# 做爱姿势索引卡（成人向，仅私聊触发）
# 与 toy_card.py 同构：深色圆角卡、等级配色、中文字体回退、wm 水印。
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


LEVEL_COLORS = ['#6b7280', '#8ab4f8', '#6cc7a0', '#e5b567', '#e58cc7', '#e87979']
CAT_ORDER = ['foreplay', 'insertion', 'rear', 'top', 'acrobatic', 'manual']


def main():
    data = json.loads(sys.stdin.read() or '{}')
    poses = data.get('poses') or []
    categories = data.get('categories') or {}
    used_kinds = int(data.get('usedKinds') or 0)
    total_count = int(data.get('totalCount') or 0)
    current_id = data.get('currentId') or ''
    current_name = data.get('currentName') or ''
    current_desc = data.get('currentDesc') or ''
    libido = int(data.get('libido') or 0)
    date = data.get('date') or ''
    idea = data.get('idea') or ''
    out = data.get('output')

    width = 1180
    # 顺序完全由 JS 侧的 orderedPoseList() 决定，这里只做分组、绝不重排。
    # （Python 按 Unicode 码位排序，JS 用 localeCompare 按拼音排序，并列项顺序会不一致，
    #   一旦重排就会出现「卡上编号 ≠ 回复编号实际选中的姿势」。）
    grouped = {c: [] for c in CAT_ORDER}
    for p in poses:
        grouped.setdefault(p.get('cat') or 'foreplay', []).append(p)

    # 双列布局：每行放 2 个姿势，高度减半
    rows = len(poses)
    cat_count = len([c for c in grouped if grouped[c]])
    per_cat_rows = sum((len(grouped[c]) + 1) // 2 for c in CAT_ORDER if grouped.get(c))
    height = 300 + per_cat_rows * 46 + cat_count * 44 + 130
    image = Image.new('RGB', (width, height), '#12101f')
    draw = ImageDraw.Draw(image)
    title = font(36); subtitle = font(19); label = font(20); small = font(15); tiny = font(14)
    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22, fill='#1a1428', outline='#4a3163', width=2)
    draw.text((58, 42), 'POSE LIBRARY // PRIVATE ONLY', fill='#c58ce5', font=tiny)
    draw.text((58, 70), '做爱姿势 · 动作库', fill='#f7f2fb', font=title)
    draw.text((60, 120), f"{date}  ·  共使用 {total_count} 次  ·  解锁 {used_kinds}/{rows} 种  ·  性欲 {libido}",
              fill='#b8a8d8', font=subtitle)

    # 当前姿势横幅
    draw.rounded_rectangle((58, 152, width - 58, 224), radius=14,
                           fill='#2c1f3d' if current_name else '#221c33',
                           outline='#7a4f9e' if current_name else '#3a2f52', width=2)
    if current_name:
        draw.text((78, 164), f'当前姿势：{current_name}', fill='#f0a8d8', font=label)
        draw.text((78, 194), current_desc[:70] or '随时可以说「换一个」或「结束」', fill='#cbb8dd', font=small)
    else:
        draw.text((78, 164), '当前没有进行中的动作', fill='#8a7ba0', font=label)
        draw.text((78, 194), '说一个姿势名，或回复下面的编号来选', fill='#8a7ba0', font=small)

    draw.text((60, 240), f'本次提示：{idea[:70]}', fill='#8bd3c7', font=subtitle)

    # 双列几何
    LEFT_X = 58
    COL_W = (width - 58 * 2 - 16) // 2
    COL2_X = LEFT_X + COL_W + 16

    def draw_pose_cell(p, idx, x, y, w):
        name = p.get('name') or ''
        icon = p.get('icon') or ''
        count = int(p.get('count') or 0)
        lv = int(p.get('level') or 0)
        ptitle = p.get('title') or ''
        target = p.get('target') or ''
        intensity = int(p.get('intensity') or 1)
        minlib = int(p.get('minLibido') or 0)
        # need 由 JS 侧算好（前戏类轻姿势不受全局阀门限制），缺省回退到 minLibido
        need = int(p.get('need') if p.get('need') is not None else minlib)
        is_current = (p.get('id') or '') == current_id
        color = LEVEL_COLORS[min(5, lv)]
        locked = libido < need and count == 0

        bg = '#2f2244' if is_current else '#221c33'
        outline = '#d47ab8' if is_current else '#2f2545'
        draw.rounded_rectangle((x, y, x + w, y + 40), radius=9, fill=bg, outline=outline, width=2 if is_current else 1)

        # 编号徽章：始终高对比，未解锁也用亮色数字（编号是选择入口，必须看得清）
        badge_fill = '#d47ab8' if is_current else ('#3d2f5c' if locked else '#2f4a52')
        badge_edge = '#f0a8d8' if is_current else ('#5a4a7d' if locked else '#4d7d8a')
        draw.rounded_rectangle((x + 8, y + 8, x + 42, y + 32), radius=6,
                               fill=badge_fill, outline=badge_edge, width=1)
        num_text = f'{idx:02d}'
        nb = draw.textbbox((0, 0), num_text, font=small)
        draw.text((x + 25 - (nb[2] - nb[0]) / 2, y + 11), num_text,
                  fill='#ffffff' if (is_current or not locked) else '#c9b8e0', font=small)

        icon_w = draw_icon(draw, (x + 50, y + 8), icon, label, '#f7f2fb')
        draw.text((x + 50 + icon_w, y + 9), name, fill='#7b6f96' if locked else '#f7f2fb', font=label)
        # 等级缩写（省宽度）
        draw.text((x + 186, y + 11), f"Lv{lv}", fill=color if not locked else '#a898c0', font=small)
        draw.text((x + 226, y + 11), f"{count}次", fill='#fdf2f8' if not locked else '#a898c0', font=small)
        draw.rounded_rectangle((x + 272, y + 9, x + 322, y + 31), radius=7, fill='#2a2240')
        draw.text((x + 278, y + 11), target, fill='#e58cc7' if not locked else '#8f83a8', font=small)
        draw.text((x + 332, y + 11), '●' * intensity, fill='#e87979' if not locked else '#6f6390', font=small)
        gate = f'需{need}' if need > 0 else ''
        if gate:
            draw.text((x + 392, y + 12), gate, fill='#c9a227' if locked else '#8f83a8', font=tiny)
        if is_current:
            # ◀ 在 Windows 的 msyh 上会落到 .notdef（豆腐块），改用实心圆点 + 文字
            draw.text((x + w - 72, y + 11), '● 当前', fill='#f0a8d8', font=small)

    y = 280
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
        draw.line((LEFT_X, y + 32, width - 58, y + 32), fill='#2f2545', width=1)
        y += 44
        for i, p in enumerate(items):
            idx += 1
            col = i % 2
            x = LEFT_X if col == 0 else COL2_X
            draw_pose_cell(p, idx, x, y, COL_W)
            if col == 1 or i == len(items) - 1:
                y += 46
        y += 4
    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'poses': rows},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
