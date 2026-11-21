#!/usr/bin/env python3
# 小穴形态索引卡（成人向，仅私聊触发）
# 与 pose_card.py / toy_card.py 同构：深色圆角卡、等级配色、中文字体回退、wm 水印。
# 数据由 JS 侧 BODY_FORMS 传入（stdin JSON），这里只负责排版，绝不重排顺序。
import json, os, sys
from PIL import Image, ImageDraw, ImageFont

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


def font(size):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            try:
                return ImageFont.truetype(p, size)
            except Exception:
                continue
    return ImageFont.load_default()


EMOJI_FONTS = [
    'C:/Windows/Fonts/seguiemj.ttf',
    '/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf',
    '/usr/share/fonts/truetype/noto-emoji/NotoColorEmoji.ttf',
    '/System/Library/Fonts/Apple Color Emoji.ttc',
]


def emoji_font(size):
    for p in EMOJI_FONTS:
        if not os.path.exists(p):
            continue
        try:
            f = ImageFont.truetype(p, size)
            if f.getmask('\U0001F4A6').size[0] > 0:
                return f
        except Exception:
            continue
    return None


_EMOJI = emoji_font(22)


def draw_icon(draw, xy, icon):
    if not icon or _EMOJI is None:
        return 0
    try:
        draw.text(xy, icon, font=_EMOJI, embedded_color=True)
        return 27
    except Exception:
        return 0


LEVEL_COLORS = ['#6b7280', '#8ab4f8', '#6cc7a0', '#e5b567', '#e58cc7', '#e87979']
BAR_COLORS = {'tight': '#6cc7a0', 'wet': '#8ab4f8', 'heat': '#e87979'}
BAR_LABEL = {'tight': '紧', 'wet': '湿', 'heat': '温'}


def fit(draw, text, f, max_w):
    """按像素宽度截断，超出补省略号。"""
    if not text:
        return ''
    if draw.textlength(text, font=f) <= max_w:
        return text
    ell = '…'
    lo, hi = 0, len(text)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if draw.textlength(text[:mid] + ell, font=f) <= max_w:
            lo = mid
        else:
            hi = mid - 1
    return text[:lo] + ell


def wrap2(draw, text, f, max_w):
    """两行折行：第一行尽量填满，剩下的塞第二行（仍超就省略）。
    动机：外观描写有 40-60 字，单行 466px 只能放 31 字，截掉的是最具体的那半句。"""
    if not text:
        return '', ''
    if draw.textlength(text, font=f) <= max_w:
        return text, ''
    # 找第一行的最大可容纳字数（按贪心加字，遇到超宽就停）
    lo, hi = 1, len(text)
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if draw.textlength(text[:mid], font=f) <= max_w:
            lo = mid
        else:
            hi = mid - 1
    first = text[:lo]
    rest = text[lo:]
    return first, fit(draw, rest, f, max_w)


