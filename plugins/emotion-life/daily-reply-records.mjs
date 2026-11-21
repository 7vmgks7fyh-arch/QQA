// Only record concrete statements in delivered role replies; questions/plans are not completed events.
export function collectDailyReply(text, now = Date.now()) {
  const out = { outfit: '', meals: [], heart: [], micro: [] };
  for (const raw of String(text || '').split(/[。！？!?\n]+/)) {
    const t = raw.trim();
    if (!t || /[?？]|吗|呢$|如果|假如|比如|例如|你说|你穿|你吃|你喝|你今天|你刚才|你是不是|准备|打算|想吃|要吃|正要|还没|没有|没吃|没喝|没穿/.test(t)) continue;
    // Require explicit first person for life facts to avoid recording quoted user experiences.
    if (/我|咱们|我们/.test(t) && !/[「“"].*[」”"]/.test(t)) {
      const outfit = t.match(/(?:我|我们|咱们)(?:今天|现在|刚刚|刚|身上|已经|又|还|正|就|都|是|也|换了|新换的|这会儿|一直|穿的)*(?:穿着|穿了|换上了|换上|披着|穿的是)\s*([^，,；;]{2,30})/);
      if (outfit && /衣|衫|裙|裤|鞋|帽|外套|T恤|毛衣|围巾/.test(outfit[1])) out.outfit = outfit[1].trim();
      const meal = t.match(/(?:我|我们|咱们)(?:今天|早上|中午|晚上|刚刚|刚|已经|又|还|正|就|都|也|在|正在)*(吃了|吃完了|吃完|喝了|喝完了|在吃|在喝)\s*([^，,；;]{1,30})/);
      if (meal && /饭|面|粥|包|饺|肉|菜|汤|茶|奶|水|咖啡|果|蛋|饼|米|鱼|虾|豆|沙拉/.test(meal[2])) {
        const slot = /早餐|早饭|早上/.test(t) ? 'breakfast' : /午餐|午饭|中午/.test(t) ? 'lunch' : /晚餐|晚饭|晚上/.test(t) ? 'dinner' : /夜宵/.test(t) ? 'night' : /喝/.test(meal[1]) ? 'drink' : new Date(now).getHours() < 10 ? 'breakfast' : new Date(now).getHours() < 16 ? 'lunch' : 'dinner';
        out.meals.push({ slot, name: meal[2].trim(), status: /在/.test(meal[1]) ? 'eating' : 'eat', at: now });
      }
      if (/我(?:其实|心里|一直|有点|真的|还是|很|特别|挺|也|有些|最近|好|真)*(?:担心|挂念|想念|吃醋|孤单|害怕|有话想说|想你)/.test(t)) out.heart.push({ text: t.slice(0, 120), cat: /吃醋/.test(t) ? 'jealous' : /担心|害怕/.test(t) ? 'worry' : 'lonely', at: now });
    }
    // Only explicit role action descriptions, not suggestions to the user.
    for (const m of t.matchAll(/[（(*]([^（）()*]{1,60})[）)*]/g)) {
      if (/你|如果|准备|打算|没有|没再|不再/.test(m[1])) continue;
      if (/低头|抬头|眨眼|歪头|抿嘴|抿唇|捏.*衣角|攥.*衣角|晃.*腿|晃.*脚|挠头|托腮|揉.*眼|点头|摇头|撇嘴|叹.*气|笑了|轻笑/.test(m[1])) out.micro.push({ text: m[1].slice(0, 40), cat: 'reply', at: now, ttl: 30 * 60 * 1000 });
    }
  }
  return out;
}

export function applyDailyReply(state, records, date, now = Date.now()) {
  if (!state.daily || state.daily.date !== date) state.daily = { date, mood: '', meals: [], activities: [], outfit: '', notes: [], seenAt: {} };
  if (!state.wardrobe || state.wardrobe.date !== date) state.wardrobe = { date, outfit: '', reported: false };
  if (!state.mealPlan || state.mealPlan.date !== date) state.mealPlan = { date, meals: {}, decided: {}, reported: false };
  if (records.outfit) {
    state.daily.outfit = records.outfit;
    Object.assign(state.wardrobe, { outfit: records.outfit, reported: true, generatedAt: now });
    // Keep old readers consistent when a legacy record was loaded.
    if ('outfitName' in state.wardrobe) state.wardrobe.outfitName = records.outfit;
  }
  state.daily.meals ||= [];
  state.mealPlan.meals ||= {};
  state.mealPlan.decided ||= {};
  for (const meal of records.meals) {
    if (!state.daily.meals.includes(meal.name)) state.daily.meals.push(meal.name);
    state.mealPlan.meals[meal.slot] = meal.name;
    state.mealPlan.decided[meal.slot] = meal;
    state.mealPlan.reported = true;
  }
  state.daily.meals = state.daily.meals.slice(-20);
  const heart = Array.isArray(state.heart) ? state.heart : Array.isArray(state.heart?.items) ? state.heart.items : [];
  for (const item of records.heart) if (!heart.some(x => x.text === item.text && now - Number(x.at) < 86400000)) heart.push({ ...item, id: `reply-${now}-${heart.length}`, spokenAt: now, priority: 1 });
  state.heart = heart.slice(-20);
  const oldMicro = Array.isArray(state.micro?.items) ? state.micro.items : [];
  state.micro = { items: [...oldMicro.filter(x => now - Number(x.at) < Number(x.ttl || 90000)), ...records.micro].slice(-12) };
  return state;
}
