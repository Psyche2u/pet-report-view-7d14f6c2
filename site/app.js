'use strict';

const view = document.querySelector('#view');
const main = document.querySelector('#main');
const dialog = document.querySelector('#modal');
const toast = document.querySelector('#toast');
const announcements = document.querySelector('#announcements');
const data = PetData;
const reporting = PetReports;
const readOnly = document.body.classList.contains('read-only');
const editActions = new Set(['import','template','restore','export-all','export-backup','export-period','export-direction',
  'add-direction','edit-direction','add-okr','edit-okr','add-kr','remove-kr','edit-review','edit-note','rules',
  'edit-workbook-review','edit-okr-intro','edit-okr-group','edit-okr-execution','edit-team-ai-budget','publish-viewer',
  'edit-public-review','edit-public-kr','retry-auto-sync']);
const storageKey = 'pet-review.v1.actual';
const publicationHost = 'https://pet-creative-review-live.secretchant10.chatgpt.site';
const publicationApi = publicationHost + '/api/workspace';
const liveEditor = !readOnly && location.origin === 'https://pet-creative-review.secretchant10.chatgpt.site';
const liveViewer = readOnly && location.origin === 'https://psyche2u.github.io' &&
  location.pathname.startsWith('/pet-report-view-7d14f6c2/');
const heroAsset = 'assets/hero.webp';
const launchLabel = new Intl.DateTimeFormat('zh-CN',{dateStyle:'long',timeZone:'UTC'}).format(new Date(data.launch));
const pages = {
  overview: '投放总览', library: '爆款素材库', production: '素材产出方向',
  review: '周月复盘', okr: '月度 OKR', data: readOnly ? '报表来源' : '数据管理'
};
const rangeModes = { week: '按周', month: '按月', quarter: '按季度', report: '按报表' };
const defaultModes = { overview: 'month', library: 'month', review: 'month' };
const libraryPageSize = 15;
const has = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
const hashPage = () => has(pages, location.hash.slice(1)) ? location.hash.slice(1) : 'overview';
function load(fallback) {
  if (readOnly) return fallback;
  try {
    const value = localStorage.getItem(storageKey);
    return value === null ? fallback : JSON.parse(value);
  } catch {
    return fallback;
  }
}

const embedded = document.querySelector('#embedded-workspace');
const supplied = embedded ? JSON.parse(embedded.textContent) : null;
const packagedReports = supplied?.reports ?? (typeof PetInitialReports === 'undefined' ? [] : PetInitialReports);
const packagedOkrs = supplied?.okrs ?? (readOnly ? [] : JSON.parse(document.querySelector('#private-okr-plans')?.textContent ?? '[]'));
const packagedTeamAiBudgets = readOnly ? [] : JSON.parse(document.querySelector('#private-team-ai-budgets')?.textContent ?? '[]');
const packagedReviews = supplied?.reviews ?? (readOnly ? [] : JSON.parse(document.querySelector('#private-written-reviews')?.textContent ?? '[]'));
const privateReview = readOnly ? null : JSON.parse(document.querySelector('#private-workbook-review')?.textContent ?? 'null');
const reviewKey = item => item.mode + '|' + item.key;
const withdrawn = JSON.parse(document.querySelector('#withdrawn-sources')?.textContent ?? '{}');
const withdrawnFiles = Array.isArray(withdrawn) ? withdrawn : withdrawn.files ?? [];
const withdrawnDates = new Set(withdrawn.dates ?? []);
const replacedReports = new Set(withdrawn.reports ?? []);
const isWithdrawnFile = name => withdrawnFiles.some(suffix => String(name ?? '').endsWith(suffix));
const isWithdrawnRecord = row => withdrawnDates.has(row.date);
const isWithdrawnReport = report => replacedReports.has(report.id) ||
  isWithdrawnFile(report.fileName) || (report.start === report.end && withdrawnDates.has(report.start));
const hasWithdrawnData = ws => ws.records.some(isWithdrawnRecord) || reporting.reports(ws).some(isWithdrawnReport);

function hydrate(saved) {
  const rules = Object.fromEntries(Object.keys(data.emptyRules).map(mode => {
    const rule = saved.rules?.[mode];
    const spend = saved.customRules ? rule?.spend ?? null : null;
    const paidCost = saved.customRules ? rule?.paidCost ?? null : null;
    return [mode,spend == null && paidCost == null ? null : {spend,paidCost}];
  }));
  const packaged = packagedReports.filter(report => !isWithdrawnReport(report));
  const retained = reporting.reports(saved).filter(report => !isWithdrawnReport(report) && !packaged.some(item =>
    item.id === report.id && item.fileName === report.fileName && item.metricVersion > (report.metricVersion ?? 1)));
  const localOkrs = saved.okrs ?? [];
  const plans = packagedOkrs.map(item => data.mergePackagedOkr(item,localOkrs.find(objective => objective.id === item.id)));
  return { ...saved, rules, records:saved.records.filter(row => !isWithdrawnRecord(row)),
    okrs:data.mergeBy(localOkrs,plans,item => item.id), reviews:data.mergeBy(packagedReviews,saved.reviews ?? [],reviewKey),
    workbookReviews:saved.workbookReviews ?? [], teamAiBudgets:data.mergeBy(packagedTeamAiBudgets,saved.teamAiBudgets ?? [],item => item.month),
    reports:data.mergeBy(packaged,retained,report => report.id).map(report =>
    report.cutoff === undefined && /\d点\d/.test(report.fileName) ? reporting.restore([report])[0] : report) };
}

function publicWorkspace(value) {
  return {...data.empty(), reports:value?.reports ?? [], records:value?.records ?? [], directions:value?.directions ?? [],
    reviews:value?.reviews ?? [], workbookReviews:value?.workbookReviews ?? [], okrs:value?.okrs ?? [],
    teamAiBudgets:value?.teamAiBudgets ?? [], notes:value?.notes ?? {}};
}

const savedWorkspace = load(readOnly ? publicWorkspace(supplied) : data.empty());
let workspace = hydrate(savedWorkspace);
let unsavedWorkspace = false;
if (hasWithdrawnData(savedWorkspace)) unsavedWorkspace = !persist(workspace);
const state = {
  page: hashPage(), modes: { ...defaultModes },
  keys: {},
  platform: 'all', reviewPlatform: 'all', libraryPlatform: 'all', direction: 'all',
  compare: true, overviewSearch: '', overviewSort: 'spend', overviewLimit: 8, overviewEffectiveOnly: false,
  librarySearch: '', librarySort: 'spend', libraryLimit: libraryPageSize, libraryList:'candidates', productionStatus:'all',
  productionPlatform:'all', primaryDirection:'', directionDimension:'topic'
};
const current = () => workspace;
const latestOkrMonth = ws => [...ws.okrs,...ws.teamAiBudgets].map(item => item.month).sort().at(-1);

function persist(value) {
  if (readOnly) return false;
  try {
    const importedReports = reporting.reports(value).filter(report => !packagedReports.includes(report));
    localStorage.setItem(storageKey, JSON.stringify({...value,reports:importedReports}));
    return true;
  } catch {
    return false;
  }
}

function setDates(primaryDate) {
  const latest = primaryDate || reporting.newestDate(workspace) || data.today();
  const first = latest >= data.launch ? latest : data.launch;
  for (const mode of Object.keys(data.modes)) state.keys[mode] = data.keyFor(mode, first);
  state.keys.report = latestReports()[0]?.id ?? '';
  state.keys.okr = latestOkrMonth(workspace) ?? state.keys.month;
}
setDates();

function resetFilters(primaryDate) {
  state.platform = state.reviewPlatform = state.libraryPlatform = state.direction = state.productionStatus = state.productionPlatform = 'all';
  state.primaryDirection = '';
  state.directionDimension = 'topic';
  state.overviewSearch = state.librarySearch = '';
  state.overviewEffectiveOnly = false;
  state.overviewLimit = 8;
  state.libraryLimit = libraryPageSize;
  state.libraryList = 'candidates';
  for (const page of ['overview','library']) {
    if (state.modes[page] === 'report') state.modes[page] = 'month';
  }
  setDates(primaryDate);
}

