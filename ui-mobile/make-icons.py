"""生成 QQ Agent 手机端图标（无外部素材，纯代码绘制）。

设计：微信绿渐变底 + 一条白色正弦波。
波形和页面顶部的 logo 是同一个符号，加主屏后一眼能认出来。
iOS 会自动把 apple-touch-icon 裁成圆角，所以这里出的是满幅方图。
"""
import math
import os
from PIL import Image, ImageDraw

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "icons")
os.makedirs(OUT, exist_ok=True)

TEAL = (7, 193, 96)
BLUE = (5, 158, 78)


def gradient(size):
    """对角线性渐变：左上青，右下蓝。"""
    img = Image.new("RGB", (size, size))
    px = img.load()
    for y in range(size):
        for x in range(size):
            t = (x / size * 0.45 + y / size * 0.55)
            t = min(1.0, max(0.0, t))
            px[x, y] = (
                int(TEAL[0] + (BLUE[0] - TEAL[0]) * t),
                int(TEAL[1] + (BLUE[1] - TEAL[1]) * t),
                int(TEAL[2] + (BLUE[2] - TEAL[2]) * t),
            )
    return img


def draw_wave(img, scale=1.0):
    """在图上画一条带圆头的正弦波。"""
    size = img.size[0]
    draw = ImageDraw.Draw(img)
    cy = size * 0.5
    amp = size * 0.135
    r = size * 0.033 * scale
    margin = size * 0.17
    span = size - margin * 2

    # 用密集圆点描线：比 line 的拐角更顺，且端点天然是圆的
    steps = int(span * 1.6)
    for i in range(steps + 1):
        t = i / steps
        x = margin + t * span
        y = cy + amp * math.sin(t * math.pi * 4)
        draw.ellipse([x - r, y - r, x + r, y + r], fill=(255, 255, 255))
    return img


def make(size, maskable=False):
    img = gradient(size)
    # maskable 图标要给系统裁切留安全边距，波形整体缩一点
    draw_wave(img, scale=0.82 if maskable else 1.0)
    return img


for s in (1024, 512, 192, 180, 167, 152, 120):
    make(s).save(os.path.join(OUT, f"icon-{s}.png"), optimize=True)
make(512, maskable=True).save(os.path.join(OUT, "maskable-512.png"), optimize=True)

# 启动画面用的极简版（纯色 + 波），iOS 的 apple-touch-startup-image 要求精确尺寸，
# 这里只出最常见的两种竖屏，其余机型会退化成白屏 —— 可接受。
print("icons done:", sorted(os.listdir(OUT)))
