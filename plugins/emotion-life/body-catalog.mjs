// 身体目录：器官、身体部位、驱动因素、小毛病与照顾动作（纯数据，不读写文件）。
//
// 设计（2026-11-21）：身体按“器官 / 身体部位”组织，每一项只有一个核心量——不适度 0-100，
// 由一组“驱动因素”（缺觉、缺水、久坐、着凉……）按权重推出目标值，再随时间向目标靠拢；
// 小毛病（感冒、崴脚……）在病程里按强度给相关器官叠加不适。这样器官再多也只是加一行数据，
// 不用为每个器官写一套逻辑。坐标 xy 是正面人体示意图（viewBox 0 0 240 560）上的位置，
// 看板动画和身体卡共用同一份坐标。
//
// 边界：只收录日常器官与身体部位。生殖系统只有子宫、卵巢、乳腺，用来细化已有的生理期
// （痛经、经前胀痛、经前情绪），不含性器官或任何性相关内容。乳腺、尿道、肛门只按医学/生理
// 角度建模（经前胀痛、尿路感染、便秘），标为 hidden：只在看板和身体卡上显示，不进聊天提示词，
// 也不和首页触摸联动。

export const SYSTEMS = [
  { id: 'nervous', name: '神经系统' },
  { id: 'senses', name: '感官' },
  { id: 'endocrine', name: '内分泌' },
  { id: 'circulatory', name: '心血管与血液' },
  { id: 'respiratory', name: '呼吸系统' },
  { id: 'digestive', name: '消化系统' },
  { id: 'urinary', name: '泌尿系统' },
  { id: 'immune', name: '免疫与淋巴' },
  { id: 'skeletal', name: '骨骼与关节' },
  { id: 'integumentary', name: '皮肤与附属' },
  { id: 'reproductive', name: '生殖（仅生理期）' },
  { id: 'parts', name: '身体部位' },
];

// 驱动因素：每个都折算成 0-100 的“压力”，label 用来解释“为什么不舒服”。
export const DRIVERS = {
  sleep: '缺觉', thirst: '缺水', hunger: '饿太久', stress: '压力大', anxiety: '紧张焦虑', sad: '难过哭过',
  screen: '盯屏幕太久', desk: '久坐不动', cold: '着凉', heat: '太热', doms: '运动后的酸痛', exNow: '刚运动完',
  alcohol: '喝了酒', caffeine: '咖啡因', spicy: '吃了辣的', oily: '吃得太油', coldFood: '吃了冰的', speech: '说话太多',
  fever: '发烧', cramps: '生理期', pms: '经前', dry: '空气干燥', sun: '晒太阳', overeat: '吃撑了', lowSugar: '血糖低', walk: '走太多路',
};