function changeWorkspace(change,{autoPublish = true} = {}) {
  const base = unsavedWorkspace ? workspace : hydrate(load(workspace));
  workspace = hydrate({ ...change(base), updated:new Date().toISOString() });
  if (liveEditor && autoPublish) {
    const event = collectPublicationEdits(base,workspace);
    if (event) workspace.pendingAutoSync = [...(base.pendingAutoSync ?? []),event];
  }
  unsavedWorkspace = !persist(workspace);
  if (liveEditor && !unsavedWorkspace && workspace.pendingAutoSync?.length) {
    queueMicrotask(() => flushAutoSync(true));
  }
  return !unsavedWorkspace;
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, character =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const icon = (name, className = '') => `<svg class="icon ${className}" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const button = (label, action, { style = '', symbol = '', id = '', value = '', className = '' } = {}) =>
  readOnly && editActions.has(action) ? '' :
    `<button type="button" class="button ${style} ${className}" data-action="${action}"${id ? ` id="${escape(id)}"` : ''}${value ? ` data-value="${escape(value)}"` : ''}>${symbol ? icon(symbol) : ''}${escape(label)}</button>`;
const external = (label, url, style = 'text') => data.safeUrl(url) ?
  `<a class="button ${style}" href="${escape(data.safeUrl(url))}" target="_blank" rel="noopener noreferrer">${icon('link')}${escape(label)}</a>` : '';
const formatter = new Map();
function num(value, digits = 0) {
  if (value === null || value === undefined) return '—';
  if (!formatter.has(digits)) formatter.set(digits, new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  }));
  return formatter.get(digits).format(value);
}
const money = (value, digits = 0) => value == null ? '—' : '¥' + num(value, digits);
const shortMoney = value => value == null ? '—' : value >= 10000 ? '¥' + num(value / 10000, value >= 1000000 ? 0 : 2) + '万' : money(value);
const pct = (ratio, digits = 2) => ratio == null ? '—' : num(ratio * 100, digits) + '%';
const notable = amount => Number.isInteger(amount) ? num(amount) : num(amount, 2).replace(/0$/, '');
const rangeText = range => range.start.replaceAll('-', '.') + ' – ' + range.end.replaceAll('-', '.');
const roiValue = item => item.reportRoi ?? item.roi;
const floorLabel = pct(data.dayOneFloor,0);
const effectiveMaterialLabel = `有效素材需消耗大于 ${money(data.effectiveMaterialRule.spend)}，且付费次数至少 ${num(data.effectiveMaterialRule.paidCount)} 次。`;
function assessment(roi) {
  if (roi == null) return '<span class="change">待补首日</span>';
  const passed = data.meetsDayOne(roi);
  return `<span class="change ${passed ? 'good' : 'bad'}">${passed ? '首日达标' : '低于底线'}</span>`;
}
function latestReports() { return reporting.activeReports(current()).sort(reporting.sortReports); }
function modeOptions(page, regular) {
  return page !== 'review' && latestReports().length ? [...regular,'report'] : regular;
}
function selection(page) {
  const mode = state.modes[page];
  const exact = mode === 'report' ? latestReports().find(item => item.id === state.keys.report) ?? latestReports()[0] : null;
  const resolved = mode === 'report' && !exact ? 'month' : mode;
  const key = exact ? exact.id : state.keys[resolved];
  const range = exact ? { start:exact.start,end:exact.end } : data.projectRange(data.period(resolved,key));
  const platform = state[{ overview:'platform',library:'libraryPlatform',review:'reviewPlatform' }[page]];
  const scope = reporting.select(current(),range,platform,exact?.id);
  return { ...scope, mode:resolved,key,range,exact,platform, native:scope.reports.length > 0 || scope.excluded.length > 0 };
}
const scopeTitle = scope => scope.exact ? reporting.reportLabel(scope.exact,true) : rangeText(scope.range);
function overviewRange(scope) {
  const [report] = scope.reports;
  if (scope.exact) return scopeTitle(scope);
  if (scope.reports.length === 1 && scope.rows.length === report.rows.length) return reporting.dayLabel(report,true) + ' · 报表覆盖';
  const last = scope.reports.at(-1);
  return scopeTitle(scope) + (last?.cutoff ? ' · ' + reporting.dayLabel(last) : '');
}
const ruleMode = scope => scope.mode !== 'report' ? scope.mode : data.days(scope.range.start,scope.range.end) <= 7 ? 'week' : 'month';
const metricDefinitions = [
  { key: 'spend', name: '素材消耗', icon: 'wallet', tint: '', get: item => item.count ? item.spend : null,
    fmt: value => value >= 10000000 ? shortMoney(value) : money(value) },
  { key: 'dayOneRoi', name: '首日付费 ROI', icon: 'target', tint: 'mint', get: item => item.dayOneRoi, fmt: pct, points: true },
  { key: 'paidCost', name: '平均每次付费成本', icon: 'coin', tint: 'peach', get: item => item.paidCost, fmt: value => money(value,2), lower: true },
  { key: 'ctr', name: '点击率 CTR', icon: 'pointer', tint: 'rose', get: item => item.ctr, fmt: pct, points: true }
];

function select(label, id, choices, value, { symbol = '', className = '' } = {}) {
  return `<label class="field-select ${symbol ? 'has-leading' : ''} ${className}">
    <span class="sr-only">${escape(label)}</span>
    ${symbol ? icon(symbol, 'select-leading') : ''}
    <select id="${id}" data-field="${id}">${choices.map(([key, text]) =>
      `<option value="${escape(key)}"${key === value ? ' selected' : ''}>${escape(text)}</option>`).join('')}</select>${icon('chevron', 'select-chevron')}
  </label>`;
}

function modeSelector(page, modes = ['week', 'month']) {
  return `<div class="segmented" role="group" aria-label="统计粒度">${modeOptions(page,modes).map(mode =>
    `<button type="button" id="grain-${mode}" data-action="grain" data-value="${mode}" aria-pressed="${state.modes[page] === mode}">${rangeModes[mode]}</button>`
  ).join('')}</div>`;
}

function periodSelector(mode, key = mode) {
  const selected = state.keys[key];
  if (mode === 'report') {
    const items = latestReports();
    return select('选择报表','period-report',items.map(item => [item.id,reporting.reportLabel(item,true)]),
      selected || items[0]?.id,{ symbol:'calendar',className:'period-select report-select' });
  }
  const editable = ['production','okr','review'].includes(state.page);
  const extraPeriods = key === 'okr' ? current().teamAiBudgets.map(item => item.month)
    : state.page === 'review' ? availableWorkbookReviews().map(review => data.keyFor(mode,review.archive.end)) : [];
  const items = data.periodChoices(mode, current(), selected, editable, extraPeriods);
  return select('选择周期', 'period-' + key, items.map(period => [period, data.periodLabel(mode, period)]), selected,
    { symbol: 'calendar', className: 'period-select' });
}

function platformSelector(id, value) {
  const list = reporting.platforms(current()).sort((a,b) => {
    const first = Object.keys(data.platforms);
    return (first.indexOf(a) + 4) % 4 - (first.indexOf(b) + 4) % 4 || a.localeCompare(b, 'zh-CN');
  });
  return select('投放平台', id, [['all',latestReports().length ? '全部来源' : '全部平台'], ...list.map(name => [name,reporting.platformLabel(name)])], value, { symbol: 'filter' });
}

function search(id, value) {
  return `<label class="search">${icon('search')}<span class="sr-only">搜索素材</span><input type="search" id="${id}" data-search="${id}" autocomplete="off" value="${escape(value)}" placeholder="搜索素材名称 / ID"></label>`;
}

const sortOptions = [['spend','消耗最高'],['dayOneRoi','首日 ROI 最高'],['paidCost','付费成本最低'],['roi','7 日 ROI 最高'],['ctr','点击率最高']];
function sortSelector(id, value) {
  return select('排序方式',id,sortOptions,value);
}

function pageTitle(name, description, symbol) {
  return `<div class="page-title"><span class="page-emblem">${icon(symbol)}</span><div><h1>${name}</h1><p>${description}</p></div></div>`;
}

function empty({ heading, note, symbol = 'image', cta = '', style = '', level = 2 }) {
  return `<div class="empty ${style}">${icon(symbol)}<h${level}>${heading}</h${level}><p>${note}</p>${cta}</div>`;
}

function changeBadge(metric, value, old) {
  if (value === null || old === null || (!metric.points && old === 0)) return '<span>暂无上期对比</span>';
  const raw = metric.points ? (value - old) * 100 : (value / old - 1) * 100;
  const variation = Number(raw.toFixed(metric.points ? 2 : 1));
  if (variation === 0) return '<span class="change">持平</span>';
  const improved = metric.lower ? variation < 0 : variation > 0;
  return `<span class="change ${improved ? 'good' : 'bad'}">${icon(variation > 0 ? 'up' : 'down')}${variation > 0 ? '+' : '−'}${num(Math.abs(variation), metric.points ? 2 : 1)}${metric.points ? ' pp' : '%'}</span>`;
}

function comparisonCaption(mode) { return mode === 'week' ? '较上周' : '较上月'; }

function kpiCards(active, prior, mode) {
  return `<div class="stats-grid">${metricDefinitions.map(metric => {
    const value = metric.get(active);
    const old = metric.get(prior);
    const available = value !== null && old !== null && (metric.points || old > 0);
    return `<article class="stat"><div class="stat-top"><span class="stat-icon ${metric.tint}">${icon(metric.icon)}</span><span class="stat-label">${metric.name}</span></div>
        <p class="stat-value">${metric.fmt(value)}</p><div class="stat-bottom">${metric.key === 'dayOneRoi' ?
          assessment(value) + '<span>底线 ≥ ' + floorLabel + '</span>' : state.compare ?
          changeBadge(metric, value, old) + (available ? `<span>${comparisonCaption(mode)}</span>` : '') :
          `<span>${mode === 'week' ? '本周' : '本月'}</span>`}</div></article>`;
  }).join('')}</div>`;
}

function reportKpis(scope) {
  const summary = reporting.totals(scope);
  const hasRows = scope.rows.length > 0;
  const exact = scope.reports.length === 1 && scope.reports[0].rows.length === scope.rows.length ? scope.reports[0] : null;
  const items = data.groupCreatives(scope.rows);
  const halfDay = exact?.kind === 'unrestricted';
  const tencent = scope.reports.filter(report => report.kind === 'tencent');
  const tencentOnly = tencent.length === 1 && scope.rows.filter(row => row.dayOneRevenue != null).length === 0;
  const dayOneRoi = tencentOnly ? reporting.totals({rows:tencent[0].rows,reports:tencent}).dayOneRoi : summary.dayOneRoi;
  const assessedSource = tencentOnly ? (exact ? '综合归因' : reporting.dayLabel(tencent[0]) + ' 腾讯') : '';
  const fourth = scope.exact?.kind === 'tencent' ? ['付费次数',num(summary.paidCount),'pointer','rose','报表统计'] :
    halfDay ? ['注册数',num(summary.registrations),'pointer','rose','原报表注册数'] :
      ['首日达标素材',dayOneRoi !== null ? num(items.filter(item => data.meetsDayOne(item.dayOneRoi)).length) : '—','flame','rose','按素材 ID 去重'];
  const cards = [
    ['素材消耗',hasRows ? money(summary.spend,2) : '—','wallet','',exact?.cutoff ? '截至 ' + exact.cutoff : exact?.partial ? '上半天' : '已导入区间'],
    ['首日付费 ROI',pct(dayOneRoi),'target','mint',assessment(dayOneRoi) + '<span>底线 ≥ ' + floorLabel + (assessedSource ? ' · ' + assessedSource : '') + '</span>'],
    [halfDay ? '付费成本' : '平均每次付费成本',money(summary.paidCost,2),'coin','peach',
      halfDay ? '不限报表值' : (assessedSource && !exact ? assessedSource + ' · ' : '') + '消耗 ÷ 付费次数'],
    fourth
  ];
  return `<div class="stats-grid report-stats">${cards.map(([name,value,symbol,tint,detail]) =>
    `<article class="stat"><div class="stat-top"><span class="stat-icon ${tint}">${icon(symbol)}</span><span class="stat-label">${name}</span></div>
      <p class="stat-value">${value}</p><div class="stat-bottom">${detail.startsWith('<') ? detail : '<span>' + detail + '</span>'}</div></article>`).join('')}</div>`;
}

function reportPanel(scope, lead = '') {
  const total = reporting.totals(scope);
  const dailyCount = scope.rows.length - scope.reports.reduce((sum,report) => sum + report.rows.length,0);
  const coverage = scope.reports.map(report => {
    const s = reporting.totals({rows:report.rows,reports:[report]});
    const roi = [['首日',s.dayOneRoi],['3 日',s.dayThreeRoi],['7 日',s.reportRoi]]
      .filter(([,value]) => value != null).map(([label,value]) => label + ' ' + pct(value)).join(' / ');
    const detail = report.kind === 'tencent' ? '付费 ROI ' + (roi || '—') + ' · 平均每次付费成本 ' + money(s.paidCost,2) :
      '付费成本 ' + money(s.paidCost,2) + ' · 注册 ' + num(s.registrations) + ' · 注册成本 ' + money(s.registrationCost,2);
    return `<li class="report-source"><div class="source-row"><div><strong>${reporting.reportLabel(report)}</strong><p>${detail}</p></div>
      <div class="source-values"><strong>${money(s.spend,2)}</strong>${scope.exact ? '' :
        button('查看报表','focus-report',{style:'text small',value:report.id})}</div></div>
      <div class="source-track" aria-hidden="true"><span style="width:${total.spend > 0 ? Math.max(0, Math.min(100,100 * s.spend / total.spend)) : 0}%"></span></div></li>`;
  }).join('');
  const excluded = scope.excluded.map(({report,crossBoundary}) =>
    `<div class="coverage-note"><div><strong>${reporting.reportLabel(report)}</strong>
      <p>${crossBoundary ? '区间跨出所选周期，需在原区间查看。' : '与已计入的报表区间重叠。'}</p></div>
      ${button('查看报表','focus-report',{style:'text small',value:report.id})}</div>`).join('');
  return `<section class="panel coverage-panel"><div class="panel-head"><div><h2>报表覆盖</h2>
    <p>${lead || '金额按已导入区间统计'}</p></div></div><div class="coverage-body">
    ${coverage ? `<ul class="report-sources">${coverage}</ul>` : ''}
    ${dailyCount > 0 ? `<p class="coverage-foot">另计入 ${num(dailyCount)} 条逐日素材记录。</p>` : ''}
    ${excluded}${scope.overriddenDays ? `<p class="coverage-foot">${num(scope.overriddenDays)} 条逐日记录与原始报表重叠，本次使用报表汇总。</p>` : ''}
    ${scope.reports.some(report => report.start !== report.end) ? '<p class="coverage-foot">多日区间为整段汇总。逐日趋势需要按天导出的明细。</p>' : ''}
    </div></section>`;
}

function linePath(points) {
  return points.map(([x, y], index) => {
    if (!index) return 'M ' + x + ' ' + y;
    const [px, py] = points[index - 1];
    const middle = (px + x) / 2;
    return ' C ' + middle + ' ' + py + ' ' + middle + ' ' + y + ' ' + x + ' ' + y;
  }).join('');
}

function chart(rows, oldRows, mode, range, previous) {
  const applied = data.buckets(mode, range);
  const preceding = data.buckets(mode, previous);
  const daily = applied.map(item => data.stats(data.filter(rows, item)).spend);
  const prior = preceding.map(item => data.stats(data.filter(oldRows, item)).spend);
  const showPrevious = state.compare && oldRows.length > 0;
  const legend = rows.length ? `<div class="chart-legend"><span><i></i>本期</span>${showPrevious ?
    '<span class="previous"><i></i>上期</span>' : ''}</div>` : '';
  const header = `<div class="panel-head"><div><h2>消耗趋势</h2><p>${mode === 'week' ? '按日汇总' : '按自然周汇总 · 跨月周仅计本月'}</p></div>${legend}</div>`;
  if (!rows.length) return `<section class="panel">${header}${empty({ heading: '暂无趋势数据', note: '选择其他周期或导入该周期的投放明细。', symbol: 'trend', style: 'small', level: 3 })}</section>`;

  const maximum = Math.max(1, ...daily, ...(showPrevious ? prior : []));
  const power = Math.pow(10, Math.floor(Math.log10(maximum / 4)));
  const step = ([1, 2, 2.5, 5, 10].find(factor => factor * power >= maximum / 4) ?? 10) * power;
  const top = step * 4;
  const xAt = index => 30 + (index / Math.max(1, applied.length - 1)) * 580;
  const yAt = value => (1 - value / top) * 180;
  const points = daily.map((value, index) => [xAt(index), yAt(value)]);
  const oldPoints = prior.slice(0, applied.length).map((value, index) => [xAt(index), yAt(value)]);
  const grid = [0, 1, 2, 3, 4].map(index => `<line class="chart-grid" x1="0" x2="640" y1="${index * 45}" y2="${index * 45}"/>`).join('');
  const axis = [4, 3, 2, 1, 0].map(index => {
    const value = index * step;
    const label = value >= 10000 ? notable(value / 10000) + '万' : Number.isInteger(value) ? num(value) : notable(value);
    return `<span>${label}</span>`;
  }).join('');
  const xLabels = applied.map((item, index) =>
    `<span style="left:${xAt(index) / 6.4}%">${data.shortDay(item.start)}</span>`).join('');
  const accessiblePoints = points.map(([x, y], index) => {
    const bucket = applied[index];
    const dateLabel = data.shortDay(bucket.start) + (bucket.start === bucket.end ? '' : '–' + data.shortDay(bucket.end));
    const currentLabel = dateLabel + ' 消耗 ' + money(daily[index]);
    const old = showPrevious && prior[index] !== undefined ? '，上期对应区间 ' + money(prior[index]) : '';
    return `<span class="chart-point" role="img" aria-label="${currentLabel + old}" tabindex="0" style="left:${x / 6.4}%;top:${y / 1.8}%">
      <i aria-hidden="true"></i><span aria-hidden="true">${currentLabel}</span></span>`;
  }).join('');
  const currentPath = linePath(points);
  const area = currentPath + ' L ' + points.at(-1)[0] + ' 180 L ' + points[0][0] + ' 180 Z';
  return `<section class="panel">${header}<div class="trend-body"><div class="trend-graph">
    <div class="axis-values" aria-hidden="true">${axis}</div><div class="chart-main">
      <svg class="chart-svg" viewBox="0 0 640 180" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="area-color" x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop offset="0" stop-color="#ab88ff" stop-opacity=".37"/><stop offset="1" stop-color="#e5dafa" stop-opacity=".27"/></linearGradient></defs>
        ${grid}<path d="${area}" fill="url(#area-color)"/>
        ${showPrevious ? `<path class="chart-line chart-previous" d="${linePath(oldPoints)}"/>` : ''}
        <path class="chart-line" d="${currentPath}"/>
      </svg><div style="position:absolute;inset:0 0 1.12rem">${accessiblePoints}</div><div class="axis-dates" aria-hidden="true">${xLabels}</div>
    </div></div></div></section>`;
}

function platformMix(rows, stats, native = false) {
  const mix = data.platformMix(rows);
  const extras = ['#7aa3dc','#df89a6','#b790d5','#8aae74','#e89483'];
  let position = 0;
  const entries = mix.map(([name, spend], index) => {
    const color = has(data.platforms, name) ? data.platforms[name].color : extras[index % extras.length];
    const ratio = spend / stats.spend;
    const start = position * 100;
    position += ratio;
    return { name:reporting.platformLabel(name), spend, color, ratio, segment: color + ' ' + start + '% ' + position * 100 + '%' };
  });
  const note = rows.some(row => row.platform === '不限报表') ? '不限报表按来源单列' : '按消耗金额占比';
  return `<section class="panel"><div class="panel-head tight"><div><h2>${native ? '来源消耗分布' : '平台消耗分布'}</h2><p>${note}</p></div></div>
    ${entries.length ? `<div class="mix-body"><div class="donut" style="--slices:conic-gradient(${entries.map(item => item.segment).join(',')})" aria-hidden="true">
      <div class="donut-center"><span>总消耗</span><strong>${shortMoney(stats.spend)}</strong></div></div>
      <ul class="mix-list">${entries.map(item => `<li><span class="mix-dot" style="--dot:${item.color}"></span><span class="mix-name" title="${escape(item.name)}">${escape(item.name)}</span>
        <span class="mix-money">${shortMoney(item.spend)}</span><strong>${pct(item.ratio, 1)}</strong></li>`).join('')}</ul></div>` :
      empty({ heading: '暂无平台消耗', note: '该统计范围内没有消耗记录。', symbol: 'wallet', style: 'small', level: 3 })}</section>`;
}

function coverName(item) {
  return data.safeUrl(item.cover);
}
function materialImage(item, css = 'thumb', slot = '', eager = false) {
  const url = coverName(item);
  return `<span class="${css}">
    ${icon(item.url ? 'video' : 'image')}${url ? `<img src="${escape(url)}" alt=""${eager ? '' : ' loading="lazy"'} referrerpolicy="no-referrer">` : ''}${slot}</span>`;
}
function channels(item) {
  const appearance = { '巨量引擎': 'douyin', '腾讯广告': 'tencent', '腾讯广告3.0': 'tencent', '快手磁力': 'kuaishou' };
  return `<span class="channel-pills">${item.channels.map(platform =>
    `<span class="channel-pill ${has(appearance, platform) ? appearance[platform] : 'neutral'}">${escape(reporting.platformLabel(platform))}</span>`).join('')}</span>`;
}
const includesTerm = (item, term) => [item.name,item.id,item.direction].some(s => s.toLocaleLowerCase().includes(term.trim().toLocaleLowerCase()));
function effectiveMaterialBadge(item) {
  return data.isEffectiveMaterial(item) ? pill('有效','mint') : pill('未达条件');
}
function overviewMaterials(scope) {
  const matching = data.groupCreatives(scope.rows).filter(item => data.isCreative(item) && includesTerm(item,state.overviewSearch));
  const effective = matching.filter(data.isEffectiveMaterial);
  return { items:data.sorted(state.overviewEffectiveOnly ? effective : matching,state.overviewSort),
    total:matching.length,effective:effective.length };
}
function rowMarkup(item, halfDay, showDayThree) {
  const primary = reporting.classifyCreative(item)?.primary;
  const direction = primary === 'fake副玩法' ? 'fake' : primary;
  const source = creativeVideoSource(item);
  const thumbnail = materialImage({cover:item.cover,url:source});
  const preview = source ? `<button class="material-play" type="button" data-action="creative-video" data-value="${escape(item.id)}"
    aria-label="播放 ${escape(item.name)}" aria-haspopup="dialog" title="播放素材">${thumbnail}</button>` : thumbnail;
  return `<tr>
    <td><div class="material-cell">${preview}
      <button class="material-details" type="button" data-action="creative" data-value="${escape(item.id)}">
        <strong>${escape(item.name)}</strong><small>${escape(item.id)}</small></button></div></td>
    <td>${channels(item)}</td><td>${direction ? `<span class="direction-chip">${escape(direction)}</span>` : '—'}</td>
    <td class="align-end spend-cell">${money(item.spend,2)}</td>
    <td class="align-end">${num(item.paidCount)}</td><td>${effectiveMaterialBadge(item)}</td>
    <td class="align-end"><span class="table-assessment">${pct(item.dayOneRoi)}${assessment(item.dayOneRoi)}</span></td>
    <td class="align-end">${money(item.paidCost,2)}</td>
    ${showDayThree ? `<td class="align-end">${pct(item.dayThreeRoi)}</td>` : ''}
    <td class="align-end">${halfDay ? num(item.registrations) : pct(roiValue(item))}</td></tr>`;
}
function overviewTable(scope) {
  const { items:creatives,total,effective } = overviewMaterials(scope);
  const halfDay = scope.reports.length === 1 && scope.reports[0].kind === 'unrestricted' && scope.rows.length === scope.reports[0].rows.length;
  const showDayThree = scope.rows.some(row => row.dayThreeRoiReported != null);
  const foot = halfDay ? '付费成本采用不限报表原值。' :
    '首日底线 ≥ ' + floorLabel + '。按付费次数计算的平均成本为消耗 ÷ 付费次数。';
  return `<section class="panel table-panel"><div class="panel-head"><div><h2>素材表现榜</h2><p>共 ${num(total)} 条素材 · ${num(effective)} 条有效</p>
    <p>${effectiveMaterialLabel}</p></div><div class="controls">${search('overviewSearch', state.overviewSearch)}${sortSelector('overviewSort', state.overviewSort)}
    <label class="check-chip"><input type="checkbox" id="overviewEffectiveOnly" data-field="overviewEffectiveOnly"${state.overviewEffectiveOnly ? ' checked' : ''}>仅看有效素材</label></div></div>
    ${creatives.length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="素材表现榜">
      <table class="report-table"><thead><tr><th scope="col">素材</th><th scope="col">${scope.native ? '来源' : '平台'}</th><th scope="col">一级方向</th><th scope="col" class="align-end">消耗</th>
      <th scope="col" class="align-end">付费次数</th><th scope="col">有效素材</th>
      <th scope="col" class="align-end">首日付费 ROI</th><th scope="col" class="align-end">付费成本</th>
      ${showDayThree ? '<th scope="col" class="align-end">3 日付费 ROI</th>' : ''}
      <th scope="col" class="align-end">${halfDay ? '注册数' : scope.native ? '7 日付费 ROI' : '7 日 ROI'}</th></tr></thead>
      <tbody>${creatives.slice(0,state.overviewLimit).map(item => rowMarkup(item,halfDay,showDayThree)).join('')}</tbody></table></div>` :
      empty({ heading: '没有找到素材', note: state.overviewEffectiveOnly ? '当前范围无有效素材，可调整筛选条件。' : '调整周期、平台或搜索条件，或导入投放明细。', level: 3 })}
    <div class="table-footer">
      <span>${foot}</span>
      <div class="controls">${creatives.length > state.overviewLimit ? button('显示更多','more-overview',{style:'text small'}) : ''}
      ${creatives.length ? button(scope.native ? '导出素材汇总' : '导出投放明细','export-period',{style:'small',symbol:'download'}) : ''}
      ${button('查看爆款素材库','to-library',{style:'soft small',symbol:'flame'})}</div></div></section>`;
}

function renderOverview() {
  const scope = selection('overview');
  const { mode,key,range,rows } = scope;
  const oldRange = scope.exact ? null : data.previous(mode,key);
  const priorScope = oldRange && oldRange.end >= data.launch ? reporting.select(current(),oldRange,state.platform) : null;
  const oldRows = priorScope && !priorScope.reports.length && !priorScope.excluded.length ? priorScope.rows : [];
  const now = reporting.totals(scope);
  return `<section class="hero"><h1>萌宠项目复盘看板</h1><p>${launchLabel}开投</p>
      <img class="hero-art" src="${heroAsset}" alt="" fetchpriority="high"></section>
    <div class="section-toolbar"><div class="section-title"><h2>投放总览</h2><p>${overviewRange(scope)}</p></div>
      <div class="controls">${modeSelector('overview')}${periodSelector(mode)}${scope.exact ? '' : platformSelector('platform',state.platform)}
      ${scope.native || !priorScope ? '' : `<label class="check-chip"><input type="checkbox" id="compare" data-field="compare" ${state.compare ? 'checked' : ''}>环比</label>`}</div></div>
    ${scope.native ? reportKpis(scope) : kpiCards(now,data.stats(oldRows),mode)}
    <div class="analysis-grid">${scope.native ? reportPanel(scope) : chart(rows,oldRows,mode,range,oldRange)}${platformMix(rows,now,scope.native)}</div>
    ${overviewTable(scope)}`;
}

function creativeVideoSource(item) {
  const note = getNote(item.id);
  const override = data.safeUrl(note.url);
  return /\.(?:mp4|mov|webm|m4v)(?:$|[?#])/i.test(override) ? override : data.safeUrl(item.url);
}
function creativePreview(item, highlight = '') {
  const source = creativeVideoSource(item);
  const badge = highlight ? `<span class="hit-label">${icon('flame')}${highlight}</span>` : '';
  if (!source) return materialImage(item,'cover-image',badge + '<span class="missing-preview">暂无视频链接</span>');
  const preview = new URL(source);
  if (highlight && !preview.hash) preview.hash = 't=0.1';
  const cover = coverName(item);
  return `<div class="creative-preview">
    <video src="${escape(preview.href)}" playsinline preload="metadata"${cover ? ` poster="${escape(cover)}"` : ''}
      aria-label="${escape(item.name)}" tabindex="-1"></video>
    <button class="preview-trigger" type="button" data-action="play-preview" aria-label="播放 ${escape(item.name)}">
      <span class="preview-play">${icon('play')}</span></button>
    <div class="preview-error" data-preview-error hidden><span role="status">视频预览暂不可用</span>${external('打开原视频',source,'small')}</div>
    ${badge}</div>`;
}

function libraryCard(item, rank) {
  const note = getNote(item.id);
  const link = note.url || item.url;
  const highlight = state.libraryList === 'candidates' ? '消耗第 ' + rank + ' 名' : '第 ' + rank + ' 名';
  return `<article class="panel creative-card">${creativePreview(item,highlight)}
    <div class="creative-body"><div class="creative-meta"><span class="direction-chip">${escape(item.direction)}</span>${channels(item)}
      <span class="code">${escape(item.id)}</span></div>
      <h2>${escape(item.name)}</h2>
      <dl class="creative-stats"><div><dt>消耗</dt><dd title="${money(item.spend)}">${shortMoney(item.spend)}</dd></div>
        <div><dt>首日付费 ROI</dt><dd>${pct(item.dayOneRoi)}</dd></div><div><dt>付费成本</dt><dd>${money(item.paidCost,2)}</dd></div></dl>
      <div class="creative-foot">${assessment(item.dayOneRoi)}
      ${link && !item.url ? external('素材链接',link,'text small') : ''}
      ${button('指标与拆解','creative',{style:'soft small',value:item.id})}</div>
    </div></article>`;
}

function renderLibrary() {
  const scope = selection('library');
  const { mode,rows } = scope;
  const creatives = data.groupCreatives(rows).filter(data.isCreative);
  const applied = ruleMode(scope);
  const rule = current().rules[applied];
  const extraDirections = [...new Set(creatives.map(item => item.direction))].sort((a,b) => a.localeCompare(b, 'zh-CN'));
  const directions = state.direction === 'all' || extraDirections.includes(state.direction) ?
    extraDirections : [...extraDirections,state.direction];
  const benchmark = reporting.totals(scope).dayOneRoi;
  const top = data.spendTop15(creatives);
  const lists = {
    candidates: {label:'消耗 Top 15',items:top,rule:'按本期消耗排名'},
    qualified: {label:'首日达标',items:creatives.filter(item => data.hit(item,rule))},
    above: {label:'高于首日基准',items:benchmark === null ? [] : creatives.filter(item => item.dayOneRoi > benchmark),
      rule:benchmark === null ? '当前范围无首日 ROI 基准' : '首日付费 ROI > ' + pct(benchmark)}
  };
  const list = lists[state.libraryList];
  const shortlisted = list.items.filter(item => includesTerm(item,state.librarySearch) && (state.direction === 'all' || state.direction === item.direction));
  const hits = data.sorted(shortlisted,state.librarySort);
  const listSwitch = `<div class="segmented" role="group" aria-label="素材收录类型">
    ${Object.entries(lists).map(([value,{label}]) =>
    `<button type="button" id="library-${value}" data-action="library-list" data-value="${value}" aria-pressed="${state.libraryList === value}">${label}</button>`).join('')}</div>`;
  const qualifiedRule = ['首日付费 ROI ≥ ' + floorLabel];
  if (rule?.spend != null) qualifiedRule.push('消耗 ≥ ' + money(rule.spend));
  if (rule?.paidCost != null) qualifiedRule.push('付费成本 ≤ ' + money(rule.paidCost,2));
  return `${pageTitle('爆款素材库','点击素材画面播放原视频。','flame')}
    <div class="panel page-bar library-bar ${latestReports().length ? 'has-reports' : ''}">
      <div class="controls">${modeSelector('library',['week','month','quarter'])}${periodSelector(mode)}${scope.exact ? '' : platformSelector('libraryPlatform',state.libraryPlatform)}
      ${select('素材方向','direction',[['all','全部方向'],...directions.map(name => [name,name])],state.direction)}</div>
      ${button('达标筛选','rules',{symbol:'filter'})}</div>
    ${scope.excluded.length ? reportPanel({...scope,reports:[],rows:[]},'以下区间需要单独查看') : ''}
    ${scope.native ? `<p class="native-caption">${scope.exact ? reporting.reportLabel(scope.exact) :
      scope.reports.map(report => reporting.reportLabel(report)).join(' · ') || '所选周期内暂无完整报表'}</p>` : ''}
    <div class="section-toolbar sort-bar"><div class="controls">${listSwitch}<p class="library-summary"><strong>${num(hits.length)}</strong> 条素材
      <span class="period-rule">${list.rule ?? qualifiedRule.join(' · ')}</span></p></div>
      <div class="controls">${search('librarySearch',state.librarySearch)}${sortSelector('librarySort',state.librarySort)}</div></div>
    ${hits.length ? `<div class="library-grid">${hits.slice(0,state.libraryLimit).map((item,index) =>
      libraryCard(item,state.libraryList === 'candidates' ? top.indexOf(item) + 1 : index + 1)).join('')}</div>
      ${hits.length > state.libraryLimit ? `<div class="section-toolbar">${button('显示更多','more-library',{style:'soft'})}</div>` : ''}` :
      `<section class="panel">${empty({ heading:'当前范围暂无素材',note:'可调整周期或筛选条件。',
        symbol:'flame',cta:state.libraryList === 'qualified' ? button('调整筛选','rules',{style:'soft',symbol:'filter'}) : '' })}</section>`}`;
}

const productionTones = { '待测试':'yellow', '测试中':'purple', '可放量':'mint', '已归档':'' };
function pill(label, tone = '') {
  return `<span class="status-pill ${tone}">${escape(label)}</span>`;
}
function meter(progress, label) {
  const displayed = Math.min(100, Math.round(progress * 100));
  return `<div class="meter ${displayed === 100 ? 'done' : ''}" role="progressbar" aria-label="${escape(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${displayed}" style="--progress:${displayed}%"><span></span></div>`;
}
function summaryStrip(items) {
  return `<div class="panel summary-strip">${items.map(([label,value]) => `<div><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`;
}
function directionCard(item) {
  const completion = item.plan ? item.done / item.plan : 0;
  return `<article class="panel direction-card"><div class="direction-top"><div><h2>${escape(item.name)}</h2>
    <p>${item.owner ? escape(item.owner) : '未填写负责人'}</p></div>${pill(item.status,productionTones[item.status])}</div>
    <div class="progress-meta"><span>产出进度</span><strong>${num(item.done)} / ${num(item.plan)} 条</strong></div>
    ${meter(completion,item.name + '产出进度')}
    <p class="direction-brief">${escape(item.brief) || '暂无创意计划。'}</p>
    <div class="direction-actions">${external('方向资料',item.url,'text small')}${button('编辑','edit-direction',{style:'text small',symbol:'pencil',value:item.id})}</div></article>`;
}
const productionScope = () => reporting.select(current(),data.period('month',state.keys.month),state.productionPlatform);
const directionGroups = node => state.directionDimension === 'front' ? node.fronts : node.topics;
const groupTitle = group => group.subtype ? group.subtype + ' · ' + group.name : group.name;
const directionHeaders = ['素材数','有消耗素材','有效素材数','消耗','消耗占比','展示量','首日付费 ROI','3 日付费 ROI','7 日付费 ROI','付费次数','付费成本','Top 15 入榜率'];
function directionCells(group,total) {
  const s = group.stats;
  return [num(group.count),num(group.active),num(group.effective),money(s.count ? s.spend : null,2),
    pct(s.count && total > 0 ? s.spend / total : null,1),num(s.count ? s.impressions : null),
    pct(s.dayOneRoi),pct(s.dayThreeRoi),pct(roiValue(s)),num(s.paidCount),money(s.paidCost,2),pct(group.count ? group.topCount / group.count : null)]
    .map((value,index) => `<td class="align-end${directionHeaders[index] === '消耗' ? ' spend-cell' : ''}">${value}</td>`).join('');
}

function directionBreakdown(node) {
  const column = state.directionDimension === 'front' ? '前帧跑量方向' : '二级方向';
  const groups = directionGroups(node);
  const tabs = [['topic','二级方向'],['front','前帧跑量']].map(([value,name]) =>
    `<button type="button" id="direction-${value}" data-action="direction-dimension" data-value="${value}" aria-pressed="${state.directionDimension === value}">${name}</button>`).join('');
  return `<div class="direction-breakdown" id="production-breakdown"><div class="panel-head">
      <div><h3>${escape(node.name)}</h3><p>${num(groups.length)} 个${column}</p></div>
      <div class="segmented" aria-label="查看方向维度" role="group">${tabs}</div></div>
      ${groups.length ? `<div class="table-scroll" role="region" tabindex="0" aria-label="${column}数据"><table class="report-table direction-detail-table">
        <thead><tr><th scope="col">${column}</th>${directionHeaders.map(label => `<th scope="col" class="align-end">${label === '消耗占比' ? '占大方向' : label}</th>`).join('')}</tr></thead>
        <tbody>${groups.map(group => `<tr><th scope="row">${button(groupTitle(group),'direction-items',{style:'text small',value:group.key})}</th>
        ${directionCells(group,node.stats.spend)}</tr>`).join('')}</tbody></table></div>` :
        empty({heading:'该方向暂无报表数据',note:'可切换月份或查看其他投放来源。',symbol:'layers',level:4})}
    </div>`;
}

function directionTable(scope, expand = false) {
  const tree = reporting.directionTree(scope.rows);
  const total = reporting.totals(scope).spend;
  const chosen = expand ? tree.groups.find(item => item.name === state.primaryDirection) : null;
  const unclassified = tree.unclassified;
  const remainder = unclassified.stats.count ? `<div class="table-footer"><span>原表中 ${num(unclassified.count)} 条素材未标一级方向，其中 ${num(unclassified.effective)} 条有效，消耗 ${money(unclassified.stats.spend,2)}。</span></div>` : '';
  return `<section class="panel table-panel direction-table"><div class="panel-head"><div><h2>已投素材方向</h2>
    <p>${expand ? '展开一级方向，查看二级方向和前帧跑量。' : '按素材命名中的一级方向汇总。'}</p>
    <p>${effectiveMaterialLabel}</p></div>
    ${expand ? platformSelector('productionPlatform',state.productionPlatform) : ''}</div>
    <div class="table-scroll" role="region" tabindex="0" aria-label="一级方向汇总"><table class="report-table direction-summary-table">
    <thead><tr><th scope="col">一级方向</th>${directionHeaders.map(label => `<th scope="col" class="align-end">${label}</th>`).join('')}</tr></thead>
    <tbody>${tree.groups.map((group,index) => `<tr class="${chosen?.name === group.name ? 'direction-selected' : ''}"><th scope="row">
      ${expand ? `<button type="button" class="direction-toggle" id="direction-main-${index}" data-action="direction-primary"
        data-value="${escape(group.name)}" aria-expanded="${chosen?.name === group.name}" aria-controls="production-breakdown">
        ${icon('chevron')}${escape(group.name)}</button>` : escape(group.name)}</th>${directionCells(group,total)}</tr>`).join('')}</tbody>
    </table></div>${remainder}
    ${expand ? (chosen ? directionBreakdown(chosen) : '<div id="production-breakdown" hidden></div>') : ''}</section>`;
}

function renderProduction() {
  const month = state.keys.month;
  const records = current().directions.filter(item => item.month === month);
  const scope = productionScope();
  const plan = records.reduce((sum,item) => sum + item.plan,0);
  const done = records.reduce((sum,item) => sum + item.done,0);
  const chosen = records.filter(item => state.productionStatus === 'all' || item.status === state.productionStatus);
  const add = button('新增方向','add-direction',{style:'primary',symbol:'plus'});
  return `${pageTitle('素材产出方向','记录每月的创意方向、产出进度和验证计划。','layers')}
    <div class="panel page-bar"><div class="controls">${periodSelector('month')}
      ${select('制作状态','productionStatus',[['all','全部状态'],...data.allowedStatuses.map(status => [status,status])],state.productionStatus)}</div>${add}</div>
    ${records.length ? summaryStrip([['产出方向',num(records.length)],['计划产出',num(plan) + ' 条'],['已完成',num(done) + ' 条']]) : ''}
    ${scope.rows.length || latestReports().length ? directionTable(scope,true) : ''}
    ${chosen.length ? `<div class="direction-grid">${chosen.map(directionCard).join('')}</div>` :
      `<section class="panel">${empty({ heading:records.length ? '没有此状态的方向' : '本月还没有产出方向',
        note:records.length ? '切换制作状态查看其他方向。' : readOnly ? '已投方向详见上方汇总。' : '添加方向，记录制作计划和实际产出。',
        symbol:'layers',cta:records.length ? '' : add })}</section>`}`;
}

function krProgress(kr) {
  if (kr.current === null) return { done:false, ratio:0 };
  const done = kr.op === 'lte' ? kr.current <= kr.target : kr.current >= kr.target;
  if (done) return { done:true, ratio:1 };
  return { done:false, ratio:kr.op === 'lte' ? kr.target / kr.current : kr.current / kr.target };
}
function objectiveCard(item) {
  if (item.plan) return plannedObjectiveCard(item);
  const progress = item.krs.map(krProgress);
  const complete = progress.every(result => result.done);
  const started = item.krs.some(kr => kr.current !== null);
  const status = complete ? pill('已达成','mint') : started ? pill('进行中','purple') : pill('未开始');
  return `<article class="panel okr-card"><div class="okr-top"><div><h2>${escape(item.title)}</h2><p>${item.owner ? escape(item.owner) : '未填写负责人'}</p></div>
      <div>${status}${button('编辑','edit-okr',{style:'text small',symbol:'pencil',value:item.id})}</div></div>
    <ul class="kr-list">${item.krs.map((kr,index) => `<li class="kr-item">
      <span class="kr-title">${escape(kr.title)}</span>
      <span class="kr-number">${kr.current === null ? '—' : notable(kr.current) + escape(kr.unit)} / ${kr.op === 'lte' ? '≤' : '≥'} ${notable(kr.target)}${escape(kr.unit)}</span>
      ${meter(progress[index].ratio,kr.title)}<span class="kr-progress">${kr.current === null ? '—' : (progress[index].done ? '达成' : pct(progress[index].ratio,0))}</span>
      </li>`).join('')}</ul></article>`;
}

const krsInGroup = (item, group) => item.krs.filter(kr => kr.group === group.key);
const okrTargetSign = kr => kr.op === 'lte' ? '≤' : '≥';
const okrValue = (value, kr) => notable(value) + (kr.unit === '%' ? '' : ' ') + escape(kr.unit);

function plannedObjectiveCard(item) {
  const { description,context,groups,execution } = item.plan;
  const recorded = item.krs.some(kr => kr.current !== null);
  return `<article class="okr-plan">
    <section class="panel okr-card">
      <div class="okr-top"><div><h2>${escape(item.title)}</h2>
        ${item.owner ? `<p>${escape(item.owner)}</p>` : ''}
        ${description ? `<p class="okr-description">${escape(description)}</p>` : ''}</div>
        <div>${item.krs.length ? pill(recorded ? '已录实绩' : '实绩待录',recorded ? 'purple' : '') : ''}
          ${button('编辑目标','edit-okr-intro',{style:'text small',symbol:'pencil',value:item.id,id:'okr-intro-' + item.id})}
          ${item.krs.length ? button('更新实绩','edit-okr',{style:'text small',value:item.id}) : ''}</div></div>
      ${context.length ? `<dl class="okr-context" aria-label="前置共识">${context.map(info =>
        `<div><dt>${escape(info.title)}</dt><dd>${escape(info.text)}</dd></div>`).join('')}</dl>` : ''}
    </section>
    ${groups.map((group,index) => {
      const metrics = krsInGroup(item,group);
      return `<section class="panel okr-group">
      <div class="panel-head"><h3><span>KR${group.number ?? index + 1}</span> ${escape(group.title)}</h3>
        <div class="controls">${liveEditor && group.key === 'creative-collaboration' ?
          button('编辑公开要点','edit-public-kr',{style:'text small',value:item.id}) : ''}
        ${button('编辑 KR','edit-okr-group',{style:'text small',symbol:'pencil',value:JSON.stringify([item.id,group.key]),id:'okr-group-' + item.id + '-' + group.key})}</div></div>
      ${metrics.length ? `<div class="table-scroll" tabindex="0" role="region" aria-label="${escape(group.title)}指标">
        <table class="report-table okr-metrics"><thead><tr><th scope="col">指标</th><th scope="col" class="align-end">目标</th>
          <th scope="col">参考基准</th><th scope="col" class="align-end">实绩</th></tr></thead>
        <tbody>${metrics.map(kr => `<tr><th scope="row">${escape(kr.title)}</th>
          <td class="align-end"><strong>${okrTargetSign(kr)} ${okrValue(kr.target,kr)}</strong></td>
          <td>${escape(kr.baseline || '—')}</td>
          <td class="align-end">${kr.current === null ? '—' : okrValue(kr.current,kr)}</td></tr>`).join('')}</tbody></table></div>` : ''}
      ${group.notes.length ? `<ul class="okr-group-notes">${group.notes.map(note => `<li>${escape(note)}</li>`).join('')}</ul>` : ''}
    </section>`;
    }).join('')}
    ${execution.length ? `<section class="okr-execution"><h3>配套落地执行计划</h3><div class="okr-execution-grid">${execution.map(lane =>
      `<article class="panel okr-card"><div class="okr-execution-head"><h4>${escape(lane.title)}</h4>
        ${button('编辑计划','edit-okr-execution',{style:'text small',symbol:'pencil',value:JSON.stringify([item.id,lane.key]),id:'okr-plan-' + item.id + '-' + lane.key})}</div>
        ${lane.focus ? `<p>${escape(lane.focus)}</p>` : ''}
        ${lane.steps.length ? `<dl>${lane.steps.map(step => `<div><dt>${escape(step.title)}</dt><dd>${escape(step.text)}</dd></div>`).join('')}</dl>` : ''}
      </article>`).join('')}</div></section>` : ''}
  </article>`;
}

function renderTeamAiBudget(month) {
  const budget = current().teamAiBudgets.find(item => item.month === month);
  if (!budget) return '';
  const edit = button('编辑预算','edit-team-ai-budget',{style:'text small',symbol:'pencil',value:month,id:'edit-team-ai-budget'});
  const rows = budget.allocations.map(({owner,resource,quantity}) => `<tr><th scope="row">${escape(owner)}</th>
    <td>${escape(resource)}</td><td class="align-end">${num(quantity)} 个</td></tr>`).join('');
  return `<section class="panel team-ai-budget" aria-labelledby="team-ai-budget-title">
    <div class="panel-head"><div><h2 id="team-ai-budget-title">团队 AI 预算</h2>
      <p>${escape(budget.description)}</p>
      <p class="budget-total"><span>月度总预算</span> <strong>${money(budget.total,Number.isInteger(budget.total) ? 0 : 2)}</strong> / 月</p>
    </div>${edit}</div>
    ${rows ? `<table class="report-table"><thead><tr><th scope="col">归属</th><th scope="col">采购资源</th>
      <th scope="col" class="align-end">数量</th></tr></thead><tbody>${rows}</tbody></table>` : ''}
  </section>`;
}

function renderOkr() {
  const month = state.keys.okr;
  const items = current().okrs.filter(item => item.month === month);
  const krs = items.flatMap(item => item.krs);
  const count = items.reduce((total,item) => total + (item.plan?.groups.length ?? item.krs.length),0);
  const progress = items.some(item => item.plan)
    ? ['已录实绩',num(krs.filter(kr => kr.current !== null).length) + ' / ' + num(krs.length)]
    : ['已达成',num(krs.filter(kr => krProgress(kr).done).length) + ' / ' + num(krs.length)];
  const add = button('新增目标','add-okr',{style:'primary',symbol:'plus'});
  const scope = reporting.select(current(),data.period('month',month));
  const reference = scope.reports.length ? `<section class="panel okr-reference"><div class="panel-head"><div><h2>本月投放参考</h2>
    <p>已导入区间消耗 ${money(reporting.totals(scope).spend,2)}。目标值由项目负责人填写。</p></div></div></section>` : '';
  return `${pageTitle('月度 OKR',readOnly ? '按月查看目标、关键结果与实绩。' : '按月记录目标与关键结果，手动更新实际完成值。','target')}
    <div class="panel page-bar">${periodSelector('month','okr')}${add}</div>
    ${items.length ? summaryStrip([['月度目标',num(items.length)],['关键结果',num(count)],progress]) : ''}
    ${items.length ? `<div class="okr-list">${items.map(objectiveCard).join('')}</div>` :
      `<section class="panel">${empty({heading:'本月还没有 OKR',note:readOnly ? '' : '添加月度目标，并填写可衡量的关键结果。',symbol:'target',cta:add})}</section>`}
    ${reference}
    ${renderTeamAiBudget(month)}`;
}

const getReview = (mode,key) => current().reviews.find(item => item.mode === mode && item.key === key);
const getNote = id => has(current().notes,id) ? current().notes[id] : { hook:'', insight:'', url:'' };
function getWorkbookReview(reportId, ws = current()) {
  const saved = ws.workbookReviews.find(item => item.reportId === reportId);
  return reportId === privateReview?.reportId ? {...privateReview,...saved} : saved;
}

function availableWorkbookReviews() {
  return readOnly ? current().workbookReviews : privateReview ? [getWorkbookReview(privateReview.reportId)] : [];
}

function reviewFigure({title,image,file}) {
  return `<figure class="review-inline-figure">
      <a class="review-figure-image" href="${escape(image.src)}"
        aria-label="查看${escape(title)}原图"${image.src.startsWith('data:') ? ' download="' + escape(image.name) + '"' : ' target="_blank" rel="noopener noreferrer"'}>
        <img src="${escape(image.src)}" alt="" loading="lazy" width="${image.width}" height="${image.height}">
      </a>
      <figcaption><span>${escape(title)}</span>
        ${file ? `<a class="button small" href="${escape(file.src)}" download="${escape(file.name)}"
          aria-label="下载${escape(title)} Excel 表格">${icon('download')}下载 Excel</a>` : ''}</figcaption>
    </figure>`;
}

function workbookSections(review) {
  const originalKeys = new Map((privateReview?.sections ?? []).map(section => [section.title,section.key]));
  return review.sections.map(section => ({...section,key:section.key ?? originalKeys.get(section.title)}));
}

function reviewDocumentBody(review) {
  const sections = workbookSections(review);
  const byKey = new Map(sections.filter(section => section.key).map(section => [section.key,section]));
  const placed = new Set();
  const blocks = (review.layout ?? []).map(block => {
    const content = block.parts.map(part => {
      if (part.figure != null) {
        const picture = review.figures?.[part.figure];
        return picture ? reviewFigure(picture) : '';
      }
      const section = byKey.get(part.section);
      if (!section) return '';
      placed.add(section);
      const items = section.items.slice(part.start,part.end);
      const label = part.label && part.start === undefined && part.end === undefined ? section.title : part.label;
      return items.length ? (label ? `<h4>${escape(label)}</h4>` : '') +
        items.map(item => `<p>${escape(item)}</p>`).join('') : '';
    }).join('');
    return content ? `<section><h3>${escape(block.title)}</h3>${content}</section>` : '';
  });
  return blocks.join('') + sections.filter(section => !placed.has(section))
    .map(section => `<section><h3>${escape(section.title)}</h3>${section.items.map(item => `<p>${escape(item)}</p>`).join('')}</section>`).join('');
}

function workbookReview(review) {
  const {sourceDocument} = review;
  const titleId = 'review-workbook-title-' + escape(review.reportId);
  return `<section class="review-workbook" aria-labelledby="${titleId}">
    <div class="section-toolbar"><div class="section-title"><h2 id="${titleId}">${escape(review.title || '素材数据复盘')}</h2>
      </div>
      <div class="controls">
        ${sourceDocument ? `<a class="button small" href="${escape(sourceDocument.src)}" download="${escape(sourceDocument.name)}">${icon('download')}下载原始复盘（Word）</a>` : ''}
        ${button('编辑素材复盘','edit-workbook-review',{style:'small',symbol:'pencil',value:review.reportId,id:'edit-workbook-review'})}
      </div></div>
    <article class="panel review-document">
      ${reviewDocumentBody(review)}
      ${review.roiNote ? `<p class="native-caption">${escape(review.roiNote)}</p>` : ''}
    </article>
  </section>`;
}

function renderReview() {
  const scope = selection('review');
  const {mode,key} = scope;
  const doc = getReview(mode,key);
  const archive = availableWorkbookReviews().filter(({archive}) => scope.range.start <= archive.end &&
    scope.range.end >= archive.end && (scope.platform === 'all' || scope.platform === archive.platform))
    .map(workbookReview).join('');
  const edit = button(archive ? '编辑补充复盘' : doc ? '编辑复盘' : '填写复盘','edit-review',
    {style:archive ? '' : 'primary',symbol:doc ? 'pencil' : 'plus'});
  const content = doc ? [
    doc.conclusion ? `<section><h3>本期结论</h3><p>${escape(doc.conclusion)}</p></section>` : '',
    doc.actions ? `<section><h3>下一步行动</h3><p>${escape(doc.actions)}</p></section>` : '',
    doc.url ? external('复盘资料',doc.url,'text small') : ''
  ].join('') : '';
  const notes = content ? (archive ? `<details class="panel review-supplement"><summary>补充复盘</summary><div class="review-document">${content}</div></details>`
    : `<article class="panel review-document">${content}</article>`) : '';
  const reportLinks = scope.reports.length ? `<p class="native-caption"><a href="#overview" data-view="overview">查看投放总览</a></p>` : '';
  const publicEdit = liveEditor && originalPublicSummaries.has(mode + '|' + key) ?
    button('编辑公开复盘','edit-public-review',{style:'small',symbol:'pencil',value:mode + '|' + key}) : '';
  return `${pageTitle('周月复盘','查看复盘说明和对应图表。','report')}
    <div class="panel page-bar"><div class="controls">${modeSelector('review')}${periodSelector(mode)}${platformSelector('reviewPlatform',state.reviewPlatform)}</div><div class="controls">${edit}${publicEdit}</div></div>
    ${archive}${notes}${archive || notes ? '' : '<section class="panel review-document"><p>本期还没有填写复盘。</p></section>'}
    ${reportLinks}`;
}

function renderData() {
  const actual = current();
  const originals = latestReports();
  const records = actual.records.filter(row => row.date >= data.launch);
  const lines = records.length + originals.reduce((sum,report) => sum + report.rows.length,0);
  const updated = actual.updated ? new Intl.DateTimeFormat('zh-CN',{
    dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'
  }).format(new Date(actual.updated)) : '';
  const sourceList = originals.length ? `<section class="panel data-panel"><div class="panel-head"><h2>原始报表</h2></div>
    <ul class="data-source-list">${originals.map(report => `<li><div><strong>${reporting.reportLabel(report,true)}</strong>
      <p>${escape(report.fileName)} · ${num(report.rows.length)} 条素材记录</p></div>${button('查看报表','focus-report',{style:'text small',value:report.id})}</li>`).join('')}</ul></section>` : '';
  if (readOnly) return `${pageTitle('报表来源',launchLabel + '开投，共 ' + num(originals.length) + ' 份报表。','database')}${sourceList}`;
  return `${pageTitle('数据管理','导入投放明细，管理此浏览器中的项目数据与备份。','database')}
    <div class="data-grid">
      <section class="panel storage-card"><h2>项目开投日期</h2><p>${launchLabel}</p></section>
      <section class="panel storage-card"><h2>正式项目</h2><p>${num(originals.length)} 份原始报表 · ${num(lines)} 条素材记录 · ${num(actual.okrs.length)} 个目标</p>
        ${unsavedWorkspace ? '<p class="bad-text">本次修改暂存在页面中，请在关闭前导出项目备份。</p>' :
          updated ? `<p>最近保存于 ${escape(updated)}</p>` : ''}</section>
    </div>
    <section class="panel data-panel"><div class="panel-head"><h2>导入投放数据</h2></div>
      <div class="data-panel-body"><p>可直接选择腾讯广告 3.0、含注册数的不限素材报表，或看板模板填写的逐日明细。支持一次选择多份 UTF-8 CSV。</p>
      <dl class="columns-list"><dt>原始报表</dt><dd>按原有日期区间导入。同来源、同区间的报表更新原有数据。</dd>
        <dt>逐日模板</dt><dd>相同日期、平台和素材 ID 更新原有记录。首日付费回收、付费次数和 7 日回收按实填，未回传时留空。</dd></dl>
      <div class="actions">${button('下载 CSV 模板','template',{symbol:'download'})}${button('导入 CSV','import',{style:'primary',symbol:'upload'})}</div></div>
    </section>
    ${sourceList}
    <section class="panel data-panel"><div class="panel-head"><h2>项目备份</h2></div>
      <div class="data-panel-body"><p>数据保存在当前浏览器。备份文件包含正式项目的投放明细、产出方向、复盘、OKR 和爆款拆解，可在另一个浏览器中导入。</p>
      <div class="actions">${button('导出项目备份','export-backup',{symbol:'download'})}${button('导入项目备份','restore',{symbol:'upload'})}
        ${records.length ? button('导出全部明细','export-all',{symbol:'download'}) : ''}</div></div></section>`;
}

const renderers = {
  overview: renderOverview, library:renderLibrary, production:renderProduction,
  review:renderReview, okr:renderOkr, data:renderData
};
function render(focusId = '', caret = null) {
  document.querySelector('#breadcrumb').textContent = pages[state.page];
  for (const link of document.querySelectorAll('.navigation [data-view], .side-settings')) {
    if (link.dataset.view === state.page) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
  view.innerHTML = renderers[state.page]();
  const focus = focusId && document.getElementById(focusId);
  if (focus) {
    focus.focus({ preventScroll:true });
    if (caret !== null && focus.type === 'search') focus.setSelectionRange(caret,caret);
  }
}
function navigate(page) {
  if (!has(pages,page)) return;
  if (state.page !== page) {
    state.page = page;
    try {
      history.pushState(null,'','#' + page);
    } catch {
      location.hash = page;
    }
    window.scrollTo(0,0);
    render();
    main.focus({preventScroll:true});
  }
}

let toastTimer;
function notify(message) {
  toast.textContent = message;
  announcements.textContent = message;
  toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 3500);
}

function changedMessage(message, saved) {
  notify(saved ? message : message + ' 浏览器存储空间不足或受限，请导出项目备份。');
}

function downloadFile(filename, content, mime) {
  const href = URL.createObjectURL(new Blob([content],{type:mime}));
  const link = document.createElement('a');
  link.href = href;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href),2000);
}

let returnFocus = null;
let formHandler = null;
let formPending = false;
function openModal(title, body, { footer = '', save = '', handler = null, wide = false } = {}) {
  if (!dialog.open) returnFocus = document.activeElement;
  dialog.classList.toggle('wide',wide);
  formHandler = handler;
  const close = `<button class="button icon-only" type="button" data-action="close-modal" aria-label="关闭">${icon('x')}</button>`;
  const cancel = button(save ? '取消' : '关闭','close-modal');
  dialog.innerHTML = `<form id="editor"><header class="modal-head"><h2 id="modal-title" tabindex="-1">${escape(title)}</h2>${close}</header>
    <div class="modal-body">${body}<div id="form-error" class="form-error" role="alert"></div></div>
    <footer class="modal-footer">${footer}${cancel}${save ? `<button type="submit" class="button primary">${escape(save)}</button>` : ''}</footer></form>`;
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('#modal-title').focus({preventScroll:true});
}
function closeModal() {
  if (!formPending && dialog.open) dialog.close();
}
function finishEdit(message, saved, focusId = '') {
  dialog.close();
  render(focusId);
  changedMessage(message,saved);
}

function textField(label, name, value = '', { type = 'text', required = false, extra = '', className = '', max = 140 } = {}) {
  return `<label class="${className}">${label}<input name="${name}" type="${type}" value="${escape(value)}"${required ? ' required' : ''}
    ${['text','url'].includes(type) ? ' maxlength="' + max + '"' : ''} ${extra}></label>`;
}
function textarea(label, name, value = '', max = 4000) {
  return `<label class="span-all">${label}<textarea name="${name}" maxlength="${max}" rows="3">${escape(value)}</textarea></label>`;
}
function menuField(label, name, values, chosen) {
  return `<label>${label}<select name="${name}">${values.map(([value,text]) =>
    `<option value="${escape(value)}"${chosen === value ? ' selected' : ''}>${escape(text)}</option>`).join('')}</select></label>`;
}
const str = (form,key) => String(form.get(key) ?? '').trim();

async function publishedSnapshot(tag = '') {
  const response = await fetch(publicationApi,{
    credentials:'omit',cache:'no-cache',headers:tag ? {'If-None-Match':tag} : {},signal:AbortSignal.timeout(12000)
  });
  if (response.status === 304) return null;
  const result = response.ok ? await response.json() : null;
  const etag = response.headers.get('X-Published-Version') ?? response.headers.get('ETag')?.replace(/^W\//,'');
  if (result?.version !== 1 || !etag || !Array.isArray(result.workspace?.reports) ||
    !Array.isArray(result.workspace.okrs) || !Array.isArray(result.workspace.reviews)) {
    throw new Error('暂时无法读取查阅版，请稍后重试。');
  }
  return {tag:etag, updatedAt:result.updatedAt, workspace:publicWorkspace(result.workspace)};
}

const originalPublicSummaries = new Set(['month|2026-11','week|2026-11-23']);
const isPublicSummary = item => item.publishedSummary ?? originalPublicSummaries.has(reviewKey(item));
const privateOkrGroup = group => group.private || group.key === 'creative-collaboration';
const objectId = item => item.id;
const krId = (item,index) => item.id || 'legacy-kr-' + index;
const partId = item => item.key;
const budgetMonth = item => item.month;
const workbookReviewId = item => item.reportId;
const equivalentContent = (left,right) => left === right || JSON.stringify(left) === JSON.stringify(right);
const automaticCollections = {
  reports:objectId, records:data.recordKey, directions:objectId, reviews:reviewKey,
  workbookReviews:workbookReviewId, teamAiBudgets:budgetMonth
};

function changedPublicFields(before,after,fields) {
  return Object.fromEntries(fields.filter(key => !equivalentContent(before[key],after[key])).map(key => [key,after[key]]));
}

function editedParts(before,after,keyOf,fields,eligible = () => true) {
  const incoming = new Map(after.map((part,index) => [keyOf(part,index),part]));
  return before.flatMap((part,index) => {
    if (!eligible(part)) return [];
    const key = keyOf(part,index);
    const current = incoming.get(key);
    if (!current) return [{key,remove:true}];
    const patch = changedPublicFields(part,current,fields);
    return Object.keys(patch).length ? [{key,patch}] : [];
  });
}

function objectEdits(before,after) {
  const previous = new Map(before.map(item => [item.id,item]));
  return after.flatMap(item => {
    const old = previous.get(item.id);
    if (!old || equivalentContent(old,item) || Boolean(old.plan) !== Boolean(item.plan)) return [];
    const fields = changedPublicFields(old,item,['title','owner']);
    const internal = new Set((old.plan?.groups ?? []).filter(privateOkrGroup).map(partId));
    const krs = editedParts(old.krs,item.krs,krId,['title','op','target','current','unit','baseline'],kr => !internal.has(kr.group));
    const plan = old.plan && {
      fields:changedPublicFields(old.plan,item.plan,['description','context']),
      groups:editedParts(old.plan.groups,item.plan.groups,partId,['title','notes'],group => !privateOkrGroup(group)),
      execution:editedParts(old.plan.execution,item.plan.execution,partId,['title','focus','steps'])
    };
    return Object.keys(fields).length || krs.length || (plan && (Object.keys(plan.fields).length || plan.groups.length || plan.execution.length))
      ? [{id:item.id,fields,krs,plan}] : [];
  });
}

function collectPublicationEdits(before,after) {
  const keys = {};
  for (const [name,keyOf] of Object.entries(automaticCollections)) {
    const prior = new Map(before[name].map(item => [keyOf(item),item]));
    const changed = after[name].filter(item => !equivalentContent(item,prior.get(keyOf(item)))).map(keyOf);
    if (changed.length) keys[name] = changed;
  }
  const notes = Object.keys(after.notes).filter(key => !equivalentContent(before.notes[key],after.notes[key]));
  const okrs = objectEdits(before.okrs,after.okrs);
  if (notes.length) keys.notes = notes;
  return Object.keys(keys).length || okrs.length ? {id:uid(),keys,okrs} : null;
}

function revisePublishedParts(parts,edits,keyOf,eligible = () => true,stableMetricIds = false) {
  if (!edits.length) return parts;
  const updates = new Map(edits.map(edit => [edit.key,edit]));
  return parts.flatMap((part,index) => {
    if (!eligible(part)) return [part];
    const key = keyOf(part,index);
    const edit = updates.get(key);
    if (edit?.remove) return [];
    const adjusted = edit ? {...part,...edit.patch} : part;
    return [stableMetricIds && !part.id ? {...adjusted,id:key} : adjusted];
  });
}

function applyAutoEdits(published,draft,events) {
  const merged = {...published};
  for (const [name,keyOf] of Object.entries(automaticCollections)) {
    const keys = new Set(events.flatMap(event => event.keys[name] ?? []));
    if (!keys.size) continue;
    const updates = name === 'reports' ? draft.reports.map(publicReport) : draft[name];
    const byKey = new Map(updates.filter(item => keys.has(keyOf(item))).map(item => [keyOf(item),item]));
    merged[name] = merged[name].map(item => {
      if (name === 'reviews' && isPublicSummary(item)) return item;
      const changed = byKey.get(keyOf(item));
      if (changed && name === 'workbookReviews') return {...item,sections:changed.sections,roiNote:changed.roiNote};
      return changed ? {...item,...changed} : item;
    });
  }
  const noteKeys = new Set(events.flatMap(event => event.keys.notes ?? []));
  if (noteKeys.size) {
    merged.notes = Object.fromEntries(Object.entries(published.notes).map(([id,note]) =>
      [id,noteKeys.has(id) && has(draft.notes,id) ? draft.notes[id] : note]));
  }
  for (const {okrs} of events) {
    if (!okrs.length) continue;
    const updates = new Map(okrs.map(okr => [okr.id,okr]));
    merged.okrs = merged.okrs.map(okr => {
      const edit = updates.get(okr.id);
      if (!edit || Boolean(edit.plan) !== Boolean(okr.plan)) return okr;
      const next = {...okr,...edit.fields};
      if (okr.plan) {
        next.plan = {...okr.plan,...edit.plan.fields,
          groups:revisePublishedParts(okr.plan.groups,edit.plan.groups,partId,
            group => !privateOkrGroup(group) && !group.publishedSummary),
          execution:revisePublishedParts(okr.plan.execution,edit.plan.execution,partId)};
      }
      const safeGroups = new Set((next.plan?.groups ?? []).filter(group => !privateOkrGroup(group) && !group.publishedSummary).map(partId));
      next.krs = revisePublishedParts(okr.krs,edit.krs,krId,kr => !okr.plan || safeGroups.has(kr.group),true);
      if (next.plan) {
        const groupKeys = new Set(next.plan.groups.map(partId));
        next.krs = next.krs.filter(kr => groupKeys.has(kr.group));
      }
      if (!next.krs.length && !next.plan) return {...next,krs:okr.krs};
      return next;
    });
  }
  return merged;
}

class PublicationConflict extends Error {}
async function writePublication(expected,next) {
  const {reports,records,directions,okrs,reviews,workbookReviews,teamAiBudgets,notes} = next;
  const body = JSON.stringify({reports,records,directions,okrs,reviews,workbookReviews,teamAiBudgets,notes});
  const bytes = new TextEncoder().encode(body);
  if (bytes.length > 12 * 1024 * 1024) throw new Error('本次同步数据超过 12 MB。');
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  const digest = Array.from(new Uint8Array(hash),byte => byte.toString(16).padStart(2,'0')).join('');
  const permission = await fetch('/api/publish-viewer',{
    method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({digest,version:expected}),signal:AbortSignal.timeout(12000)
  });
  const authorization = await permission.json().catch(() => null);
  if (!permission.ok || !authorization?.proof) throw new Error(authorization?.error || '暂时无法授权本次同步。');
  const response = await fetch(publicationApi,{
    method:'POST',credentials:'omit',headers:{'Content-Type':'text/plain;charset=UTF-8'},
    body:JSON.stringify({version:expected,proof:authorization.proof,body}),signal:AbortSignal.timeout(20000)
  });
  const result = await response.json().catch(() => null);
  if (response.status === 412) throw new PublicationConflict(result?.error || '查阅版刚刚有过更新。');
  if (!response.ok || !result?.updatedAt) throw new Error(result?.error || '发送未完成，请稍后重试。');
  return result;
}

let autoSyncRunning = false;
let autoSyncTimer;
let autoSyncRetries = 0;

function showAutoSync(message = '',retry = false) {
  const status = document.querySelector('#auto-sync-status');
  if (!status) return;
  const text = status.querySelector('span');
  const action = status.querySelector('button');
  text.textContent = message;
  action.hidden = !retry;
  status.hidden = !message;
}

async function flushAutoSync(resetRetry = false) {
  if (!liveEditor || autoSyncRunning || unsavedWorkspace) return;
  if (resetRetry) {
    clearTimeout(autoSyncTimer);
    autoSyncRetries = 0;
  }
  if (!load(workspace).pendingAutoSync?.length) {
    if (resetRetry) showAutoSync();
    return;
  }
  autoSyncRunning = true;
  try {
    let didPublish = false;
    while (!unsavedWorkspace && load(workspace).pendingAutoSync?.length) {
      let accepted;
      for (let attempt = 0; attempt < 3; attempt++) {
        const latest = await publishedSnapshot();
        const saved = hydrate(load(workspace));
        const batch = saved.pendingAutoSync;
        if (!batch?.length || unsavedWorkspace) break;
        const next = applyAutoEdits(latest.workspace,saved,batch);
        try {
          if (!equivalentContent(latest.workspace,next)) {
            showAutoSync('正在同步查阅版…');
            await writePublication(latest.tag,next);
            didPublish = true;
          }
          accepted = batch;
          break;
        } catch (error) {
          if (!(error instanceof PublicationConflict) || attempt === 2) throw error;
        }
      }
      if (!accepted || unsavedWorkspace) break;
      const done = new Set(accepted.map(event => event.id));
      const newest = hydrate(load(workspace));
      const remaining = (newest.pendingAutoSync ?? []).filter(event => !done.has(event.id));
      if (!persist({...newest,pendingAutoSync:remaining})) throw new Error('无法更新同步状态。');
      workspace.pendingAutoSync = remaining;
    }
    clearTimeout(autoSyncTimer);
    autoSyncRetries = 0;
    showAutoSync(didPublish ? '已同步查阅版' : '');
    if (didPublish) notify('已保存并同步查阅版。');
  } catch {
    showAutoSync('已保存 · 等待同步',true);
    if (autoSyncRetries < 3) {
      autoSyncTimer = setTimeout(() => flushAutoSync(),10000 * 2 ** autoSyncRetries++);
    }
  } finally {
    autoSyncRunning = false;
  }
}

function shareableOkr(local, published) {
  if (!local.plan) return local;
  const publicGroups = new Map((published?.plan?.groups ?? []).map(group => [group.key,group]));
  const groups = local.plan.groups.flatMap(group => {
    if (!privateOkrGroup(group)) return [group];
    const summary = publicGroups.get(group.key);
    return summary?.publishedSummary ? [summary] : [];
  });
  const groupKeys = new Set(groups.map(group => group.key));
  return {...local, plan:{...local.plan,groups}, krs:local.krs.filter(kr => groupKeys.has(kr.group))};
}

async function shareableWorkbookReview(review) {
  const figures = await Promise.all(review.figures.map(async ({title,image}) => {
    const response = await fetch(image.src,{signal:AbortSignal.timeout(15000)});
    if (!response.ok) throw new Error('图表「' + title + '」暂时无法读取，请重试。');
    const blob = await response.blob();
    if (!['image/png','image/jpeg'].includes(blob.type)) throw new Error('图表「' + title + '」格式有误。');
    const src = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('图表「' + title + '」暂时无法读取，请重试。'));
      reader.readAsDataURL(blob);
    });
    return {title,image:{...image,src}};
  }));
  const {reportId,title,archive:{start,end,platform},roiNote,layout} = review;
  return {reportId,title,archive:{start,end,platform},roiNote,layout,sections:workbookSections(review),figures};
}

async function publicationDraft(draft, published, form) {
  const next = {...published};
  if (form.has('reports')) {
    const sanitized = reporting.activeReports(draft).map(publicReport);
    next.reports = data.mergeBy(published.reports,sanitized,item => item.id).filter(report => !isWithdrawnReport(report));
    next.records = data.mergeBy(published.records,draft.records,data.recordKey).filter(row => !isWithdrawnRecord(row));
  }
  if (form.has('directions')) next.directions = data.mergeBy(published.directions,draft.directions,item => item.id);
  if (form.has('notes')) next.notes = {...published.notes,...draft.notes};
  const chosenReviews = new Set(form.getAll('review'));
  next.reviews = data.mergeBy(published.reviews,draft.reviews.filter(item => chosenReviews.has(reviewKey(item)))
    .map(item => ({...item,publishedSummary:false})),reviewKey);
  if (privateReview && form.get('workbook-review') === privateReview.reportId) {
    const review = await shareableWorkbookReview(getWorkbookReview(privateReview.reportId,draft));
    next.workbookReviews = data.mergeBy(published.workbookReviews,[review],workbookReviewId);
  }
  const chosenOkrs = new Set(form.getAll('okr'));
  const previousOkrs = new Map(published.okrs.map(item => [item.id,item]));
  next.okrs = data.mergeBy(published.okrs,draft.okrs.filter(item => chosenOkrs.has(item.id))
    .map(item => shareableOkr(item,previousOkrs.get(item.id))),item => item.id);
  const chosenBudgets = new Set(form.getAll('team-ai-budget'));
  next.teamAiBudgets = data.mergeBy(published.teamAiBudgets,draft.teamAiBudgets.filter(item => chosenBudgets.has(item.month)),budgetMonth);
  if (form.has('kr5-public')) {
    const notes = textLines(str(form,'kr5-public'));
    next.okrs = next.okrs.map(item => item.id !== 'pet-2026-12-materials' || !item.plan ? item :
      {...item,plan:{...item.plan,groups:item.plan.groups.map(group =>
        group.key === 'creative-collaboration' && group.publishedSummary ? {...group,notes} : group)}});
  }
  const {reports,records,directions,okrs,reviews,workbookReviews,teamAiBudgets,notes} = next;
  return {reports,records,directions,okrs,reviews,workbookReviews,teamAiBudgets,notes};
}

function publicReport(report) {
  return {...report,fileName:report.kind === 'tencent' ? '腾讯广告 3.0 素材报表' : '不限素材报表'};
}

function publishChoice(name, value, label, checked = false) {
  return `<label class="publish-choice"><input type="checkbox" name="${name}" value="${escape(value)}"${checked ? ' checked' : ''}>${escape(label)}</label>`;
}

async function openPublishViewer() {
  if (!liveEditor) return;
  openModal('同步查阅版','<p class="modal-help" data-publishing-load role="status">正在读取查阅版…</p>');
  const loading = dialog.querySelector('[data-publishing-load]');
  try {
    const published = await publishedSnapshot();
    if (!loading.isConnected || !dialog.open) return;
    const draft = current();
    const publicIds = new Set(published.workspace.okrs.map(item => item.id));
    const kr5 = published.workspace.okrs.find(item => item.id === 'pet-2026-12-materials')?.plan?.groups
      .find(group => group.key === 'creative-collaboration' && group.publishedSummary);
    const updated = published.updatedAt ? new Intl.DateTimeFormat('zh-CN',{
      dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Shanghai'
    }).format(new Date(published.updatedAt)) : '';
    const reviewItems = draft.reviews.map(item => `<div>
      ${publishChoice('review',reviewKey(item),data.periodLabel(item.mode,item.key) + ' 手写复盘')}
      <details class="publication-review-preview"><summary>查看待发布文字</summary>
        <p>${escape(item.conclusion)}</p><p>${escape(item.actions)}</p></details></div>`).join('');
    const reviewArticle = privateReview ? publishChoice('workbook-review',privateReview.reportId,privateReview.title + '（含图表）') : '';
    const budgetChoices = draft.teamAiBudgets.map(item =>
      publishChoice('team-ai-budget',item.month,data.periodLabel('month',item.month) + ' 团队 AI 预算')).join('');
    openModal('同步查阅版',`
      <p class="modal-help">已经公开的条目保存后会自动同步。这里可以选择要首次发布的内容。${updated ? ' 上次同步于 ' + escape(updated) + '。' : ''}</p>
      <div class="publication-fields">
        <fieldset><legend>投放与素材</legend>
          ${publishChoice('reports','yes','投放报表与素材表现',true)}
          ${draft.directions.length ? publishChoice('directions','yes','素材产出方向（含负责人和资料链接）') : ''}
          ${Object.keys(draft.notes).length ? publishChoice('notes','yes','爆款素材拆解（含笔记和参考链接）') : ''}
        </fieldset>
        ${draft.okrs.length || budgetChoices ? `<fieldset><legend>月度 OKR</legend>
          ${draft.okrs.map(item => publishChoice('okr',item.id,item.title,publicIds.has(item.id))).join('')}
          ${budgetChoices}
          ${kr5 ? `<details class="publication-review-preview"><summary>编辑公开 KR5 协作要点</summary>
            ${textarea('公开协作要点','kr5-public',kr5.notes.join('\n'))}</details>` : ''}
        </fieldset>` : ''}
        ${reviewArticle || reviewItems ? `<fieldset><legend>周月复盘</legend>${reviewArticle}${reviewItems}</fieldset>` : ''}
      </div>`,{
      save:'发布所选内容',wide:true,
      handler:async form => {
        const next = await publicationDraft(draft,published.workspace,form);
        await writePublication(published.tag,next);
        dialog.close();
        notify('查阅版已同步。');
      }
    });
  } catch {
    if (loading.isConnected && dialog.open) {
      openModal('同步查阅版','<p class="modal-help">暂时无法连接同步服务，请稍后重试。</p>',{footer:button('重试','publish-viewer')});
    }
  }
}

async function editPublishedContent(title,find,formBody,update) {
  if (!liveEditor) return;
  openModal(title,'<p class="modal-help" data-publishing-load role="status">正在读取查阅版…</p>');
  const loading = dialog.querySelector('[data-publishing-load]');
  try {
    const published = await publishedSnapshot();
    if (!loading.isConnected || !dialog.open) return;
    const item = find(published.workspace);
    if (!item) {
      openModal(title,'<p class="modal-help">查阅版没有这一条内容。</p>');
      return;
    }
    openModal(title,`<p class="modal-help">保存后，读者就能在查阅版看到修改。</p><div class="field-grid">${formBody(item)}</div>`,{
      save:'保存',wide:true,
      handler: async form => {
        const next = update(published.workspace,item,form);
        await writePublication(published.tag,next);
        dialog.close();
        notify('已保存并同步查阅版。');
      }
    });
  } catch {
    if (loading.isConnected && dialog.open) openModal(title,'<p class="modal-help">暂时无法读取查阅版，请稍后重试。</p>');
  }
}

function editPublicReview(key) {
  return editPublishedContent('编辑公开复盘',
    ws => ws.reviews.find(item => reviewKey(item) === key),
    item => textarea('本期结论','conclusion',item.conclusion) + textarea('下一步行动','actions',item.actions) +
      textField('复盘资料链接','url',item.url,{type:'url',className:'span-all',max:1000}),
    (ws,item,form) => ({...ws,reviews:data.mergeBy(ws.reviews,[{...item,
      conclusion:str(form,'conclusion'),actions:str(form,'actions'),url:formLink(form,'url','复盘资料'),
      publishedSummary:true
    }],reviewKey)}));
}

function editPublicKr(id) {
  return editPublishedContent('编辑公开协作要点',
    ws => ws.okrs.find(okr => okr.id === id)?.plan?.groups
      .find(group => group.key === 'creative-collaboration' && group.publishedSummary),
    group => textarea('公开协作要点','notes',group.notes.join('\n')),
    (ws,item,form) => ({...ws,okrs:ws.okrs.map(okr => okr.id !== id ? okr :
      {...okr,plan:{...okr.plan,groups:okr.plan.groups.map(group =>
        group.key === item.key ? {...group,notes:textLines(str(form,'notes'))} : group)}})}));
}

function requiredText(form,key,label) {
  const value = str(form,key);
  if (!value) throw new Error('请填写' + label + '。');
  return value;
}
function formLink(form,key,label) {
  const value = str(form,key);
  const valid = data.safeUrl(value);
  if (value && !valid) throw new Error(label + '需使用 HTTP 或 HTTPS 链接。');
  return valid;
}
const uid = () => globalThis.crypto?.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
const numeric = { type:'number', required:true, extra:'min="0" step="1"' };
const decimal = { ...numeric, extra:'min="0" step="0.01"' };

function editDirection(id) {
  const month = state.keys.month;
  const item = current().directions.find(direction => direction.id === id);
  openModal(item ? '编辑素材方向' : '新增素材方向',`<p class="modal-help">${data.periodLabel('month',month)}</p><div class="field-grid">
    ${textField('方向名称','name',item?.name,{required:true,max:80})}${textField('负责人 / 小组','owner',item?.owner,{max:40})}
    ${textField('计划产出（条）','plan',item?.plan ?? 0,numeric)}${textField('已完成（条）','done',item?.done ?? 0,numeric)}
    ${menuField('制作状态','status',data.allowedStatuses.map(status => [status,status]),item?.status)}
    ${textarea('创意计划 / 验证重点','brief',item?.brief)}${textField('方向资料链接','url',item?.url,{type:'url',className:'span-all',max:1000})}</div>`,{
    save:'保存方向',
    handler: form => {
      const update = { id:item?.id ?? uid(), month, name:requiredText(form,'name','方向名称'), owner:str(form,'owner'),
        plan:Number(str(form,'plan')), done:Number(str(form,'done')), status:str(form,'status'), brief:str(form,'brief'), url:formLink(form,'url','方向资料') };
      const saved = changeWorkspace(ws => ({...ws,directions:data.mergeBy(ws.directions,[update],entry => entry.id)}));
      finishEdit('产出方向已保存。',saved);
    }
  });
}

function selectedDirectionGroup(key) {
  const primary = reporting.directionTree(productionScope().rows).groups.find(node => node.name === state.primaryDirection);
  return primary && directionGroups(primary).find(group => group.key === key);
}

function viewDirectionItems(key) {
  const group = selectedDirectionGroup(key);
  if (!group) return;
  const items = data.sorted(data.groupCreatives(group.rows),'spend');
  const headers = ['消耗','展示量','CTR','首日付费 ROI','注册数','注册成本','付费次数','付费金额','付费成本','3 日付费 ROI','7 日付费 ROI'];
  const reportedCost = group.rows.some(row => row.paidCostReported > 0) ? '不限报表的单条成本取原表值。' : '';
  const rows = items.map(item => {
    const values = [money(item.spend,2),num(item.impressions),pct(item.ctr),pct(item.dayOneRoi),num(item.registrations),
      money(item.registrationCost,2),num(item.paidCount),money(item.paidAmount,2),money(item.paidCost,2),pct(item.dayThreeRoi),pct(roiValue(item))];
    return `<tr><th scope="row"><strong>${escape(item.name)}</strong><small>${escape(item.id)}</small></th><td>${channels(item)}</td>
      <td>${effectiveMaterialBadge(item)}</td>
      ${values.map(value => `<td class="align-end">${value}</td>`).join('')}
      <td>${external('原视频',getNote(item.id).url || item.url,'text small') || '—'}</td></tr>`;
  }).join('');
  openModal(state.primaryDirection + ' / ' + groupTitle(group),`<div class="direction-materials">
    <p class="modal-help">${data.periodLabel('month',state.keys.month)} · ${num(items.length)} 条素材 · ${num(group.active)} 条有消耗 · ${num(group.effective)} 条有效 · ${money(group.stats.spend,2)}</p>
    <div class="table-scroll" role="region" tabindex="0" aria-label="方向素材明细"><table class="report-table direction-material-table">
      <thead><tr><th scope="col">素材</th><th scope="col">来源</th><th scope="col">有效素材</th>${headers.map(label => `<th scope="col" class="align-end">${label}</th>`).join('')}
      <th scope="col">预览</th></tr></thead><tbody>${rows}</tbody></table></div>
    <p class="native-caption">有付费次数时，付费成本按消耗 ÷ 付费次数计算。${reportedCost}</p></div>`,{
      wide:true,footer:button('导出本组明细','export-direction',{style:'left-action',symbol:'download',value:key})
    });
}

function exportDirectionItems(key) {
  const group = selectedDirectionGroup(key);
  if (!group) return;
  const title = state.primaryDirection + ' · ' + groupTitle(group);
  const caption = data.periodLabel('month',state.keys.month) + ' · ' + title;
  const name = ('萌宠素材明细-' + title).replace(/[\\/:*?"<>|]/g,'-') + '.csv';
  downloadFile(name,reporting.snapshot(data.sorted(data.groupCreatives(group.rows),'spend'),caption),'text/csv;charset=utf-8');
}

function krEditorRow(kr = {}, index) {
  return `<fieldset data-kr><legend>关键结果</legend>
    <input name="krId" type="hidden" value="${index === undefined ? '' : escape(krId(kr,index))}">
    ${textField('关键结果名称','krTitle',kr.title,{required:true})}
    <div class="kr-fields">
      ${menuField('目标口径','krOp',[['gte','至少'],['lte','至多']],kr.op)}
      ${textField('目标值','krTarget',kr.target,decimal)}
      ${textField('实际值','krCurrent',kr.current ?? '',{...decimal,required:false})}
      ${textField('单位','krUnit',kr.unit,{max:12})}
    </div><div class="kr-remove">${button('移除此项','remove-kr',{style:'text small danger'})}</div></fieldset>`;
}
function editOkr(id) {
  const month = state.keys.okr;
  const item = current().okrs.find(objective => objective.id === id);
  if (item?.plan) {
    editPlannedOkrActuals(item);
    return;
  }
  openModal(item ? '编辑月度 OKR' : '新增月度 OKR',`<p class="modal-help">${data.periodLabel('month',month)} · 实际值留空时记录为未录入。</p>
    <div class="field-grid">${textField('目标名称','title',item?.title,{required:true,max:100})}${textField('负责人 / 小组','owner',item?.owner,{max:40})}</div>
    <div class="kr-editor" id="kr-editor">${(item?.krs ?? [{}]).map(krEditorRow).join('')}</div>
    ${button('添加关键结果','add-kr',{style:'soft',symbol:'plus'})}`,{
    save:'保存目标',wide:true,
    handler: form => {
      const titles = form.getAll('krTitle').map(item => item.trim());
      const operations = form.getAll('krOp');
      const targets = form.getAll('krTarget');
      const actuals = form.getAll('krCurrent');
      const units = form.getAll('krUnit');
      const ids = form.getAll('krId');
      if (!titles.length || titles.some(title => !title)) throw new Error('请填写至少一项关键结果的名称。');
      const krs = titles.map((title,index) => ({ id:ids[index] || uid(), title, op:operations[index], target:Number(targets[index]),
        current:actuals[index] === '' ? null : Number(actuals[index]), unit:units[index].trim() }));
      const update = { id:item?.id ?? uid(), month, title:requiredText(form,'title','目标名称'), owner:str(form,'owner'), krs };
      const saved = changeWorkspace(ws => ({...ws,okrs:data.mergeBy(ws.okrs,[update],entry => entry.id)}));
      finishEdit('月度 OKR 已保存。',saved);
    }
  });
}

function editPlannedOkrActuals(item) {
  const fields = item.plan.groups.map((group,index) => {
    const metrics = krsInGroup(item,group);
    if (!metrics.length) return '';
    return `<fieldset><legend>KR${group.number ?? index + 1} ${escape(group.title)}</legend>
      <div class="field-grid">${metrics.map(kr => textField(kr.title + '（' + kr.unit + '）','actual-' + kr.id,kr.current ?? '',{
        ...decimal,required:false,extra:kr.unit === '%' ? 'min="0" max="100" step="0.01"' : decimal.extra
      })).join('')}</div></fieldset>`;
  }).join('');
  openModal('更新 OKR 实绩',`<p class="modal-help">${data.periodLabel('month',item.month)} · 实绩可留空。</p>
    <div class="kr-editor">${fields}</div>`,{
    save:'保存实绩',wide:true,
    handler:form => {
      const changes = new Map();
      for (const kr of item.krs) {
        const entered = str(form,'actual-' + kr.id);
        const value = entered === '' ? null : Number(entered);
        if (value !== kr.current) changes.set(kr.id,value);
      }
      const saved = changeWorkspace(ws => ({...ws,okrs:ws.okrs.map(objective => objective.id === item.id
        ? {...objective,krs:objective.krs.map(kr => changes.has(kr.id) ? {...kr,current:changes.get(kr.id)} : kr)}
        : objective)}));
      finishEdit('OKR 实绩已保存。',saved);
    }
  });
}

const getPlannedOkr = id => current().okrs.find(item => item.id === id && item.plan);
const textLines = value => value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
const removeChoice = (label,name,value = 'yes') => `<label class="remove-choice">
  <input type="checkbox" name="${name}" value="${escape(value)}">${escape(label)}</label>`;

function entryFields(entries, bodyLabel = '正文') {
  const fields = entries.length ? entries : [{title:'',text:''}];
  return `<div class="kr-editor">${fields.map((entry,index) => `<fieldset><legend>条目 ${index + 1}</legend>
    ${entry.key ? `<input type="hidden" name="entry-key-${index}" value="${escape(entry.key)}">` : ''}
    ${textField('标题','entry-title',entry.title,{max:140})}
    ${textarea(bodyLabel,'entry-text',entry.text)}</fieldset>`).join('')}</div>`;
}
function readEntries(form) {
  const titles = form.getAll('entry-title');
  return form.getAll('entry-text').flatMap((body,index) => {
    const text = body.trim();
    if (!text) return [];
    const title = titles[index].trim();
    if (!title) throw new Error('请填写保留条目的标题。');
    const key = str(form,'entry-key-' + index);
    return [{title,text,...(key ? {key} : {})}];
  });
}
function savePlannedContent(id, update, focusId) {
  const saved = changeWorkspace(ws => ({...ws,okrs:ws.okrs.map(item => item.id === id
    ? {...update(item),contentEdited:true} : item)}));
  finishEdit('OKR 内容已保存。',saved,focusId);
}

function editOkrIntro(id,trigger) {
  const item = getPlannedOkr(id);
  if (!item) return;
  openModal('编辑 OKR 目标',`<p class="modal-help">清空前置共识的正文可移除该条目。</p>
    <div class="field-grid">${textField('目标名称','title',item.title,{required:true,max:100})}
      ${textField('负责人 / 小组','owner',item.owner,{max:40})}${textarea('目标说明','description',item.plan.description)}</div>
    ${entryFields(item.plan.context,'前置共识正文')}`,{
    save:'保存修改',wide:true,
    handler: form => {
      const title = requiredText(form,'title','目标名称');
      const context = readEntries(form);
      const description = str(form,'description');
      const owner = str(form,'owner');
      savePlannedContent(id,objective => ({...objective,title,owner,plan:{...objective.plan,description,context}}),trigger.id);
    }
  });
}

function editOkrGroup(value,trigger) {
  const [id,key] = JSON.parse(value);
  const item = getPlannedOkr(id);
  const group = item?.plan.groups.find(entry => entry.key === key);
  if (!group) return;
  const metrics = krsInGroup(item,group);
  const fields = metrics.map(kr => `<fieldset><legend>${escape(kr.title)}</legend>
    <div class="field-grid">
      ${textField('指标名称','title-' + kr.id,kr.title,{max:140})}
      ${menuField('目标口径','op-' + kr.id,[['gte','至少'],['lte','至多']],kr.op)}
      ${textField('目标值','target-' + kr.id,kr.target,{...decimal,required:false})}
      ${textField('单位','unit-' + kr.id,kr.unit,{max:12})}
      ${textField('参考基准','baseline-' + kr.id,kr.baseline,{max:200,className:'span-all'})}
    </div>${removeChoice('移除此指标','remove-metric',kr.id)}</fieldset>`).join('');
  openModal('编辑 KR',`<p class="modal-help">说明每行一条。勾选移除后，保存修改生效。</p>
    <div class="field-grid">${textField('KR 标题','group-title',group.title,{className:'span-all',max:140})}
    ${textarea('说明','group-notes',group.notes.join('\n'))}</div>
    ${fields ? `<div class="kr-editor">${fields}</div>` : ''}
    ${removeChoice(metrics.length ? '移除这条 KR 及其指标' : '移除这条 KR','remove-group')}`,{
    save:'保存修改',wide:true,
    handler: form => {
      const removeGroup = form.has('remove-group');
      const removed = new Set(form.getAll('remove-metric'));
      const updated = new Map();
      let replacement = null;
      if (!removeGroup) {
        replacement = {...group,title:requiredText(form,'group-title','KR 标题'), notes:textLines(str(form,'group-notes'))};
        for (const kr of metrics) {
          if (removed.has(kr.id)) continue;
          const entered = str(form,'target-' + kr.id);
          const target = Number(entered);
          if (!entered || !Number.isFinite(target) || target < 0) throw new Error('请为保留的指标填写有效目标值。');
          updated.set(kr.id,{title:requiredText(form,'title-' + kr.id,'指标名称'),target,
            op:str(form,'op-' + kr.id) === 'lte' ? 'lte' : 'gte',unit:str(form,'unit-' + kr.id),baseline:str(form,'baseline-' + kr.id)});
        }
      }
      savePlannedContent(id,objective => ({
        ...objective,
        plan:{...objective.plan,groups:objective.plan.groups.flatMap(entry => entry.key !== key ? [entry] : replacement ? [replacement] : [])},
        krs:objective.krs.filter(kr => kr.group !== key || (!removeGroup && !removed.has(kr.id)))
          .map(kr => updated.has(kr.id) ? {...kr,...updated.get(kr.id)} : kr)
      }),removeGroup ? 'okr-intro-' + id : trigger.id);
    }
  });
}

function editOkrExecution(value,trigger) {
  const [id,key] = JSON.parse(value);
  const item = getPlannedOkr(id);
  const lane = item?.plan.execution.find(entry => entry.key === key);
  if (!lane) return;
  openModal('编辑执行计划',`<p class="modal-help">清空条目正文可移除条目。勾选移除后，保存修改生效。</p>
    <div class="field-grid">${textField('计划标题','lane-title',lane.title,{max:140})}
      ${textField('重点说明','lane-focus',lane.focus,{max:200})}</div>
    ${entryFields(lane.steps)}${removeChoice('移除这一块执行计划','remove-lane')}`,{
    save:'保存修改',wide:true,
    handler: form => {
      const replacement = form.has('remove-lane') ? null :
        {...lane,title:requiredText(form,'lane-title','计划标题'),focus:str(form,'lane-focus'),steps:readEntries(form)};
      savePlannedContent(id,objective => ({...objective,plan:{...objective.plan,execution:objective.plan.execution
        .flatMap(entry => entry.key !== key ? [entry] : replacement ? [replacement] : [])}}),
      replacement ? trigger.id : 'okr-intro-' + id);
    }
  });
}

function editTeamAiBudget(month,trigger) {
  const budget = current().teamAiBudgets.find(item => item.month === month);
  if (!budget) return;
  const fields = budget.allocations.map(({owner,resource,quantity},index) => `<fieldset><legend>采购明细 ${index + 1}</legend>
    <div class="field-grid">
      ${textField('归属','owner-' + index,owner,{max:80})}
      ${textField('采购资源','resource-' + index,resource,{max:80})}
      ${textField('数量','quantity-' + index,quantity,{...numeric,required:false})}
    </div>${removeChoice('移除此项','remove-budget-allocation',String(index))}</fieldset>`).join('');
  openModal('编辑团队 AI 预算',`<div class="field-grid">
    ${textField('月度总预算（元）','budget-total',budget.total,decimal)}
    ${textarea('预算说明','budget-description',budget.description)}
    </div><div class="kr-editor">${fields}</div>`,{
    save:'保存修改',wide:true,
    handler:form => {
      const total = Number(requiredText(form,'budget-total','月度总预算'));
      if (!Number.isFinite(total) || total < 0) throw new Error('请填写有效的月度总预算。');
      const removed = new Set(form.getAll('remove-budget-allocation'));
      const allocations = budget.allocations.flatMap((_,index) => {
        if (removed.has(String(index))) return [];
        const owner = requiredText(form,'owner-' + index,'采购归属');
        const resource = requiredText(form,'resource-' + index,'采购资源');
        const quantity = Number(requiredText(form,'quantity-' + index,'采购数量'));
        if (!Number.isSafeInteger(quantity) || quantity < 0) throw new Error('采购数量需为非负整数。');
        return [{owner,resource,quantity}];
      });
      const updated = {month,total,description:str(form,'budget-description'),allocations};
      const saved = changeWorkspace(ws => ({...ws,
        teamAiBudgets:data.mergeBy(ws.teamAiBudgets,[updated],budgetMonth)
      }));
      finishEdit('团队 AI 预算已保存。',saved,trigger.id);
    }
  });
}

function editWorkbookReview(reportId,trigger) {
  const review = getWorkbookReview(reportId);
  if (!review) return;
  openModal('编辑素材复盘',`<p class="modal-help">每行一条，可直接修改或删减。清空整段正文可移除该部分。</p>
    ${entryFields(workbookSections(review).map(section => ({key:section.key,title:section.title,text:section.items.join('\n')})),'复盘正文')}
    ${textarea('ROI 口径备注','roi-note',review.roiNote)}`,{
    save:'保存修改',wide:true,
    handler: form => {
      const update = {reportId,roiNote:str(form,'roi-note'),sections:readEntries(form)
        .map(({title,key,text}) => ({title,...(key ? {key} : {}),items:textLines(text)}))};
      const saved = changeWorkspace(ws => ({...ws,workbookReviews:data.mergeBy(ws.workbookReviews ?? [],[update],item => item.reportId)}));
      finishEdit('素材复盘已保存。',saved,trigger.id);
    }
  });
}

function editReview() {
  const mode = state.modes.review;
  const key = state.keys[mode];
  const item = getReview(mode,key);
  openModal('填写复盘',`<p class="modal-help">${data.periodLabel(mode,key)}</p><div class="field-grid">
    ${textarea('本期结论','conclusion',item?.conclusion)}${textarea('下一步行动','actions',item?.actions)}
    ${textField('复盘资料链接','url',item?.url,{type:'url',className:'span-all',max:1000})}</div>`,{
    save:'保存复盘',
    handler: form => {
      const update = { mode,key,conclusion:str(form,'conclusion'), actions:str(form,'actions'), url:formLink(form,'url','复盘资料') };
      const saved = changeWorkspace(ws => ({...ws,reviews:data.mergeBy(ws.reviews,[update],reviewKey)}));
      finishEdit('复盘已保存。',saved);
    }
  });
}

function activeCreative(id) {
  const page = state.page === 'library' ? 'library' : 'overview';
  return data.groupCreatives(selection(page).rows).find(item => item.id === id);
}
function viewCreativeVideo(id, trigger) {
  const item = activeCreative(id);
  if (!item) return;
  trigger.focus({preventScroll:true});
  openModal(item.name,creativePreview(item),{wide:true});
  const play = dialog.querySelector('.preview-trigger');
  if (play) playPreview(play);
}
function viewCreative(id) {
  const item = activeCreative(id);
  if (!item) return;
  const note = getNote(id);
  const url = note.url || item.url;
  const scope = selection(state.page === 'library' ? 'library' : 'overview');
  const costName = item.paidCount > 0 ? '平均每次付费成本' : '付费成本';
  const payDetail = item.paidCount != null ? '付费 ' + num(item.paidCount) + ' 次。' : '';
  openModal(item.name,`${scope.native && !coverName(item) ? '' : materialImage(item,'cover-image detail-cover','',true)}
    <div class="creative-meta"><span class="direction-chip">${escape(item.direction)}</span>${channels(item)}<span class="code">${escape(item.id)}</span></div>
    <dl class="creative-stats detail-stats"><div><dt>素材消耗</dt><dd>${money(item.spend,scope.native ? 2 : 0)}</dd></div>
      <div><dt>首日付费 ROI</dt><dd>${pct(item.dayOneRoi)}</dd></div>
      <div><dt>${costName}</dt><dd>${money(item.paidCost,2)}</dd></div>
      ${item.dayThreeRoi == null ? '' : `<div><dt>3 日付费 ROI</dt><dd>${pct(item.dayThreeRoi)}</dd></div>`}
      <div><dt>7 日付费 ROI</dt><dd>${pct(roiValue(item))}</dd></div></dl>
    <p class="modal-help">${assessment(item.dayOneRoi)} 底线 ≥ ${floorLabel}。${payDetail}${item.paidAmount !== null ? '报表付费金额 ' + money(item.paidAmount,2) + '。' : ''}</p>
    <div class="detail-note"><h3>前三秒钩子</h3><p>${escape(note.hook) || '还没有记录。'}</p></div>
    <div class="detail-note"><h3>创意拆解与复用建议</h3><p>${escape(note.insight) || '还没有记录。'}</p></div>`, {
    footer:`<div class="controls left-action">${url ? external('打开原素材',url,'soft') : ''}${button('编辑拆解','edit-note',{style:'text',symbol:'pencil',value:id})}</div>`
  });
}
function editNote(id) {
  const item = activeCreative(id);
  if (!item) return;
  const note = getNote(id);
  openModal('编辑素材拆解',`<p class="modal-help">${escape(item.name)} · ${escape(id)}</p><div class="field-grid">
    ${textarea('前三秒钩子','hook',note.hook,300)}${textarea('创意拆解与复用建议','insight',note.insight)}
    ${textField('原素材链接','url',note.url || item.url,{type:'url',className:'span-all',max:1000})}</div>`,{
    save:'保存拆解',
    handler: form => {
      const change = { hook:str(form,'hook'), insight:str(form,'insight'), url:formLink(form,'url','原素材') };
      const saved = changeWorkspace(ws => ({...ws,notes:{...ws.notes,[id]:change}}));
      finishEdit('素材拆解已保存。',saved);
    }
  });
}
function editRules() {
  const labels = {week:'每周',month:'每月',quarter:'每季度'};
  const optional = {...decimal,required:false};
  openModal('首日达标筛选',`<p class="modal-help">项目首日付费 ROI 底线为 ${floorLabel}。各周期可另填消耗下限和付费成本上限。</p>
    <div class="field-grid">${Object.entries(labels).map(([mode,label]) =>
      textField(label + '消耗下限（元）',mode + '-spend',current().rules[mode]?.spend,optional) +
      textField(label + '付费成本上限（元）',mode + '-paidCost',current().rules[mode]?.paidCost,optional)).join('')}</div>`,{
    save:'应用标准',
    handler: form => {
      const rules = Object.fromEntries(Object.entries(labels).map(([mode,label]) => {
        const spend = str(form,mode + '-spend'), paidCost = str(form,mode + '-paidCost');
        return [mode,spend || paidCost ? {spend:spend ? Number(spend) : null,paidCost:paidCost ? Number(paidCost) : null} : null];
      }));
      const saved = changeWorkspace(ws => ({...ws,rules,customRules:true}));
      state.libraryList = 'qualified';
      finishEdit('达标筛选已应用。',saved);
    }
  });
}

function importDialog(kind) {
  const backup = kind === 'backup';
  const paragraph = backup ? '请选择该看板导出的 JSON 备份。同标识的明细、方向、OKR 和复盘会更新，其他记录会保留。爆款门槛会使用备份里的设置。' :
    '可一次选择多份 UTF-8 CSV。腾讯广告 3.0 和不限素材报表可直接导入。文件由当前浏览器读取并保存在正式项目中。';
  openModal(backup ? '导入项目备份' : '导入投放数据',`<p class="modal-help" id="import-hint">${paragraph}</p>
    <label class="file-field">${backup ? '选择 JSON 备份' : '选择 CSV 文件'}<input type="file" name="file" accept="${backup ? '.json,application/json' : '.csv,text/csv'}" ${backup ? '' : 'multiple'} required aria-describedby="import-hint form-error"></label>`,{
    save:backup ? '导入备份' : '导入并查看',
    footer:backup ? '' : button('下载 CSV 模板','template',{style:'left-action',symbol:'download'}),
    handler: async form => {
      const files = form.getAll('file');
      if (!files.length || files.some(file => !file?.size)) throw new Error('请先选择有效的导入文件。');
      if (files.some(file => file.size > 12 * 1024 * 1024)) throw new Error('单份文件超过 12 MB，请拆成较小的文件后导入。');
      const merge = (ws,incoming) => data.mergeBy(ws.records,incoming,data.recordKey);
      if (backup) {
        const input = await files[0].text();
        const imported = data.readBackup(input);
        const backupSource = JSON.parse(input).workspace;
        const restored = reporting.restore(backupSource.reports).filter(report => !isWithdrawnReport(report));
        const rules = hydrate({...imported,customRules:backupSource.customRules === true}).rules;
        const saved = changeWorkspace(ws => ({...ws,records:merge(ws,imported.records),
          reports:data.mergeBy(reporting.reports(ws),restored,report => report.id),
          directions:data.mergeBy(ws.directions,imported.directions,item => item.id),
          okrs:data.mergeBy(ws.okrs,imported.okrs,item => item.id), reviews:data.mergeBy(ws.reviews,imported.reviews,reviewKey),
          workbookReviews:data.mergeBy(ws.workbookReviews ?? [],imported.workbookReviews,item => item.reportId),
          teamAiBudgets:data.mergeBy(ws.teamAiBudgets,imported.teamAiBudgets,item => item.month),
          notes:{...ws.notes,...imported.notes},rules,customRules:true,pendingAutoSync:[]}),{autoPublish:false});
        resetFilters();
        finishEdit('项目备份已导入。',saved);
      } else {
        const records = [], sources = [];
        for (const file of files) {
          try {
            if (isWithdrawnFile(file.name)) throw new Error('该批报表已从项目撤下。');
            const fileText = await file.text();
            const imported = reporting.parse(fileText,file.name);
            if (imported.reports.some(isWithdrawnReport)) throw new Error('这份报表已撤下或被更新报表替换。');
            records.push(...imported.records);
            sources.push(...imported.reports);
          } catch (error) {
            throw new Error(file.name + ' · ' + error.message);
          }
        }
        const unique = data.mergeBy([],records.filter(row => !isWithdrawnRecord(row)),data.recordKey);
        const uniqueReports = data.mergeBy([],sources,report => report.id);
        if (!unique.length && !uniqueReports.length) throw new Error('没有可统计的素材记录。');
        const newest = reporting.newestDate({records:unique,reports:uniqueReports});
        const saved = changeWorkspace(ws => {
          const existingReports = reporting.reports(ws);
          const updates = uniqueReports.filter(newReport => !newReport.partial ||
            !existingReports.some(existingReport => existingReport.id === newReport.id && !existingReport.partial));
          return {...ws,records:merge(ws,unique),reports:data.mergeBy(existingReports,updates,report => report.id)};
        });
        resetFilters(newest);
        state.modes.overview = 'month';
        dialog.close();
        navigate('overview');
        render();
        changedMessage(uniqueReports.length ? '已读取 ' + num(uniqueReports.length) + ' 份报表，共 ' +
          num(uniqueReports.reduce((sum,report) => sum + report.rows.length,unique.length)) + ' 条素材记录。' :
          '已导入 ' + num(unique.length) + ' 条投放明细。',saved);
      }
    }
  });
}

function exportPeriod() {
  const scope = selection('overview');
  const { items } = overviewMaterials(scope);
  if (scope.native) {
    downloadFile('萌宠素材汇总-' + scope.range.start + '.csv',reporting.snapshot(items,scopeTitle(scope)),'text/csv;charset=utf-8');
    notify('已导出 ' + num(items.length) + ' 条素材。');
    return;
  }
  const ids = new Set(items.map(item => item.id));
  const filtered = scope.rows.filter(row => ids.has(row.id));
  downloadFile('萌宠投放明细-' + scope.key + '.csv',data.writeCsv(filtered),'text/csv;charset=utf-8');
  notify('已导出 ' + num(filtered.length) + ' 条明细。');
}

function previewError(video) {
  const stage = video.closest('.creative-preview');
  if (!stage) return;
  const message = stage.querySelector('[data-preview-error]');
  const play = stage.querySelector('.preview-trigger');
  const restore = document.activeElement === play || document.activeElement === video;
  message.hidden = false;
  play.hidden = true;
  video.controls = false;
  video.tabIndex = -1;
  if (restore) message.querySelector('a')?.focus({preventScroll:true});
}

async function playPreview(trigger) {
  const video = trigger.closest('.creative-preview').querySelector('video');
  if (video.error) {
    previewError(video);
    return;
  }
  video.controls = true;
  try {
    await video.play();
    if (!trigger.isConnected || (dialog.contains(video) && !dialog.open)) return;
    trigger.hidden = true;
    video.tabIndex = 0;
    video.focus({preventScroll:true});
  } catch {
    if (video.error) previewError(video);
    else video.controls = false;
  }
}

const actions = {
  grain(value, element) {
    const modes = state.page === 'library' ? ['week','month','quarter'] : ['week','month'];
    if (has(state.modes,state.page) && modeOptions(state.page,modes).includes(value)) {
      state.modes[state.page] = value;
      state.overviewLimit = 8;
      state.libraryLimit = libraryPageSize;
      render(element.id);
    }
  },
  'focus-report'(value) {
    if (!latestReports().some(report => report.id === value)) return;
    const page = state.page === 'library' ? 'library' : 'overview';
    state.keys.report = value;
    state.modes[page] = 'report';
    state.overviewLimit = 8;
    state.libraryLimit = libraryPageSize;
    if (state.page === page) render('period-report');
    else navigate(page);
    window.scrollTo(0,0);
  },
  'library-list'(value,element) {
    if (!['candidates','qualified','above'].includes(value)) return;
    state.libraryList = value;
    render(element.id);
  },
  'to-library'() {
    state.modes.library = state.modes.overview;
    state.libraryPlatform = state.platform;
    state.direction = 'all';
    state.librarySearch = '';
    state.libraryLimit = libraryPageSize;
    navigate('library');
  },
  'more-overview'() { state.overviewLimit += 8; render(); },
  'more-library'() { state.libraryLimit += libraryPageSize; render(); },
  'direction-primary'(value,element) {
    state.primaryDirection = state.primaryDirection === value ? '' : value;
    state.directionDimension = 'topic';
    render(element.id);
  },
  'direction-dimension'(value,element) {
    state.directionDimension = value;
    render(element.id);
  },
  'direction-items':viewDirectionItems,
  'export-direction':exportDirectionItems,
  'add-direction'() { editDirection(); },
  'edit-direction':editDirection,
  'add-okr'() { editOkr(); },
  'edit-okr':editOkr,
  'edit-okr-intro':editOkrIntro,
  'edit-okr-group':editOkrGroup,
  'edit-okr-execution':editOkrExecution,
  'edit-team-ai-budget':editTeamAiBudget,
  'edit-review':editReview,
  'edit-workbook-review':editWorkbookReview,
  'publish-viewer':openPublishViewer,
  'edit-public-review':editPublicReview,
  'edit-public-kr':editPublicKr,
  'retry-auto-sync'() { flushAutoSync(true); },
  'add-kr'() {
    const editor = dialog.querySelector('#kr-editor');
    editor.insertAdjacentHTML('beforeend',krEditorRow());
    editor.lastElementChild.querySelector('input').focus();
  },
  'remove-kr'(_value,element) {
    const row = element.closest('fieldset');
    const rows = dialog.querySelectorAll('[data-kr]');
    if (rows.length === 1) {
      dialog.querySelector('#form-error').textContent = '一个目标至少保留一项关键结果。';
      row.querySelector('input').focus();
      return;
    }
    (row.nextElementSibling || row.previousElementSibling).querySelector('input').focus();
    row.remove();
    dialog.querySelector('#form-error').textContent = '';
  },
  'edit-note':editNote,
  creative:viewCreative,
  'creative-video':viewCreativeVideo,
  'play-preview'(_value,trigger) { playPreview(trigger); },
  rules:editRules,
  import() { importDialog('csv'); },
  restore() { importDialog('backup'); },
  template() {
    downloadFile('萌宠投放明细模板.csv',data.writeCsv([]),'text/csv;charset=utf-8');
    if (!dialog.open) notify('CSV 模板已下载。');
  },
  'export-period':exportPeriod,
  'export-all'() {
    downloadFile('萌宠投放全部明细.csv',data.writeCsv(current().records.filter(row => row.date >= data.launch)),'text/csv;charset=utf-8');
    notify('正式项目的投放明细已导出。');
  },
  'export-backup'() {
    const {pendingAutoSync,...actual} = current();
    const snapshot = {...actual,records:actual.records.filter(row => row.date >= data.launch),reports:reporting.activeReports(actual)};
    downloadFile('萌宠项目备份-' + data.today() + '.json',JSON.stringify({version:1,workspace:snapshot},null,2),'application/json;charset=utf-8');
    notify('正式项目备份已导出。');
  },
  'close-modal':closeModal
};

document.addEventListener('click',event => {
  const trigger = event.target.closest('[data-action]');
  if (trigger) {
    const action = trigger.dataset.action;
    if (has(actions,action) && !formPending && !(readOnly && editActions.has(action))) actions[action](trigger.dataset.value,trigger);
    return;
  }
  const nav = event.target.closest('[data-view], .skip-link');
  if (!nav || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  if (nav.matches('.skip-link')) main.focus();
  else navigate(nav.dataset.view);
});

function handleMediaError(event) {
  if (event.target instanceof HTMLImageElement) event.target.hidden = true;
  if (event.target instanceof HTMLVideoElement) previewError(event.target);
}
view.addEventListener('error',handleMediaError,true);
dialog.addEventListener('error',handleMediaError,true);
view.addEventListener('play',event => {
  if (!(event.target instanceof HTMLVideoElement)) return;
  for (const other of view.querySelectorAll('.creative-preview video')) {
    if (other !== event.target && !other.paused) other.pause();
  }
},true);

view.addEventListener('change',event => {
  const field = event.target.dataset.field;
  if (!field) return;
  if (field.startsWith('period-')) state.keys[field.slice(7)] = event.target.value;
  else if (event.target.type === 'checkbox') state[field] = event.target.checked;
  else state[field] = event.target.value;
  state.overviewLimit = 8;
  state.libraryLimit = libraryPageSize;
  render(event.target.id);
});
view.addEventListener('input',event => {
  const field = event.target.dataset.search;
  if (!field) return;
  state[field] = event.target.value;
  if (event.isComposing) return;
  state.overviewLimit = 8;
  state.libraryLimit = libraryPageSize;
  render(event.target.id,event.target.selectionStart);
});
view.addEventListener('compositionend',event => {
  const field = event.target.dataset.search;
  if (field) {
    state[field] = event.target.value;
    state.overviewLimit = 8;
    state.libraryLimit = libraryPageSize;
    render(event.target.id,event.target.selectionStart);
  }
});

dialog.addEventListener('submit',async event => {
  event.preventDefault();
  if (formPending || !formHandler) return;
  const input = new FormData(event.target);
  const submit = event.submitter;
  const error = dialog.querySelector('#form-error');
  const file = dialog.querySelector('input[type=file]');
  error.textContent = '';
  file?.removeAttribute('aria-invalid');
  if (submit) submit.disabled = true;
  formPending = true;
  event.target.setAttribute('aria-busy','true');
  try {
    await formHandler(input);
  } catch (failure) {
    error.textContent = failure.message || '保存失败，请检查填写内容。';
    if (file) {
      file.setAttribute('aria-invalid','true');
      file.focus();
    }
  } finally {
    if (submit) submit.disabled = false;
    formPending = false;
    event.target.removeAttribute('aria-busy');
  }
});
dialog.addEventListener('cancel',event => {
  if (formPending) event.preventDefault();
});
dialog.addEventListener('close',() => {
  if (dialog.open) return;
  const video = dialog.querySelector('.creative-preview video');
  if (video) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  if (returnFocus?.isConnected) returnFocus.focus({preventScroll:true});
  else if (!document.activeElement?.closest('main')) main.focus({preventScroll:true});
  returnFocus = null;
});
window.addEventListener('hashchange',() => {
  const page = hashPage();
  if (page === state.page || location.hash === '#main') return;
  state.page = page;
  window.scrollTo(0,0);
  render();
});
window.addEventListener('storage',event => {
  if (readOnly || event.key !== storageKey || unsavedWorkspace) return;
  const saved = load(data.empty());
  workspace = hydrate(saved);
  if (hasWithdrawnData(saved)) unsavedWorkspace = !persist(workspace);
  render();
  if (liveEditor) flushAutoSync();
});

let viewerVersion = '';
let viewerLoading = false;
function viewerIsIdle() {
  return !document.hidden && !dialog.open && ![...view.querySelectorAll('video')].some(video => !video.paused && !video.ended);
}

async function refreshLiveViewer() {
  if (viewerLoading || !viewerIsIdle()) return;
  viewerLoading = true;
  try {
    const latest = await publishedSnapshot(viewerVersion);
    if (!latest || latest.tag === viewerVersion || !viewerIsIdle()) return;
    const previousDate = reporting.newestDate(workspace);
    const previousReport = latestReports()[0]?.id;
    const previousOkr = latestOkrMonth(workspace);
    workspace = latest.workspace;
    viewerVersion = latest.tag;
    const date = reporting.newestDate(workspace);
    if (date && previousDate) {
      for (const mode of Object.keys(data.modes)) {
        if (state.keys[mode] === data.keyFor(mode,previousDate)) state.keys[mode] = data.keyFor(mode,date);
      }
    }
    if (!previousReport || state.keys.report === previousReport) state.keys.report = latestReports()[0]?.id ?? '';
    if (!previousOkr || state.keys.okr === previousOkr) {
      state.keys.okr = latestOkrMonth(workspace) ?? state.keys.month;
    }
    render(document.activeElement?.id,document.activeElement?.selectionStart);
  } catch {
    // The last successfully loaded view stays available when the feed is temporarily unreachable.
  } finally {
    viewerLoading = false;
  }
}

const syncViewerButton = document.querySelector('#sync-viewer');
if (syncViewerButton) syncViewerButton.hidden = !liveEditor;
render();
if (liveViewer) {
  refreshLiveViewer();
  document.addEventListener('visibilitychange',refreshLiveViewer);
  setInterval(refreshLiveViewer,30000);
}
if (liveEditor) {
  flushAutoSync();
  window.addEventListener('online',() => flushAutoSync(true));
}
