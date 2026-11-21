// 小屋的户型与家具（静态定义，house.js 负责画）。
// 坐标是等距格子：x 往右下，y 往左下，(0,0) 是最里面那个墙角；h/z 是像素高度。
// 房间 id 与 her-world 的 world.json 里 home 地点一致（room/kitchen/bath/balcony/sofa）。
window.__HOUSE = {
  id: 'home', name: '她的家', lived: true,
  W: 14, H: 10, WALL_H: 124,

  // 墙：两面后墙的范围、刷面、护墙板、栏杆（画法见 house-art.js 的 drawWalls）
  walls: { y0: [0, 14], x0: [0, 5] },
  wallColor: '#f4eee5',
  finish: [
    { wall: 'y0', from: 0, to: 6, fill: 'url(#wp-y0)' },
    { wall: 'y0', from: 6, to: 9, fill: '#f4f0e9' },
    { wall: 'y0', from: 6, to: 9, z1: 0, z2: 84, fill: 'url(#bath-tile)' },
    { wall: 'y0', from: 9.12, to: 12.7, z1: 30, z2: 64, fill: 'url(#subway)' },
    { wall: 'x0', from: 0, to: 5, fill: 'url(#wp-x0)' }
  ],
  trims: [{ wall: 'y0', from: 6, to: 9, z: 84, color: '#dfeaee' }],
  wainscot: [{ wall: 'y0', from: 0, to: 6 }, { wall: 'x0', from: 0, to: 5 }],
  rails: [{ wall: 'x0', from: 5, to: 10, bulbs: true }],
  frontRail: { from: 0, to: 4, bulbs: true },

  // floor：底色；tile：wood 木地板 / deck 户外木板 / tile 方砖 / check 格子砖
  rooms: [
    { id: 'room',    name: '她的房间', x: 0, y: 0, w: 6,  d: 5, floor: '#d9b68c', tile: 'wood' },
    { id: 'bath',    name: '卫生间',   x: 6, y: 0, w: 3,  d: 5, floor: '#d7e6ea', tile: 'tile' },
    { id: 'kitchen', name: '厨房',     x: 9, y: 0, w: 5,  d: 5, floor: '#ece1cf', tile: 'check', floor2: '#d9cbb4' },
    { id: 'balcony', name: '阳台',     x: 0, y: 5, w: 4,  d: 5, floor: '#b89d80', tile: 'deck' },
    { id: 'sofa',    name: '客厅',     x: 4, y: 5, w: 10, d: 5, floor: '#dfc29b', tile: 'wood' }
  ],

  // 半高隔断：沿 x 不变（ax:'x'）或沿 y 不变（ax:'y'）的一段墙，gap 是门洞。她走路会自己绕开隔断和家具
  partitions: [
    { ax: 'x', at: 6, from: 0, to: 5 },
    { ax: 'x', at: 9, from: 0, to: 5 },
    { ax: 'x', at: 4, from: 5, to: 10, gap: [6.6, 8.0], glass: true },
    { ax: 'y', at: 5, from: 0, to: 4, gap: [1.4, 3.0], glass: true },
    { ax: 'y', at: 5, from: 4, to: 6, gap: [4.4, 5.6] },
    { ax: 'y', at: 5, from: 6, to: 9, gap: [7.0, 8.0] },
    { ax: 'y', at: 5, from: 9, to: 14, gap: [9.4, 10.6] }
  ],

  // 墙上的东西：wall 'y0' 是右后墙（沿 x），'x0' 是左后墙（沿 y）；a/b 是沿墙的起止，z1/z2 是高度
  wallItems: [
    { id: 'win-room',    wall: 'y0', a: 1.0,  b: 2.5,  z1: 44, z2: 100, kind: 'window', room: 'room', curtain: '#f2c4c0' },
    { id: 'cloud',       wall: 'y0', a: 3.2,  b: 4.5,  z1: 60, z2: 94,  kind: 'painting', room: 'room', name: '没画完的云' },
    { id: 'frames',      wall: 'y0', a: 4.75, b: 5.75, z1: 58, z2: 92,  kind: 'frames', room: 'room', name: '几张拍立得' },
    { id: 'mirror',      wall: 'y0', a: 6.35, b: 7.15, z1: 50, z2: 84,  kind: 'mirror', room: 'bath', name: '镜子' },
    { id: 'heater',      wall: 'y0', a: 7.3,  b: 7.85, z1: 66, z2: 104, kind: 'heater', room: 'bath', name: '热水器' },
    { id: 'win-bath',    wall: 'y0', a: 8.0,  b: 8.8,  z1: 76, z2: 102, kind: 'window', room: 'bath' },
    { id: 'win-kitchen', wall: 'y0', a: 9.35, b: 10.55, z1: 52, z2: 100, kind: 'window', room: 'kitchen', curtain: '#f6e3a8', cafe: true },
    { id: 'utensils',    wall: 'y0', a: 10.7, b: 11.1, z1: 58, z2: 80,  kind: 'utensils', room: 'kitchen', name: '挂着的锅铲' },
    { id: 'hood',        wall: 'y0', a: 11.2, b: 12.25, z1: 66, z2: 120, kind: 'hood', room: 'kitchen', name: '抽油烟机' },
    { id: 'clock',       wall: 'x0', a: 1.05, b: 1.55, z1: 96, z2: 108, kind: 'clock', room: 'room', name: '挂钟' },
    { id: 'poster',      wall: 'x0', a: 3.0,  b: 4.3,  z1: 46, z2: 82,  kind: 'poster', room: 'room', name: '鲸鱼海报' },
    { id: 'lights',      wall: 'x0', a: 2.7,  b: 4.85, z1: 92, z2: 102, kind: 'lights', room: 'room', name: '一串小灯' }
  ],

  // 家具：能拖、能转、能收起来。kind 决定细节怎么画
  furniture: [
    // 她的房间
    { id: 'shelf',   name: '书架',     room: 'room', kind: 'shelf',   x: 0.12, y: 0.4,  w: 0.6, d: 1.9, h: 80, color: '#b08862' },
    { id: 'bed',     name: '床',       room: 'room', kind: 'bed',     x: 0.12, y: 2.7,  w: 2.3, d: 2.1, h: 16, color: '#f6f2ec' },
    { id: 'nights',  name: '床头柜',   room: 'room', kind: 'nightstand', x: 2.5, y: 2.75, w: 0.5, d: 0.5, h: 22, color: '#c9a079' },
    { id: 'desk',    name: '书桌',     room: 'room', kind: 'desk',    x: 2.9,  y: 0.12, w: 2.3, d: 1.0, h: 30, color: '#cfa679' },
    { id: 'stool',   name: '小凳子',   room: 'room', kind: 'stool',   x: 3.75, y: 1.45, w: 0.6, d: 0.6, h: 16, color: '#f1e8d8' },
    { id: 'pothos',  name: '一盆绿萝', room: 'room', kind: 'pothos',  x: 5.3,  y: 0.25, w: 0.5, d: 0.5, h: 14, color: '#efe4d3' },
    { id: 'rug',     name: '地毯',     room: 'room', kind: 'rug',     x: 2.9,  y: 2.5,  w: 2.5, d: 1.9, h: 1,  color: '#a9cde0' },
    { id: 'beanbag', name: '懒人沙发', room: 'room', kind: 'beanbag', x: 4.55, y: 2.75, w: 0.85, d: 0.85, h: 14, color: '#f3bfc9' },
    // 卫生间
    { id: 'sink',    name: '洗手台',     room: 'bath', kind: 'sink',   x: 6.25, y: 0.12, w: 1.0, d: 0.7, h: 30, color: '#f4f6f7' },
    { id: 'toilet',  name: '马桶',       room: 'bath', kind: 'toilet', x: 8.1,  y: 0.15, w: 0.7, d: 0.8, h: 16, color: '#f7f8f9' },
    { id: 'tub',     name: '浴缸',       room: 'bath', kind: 'tub',    x: 7.95, y: 1.3,  w: 0.95, d: 1.9, h: 22, color: '#f5f7f8' },
    { id: 'washer',  name: '洗衣机',     room: 'bath', kind: 'washer', x: 6.15, y: 4.1,  w: 0.75, d: 0.75, h: 40, color: '#eef1f3' },
    { id: 'basin',   name: '泡脚的小盆', room: 'bath', kind: 'basin',  x: 6.7,  y: 2.9,  w: 0.8, d: 0.8, h: 8,  color: '#8fb8d8' },
    { id: 'bmat',    name: '浴室地垫',   room: 'bath', kind: 'rug',    x: 7.6,  y: 3.75, w: 0.95, d: 0.6, h: 1, color: '#c9e0c4' },
    // 厨房
    { id: 'counter', name: '灶台和水槽', room: 'kitchen', kind: 'counter', x: 9.12, y: 0.12, w: 3.5, d: 0.9, h: 30, color: '#f0e6d6' },
    { id: 'fridge',  name: '冰箱',       room: 'kitchen', kind: 'fridge',  x: 12.8, y: 0.12, w: 1.0, d: 0.9, h: 84, color: '#e3eaec' },
    { id: 'table',   name: '小餐桌',     room: 'kitchen', kind: 'table',   x: 10.3, y: 2.5,  w: 1.4, d: 1.1, h: 24, color: '#c99f72', props: 'fruit' },
    { id: 'chairA',  name: '椅子',       room: 'kitchen', kind: 'chair',   x: 9.75, y: 2.8,  w: 0.45, d: 0.45, h: 15, color: '#d8b48a', back: 'x0' },
    { id: 'chairB',  name: '椅子',       room: 'kitchen', kind: 'chair',   x: 11.8, y: 2.8,  w: 0.45, d: 0.45, h: 15, color: '#d8b48a', back: 'x1' },
    // 阳台
    { id: 'rattan',  name: '旧藤椅',   room: 'balcony', kind: 'rattan', x: 0.8, y: 6.1, w: 1.1, d: 1.1, h: 18, color: '#c9a66b' },
    { id: 'rtable',  name: '小圆桌',   room: 'balcony', kind: 'roundtable', x: 2.6, y: 6.9, w: 0.6, d: 0.6, h: 18, color: '#ece2d0' },
    { id: 'line',    name: '晾衣绳',   room: 'balcony', kind: 'clothesline', x: 0.3, y: 5.5, w: 0.15, d: 3.9, h: 1, color: '#9a8f80' },
    { id: 'bplant',  name: '一盆龟背竹', room: 'balcony', kind: 'bigplant', x: 3.2, y: 5.35, w: 0.6, d: 0.6, h: 16, color: '#d9c3a5' },
    { id: 'pots',    name: '几盆花',   room: 'balcony', kind: 'flowers', x: 2.9, y: 9.2, w: 0.5, d: 0.5, h: 12, color: '#c97b5a' },
    { id: 'pots2',   name: '一盆多肉', room: 'balcony', kind: 'succulent', x: 1.6, y: 9.35, w: 0.42, d: 0.42, h: 10, color: '#e1d6c4' },
    // 客厅
    { id: 'sofa',    name: '沙发',     room: 'sofa', kind: 'sofa',    x: 10.75, y: 5.25, w: 3.2, d: 1.15, h: 18, color: '#86a8c8' },
    { id: 'coffee',  name: '茶几',     room: 'sofa', kind: 'table',   x: 11.4,  y: 6.9,  w: 1.5, d: 0.8,  h: 12, color: '#b98f62', props: 'tea' },
    { id: 'lrug',    name: '客厅地毯', room: 'sofa', kind: 'rug',     x: 10.9,  y: 6.6,  w: 2.6, d: 1.5,  h: 1,  color: '#ecd0ae' },
    { id: 'lamp',    name: '落地灯',   room: 'sofa', kind: 'lamp',    x: 8.4,   y: 5.3,  w: 0.4, d: 0.4,  h: 78, color: '#f1e3c2' },
    { id: 'lplant',  name: '一盆琴叶榕', room: 'sofa', kind: 'bigplant', x: 4.3, y: 9.1, w: 0.65, d: 0.65, h: 18, color: '#f0ebe2' },
    { id: 'rrug',    name: '圆地毯',   room: 'sofa', kind: 'roundrug', x: 5.9,  y: 6.5,  w: 2.6, d: 2.6,  h: 1,  color: '#cfe0d0' },
    { id: 'cushion', name: '坐垫',     room: 'sofa', kind: 'cushion', x: 6.5,   y: 7.0,  w: 0.7, d: 0.7,  h: 8,  color: '#f6d38b' },
    { id: 'cushion2', name: '粉坐垫',  room: 'sofa', kind: 'cushion', x: 7.6,   y: 8.0,  w: 0.7, d: 0.7,  h: 8,  color: '#f3bfc9' },
    { id: 'lowtable', name: '矮桌',    room: 'sofa', kind: 'table',   x: 7.4,   y: 6.9,  w: 0.8, d: 0.7,  h: 12, color: '#e6d3b3', props: 'tea' },
    { id: 'lowshelf', name: '矮柜',    room: 'sofa', kind: 'lowshelf', x: 5.75, y: 5.2,  w: 1.1, d: 0.42, h: 30, color: '#d9bc96' },
    { id: 'shoes',   name: '鞋柜',     room: 'sofa', kind: 'cabinet', x: 13.15, y: 7.6,  w: 0.7, d: 1.1,  h: 34, color: '#d6b893' },
    { id: 'mat',     name: '门口地垫', room: 'sofa', kind: 'rug',     x: 12.4,  y: 8.95, w: 1.3, d: 0.8,  h: 1,  color: '#bf8d6d' },
    // 2026-11-11 精细版添的几件：客厅中间不再空着（单人沙发 + 脚凳、画云的画架、吉他、一盆散尾葵）
    { id: 'armchair', name: '单人沙发', room: 'sofa', kind: 'armchair', x: 9.55, y: 6.35, w: 0.95, d: 0.95, h: 16, color: '#f0d9b5' },
    { id: 'pouf',    name: '针织脚凳', room: 'sofa', kind: 'pouf',    x: 10.1,  y: 7.5,  w: 0.55, d: 0.55, h: 12, color: '#e9c4b8' },
    { id: 'heasel',  name: '画云的画架', room: 'sofa', kind: 'easel', x: 4.5,   y: 5.5,  w: 0.75, d: 0.6,  h: 58 },
    { id: 'guitar',  name: '一把吉他', room: 'sofa', kind: 'guitar',  x: 8.95,  y: 5.25, w: 0.45, d: 0.4,  h: 36, color: '#d9a55a' },
    { id: 'palm',    name: '一盆散尾葵', room: 'sofa', kind: 'bigplant', x: 8.9, y: 9.2, w: 0.7, d: 0.7, h: 20, color: '#e9dfd0' }
  ],

  // 她可以站/坐的位置（格子坐标，脚底）。
  // f：跟着哪件家具走（家具被挪动后，站位按默认摆放时的相对位置跟过去；家具收起来就退回房间默认位）
  // on：坐/躺在这件家具上，画的时候要压在它前面
  spots: {
    desk:    { room: 'room', x: 4.05, y: 1.75, f: 'stool', on: 'stool' },
    bed:     { room: 'room', x: 1.25, y: 3.75, f: 'bed', on: 'bed' },
    window:  { room: 'room', x: 1.75, y: 1.1 },
    shelf:   { room: 'room', x: 1.15, y: 1.35, f: 'shelf' },
    roomMid: { room: 'room', x: 3.6,  y: 3.6 },
    sink:    { room: 'bath', x: 6.75, y: 1.3, f: 'sink' },
    basin:   { room: 'bath', x: 7.25, y: 3.4, f: 'basin' },
    bathMid: { room: 'bath', x: 7.4,  y: 2.2 },
    counter: { room: 'kitchen', x: 10.6, y: 1.55, f: 'counter' },
    fridge:  { room: 'kitchen', x: 13.2, y: 1.6, f: 'fridge' },
    dining:  { room: 'kitchen', x: 11.0, y: 4.0, f: 'table' },
    rattan:  { room: 'balcony', x: 1.4,  y: 7.0, f: 'rattan', on: 'rattan' },
    rail:    { room: 'balcony', x: 1.0,  y: 8.4 },
    couch:   { room: 'sofa', x: 12.35, y: 6.2, f: 'sofa', on: 'sofa' },
    living:  { room: 'sofa', x: 9.5,  y: 8.0 },
    door:    { room: 'sofa', x: 13.05, y: 9.35 }
  },

  // 活动标题 → 站位 + 姿势（姿势是 assets/workspace-characters/deepseek/ 下的文件名）。先到先得
  activityRules: [
    [/睡觉|午觉|躺|睡/,              'bed',     '38-sleep-cheek'],
    [/打哈欠|困/,                    'bed',     '37-tired-yawn'],
    [/画|云|电脑|写|打字|作业/,       'desk',    '46-sit-stool'],
    [/书架|抽屉|整理|收拾/,           'shelf',   '50-reach-down'],
    [/看书|读|翻/,                   null,      '41-hold-book'],
    [/窗边|发呆/,                    'window',  '47-sit-side'],
    [/碗|洗菜|擦/,                   'counter', '09-clasp'],
    [/做饭|做点吃|煮|炒|烧水/,        'counter', '44-tea-tray'],
    [/吃|茶|咖啡|喝/,                'dining',  '44-tea-tray'],
    [/冰箱/,                        'fridge',  '50-reach-down'],
    [/泡脚/,                        'basin',   '47-sit-side'],
    [/洗漱|刷牙|洗脸|洗头|洗澡|面膜/, 'sink',    '26-stretch'],
    [/晾|收衣服/,                    'rail',    '25-tiptoe'],
    [/藤椅|晒太阳|阳台/,              'rattan',  '47-sit-side'],
    [/刷手机|窝着|沙发|追剧|电视|毯子/, 'couch',   '45-hug-cushion'],
    [/电话|聊天|语音/,               null,      '16-lean-listen'],
    [/想|琢磨|发愁/,                 null,      '13-chin-think'],
    [/伸懒腰|运动|拉伸/,              null,      '26-stretch']
  ],

  // 每个房间没对上规则时的默认站位
  roomDefault: { room: 'roomMid', bath: 'bathMid', kitchen: 'counter', balcony: 'rattan', sofa: 'couch' }
};
