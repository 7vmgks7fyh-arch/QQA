#!/usr/bin/env python3
# 全图四角水印：「锁暝酱制作」—— 状态卡/淫乱度卡/玩具盒卡/自拍共用
import os, sys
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
TEXT = '锁暝酱制作'

def _font(size):
    for path in FONT_CANDIDATES:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()

def stamp(path, text=TEXT):
    image = Image.open(path)
    if image.mode != 'RGB':
        image = image.convert('RGB')
    w, h = image.size
    size = max(13, min(18, w // 56))
    f = _font(size)
    overlay = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    d = ImageDraw.Draw(overlay)
    tw = d.textlength(text, font=f)
    th = size + 4
    pad = 6
    positions = [
        (pad, pad),                          # 左上
        (w - tw - pad, pad),                 # 右上
        (pad, h - th - pad),                 # 左下
        (w - tw - pad, h - th - pad),        # 右下
    ]
    for x, y in positions:
        d.text((x + 1, y + 1), text, font=f, fill=(0, 0, 0, 110))   # 轻描边
        d.text((x, y), text, font=f, fill=(255, 255, 255, 150))
    image = Image.alpha_composite(image.convert('RGBA'), overlay).convert('RGB')
    image.save(path, 'PNG', optimize=True)
    return path

if __name__ == '__main__':
    for arg in sys.argv[1:]:
        stamp(arg)
    print(json.dumps({'ok': True, 'stamped': sys.argv[1:]}, ensure_ascii=False) if False else 'stamped: ' + ', '.join(sys.argv[1:]))
