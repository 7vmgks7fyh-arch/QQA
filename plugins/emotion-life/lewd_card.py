#!/usr/bin/env python3
# 敏感带开发 / 淫乱度状态卡（成人向，仅私聊触发）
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

LEVEL_COLORS = ['#6b7280', '#8ab4f8', '#6cc7a0', '#e5b567', '#e58cc7', '#e87979']

def main():
    data = json.loads(sys.stdin.read() or '{}')
    zones = data.get('zones') or []
    cap = int(data.get('cap') or 999)
    lewdness = float(data.get('lewdness') or 0)
    lewd_level = int(data.get('lewdLevel') or 0)
    lewd_title = data.get('lewdTitle') or '未开发'
    progress = int(data.get('progress') or 0)
    orgasms = int(data.get('orgasms') or 0)
    intimate_count = int(data.get('intimateCount') or 0)
    last_lewd = data.get('lastLewdAt') or 0
    afterglow = float(data.get('afterglow') or 0)
    sex_count = int(data.get('sexCount') or 0)
    masturb_count = int(data.get('masturbCount') or 0)
    last_masturb = data.get('lastMasturbAt') or 0
    date = data.get('date') or ''
    out = data.get('output')

    width = 900
    rows = len(zones)
    height = 210 + 150 + rows * 56 + 157
    image = Image.new('RGB', (width, height), '#1a1023')
    draw = ImageDraw.Draw(image)
    title = font(36); subtitle = font(19); label = font(22); small = font(16); big = font(52)
    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22, fill='#241631', outline='#4d2f5e', width=2)
    draw.text((58, 42), 'LEWD CORE // PRIVATE ONLY', fill='#e58cc7', font=small)
    draw.text((58, 70), '敏感带开发进度 · 淫乱度', fill='#fdf2f8', font=title)
    draw.text((60, 122), f"{date}  ·  成人向状态（角色扮演数值，非真实事实）", fill='#c9a8d8', font=subtitle)

    # 淫乱度主条
    y0 = 175
    draw.text((58, y0), f"{lewdness:.0f}", fill='#e58cc7', font=big)
    lw = draw.textlength(f"{lewdness:.0f}", font=big)
    draw.text((70 + lw, y0 + 28), f"/ {cap}  ·  Lv.{lewd_level}「{lewd_title}」", fill='#fdf2f8', font=label)
    bar_x0, bar_x1, bar_y = 58, width - 58, y0 + 110
    draw.rounded_rectangle((bar_x0, bar_y, bar_x1, bar_y + 22), radius=11, fill='#3a2547')
    pct = min(100.0, lewdness / cap * 100.0)
    draw.rounded_rectangle((bar_x0, bar_y, bar_x0 + max(3, (bar_x1 - bar_x0) * pct / 100), bar_y + 22), radius=11, fill=LEVEL_COLORS[min(5, lewd_level)])
    draw.text((bar_x0, bar_y + 30), f"开发总进度 {progress}%", fill='#c9a8d8', font=small)

    # 各部位
    zones_y = y0 + 150 + 10
    draw.text((58, zones_y), '部位 / ZONES（每次使用 +1，上限 999）', fill='#b58ce5', font=label)
    ZONE_DESC = {
        '耳': '耳垂轻咬即颤抖', '颈': '吻痕留处，敏感带之最', '胸': '揉捏吸吮，轻触即软',
        '手': '十指相扣到指尖发麻', '口': '亲吻深吻，舌尖纠缠', '腰': '搂腰按住，承欢支点',
        '屁股': '拍打揉捏，疼并快着', '后穴': '禁地开发，需循序渐进', '小穴': '核心蜜处，快感本源',
        '大腿': '腿根内侧，越靠越痒', '足部': '玉足脚心，舔舐踩踏皆敏感'
    }
    for i, z in enumerate(zones):
        zx = 58
        zy = zones_y + 44 + i * 56
        key = z.get('key', '')
        exp = float(z.get('exp') or 0)
        lv = int(z.get('level') or 0)
        ztitle = z.get('title') or ''
        color = LEVEL_COLORS[min(5, lv)]
        draw.rounded_rectangle((zx, zy, zx + 90, zy + 40), radius=10, fill='#3a2547')
        draw.text((zx + 16, zy + 8), key, fill='#fdf2f8', font=label)
        draw.text((zx + 110, zy + 2), f"Lv.{lv}「{ztitle}」", fill=color, font=small)
        # 部位描写
        draw.text((zx + 110, zy + 22), ZONE_DESC.get(key, ''), fill='#a888c8', font=font(13))
        bx0, bx1 = zx + 230, width - 190
        draw.rounded_rectangle((bx0, zy + 10, bx1, zy + 30), radius=10, fill='#3a2547')
        bpct = min(100.0, exp / cap * 100.0)
        draw.rounded_rectangle((bx0, zy + 10, bx0 + max(3, (bx1 - bx0) * bpct / 100), zy + 30), radius=10, fill=color)
        draw.text((bx1 + 12, zy + 8), f"{exp:.0f}/{cap}", fill='#fdf2f8', font=small)

    # 底部统计
    fy = zones_y + 44 + rows * 56 + 12
    draw.line((58, fy, width - 58, fy), fill='#4d2f5e', width=2)
    try:
        last_txt = __import__('datetime').datetime.fromtimestamp(last_lewd / 1000).strftime('%m-%d %H:%M') if last_lewd else '从未'
    except Exception:
        last_txt = '从未'
    draw.text((58, fy + 16), f"做爱 {sex_count} 次   ·   亲密互动 {intimate_count} 次   ·   高潮 {orgasms} 次   ·   最近一次 {last_txt}", fill='#d8c0e8', font=label)
    try:
        last_m_txt = __import__('datetime').datetime.fromtimestamp(last_masturb / 1000).strftime('%m-%d %H:%M') if last_masturb else '从未'
    except Exception:
        last_m_txt = '从未'
    draw.text((58, fy + 46), f"自慰 {masturb_count} 次   ·   最近自慰 {last_m_txt}   ·   每次回落性欲、淫乱度 +1", fill='#c9a8d8', font=small)

    # 余韵条
    sx0, sx1 = 300, width - 58
    bar_y3 = fy + 84
    draw.text((58, bar_y3 - 4), '余韵 / GLOW', fill='#e58cc7', font=small)
    draw.rounded_rectangle((sx0, bar_y3, sx1, bar_y3 + 20), radius=10, fill='#3a2547')
    apct = min(100.0, afterglow)
    acol = '#e58cc7' if afterglow >= 60 else '#e5b567'
    draw.rounded_rectangle((sx0, bar_y3, sx0 + max(3, (sx1 - sx0) * apct / 100), bar_y3 + 20), radius=10, fill=acol)
    av_txt = f"{afterglow:.0f}/100"
    avw = draw.textlength(av_txt, font=small)
    draw.text((sx1 - avw, bar_y3 - 4), av_txt, fill='#fdf2f8', font=small)
    anote = '随时间消退'
    anw = draw.textlength(anote, font=small)
    draw.text((sx0 - anw - 14, bar_y3 - 4), anote, fill='#c9a8d8', font=small)

    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'zones': rows}, ensure_ascii=False))

if __name__ == '__main__':
    main()
