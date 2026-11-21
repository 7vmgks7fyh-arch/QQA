#!/usr/bin/env python3
# 玩具盒状态卡（成人向，仅私聊触发）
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
    # Windows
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

# 彩色 emoji 字体单独找：找不到就让图标留空，绝不画成豆腐块（Windows 上是 seguiemj）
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

_EMOJI = emoji_font(20)

def draw_icon(draw, xy, icon, fallback_font, fill):
    """有 emoji 字体就把图标画在 xy；否则返回 0（不占位、不画豆腐块）。"""
    if not icon:
        return 0
    if _EMOJI is not None:
        try:
            draw.text(xy, icon, font=_EMOJI, embedded_color=True)
            return int(_EMOJI.getlength(icon))
        except Exception:
            return 0
    return 0

LEVEL_COLORS = ['#6b7280', '#8ab4f8', '#6cc7a0', '#e5b567', '#e58cc7', '#e87979']

def main():
    data = json.loads(sys.stdin.read() or '{}')
    toys = data.get('toys') or []
    used_kinds = int(data.get('usedKinds') or 0)
    total_count = int(data.get('totalCount') or 0)
    date = data.get('date') or ''
    play_idea = data.get('playIdea') or ''
    out = data.get('output')

    width = 940
    rows = len(toys)
    height = 210 + rows * 52 + 110
    image = Image.new('RGB', (width, height), '#12101f')
    draw = ImageDraw.Draw(image)
    title = font(34); subtitle = font(18); label = font(21); small = font(15)
    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22, fill='#1c1830', outline='#43345e', width=2)
    draw.text((58, 42), 'TOY BOX // PRIVATE ONLY', fill='#c58ce5', font=small)
    draw.text((58, 70), '玩具盒 · 今天玩什么', fill='#f7f2fb', font=title)
    draw.text((60, 118), f"{date}  ·  共使用 {total_count} 次  ·  解锁 {used_kinds}/{rows} 种", fill='#b8a8d8', font=subtitle)

    draw.text((60, 145), '本次随机玩法提示', fill='#8bd3c7', font=subtitle)
    draw.text((60, 168), play_idea[:70], fill='#e5dce9', font=subtitle)

    y = 205
    for t in toys:
        name = t.get('name', '')
        icon = t.get('icon', '')
        count = int(t.get('count') or 0)
        lv = int(t.get('level') or 0)
        ttitle = t.get('title') or ''
        target = t.get('target') or ''
        desc = t.get('desc') or ''
        color = LEVEL_COLORS[min(5, lv)]
        # 名称块
        draw.rounded_rectangle((58, y, 250, y + 40), radius=10, fill='#2a2240')
        icon_w = draw_icon(draw, (70, y + 8), icon, label, '#f7f2fb')
        draw.text((70 + icon_w, y + 8), name, fill='#f7f2fb', font=label)
        # 等级 + 次数
        draw.text((268, y + 9), f"Lv.{lv}「{ttitle}」", fill=color, font=small)
        draw.text((408, y + 9), f"{count} 次", fill='#fdf2f8', font=small)
        # 目标部位
        draw.rounded_rectangle((478, y + 6, 588, y + 34), radius=9, fill='#2a2240')
        draw.text((490, y + 9), target, fill='#e58cc7', font=small)
        # 描述(加长版,最多 30 字)
        draw.text((608, y + 9), desc[:30], fill='#b8a8d8', font=small)
        # 分隔线
        draw.line((58, y + 48, width - 58, y + 48), fill='#2f2545', width=1)
        y += 52

    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'toys': rows}, ensure_ascii=False))

if __name__ == '__main__':
    main()
