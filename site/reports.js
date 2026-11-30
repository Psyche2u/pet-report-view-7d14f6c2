'use strict';

const PetReports = (() => {
  const data = PetData;
  const kinds = {
    tencent: { platform: '腾讯广告3.0', spend: '花费', impressions: '曝光次数' },
    unrestricted: { platform: '不限报表', spend: '消耗', impressions: '展示数' }
  };
  const primaryDirections = ['模拟经营','AI剧情','AI展示','fake副玩法','订单'];
  const mainTags = new Map([
    ['模拟经营','模拟经营'],['AI剧情','AI剧情'],['AI展示','AI展示'],
    ['FAKE','fake副玩法'],['FAKE副玩法','fake副玩法'],['订单','订单'],
    ['半屏订单','订单'],['全屏订单','订单']
  ]);
  const formatChange = /^(横改竖|竖改横|横转竖|竖转横)/;
  const metadataTag = /^(自产|外包|共创|外采|横版|横板|竖版|竖板|脚本\s*[0-9一二三四五六七八九十]+|\d+x\d+)$/i;
  const reportIds = report => report.kind + '|' + report.start + '|' + report.end;
  const reports = ws => ws.reports ?? [];
  const activeReports = ws => reports(ws).filter(report => report.start >= data.launch);
  const has = (object,key) => Object.prototype.hasOwnProperty.call(object,key);
  const strip = value => String(value ?? '').trim();
  const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  const nativeDate = value => value.replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');
  const validCutoff = value => /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value ?? '');

  function fileCutoff(fileName) {
    const [,hour,min] = /(?:^|[-_\s])(\d{1,2})点(\d{1,2})分/.exec(fileName) ?? [];
    const time = hour == null ? '' : hour.padStart(2,'0') + ':' + min.padStart(2,'0');
    return validCutoff(time) ? time : '';
  }

  function dateRange(value) {
    if (isDate(value)) return [value,value];
    const match = /^(\d{8})\s*[-–—~至]\s*(\d{8})$/.exec(value);
    if (match) {
      const start = nativeDate(match[1]), end = nativeDate(match[2]);
      if (isDate(start) && isDate(end) && start <= end) return [start,end];
    }
    throw new Error('无法识别报表时间「' + value + '」。支持 YYYY-MM-DD 和 YYYYMMDD-YYYYMMDD。');
  }

  const num = (value, rate = false) => {
    const str = strip(value).replace(/[,¥￥\s]/g,'');
    if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?%?$/i.test(str)) return null;
    const metric = Number(str.replace(/%$/,''));
    return Number.isFinite(metric) && metric >= 0 ? metric / (rate ? 100 : 1) : null;
  };

  function tags(name) {
    const parts = name.split(/[-－—]/).map(strip);
    const code = (/^MC\d+/i.exec(parts[0])?.[0] ?? '').toUpperCase();
    const marker = parts.findIndex(part => part === '原创' || part === '迭代');
    const direction = marker === -1 ? '' : parts.slice(marker + 1)
      .find(part => !/^(横改竖|竖改横|横转竖|竖转横|横版|竖版|横板|竖板)$/.test(part));
    return { code, direction: direction || '待归类' };
  }

  function classifyDirection(name) {
    const segments = name.split(/[-－—]/).map(strip);
    const marker = segments.findIndex(tag => tag === '原创' || tag === '迭代');
    const start = marker >= 0 ? marker + 1 : /^MC\d+/i.test(segments[0]) ? 1 : 0;
    const parts = segments.slice(start).map(part => part.replace(formatChange,'').trim()).filter(Boolean);
    const primaryIndex = parts.findIndex(part => mainTags.has(part.toUpperCase()));
    if (primaryIndex === -1) return null;
    const matched = parts[primaryIndex];
    const primary = mainTags.get(matched.toUpperCase());
    const tail = parts.slice(primaryIndex + 1);
    const attribution = tail.findIndex(part => ['自产','外包','共创','外采'].includes(part));
    const content = attribution < 0 ? tail : tail.slice(0,attribution);
    const topic = content.find(part => !metadataTag.test(part) && !part.includes('前帧')) ?? '未标二级方向';
    const front = [...new Set(parts.filter(part => part.includes('前帧')))].join(' + ') || '未标前帧';
    const subtype = matched === '半屏订单' || matched === '全屏订单' ? matched : '';
    return { primary,topic,front,subtype };
  }
  const classifyCreative = item => classifyDirection(item.name) ?? classifyDirection(item.direction);

  function directionTree(rows) {
    const materials = data.groupCreatives(rows);
    const leaders = new Set(data.spendTop15(materials).map(item => item.id));
    const byMaterial = new Map(materials.map(item => [item.id,classifyCreative(item)]));
    const nodes = primaryDirections.map(name => ({name,rows:[],topics:new Map(),fronts:new Map()}));
    const byName = new Map(nodes.map(node => [node.name,node]));
    const unclassified = [];
    const add = (buckets, name, subtype, row) => {
      const key = JSON.stringify([name,subtype]);
      if (!buckets.has(key)) buckets.set(key,{key,name,subtype,rows:[]});
      buckets.get(key).rows.push(row);
    };
    for (const row of rows) {
      const match = byMaterial.get(row.id);
      if (!match) {
        unclassified.push(row);
        continue;
      }
      const node = byName.get(match.primary);
      node.rows.push(row);
      add(node.topics,match.topic,match.subtype,row);
      add(node.fronts,match.front,'',row);
    }
    const summarize = group => {
      const items = data.groupCreatives(group.rows);
      return { ...group,stats:data.stats(group.rows),count:items.length,active:items.filter(item => item.spend > 0).length,
        effective:items.filter(data.isEffectiveMaterial).length,topCount:items.filter(item => leaders.has(item.id)).length };
    };
    const bySpend = buckets => [...buckets.values()].map(summarize).sort((a,b) =>
      b.stats.spend - a.stats.spend || a.name.localeCompare(b.name,'zh-CN'));
    return { groups:nodes.map(node => ({...summarize(node),topics:bySpend(node.topics),fronts:bySpend(node.fronts)})),
      unclassified:summarize({rows:unclassified}) };
  }

  function rawMetrics(row, kind) {
    if (kind === 'tencent') {
      return {
        ctrReported: num(row['点击率'],true),
        regCostReported: num(row['注册人数成本（平台上报）']),
        dayOneRoiReported: num(row['综合归因首日付费ROI'],true),
        dayThreeRoiReported: num(row['综合归因3日付费ROI'],true),
        roiReported: num(row['综合归因7日付费ROI'],true),
        paidAmount: num(row['付费金额']),
        paidCount: num(row['付费次数']),
        registrations: null,
        paidCostReported: null
      };
    }
    return {
      ctrReported: null, regCostReported: num(row['注册成本']), dayOneRoiReported: null,
      roiReported: null, paidAmount: null, paidCount: null, registrations: num(row['注册数']),
      paidCostReported: num(row['付费成本'])
    };
  }

  function nativeReport(array, fileName, kind) {
    const header = array[0].map(strip);
    const format = kinds[kind];
    const fields = ['时间','素材ID','素材名',format.spend,format.impressions];
    const missing = fields.filter(field => !header.includes(field));
    if (missing.length) throw new Error('原始报表缺少「' + missing.join('、') + '」列。');
    const arrayToObject = cells => Object.fromEntries(header.map((field,index) => [field,strip(cells[index])]));
    const detail = [];
    let total = null;
    let window = null;
    const ids = new Set();
    for (const [i,cells] of array.slice(1).entries()) {
      const row = arrayToObject(cells);
      if (row['时间'] === '总计' || row['时间'] === '合计') { total = row; continue; }
      const [start,end] = dateRange(row['时间']);
      if (start < data.launch) throw new Error('请按项目开投日 ' + data.launch + ' 起导出报表。');
      if (window && (start !== window.start || end !== window.end)) {
        throw new Error('同一份原始素材报表有多个统计区间。请按报表区间分别导出。');
      }
      window = { start,end };
      const id = row['素材ID'];
      const name = row['素材名'];
      const spend = num(row[format.spend]);
      const impressions = num(row[format.impressions]);
      if (!id || !name || spend === null || !Number.isSafeInteger(impressions)) {
        throw new Error('原始报表第 ' + (i + 2) + ' 行的素材、消耗或展示量有误。');
      }
      const unique = id + '|' + (row['媒体素材ID'] || '');
      if (ids.has(unique)) throw new Error('原始报表包含重复素材行，请检查素材 ID 与媒体素材 ID。');
      ids.add(unique);
      detail.push({
        id, name, ...tags(name), date: end, platform: format.platform, spend, impressions,
        url: data.safeUrl(row['素材预览']), cover: '', clicks: null, conversions: null, revenue: null,
        ...rawMetrics(row,kind)
      });
    }
    if (!detail.length) throw new Error('原始报表中没有素材行。');
    const sourceTotal = total && Math.abs(data.stats(detail).spend - num(total[format.spend])) <= .02 &&
      data.stats(detail).impressions === num(total[format.impressions]) ? rawMetrics(total,kind) : null;
    const cutoff = fileCutoff(fileName);
    const report = {
      ...window, kind, platform:format.platform, metricVersion:3, cutoff, partial:Boolean(cutoff) || /上半天|半天|上午|午间/.test(fileName),
      fileName:strip(fileName).slice(0,200), rows:detail, sourceTotal
    };
    return { ...report, id:reportIds(report) };
  }

  function parse(text, fileName) {
    const parsed = data.csvRows(text);
    const header = (parsed[0] ?? []).map(strip);
    if (header.includes('时间') && (header.includes('花费') || header.includes('展示数'))) {
      const kind = header.includes('花费') ? 'tencent' : 'unrestricted';
      return { records:[], reports:[nativeReport(parsed,fileName,kind)] };
    }
    const records = data.readCsv(text);
    if (records.some(record => record.date < data.launch)) throw new Error('请只导入 ' + data.launch + ' 起的投放明细。');
    return { records,reports:[] };
  }

  const sortReports = (a,b) => b.end.localeCompare(a.end) || b.start.localeCompare(a.start) ||
    a.platform.localeCompare(b.platform,'zh-CN');
  const newestDate = ws => [...ws.records.map(row => row.date).filter(date => date >= data.launch),...activeReports(ws).map(report => report.end)].sort().at(-1) || '';
  const platforms = ws => [...new Set([...ws.records.filter(row => row.date >= data.launch).map(row => row.platform),...activeReports(ws).map(report => report.platform)])];
  const platformLabel = platform => platform === '腾讯广告3.0' ? '腾讯广告 3.0' : platform;
  const dayLabel = (r, withYear = false) => {
    const start = withYear ? r.start.replaceAll('-','.') : data.shortDay(r.start);
    const period = r.start === r.end ? start : start + '–' + (r.start.slice(0,4) === r.end.slice(0,4) ? data.shortDay(r.end) : r.end.replaceAll('-','.'));
    return period + (r.cutoff ? ' 截至 ' + r.cutoff : r.partial ? ' 上半天' : '');
  };
  const reportLabel = (r, withYear = false) => dayLabel(r,withYear) + ' · ' + platformLabel(r.platform);
  const intersects = (left,right) => left.start <= right.end && left.end >= right.start;
  const equivalent = (a,b) => a === b ||
    ((a === '腾讯广告' || a === '腾讯广告3.0') && (b === '腾讯广告' || b === '腾讯广告3.0'));
  const scopesOverlap = (a,b) => equivalent(a,b) || a === kinds.unrestricted.platform || b === kinds.unrestricted.platform;

  function select(ws, range, platform = 'all', exactId = '') {
    range = data.projectRange(range);
    if (exactId) {
      const active = activeReports(ws).find(entry => entry.id === exactId);
      return { rows:active?.rows ?? [], reports:active ? [active] : [], excluded:[], overriddenDays:0 };
    }
    const matching = activeReports(ws).filter(entry => intersects(entry,range) && (platform === 'all' || equivalent(entry.platform,platform)));
    const contained = matching.filter(entry => entry.start >= range.start && entry.end <= range.end);
    const candidates = contained.sort((a,b) => data.days(b.start,b.end) - data.days(a.start,a.end) || Number(a.partial) - Number(b.partial) || sortReports(a,b));
    const chosen = [];
    for (const candidate of candidates) {
      if (!chosen.some(entry => intersects(entry,candidate) && scopesOverlap(entry.platform,candidate.platform))) chosen.push(candidate);
    }
    const samePlatform = platform === 'all' ? ws.records : ws.records.filter(row => equivalent(row.platform,platform));
    const daily = data.filter(samePlatform,range);
    const includedDays = daily.filter(row => !chosen.some(entry => row.date >= entry.start && row.date <= entry.end && scopesOverlap(entry.platform,row.platform)));
    return {
      rows:[...includedDays,...chosen.flatMap(entry => entry.rows)],
      reports:chosen.sort((a,b) => a.start.localeCompare(b.start)),
      excluded:matching.filter(entry => !chosen.includes(entry)).map(entry => ({ report:entry, crossBoundary:!contained.includes(entry) })),
      overriddenDays:daily.length - includedDays.length
    };
  }

  function totals(scope) {
    const aggregate = data.stats(scope.rows);
    if (scope.reports.length !== 1 || scope.reports[0].rows.length !== scope.rows.length) {
      if (!aggregate.dayOneSpend) return aggregate;
      const correction = scope.reports.reduce((difference,report) => {
        const reported = report.sourceTotal?.dayOneRoiReported;
        if (reported == null) return difference;
        const values = data.stats(report.rows);
        return values.dayOneRoi == null ? difference : difference + values.dayOneSpend * (reported - values.dayOneRoi);
      },0);
      return {...aggregate,dayOneRoi:aggregate.dayOneRoi + correction / aggregate.dayOneSpend};
    }
    const { sourceTotal } = scope.reports[0];
    if (!sourceTotal) return aggregate;
    return {
      ...aggregate,
      ctr:sourceTotal.ctrReported ?? aggregate.ctr,
      dayOneRoi:sourceTotal.dayOneRoiReported ?? aggregate.dayOneRoi,
      dayThreeRoi:sourceTotal.dayThreeRoiReported ?? aggregate.dayThreeRoi,
      reportRoi:sourceTotal.roiReported ?? aggregate.reportRoi,
      paidCost:sourceTotal.paidCostReported > 0 ? sourceTotal.paidCostReported : aggregate.paidCost,
      registrationCost:sourceTotal.regCostReported > 0 ? sourceTotal.regCostReported : aggregate.registrationCost
    };
  }

  function restore(list) {
    if (list == null) return [];
    if (!Array.isArray(list)) throw new Error('备份中的原始报表无效。');
    const numericFields = ['ctrReported','regCostReported','dayOneRoiReported','dayThreeRoiReported','roiReported','paidAmount','paidCount','registrations','paidCostReported'];
    const validMetric = value => typeof value === 'number' && Number.isFinite(value) && value >= 0;
    const validateMetrics = row => Object.fromEntries(numericFields.map(key => [key,validMetric(row?.[key]) ? row[key] : null]));
    return list.map(report => {
      if (!report || !has(kinds,report.kind) || !isDate(report.start) || !isDate(report.end) ||
        report.start > report.end || !Array.isArray(report.rows) || !report.rows.length) {
        throw new Error('备份中的原始报表区间无效。');
      }
      const platform = kinds[report.kind].platform;
      const rows = report.rows.map(row => {
        if (!row || !strip(row.id) || !strip(row.name) || !validMetric(row.spend) || !Number.isSafeInteger(row.impressions) || row.impressions < 0) {
          throw new Error('备份中的素材报表行无效。');
        }
        return {
          id:strip(row.id), name:strip(row.name), ...tags(strip(row.name)), date:report.end, platform, spend:row.spend,
          impressions:row.impressions, url:data.safeUrl(row.url), cover:'', clicks:null, conversions:null, revenue:null,
          ...validateMetrics(row)
        };
      });
      const cutoff = validCutoff(report.cutoff) ? report.cutoff : fileCutoff(strip(report.fileName));
      const metricVersion = [2,3].includes(report.metricVersion) ? report.metricVersion : 1;
      return { id:reportIds(report), kind:report.kind, start:report.start, end:report.end, platform, metricVersion,
        cutoff, partial:Boolean(cutoff) || report.partial === true, fileName:strip(report.fileName).slice(0,200), rows,
        sourceTotal:report.sourceTotal ? validateMetrics(report.sourceTotal) : null };
    });
  }

  function snapshot(items, caption) {
    const pct = value => value == null ? '' : (value * 100).toFixed(2) + '%';
    const money = value => value == null ? '' : value.toFixed(2);
    const lines = items.map(item => [caption,item.id,item.name,item.channels.map(platformLabel).join(' / '),item.direction,
      money(item.spend),pct(item.dayOneRoi),money(item.paidCost),item.impressions,pct(item.ctr),item.registrations ?? '',money(item.registrationCost),
      pct(item.dayThreeRoi),pct(item.reportRoi ?? item.roi),money(item.paidAmount),item.paidCount ?? '',item.url,data.isEffectiveMaterial(item) ? '是' : '否']);
    const header = ['统计范围','素材ID','素材名称','来源','方向','消耗','首日付费ROI','付费成本','展示量','点击率','注册数','注册成本','3日付费ROI','7日付费ROI（有报表值部分）',
      '付费金额','付费次数','素材预览','有效素材'];
    return '\uFEFF' + [header,...lines].map(line => line.map(value => data.csvCell(value,true)).join(',')).join('\r\n') + '\r\n';
  }

  return { parse, reports, activeReports, restore, select, totals, newestDate, platforms, platformLabel, dayLabel, reportLabel, sortReports,
    classifyDirection, classifyCreative, directionTree, snapshot };
})();