def main():
    data = json.loads(sys.stdin.read() or '{}')
    forms = data.get('forms') or []
    current_id = data.get('currentId') or ''
    current_name = data.get('currentName') or ''
    current_note = data.get('currentNote') or ''
    libido = int(data.get('libido') or 0)
    switched = int(data.get('switchCount') or 0)
    date = data.get('date') or ''
    # JS 侧传的是已解锁 id 列表；也兼容直接传计数（旧调用/手写 JSON）。
    _unlocked_raw = data.get('unlocked')
    if isinstance(_unlocked_raw, (list, tuple, set)):
        unlocked = len(_unlocked_raw)
    else:
        try:
            unlocked = int(_unlocked_raw or 0)
        except (TypeError, ValueError):
            unlocked = 0
    out = data.get('output')

    width = 1180
    rows = (len(forms) + 1) // 2
    ROW_H = 132            # 每格高度：外观最多两行 + 触感 + 体验
    height = 316 + rows * ROW_H + 116

    image = Image.new('RGB', (width, height), '#12101f')
    draw = ImageDraw.Draw(image)
    title = font(36); subtitle = font(19); label = font(20)
    small = font(15); tiny = font(14)

    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22,
                           fill='#1a1428', outline='#4a3163', width=2)
    draw.text((58, 42), 'BODY FORM LIBRARY // PRIVATE ONLY', fill='#c58ce5', font=tiny)
    draw.text((58, 70), '小穴形态 · 切换索引', fill='#f7f2fb', font=title)
    draw.text((60, 120),
              '%s  ·  已解锁 %d/%d 种  ·  切换 %d 次  ·  性欲 %d' % (date, unlocked, len(forms), switched, libido),
              fill='#b8a8d8', font=subtitle)

    # 当前形态横幅
    draw.rounded_rectangle((58, 156, width - 58, 232), radius=14,
                           fill='#2c1f3d' if current_name else '#221c33',
                           outline='#7a4f9e' if current_name else '#3a2f52', width=2)
    if current_name:
        draw.text((78, 168), '当前形态：%s' % current_name, fill='#f0a8d8', font=label)
        draw.text((78, 198), fit(draw, current_note, small, width - 200), fill='#cbb8dd', font=small)
    else:
        draw.text((78, 168), '当前形态：默认（未切换）', fill='#8a7ba0', font=label)
        draw.text((78, 198), '发送「更换小穴」随机切换，或「更换小穴 3」指定第 3 种', fill='#8a7ba0', font=small)

    # 参数条图例
    lx = 60
    for key in ('tight', 'wet', 'heat'):
        draw.rounded_rectangle((lx, 248, lx + 26, 268), radius=6, fill=BAR_COLORS[key])
        draw.text((lx + 33, 249), BAR_LABEL[key], fill='#9d8fc4', font=small)
        lx += 78
    draw.text((lx + 10, 250), '＝ 触感强度（1-5 格实心）', fill='#6f6390', font=tiny)

    LEFT_X = 58
    COL_W = (width - LEFT_X * 2 - 16) // 2
    COL2_X = LEFT_X + COL_W + 16

    def cell(p, idx, x, y, w):
        name = p.get('name') or ''
        icon = p.get('icon') or ''
        lv = int(p.get('level') or 0)
        gate = int(p.get('gate') or 0)
        used = int(p.get('count') or 0)
        look = p.get('look') or ''
        touch = p.get('touch') or ''
        feel = p.get('feel') or ''
        bars = p.get('bars') or {}
        is_cur = (p.get('id') or '') == current_id
        locked = libido < gate and used == 0
        color = LEVEL_COLORS[min(5, lv)]

        bg = '#2f2244' if is_cur else '#221c33'
        edge = '#d47ab8' if is_cur else '#2f2545'
        draw.rounded_rectangle((x, y, x + w, y + ROW_H - 8), radius=10, fill=bg, outline=edge,
                               width=2 if is_cur else 1)

        # 编号徽章：选择入口，永远高对比
        bf = '#d47ab8' if is_cur else ('#3d2f5c' if locked else '#2f4a52')
        be = '#f0a8d8' if is_cur else ('#5a4a7d' if locked else '#4d7d8a')
        draw.rounded_rectangle((x + 9, y + 9, x + 43, y + 33), radius=6, fill=bf, outline=be, width=1)
        nt = '%02d' % idx
        nb = draw.textbbox((0, 0), nt, font=small)
        draw.text((x + 26 - (nb[2] - nb[0]) / 2, y + 12), nt,
                  fill='#ffffff' if (is_cur or not locked) else '#c9b8e0', font=small)

        icon_w = draw_icon(draw, (x + 50, y + 9), icon)
        draw.text((x + 50 + icon_w, y + 10), name, fill='#7b6f96' if locked else '#f7f2fb', font=label)
        draw.text((x + 196, y + 12), 'Lv%d' % lv, fill=color if not locked else '#a898c0', font=small)
        if gate > 0:
            draw.text((x + 236, y + 13), '需%d' % gate, fill='#c9a227' if locked else '#8f83a8', font=tiny)
        if used > 0:
            draw.text((x + 286, y + 13), '%d次' % used, fill='#fdf2f8' if not locked else '#a898c0', font=tiny)

        # 三条触感强度条
        bx = x + w - 118
        for key in ('tight', 'wet', 'heat'):
            v = max(0, min(5, int(bars.get(key) or 0)))
            on = 0 if locked else 1
            for k in range(5):
                px = bx + k * 12
                fill = BAR_COLORS[key] if (k < v and on) else '#332a4a'
                draw.rounded_rectangle((px, y + 13, px + 8, y + 29), radius=2, fill=fill)

        if is_cur:
            draw.text((x + w - 60, y + 34), '● 当前', fill='#f0a8d8', font=tiny)

        # 三行描写：外观两行折行（信息量最大），触感与体验各一行
        ink = '#6f6390' if locked else '#b8a8d8'
        y1 = y + 40
        draw.text((x + 12, y1), '外观', fill='#6b5b85', font=tiny)
        l1, l2 = wrap2(draw, look, small, w - 58)
        draw.text((x + 44, y1), l1, fill=ink if locked else '#cbb8dd', font=small)
        if l2:
            draw.text((x + 44, y1 + 18), l2, fill=ink if locked else '#b0a0c8', font=small)
        yy = y1 + (36 if l2 else 18) + 2
        for tag, txt, col in (('触感', touch, '#a8cfc6'), ('体验', feel, '#e0b4d8')):
            draw.text((x + 12, yy), tag, fill='#6b5b85', font=tiny)
            draw.text((x + 44, yy), fit(draw, txt, small, w - 58), fill=ink if locked else col, font=small)
            yy += 18

    y = 292
    for i, p in enumerate(forms):
        col = i % 2
        x = LEFT_X if col == 0 else COL2_X
        cell(p, i + 1, x, y, COL_W)
        if col == 1 or i == len(forms) - 1:
            y += ROW_H

    draw.text((60, height - 78),
              '触发：更换小穴 / 换小穴 / 换一个穴  →  随机；更换小穴 N  →  指定第 N 种；小穴状态  →  重发本卡',
              fill='#8bd3c7', font=small)
    draw.text((60, height - 52),
              '所有形态均为成年设定；切换会改写身体描述与性爱体感，并与性欲、敏感带、情绪联动。',
              fill='#6f6390', font=tiny)

    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'forms': len(forms)},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