// [id, 名称, 系统, xy（可多个点）, 驱动权重, [轻, 中, 重] 三档说法, 表达提示, 选项]
// 选项：pain=false 表示这项不算“疼痛”（只影响健康感，不抬高疼痛值）；hidden=true 表示感觉不到，只在看板上看。
const RAW = [
  // ── 神经系统 ──
  ['brain', '大脑', 'nervous', [[120, 36]], 'sleep:.35,thirst:.3,hunger:.25,stress:.3,screen:.2,fever:.3', ['头有点胀', '头疼', '头疼得厉害'], '没耐心，句子短，不想想复杂的事'],
  ['cerebellum', '小脑', 'nervous', [[134, 58]], 'sleep:.2,alcohol:.6,fever:.2', ['脚下有点飘', '头晕站不稳', '晕得走不了直线'], '动作慢一点，说自己要扶着点东西', { pain: false }],
  ['brainstem', '脑干', 'nervous', [[124, 70]], 'alcohol:.3,fever:.2,sleep:.1', ['有点昏沉', '昏昏沉沉', '昏沉得想吐'], '反应慢半拍', { pain: false }],
  ['hypothalamus', '下丘脑', 'nervous', [[118, 50]], 'fever:.45,cold:.2,heat:.2,hunger:.15', ['冷热感觉有点乱', '一阵冷一阵热', '忽冷忽热很难受'], '一会儿说冷一会儿说热', { pain: false }],
  ['spinal', '脊髓', 'nervous', [[120, 200]], 'desk:.2,doms:.1', ['背中间有点发紧', '背脊发紧发麻', '背脊一阵阵发麻'], '想换个姿势、伸懒腰'],
  ['nerves', '周围神经', 'nervous', [[52, 290], [188, 290], [96, 528], [144, 528]], 'desk:.3,cold:.3', ['手脚有点麻', '手脚发麻', '手脚麻得没知觉'], '甩甩手、跺跺脚'],
  ['sciatic', '坐骨神经', 'nervous', [[104, 330], [136, 330]], 'desk:.45', ['腿有点麻', '坐太久腿麻了', '腿麻得一阵阵刺痛'], '说要站起来走两步'],
  ['vagus', '迷走神经', 'nervous', [[114, 120]], 'anxiety:.3,overeat:.2', ['心口有点发紧', '胸口闷闷的', '闷得透不过气'], '叹气、深呼吸', { pain: false }],
  ['meninges', '脑膜', 'nervous', [[120, 22]], 'fever:.35,sleep:.1,screen:.1', ['头皮有点发紧', '头一跳一跳地疼', '头疼得一跳一跳'], '按太阳穴', { hidden: true }],
  ['autonomic', '自主神经', 'nervous', [[112, 140], [128, 140]], 'stress:.4,anxiety:.45,caffeine:.3,sleep:.15,pms:.2', ['心里有点慌', '心慌、手心出汗', '心慌得坐不住'], '说话急，坐不住', { pain: false }],
  // ── 感官 ──
  ['eyes', '眼睛', 'senses', [[108, 50], [132, 50]], 'screen:.45,sleep:.3,sad:.3,dry:.2', ['眼睛有点干', '眼睛又干又酸', '眼睛酸得睁不开'], '想闭眼歇会儿，不想看屏幕'],
  ['ears', '耳朵', 'senses', [[85, 54], [155, 54]], 'sleep:.25,stress:.15', ['耳朵有点闷', '耳鸣', '耳鸣得厉害'], '说听不太清，让对方再说一遍'],
  ['innerear', '内耳（平衡）', 'senses', [[90, 58], [150, 58]], 'alcohol:.4,lowSugar:.3', ['有点晕', '头晕', '天旋地转'], '想坐下、不想动', { pain: false }],
  ['nose', '鼻子', 'senses', [[120, 62]], 'cold:.25', ['鼻子有点堵', '鼻塞', '鼻子完全不通气'], '说话带鼻音，偶尔吸鼻子'],
  ['tongue', '舌头', 'senses', [[120, 76]], 'spicy:.3,fever:.2', ['舌头有点麻', '嘴里发苦', '吃什么都没味道'], '对吃的提不起兴趣', { pain: false }],
  ['eyelids', '眼皮', 'senses', [[108, 44], [132, 44]], 'sleep:.45,screen:.25', ['眼皮有点沉', '眼皮直跳', '眼皮跳个不停'], '揉眼睛、打哈欠', { pain: false }],
  ['lacrimal', '泪腺', 'senses', [[100, 47], [140, 47]], 'sad:.55,dry:.25,screen:.15', ['眼睛有点湿', '眼眶发红', '眼泪止不住'], '声音有点哑，眼睛红红的', { pain: false }],
  ['sinuses', '鼻窦', 'senses', [[111, 59], [129, 59]], 'cold:.3,dry:.2', ['鼻梁有点胀', '鼻子里面发胀', '鼻窦胀得头疼'], '按鼻梁'],
  // ── 内分泌 ──
  ['pituitary', '脑垂体', 'endocrine', [[116, 55]], 'sleep:.4', ['作息有点乱', '作息乱了', '作息乱得一塌糊涂'], '白天犯困晚上清醒', { pain: false, hidden: true }],
  ['pineal', '松果体', 'endocrine', [[126, 46]], 'sleep:.3,screen:.15', ['晚上不太困', '入睡困难', '整夜睡不着'], '夜里还醒着，越躺越精神', { pain: false }],
  ['thyroid', '甲状腺', 'endocrine', [[120, 104]], 'cold:.15,sleep:.1', ['有点怕冷', '特别怕冷', '冷到骨子里'], '缩成一团', { pain: false, hidden: true }],
  ['parathyroid', '甲状旁腺', 'endocrine', [[126, 106]], 'doms:.2', ['腿偶尔抽一下', '容易抽筋', '抽筋'], '说腿抽了一下', { pain: false, hidden: true }],
  ['adrenal', '肾上腺', 'endocrine', [[104, 240], [136, 240]], 'stress:.35,anxiety:.35,caffeine:.3', ['有点紧绷', '心里一直绷着', '绷得停不下来'], '说话快、静不下来', { pain: false }],
  // ── 心血管与血液 ──
  ['heart', '心脏', 'circulatory', [[130, 170]], 'anxiety:.3,caffeine:.35,fever:.25,exNow:.3', ['心跳有点快', '心慌', '心跳得很厉害'], '说心跳好快，想缓一缓', { pain: false }],
  ['arteries', '动脉', 'circulatory', [[112, 44], [128, 44]], 'stress:.2,cold:.1', ['太阳穴有点跳', '太阳穴突突地跳', '太阳穴跳得发疼'], '按太阳穴'],
  ['veins', '静脉', 'circulatory', [[98, 470], [142, 470]], 'desk:.3', ['腿有点胀', '腿肿胀', '腿肿得发沉'], '想把腿抬高', { pain: false }],
  ['capillaries', '毛细血管', 'circulatory', [[50, 304], [190, 304], [104, 548], [136, 548]], 'cold:.5,cramps:.2', ['指尖有点发白', '手脚末梢发凉', '指尖冻得发紫'], '搓手、跺脚', { pain: false }],
  ['blood', '血液', 'circulatory', [[120, 230]], 'lowSugar:.3,cramps:.2,hunger:.15', ['有点头晕眼花', '站起来眼前发黑', '头晕眼花站不稳'], '起身慢一点', { pain: false }],
  // ── 呼吸系统 ──
  ['pharynx', '咽喉', 'respiratory', [[120, 90]], 'speech:.3,thirst:.25,spicy:.2,cold:.1', ['嗓子有点干', '嗓子疼', '嗓子疼得咽不下东西'], '少说话，想喝水'],
  ['larynx', '喉部', 'respiratory', [[120, 104]], 'speech:.4,dry:.3,cold:.2', ['喉咙有点痒', '喉咙痒想咳', '一说话就咳'], '清嗓子、轻咳'],
  ['vocalcords', '声带', 'respiratory', [[120, 97]], 'speech:.45', ['声音有点哑', '嗓子哑了', '几乎发不出声'], '句子短，不想发语音'],
  ['tonsils', '扁桃体', 'respiratory', [[112, 84], [128, 84]], 'cold:.05', ['扁桃体有点肿', '扁桃体肿了', '扁桃体肿得厉害'], '咽东西皱眉'],
  ['trachea', '气管', 'respiratory', [[120, 120]], 'dry:.2,cold:.15', ['喉咙发痒想咳', '干咳', '咳得停不下来'], '偶尔咳两声（用文字带过）'],
  ['bronchi', '支气管', 'respiratory', [[110, 150], [130, 150]], 'cold:.1', ['胸口有点痒', '有痰', '咳得胸口疼'], '咳嗽、清嗓子'],
  ['lungs', '肺', 'respiratory', [[96, 168], [144, 168]], 'exNow:.3,cold:.1', ['有点喘', '气短', '喘不上气'], '说话断断续续', { pain: false }],
  ['diaphragm', '膈肌', 'respiratory', [[120, 206]], 'overeat:.4', ['打了个嗝', '一直打嗝', '嗝打不停'], '偶尔“嗝”一下', { pain: false }],
  // ── 消化系统 ──
  ['mouth', '口腔', 'digestive', [[120, 72]], 'spicy:.2,sleep:.15', ['嘴里有点干', '嘴里起了个小泡', '口腔溃疡疼得不想吃饭'], '吃东西小心翼翼'],
  ['teeth', '牙齿', 'digestive', [[120, 70]], 'coldFood:.4,spicy:.1', ['牙有点酸', '牙齿敏感', '牙疼'], '不想吃冷的硬的'],
  ['gums', '牙龈', 'digestive', [[124, 72]], 'sleep:.25,spicy:.3', ['牙龈有点肿', '牙龈上火', '牙龈肿痛'], '捂着腮帮子'],
  ['salivary', '唾液腺', 'digestive', [[104, 80], [136, 80]], 'thirst:.35', ['嘴巴有点干', '嘴巴好干', '干得说不出话'], '想喝水', { pain: false }],
  ['esophagus', '食道', 'digestive', [[124, 140]], 'spicy:.35,overeat:.3', ['有点反酸', '烧心', '烧心得难受'], '不想躺平'],
  ['stomach', '胃', 'digestive', [[140, 215]], 'hunger:.55,spicy:.3,coldFood:.3,stress:.25,overeat:.3', ['胃有点不舒服', '胃疼', '胃疼得直不起腰'], '捂着胃，吃东西挑清淡的'],
  ['smallint', '小肠', 'digestive', [[120, 262]], 'overeat:.25', ['肚子有点胀', '肚子胀', '胀得难受'], '想揉肚子', { pain: false }],
  ['duodenum', '十二指肠', 'digestive', [[133, 233]], 'hunger:.4,stress:.25,spicy:.15', ['空腹时上腹有点隐痛', '空腹隐隐作痛', '空腹疼得厉害'], '按着上腹，想吃点东西'],
  ['largeint', '大肠', 'digestive', [[120, 252]], 'coldFood:.25,stress:.15,spicy:.2', ['肚子咕噜咕噜', '闹肚子', '肚子一直不舒服'], '说要离开一下'],
  ['rectum', '直肠', 'digestive', [[134, 300]], '', ['有点想上厕所', '肚子坠坠的老想上厕所', '想上又上不出来'], '跑厕所', { pain: false, hidden: true }],
  ['anus', '肛门', 'digestive', [[127, 316]], 'spicy:.2', ['上厕所有点不舒服', '上厕所疼', '疼得坐不太住'], '少吃辣、多喝水', { hidden: true }],
  ['appendix', '阑尾', 'digestive', [[100, 282]], '', ['右下腹有点隐隐的', '右下腹隐痛', '右下腹疼'], '', { hidden: true }],
  ['liver', '肝', 'digestive', [[100, 215]], 'alcohol:.5,sleep:.25', ['有点乏', '肝火旺，脾气有点冲', '宿醉一样难受'], '容易不耐烦', { pain: false }],
  ['gallbladder', '胆囊', 'digestive', [[108, 228]], 'oily:.5', ['吃完有点腻', '右上腹胀', '右上腹胀痛'], '想吃清淡的'],
  ['pancreas', '胰腺', 'digestive', [[128, 232]], 'lowSugar:.5,overeat:.15', ['饿得有点发虚', '饿得手抖', '低血糖头晕手抖'], '想马上吃点甜的', { pain: false }],
  // ── 泌尿系统 ──
  ['kidneys', '肾', 'urinary', [[100, 250], [140, 250]], 'thirst:.35,cold:.1', ['后腰有点酸', '后腰酸', '后腰酸得厉害'], '想多喝水'],
  ['ureters', '输尿管', 'urinary', [[104, 276], [136, 276]], 'thirst:.25', ['腰侧有点酸', '腰侧酸胀', '腰侧一阵阵疼'], '多喝水', { hidden: true }],
  ['bladder', '膀胱', 'urinary', [[120, 300]], '', ['有点想去洗手间', '很想去洗手间', '憋不住了'], '顺口说要离开一下，不要细写', { pain: false }],
  ['urethra', '尿道', 'urinary', [[113, 314]], 'thirst:.2', ['上厕所有点涩', '上厕所有点疼', '上厕所刺痛'], '多喝水', { hidden: true }],
  // ── 免疫与淋巴 ──
  ['spleen', '脾', 'immune', [[158, 212]], 'sleep:.2', ['抵抗力有点低', '抵抗力很差', '一吹风就要病'], '说自己最近容易累', { pain: false, hidden: true }],
  ['thymus', '胸腺', 'immune', [[120, 138]], 'stress:.1', ['免疫有点弱', '免疫偏弱', '免疫很弱'], '', { pain: false, hidden: true }],
  ['lymph', '淋巴结', 'immune', [[106, 98], [134, 98]], '', ['脖子淋巴有点肿', '淋巴结肿了', '淋巴结肿痛'], '摸脖子'],
  ['lymphvessels', '淋巴管', 'immune', [[70, 240], [170, 240], [100, 400], [140, 400]], 'desk:.25,heat:.1', ['腿有点浮肿', '脚踝有点肿', '腿肿得发亮'], '把腿抬高', { pain: false, hidden: true }],
  ['marrow', '骨髓', 'immune', [[100, 380], [140, 380]], 'cramps:.1', ['有点乏力', '乏力', '浑身乏力'], '懒得动', { pain: false, hidden: true }],
  // ── 骨骼与关节 ──
  ['cervical', '颈椎', 'skeletal', [[120, 108]], 'desk:.4,screen:.2', ['脖子后面有点僵', '颈椎酸', '颈椎僵得转不动'], '转转脖子'],
  ['thoracic', '胸椎', 'skeletal', [[120, 170]], 'desk:.25', ['背有点僵', '背僵', '背僵硬得难受'], '伸懒腰'],
  ['lumbar', '腰椎', 'skeletal', [[120, 280]], 'desk:.3,cramps:.3', ['腰有点酸', '腰酸', '腰疼'], '扶着腰'],
  ['ribs', '肋骨', 'skeletal', [[100, 186], [140, 186]], '', ['笑起来肋骨有点疼', '肋骨疼', '一咳肋骨就疼'], '别逗她笑'],
  ['joints', '关节', 'skeletal', [[60, 205], [180, 205], [98, 420], [142, 420]], 'cold:.2', ['关节有点发僵', '关节酸', '关节疼'], '动作慢'],
  ['skull', '颅骨', 'skeletal', [[120, 12]], 'stress:.15', ['头顶有点紧', '头顶疼', '头上磕的地方肿了'], '摸头', { hidden: true }],
  ['jaw', '下颌关节', 'skeletal', [[104, 77], [136, 77]], 'stress:.3,speech:.2', ['咬合有点酸', '腮帮子酸', '张嘴就疼'], '不想嚼硬的'],
  ['clavicle', '锁骨', 'skeletal', [[98, 118], [142, 118]], 'desk:.1', ['锁骨有点酸', '锁骨那儿酸', '锁骨疼'], '揉肩窝', { hidden: true }],
  ['pelvis', '骨盆', 'skeletal', [[100, 296], [140, 296]], 'desk:.2,cramps:.3', ['胯有点酸', '胯酸', '胯骨疼'], '换个坐姿'],
  ['coccyx', '尾椎', 'skeletal', [[120, 318]], 'desk:.35', ['坐久了尾巴骨有点疼', '尾椎疼', '尾椎疼得坐不住'], '站起来走走', { hidden: true }],
  ['muscles', '肌肉', 'skeletal', [[86, 182], [154, 182], [100, 382], [140, 382]], 'doms:.55,exNow:.3,cold:.15', ['肌肉有点酸', '浑身肌肉酸', '浑身酸痛'], '伸展，想被揉揉'],
  ['tendons', '肌腱', 'skeletal', [[50, 282], [190, 282], [100, 510], [140, 510]], 'screen:.2,walk:.2', ['手腕脚跟有点紧', '肌腱发紧', '一用力就疼'], '少用力'],
  ['ligaments', '韧带', 'skeletal', [[95, 426], [145, 426]], '', ['韧带有点紧', '韧带拉伤疼', '韧带疼得不敢动'], '不敢用力'],
  ['cartilage', '软骨', 'skeletal', [[101, 414], [139, 414]], 'cold:.15,walk:.2', ['膝盖里有点响', '膝盖里面酸', '膝盖里面疼'], '上下楼慢', { hidden: true }],
  // ── 皮肤与附属 ──
  ['skin', '皮肤', 'integumentary', [[64, 160], [176, 160]], 'dry:.4,sun:.3,sleep:.15', ['皮肤有点干', '皮肤干痒', '皮肤又干又痒'], '挠一挠'],
  ['hair', '头发', 'integumentary', [[120, 14]], 'stress:.2,sleep:.2', ['头发有点出油', '掉头发', '掉了好多头发'], '抱怨发型', { pain: false }],
  ['nails', '指甲', 'integumentary', [[44, 330], [196, 330]], 'dry:.2', ['指甲边有点倒刺', '长倒刺了', '倒刺好疼'], '抠手指'],
  ['sweat', '汗腺', 'integumentary', [[84, 150], [156, 150]], 'heat:.5,exNow:.4,fever:.2', ['有点出汗', '出汗了', '一身汗'], '想洗澡', { pain: false }],
  ['sebaceous', '皮脂腺', 'integumentary', [[106, 64], [134, 64]], 'sleep:.3,spicy:.2', ['脸上有点油', '冒痘了', '冒了好几颗痘'], '不想被拍照', { pain: false }],
  ['fat', '皮下脂肪', 'integumentary', [[90, 242], [150, 242]], 'cold:.3,overeat:.2,cramps:.3', ['有点怕冷', '怕冷', '冷得发抖'], '裹紧衣服', { pain: false, hidden: true }],
  // ── 生殖（仅用于生理期，不含性内容） ──
  ['uterus', '子宫', 'reproductive', [[120, 290]], 'cramps:.9', ['小腹有点坠', '痛经', '痛经疼得蜷起来'], '想抱热水袋，被照顾'],
  ['ovaries', '卵巢', 'reproductive', [[106, 290], [134, 290]], 'pms:.6', ['经前有点烦', '经前烦躁、想吃甜的', '经前情绪很差'], '容易烦、想吃甜的', { pain: false }],
  ['mammary', '乳腺', 'reproductive', [[106, 152], [134, 152]], 'pms:.5,cramps:.15', ['经前有点胀', '经前胀痛', '经前胀痛明显'], '经前不太舒服，想穿宽松的衣服', { hidden: true }],
  // ── 身体部位 ──
  ['head', '头', 'parts', [[120, 40]], 'sleep:.2,cold:.1', ['头有点沉', '头沉', '头重得抬不起来'], '想靠着什么'],
  ['face', '脸', 'parts', [[120, 62]], 'heat:.3,fever:.3,sad:.15', ['脸有点发烫', '脸烫', '脸烧得通红'], '捂脸', { pain: false }],
  ['neck', '脖子', 'parts', [[120, 100]], 'desk:.35', ['脖子有点酸', '脖子僵', '脖子转不动'], '歪头揉脖子'],
  ['shoulders', '肩膀', 'parts', [[82, 128], [158, 128]], 'desk:.45,stress:.2', ['肩膀有点酸', '肩膀酸痛', '肩膀僵得像石头'], '耸耸肩，想被揉一揉'],
  ['upperarm', '手臂', 'parts', [[66, 170], [174, 170]], 'doms:.3', ['胳膊有点酸', '胳膊酸', '胳膊抬不起来'], '不想提东西'],
  ['elbow', '手肘', 'parts', [[60, 205], [180, 205]], 'desk:.15', ['手肘有点麻', '手肘撞到麻筋', '手肘疼'], '甩甩胳膊'],
  ['wrist', '手腕', 'parts', [[52, 270], [188, 270]], 'screen:.35', ['手腕有点酸', '手腕酸痛', '手腕疼得握不住'], '转转手腕'],
  ['hands', '手', 'parts', [[48, 298], [192, 298]], 'cold:.55', ['手有点凉', '手冰凉', '手冻得发僵'], '想把手揣兜里，或被牵着暖一暖'],
  ['fingers', '手指', 'parts', [[46, 322], [194, 322]], 'cold:.4,screen:.15', ['手指有点僵', '手指冰冷发僵', '手指冻得发紫'], '打字慢、错字多一点'],
  ['chestwall', '胸口', 'parts', [[120, 160]], 'anxiety:.3,overeat:.2', ['胸口有点闷', '胸口闷', '闷得喘不过气'], '深呼吸'],
  ['back', '后背', 'parts', [[120, 186]], 'desk:.35', ['背有点酸', '后背酸', '后背疼'], '想靠一靠'],
  ['waist', '腰', 'parts', [[120, 272]], 'desk:.3,cramps:.3,thirst:.1', ['腰有点酸', '腰酸', '腰酸背痛'], '扶着腰'],
  ['abdomen', '肚子', 'parts', [[120, 256]], 'cramps:.4,coldFood:.3,overeat:.3,hunger:.2', ['肚子有点不舒服', '肚子疼', '肚子疼得蜷起来'], '捂着肚子'],
  ['thigh', '大腿', 'parts', [[100, 360], [140, 360]], 'doms:.5,desk:.1', ['大腿有点酸', '大腿酸', '大腿酸得走不动'], '不想爬楼梯'],
  ['knee', '膝盖', 'parts', [[98, 420], [142, 420]], 'cold:.2,doms:.2', ['膝盖有点软', '膝盖酸', '膝盖疼'], '蹲下站起来慢'],
  ['calf', '小腿', 'parts', [[98, 470], [142, 470]], 'doms:.45,desk:.15,walk:.3', ['小腿有点胀', '小腿酸胀', '小腿抽筋'], '揉小腿'],
  ['ankle', '脚踝', 'parts', [[98, 520], [142, 520]], '', ['脚踝有点不舒服', '脚踝疼', '脚踝肿了疼得没法走'], '走路一瘸一拐'],
  ['feet', '脚', 'parts', [[96, 540], [144, 540]], 'cold:.55,walk:.4', ['脚有点凉', '脚冰凉', '脚冻麻了'], '想泡脚'],
  ['toes', '脚趾', 'parts', [[94, 552], [146, 552]], 'cold:.45', ['脚趾有点凉', '脚趾冰凉', '脚趾冻麻了'], '缩缩脚趾'],
];

