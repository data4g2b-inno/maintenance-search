'use strict';

const stages = {
  contracts: {name:'계약내역', date:'계약일', title:'계약명', amount:'계약금액', end:'만료 예정일'},
  notices: {name:'입찰공고', date:'공고일', title:'공고명', amount:'사업금액', end:'입찰 마감일'},
  plans: {name:'발주계획', date:'계획일', title:'사업명', amount:'발주금액', end:''},
};
const views = {current:'현재 유지보수 업체', recent:'최근 계약내역', long:'3년 이상 계약·반복 수주'};
const get = id => document.getElementById(id);
const form = get('filters');
const number = new Intl.NumberFormat('ko-KR');
const seoulDay = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const cache = new Map();
let active;
let view = 'current';
let loadVersion = 0;
let rows = [];
let filtered = [];
let page = 1;
let available = false;

const showingHistory = () => active === 'contracts' && view === 'long';
const area = org => org.trim().split(/\s+/, 1)[0];
function municipalDistrict(org) {
  const [region, district] = org.trim().split(/\s+/);
  return district && /[시군구]$/.test(district) ? `${region} ${district}` : '';
}

function setDateDefaults() {
  form.elements.start.value = '';
  form.elements.end.value = '';
  if (active === 'contracts' && view === 'recent') {
    const today = seoulDay();
    const [year, month, day] = today.split('-').map(Number);
    const lastDay = new Date(Date.UTC(year - 1, month, 0)).getUTCDate();
    form.elements.start.value = new Date(Date.UTC(year - 1, month - 1, Math.min(day, lastDay))).toISOString().slice(0, 10);
    form.elements.end.value = today;
  }
}

