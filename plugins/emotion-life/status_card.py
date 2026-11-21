#!/usr/bin/env python3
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

def main():
    data = json.loads(sys.stdin.read() or '{}')
    values = data.get('values') or {}
    groups = data.get('groups') or []
    daily = data.get('daily') or {}
    out = data.get('output')
    width = 1400
    by_label = {g.get('label'): g for g in groups}
    emotion = by_label.get('情绪', {})
    body = by_label.get('身心', {})
    life = by_label.get('生活', {})
    top_rows = max(len(emotion.get('items') or []), len(body.get('items') or []))
    life_rows = (len(life.get('items') or []) + 1) // 2
    height = 250 + top_rows * 46 + 115 + life_rows * 46 + 240
    image = Image.new('RGB', (width, height), '#10151d')
    draw = ImageDraw.Draw(image)
    title = font(38); subtitle = font(20); label = font(22); small = font(17)
    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22, fill='#182231', outline='#34465e', width=2)
    draw.text((58, 42), 'EMOTION CORE // LIVE', fill='#73c6b6', font=small)
    draw.text((58, 70), '今日情绪与生活状态', fill='#f4f7fb', font=title)
    draw.text((60, 128), f"{data.get('date','')}  ·  ALL SYSTEMS  ·  逐项数值 /100", fill='#aebdce', font=subtitle)

    def draw_item(item, x, y, column_width):
        key = item.get('key','')
        val = float(item.get('value', 0))
        display = f"{val:.1f} ℃" if key == '体温' else f"{val:.0f} /100"
        draw.text((x, y), key, fill='#e5ecf5', font=small)
        x0, x1 = x + 155, x + column_width - 125
        draw.rounded_rectangle((x0, y+4, x1, y+23), radius=9, fill='#29384a')
        pct = min(100, max(0, val))
        fill = '#6cc7a0' if pct >= 60 else '#e5b567' if pct >= 30 else '#e87979'
        draw.rounded_rectangle((x0, y+4, x0 + max(3, (x1-x0)*pct/100), y+23), radius=9, fill=fill)
        draw.text((x1 + 12, y), display, fill='#f4f7fb', font=small)

    left, right, colw = 60, 720, 620
    draw.text((left, 170), '情绪 / EMOTION', fill='#f4a261', font=label)
    draw.text((right, 170), '身心 / CONDITION', fill='#73c6b6', font=label)
    for i, item in enumerate(emotion.get('items') or []):
        draw_item(item, left + 8, 210 + i*46, colw)
    for i, item in enumerate(body.get('items') or []):
        draw_item(item, right + 8, 210 + i*46, colw)

    life_y = 210 + top_rows*46 + 36
    draw.line((60, life_y, width-60, life_y), fill='#34465e', width=2)
    draw.text((left, life_y+18), '生活 / DAILY LIFE', fill='#8ab4f8', font=label)
    life_items = life.get('items') or []
    for i, item in enumerate(life_items):
        col = i % 2
        row = i // 2
        draw_item(item, (left if col == 0 else right) + 8, life_y + 58 + row*46, colw)

    footer_y = life_y + 58 + life_rows*46 + 16
    draw.line((60, footer_y, width-60, footer_y), fill='#34465e', width=2)
    draw.text((left, footer_y+15), '今日生活记录 / LOG', fill='#8ab4f8', font=label)
    mood = daily.get('mood') or '尚未记录'
    meals = '、'.join(daily.get('meals') or []) or '尚未记录'
    acts = '、'.join(daily.get('activities') or []) or '尚未记录'
    outfit = daily.get('outfit') or '尚未记录'
    notes = '、'.join(daily.get('notes') or []) or '暂无'
    lines = [f'心情：{mood}', f'饮食：{meals}', f'穿着：{outfit}', f'今天做了：{acts}', f'备注：{notes}']
    for i, text in enumerate(lines):
        draw.text((left+8, footer_y+52+i*30), text[:88], fill='#d1dbea', font=small)
    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'items': sum(len(g.get('items') or []) for g in groups)}, ensure_ascii=False))

if __name__ == '__main__':
    main()