function parseDrivers(text) {
  const out = {};
  for (const part of String(text || '').split(',')) {
    const [k, w] = part.split(':');
    if (k && DRIVERS[k] && Number.isFinite(Number(w))) out[k] = Number(w);
  }
  return out;
}

export const ORGANS = RAW.map(([id, name, system, xy, drivers, words, hint, opts = {}]) => ({
  id, name, system, xy, drivers: parseDrivers(drivers), words, hint,
  pain: opts.pain !== false, hidden: opts.hidden === true,
}));
export const ORGAN_BY_ID = Object.fromEntries(ORGANS.map((o) => [o.id, o]));

// 小毛病。slot：illness 同时最多一种，injury 同时最多一种。
// hours：病程区间；organs：病程最重时给各器官叠加的不适；fever：最重时的体温升高（℃）；
// endurance：最重时耐力下降；weight：基础相对概率；cause：说明用的诱因。
export const AILMENTS = [
  { id: 'cold', name: '感冒', slot: 'illness', hours: [72, 120], weight: .3, feverChance: .35, fever: 1.2, endurance: 25,
    organs: { nose: 62, sinuses: 40, larynx: 45, pharynx: 55, tonsils: 40, lymph: 35, trachea: 35, bronchi: 30, brain: 28, head: 25, ears: 15, vocalcords: 30, ribs: 12 }, cause: '着凉、抵抗力低' },
  { id: 'fever', name: '着凉发烧', slot: 'illness', hours: [24, 60], weight: .08, fever: 2.0, endurance: 45,
    organs: { brain: 45, head: 40, hypothalamus: 60, meninges: 40, muscles: 45, joints: 30, face: 50, sweat: 30, marrow: 35 }, cause: '受凉、累垮了' },
  { id: 'pharyngitis', name: '咽炎', slot: 'illness', hours: [48, 96], weight: .1,
    organs: { pharynx: 62, larynx: 50, vocalcords: 45, trachea: 25 }, cause: '说话太多、吃辣、空气干' },
  { id: 'gastro', name: '吃坏肚子', slot: 'illness', hours: [24, 48], weight: .12, endurance: 20,
    organs: { stomach: 65, largeint: 65, rectum: 50, anus: 30, smallint: 40, abdomen: 55 }, cause: '吃了不干净或太刺激的东西' },
  { id: 'gastritis', name: '胃疼', slot: 'illness', hours: [12, 36], weight: .08,
    organs: { stomach: 70, duodenum: 40, esophagus: 35, abdomen: 35 }, cause: '饿太久、压力大' },
  { id: 'migraine', name: '偏头痛', slot: 'illness', hours: [8, 24], weight: .1,
    organs: { brain: 75, head: 65, meninges: 55, autonomic: 30, eyes: 35, arteries: 45 }, cause: '连续没睡好、压力大' },
  { id: 'rhinitis', name: '过敏性鼻炎', slot: 'illness', hours: [24, 72], weight: .08,
    organs: { nose: 58, sinuses: 45, lacrimal: 35, eyes: 40, skin: 20 }, cause: '花粉、灰尘、换季' },
  { id: 'hives', name: '荨麻疹', slot: 'illness', hours: [12, 48], weight: .04,
    organs: { skin: 62, upperarm: 20 }, cause: '过敏' },
  { id: 'ulcer', name: '口腔溃疡', slot: 'illness', hours: [72, 120], weight: .08,
    organs: { mouth: 62, tongue: 30 }, cause: '熬夜、上火' },
  { id: 'gumfire', name: '牙龈上火', slot: 'illness', hours: [48, 96], weight: .06,
    organs: { gums: 58, teeth: 25 }, cause: '熬夜、吃辣' },
  { id: 'stiffneck', name: '落枕', slot: 'illness', hours: [24, 72], weight: 0, onWake: .03,
    organs: { neck: 72, cervical: 62, muscles: 40, shoulders: 40 }, cause: '睡姿不好' },
  { id: 'hangover', name: '宿醉', slot: 'illness', hours: [8, 16], weight: 0,
    organs: { liver: 55, autonomic: 25, brain: 50, head: 50, stomach: 35, innerear: 40, cerebellum: 30, salivary: 40 }, cause: '喝多了' },
  { id: 'constipation', name: '便秘', slot: 'illness', hours: [24, 72], weight: .05,
    organs: { largeint: 45, rectum: 55, anus: 40, abdomen: 30 }, cause: '喝水少、久坐' },
  { id: 'uti', name: '尿路感染', slot: 'illness', hours: [48, 96], weight: .03,
    organs: { urethra: 62, bladder: 45, ureters: 25, lumbar: 15 }, cause: '喝水少、憋尿' },
  { id: 'insomnia', name: '失眠', slot: 'illness', hours: [24, 48], weight: .05,
    organs: { pineal: 62, autonomic: 40, eyelids: 40, pituitary: 30 }, cause: '压力大、作息乱' },
  { id: 'sprain', name: '崴脚', slot: 'injury', hours: [48, 120], weight: .1, endurance: 20,
    organs: { ankle: 72, ligaments: 65, tendons: 30, feet: 30, calf: 20 }, cause: '运动或赶路时扭到' },
  { id: 'bruise', name: '磕青了', slot: 'injury', hours: [48, 96], weight: .35,
    organs: { knee: 38, muscles: 25, calf: 15 }, cause: '不小心磕到' },
  { id: 'cut', name: '手指划了个小口子', slot: 'injury', hours: [24, 72], weight: .2,
    organs: { fingers: 38 }, cause: '切菜或拆快递时划到' },
  { id: 'blister', name: '磨脚', slot: 'injury', hours: [24, 72], weight: .15,
    organs: { feet: 45, toes: 25 }, cause: '走路多、鞋不合脚' },
  { id: 'sunburn', name: '晒伤', slot: 'injury', hours: [24, 72], weight: 0, summerSun: .3,
    organs: { skin: 55, face: 40, upperarm: 25 }, cause: '太阳太晒' },
  { id: 'bites', name: '蚊子包', slot: 'injury', hours: [12, 36], weight: 0, summerNight: .5,
    organs: { skin: 38, upperarm: 15, calf: 15 }, cause: '被蚊子咬' },
  { id: 'burn', name: '烫到手指', slot: 'injury', hours: [12, 48], weight: .1,
    organs: { fingers: 45 }, cause: '做饭时烫到' },
  { id: 'cramp', name: '腿抽筋', slot: 'injury', hours: [0.5, 1], weight: 0, night: .25,
    organs: { calf: 80, muscles: 60, parathyroid: 30 }, cause: '运动后、着凉' },
];
export const AILMENT_BY_ID = Object.fromEntries(AILMENTS.map((a) => [a.id, a]));

