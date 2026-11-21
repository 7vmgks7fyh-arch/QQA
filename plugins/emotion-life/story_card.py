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
        try:
            if os.path.exists(path):
                return ImageFont.truetype(path, size)
        except Exception:
            pass
    return ImageFont.load_default()

def main():
    data = json.loads(sys.stdin.read() or '{}')
    out = data.get('output')
    if data.get('mode') == 'options':
        width, height = 1100, 690
        image = Image.new('RGB', (width, height), '#121820')
        draw = ImageDraw.Draw(image)
        title = font(42); heading = font(27); body = font(21); small = font(17)
        draw.rounded_rectangle((26, 24, width - 26, height - 24), radius=22, fill='#1c2731', outline='#526c70', width=2)
        draw.text((62, 52), 'LIFE // SHARED MOMENTS', fill='#8bd3c7', font=small)
        draw.text((62, 86), '一起经历的生活', fill='#f2f5f7', font=title)
        y = 160
        for item in data.get('options', [])[:3]:
            unlocked = item.get('unlocked')
            color = '#9ed7a9' if unlocked else '#b9c8ce'
            mark = '可开启' if unlocked else f"淫乱值 {item.get('threshold', 0)} 后开放"
            draw.text((68, y), str(item.get('title', ''))[:30], fill=color, font=heading)
            draw.text((82, y + 42), f"{item.get('genre', '')}  ·  {mark}", fill='#b9c8ce', font=small)
            outline = item.get('outline') or []
            preview = ' / '.join(str(x) for x in outline[:2])
            draw.text((82, y + 73), preview[:65], fill='#d4dde0', font=small)
            y += 145
        draw.text((64, 635), '直接描述想一起经历的事，不需要选择编号。', fill='#aab8bd', font=small)
        image.save(out, 'PNG')
        print(json.dumps({'ok': True, 'output': out}, ensure_ascii=False))
        return
    width, height = 1100, 820
    image = Image.new('RGB', (width, height), '#121820')
    draw = ImageDraw.Draw(image)
    title = font(42); heading = font(28); body = font(22); small = font(18)
    draw.rounded_rectangle((26, 24, width - 26, height - 24), radius=22, fill='#1c2731', outline='#526c70', width=2)
    draw.text((62, 52), 'STORY // SAVE SLOT', fill='#8bd3c7', font=small)
    draw.text((62, 88), str(data.get('title') or '尚未开启剧情')[:32], fill='#f2f5f7', font=title)
    status = '进行中' if data.get('active') else ('已暂停（存档保留）' if data.get('title') != '尚未开启剧情' else '待选择')
    draw.text((64, 151), f"{status}  ·  {data.get('genre') or '待选择'}", fill='#b9c8ce', font=body)
    node, total = int(data.get('node') or 0), int(data.get('total') or 0)
    draw.text((64, 205), f"章节进度  {node + 1 if total else 0} / {total}    好感度 {int(data.get('affection', 50))}/100", fill='#8bd3c7', font=heading)
    rt = data.get('realTime') or {}
    draw.text((64, 244), f"现实时间  {rt.get('date', '')} {rt.get('time', '')}（{rt.get('period', '')}）", fill='#b9c8ce', font=small)
    if data.get('timeGap'):
        draw.text((64, 270), str(data.get('timeGap'))[:75], fill='#f4d58d', font=small)
    outline = data.get('outline') or []
    y = 300
    for i, item in enumerate(outline[:5]):
        active = i == node and data.get('active')
        # 前缀必须用实测能在 msyh/simhei 上画出字形的字符：
        # ▶/✓/▸ 在 Windows 的 .ttc 里会落到 .notdef（豆腐块），改用 ›/√/·
        prefix = '›' if active else ('√' if i < node else '·')
        color = '#f4d58d' if active else ('#9ed7a9' if i < node else '#b9c8ce')
        draw.text((72, y), f"{prefix} {i + 1}. {str(item)[:48]}", fill=color, font=body)
        y += 48
    draw.line((62, 540, width - 62, 540), fill='#40515a', width=2)
    draw.text((64, 558), f"剧情情绪  好感 {int(data.get('affection', 50))}  ·  " + '  '.join(f'{k} {int(v)}' for k, v in list((data.get('emotions') or {}).items())[:4]), fill='#8bd3c7', font=small)
    draw.text((64, 588), '最近剧情记录', fill='#8bd3c7', font=heading)
    y = 628
    for item in (data.get('history') or [])[-3:]:
        line = str(item.get('text') if isinstance(item, dict) else item)
        draw.text((74, y), f"· {line[:72]}", fill='#d4dde0', font=small)
        y += 30
    summary = str(data.get('recentSummary') or '')
    if summary:
        draw.text((64, 722), f"本段摘要：{summary[:88]}", fill='#b9c8ce', font=small)
    summaries = data.get('chapterSummaries') or []
    if summaries:
        draw.text((64, 780), f"已保存阶段：{len(summaries)} 段 · 最近：{str(summaries[-1].get('realTime', ''))}", fill='#b9c8ce', font=small)
    draw.text((64, 808), '成人内容须成年且当轮明确自愿；状态值不代表同意', fill='#aab8bd', font=small)
    image.save(out, 'PNG')
    print(json.dumps({'ok': True, 'output': out}, ensure_ascii=False))

if __name__ == '__main__':
    main()
