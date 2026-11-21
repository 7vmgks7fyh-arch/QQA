#!/usr/bin/env python3
# 情趣衣橱状态卡（成人向，仅私聊触发）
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
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()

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
            if f.getmask('👗').size[0] > 0:
                return f
        except Exception:
            continue
    return None

_EMOJI = emoji_font(20)

def draw_icon(draw, xy, icon, fallback_font, fill):
    if not icon:
        return 0
    if _EMOJI is not None:
        try:
            draw.text(xy, icon, font=_EMOJI, embedded_color=True)
            return int(_EMOJI.getlength(icon))
        except Exception:
            return 0
    return 0

CAT_COLORS = {
    '内衣': '#f0a3c8',
    '制服': '#8ab4f8',
    '角色扮演': '#c58ce5',
    '情趣配件': '#6cc7a0',
    '若隐若现': '#e5b567',
    '主题装': '#e87979',
}

def meter(draw, x, y, value, color, width=90):
    """画一条 0-100 的小进度条"""
    draw.rounded_rectangle((x, y, x + width, y + 8), radius=4, fill='#2a2240')
    w = max(2, int(width * max(0, min(100, value)) / 100))
    draw.rounded_rectangle((x, y, x + w, y + 8), radius=4, fill=color)

def main():
    data = json.loads(sys.stdin.read() or '{}')
    items = data.get('items') or []
    cats = data.get('cats') or {}
    total = int(data.get('totalCount') or 0)
    unlocked = int(data.get('unlocked') or 0)
    date = data.get('date') or ''
    current = data.get('current') or None
    out = data.get('output')

    width = 1000
    rows = len(items)
    height = 268 + rows * 74 + 96
    image = Image.new('RGB', (width, height), '#140f1c')
    draw = ImageDraw.Draw(image)
    title = font(34); subtitle = font(18); label = font(21); small = font(15)

    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22, fill='#1e1730', outline='#4a3560', width=2)
    draw.text((58, 42), 'WARDROBE // PRIVATE ONLY', fill='#e58cc7', font=small)
    draw.text((58, 70), '情 趣 衣 橱 · 今天穿什么', fill='#f8f2fb', font=title)
    draw.text((60, 118), f"{date}  ·  已穿 {total} 次  ·  解锁 {unlocked}/{rows} 种", fill='#bda9d8', font=subtitle)

    # 当前穿着
    if current:
        draw.rounded_rectangle((58, 148, width - 58, 196), radius=12, fill='#33213f', outline='#7a4b8a', width=1)
        draw.text((76, 160), '现在穿着', fill='#f0a3c8', font=subtitle)
        draw.text((176, 158), f"{current.get('name', '')}", fill='#fdf2f8', font=label)
        note = current.get('note') or ''
        if note:
            draw.text((420, 162), note[:42], fill='#cbb6e0', font=small)
    else:
        draw.rounded_rectangle((58, 148, width - 58, 196), radius=12, fill='#241d33', outline='#3d2f52', width=1)
        draw.text((76, 160), '现在穿着', fill='#8b7aa6', font=subtitle)
        draw.text((176, 160), '平常的衣服（衣橱还合着）', fill='#9c8fb5', font=label)

    draw.text((60, 214), '看一件 → 说名字或编号；穿上要她愿意（情绪不好她会婉拒）', fill='#8bd3c7', font=subtitle)

    y = 252
    for it in items:
        name = it.get('name', '')
        icon = it.get('icon', '')
        cat = it.get('catLabel', '')
        count = int(it.get('count') or 0)
        locked = bool(it.get('locked'))
        cover = float(it.get('cover') or 0)
        tease = float(it.get('tease') or 0)
        need = int(it.get('need') or 0)
        desc = it.get('desc') or ''
        color = CAT_COLORS.get(cat, '#b8a8d8')
        alpha = '#6b6478' if locked else None

        draw.rounded_rectangle((58, y, 300, y + 42), radius=10, fill='#2b2340')
        iw = draw_icon(draw, (72, y + 9), icon, label, '#f8f2fb')
        draw.text((72 + iw, y + 9), name[:7], fill=alpha or '#f8f2fb', font=label)

        draw.rounded_rectangle((312, y + 7, 404, y + 35), radius=9, fill='#2b2340')
        draw.text((324, y + 10), cat, fill=color, font=small)

        draw.text((418, y + 10), f"{count} 次", fill='#fdf2f8', font=small)

        draw.text((486, y + 12), '遮', fill='#8b7aa6', font=small)
        meter(draw, 510, y + 14, cover, '#8ab4f8')
        draw.text((612, y + 12), '撩', fill='#8b7aa6', font=small)
        meter(draw, 636, y + 14, tease, '#e58cc7')

        draw.text((742, y + 10), ('需 ' + str(need)) if need > 0 else '随时可穿', fill=alpha or '#b8a8d8', font=small)

        draw.text((838, y + 10), ('未解锁' if locked else ''), fill='#a07fb8', font=small)
        draw.text((76, y + 46), desc[:60], fill='#a99bc4', font=small)

        draw.line((58, y + 68, width - 58, y + 68), fill='#332648', width=1)
        y += 74

    footer = '这只是一张衣柜清单：穿不穿由她当时的情绪决定，哄好了她会自己翻出来穿给你看。'
    draw.text((60, y + 16), footer, fill='#8b7aa6', font=subtitle)

    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'items': rows}, ensure_ascii=False))

if __name__ == '__main__':
    main()