// 照顾动作：在主人私聊里自然说出来就能识别（“我吃药了”这种主人自己的事不算）。
export const CARE_ACTS = [
  { id: 'temp', label: '量体温', re: /量(?:一下|一量|个)?体温|体温(?:多少|几度)|测(?:一下|个)?体温|摸摸?(?:你的?)?额头|烧(?:退了|还)(?:没|吗)|(?:是不是|有没有)发烧/ },
  { id: 'medicine', label: '吃药', re: /(?:吃|服)(?:点|个|片|颗|一片|一颗)?(?:药|退烧药|感冒药|胃药|止痛药|布洛芬|消炎药|润喉片|过敏药)|喝(?:点)?(?:药|感冒冲剂|感冒灵|板蓝根|止咳糖浆)/ },
  { id: 'water', label: '喝水', re: /喝(?:点|杯|口|些)?(?:热|温|白)?水|多喝水/ },
  { id: 'rest', label: '休息', re: /早点睡|快去睡|去睡(?:觉|吧)|去躺(?:着|一会|会儿|下)|好好休息|休息一下|别熬夜了?|补(?:个|一)?觉|歇(?:一会|会儿|一下)/ },
  { id: 'massage', label: '按摩', re: /揉揉|按摩|捏捏|捶捶|按按|松松(?:肩|背|筋骨)|揉(?:一下|一揉)?(?:肩|背|腰|腿|脖子|太阳穴|肚子|脚|手)/ },
  { id: 'coldpack', label: '冰敷', re: /(?:冰|冷)敷/ },
  { id: 'hotpack', label: '热敷', re: /热敷|暖宝宝|热水袋|暖水袋/ },
  { id: 'ointment', label: '上药', re: /创可贴|涂(?:点)?药|擦(?:点)?药|抹(?:点)?药|药膏|芦荟胶|止痒|碘伏/ },
  { id: 'warm', label: '保暖', re: /穿(?:厚|多)(?:点|一点|些)?|加(?:件|个)?(?:衣服|外套)|盖(?:好)?被子|多穿|开(?:个)?暖气|围(?:上)?围巾|戴(?:上)?手套/ },
  { id: 'cool', label: '降温', re: /开(?:个)?空调|吹(?:吹)?风扇|扇扇子|冰袋/ },
  { id: 'food', label: '吃点暖胃的', re: /(?:煮|熬|喝|吃|做)(?:点|碗|一碗|些)?(?:粥|姜汤|红糖水|鸡汤|热汤|汤面|小米粥|蜂蜜水|梨汤|白粥)/ },
  { id: 'doctor', label: '看医生', re: /(?:看|去看)(?:医生|大夫)|去(?:趟)?医院|挂(?:个)?号|去(?:趟)?诊所/ },
  { id: 'warmhands', label: '暖手暖脚', re: /(?:握|牵|捂|搓)(?:住|着)?(?:你的?)?(?:手|脚)|(?:给|帮)你暖(?:手|脚)|揣(?:我)?兜里/ },
  { id: 'comfort', label: '安慰', re: /抱抱|摸摸头|揉揉头|心疼你|呼呼/ },
];