function refreshDistricts(previous = '') {
  const region = form.elements.region.value;
  const districts = [...new Set(rows.filter(row => !region || area(row[2]) === region)
    .map(row => municipalDistrict(row[2])).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko'));
  form.elements.district.replaceChildren(new Option('전체 시·군·구', ''), ...districts.map(name => new Option(name, name)));
  if (districts.includes(previous)) form.elements.district.value = previous;
}

function hasCurrentContract(history, today) {
  return history.evidence.some(([, , , , start, end]) => start && end && start <= today && today <= end);
}

function filterRows() {
  if (!available) return;
  const {query, region, district, start, end, basis} = Object.fromEntries(new FormData(form));
  if (start && end && start > end) {
    get('status').textContent = '종료일은 시작일 이후로 지정해 주세요.';
    return;
  }
  const alternatives = query.toLocaleLowerCase('ko-KR').split(/[,，]/).map(group => group.trim().split(/\s+/).filter(Boolean)).filter(group => group.length);
  const today = seoulDay();
  filtered = rows.filter(([day, title, org, company, , ref, , expires, begins, , history]) => {
    if (region && area(org) !== region || district && municipalDistrict(org) !== district) return false;
    if (history) {
      if ((start && history.day < start) || (end && history.first > end)) return false;
      if (basis === 'continuous' && !history.intervals.length || basis === 'repeat' && history.years.length < 3) return false;
      if (basis === 'active' && !hasCurrentContract(history, today)) return false;
    } else {
      if ((start && day < start) || (end && day > end)) return false;
      if (active === 'contracts' && view === 'current' && (!begins || !expires || begins > today || expires < today || !company.trim())) return false;
    }
    if (!alternatives.length) return true;
    const searchable = [title, org, company, ref].join(' ').toLocaleLowerCase('ko-KR');
    return alternatives.some(group => group.every(word => searchable.includes(word)));
  });
  if (active === 'contracts' && view === 'current') {
    const seen = new Set();
    filtered = filtered.filter(row => {
      const key = JSON.stringify([row[2], row[3].replace(/주식회사|㈜|\(주\)|\s+/g, ''), row[1].replace(/\s+/g, '')]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  page = 1;
  get('status').textContent = filtered.length ? `검색 결과 ${number.format(filtered.length)}건` : '검색 조건에 맞는 자료가 없습니다.';
  const amounts = filtered.filter(row => Number.isSafeInteger(row[4]));
  get('amount').textContent = amounts.length ? `총 ${stages[active].amount} ${number.format(amounts.reduce((sum, row) => sum + BigInt(row[4]), 0n))}원` : '';
  render();
}

function cols() {
  if (showingHistory()) return [[2,'지자체·수요기관'], [3,'업체'], [1,'대표 사업명'], [11,'판정 근거'], [12,'수주 연도'], [10,'계약 근거']];
  const s = stages[active];
  return [[0, s.date], [1, s.title], [2, '수요기관'], ...(active === 'contracts' ? [[3, '업체']] : []),
          [4, s.amount], ...(active === 'contracts' ? [[8, '시작일']] : []), ...(s.end ? [[7, s.end]] : []), [6, '원문']];
}

function basisText(history) {
  return [history.intervals.length && '3년 이상 수행기간', history.years.length >= 3 && '3개 연도 이상 반복 수주'].filter(Boolean).join(' · ');
}

function historyEvidence(history) {
  const details = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = `근거 ${history.evidence.length}건`;
  const list = document.createElement('ul');
  for (const [day, title, reference, url, start, end, basis] of history.evidence) {
    const item = document.createElement('li');
    item.textContent = `${day} ${title}`;
    if (start && end || reference) {
      const info = document.createElement('small');
      info.textContent = [reference, start && end && `${start} ~ ${end}${basis === '산정' ? ' (산정)' : ''}`].filter(Boolean).join(' · ');
      item.append(info);
    }
    if (safeLink(url)) {
      const link = document.createElement('a');
      link.href = safeLink(url);
      link.textContent = '나라장터 원문 ↗';
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      item.append(link);
    }
    list.append(item);
  }
  details.append(summary, list);
  return details;
}

function safeLink(value) {
  if (!value) return '';
  try {
    const url = new URL(value);
    return ['https:', 'http:'].includes(url.protocol) && (url.hostname === 'g2b.go.kr' || url.hostname.endsWith('.g2b.go.kr')) ? url.href : '';
  } catch { return ''; }
}

function render() {
  const size = Number(get('page-size').value);
  const pages = Math.ceil(filtered.length / size);
  get('page-number').textContent = `${pages ? page : 0} / ${pages}`;
  get('first').disabled = get('prev').disabled = page <= 1;
  get('next').disabled = get('last').disabled = page >= pages;
  get('download').disabled = !filtered.length;
  const content = document.createDocumentFragment();
  const today = seoulDay();
  for (const row of filtered.slice((page - 1) * size, page * size)) {
    const tr = document.createElement('tr');
    for (const [field] of cols()) {
      const td = document.createElement('td');
      const value = row[field];
      if (field === 10) {
        td.append(historyEvidence(value));
      } else if (field === 11) {
        td.textContent = basisText(row[10]);
        if (hasCurrentContract(row[10], today)) {
          const status = document.createElement('small');
          status.className = 'running';
          status.textContent = '현재 진행 계약 포함';
          td.append(status);
        }
        for (const [start, end] of row[10].intervals) {
          const detail = document.createElement('small');
          detail.textContent = `${start} ~ ${end}`;
          td.append(detail);
        }
      } else if (field === 12) {
        td.textContent = row[10].years.join(', ');
      } else if (field === 6 && safeLink(value)) {
        const link = document.createElement('a');
        link.href = safeLink(value);
        link.textContent = '열기 ↗';
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        td.append(link);
      } else {
        td.textContent = value ?? '—';
        if (!td.textContent) td.textContent = '—';
      }
      if (field === 4) {
        td.className = 'money';
        td.textContent = Number.isSafeInteger(value) ? number.format(value) + '원' : '—';
      }
      if (field === 1 && row[5]) {
        const ref = document.createElement('small');
        ref.textContent = row[5];
        td.append(ref);
      }
      if (field === 7 || field === 8) {
        td.className = 'end';
        if (field === 7 && active === 'contracts' && value) {
          const state = document.createElement('small');
          const label = value < today ? '만료' : row[8] > today ? '시작 예정' : '진행 중';
          state.textContent = label + (row[9] === '산정' ? ' · 기간 산정' : '');
          td.append(state);
        }
      }
      tr.append(td);
    }
    content.append(tr);
  }
  get('rows').replaceChildren(content);
}

async function selectStage(stage, nextView = view) {
  const version = ++loadVersion;
  const selectedRegion = form.elements.region.value;
  const selectedDistrict = form.elements.district.value;
  active = stage;
  view = nextView;
  available = false;
  filtered = [];
  page = 1;
  setDateDefaults();
  form.elements.basis.value = '';
  get('contract-views').hidden = stage !== 'contracts';
  get('history-filter').hidden = !showingHistory();
  get('result-heading').textContent = stage === 'contracts' ? views[view] : stages[stage].name;
  get('status').textContent = '자료를 불러오는 중입니다.';
  get('amount').textContent = '';
  get('footnote').textContent = '';
  for (const button of document.querySelectorAll('[data-stage]')) button.setAttribute('aria-pressed', String(button.dataset.stage === stage));
  for (const button of document.querySelectorAll('[data-view]')) button.setAttribute('aria-pressed', String(button.dataset.view === view));
  const heading = document.createElement('tr');
  for (const [, label] of cols()) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    heading.append(th);
  }
  get('columns').replaceChildren(heading);
  render();
  const dataset = showingHistory() ? 'long-contracts' : stage;
  try {
    if (!cache.has(dataset)) cache.set(dataset, fetch(`data/${dataset}.json`, {cache:'no-cache'}).then(response => {
      if (!response.ok) throw Error('Data load failed');
      return response.json();
    }).catch(error => { cache.delete(dataset); throw error; }));
    const data = await cache.get(dataset);
    if (version !== loadVersion) return;
    rows = showingHistory() ? data.map(group => [group.day, group.title, group.org, group.company, null, '', '', '', '', '', group]) : data;
    available = true;
    const regions = [...new Set(rows.map(row => area(row[2])))].sort((a, b) => a.localeCompare(b, 'ko'));
    form.elements.region.replaceChildren(new Option('전국', ''), ...regions.map(region => new Option(region, region)));
    if (regions.includes(selectedRegion)) form.elements.region.value = selectedRegion;
    refreshDistricts(selectedDistrict);
    if (showingHistory()) {
      get('footnote').textContent = '출처 나라장터 · 동일 기관·업체의 사업명 유사도 80% 이상을 묶었습니다. 수행기간 3년 이상과 서로 다른 3개 연도의 반복 수주를 구분하며, 기간 산정은 계약 원문을 확인해 주세요.';
    } else {
      get('footnote').textContent = `출처 나라장터 · 최신 기록일 ${rows[0]?.[0] || '—'}` +
        (stage === 'contracts' ? ' · 시작일과 종료일은 공개 기록 또는 계약기간 산정값입니다. 기간이 확인되지 않은 계약은 최근 계약내역에서 볼 수 있습니다.' : '');
    }
    filterRows();
  } catch {
    if (version === loadVersion) get('status').textContent = '자료를 불러오지 못했습니다. 탭을 다시 눌러 주세요.';
  }
}

form.addEventListener('submit', event => { event.preventDefault(); filterRows(); });
form.addEventListener('reset', () => queueMicrotask(() => { setDateDefaults(); refreshDistricts(); filterRows(); }));
form.elements.region.addEventListener('change', () => { refreshDistricts(); filterRows(); });
form.elements.district.addEventListener('change', filterRows);
form.elements.basis.addEventListener('change', filterRows);
for (const button of document.querySelectorAll('[data-stage]')) button.addEventListener('click', () => selectStage(button.dataset.stage));
for (const button of document.querySelectorAll('[data-view]')) button.addEventListener('click', () => selectStage('contracts', button.dataset.view));
get('page-size').addEventListener('change', () => { page = 1; render(); });
get('first').addEventListener('click', () => { page = 1; render(); });
get('prev').addEventListener('click', () => { page -= 1; render(); });
get('next').addEventListener('click', () => { page += 1; render(); });
get('last').addEventListener('click', () => { page = Math.ceil(filtered.length / Number(get('page-size').value)); render(); });
get('download').addEventListener('click', () => {
  const escapeCell = value => {
    let cell = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+@-]|^[\t\r\n]/.test(cell)) cell = "'" + cell;
    return '"' + cell.replaceAll('"', '""') + '"';
  };
  const fields = cols();
  const result = showingHistory() ? [
    ['지자체·수요기관', '업체', '대표 사업명', '판정 근거', '수주 연도', '3년 이상 기간', '근거 계약일', '근거 계약명', '계약번호', '시작일', '종료일', '기간 근거', '원문'],
    ...filtered.flatMap(row => {
      const history = row[10];
      const context = [row[2], row[3], row[1], basisText(history), history.years.join(', '), history.intervals.map(period => period.join(' ~ ')).join(' / ')];
      return history.evidence.map(([day,title,ref,link,start,end,basis]) => [...context, day,title,ref,start,end,basis,link]);
    }),
  ] : [fields.map(([, label]) => label).concat('번호'), ...filtered.map(row => fields.map(([field]) => row[field]).concat(row[5]))];
  const csv = '\ufeff' + result.map(row => row.map(escapeCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `지자체_유지보수_${active === 'contracts' ? views[view] : stages[active].name}_${seoulDay()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

selectStage('contracts');
