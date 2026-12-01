'use strict';

const PetData = (() => {
  const DAY = 86400000;
  const launch = '2026-11-22';
  const dayOneFloor = 0.01;
  const effectiveMaterialRule = { spend: 800, paidCount: 1 };
  const modes = { week: '周', month: '月', quarter: '季度' };
  const platforms = {
    '巨量引擎': { color: '#7854e8', tint: '#f0ebff' },
    '腾讯广告': { color: '#44bca1', tint: '#e7f8f3' },
    '快手磁力': { color: '#f2aa58', tint: '#fff3de' }
  };
  const fields = [
    ['date', '日期'], ['id', '素材ID'], ['name', '素材名称'], ['platform', '平台'],
    ['direction', '方向'], ['spend', '消耗'], ['impressions', '曝光'], ['clicks', '点击'],
    ['conversions', '转化'], ['revenue', '7日回收'], ['dayOneRevenue', '首日付费回收'], ['paidCount', '付费次数'],
    ['url', '素材链接'], ['cover', '封面链接']
  ];
  const emptyRules = { week:null, month:null, quarter:null };
  const dateOf = value => new Date(value + 'T00:00:00Z');
  const dayKey = date => date.toISOString().slice(0, 10);
  const shift = (key, delta) => dayKey(new Date(+dateOf(key) + delta * DAY));
  const moveMonth = (key, delta) => {
    const date = dateOf(key.slice(0, 7) + '-01');
    date.setUTCMonth(date.getUTCMonth() + delta);
    return dayKey(date).slice(0, 7);
  };
  const days = (start, end) => Math.round((dateOf(end) - dateOf(start)) / DAY) + 1;
  const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(new Date());

  function keyFor(mode, day) {
    if (mode === 'week') return shift(day, -((dateOf(day).getUTCDay() + 6) % 7));
    if (mode === 'quarter') return day.slice(0, 4) + '-Q' + Math.ceil(Number(day.slice(5, 7)) / 3);
    return day.slice(0, 7);
  }

  function period(mode, key) {
    if (mode === 'week') return { start: key, end: shift(key, 6) };
    if (mode === 'quarter') {
      const first = String((Number(key.slice(-1)) - 1) * 3 + 1).padStart(2, '0');
      const month = key.slice(0, 4) + '-' + first;
      return { start: month + '-01', end: shift(moveMonth(month, 3) + '-01', -1) };
    }
    return { start: key + '-01', end: shift(moveMonth(key, 1) + '-01', -1) };
  }

  function previous(mode, key) {
    const previousDay = shift(period(mode, key).start, -1);
    return period(mode, keyFor(mode, previousDay));
  }

  function projectRange(range) {
    return { start:range.start < launch ? launch : range.start,end:range.end };
  }

  function periodLabel(mode, key) {
    if (mode === 'week') {
      const week = projectRange(period(mode,key));
      return week.start.slice(0,4) + ' · ' + shortDay(week.start) + (week.start === week.end ? '' : ' – ' + shortDay(week.end));
    }
    if (mode === 'quarter') return key.slice(0, 4) + ' 年第 ' + key.slice(-1) + ' 季度';
    return key.slice(0, 4) + ' 年 ' + Number(key.slice(5)) + ' 月';
  }

  const shortDay = key => key.slice(5).replace('-', '.');

  function periodChoices(mode, ws, selected, editable, extraKeys = []) {
    const now = today();
    const keys = new Set([selected,keyFor(mode,now),...extraKeys]);
    if (editable && mode !== 'week') {
      for (let delta = -12; delta <= 6; delta++) {
        keys.add(keyFor(mode, moveMonth(now, delta) + '-01'));
      }
    }
    if (editable && mode === 'week') {
      for (let delta = -4; delta <= 8; delta++) keys.add(keyFor(mode, shift(now, delta * 7)));
      for (let delta = -5; delta <= 5; delta++) keys.add(shift(selected, delta * 7));
    }
    for (const record of ws.records) keys.add(keyFor(mode, record.date));
    for (const report of ws.reports ?? []) {
      keys.add(keyFor(mode, report.start));
      keys.add(keyFor(mode, report.end));
    }
    for (const item of [...ws.directions, ...ws.okrs]) keys.add(keyFor(mode, item.month + '-01'));
    for (const review of ws.reviews) {
      keys.add(keyFor(mode, period(review.mode, review.key).start));
    }
    return [...keys].filter(key => period(mode,key).end >= launch).sort().reverse();
  }

  function buckets(mode, range) {
    const result = [];
    let date = range.start;
    while (date <= range.end) {
      let end = date;
      if (mode === 'month') end = shift(keyFor('week', date), 6);
      if (mode === 'quarter') end = period('month', date.slice(0, 7)).end;
      if (end > range.end) end = range.end;
      result.push({ start: date, end });
      date = shift(end, 1);
    }
    return result;
  }

  function filter(records, range, platform = 'all') {
    return records.filter(row => row.date >= range.start && row.date <= range.end &&
      (platform === 'all' || platform === row.platform));
  }

  function stats(rows) {
    let spend = 0, impressions = 0, clicks = 0, clickImpressions = 0;
    let conversions = 0, conversionSpend = 0, revenue = 0, matureSpend = 0;
    let registrations = 0, registrationSpend = 0, registrationRows = 0;
    let paidAmount = 0, paidAmountRows = 0, paidCount = 0, paidCountRows = 0, paidSpend = 0;
    let reportRoiWeighted = 0, reportRoiSpend = 0, dayOneWeighted = 0, dayOneSpend = 0;
    let dayThreeWeighted = 0, dayThreeSpend = 0;
    for (const row of rows) {
      spend += row.spend;
      impressions += row.impressions;
      if (row.clicks != null || row.ctrReported != null) {
        clickImpressions += row.impressions;
        clicks += row.clicks ?? row.impressions * row.ctrReported;
      }
      if (row.conversions != null) {
        conversionSpend += row.spend;
        conversions += row.conversions;
      }
      if (row.revenue != null) {
        revenue += row.revenue;
        matureSpend += row.spend;
      }
      if (row.registrations != null) {
        registrationRows++;
        registrations += row.registrations;
        registrationSpend += row.spend;
      }
      if (row.paidAmount != null) {
        paidAmountRows++;
        paidAmount += row.paidAmount;
      }
      if (row.paidCount != null) {
        paidCountRows++;
        paidCount += row.paidCount;
        paidSpend += row.spend;
      }
      if (row.roiReported != null) {
        reportRoiSpend += row.spend;
        reportRoiWeighted += row.spend * row.roiReported;
      }
      if (row.dayOneRevenue != null || row.dayOneRoiReported != null) {
        dayOneSpend += row.spend;
        dayOneWeighted += row.dayOneRevenue ?? row.spend * row.dayOneRoiReported;
      }
      if (row.dayThreeRoiReported != null) {
        dayThreeSpend += row.spend;
        dayThreeWeighted += row.spend * row.dayThreeRoiReported;
      }
    }
    return {
      spend, impressions, clicks, conversions, revenue, matureSpend, count: rows.length,
      ctr: clickImpressions > 0 ? clicks / clickImpressions : null,
      cpa: conversions > 0 ? conversionSpend / conversions : null,
      roi: matureSpend > 0 ? revenue / matureSpend : null,
      registrations: registrationRows ? registrations : null,
      registrationCost: registrations > 0 ? registrationSpend / registrations :
        rows.length === 1 && rows[0].regCostReported > 0 ? rows[0].regCostReported : null,
      paidAmount: paidAmountRows ? paidAmount : null,
      paidCount: paidCountRows ? paidCount : null,
      paidCost: paidCount > 0 ? paidSpend / paidCount : rows.length === 1 && rows[0].paidCostReported > 0 ? rows[0].paidCostReported : null,
      dayOneSpend, dayOneRoi: dayOneSpend > 0 ? dayOneWeighted / dayOneSpend : null,
      dayThreeRoi: dayThreeSpend > 0 ? dayThreeWeighted / dayThreeSpend : null,
      reportRoiSpend, reportRoi: reportRoiSpend > 0 ? reportRoiWeighted / reportRoiSpend : null
    };
  }

  function groupCreatives(rows) {
    const byCreative = new Map();
    for (const row of rows) {
      if (!byCreative.has(row.id)) byCreative.set(row.id, { newest: row, rows: [], channels: new Set() });
      const group = byCreative.get(row.id);
      group.rows.push(row);
      group.channels.add(row.platform);
      if (row.date > group.newest.date || (row.date === group.newest.date && row.name < group.newest.name)) {
        group.newest = row;
      }
    }
    return [...byCreative.values()].map(({ newest, rows, channels }) => ({
      ...newest,
      url: newest.url || [...rows].reverse().find(row => row.url)?.url || '',
      cover: newest.cover || [...rows].reverse().find(row => row.cover)?.cover || '',
      channels: [...channels],
      ...stats(rows)
    }));
  }

  function platformMix(rows) {
    const totals = new Map();
    for (const record of rows) totals.set(record.platform, (totals.get(record.platform) ?? 0) + record.spend);
    return [...totals].filter(([, value]) => value > 0).sort((a, b) => b[1] - a[1]);
  }

  const meetsDayOne = roi => roi != null && roi + Number.EPSILON >= dayOneFloor;

  function isEffectiveMaterial(item) {
    // Allow for floating-point error when several report rows add up to the threshold.
    const roundingTolerance = effectiveMaterialRule.spend * Number.EPSILON * (item.count ?? 1);
    return item.spend - effectiveMaterialRule.spend > roundingTolerance &&
      item.paidCount >= effectiveMaterialRule.paidCount;
  }

  function hit(item, rule) {
    return meetsDayOne(item.dayOneRoi) &&
      (rule?.spend == null || item.dayOneSpend >= rule.spend) &&
      (rule?.paidCost == null || (item.paidCost != null && item.paidCost <= rule.paidCost));
  }

  const sorted = (items, key) => [...items].sort((a, b) => {
    const get = item => key === 'roi' ? item.roi ?? item.reportRoi :
      key === 'cpa' ? item.registrationCost ?? item.cpa : item[key];
    const av = get(a), bv = get(b);
    if (av == null && bv != null) return 1;
    if (bv == null && av != null) return -1;
    const delta = ['cpa','paidCost'].includes(key) ? av - bv : bv - av;
    return delta || a.name.localeCompare(b.name, 'zh-CN');
  });
  const isCreative = item => item.id !== '0' || item.name !== '媒体获取';
  const spendTop15 = items => sorted(items.filter(item => isCreative(item) && item.spend > 0),'spend').slice(0,15);

  function safeUrl(value) {
    try {
      const parsed = new URL(value);
      return ['http:', 'https:'].includes(parsed.protocol) && !parsed.username && !parsed.password ? parsed.href : '';
    } catch {
      return '';
    }
  }

  function importRecord(data, index) {
    const error = description => new Error('第 ' + index + ' 行，' + description);
    const read = key => String(data[key] ?? '').trim();
    const date = read('date').replace(/\//g, '-').replace(/^(\d{4})-(\d{1,2})-(\d{1,2})$/, (_, y, m, d) =>
      y + '-' + m.padStart(2, '0') + '-' + d.padStart(2, '0'));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(+dateOf(date)) || dayKey(dateOf(date)) !== date) {
      throw error('日期应为有效的 YYYY-MM-DD。');
    }
    const id = read('id');
    const name = read('name');
    const rawPlatform = read('platform');
    if (!id || !name || !rawPlatform) throw error('请填写素材ID、素材名称和平台。');
    const match = [
      ['巨量引擎', '巨量', '抖音'], ['腾讯广告', '广点通', '腾讯'],
      ['快手磁力', '快手', '磁力引擎']
    ].find(labels => labels.includes(rawPlatform));
    const record = { date, id, name, platform: match?.[0] ?? rawPlatform, direction: read('direction') || '待归类' };
    for (const key of ['spend', 'impressions', 'clicks', 'conversions', 'revenue', 'dayOneRevenue', 'paidCount']) {
      const value = read(key);
      if (['revenue','dayOneRevenue','paidCount'].includes(key) && value === '') {
        record[key] = null;
        continue;
      }
      const cleaned = value.replace(/[¥￥,\s]/g, '');
      const number = Number(cleaned);
      if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(cleaned) || !Number.isFinite(number) || number < 0 ||
        (['impressions', 'clicks', 'conversions', 'paidCount'].includes(key) && !Number.isSafeInteger(number))) {
        throw error(fields.find(field => field[0] === key)[1] + '应为有效的非负数。');
      }
      record[key] = number;
    }
    if ((record.clicks > record.impressions)) throw error('点击量应小于或等于曝光量。');
    for (const key of ['url', 'cover']) {
      const link = read(key);
      if (link && !safeUrl(link)) throw error(fields.find(field => field[0] === key)[1] + '应为有效的 HTTP 或 HTTPS 地址。');
      record[key] = link ? safeUrl(link) : '';
    }
    return record;
  }

  function csvRows(source) {
    let row = [], cell = '', quoted = false, afterQuote = false;
    const rows = [];
    const pushCell = () => { row.push(cell); cell = ''; afterQuote = false; };
    const pushRow = () => {
      pushCell();
      if (row.some(value => value.trim())) rows.push(row);
      row = [];
    };
    const input = source.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    for (let i = 0; i < input.length; i++) {
      const char = input[i];
      if (quoted) {
        if (char !== '"') cell += char;
        else if (input[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; afterQuote = true; }
      } else if (char === ',') pushCell();
      else if (char === '\n') pushRow();
      else if (char === '"' && !cell && !afterQuote) quoted = true;
      else if (!afterQuote && char !== '"') cell += char;
      else if (!afterQuote || char.trim()) throw new Error('CSV 引号格式有误，请用表格软件重新导出。');
    }
    if (quoted) throw new Error('CSV 有一处引号未闭合。');
    if (row.length || cell) pushRow();
    return rows;
  }

  function readCsv(source) {
    const rows = csvRows(source);
    if (rows.length < 2) throw new Error('请在 CSV 表头下至少填写一行投放数据。');
    const header = rows.shift().map(value => value.trim());
    const columns = fields.map(([key, label]) => [key, header.findIndex(value => value === label || value.toLowerCase() === key.toLowerCase())]);
    const required = ['date', 'id', 'name', 'platform', 'spend', 'impressions', 'clicks', 'conversions'];
    const missing = columns.filter(([key, i]) => required.includes(key) && i === -1);
    if (missing.length) throw new Error('请在 CSV 补充「' + missing.map(([key]) => fields.find(field => field[0] === key)[1]).join('、') + '」列。');
    return rows.map((values, n) => importRecord(Object.fromEntries(columns.map(([key, i]) => [key, values[i]])), n + 2));
  }

  const csvCell = (value, encoded = false) => {
    let string = String(value ?? '');
    if (encoded && /^[\s\u0000]*[=+@-]/.test(string)) string = "'" + string;
    return /[",\r\n]/.test(string) ? '"' + string.replaceAll('"', '""') + '"' : string;
  };

  function writeCsv(records) {
    const header = fields.map(([, label]) => label).join(',');
    const rows = records.map(row => fields.map(([key]) => csvCell(row[key], ['id', 'name', 'platform', 'direction'].includes(key))).join(','));
    return '\uFEFF' + [header, ...rows].join('\r\n') + '\r\n';
  }

  const recordKey = row => JSON.stringify([row.date, row.platform, row.id]);
  function mergeBy(items, updates, key) {
    return [...new Map([...items, ...updates].map(item => [key(item), item])).values()];
  }

  function mergePackagedOkr(packaged, previous) {
    if (previous?.contentEdited && previous.plan) {
      const revision = packaged.planRevision ?? 0;
      const previousRevision = previous.planRevision ?? 0;
      if (previousRevision >= revision) return previous;
      const knownGroups = new Set(previous.plan.groups.map(group => group.key));
      const additions = packaged.plan.groups.filter(group =>
        group.introducedIn > previousRevision && !knownGroups.has(group.key));
      return {...previous,planRevision:revision,plan:{...previous.plan,groups:[...previous.plan.groups,...additions]}};
    }
    const actuals = new Map(previous?.krs.map(kr => [kr.id,kr.current]));
    return {...packaged,krs:packaged.krs.map(kr => ({...kr,current:actuals.has(kr.id) ? actuals.get(kr.id) : kr.current ?? null}))};
  }

  function empty() {
    return { records: [], reports: [], directions: [], okrs: [], reviews: [], workbookReviews: [],
      teamAiBudgets: [], notes: {}, rules: { ...emptyRules }, updated: '' };
  }

  const allowedStatuses = ['待测试', '测试中', '可放量', '已归档'];
  function readBackup(source) {
    let file;
    try {
      file = JSON.parse(source);
    } catch {
      throw new Error('请选择此看板导出的 JSON 备份文件。');
    }
    if (file?.version !== 1 || !file.workspace) throw new Error('备份版本无法识别。');
    const data = file.workspace;
    const cleaned = empty();
    const str = (v, max = 4000) => typeof v === 'string' ? v.trim().slice(0, max) : '';
    const list = value => Array.isArray(value) ? value.filter(Boolean) : [];
    const lines = value => list(value).map(text => str(text)).filter(Boolean);
    const titled = value => list(value).map(entry => ({title:str(entry.title,140),text:str(entry.text)})).filter(entry => entry.title && entry.text);
    const validMonth = value => /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
    const nonnegative = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    const positiveInteger = v => Number.isInteger(v) && v > 0;
    for (const key of ['records', 'directions', 'okrs', 'reviews']) {
      if (!Array.isArray(data[key])) throw new Error('备份文件缺少项目数据。');
    }
    cleaned.records = data.records.map((row, index) => importRecord(row ?? {}, index + 1));
    cleaned.directions = data.directions.map(item => {
      if (!item?.id || !validMonth(item.month) || !str(item.name) || !nonnegative(item.plan) || !nonnegative(item.done)) {
        throw new Error('备份中的产出方向字段有误。');
      }
      return { id: str(item.id), month: item.month, name: str(item.name, 80), owner: str(item.owner, 40),
        plan: item.plan, done: item.done, status: allowedStatuses.includes(item.status) ? item.status : '待测试',
        brief: str(item.brief), url: safeUrl(item.url) };
    });
    cleaned.okrs = data.okrs.map(item => {
      const plan = item?.plan && Array.isArray(item.plan.groups) ? {
        description:str(item.plan.description),context:titled(item.plan.context),
        groups:list(item.plan.groups).map(group => ({
          key:str(group.key,80),title:str(group.title,140),notes:lines(group.notes),
          ...(positiveInteger(group.number) ? {number:group.number} : {}),
          ...(positiveInteger(group.introducedIn) ? {introducedIn:group.introducedIn} : {}),
          ...(group.private === true ? {private:true} : {})
        }))
          .filter(group => group.key && group.title),
        execution:list(item.plan.execution).map((lane,index) => ({key:str(lane.key,80) || String(index + 1),
          title:str(lane.title,140),focus:str(lane.focus,200),steps:titled(lane.steps)})).filter(lane => lane.title)
      } : null;
      if (!item?.id || !validMonth(item.month) || !str(item.title) || !Array.isArray(item.krs) || (!item.krs.length && !plan)) {
        throw new Error('备份中的 OKR 字段有误。');
      }
      const krs = item.krs.map(kr => {
        if (!str(kr?.title) || !nonnegative(kr.target) || (kr.current !== null && !nonnegative(kr.current))) {
          throw new Error('备份中的关键结果字段有误。');
        }
        const id = str(kr.id, 80);
        return { ...(id ? {id} : {}), title: str(kr.title, 140), unit: str(kr.unit, 12), target: kr.target, current: kr.current,
          op: kr.op === 'lte' ? 'lte' : 'gte', ...(plan ? {group:str(kr.group,80),baseline:str(kr.baseline,200)} : {}) };
      });
      return { id: str(item.id), month: item.month, title: str(item.title, 100), owner: str(item.owner, 40), krs,
        ...(plan ? {plan,contentEdited:item.contentEdited === true} : {}),
        ...(plan && positiveInteger(item.planRevision) ? {planRevision:item.planRevision} : {}) };
    });
    cleaned.workbookReviews = list(data.workbookReviews).map(item => ({
      reportId:str(item.reportId,120),roiNote:str(item.roiNote),
      sections:list(item.sections).map(section => ({title:str(section.title,140),items:lines(section.items),
        ...(str(section.key,80) ? {key:str(section.key,80)} : {})}))
        .filter(section => section.title && section.items.length)
    })).filter(item => item.reportId);
    cleaned.teamAiBudgets = list(data.teamAiBudgets).map(item => {
      if (!validMonth(item.month) || !nonnegative(item.total)) throw new Error('备份中的团队 AI 预算有误。');
      const allocations = list(item.allocations).map(entry => {
        const owner = str(entry.owner,80);
        const resource = str(entry.resource,80);
        if (!owner || !resource || !Number.isSafeInteger(entry.quantity) || entry.quantity < 0) {
          throw new Error('备份中的团队 AI 预算采购明细有误。');
        }
        return {owner,resource,quantity:entry.quantity};
      });
      return {month:item.month,total:item.total,description:str(item.description),allocations};
    });
    cleaned.reviews = data.reviews.map(item => {
      if (!item || !['week', 'month'].includes(item.mode) || typeof item.key !== 'string' ||
        (item.mode === 'month' ? !validMonth(item.key) : !/^\d{4}-\d{2}-\d{2}$/.test(item.key) || Number.isNaN(+dateOf(item.key)) || dayKey(dateOf(item.key)) !== item.key)) {
        throw new Error('备份中的复盘日期有误。');
      }
      return { mode: item.mode, key: item.key, conclusion: str(item.conclusion), actions: str(item.actions), url: safeUrl(item.url) };
    });
    cleaned.notes = Object.fromEntries(Object.entries(data.notes ?? {}).filter(([, value]) => value && typeof value === 'object')
      .map(([key, value]) => [key, { hook: str(value.hook, 300), insight: str(value.insight), url: safeUrl(value.url) }]));
    for (const mode of Object.keys(modes)) {
      const rule = data.rules?.[mode];
      const spend = nonnegative(rule?.spend) ? rule.spend : null;
      const paidCost = nonnegative(rule?.paidCost) ? rule.paidCost : null;
      if (spend !== null || paidCost !== null) cleaned.rules[mode] = {spend,paidCost};
    }
    return cleaned;
  }

  return { launch, dayOneFloor, effectiveMaterialRule, modes, platforms, emptyRules, dayKey, shift, days, today, keyFor, period, previous, projectRange, periodLabel, shortDay,
    periodChoices, buckets, filter, stats, groupCreatives, platformMix, hit, meetsDayOne, isEffectiveMaterial, sorted, isCreative, spendTop15,
    safeUrl, csvRows, readCsv, writeCsv, csvCell,
    recordKey, mergeBy, mergePackagedOkr, empty, readBackup, allowedStatuses };
})();
