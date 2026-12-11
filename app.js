'use strict';

const stages = {
  contracts: {name:'계약내역', date:'계약일', title:'계약명', amount:'계약금액', end:'만료 예정일'},
  notices: {name:'입찰공고', date:'공고일', title:'공고명', amount:'사업금액', end:'입찰 마감일'},
  plans: {name:'발주계획', date:'계획일', title:'사업명', amount:'발주금액', end:''},
};
const get = id => document.getElementById(id);
const form = get('filters');
const number = new Intl.NumberFormat('ko-KR');
const seoulDay = () => new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const cache = new Map();
let active;
let rows = [];
let filtered = [];
let page = 1;
let available = false;

function filterRows() {
  if (!available) return;
  const {query, region, start, end} = Object.fromEntries(new FormData(form));
  if (start && end && start > end) {
    get('status').textContent = '종료일은 시작일 이후로 지정해 주세요.';
    return;
  }
  const alternatives = query.toLocaleLowerCase('ko-KR').split(/[,，]/).map(group => group.trim().split(/\s+/).filter(Boolean)).filter(group => group.length);
  filtered = rows.filter(([day, title, org, company, , ref]) => {
    if ((start && day < start) || (end && day > end) || (region && org.split(/\s/, 1)[0] !== region)) return false;
    if (!alternatives.length) return true;
    const searchable = [title, org, company, ref].join(' ').toLocaleLowerCase('ko-KR');
    return alternatives.some(group => group.every(word => searchable.includes(word)));
  });
  page = 1;
  get('status').textContent = filtered.length ? `검색 결과 ${number.format(filtered.length)}건` : '검색 조건에 맞는 자료가 없습니다.';
  const amounts = filtered.filter(row => Number.isSafeInteger(row[4]));
  get('amount').textContent = amounts.length ? `총 ${stages[active].amount} ${number.format(amounts.reduce((sum, row) => sum + BigInt(row[4]), 0n))}원` : '';
  render();
}

function cols() {
  const s = stages[active];
  return [[0, s.date], [1, s.title], [2, '수요기관'], ...(active === 'contracts' ? [[3, '업체']] : []),
          [4, s.amount], ...(s.end ? [[7, s.end]] : []), [6, '원문']];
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
      if (field === 6 && safeLink(value)) {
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
      if (field === 7) {
        td.className = 'end';
        if (active === 'contracts' && value) {
          const state = document.createElement('small');
          state.textContent = value < today ? '만료' : '예정';
          td.append(state);
        }
      }
      tr.append(td);
    }
    content.append(tr);
  }
  get('rows').replaceChildren(content);
}

async function selectStage(stage) {
  active = stage;
  available = false;
  filtered = [];
  page = 1;
  form.reset();
  get('result-heading').textContent = stages[stage].name;
  get('status').textContent = '자료를 불러오는 중입니다.';
  get('amount').textContent = '';
  get('footnote').textContent = '';
  for (const button of document.querySelectorAll('[data-stage]')) button.setAttribute('aria-pressed', String(button.dataset.stage === stage));
  const heading = document.createElement('tr');
  for (const [, label] of cols()) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = label;
    heading.append(th);
  }
  get('columns').replaceChildren(heading);
  render();
  try {
    if (!cache.has(stage)) cache.set(stage, fetch(`data/${stage}.json`).then(response => {
      if (!response.ok) throw Error('Data load failed');
      return response.json();
    }).catch(error => { cache.delete(stage); throw error; }));
    const data = await cache.get(stage);
    if (active !== stage) return;
    rows = data;
    available = true;
    const regions = [...new Set(rows.map(row => row[2].split(/\s/, 1)[0]))].sort((a, b) => a.localeCompare(b, 'ko'));
    form.elements.region.replaceChildren(new Option('전체 지역', ''), ...regions.map(region => new Option(region, region)));
    get('footnote').textContent = `출처 나라장터 · 최신 기록일 ${rows[0]?.[0] || '—'}` +
      (stage === 'contracts' ? ' · 만료 예정일은 계약기간으로 산정한 참고값입니다.' : '');
    filterRows();
  } catch {
    if (active === stage) get('status').textContent = '자료를 불러오지 못했습니다. 탭을 다시 눌러 주세요.';
  }
}

form.addEventListener('submit', event => { event.preventDefault(); filterRows(); });
form.addEventListener('reset', () => queueMicrotask(filterRows));
for (const button of document.querySelectorAll('[data-stage]')) button.addEventListener('click', () => selectStage(button.dataset.stage));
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
  const result = [fields.map(([, label]) => label).concat('번호'), ...filtered.map(row => fields.map(([field]) => row[field]).concat(row[5]))];
  const csv = '\ufeff' + result.map(row => row.map(escapeCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], {type:'text/csv;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = `지자체_유지보수_${stages[active].name}_${seoulDay()}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

selectStage('contracts');