// 和主人一起做的事（“我们去跑步”“陪你吃火锅”），会影响她的身体。
export const SHARED_EVENTS = [
  { id: 'exercise', re: /跑步|健身|爬山|打球|游泳|骑车|跳舞|运动|瑜伽|散步|跳绳|撸铁/, load: (t) => /健身|撸铁|爬山/.test(t) ? 72 : /跑步|打球|游泳|跳绳/.test(t) ? 62 : /散步|瑜伽/.test(t) ? 25 : 48 },
  { id: 'alcohol', re: /喝酒|干杯|小酌|喝(?:了)?(?:啤酒|红酒|白酒|鸡尾酒|烧酒)/ },
  { id: 'spicy', re: /火锅|麻辣|吃辣|串串|麻辣烫|辣条|烧烤|辣子鸡/ },
  { id: 'oily', re: /炸鸡|油炸|肥肉|烧烤|汉堡|薯条/ },
  { id: 'coldFood', re: /冰淇淋|雪糕|冰(?:的|饮|奶茶|可乐|美式)|冷饮|刨冰/ },
  { id: 'caffeine', re: /咖啡|奶茶|浓茶|美式|拿铁/ },
  { id: 'walk', re: /逛街|走了(?:好|很)?多路|徒步|压马路|逛了一天/ },
];
export const SHARED_MARK = /一起|陪你|带你|我们|咱们|请你|给你买|和你/;

// 首页点角色图时的部位 → 身体目录里的项（只接非私密部位；嘴唇、胸口、腿间这类不在这里联动）。
export const TOUCH_LINKS = {
  '额头': ['head', 'brain'], '左眼': ['eyes'], '右眼': ['eyes'], '左脸颊': ['face'], '右脸颊': ['face'], '脸颊': ['face'],
  '颈部': ['neck', 'cervical'], '腰部': ['waist', 'lumbar'], '左膝': ['knee'], '右膝': ['knee'],
  '左脚': ['feet', 'ankle', 'toes'], '右脚': ['feet', 'ankle', 'toes'], '鞋子': ['feet', 'ankle'],
  '左肩': ['shoulders', 'neck'], '右肩': ['shoulders', 'neck'], '肩膀': ['shoulders', 'neck'],
  '左手': ['hands', 'fingers', 'wrist'], '右手': ['hands', 'fingers', 'wrist'], '手': ['hands', 'fingers', 'wrist'],
  '头顶或头发': ['head', 'hair'], '发梢': ['hair'],
};
