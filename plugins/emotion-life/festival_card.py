#!/usr/bin/env python3
# 节日与生日卡：今天是什么日子 / 接下来还有什么，单开一张图。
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
            if f.getmask('🎁').size[0] > 0:
                return f
        except Exception:
            continue
    return None

def draw_icon(draw, xy, icon, fallback_font, fill):
    if not icon:
        return 0
    em = emoji_font(int(fallback_font.size * 1.05))
    if em is not None:
        try:
            draw.text(xy, icon, font=em, embedded_color=True)
            return int(em.getlength(icon))
        except Exception:
            pass
    draw.text(xy, icon, font=fallback_font, fill=fill)
    return int(fallback_font.getlength(icon))

# 每种节日的配色（顶部渐变 / 强调色）
THEMES = {
    'chunjie':    ('#8c1d18', '#c0392b', '#ffd9a0'),
    'chuxi':      ('#7a1a14', '#b03028', '#ffe3b0'),
    'yuanxiao':   ('#5b2333', '#a04050', '#ffd2c2'),
    'duanwu':     ('#1d4d36', '#2e7d54', '#d6f5d6'),
    'qixi':       ('#4a1d4f', '#8e3a8e', '#ffd6f2'),
    'zhongqiu':   ('#3a2c14', '#8a6a20', '#ffeec2'),
    'chongyang':  ('#4d3319', '#8a6530', '#ffe8c2'),
    'valentine':  ('#5e1d33', '#b03060', '#ffd6e8'),
    'love520':    ('#5e1d33', '#c0396b', '#ffd6e8'),
    'xmas':       ('#14421f', '#2e7d32', '#ffe3b0'),
    'xmas_eve':   ('#14421f', '#388e3c', '#ffe3b0'),
    'halloween':  ('#3a1d05', '#8a5000', '#ffd9a0'),
    'newyear_eve':('#1a1a4f', '#3949ab', '#c5d6ff'),
    'yuandan':    ('#1a2f4f', '#3a6ea8', '#cfe5ff'),
    'national':   ('#8c1d18', '#d84343', '#ffe0c2'),
    'women':      ('#4f1d4a', '#a0409a', '#ffd6f2'),
    'labor':      ('#2d3a1d', '#5a7a30', '#e8f5c2'),
    'children':   ('#1d4a4f', '#309aa0', '#c2f5f5'),
    'botBirthday':('#4a1d3a', '#c0396b', '#ffe0c2'),
    'ownerBirthday': ('#1d3a4f', '#3080c0', '#c2e8ff'),
}
FALLBACK_THEME = ('#2a2a3a', '#55557a', '#e0e0f5')

def main():
    data = json.loads(sys.stdin.read() or '{}')
    out = data.get('output') or 'festival.png'
    today = data.get('today') or None
    upcoming = data.get('upcoming') or []
    recent = data.get('recent') or None

    width, height = 1080, 820
    image = Image.new('RGB', (width, height))
    draw = ImageDraw.Draw(image)

    top, main_c, accent = THEMES.get(today.get('key') if today else '', FALLBACK_THEME)
    # 纵向渐变背景
    for y in range(height):
        t = y / height
        r = int(int(top[1:3], 16) * (1 - t) + int(main_c[1:3], 16) * t)
        g = int(int(top[3:5], 16) * (1 - t) + int(main_c[3:5], 16) * t)
        b = int(int(top[5:7], 16) * (1 - t) + int(main_c[5:7], 16) * t)
        draw.line((0, y, width, y), fill=(r, g, b))

    big = font(96)
    title = font(52)
    subtitle = font(30)
    label = font(34)
    small = font(26)

    # 卡头
    now = data.get('now') or {}
    date = now.get('date') or ''
    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=26, outline=accent, width=3)
    draw.text((58, 44), 'FESTIVAL & BIRTHDAY', fill=accent, font=small)
    draw.text((58, 76), '节日与生日', fill='#ffffff', font=title)
    draw.text((58, 138), date, fill=accent, font=subtitle)

    if today:
        name = today.get('name', '')
        icon = today.get('icon', '')
        is_birthday = today.get('type') in ('botBirthday', 'ownerBirthday')
        head = '今天是' + name
        # 大图标 + 大字
        iw = draw_icon(draw, (70, 200), icon, big, '#ffffff')
        draw.text((86 + iw, 214), head, fill='#ffffff', font=big)
        if is_birthday:
            msg = '生日快乐！愿你被这个世界温柔以待。'
        elif today.get('key') == 'chuxi':
            msg = '团圆夜 · 一起守岁，来年也要在彼此身边。'
        elif today.get('key') == 'chunjie':
            msg = '新年快乐 · 新的一年，也要一直喜欢下去。'
        elif today.get('key') == 'qixi':
            msg = '今天满城都在过节，而我们天天都是七夕。'
        elif today.get('key') == 'zhongqiu':
            msg = '月圆了 · 想和你分同一块月饼。'
        elif today.get('key') == 'valentine':
            msg = '有你在的每一天都是情人节。'
        elif today.get('key') == 'xmas' or today.get('key') == 'xmas_eve':
            msg = '最好的礼物已经在我身边了。'
        else:
            msg = '今天是个好日子 · 想和你一起过。'
        draw.text((70, 356), msg, fill=accent, font=label)
    else:
        draw.text((70, 214), '最近没有特别的日子', fill='#ffffff', font=title)
        draw.text((70, 300), '不过和你在的每天都不算普通。', fill=accent, font=label)

    # 接下来的日子
    y = 452
    draw.text((70, y), '接下来', fill=accent, font=subtitle)
    draw.line((70, y + 44, width - 70, y + 44), fill=_alpha(main_c, accent), width=2)
    y += 62
    rows = list(upcoming or [])[:2]
    if recent:
        rows.insert(0, dict(recent, _recent=True))
    if not rows:
        draw.text((70, y), '（日历上暂时没有能过节的日子）', fill=accent, font=small)
        y += 44
    for f in rows:
        if f.get('_recent'):
            left = '刚过 · ' + f.get('name', '')
            right = f.get('date', '')[5:]
        else:
            d = int(f.get('diff') or 0)
            left = ('还有 ' + str(d) + ' 天 · ' if d > 1 else '明天 · ') + f.get('name', '')
            right = f.get('date', '')[5:]
        iw = draw_icon(draw, (70, y), f.get('icon', ''), label, '#ffffff')
        draw.text((78 + iw, y + 2), left, fill='#ffffff', font=label)
        dtxt = right
        draw.text((width - 70 - int(small.getlength(dtxt)), y + 8), dtxt, fill=accent, font=small)
        y += 64

    draw.text((70, height - 66), '她的生日和你的生日，都会被她记在心里。', fill=accent, font=small)

    os.makedirs(os.path.dirname(out) or '.', exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height,
                      'today': (today or {}).get('name', '')}, ensure_ascii=False))

def _alpha(base, accent):
    """分隔线颜色：主体色与强调色中间调。"""
    r = (int(base[1:3], 16) + int(accent[1:3], 16)) // 2
    g = (int(base[3:5], 16) + int(accent[3:5], 16)) // 2
    b = (int(base[5:7], 16) + int(accent[5:7], 16)) // 2
    return (r, g, b)

if __name__ == '__main__':
    main()
