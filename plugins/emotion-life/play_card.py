#!/usr/bin/env python3
# 做爱玩法索引卡（成人向，仅私聊触发）
# 与 pose_card.py / toy_card.py 同构：深色圆角卡、分类分组、双列布局、中文字体回退、wm 水印。
# 相对姿势卡的增量：
#   · 每个玩法多一个「风险等级」徽章（低/中/高），中高风险用醒目底色
#   · 顶部有「今日推荐」区块，带执行提示（tip）——这是玩法卡独有的信息
#   · 底部固定一行安全底线提示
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


def wrap(draw, text, fnt, max_w):
    """按字符折行——中文没有空格，只能逐字量宽。"""
    if not text:
        return []
    lines = []
    cur = ''
    for ch in str(text):
        if ch == '\n':
            lines.append(cur)
            cur = ''
            continue
        t = cur + ch
        if draw.textlength(t, font=fnt) <= max_w:
            cur = t
        else:
            lines.append(cur)
            cur = ch
    if cur:
        lines.append(cur)
    return lines


LEVEL_COLORS = ['#6b7280', '#8ab4f8', '#6cc7a0', '#e5b567', '#e58cc7', '#e87979']
RISK_COLORS = {'低': '#6cc7a0', '中': '#e5b567', '高': '#e87979'}
CAT_ORDER = ['scene', 'roleplay', 'power', 'tease', 'mood', 'aftercare']


