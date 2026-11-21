// 街上每家店的室内（键是 her-world 的 world.json 里地点的 id）。
// 结构和 house-data.js 一样；另外：
//   herSpot / herPose：她来这家店时待的位置和姿势
//   npcs：店里的人。role 'staff' 一直在；role 'friend' 只有 her-world 的朋友名单里有这个人才出现
//   extraSpots：名单里有朋友说常待在这家店、但上面没给他留位置时，放在这些空位上
window.__PLACES = (function () {
  function shop(o) {
    o.walls = o.walls || { y0: [0, o.W], x0: [0, o.H] };
    o.partitions = o.partitions || [];
    o.rooms = o.rooms || [{ id: o.id, name: o.name, x: 0, y: 0, w: o.W, d: o.H, floor: o.floor, tile: o.tile || 'wood', floor2: o.floor2 }];
    o.roomDefault = {}; o.roomDefault[o.id] = o.herSpot;
    o.spots.door = o.spots.door || { room: o.id, x: o.W - 0.6, y: o.H - 0.5 };
    Object.keys(o.spots).forEach(function (k) { o.spots[k].room = o.spots[k].room || o.id; });
    return o;
  }

  return {
    cafe: shop({
      id: 'cafe', name: '小满的咖啡店', W: 8, H: 6, WALL_H: 120,
      floor: '#c99f74', wallColor: '#efe3d3',
      finish: [{ wall: 'x0', from: 0, to: 6, fill: 'url(#brick-x0)' }],
      wainscot: [{ wall: 'y0', from: 0, to: 4.4 }],
      wallItems: [
        { id: 'win', wall: 'y0', a: 0.4, b: 3.4, z1: 40, z2: 104, kind: 'bigwindow', name: '靠窗那一排' },
        { id: 'menu', wall: 'y0', a: 4.7, b: 6.7, z1: 64, z2: 108, kind: 'menuboard', title: '今日', lines: ['拿铁 18', '美式 15', '燕麦拿铁 20', '肉桂卷 16'], name: '菜单' },
        { id: 'clock', wall: 'y0', a: 7.1, b: 7.6, z1: 92, z2: 104, kind: 'clock', name: '挂钟' },
        { id: 'cups', wall: 'x0', a: 0.8, b: 2.8, z1: 66, kind: 'shelfwall', goods: 'jars', rows: 2, name: '一墙的杯子' },
        { id: 'sign', wall: 'x0', a: 3.2, b: 5.6, z1: 88, z2: 106, kind: 'sign', text: '小满的咖啡', bg: '#5b4636', color: '#f6e3a8', border: '#3e2f24', name: '招牌' },
        { id: 'lights', wall: 'x0', a: 3.0, b: 5.8, z1: 72, z2: 80, kind: 'lights', name: '一串小灯' }
      ],
      furniture: [
        { id: 'backbar', name: '后吧台', kind: 'shelfunit', goods: 'jars', x: 4.9, y: 0.12, w: 3.0, d: 0.5, h: 34, color: '#b98f62' },
        { id: 'bar', name: '吧台', kind: 'cafebar', x: 4.6, y: 1.35, w: 3.3, d: 0.8, h: 34, color: '#b98f62' },
        { id: 'p1', name: '吊灯', kind: 'pendant', x: 5.3, y: 1.6, w: 0.3, d: 0.3, h: 92, top: 120, walk: true, color: '#2e7d4f' },
        { id: 'p2', name: '吊灯', kind: 'pendant', x: 6.8, y: 1.6, w: 0.3, d: 0.3, h: 92, top: 120, walk: true, color: '#2e7d4f' },
        { id: 'bs1', name: '高脚凳', kind: 'stool', x: 5.0, y: 2.45, w: 0.45, d: 0.45, h: 20, color: '#3b3f46' },
        { id: 'bs2', name: '高脚凳', kind: 'stool', x: 6.0, y: 2.45, w: 0.45, d: 0.45, h: 20, color: '#3b3f46' },
        { id: 'bs3', name: '高脚凳', kind: 'stool', x: 7.0, y: 2.45, w: 0.45, d: 0.45, h: 20, color: '#3b3f46' },
        { id: 't1', name: '靠窗第一张桌子', kind: 'roundtable', x: 0.6, y: 0.7, w: 0.75, d: 0.75, h: 24, color: '#f3ede2' },
        { id: 'c1', name: '椅子', kind: 'chair', x: 0.75, y: 1.6, w: 0.45, d: 0.45, h: 15, color: '#8a6440', back: 'y1' },
        { id: 't2', name: '靠窗第二张桌子', kind: 'roundtable', x: 2.2, y: 0.7, w: 0.75, d: 0.75, h: 24, color: '#f3ede2' },
        { id: 'c2', name: '她的位子', kind: 'chair', x: 2.35, y: 1.6, w: 0.45, d: 0.45, h: 15, color: '#8a6440', back: 'y1', cushion: '#f2b8c6' },
        { id: 't3', name: '小桌', kind: 'roundtable', x: 1.6, y: 3.3, w: 0.75, d: 0.75, h: 24, color: '#f3ede2' },
        { id: 'c3', name: '椅子', kind: 'chair', x: 0.95, y: 3.45, w: 0.45, d: 0.45, h: 15, color: '#8a6440', back: 'x0' },
        { id: 'c4', name: '椅子', kind: 'chair', x: 2.55, y: 3.45, w: 0.45, d: 0.45, h: 15, color: '#8a6440', back: 'x1' },
        { id: 'rug', name: '地毯', kind: 'rug', x: 0.7, y: 2.9, w: 2.6, d: 1.6, h: 1, color: '#d9a98a' },
        { id: 'plant', name: '一盆龟背竹', kind: 'bigplant', x: 0.2, y: 5.0, w: 0.65, d: 0.65, h: 18, color: '#e9dfd0' },
        { id: 'plant2', name: '一盆琴叶榕', kind: 'bigplant', x: 3.7, y: 0.25, w: 0.6, d: 0.6, h: 16, color: '#f3ede2' }
      ],
      spots: { seat: { x: 2.58, y: 1.85, f: 'c2', on: 'c2' }, bar: { x: 6.2, y: 3.2 } },
      herSpot: 'seat', herPose: '47-sit-side',
      npcs: [{ who: '小满', role: 'friend', x: 6.1, y: 0.95, staff: true }],
      extraSpots: [[3.6, 3.4], [6.8, 3.4]]
    }),

    bookstore: shop({
      id: 'bookstore', name: '旧书店', W: 8, H: 6, WALL_H: 124,
      floor: '#94704c', wallColor: '#e8dcc8',
      wallItems: [
        { id: 'sign', wall: 'y0', a: 6.0, b: 7.8, z1: 96, z2: 114, kind: 'sign', text: '旧书店', bg: '#3e6b4a', color: '#f6e3a8', border: '#2c4d35', name: '招牌' },
        { id: 'clock', wall: 'y0', a: 6.6, b: 7.1, z1: 70, z2: 82, kind: 'clock', name: '挂钟' },
        { id: 'board', wall: 'y0', a: 6.0, b: 7.8, z1: 40, z2: 62, kind: 'noticeboard', name: '收书启事' }
      ],
      furniture: [
        { id: 's1', name: '书架', kind: 'shelfunit', goods: 'books', x: 0.8, y: 0.12, w: 2.5, d: 0.5, h: 104, color: '#7a5c40' },
        { id: 's2', name: '书架', kind: 'shelfunit', goods: 'books', x: 3.4, y: 0.12, w: 2.4, d: 0.5, h: 104, color: '#7a5c40' },
        { id: 's3', name: '书架', kind: 'shelfunit', goods: 'books', x: 0.12, y: 0.7, w: 0.5, d: 2.4, h: 104, color: '#7a5c40', rot: 1 },
        { id: 's4', name: '书架', kind: 'shelfunit', goods: 'books', x: 0.12, y: 3.3, w: 0.5, d: 2.4, h: 104, color: '#7a5c40', rot: 1 },
        { id: 'mid', name: '中间的书架', kind: 'shelfunit', goods: 'books', both: true, x: 2.3, y: 2.6, w: 2.6, d: 0.6, h: 66, color: '#8a6440' },
        { id: 'pile1', name: '书堆得比人高', kind: 'bookpile', x: 1.1, y: 4.3, w: 0.8, d: 0.8, h: 60, piles: [[0.05, 0.05, 15], [0.42, 0.1, 9], [0.15, 0.45, 6]] },
        { id: 'artpile', name: '画册那一格', kind: 'bookpile', x: 5.5, y: 3.4, w: 0.6, d: 0.5, h: 24, piles: [[0.05, 0.05, 6]] },
        { id: 'cat', name: '老周的橘猫', kind: 'cat', x: 5.5, y: 3.4, w: 0.5, d: 0.4, h: 1, z: 25, walk: true },
        { id: 'desk', name: '收银台', kind: 'cashier', props: 'books', x: 6.0, y: 1.3, w: 1.8, d: 0.7, h: 30, color: '#8a6440' },
        { id: 'lamp', name: '落地灯', kind: 'lamp', x: 7.3, y: 4.4, w: 0.4, d: 0.4, h: 76, color: '#f1e3c2' },
        { id: 'rug', name: '旧地毯', kind: 'rug', x: 2.2, y: 3.6, w: 3.0, d: 1.6, h: 1, color: '#a85a4a' },
        { id: 'stool', name: '小板凳', kind: 'stool', x: 5.4, y: 4.4, w: 0.5, d: 0.5, h: 14, color: '#b98f62' }
      ],
      spots: { browse: { x: 2.1, y: 1.4 }, mid: { x: 3.8, y: 3.7 } },
      herSpot: 'browse', herPose: '41-hold-book',
      npcs: [
        { who: '老周', role: 'friend', x: 6.9, y: 0.75, staff: true },
        { who: '阿岚', role: 'friend', x: 5.35, y: 2.2 }
      ],
      extraSpots: [[3.0, 4.6], [6.6, 4.6]]
    }),

    store: shop({
      id: 'store', name: '楼下便利店', W: 8, H: 6, WALL_H: 116,
      floor: '#eef0f0', floor2: '#dfe4e4', tile: 'check', wallColor: '#f7f7f5', skirting: '#c9d3d6',
      wallItems: [
        { id: 'sign', wall: 'y0', a: 4.3, b: 7.8, z1: 92, z2: 110, kind: 'sign', text: '24h 便利店', bg: '#4f9a5a', color: '#ffffff', border: '#3b7a46', name: '招牌' },
        { id: 'board', wall: 'y0', a: 4.6, b: 6.2, z1: 50, z2: 78, kind: 'noticeboard', name: '新品海报' }
      ],
      furniture: [
        { id: 'cool1', name: '冷柜', kind: 'cooler', x: 0.8, y: 0.12, w: 1.2, d: 0.6, h: 88 },
        { id: 'cool2', name: '冷柜', kind: 'cooler', x: 2.05, y: 0.12, w: 1.2, d: 0.6, h: 88 },
        { id: 'cool3', name: '冰可乐那一格', kind: 'cooler', x: 3.3, y: 0.12, w: 0.9, d: 0.6, h: 88 },
        { id: 'wall1', name: '货架', kind: 'shelfunit', goods: 'snacks', x: 0.12, y: 0.9, w: 0.5, d: 3.4, h: 72, rot: 1, color: '#e6e8ea' },
        { id: 'aisle1', name: '零食货架', kind: 'shelfunit', goods: 'snacks', both: true, label: '零食', x: 1.3, y: 1.9, w: 3.0, d: 0.6, h: 50, color: '#e6e8ea' },
        { id: 'aisle2', name: '面包货架', kind: 'shelfunit', goods: 'bread', both: true, label: '面包', x: 1.3, y: 3.5, w: 3.0, d: 0.6, h: 50, color: '#e6e8ea' },
        { id: 'cash', name: '收银台和关东煮', kind: 'cashier', props: 'oden', x: 5.2, y: 2.2, w: 2.4, d: 0.75, h: 30, color: '#e6e8ea' },
        { id: 'mat', name: '门口地垫', kind: 'rug', x: 6.4, y: 4.9, w: 1.3, d: 0.8, h: 1, color: '#6b7178' }
      ],
      spots: { aisle: { x: 2.7, y: 3.05 }, cooler: { x: 2.6, y: 1.15 } },
      herSpot: 'aisle', herPose: '50-reach-down',
      npcs: [{ who: '夜班店员', role: 'staff', x: 6.4, y: 1.45, look: { hair: '#2b2b33', style: 'short', top: '#4f9a5a', bottom: '#3b3f46', apron: '#ffffff' } }],
      extraSpots: [[4.8, 4.2]]
    }),

    station: shop({
      id: 'station', name: '快递驿站', W: 7, H: 5, WALL_H: 112,
      floor: '#d8d8d2', tile: 'tile', wallColor: '#f1efe8', skirting: '#c9c3b6',
      wallItems: [
        { id: 'sign', wall: 'y0', a: 4.6, b: 6.8, z1: 90, z2: 108, kind: 'sign', text: '快递驿站', bg: '#2f7fd0', color: '#ffffff', border: '#1f5fa0', name: '招牌' },
        { id: 'lockers', wall: 'x0', a: 2.8, b: 4.8, z1: 6, z2: 92, kind: 'lockers', name: '快递柜' },
        { id: 'board', wall: 'y0', a: 4.7, b: 6.0, z1: 46, z2: 74, kind: 'noticeboard', name: '取件须知' }
      ],
      furniture: [
        { id: 'r1', name: '货架', kind: 'shelfunit', goods: 'parcels', x: 0.8, y: 0.12, w: 1.9, d: 0.6, h: 92, color: '#9aa2a8' },
        { id: 'r2', name: '货架', kind: 'shelfunit', goods: 'parcels', x: 2.8, y: 0.12, w: 1.6, d: 0.6, h: 92, color: '#9aa2a8' },
        { id: 'r3', name: '货架', kind: 'shelfunit', goods: 'parcels', x: 0.12, y: 0.8, w: 0.6, d: 1.9, h: 92, rot: 1, color: '#9aa2a8' },
        { id: 'r4', name: '中间的货架', kind: 'shelfunit', goods: 'parcels', both: true, x: 1.3, y: 2.1, w: 2.4, d: 0.6, h: 62, color: '#9aa2a8' },
        { id: 'cash', name: '扫码台', kind: 'cashier', props: 'scanner', x: 4.7, y: 1.2, w: 1.9, d: 0.7, h: 30, color: '#d6d9db' },
        { id: 'pile', name: '一堆没上架的快递', kind: 'crate', goods: 'parcel', x: 4.2, y: 3.2, w: 0.7, d: 0.6, h: 22 }
      ],
      spots: { queue: { x: 3.4, y: 3.7 } },
      herSpot: 'queue', herPose: '13-chin-think',
      npcs: [{ who: '驿站小哥', role: 'staff', x: 5.6, y: 0.65, look: { hair: '#3b2a20', style: 'short', top: '#2f7fd0', bottom: '#3b3f46' } }],
      extraSpots: [[2.2, 4.0]]
    }),

    milktea: shop({
      id: 'milktea', name: '奶茶店', W: 6, H: 5, WALL_H: 112,
      floor: '#f6e9ea', floor2: '#efd9dc', tile: 'check', wallColor: '#fbeef0', skirting: '#e6c9cd',
      wallItems: [
        { id: 'menu', wall: 'y0', a: 1.4, b: 3.7, z1: 62, z2: 104, kind: 'menuboard', title: '今日推荐', lines: ['招牌奶茶 12', '三分糖去冰', '杨枝甘露 16', '集章 8/10'], name: '菜单' },
        { id: 'sign', wall: 'x0', a: 1.2, b: 4.2, z1: 88, z2: 106, kind: 'sign', text: '一杯奶茶', bg: '#f2b8c6', color: '#ffffff', border: '#e57a8a', name: '招牌' },
        { id: 'lights', wall: 'x0', a: 0.8, b: 4.6, z1: 70, z2: 78, kind: 'lights', name: '一串小灯' }
      ],
      furniture: [
        { id: 'back', name: '后柜', kind: 'shelfunit', goods: 'jars', x: 1.2, y: 0.12, w: 3.8, d: 0.45, h: 34, color: '#f2e6d6' },
        { id: 'bar', name: '点单台', kind: 'teabar', x: 1.4, y: 1.15, w: 3.4, d: 0.8, h: 34 },
        { id: 'bench', name: '长凳', kind: 'bench', x: 0.25, y: 2.4, w: 0.5, d: 1.8, h: 16, rot: 1, color: '#e6c9a8' },
        { id: 'tbl', name: '小圆桌', kind: 'roundtable', x: 1.0, y: 2.9, w: 0.6, d: 0.6, h: 22, color: '#ffffff' },
        { id: 'plant', name: '一盆小花', kind: 'flowers', x: 5.2, y: 0.3, w: 0.5, d: 0.5, h: 12, color: '#f2c9c0' }
      ],
      spots: { counter: { x: 2.8, y: 2.5 }, seat: { x: 0.5, y: 3.3, f: 'bench', on: 'bench' } },
      herSpot: 'counter', herPose: '44-tea-tray',
      npcs: [
        { who: '奶茶店店员', role: 'staff', x: 3.0, y: 0.8, look: { hair: '#7a4a2a', style: 'pony', top: '#f2b8c6', bottom: '#ffffff', apron: '#ffffff' } },
        { who: '阿灿', role: 'friend', x: 4.0, y: 2.7 }
      ],
      extraSpots: [[2.2, 3.8]]
    }),

    noodle: shop({
      id: 'noodle', name: '常去的那家面馆', W: 7, H: 5, WALL_H: 112,
      floor: '#cdb89a', tile: 'tile', wallColor: '#f3ead9',
      finish: [{ wall: 'y0', from: 0, to: 7, z1: 0, z2: 46, fill: 'url(#subway)' }],
      trims: [{ wall: 'y0', from: 0, to: 7, z: 46, color: '#c0504d' }],
      wallItems: [
        { id: 'menu', wall: 'y0', a: 4.5, b: 6.8, z1: 58, z2: 102, kind: 'menuboard', title: '面', lines: ['牛肉面 22', '番茄鸡蛋面 16', '加蛋 +2', '小菜 6'], name: '菜单' },
        { id: 'sign', wall: 'x0', a: 1.0, b: 4.0, z1: 88, z2: 106, kind: 'sign', text: '老地方面馆', bg: '#c0504d', color: '#ffffff', border: '#8f3a37', name: '招牌' },
        { id: 'rack', wall: 'y0', a: 0.4, b: 4.0, z1: 66, kind: 'shelfwall', goods: 'jars', rows: 1, name: '调料架' }
      ],
      furniture: [
        { id: 'bar', name: '煮面的灶台', kind: 'noodlebar', x: 0.4, y: 0.9, w: 3.6, d: 0.8, h: 34 },
        { id: 't1', name: '桌子', kind: 'table', x: 0.9, y: 2.7, w: 1.3, d: 0.8, h: 24, color: '#a8744a' },
        { id: 'ns1', name: '凳子', kind: 'stool', x: 1.05, y: 3.6, w: 0.45, d: 0.45, h: 15, color: '#c0504d' },
        { id: 'ns2', name: '凳子', kind: 'stool', x: 1.65, y: 3.6, w: 0.45, d: 0.45, h: 15, color: '#c0504d' },
        { id: 't2', name: '桌子', kind: 'table', x: 3.2, y: 2.7, w: 1.3, d: 0.8, h: 24, color: '#a8744a' },
        { id: 'ns3', name: '凳子', kind: 'stool', x: 3.35, y: 3.6, w: 0.45, d: 0.45, h: 15, color: '#c0504d' },
        { id: 'ns4', name: '凳子', kind: 'stool', x: 3.95, y: 3.6, w: 0.45, d: 0.45, h: 15, color: '#c0504d' },
        { id: 't3', name: '靠墙的桌子', kind: 'table', x: 5.3, y: 1.1, w: 1.2, d: 0.8, h: 24, color: '#a8744a' },
        { id: 'ns5', name: '凳子', kind: 'stool', x: 5.6, y: 2.05, w: 0.45, d: 0.45, h: 15, color: '#c0504d' },
        { id: 'l1', name: '红灯笼', kind: 'pendant', x: 1.4, y: 3.0, w: 0.3, d: 0.3, h: 88, top: 112, walk: true, color: '#c0504d' },
        { id: 'l2', name: '红灯笼', kind: 'pendant', x: 3.7, y: 3.0, w: 0.3, d: 0.3, h: 88, top: 112, walk: true, color: '#c0504d' }
      ],
      spots: { seat: { x: 1.27, y: 3.82, f: 'ns1', on: 'ns1' } },
      herSpot: 'seat', herPose: '46-sit-stool',
      npcs: [{ who: '老板娘', role: 'staff', x: 2.2, y: 0.5, look: { hair: '#2b2b33', style: 'bun', top: '#f3ead9', bottom: '#5b4636', apron: '#c0504d' } }],
      extraSpots: [[2.9, 4.4], [5.9, 3.4]]
    }),

    artshop: shop({
      id: 'artshop', name: '美术用品店', W: 7, H: 5, WALL_H: 116,
      floor: '#d9c4a5', wallColor: '#f7f3ec',
      wallItems: [
        { id: 'sign', wall: 'y0', a: 4.9, b: 6.8, z1: 92, z2: 110, kind: 'sign', text: '美术用品', bg: '#4f81bd', color: '#ffffff', border: '#3a659a', name: '招牌' },
        { id: 'art', wall: 'x0', a: 3.3, b: 4.6, z1: 52, z2: 88, kind: 'painting', name: '墙上挂的样画' },
        { id: 'frames', wall: 'y0', a: 5.0, b: 6.4, z1: 54, z2: 84, kind: 'frames', name: '小画框' }
      ],
      furniture: [
        { id: 'p1', name: '颜料架', kind: 'shelfunit', goods: 'paint', x: 0.8, y: 0.12, w: 2.0, d: 0.5, h: 84, color: '#e6e0d4' },
        { id: 'p2', name: '颜料架', kind: 'shelfunit', goods: 'paint', x: 2.9, y: 0.12, w: 1.8, d: 0.5, h: 84, color: '#e6e0d4' },
        { id: 'p3', name: '画笔架', kind: 'shelfunit', goods: 'paint', x: 0.12, y: 0.75, w: 0.5, d: 2.2, h: 84, rot: 1, color: '#e6e0d4' },
        { id: 'rolls', name: '一桶画纸', kind: 'paperrolls', x: 0.3, y: 3.6, w: 0.55, d: 0.55, h: 8 },
        { id: 'e1', name: '画架', kind: 'easel', x: 2.2, y: 2.8, w: 0.7, d: 0.4, h: 72, walk: false },
        { id: 'e2', name: '画架', kind: 'easel', x: 3.3, y: 3.1, w: 0.7, d: 0.4, h: 66 },
        { id: 'cash', name: '收银台（试笔样册）', kind: 'cashier', props: 'sample', x: 4.6, y: 1.25, w: 1.9, d: 0.7, h: 30, color: '#e6e0d4' },
        { id: 'plant', name: '一盆琴叶榕', kind: 'bigplant', x: 6.2, y: 3.8, w: 0.6, d: 0.6, h: 16, color: '#f3ede2' }
      ],
      spots: { counter: { x: 5.0, y: 2.35 } },
      herSpot: 'counter', herPose: '42-read-note',
      npcs: [
        { who: '店员', role: 'staff', x: 5.6, y: 0.75, look: { hair: '#5b4636', style: 'bun', top: '#ffffff', bottom: '#4f81bd', apron: '#4f81bd' } },
        { who: '陈屿', role: 'friend', x: 2.9, y: 2.2 }
      ],
      extraSpots: [[1.8, 4.2]]
    }),

    market: shop({
      id: 'market', name: '菜市场', W: 10, H: 7, WALL_H: 120,
      floor: '#c9c6bd', tile: 'tile', wallColor: '#e9e6df', skirting: '#b9b4aa',
      finish: [{ wall: 'y0', from: 0, to: 10, z1: 0, z2: 40, fill: 'url(#bath-tile)' }, { wall: 'x0', from: 0, to: 7, z1: 0, z2: 40, fill: 'url(#bath-tile)' }],
      wallItems: [
        { id: 'sign', wall: 'x0', a: 2.0, b: 5.2, z1: 92, z2: 112, kind: 'sign', text: '菜市场', bg: '#e94b3c', color: '#ffffff', border: '#b83a2e', size: 13, name: '招牌' },
        { id: 'board', wall: 'y0', a: 4.6, b: 6.4, z1: 70, z2: 96, kind: 'noticeboard', name: '今日菜价' }
      ],
      furniture: [
        { id: 'veg', name: '青菜摊', kind: 'stall', goods: 'veg', awning: '#5aa05a', sign: '青菜', x: 0.4, y: 0.4, w: 2.2, d: 0.9, h: 26 },
        { id: 'fruit', name: '水果摊', kind: 'stall', goods: 'fruit', awning: '#e94b3c', sign: '水果', x: 3.0, y: 0.4, w: 2.2, d: 0.9, h: 26 },
        { id: 'tofu', name: '豆腐摊', kind: 'stall', goods: 'tofu', awning: '#f6c344', sign: '豆腐', x: 5.6, y: 0.4, w: 1.8, d: 0.9, h: 26 },
        { id: 'tank', name: '鱼缸', kind: 'fishtank', x: 7.8, y: 0.2, w: 1.9, d: 0.7, h: 46 },
        { id: 'fish', name: '鱼摊', kind: 'stall', goods: 'fish', sign: '活鱼', x: 7.7, y: 1.2, w: 2.1, d: 0.8, h: 26 },
        { id: 'veg2', name: '土豆番茄', kind: 'stall', goods: 'veg', sign: '土豆 番茄', x: 1.0, y: 3.4, w: 2.4, d: 0.9, h: 26 },
        { id: 'meat', name: '肉摊', kind: 'stall', goods: 'meat', sign: '鲜肉', x: 4.2, y: 3.4, w: 2.2, d: 0.9, h: 26 },
        { id: 'cr1', name: '一筐白菜', kind: 'crate', goods: 'cabbage', x: 7.0, y: 3.6, w: 0.6, d: 0.5, h: 14 },
        { id: 'cr2', name: '一筐橘子', kind: 'crate', goods: 'fruit', x: 7.7, y: 3.6, w: 0.6, d: 0.5, h: 14 },
        { id: 'cr3', name: '一筐青菜', kind: 'crate', goods: 'veg', x: 7.3, y: 4.2, w: 0.6, d: 0.5, h: 14 },
        { id: 'l1', name: '吊灯', kind: 'pendant', x: 2.0, y: 2.5, w: 0.3, d: 0.3, h: 96, top: 120, walk: true, color: '#e9e6df' },
        { id: 'l2', name: '吊灯', kind: 'pendant', x: 5.2, y: 2.5, w: 0.3, d: 0.3, h: 96, top: 120, walk: true, color: '#e9e6df' },
        { id: 'l3', name: '吊灯', kind: 'pendant', x: 8.2, y: 2.8, w: 0.3, d: 0.3, h: 96, top: 120, walk: true, color: '#e9e6df' }
      ],
      spots: { shop: { x: 1.9, y: 2.3 } },
      herSpot: 'shop', herPose: '50-reach-down',
      npcs: [
        { who: '卖菜的阿姨', role: 'staff', x: 0.9, y: 1.7, look: { hair: '#4a3a30', style: 'bun', top: '#e9b46a', bottom: '#5b4636', apron: '#4f9a5a' } },
        { who: '鱼摊老板', role: 'staff', x: 8.9, y: 2.4, look: { hair: '#2b2b33', style: 'short', top: '#6b7f9e', bottom: '#3b3f46', apron: '#2f7fd0' } },
        { who: '肉摊大叔', role: 'staff', x: 5.0, y: 4.65, look: { hair: '#2b2b33', style: 'bald', top: '#ffffff', bottom: '#3b3f46', apron: '#e79a9a' } }
      ],
      extraSpots: [[3.4, 5.6], [8.4, 5.4]]
    }),

    library: shop({
      id: 'library', name: '区图书馆', W: 10, H: 7, WALL_H: 140,
      floor: '#c9a882', wallColor: '#efe8dc',
      wainscot: [{ wall: 'y0', from: 5.2, to: 10 }],
      wallItems: [
        { id: 'win', wall: 'y0', a: 5.6, b: 9.6, z1: 44, z2: 128, kind: 'bigwindow', name: '四楼靠窗的位置' },
        { id: 'sign', wall: 'y0', a: 0.8, b: 4.6, z1: 116, z2: 132, kind: 'sign', text: '区图书馆 · 四楼阅览室', size: 9, bg: '#3e5a7a', color: '#ffffff', border: '#2a4058', name: '牌子' },
        { id: 'clock', wall: 'y0', a: 4.8, b: 5.3, z1: 112, z2: 124, kind: 'clock', name: '挂钟' }
      ],
      furniture: [
        { id: 's1', name: '书架', kind: 'shelfunit', goods: 'books', x: 0.8, y: 0.12, w: 2.0, d: 0.5, h: 110, color: '#8a6440' },
        { id: 's2', name: '书架', kind: 'shelfunit', goods: 'books', x: 2.9, y: 0.12, w: 2.0, d: 0.5, h: 110, color: '#8a6440' },
        { id: 's3', name: '书架', kind: 'shelfunit', goods: 'books', x: 0.12, y: 0.8, w: 0.5, d: 2.6, h: 110, rot: 1, color: '#8a6440' },
        { id: 's4', name: '书架', kind: 'shelfunit', goods: 'books', x: 0.12, y: 3.6, w: 0.5, d: 2.6, h: 110, rot: 1, color: '#8a6440' },
        { id: 'lt1', name: '靠窗的长桌', kind: 'longtable', x: 5.8, y: 1.0, w: 3.6, d: 0.9, h: 26 },
        { id: 'lc1', name: '她常坐的位子', kind: 'chair', x: 6.0, y: 2.0, w: 0.45, d: 0.45, h: 15, color: '#6b5442', back: 'y1', cushion: '#2e7d4f' },
        { id: 'lc2', name: '椅子', kind: 'chair', x: 6.9, y: 2.0, w: 0.45, d: 0.45, h: 15, color: '#6b5442', back: 'y1', cushion: '#2e7d4f' },
        { id: 'lc3', name: '椅子', kind: 'chair', x: 7.8, y: 2.0, w: 0.45, d: 0.45, h: 15, color: '#6b5442', back: 'y1', cushion: '#2e7d4f' },
        { id: 'lc4', name: '椅子', kind: 'chair', x: 8.7, y: 2.0, w: 0.45, d: 0.45, h: 15, color: '#6b5442', back: 'y1', cushion: '#2e7d4f' },
        { id: 'lt2', name: '长桌', kind: 'longtable', x: 2.4, y: 3.6, w: 3.6, d: 0.9, h: 26 },
        { id: 'lc5', name: '椅子', kind: 'chair', x: 2.6, y: 4.6, w: 0.45, d: 0.45, h: 15, color: '#6b5442', back: 'y1', cushion: '#2e7d4f' },
        { id: 'lc6', name: '椅子', kind: 'chair', x: 3.5, y: 4.6, w: 0.45, d: 0.45, h: 15, color: '#6b5442', back: 'y1', cushion: '#2e7d4f' },
        { id: 'lc7', name: '椅子', kind: 'chair', x: 4.4, y: 4.6, w: 0.45, d: 0.45, h: 15, color: '#6b5442', back: 'y1', cushion: '#2e7d4f' },
        { id: 'desk', name: '借还台', kind: 'cashier', props: 'books', x: 7.4, y: 4.6, w: 2.1, d: 0.8, h: 30, color: '#b58b5e' },
        { id: 'plant', name: '一盆琴叶榕', kind: 'bigplant', x: 5.15, y: 0.2, w: 0.55, d: 0.55, h: 16, color: '#f3ede2' },
        { id: 'plant2', name: '一盆龟背竹', kind: 'bigplant', x: 9.3, y: 3.2, w: 0.6, d: 0.6, h: 18, color: '#f3ede2' }
      ],
      spots: { seat: { x: 6.22, y: 2.25, f: 'lc1', on: 'lc1' } },
      herSpot: 'seat', herPose: '41-hold-book',
      npcs: [
        { who: '图书管理员', role: 'staff', x: 8.4, y: 4.15, look: { hair: '#5b4636', style: 'bun', top: '#e6e0d4', bottom: '#4a4f55', glasses: true } },
        { who: '看书的人', role: 'staff', x: 3.95, y: 3.2, look: { hair: '#2b2b33', style: 'short', top: '#8064a2', bottom: '#3b3f46' } }
      ],
      extraSpots: [[7.25, 2.3], [3.05, 5.0]]
    }),

    // ── 往东的新街 ──
    bakery: shop({
      id: 'bakery', name: '街角面包房', W: 7, H: 5, WALL_H: 112,
      floor: '#d8b98f', wallColor: '#f6ead8',
      finish: [{ wall: 'y0', from: 0, to: 7, z1: 0, z2: 40, fill: 'url(#subway)' }],
      trims: [{ wall: 'y0', from: 0, to: 7, z: 40, color: '#a0643a' }],
      wallItems: [
        { id: 'menu', wall: 'y0', a: 4.6, b: 6.7, z1: 56, z2: 100, kind: 'menuboard', title: '今日出炉', lines: ['可颂 8', '肉松小贝 6', '菠萝包 5', '吐司 12'], name: '今日出炉' },
        { id: 'sign', wall: 'x0', a: 1.0, b: 4.0, z1: 88, z2: 106, kind: 'sign', text: '街角面包房', bg: '#a0643a', color: '#fff6d8', border: '#7a4a2a', name: '招牌' },
        { id: 'lights', wall: 'x0', a: 0.8, b: 4.4, z1: 70, z2: 78, kind: 'lights', name: '一串小灯' },
        { id: 'clock', wall: 'y0', a: 3.9, b: 4.4, z1: 84, z2: 96, kind: 'clock', name: '挂钟' }
      ],
      furniture: [
        { id: 's1', name: '面包架', kind: 'shelfunit', goods: 'bread', x: 0.8, y: 0.12, w: 1.6, d: 0.5, h: 84, color: '#b98f62' },
        { id: 's2', name: '面包架', kind: 'shelfunit', goods: 'bread', x: 2.5, y: 0.12, w: 1.4, d: 0.5, h: 84, color: '#b98f62' },
        { id: 's3', name: '吐司架', kind: 'shelfunit', goods: 'bread', x: 0.12, y: 0.8, w: 0.5, d: 2.0, h: 84, rot: 1, color: '#b98f62' },
        { id: 'island', name: '刚出炉的那一台', kind: 'shelfunit', goods: 'bread', both: true, label: '刚出炉', x: 1.4, y: 2.2, w: 2.4, d: 0.7, h: 36, color: '#c9a274' },
        { id: 'case', name: '蛋糕柜', kind: 'cakecase', x: 4.6, y: 1.25, w: 2.2, d: 0.75, h: 30 },
        { id: 'cash', name: '收银台', kind: 'cashier', props: 'tea', x: 4.9, y: 3.0, w: 1.7, d: 0.7, h: 30, color: '#c9a274' },
        { id: 't1', name: '靠窗的小桌', kind: 'roundtable', x: 0.6, y: 3.7, w: 0.65, d: 0.65, h: 22, color: '#ffffff' },
        { id: 'c1', name: '椅子', kind: 'chair', x: 1.45, y: 3.8, w: 0.42, d: 0.42, h: 14, color: '#a0643a', back: 'x1' },
        { id: 'p1', name: '吊灯', kind: 'pendant', x: 2.5, y: 2.4, w: 0.3, d: 0.3, h: 90, top: 112, walk: true, color: '#c98242' },
        { id: 'p2', name: '吊灯', kind: 'pendant', x: 5.6, y: 1.5, w: 0.3, d: 0.3, h: 90, top: 112, walk: true, color: '#c98242' }
      ],
      spots: { browse: { x: 2.6, y: 3.45 } },
      herSpot: 'browse', herPose: '44-tea-tray',
      npcs: [{ who: '面包师傅', role: 'staff', x: 5.6, y: 0.75, look: { hair: '#3b2a20', style: 'short', top: '#ffffff', bottom: '#5b4636', apron: '#a0643a' } }],
      extraSpots: [[3.8, 4.3]]
    }),

    florist: shop({
      id: 'florist', name: '花店', W: 6, H: 5, WALL_H: 112,
      floor: '#e3ddd2', tile: 'tile', wallColor: '#eef4ec', skirting: '#c9d6c6',
      wainscot: [{ wall: 'x0', from: 0, to: 5 }],
      wallItems: [
        { id: 'sign', wall: 'y0', a: 3.6, b: 5.7, z1: 90, z2: 108, kind: 'sign', text: '花店', bg: '#4f8a5a', color: '#ffffff', border: '#3b6b45', name: '招牌' },
        { id: 'frames', wall: 'x0', a: 1.0, b: 2.0, z1: 60, z2: 88, kind: 'frames', name: '押花小画框' },
        { id: 'board', wall: 'y0', a: 3.8, b: 5.4, z1: 48, z2: 76, kind: 'noticeboard', name: '花语小卡' },
        { id: 'lights', wall: 'x0', a: 2.4, b: 4.6, z1: 74, z2: 82, kind: 'lights', name: '一串小灯' }
      ],
      furniture: [
        { id: 'b1', name: '一排鲜切花', kind: 'flowerbuckets', x: 0.5, y: 0.15, w: 2.8, d: 0.8, h: 16 },
        { id: 'b2', name: '玫瑰和满天星', kind: 'flowerbuckets', x: 0.15, y: 1.4, w: 0.8, d: 2.4, h: 16, rot: 1 },
        { id: 'pots', name: '多肉和小盆栽', kind: 'shelfunit', goods: 'flowers', x: 3.5, y: 0.12, w: 1.0, d: 0.45, h: 70, color: '#e6e0d4' },
        { id: 'tbl', name: '包花的桌子', kind: 'table', x: 2.2, y: 2.4, w: 1.6, d: 0.8, h: 24, color: '#b98f62' },
        { id: 'f1', name: '一盆小雏菊', kind: 'flowers', x: 1.3, y: 4.2, w: 0.45, d: 0.45, h: 12, color: '#c9805a' },
        { id: 'plant1', name: '一盆龟背竹', kind: 'bigplant', x: 5.2, y: 3.9, w: 0.6, d: 0.6, h: 18, color: '#f3ede2' },
        { id: 'plant2', name: '一盆橄榄树', kind: 'bigplant', x: 4.8, y: 0.2, w: 0.55, d: 0.55, h: 16, color: '#e9dfd0' },
        { id: 'cash', name: '收银台', kind: 'cashier', props: 'sample', x: 4.2, y: 1.5, w: 1.5, d: 0.65, h: 30, color: '#e6e0d4' }
      ],
      spots: { pick: { x: 1.8, y: 1.6 } },
      herSpot: 'pick', herPose: '09-clasp',
      npcs: [{ who: '花店店主', role: 'staff', x: 3.0, y: 3.4, look: { hair: '#5b4636', style: 'long', top: '#f6e3a8', bottom: '#4f8a5a', apron: '#4f8a5a' } }],
      extraSpots: [[4.6, 3.2]]
    }),

    pharmacy: shop({
      id: 'pharmacy', name: '大药房', W: 7, H: 5, WALL_H: 112,
      floor: '#eef1f0', floor2: '#dfe6e3', tile: 'check', wallColor: '#f4f8f7', skirting: '#c6d8d0',
      wallItems: [
        { id: 'sign', wall: 'y0', a: 4.4, b: 6.8, z1: 92, z2: 110, kind: 'sign', text: '+ 大药房', bg: '#2e9a6a', color: '#ffffff', border: '#22764f', name: '招牌' },
        { id: 'board', wall: 'y0', a: 4.6, b: 6.4, z1: 50, z2: 80, kind: 'noticeboard', name: '用药小贴士' },
        { id: 'clock', wall: 'x0', a: 2.2, b: 2.7, z1: 90, z2: 102, kind: 'clock', name: '挂钟' }
      ],
      furniture: [
        { id: 's1', name: '感冒药那一格', kind: 'shelfunit', goods: 'meds', x: 0.8, y: 0.12, w: 1.8, d: 0.5, h: 92, color: '#e6ece9' },
        { id: 's2', name: '药架', kind: 'shelfunit', goods: 'meds', x: 2.7, y: 0.12, w: 1.6, d: 0.5, h: 92, color: '#e6ece9' },
        { id: 's3', name: '药架', kind: 'shelfunit', goods: 'meds', x: 0.12, y: 0.8, w: 0.5, d: 2.6, h: 92, rot: 1, color: '#e6ece9' },
        { id: 'island', name: '创可贴和口罩', kind: 'shelfunit', goods: 'meds', both: true, label: '常用', x: 1.4, y: 2.3, w: 2.4, d: 0.6, h: 46, color: '#e6ece9' },
        { id: 'cash', name: '问药的柜台', kind: 'cashier', props: 'scanner', x: 4.6, y: 1.3, w: 2.0, d: 0.7, h: 30, color: '#e6ece9' },
        { id: 'bench', name: '等候的长凳', kind: 'bench', x: 4.4, y: 4.2, w: 1.6, d: 0.45, h: 16, color: '#9cc7de' },
        { id: 'plant', name: '一盆绿萝', kind: 'bigplant', x: 6.3, y: 3.2, w: 0.55, d: 0.55, h: 16, color: '#f3ede2' }
      ],
      spots: { counter: { x: 5.2, y: 2.6 } },
      herSpot: 'counter', herPose: '13-chin-think',
      npcs: [{ who: '药师', role: 'staff', x: 5.6, y: 0.75, look: { hair: '#2b2b33', style: 'bun', top: '#ffffff', bottom: '#4a4f55', glasses: true } }],
      extraSpots: [[2.4, 4.0]]
    }),

    salon: shop({
      id: 'salon', name: '理发店', W: 7, H: 5, WALL_H: 112,
      floor: '#ececec', floor2: '#3b3f46', tile: 'check', wallColor: '#f2eef7', skirting: '#cfc6de',
      wallItems: [
        { id: 'mirrors', wall: 'y0', a: 0.5, b: 4.5, z1: 44, z2: 96, kind: 'mirrorrow', n: 2, name: '一排镜子' },
        { id: 'sign', wall: 'x0', a: 1.0, b: 4.0, z1: 88, z2: 106, kind: 'sign', text: '理发 · 洗剪吹', bg: '#6b5b95', color: '#ffffff', border: '#4f4372', name: '招牌' },
        { id: 'poster', wall: 'x0', a: 1.6, b: 3.2, z1: 44, z2: 76, kind: 'frames', name: '发型海报' }
      ],
      furniture: [
        { id: 'ch1', name: '靠窗的那把椅子', kind: 'salonchair', x: 1.1, y: 0.9, w: 0.6, d: 0.6, h: 37, color: '#3b3f46' },
        { id: 'ch2', name: '理发椅', kind: 'salonchair', x: 3.1, y: 0.9, w: 0.6, d: 0.6, h: 37, color: '#3b3f46' },
        { id: 'tool', name: '工具推车', kind: 'shelfunit', goods: 'bottles', x: 2.3, y: 0.15, w: 0.5, d: 0.4, h: 30, color: '#e6e0d4' },
        { id: 'bot', name: '洗发水架', kind: 'shelfunit', goods: 'bottles', x: 4.8, y: 0.12, w: 1.2, d: 0.45, h: 70, color: '#e6e0d4' },
        { id: 'wash', name: '洗头池', kind: 'sink', x: 5.4, y: 1.2, w: 0.9, d: 0.6, h: 30, rot: 0 },
        { id: 'sofa', name: '等位的沙发', kind: 'sofa', x: 0.3, y: 3.6, w: 2.0, d: 0.8, h: 18, color: '#b9a2e6' },
        { id: 'tbl', name: '杂志桌', kind: 'roundtable', x: 2.6, y: 3.9, w: 0.55, d: 0.55, h: 18, color: '#ffffff' },
        { id: 'cash', name: '前台', kind: 'cashier', props: 'tea', x: 4.6, y: 3.2, w: 1.6, d: 0.65, h: 30, color: '#e6e0d4' },
        { id: 'plant', name: '一盆琴叶榕', kind: 'bigplant', x: 6.3, y: 4.2, w: 0.55, d: 0.55, h: 16, color: '#f3ede2' }
      ],
      spots: { chair: { x: 1.4, y: 1.25, f: 'ch1', on: 'ch1' } },
      herSpot: 'chair', herPose: '46-sit-stool',
      npcs: [{ who: 'Tony 老师', role: 'staff', x: 2.05, y: 1.9, look: { hair: '#c8b6e6', style: 'short', top: '#2b2b33', bottom: '#2b2b33', apron: '#6b5b95' } }],
      extraSpots: [[1.0, 4.6]]
    }),

    // ── 江对岸 ──
    supermarket: shop({
      id: 'supermarket', name: '大超市', W: 10, H: 7, WALL_H: 124,
      floor: '#eef0f0', floor2: '#e2e6e6', tile: 'check', wallColor: '#f7f7f5', skirting: '#c9d3d6',
      wallItems: [
        { id: 'sign', wall: 'y0', a: 6.2, b: 9.6, z1: 98, z2: 118, kind: 'sign', text: '大超市 · 天天平价', size: 10, bg: '#d9473a', color: '#ffffff', border: '#a8352b', name: '招牌' },
        { id: 'board', wall: 'x0', a: 4.8, b: 6.6, z1: 60, z2: 92, kind: 'noticeboard', name: '今日特价' }
      ],
      furniture: [
        { id: 'cool1', name: '牛奶冷柜', kind: 'cooler', x: 0.8, y: 0.12, w: 1.3, d: 0.6, h: 92 },
        { id: 'cool2', name: '饮料冷柜', kind: 'cooler', x: 2.2, y: 0.12, w: 1.3, d: 0.6, h: 92 },
        { id: 'cool3', name: '冷冻柜', kind: 'cooler', x: 3.6, y: 0.12, w: 1.3, d: 0.6, h: 92 },
        { id: 'wall1', name: '粮油货架', kind: 'shelfunit', goods: 'jars', x: 0.12, y: 0.9, w: 0.5, d: 3.6, h: 84, rot: 1, color: '#e6e8ea' },
        { id: 'a1', name: '零食货架', kind: 'shelfunit', goods: 'snacks', both: true, label: '零食', x: 1.3, y: 1.8, w: 3.4, d: 0.6, h: 54, color: '#e6e8ea' },
        { id: 'a2', name: '日用品货架', kind: 'shelfunit', goods: 'jars', both: true, label: '日用', x: 1.3, y: 3.3, w: 3.4, d: 0.6, h: 54, color: '#e6e8ea' },
        { id: 'a3', name: '面包货架', kind: 'shelfunit', goods: 'bread', both: true, label: '面包', x: 1.3, y: 4.8, w: 3.4, d: 0.6, h: 54, color: '#e6e8ea' },
        { id: 'fr1', name: '一筐橘子', kind: 'crate', goods: 'fruit', x: 5.6, y: 1.3, w: 0.7, d: 0.6, h: 16 },
        { id: 'fr2', name: '一筐青菜', kind: 'crate', goods: 'veg', x: 6.4, y: 1.3, w: 0.7, d: 0.6, h: 16 },
        { id: 'fr3', name: '一筐白菜', kind: 'crate', goods: 'cabbage', x: 5.6, y: 2.0, w: 0.7, d: 0.6, h: 16 },
        { id: 'fr4', name: '一筐苹果', kind: 'crate', goods: 'fruit', x: 6.4, y: 2.0, w: 0.7, d: 0.6, h: 16 },
        { id: 'cash1', name: '收银台', kind: 'cashier', props: 'scanner', x: 6.2, y: 4.0, w: 1.6, d: 0.7, h: 30, color: '#e6e8ea' },
        { id: 'cash2', name: '收银台', kind: 'cashier', props: 'scanner', x: 6.2, y: 5.5, w: 1.6, d: 0.7, h: 30, color: '#e6e8ea' },
        { id: 'mat', name: '门口地垫', kind: 'rug', x: 8.4, y: 6.0, w: 1.4, d: 0.8, h: 1, color: '#6b7178' }
      ],
      spots: { aisle: { x: 3.0, y: 2.85 } },
      herSpot: 'aisle', herPose: '42-read-note',
      npcs: [
        { who: '收银员', role: 'staff', x: 7.0, y: 3.7, look: { hair: '#3b2a20', style: 'pony', top: '#d9473a', bottom: '#3b3f46', apron: '#f6c344' } },
        { who: '理货员', role: 'staff', x: 5.0, y: 4.2, look: { hair: '#2b2b33', style: 'short', top: '#d9473a', bottom: '#3b3f46' } }
      ],
      extraSpots: [[8.6, 2.8]]
    }),

    cinema: shop({
      id: 'cinema', name: '星光影城 · 3 号厅', W: 9, H: 7, WALL_H: 140,
      floor: '#6a3b3b', tile: 'tile', wallColor: '#3a3550', skirting: '#24212f',
      wallItems: [
        { id: 'screen', wall: 'y0', a: 0.6, b: 8.4, z1: 40, z2: 128, kind: 'screen', name: '银幕' },
        { id: 'sign', wall: 'x0', a: 1.0, b: 4.4, z1: 112, z2: 128, kind: 'sign', text: '3 号厅 · 回头', bg: '#24212f', color: '#f6e3a8', border: '#c9a24a', name: '厅号' }
      ],
      furniture: [
        { id: 'r1', name: '第一排', kind: 'seatrow', x: 1.2, y: 2.0, w: 6.6, d: 0.7, h: 31 },
        { id: 'r2', name: '第二排', kind: 'seatrow', x: 1.2, y: 3.2, w: 6.6, d: 0.7, h: 31 },
        { id: 'r3', name: '她常坐的那一排', kind: 'seatrow', x: 1.2, y: 4.4, w: 6.6, d: 0.7, h: 31 },
        { id: 'r4', name: '最后一排', kind: 'seatrow', x: 1.2, y: 5.6, w: 6.6, d: 0.7, h: 31 },
        { id: 'pop', name: '爆米花机', kind: 'popcorn', x: 8.3, y: 1.0, w: 0.6, d: 0.5, h: 30 }
      ],
      spots: { seat: { x: 4.6, y: 4.75, f: 'r3', on: 'r3' } },
      herSpot: 'seat', herPose: '45-hug-cushion',
      npcs: [],
      extraSpots: [[0.6, 4.8]]
    }),

    laundry: shop({
      id: 'laundry', name: '自助洗衣房', W: 7, H: 5, WALL_H: 112,
      floor: '#dfe9ec', tile: 'tile', wallColor: '#eef6f8', skirting: '#c3d6dc',
      finish: [{ wall: 'y0', from: 0, to: 7, z1: 0, z2: 46, fill: 'url(#bath-tile)' }],
      wallItems: [
        { id: 'sign', wall: 'x0', a: 1.0, b: 4.0, z1: 88, z2: 106, kind: 'sign', text: '自助洗衣 · 24h', bg: '#2f8fb0', color: '#ffffff', border: '#22708a', name: '招牌' },
        { id: 'board', wall: 'x0', a: 1.4, b: 3.2, z1: 46, z2: 76, kind: 'noticeboard', name: '寻物启事和价目表' },
        { id: 'clock', wall: 'y0', a: 6.2, b: 6.7, z1: 84, z2: 96, kind: 'clock', name: '挂钟' }
      ],
      furniture: [
        { id: 'w1', name: '洗衣机', kind: 'washer', x: 0.5, y: 0.12, w: 0.8, d: 0.7, h: 36, color: '#f4f6f7' },
        { id: 'w2', name: '她常用的那台', kind: 'washer', x: 1.4, y: 0.12, w: 0.8, d: 0.7, h: 36, color: '#f4f6f7' },
        { id: 'w3', name: '洗衣机', kind: 'washer', x: 2.3, y: 0.12, w: 0.8, d: 0.7, h: 36, color: '#f4f6f7' },
        { id: 'w4', name: '烘干机', kind: 'washer', x: 3.2, y: 0.12, w: 0.8, d: 0.7, h: 36, color: '#e9eef2' },
        { id: 'w5', name: '烘干机', kind: 'washer', x: 4.1, y: 0.12, w: 0.8, d: 0.7, h: 36, color: '#e9eef2' },
        { id: 'w6', name: '烘干机', kind: 'washer', x: 5.0, y: 0.12, w: 0.8, d: 0.7, h: 36, color: '#e9eef2' },
        { id: 'tbl', name: '叠衣服的桌子', kind: 'table', x: 4.2, y: 2.4, w: 1.8, d: 0.8, h: 24, color: '#e6e0d4' },
        { id: 'bench', name: '等的时候坐的长凳', kind: 'bench', x: 0.8, y: 3.6, w: 2.4, d: 0.5, h: 16, color: '#9cc7de' },
        { id: 'plant', name: '一盆绿萝', kind: 'bigplant', x: 6.3, y: 4.1, w: 0.55, d: 0.55, h: 16, color: '#f3ede2' }
      ],
      spots: { bench: { x: 1.7, y: 3.85, f: 'bench', on: 'bench' } },
      herSpot: 'bench', herPose: '47-sit-side',
      npcs: [{ who: '等衣服的大叔', role: 'staff', x: 5.0, y: 3.6, look: { hair: '#4a4a4a', style: 'short', top: '#9cc7de', bottom: '#4a4f55' } }],
      extraSpots: [[3.6, 4.4]]
    })
  };
})();

// 朋友们的样子（按名字）；名单里新出现的人按名字算一套
window.__FRIEND_LOOKS = {
  '小满': { hair: '#7a4a2a', style: 'pony', top: '#f6e3a8', bottom: '#5b4636', apron: '#5b4636' },
  '老周': { hair: '#bdbdbd', style: 'bald', top: '#6b7f5e', bottom: '#4a4f55', glasses: true },
  '阿岚': { hair: '#2b2b33', style: 'long', top: '#f2c9c0', dress: true },
  '陈屿': { hair: '#3b2a20', style: 'short', top: '#4f81bd', bottom: '#3b3f46', glasses: true },
  '阿灿': { hair: '#c98242', style: 'short', top: '#e94b3c', bottom: '#3b3f46' },
  '林岚': { hair: '#3b2a20', style: 'bun', top: '#9cc7de', bottom: '#4f5d75' }
};
