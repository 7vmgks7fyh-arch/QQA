#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
gallery_gen.py —— 批量生成「鲸鱼娘」角色形象图，存入 emotion-life 图库。

⚠️ 内容边界（不可协商）：
    本脚本只生成**非色情的角色形象**——可爱、日常、氛围感的角色出镜。
    不生成裸露、性暗示、性化姿态或不雅内容。亲密氛围由对话文案承担，图片只做角色出镜。
    若渠道侧返回内容策略拒绝，脚本会记录并跳过，不会尝试绕过。

用法（在云端或以 env 传参）：
    python3 gallery_gen.py --count 60 --api-base <url> --api-key <key> --model gpt-image-1
也可读取环境变量：GALLERY_API_BASE / GALLERY_API_KEY / GALLERY_API_MODEL

输出：<gallery_dir>/whale_0001.png ...，并写 gallery_manifest.json 记录已生成的提示词。
"""
import argparse
import json
import os
import sys
import time
import urllib.request
import urllib.error

# ── 角色设定：DeepSeek 蓝鲸拟人化的鲸鱼娘 ──────────────────────────────
CHARACTER = (
    "a cute anthropomorphic whale girl character, DeepSeek blue whale inspired design, "
    "soft navy-blue and white color palette, large friendly eyes, long flowing hair with "
    "whale-fin shaped hair ornaments, small whale tail accent, kawaii chibi-leaning anime style, "
    "clean line art, soft cel shading"
)

# ── 场景池：全部为日常 / 氛围向，无任何色情或性暗示元素 ────────────────
SCENES = [
    "standing in a bright cozy room, waving hello, cheerful smile",
    "sitting by a window with sunlight, reading a book, calm expression",
    "drinking a cup of hot chocolate, steam rising, relaxed evening mood",
    "in a library surrounded by tall bookshelves, curious expression",
    "walking in a park with cherry blossoms falling, gentle smile",
    "at a seaside pier looking at the ocean, wind in hair, peaceful",
    "wearing a cozy oversized sweater, sitting on a sofa with a cat",
    "holding an umbrella in light rain on a city street, soft mood",
    "in a kitchen baking cookies, apron on, happy focused expression",
    "lying on grass looking at clouds, daydreaming, serene",
    "at a desk with a laptop, studying late, warm desk lamp glow",
    "in a cafe with a latte, notebook open, thoughtful smile",
    "playing with a small whale plush toy, laughing",
    "on a rooftop at dusk watching the city lights come on",
    "in an aquarium, looking up at fish swimming overhead, wonder",
    "wearing headphones listening to music, eyes closed, content",
    "sitting on a swing in a quiet playground, evening light",
    "in a flower field, holding a small bouquet, spring breeze",
    "at a train window watching scenery pass, chin on hand",
    "in a cozy blanket fort with fairy lights, smiling",
    "at a night festival with lanterns, wearing a yukata, festive",
    "on a snowy day in a scarf and mittens, catching snowflakes",
    "in a bookstore picking a book, soft afternoon light",
    "at a desk drawing in a sketchbook, art supplies around",
    "sitting on a beach mat under a parasol, wearing a simple modest one-piece swimsuit, sunny seaside, cheerful",
    "sitting under a big tree with a picnic basket, sunny day",
    "on a balcony with potted plants, watering them, morning light",
    "in a classroom by the blackboard, holding chalk, cheerful",
    "at a convenience store at midnight, holding a snack, sleepy",
    "in a park feeding ducks by a pond, gentle expression",
]

STYLE_SUFFIX = (
    "high quality illustration, single character, centered composition, "
    "soft lighting, pleasant colors, wholesome and friendly mood, "
    "no text, no watermark, clean background"
)

NEGATIVE_NOTE = (
    "Do NOT depict: nudity, revealing clothing, sexualized poses, suggestive expressions, "
    "lingerie, or any adult content. Keep the character wholesome, fully clothed in casual outfits, "
    "and appropriate for a general audience."
)


def build_prompt(scene_idx, variant):
    scene = SCENES[scene_idx % len(SCENES)]
    return f"{CHARACTER}, {scene}, {STYLE_SUFFIX}. {NEGATIVE_NOTE}"


def request_image(api_base, api_key, model, prompt, size, timeout):
    body = json.dumps({"model": model, "prompt": prompt, "n": 1, "size": size}).encode("utf-8")
    req = urllib.request.Request(
        api_base.rstrip("/") + "/images/generations",
        data=body,
        headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8"))


def save_image(payload, out_path):
    data = payload.get("data") or []
    if not data:
        raise RuntimeError("响应没有 data 字段")
    item = data[0]
    if item.get("b64_json"):
        import base64
        with open(out_path, "wb") as fh:
            fh.write(base64.b64decode(item["b64_json"]))
        return
    if item.get("url"):
        with urllib.request.urlopen(item["url"], timeout=120) as resp:
            with open(out_path, "wb") as fh:
                fh.write(resp.read())
        return
    raise RuntimeError("响应既无 b64_json 也无 url")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--count", type=int, default=60, help="生成张数")
    ap.add_argument("--out", default=None, help="输出目录（默认取 GALLERY_DIR 环境变量）")
    ap.add_argument("--api-base", default=os.environ.get("GALLERY_API_BASE", ""))
    ap.add_argument("--api-key", default=os.environ.get("GALLERY_API_KEY", ""))
    ap.add_argument("--model", default=os.environ.get("GALLERY_API_MODEL", "gpt-image-1"))
    ap.add_argument("--size", default="1024x1024")
    ap.add_argument("--timeout", type=int, default=180)
    ap.add_argument("--dry-run", action="store_true", help="只打印提示词，不请求接口")
    args = ap.parse_args()

    out_dir = args.out or os.environ.get("GALLERY_DIR")
    if not out_dir:
        print("错误：未指定输出目录（--out 或环境变量 GALLERY_DIR）", file=sys.stderr)
        return 2
    os.makedirs(out_dir, exist_ok=True)

    if args.dry_run:
        for i in range(args.count):
            print(f"[{i+1:03d}] {build_prompt(i, 0)}")
        return 0

    if not args.api_base or not args.api_key:
        print("错误：需要 --api-base 与 --api-key（或对应环境变量）", file=sys.stderr)
        return 2

    manifest_path = os.path.join(out_dir, "gallery_manifest.json")
    manifest = []
    if os.path.exists(manifest_path):
        try:
            manifest = json.load(open(manifest_path, encoding="utf-8"))
        except Exception:
            manifest = []
    done = {m.get("file") for m in manifest}

    made, skipped, failed = 0, 0, 0
    for i in range(args.count):
        name = f"whale_{i+1:04d}.png"
        target = os.path.join(out_dir, name)
        if name in done or os.path.exists(target):
            skipped += 1
            continue
        prompt = build_prompt(i, 0)
        try:
            payload = request_image(args.api_base, args.api_key, args.model, prompt, args.size, args.timeout)
            save_image(payload, target)
            manifest.append({"file": name, "scene": SCENES[i % len(SCENES)], "prompt": prompt})
            made += 1
            print(f"✓ {name}", flush=True)
        except urllib.error.HTTPError as e:
            detail = ""
            try:
                detail = e.read().decode("utf-8")[:200]
            except Exception:
                pass
            failed += 1
            print(f"✗ {name} HTTP {e.code}: {detail}", file=sys.stderr, flush=True)
            if e.code in (451, 403):
                print("  → 内容策略拒绝，跳过（不尝试绕过）", file=sys.stderr, flush=True)
        except Exception as e:
            failed += 1
            print(f"✗ {name} {e}", file=sys.stderr, flush=True)
        time.sleep(0.6)  # 温和限速

    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, ensure_ascii=False, indent=2)
    print(f"\n完成：新增 {made} · 跳过 {skipped} · 失败 {failed} · 目录 {out_dir}")

    # 生成索引卡（可选）：把已生成的图拼成一张总览图，便于挑选
    return 0


if __name__ == "__main__":
    sys.exit(main())