def main():
    data = json.loads(sys.stdin.read() or '{}')
    plays = data.get('plays') or []
    categories = data.get('categories') or {}
    used_kinds = int(data.get('usedKinds') or 0)
    total_count = int(data.get('totalCount') or 0)
    current_id = data.get('currentId') or ''
    current_name = data.get('currentName') or ''
    current_scene = data.get('currentScene') or ''
    current_desc = data.get('currentDesc') or ''
    current_tip = data.get('currentTip') or ''
    today_pick = data.get('todayPick') or None
    libido = int(data.get('libido') or 0)
    date = data.get('date') or ''
    idea = data.get('idea') or ''
    out = data.get('output')

    width = 1180
    # 顺序完全由 JS 侧的 orderedPlayList() 决定，这里只做分组、绝不重排。
    # （Python 按 Unicode 码位排序，JS 用 localeCompare 按拼音排序，并列项顺序会不一致，
    #   一旦重排就会出现「卡上编号 ≠ 回复编号实际选中的玩法」。）
    grouped = {c: [] for c in CAT_ORDER}
    for p in plays:
        grouped.setdefault(p.get('cat') or 'scene', []).append(p)

    cat_count = len([c for c in grouped if grouped[c]])
    per_cat_rows = sum((len(grouped[c]) + 1) // 2 for c in CAT_ORDER if grouped.get(c))
    title = font(36); subtitle = font(19); label = font(20); small = font(15); tiny = font(14)
    body = font(16)

    # 今日推荐区块需要折行，先用一张临时图量宽
    probe = Image.new('RGB', (width, 10), '#000000')
    pdraw = ImageDraw.Draw(probe)
    PICK_W = width - 58 * 2 - 40
    pick_desc_lines = wrap(pdraw, (today_pick or {}).get('desc') or '', body, PICK_W) if today_pick else []
    pick_tip_lines = wrap(pdraw, ('提示：' + (today_pick or {}).get('tip', '')) if today_pick else '', small, PICK_W) if today_pick else []
    pick_poses = ((today_pick or {}).get('poses') or []) if today_pick else []
    pick_pose_text = ''
    if pick_poses:
        # 不要把 emoji 混进普通字体的字符串：中文字体没有 emoji 字形，会整行变成豆腐块。
        # 图标一律走 draw_icon()（单独探测 emoji 字体，找不到就跳过），这里只画名字。
        pick_pose_text = '搭配姿势：' + '、'.join(
            f"{p.get('name', '')}（{p.get('target', '')}）" for p in pick_poses)
    pick_pose_lines = wrap(pdraw, pick_pose_text, small, PICK_W) if pick_pose_text else []
    pick_h = 0
    if today_pick:
        pick_h = 44 + 26 + len(pick_desc_lines) * 22 + len(pick_pose_lines) * 20 + len(pick_tip_lines) * 20 + 18

    HEAD = 300
    BANNER = 72
    SAFETY = 34
    FOOT = 46
    height = HEAD + BANNER + pick_h + 14 + SAFETY + per_cat_rows * 42 + cat_count * 40 + FOOT

    image = Image.new('RGB', (width, height), '#12101f')
    draw = ImageDraw.Draw(image)
    draw.rounded_rectangle((24, 20, width - 24, height - 20), radius=22, fill='#1a1428', outline='#4a3163', width=2)
    draw.text((58, 42), 'PLAYBOOK // PRIVATE ONLY', fill='#c58ce5', font=tiny)
    draw.text((58, 70), '做爱玩法 · 情境库', fill='#f7f2fb', font=title)
    draw.text((60, 120), f"{date}  ·  共尝试 {total_count} 次  ·  解锁 {used_kinds}/{len(plays)} 种  ·  性欲 {libido}",
              fill='#b8a8d8', font=subtitle)

    # ── 当前玩法横幅 ──
    y = 152
    draw.rounded_rectangle((58, y, width - 58, y + BANNER), radius=14,
                           fill='#2c1f3d' if current_name else '#221c33',
                           outline='#7a4f9e' if current_name else '#3a2f52', width=2)
    if current_name:
        draw.text((78, y + 12), f'当前玩法：{current_name}', fill='#f0a8d8', font=label)
        draw.text((78, y + 42), (current_scene or current_desc)[:56], fill='#cbb8dd', font=small)
    else:
        draw.text((78, y + 12), '当前没有设定中的玩法', fill='#8a7ba0', font=label)
        draw.text((78, y + 42), '玩法决定场景与规则，姿势决定动作——回复编号或直接说玩法名', fill='#8a7ba0', font=small)
    y += BANNER + 14

    # ── 今日推荐 ──
    if today_pick:
        block_h = pick_h - 14
        draw.rounded_rectangle((58, y, width - 58, y + block_h), radius=14, fill='#1d2a30', outline='#3f6f78', width=2)
        pick_name = today_pick.get('name') or ''
        pick_cat = (categories.get(today_pick.get('cat') or '') or {}).get('label') or ''
        risk = today_pick.get('risk') or '低'
        fresh = '未试过' if today_pick.get('fresh') else '已试过'
        draw.text((78, y + 12), f'今日推荐：{pick_name}  （{pick_cat}｜{fresh}｜风险 {risk}）', fill='#8bd3c7', font=label)
        ty = y + 44
        for line in pick_desc_lines:
            draw.text((78, ty), line, fill='#cfe8e4', font=body)
            ty += 22
        for line in pick_pose_lines:
            draw.text((78, ty), line, fill='#9fc9e8', font=small)
            ty += 20
        for line in pick_tip_lines:
            draw.text((78, ty), line, fill='#e5b567', font=small)
            ty += 20
        y += block_h + 14

    # ── 安全底线 ──
    draw.text((60, y), '底线：任何玩法都以双方明确的、持续的自愿为前提；对方说停就立刻停，不管场景演到哪一步。',
              fill='#e87979', font=small)
    y += SAFETY

    # ── 分类列表 ──
    LEFT_X = 58
    COL_W = (width - 58 * 2 - 16) // 2
    COL2_X = LEFT_X + COL_W + 16

    def draw_play_cell(p, idx, x, yy, w):
        name = p.get('name') or ''
        icon = p.get('icon') or ''
        count = int(p.get('count') or 0)
        lv = int(p.get('level') or 0)
        intensity = int(p.get('intensity') or 1)
        minlib = int(p.get('minLibido') or 0)
        risk = p.get('risk') or '低'
        need = int(p.get('need') if p.get('need') is not None else minlib)
        is_current = (p.get('id') or '') == current_id
        color = LEVEL_COLORS[min(5, lv)]
        locked = libido < need and count == 0

        bg = '#2f2244' if is_current else '#221c33'
        outline = '#d47ab8' if is_current else '#2f2545'
        draw.rounded_rectangle((x, yy, x + w, yy + 38), radius=9, fill=bg, outline=outline, width=2 if is_current else 1)

        # 编号徽章：编号是选择入口，未解锁也必须看得清
        badge_fill = '#d47ab8' if is_current else ('#3d2f5c' if locked else '#2f4a52')
        badge_edge = '#f0a8d8' if is_current else ('#5a4a7d' if locked else '#4d7d8a')
        draw.rounded_rectangle((x + 8, yy + 6, x + 42, yy + 30), radius=6, fill=badge_fill, outline=badge_edge, width=1)
        num_text = f'{idx:02d}'
        nb = draw.textbbox((0, 0), num_text, font=small)
        draw.text((x + 25 - (nb[2] - nb[0]) / 2, yy + 9), num_text,
                  fill='#ffffff' if (is_current or not locked) else '#c9b8e0', font=small)

        icon_w = draw_icon(draw, (x + 50, yy + 6), icon, label, '#f7f2fb')
        draw.text((x + 50 + icon_w, yy + 7), name, fill='#7b6f96' if locked else '#f7f2fb', font=label)
        draw.text((x + 186, yy + 9), f'Lv{lv}', fill=color if not locked else '#a898c0', font=small)
        draw.text((x + 228, yy + 9), f'{count}次', fill='#fdf2f8' if not locked else '#a898c0', font=small)

        # 风险徽章：低风险不占位（省宽度），中/高才画
        if risk in ('中', '高'):
            rc = RISK_COLORS.get(risk, '#e5b567')
            draw.rounded_rectangle((x + 272, yy + 7, x + 310, yy + 29), radius=7,
                                   fill='#2a2240', outline=rc, width=1)
            rb = draw.textbbox((0, 0), risk, font=small)
            draw.text((x + 291 - (rb[2] - rb[0]) / 2, yy + 9), risk, fill=rc if not locked else '#8f83a8', font=small)

        draw.text((x + 320, yy + 9), '●' * intensity, fill='#e87979' if not locked else '#6f6390', font=small)
        if need > 0:
            draw.text((x + 384, yy + 10), f'需{need}', fill='#c9a227' if locked else '#8f83a8', font=tiny)
        if is_current:
            # ◀ 在 Windows 的 msyh 上会落到 .notdef（豆腐块），改用实心圆点 + 文字
            draw.text((x + w - 72, yy + 9), '● 当前', fill='#f0a8d8', font=small)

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
        draw.line((LEFT_X, y + 30, width - 58, y + 30), fill='#2f2545', width=1)
        y += 40
        for i, p in enumerate(items):
            idx += 1
            col = i % 2
            x = LEFT_X if col == 0 else COL2_X
            draw_play_cell(p, idx, x, y, COL_W)
            if col == 1 or i == len(items) - 1:
                y += 42
        y += 2

    draw.text((60, y + 4), f'本次提示：{idea[:70]}', fill='#8bd3c7', font=subtitle)

    os.makedirs(os.path.dirname(out), exist_ok=True)
    image.save(out, 'PNG', optimize=True)
    try:
        import wm
        wm.stamp(out)
    except Exception:
        pass
    print(json.dumps({'ok': True, 'output': out, 'width': width, 'height': height, 'plays': len(plays)},
                     ensure_ascii=False))


if __name__ == '__main__':
    main()
