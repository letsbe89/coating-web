'use strict';
// 하루 보고: 구역 → 인원 → 내일 계획 → 사진 → 자재 → 엑셀 보내기
// 하루에 한 번만 적는 내용은 공사 정보의 dayCrew[날짜]에 저장
//   { w: 작업자, m: 관리자, nw: 다음 날 신규 작업자, nm: 신규 관리자, pd: 다음 작업일, plan: 작업 계획, in: { 자재키: [리터, 말] }, cans: { 자재키: 재고(말) } }
// 자재는 공사 정보의 stock[자재키] = { name, unit, s: 시작 재고(리터), c: 시작 재고(말), from: 처음 넣은 날짜 }

// ---------------------------------------------------------------- 날짜
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const dateOf = s => { const [y, m, d] = s.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const mmdd = s => `${s.slice(5, 7)}.${s.slice(8, 10)}`;                       // 10.01
const dayLabel = s => `${s.slice(2).replace(/-/g, '.')} (${DOW[dateOf(s).getUTCDay()]})`;   // 26.10.01 (목)
function nextWorkday(s) {   // 다음 평일 (화면에서 바꿀 수 있음)
  const d = dateOf(s); do d.setUTCDate(d.getUTCDate() + 1); while (d.getUTCDay() % 6 === 0);
  return d.toISOString().slice(0, 10);
}

// ---------------------------------------------------------------- 자재 재고 (도료명과 단위가 같으면 같은 자재)
// 자재 LIST 양식의 품명. 이 순서대로 늘 나오고, 다른 자재는 그 뒤에 붙음
const MATS = ['애니탄 회색', '애니탄 황색', '애니탄 적색', '애니탄 백색', '애니탄 기계색', '만능프라이머백색', '수성내부용백색', '수성외부용백색', '수성내부아이보리', '수성외부아이보리',
  '노면표지용백색', '노면표지용황색', '노면표지용흑색', '노면표지용청색', '에폭시 신너', '우레탄 신너', '애니탄 살구색', '심화(적색)', '은분', '600도 내열하도', '600 내열 상도', '중방식용코레탄', '인터네셔널', '믹싱리퀴드', '크린폭시3100'];
// 띄어쓰기만 다르면 같은 자재. 키는 도료명||단위
const matKey = (name, unit) => [name, '', unit || 'L'].map(s => String(s || '').replace(/\s+/g, '').toLowerCase()).join('|');
const MAT_KEYS = Object.fromEntries(MATS.map(x => [matKey(x, 'L'), x]));
const formName = name => MAT_KEYS[matKey(name, 'L')] || String(name || '').trim().replace(/\s+/g, ' ');   // 띄어쓰기만 다르면 양식의 품명으로
const THINNER = '시너';   // 종류를 고르지 않은 시너 (예전 기록)
const isThinner = s => /신너|시너|희석제/.test(s);
const thinnerNames = p => [...new Set([...MATS, ...Object.values(p.stock || {}).map(x => x.name)].filter(s => isThinner(s) && s !== THINNER))];
// 예전 버전은 품명의 띄어쓰기까지 키에 넣었으므로, 읽을 때 맞추고 같은 자재는 하나로 합침
function fixMats(p) {
  const old = o => o && Object.keys(o).some(k => /\s/.test(k)), plus = (a, b) => a == null ? b ?? null : b == null ? a : r3(a + b);
  const join = (o, f) => { const out = {}; for (const [k, v] of Object.entries(o)) { const q = k.replace(/\s+/g, ''); out[q] = out[q] === undefined ? v : f(out[q], v); } return out; };
  if (!p) return p;
  if (old(p.stock)) p.stock = join(p.stock, (a, b) => ({ ...b, ...a, s: plus(a.s, b.s), c: plus(a.c, b.c) }));
  for (const d of Object.values(p.dayCrew || {})) {
    if (old(d.in)) d.in = join(d.in, (a, b) => [plus(a[0], b[0]), plus(a[1], b[1])]);
    if (old(d.cans)) d.cans = join(d.cans, plus);
  }
  return p;
}
function stockRows(p, logs, paints, date) {
  const pm = Object.fromEntries(paints.map(x => [x.id, x])), mats = new Map(), days = p.dayCrew || {};
  const mat = (name, unit) => { const k = matKey(name, unit); if (!mats.has(k)) mats.set(k, { key: k, name, unit: unit || 'L', reg: false, s: null, c: null, ub: 0, u: 0, ib: 0, i: null, seen: false }); return mats.get(k); };
  for (const x of MATS) mat(x, 'L');
  for (const [k, v] of Object.entries(p.stock || {})) {
    if (v.from && v.from > date) continue;
    const m = { ...mat(formName(v.name), v.unit), key: k, reg: true, s: v.s ?? null, c: v.c ?? null }; mats.set(k, m);
  }
  for (const l of logs) {
    if (l.workDate > date) continue;
    const put = (name, unit, q) => { if (!q) return; const m = mat(name, unit); if (l.workDate === date) m.u += q; else m.ub += q; };
    for (const u of l.usages || []) { const x = pm[u.paintId]; if (x) put(formName(x.name), x.unit, u.qty); put(u.th || THINNER, 'L', u.thinner); }
  }
  for (const d of Object.keys(days).sort()) {
    if (d > date) break;
    for (const m of mats.values()) {
      const [q, can] = (days[d].in || {})[m.key] || [], typed = (days[d].cans || {})[m.key];
      if (q != null) { m.seen = true; if (d < date) m.ib += q; else m.i = q; }
      if (d === date) { m.ic = can ?? null; m.typed = typed ?? null; }
      else if (typed != null) m.c = typed; else if (can != null) m.c = (m.c || 0) + can;
    }
  }
  return [...mats.values()].map(m => {
    const known = m.s !== null || m.seen, prev = known ? r3((m.s || 0) + m.ib - m.ub) : null;   // 시작 재고나 입고를 적은 적이 없으면 재고를 계산하지 않음
    const ec = m.typed ?? (m.c != null || m.ic != null ? (m.c || 0) + (m.ic || 0) : null);
    return { key: m.key, name: m.name, unit: m.unit, reg: m.reg, prev, prevC: m.c, in: m.i, inC: m.ic ?? null, used: m.u ? r3(m.u) : null,
             end: known ? r3(prev + (m.i || 0) - m.u) : null, endC: ec, typedC: m.typed ?? null };
  });
}

// ---------------------------------------------------------------- 하루 자료 모음 (화면, 인쇄, 엑셀이 같은 값을 씀)
async function projectData(pid) {
  return { p: await needProject(pid), logs: (await Store.listLogs(pid)).sort(byDate), paints: await Store.listPaints(pid) };
}
async function dayData(D, date, withPhotos = true) {
  const { p, logs, paints } = D, pm = Object.fromEntries(paints.map(x => [x.id, x]));
  const all = dayGroups(logs.filter(l => l.workDate <= date), p.dayCrew), day = all.find(d => d.date === date);
  if (!day) throw new Error('이 날의 작업 기록이 없습니다.');
  const c = (p.dayCrew || {})[date] || {}, sum = k => all.reduce((a, d) => a + d[k], 0);
  const areas = await Promise.all(day.logs.map(async l => ({
    l, usages: (l.usages || []).map(u => ({ ...u, paint: pm[u.paintId] || null })), dfts: l.dfts || [], photos: withPhotos ? await Store.listPhotos(l.id) : [] })));
  return { p, date, day, areas, crew: c, crewSaved: c.w != null,
    cumW: (p.baseW || 0) + sum('w'), cumM: (p.baseM || 0) + sum('m'), cumArea: r3((p.baseArea || 0) + sum('area')),
    planDate: c.pd || nextWorkday(date), plan: c.plan || '', nw: c.nw || 0, nm: c.nm || 0, stock: stockRows(p, logs, paints, date) };
}
// 금일 작업내용: 구역마다 제목 한 줄과 내용 여러 줄
function areaLines(a) {
  const { l, usages } = a;
  return { title: [l.location || '(위치 없음)', l.coat].filter(Boolean).join(' · '), lines: [
    ...(l.description ? l.description.split('\n') : []),
    ...usages.map(u => `${u.paint ? u.paint.name : '(삭제된 도료)'}${u.qty != null ? ` ${n(u.qty)}${u.paint?.unit || 'L'}` : ''}${u.thinner ? ` + ${u.th || THINNER} ${n(u.thinner)}L` : ''}`),
    `면적: ${n(l.area)}㎡ · 작업인원 ${l.workers || 0}명`] };
}
const issueText = areas => areas.filter(a => a.l.issues).map(a => (areas.length > 1 ? `[${a.l.location || '-'}] ` : '') + a.l.issues).join('\n');
const CAT_LABEL = { '작업전': '작업 전', '작업후': '작업 후', '작업중': '작업 중', '도막측정': '도막 측정' };
const capText = ph => ph ? `내용: ${CAT_LABEL[ph.category] || ph.category}${ph.caption ? ' · ' + ph.caption : ''}` : '';
// 사진은 구역마다 왼쪽 작업 전, 오른쪽 작업 후로 짝을 맞추고, 나머지는 뒤에 두 장씩
function photoPairs(areas) {
  return areas.flatMap(({ l, photos }) => {
    const b = photos.filter(x => x.category === '작업전'), a = photos.filter(x => x.category === '작업후'), rest = photos.filter(x => x.category !== '작업전' && x.category !== '작업후');
    const rows = []; for (let i = 0; i < Math.max(a.length, b.length); i++) rows.push([b[i] || null, a[i] || null]);
    return [...rows, ...chunk(rest, 2).map(c => [c[0], c[1] || null])].map((pair, i) => ({ loc: l.location || '(위치 없음)', first: i === 0, pair }));
  });
}
const amt = (v, unit) => v === null || v === undefined ? '' : n(v) + (unit && unit !== 'L' ? unit : '');

// ---------------------------------------------------------------- 인쇄 / PDF
async function viewDailyReport(pid, date, back) {
  const D = await projectData(pid), d = await dayData(D, date), { p, day, areas } = d, pairs = photoPairs(areas), multi = areas.length > 1;
  const td = a => multi ? `<td>${esc(a.l.location || '-')}</td>` : '', th = multi ? '<th>작업위치</th>' : '', dfts = areas.flatMap(a => a.dfts.map(x => ({ a, x })));
  const uniq = k => [...new Set(day.logs.map(l => (l[k] || '').trim()).filter(Boolean))].join(', ');
  const fig = ph => ph ? `<figure><img src="${blobURL(ph.blob)}"><figcaption>${esc(capText(ph))}</figcaption></figure>` : '<div></div>';
  reportShell(`일일작업일보_${date}`, back, `
  <section class="page">
    <div class="hd"><h1>일일 작업 일보</h1>${SIGN}</div>
    <table class="kv">
      <tr><th>공사명</th><td colspan="3">${esc(p.name)}</td></tr>
      <tr><th>공사업체</th><td>${esc(p.contractor || '')}</td><th>작업일자</th><td>${esc(dayLabel(date))} ${esc(uniq('weather'))}</td></tr>
    </table>
    <table class="grid two"><tr><th>금일 작업내용</th><th>${esc(dayLabel(d.planDate))} 작업내용</th></tr>
      <tr><td class="l">${areas.map(a => { const t = areaLines(a); return `<b>${esc(t.title)}</b>\n${t.lines.map(esc).join('\n')}`; }).join('\n\n')}</td><td class="l">${esc(d.plan)}</td></tr></table>
    <table class="kv act"><tr><th>${esc(p.client || '발주처')}<br>조치사항</th><td></td></tr></table>
    <table class="grid"><tr><th rowspan="2">구분</th><th colspan="3">출입인원</th><th rowspan="2" style="width:30%">비고</th></tr>
      <tr><th>금일 출입자</th><th>출입자 누계</th><th>명일 신규 출입자</th></tr>
      <tr><td>관리자</td><td class="r">${n(day.m)}</td><td class="r">${n(d.cumM)}</td><td class="r">${d.nm || '-'}</td><td class="l pre" rowspan="3">${esc(issueText(areas))}</td></tr>
      <tr><td>작업자</td><td class="r">${n(day.w)}</td><td class="r">${n(d.cumW)}</td><td class="r">${d.nw || '-'}</td></tr>
      <tr class="sum"><td>합계</td><td class="r">${n(day.workers)}</td><td class="r">${n(d.cumW + d.cumM)}</td><td class="r">${d.nm + d.nw || '-'}</td></tr>
    </table>
    <p class="note">※ 명일 신규 출입자는 안전교육을 받아야 하는 최초 출입자만 적습니다.</p>
    <table class="grid"><tr><th></th><th>금일 작업물량</th><th>누계 작업물량</th><th>진척률</th></tr>
      <tr><td>도장면적</td><td>${n(day.area)}㎡</td><td>${n(d.cumArea)}㎡</td><td>${p.plannedArea ? (d.cumArea / p.plannedArea * 100).toFixed(1) + '%' : '-'}</td></tr></table>
    ${p.client ? `<div class="to">${esc(p.client)} 귀중</div>` : ''}
    <div class="foot">작성자: ${esc(uniq('author'))} · 출력: ${Store.stamp()}</div>
  </section>
  ${chunk(pairs, 3).map(c => `<section class="page"><h2>사진대지 (${esc(date)})</h2>
    ${c.map((r, i) => `${r.first || i === 0 ? `<h3>${esc(r.loc)}</h3>` : ''}<div class="pgrid">${fig(r.pair[0])}${fig(r.pair[1])}</div>`).join('')}</section>`).join('')}
  <section class="page">
    <h2>자재 LIST (${esc(date)})</h2>
    <table class="grid small"><tr><th rowspan="2">품명</th><th colspan="2">전일재고량</th><th colspan="2">입고량</th><th colspan="2">사용량</th><th colspan="2">재고량</th></tr>
      <tr>${'<th>말</th><th>리터</th>'.repeat(4)}</tr>
      ${d.stock.map(m => `<tr><td>${esc(m.name)}</td><td>${amt(m.prevC)}</td><td>${amt(m.prev, m.unit)}</td><td>${amt(m.inC)}</td><td>${amt(m.in, m.unit)}</td><td></td><td>${amt(m.used, m.unit)}</td>
        <td>${amt(m.endC)}</td><td class="${m.end < 0 ? 'bad' : ''}">${amt(m.end, m.unit)}</td></tr>`).join('') || '<tr><td colspan="9">기록 없음</td></tr>'}</table>
    <h2>품질 기록</h2>
    <table class="grid small"><tr>${th}<th>기온(℃)</th><th>상대습도(%)</th><th>강판온도(℃)</th><th>이슬점(℃)</th><th>도장 조건</th></tr>
      ${areas.map(a => { const l = a.l, c = condition(l); return `<tr>${td(a)}<td>${n(l.temp)}</td><td>${n(l.humidity)}</td><td>${n(l.steelTemp)}</td><td>${n(c.dp)}</td><td class="${c.ok === false ? 'bad' : ''}">${esc(c.msg)}</td></tr>`; }).join('')}</table>
    ${dfts.length ? `<table class="grid small" style="margin-top:8px"><tr>${th}<th>측정위치</th><th>공정</th><th>규정(㎛)</th><th>측정값(㎛)</th><th>평균</th><th>최소</th><th>판정</th></tr>
      ${dfts.map(({ a, x }) => { const st = dftStats(x); return `<tr>${td(a)}<td>${esc(x.location)}</td><td>${esc(x.coat)}</td><td>${n(x.spec)}</td><td>${esc(x.readings)}</td><td>${n(st.avg)}</td><td>${n(st.min)}</td><td class="${st.ok === false ? 'bad' : ''}">${judge(st.ok)}</td></tr>`; }).join('')}</table>` : ''}
  </section>`);
}

// ---------------------------------------------------------------- 월별 엑셀: 한 달에 파일 하나, 작업한 날마다 시트 하나 (이름은 10.01)
const lineCount = (t, w) => String(t || '').split('\n').reduce((a, s) => a + Math.max(1, Math.ceil([...s].reduce((x, ch) => x + (ch.charCodeAt(0) > 0x2000 ? 1.9 : 1), 0) / w)), 0);
async function smallPhoto(ph) {   // 엑셀용으로 더 줄인 사진을 만들어 두고 다음 날에도 다시 씀
  let b = ph.small;
  if (!b) { b = await shrink(ph.blob, 640, 0.68); if (b.size >= ph.blob.size) b = ph.blob; await Store.updatePhoto(ph.id, { small: b }); }
  const u8 = new Uint8Array(await b.arrayBuffer()); return { u8, ...imageSize(u8) };
}
function imageSize(u) {   // JPEG/PNG 크기 읽기
  if (u[0] === 0x89 && u[1] === 0x50) { const d = new DataView(u.buffer, u.byteOffset); return { ext: 'png', w: d.getUint32(16), h: d.getUint32(20) }; }
  for (let i = 2; i + 9 < u.length;) {
    if (u[i] !== 0xFF) { i++; continue; }
    const m = u[i + 1]; if (m === 0xFF) { i++; continue; }
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) return { ext: 'jpeg', w: u[i + 7] * 256 + u[i + 8], h: u[i + 5] * 256 + u[i + 6] };
    i += 2 + u[i + 2] * 256 + u[i + 3];
  }
  return { ext: 'jpeg', w: 4, h: 3 };
}
async function daySheet(D, date) {
  const d = await dayData(D, date), { p, day, areas } = d, S = Xlsx.sheet(mmdd(date), [18, 10, 10, 10, 10, 10, 10, 10, 10]);
  const LW = 46, RW = 48;   // 왼쪽 A~D, 오른쪽 E~I에 들어가는 글자 수
  // 1쪽: 일일 작업 일보
  S.row(30, [[0, 8, '일일 작업 일보', 'title']]);
  S.row(20, [[0, 0, '공사명', 'th'], [1, 8, p.name, 'tdl']]);
  S.row(20, [[0, 0, '공사업체', 'th'], [1, 8, p.contractor || '', 'tdl']]);
  S.row(20, [[0, 0, '작업일자', 'th'], [1, 8, [dayLabel(date), [...new Set(day.logs.map(l => l.weather).filter(Boolean))].join(', ')].filter(Boolean).join('  '), 'tdl']]);
  S.row(8, []);
  S.row(20, [[0, 3, '금일 작업내용', 'th'], [4, 8, `${dayLabel(d.planDate)} 작업내용`, 'th']]);
  const blocks = areas.map(a => { const t = areaLines(a), s = [t.title, ...t.lines].join('\n'); return { s, h: Math.max(34, lineCount(s, LW) * 15 + 6) }; });
  const need = lineCount(d.plan, RW) * 15 + 6, have = blocks.reduce((a, b) => a + b.h, 0);
  if (need > have) blocks[blocks.length - 1].h += need - have;
  blocks.forEach((b, i) => S.row(Math.min(b.h, 400), [[0, 3, b.s, 'text'], [4, 8, i ? null : d.plan, 'text', i ? 0 : blocks.length - 1]]));
  S.row(8, []);
  S.row(66, [[0, 0, `${p.client || '발주처'}\n조치사항`, 'th'], [1, 8, '', 'text']]);
  S.row(8, []);
  S.row(20, [[0, 0, '구분', 'th', 1], [1, 6, '출입인원', 'th'], [7, 8, '비고', 'th', 1]]);
  S.row(20, [[0, 0, null, 'th'], [1, 2, '금일 출입자', 'th'], [3, 4, '출입자 누계', 'th'], [5, 6, '명일 신규 출입자', 'th'], [7, 8, null, 'th']]);
  const note = issueText(areas), nh = Math.max(20, (lineCount(note, 18) * 14 + 6) / 4);
  [['관리자', day.m, d.cumM, d.nm || '-', 'num'], ['작업자', day.w, d.cumW, d.nw || '-', 'num'], ['합계', day.workers, d.cumW + d.cumM, d.nm + d.nw || '-', 'sum']]
    .forEach((r, i) => S.row(nh, [[0, 0, r[0], r[4] === 'sum' ? 'sum' : 'td'], [1, 2, r[1], r[4]], [3, 4, r[2], r[4]], [5, 6, r[3], r[4]], [7, 8, i ? null : note, 'text', i ? 0 : 3]]));
  S.row(nh, [[0, 0, '작업물량(㎡)', 'hl'], [1, 2, day.area, 'hl'], [3, 4, d.cumArea, 'hl'], [5, 6, p.plannedArea ? `진척률 ${(d.cumArea / p.plannedArea * 100).toFixed(1)}%` : '', 'hl'], [7, 8, null, 'text']]);
  S.row(18, [[0, 8, '※ 명일 신규 출입자는 안전교육을 받아야 하는 최초 출입자만 적습니다.', 'note']]);
  if (p.client) S.row(30, [[0, 8, `${p.client} 귀중`, 'to']]);
  // 2쪽: 사진대지
  const pairs = photoPairs(areas);
  if (pairs.length) {
    S.pageBreak(); S.row(26, [[0, 8, '사진대지', 'title2']]);
    for (const [i, r] of pairs.entries()) {
      if (i && i % 3 === 0) S.pageBreak();   // 한 쪽에 세 줄씩
      if (r.first || i % 3 === 0) S.row(20, [[0, 8, r.loc, 'th']]);
      const at = S.row(204, [[0, 3, '', 'td'], [4, 8, '', 'td']]);
      for (const [k, ph] of r.pair.entries()) if (ph) S.image(await smallPhoto(ph), at, k ? 4 : 0, 340, 260);
      S.row(20, [[0, 3, capText(r.pair[0]), 'tdl'], [4, 8, capText(r.pair[1]), 'tdl']]);
    }
  }
  // 3쪽: 자재 LIST와 품질 기록
  S.pageBreak(); S.row(26, [[0, 8, `자재 LIST (${dayLabel(date)})`, 'title2']]);
  S.row(20, [[0, 0, '품명', 'th', 1], [1, 2, '전일재고량', 'th'], [3, 4, '입고량', 'th'], [5, 6, '사용량', 'th'], [7, 8, '재고량', 'th']]);
  S.row(18, [[0, 0, null, 'th'], ...[1, 2, 3, 4, 5, 6, 7, 8].map(i => [i, i, i % 2 ? '말' : '리터', 'th'])]);
  const q = (v, u) => v === null || v === undefined ? '' : u && u !== 'L' ? `${n(v)}${u}` : v;
  for (const m of d.stock) S.row(18 * Math.min(3, lineCount(m.name, 17)), [m.name, q(m.prevC), q(m.prev, m.unit), q(m.inC), q(m.in, m.unit), '', q(m.used, m.unit), q(m.endC), q(m.end, m.unit)]
    .map((v, i) => [i, i, v, i === 8 && m.end < 0 ? 'bad' : 'td']));
  if (!d.stock.length) S.row(18, [[0, 8, '기록 없음', 'td']]);
  S.row(10, []); S.row(20, [[0, 8, '품질 기록', 'th']]);
  S.row(18, [[0, 2, '작업위치', 'th'], [3, 3, '기온(℃)', 'th'], [4, 4, '습도(%)', 'th'], [5, 5, '강판(℃)', 'th'], [6, 6, '이슬점(℃)', 'th'], [7, 8, '도장 조건', 'th']]);
  for (const { l } of areas) { const c = condition(l);
    S.row(18 * Math.max(lineCount(l.location, 36), lineCount(c.msg, 19)), [[0, 2, l.location || '', 'td'], [3, 3, l.temp, 'td'], [4, 4, l.humidity, 'td'], [5, 5, l.steelTemp, 'td'], [6, 6, c.dp, 'td'], [7, 8, c.msg, c.ok === false ? 'bad' : 'td']]); }
  const dfts = areas.flatMap(a => a.dfts.map(x => ({ a, x })));
  if (dfts.length) {
    S.row(18, [[0, 0, '도막두께 위치', 'th'], [1, 1, '공정', 'th'], [2, 2, '규정(㎛)', 'th'], [3, 5, '측정값(㎛)', 'th'], [6, 6, '평균', 'th'], [7, 7, '최소', 'th'], [8, 8, '판정', 'th']]);
    for (const { a, x } of dfts) { const st = dftStats(x), at = [a.l.location, x.location].filter(Boolean).join(' / ');
      S.row(18 * Math.max(lineCount(at, 17), lineCount(x.readings, 28)), [[0, 0, at, 'td'], [1, 1, x.coat, 'td'], [2, 2, x.spec, 'td'], [3, 5, x.readings, 'td'], [6, 6, st.avg, 'td'], [7, 7, st.min, 'td'], [8, 8, judge(st.ok), st.ok === false ? 'bad' : 'td']]); }
  }
  return S;
}
const monthsOf = logs => [...new Set(logs.map(l => l.workDate.slice(0, 7)))].sort();
async function monthBook(pid, month, progress = () => {}) {
  const D = await projectData(pid), dates = [...new Set(D.logs.map(l => l.workDate))].filter(d => d.startsWith(month)).sort(), sheets = [];
  if (!dates.length) throw new Error('이 달의 작업 기록이 없습니다.');
  for (const [i, d] of dates.entries()) { progress(i + 1, dates.length); sheets.push(await daySheet(D, d)); }
  return { name: `${fileSafe(D.p.name)}_일일작업일보_${month}.xlsx`, blob: await Xlsx.book(sheets), dates };
}

// ---------------------------------------------------------------- 파일 보내기 / 저장
const mbText = b => b < 1048576 ? `${Math.max(1, Math.round(b / 1024))}KB` : `${(b / 1048576).toFixed(1)}MB`;
function offerFile(box, blob, name, done) {
  const file = new File([blob], name, { type: blob.type }); let can = false;
  try { can = !!(navigator.canShare && navigator.canShare({ files: [file] })); } catch (_) {}
  box.innerHTML = `<div class="notice"><b>✔ 파일이 준비됐습니다.</b><br>${esc(name)} (${mbText(blob.size)})
    <div class="btns" style="margin-top:8px">${can ? '<button type="button" class="btn primary fshare">📤 보내기</button>' : ''}<button type="button" class="btn ${can ? '' : 'primary'} fsave">⬇ 휴대폰에 저장</button></div>
    ${blob.size > 20971520 ? '<div class="small"><b>파일이 커서 메일에는 첨부되지 않을 수 있습니다.</b> 그럴 때는 카카오톡으로 보내세요.</div>' : ''}
    ${can ? '' : '<div class="small">저장한 뒤 메일이나 카카오톡에서 이 파일을 첨부해 보내세요.</div>'}</div>`;
  $('.fsave', box).onclick = () => { download(blob, name); done && done(); };
  if (can) $('.fshare', box).onclick = async () => {
    try { await navigator.share({ files: [file], title: name }); done && done(); }
    catch (e) { if (e.name !== 'AbortError') { alert('이 휴대폰에서는 바로 보내기가 안 됩니다. 파일을 저장한 뒤 첨부해서 보내세요.'); download(blob, name); } }
  };
}
async function busy(btn, text, fn) {
  const old = btn.textContent; btn.disabled = true; btn.textContent = text;
  try { await fn(t => { btn.textContent = t; }); } catch (e) { console.error(e); alert('만들지 못했습니다: ' + (e.message || e)); }
  btn.disabled = false; btn.textContent = old;
}
async function makeMonth(pid, month, btn, box) {
  await busy(btn, '만드는 중…', async say => {
    const f = await monthBook(pid, month, (i, k) => say(`만드는 중… ${i}/${k}일`)); offerFile(box, f.blob, f.name);
  });
}
const backupName = () => { const d = new Date(), z = v => String(v).padStart(2, '0'); return `coating_backup_${today().replace(/-/g, '')}_${z(d.getHours())}${z(d.getMinutes())}.zip`; };

// ---------------------------------------------------------------- 하루 보고 화면
async function viewDay(pid, date) {
  const D = await projectData(pid), d = await dayData(D, date), { p, day, areas } = d, crews = p.dayCrew || {};
  const lastC = crews[Object.keys(crews).filter(k => k < date && crews[k].w != null).sort().pop()] || {}, c = d.crewSaved ? d.crew : { ...d.crew, w: lastC.w, m: lastC.m };
  const cnt = (a, k) => a.photos.filter(x => x.category === k).length, big = Math.max(...day.logs.map(l => l.workers || 0)), cans = !!p.useCans;
  const num = (k, v, extra = '') => `<input ${k} inputmode="decimal" value="${val(v)}" ${extra}>`;
  const lastB = localStorage.getItem('lastBackup');
  render(`
  ${crumb(p)}
  <h2>${esc(dayLabel(date))} 하루 보고</h2>
  <p class="muted">위에서부터 차례로 확인하고, 맨 아래에서 엑셀을 만들어 보내세요. 적은 내용은 바로 저장됩니다.</p>
  <div class="card"><h3>① 작업 구역</h3>
    ${areas.map(a => `<a class="card link" href="#/log/${a.l.id}/edit"><div class="bar"><strong>${esc(a.l.location || '(위치 없음)')}</strong><span class="tag">${esc(a.l.coat || '')}</span></div>
      <div class="stats small"><span>작업인원 ${a.l.workers || 0}명</span><span>면적 ${n(a.l.area)}㎡</span><span>도료 ${a.usages.length}종</span><span class="${cnt(a, '작업전') && cnt(a, '작업후') ? '' : 'warnt'}">사진 전 ${cnt(a, '작업전')} · 후 ${cnt(a, '작업후')}</span></div></a>`).join('')}
    <p class="muted small">구역을 누르면 내용을 고치거나 사진을 더 넣을 수 있습니다.</p>
    <a class="btn" href="#/project/${pid}/log/new?date=${date}">＋ 다른 구역 추가</a></div>
  <form id="dayForm">
  <div class="card"><h3>② 오늘 나온 인원</h3><p class="muted small">구역이 여러 곳이어도 한 사람은 한 번만 셉니다.${!d.crewSaved && lastC.w != null ? ' <b>지난번 인원을 채워 두었으니, 다르면 고쳐 주세요.</b>' : ''}</p><div class="grid">
    <label>작업자(명) *${num('name="w"', c.w)}</label><label>관리자(명)${num('name="m"', c.m)}</label></div></div>
  <div class="card"><h3>③ 다음 작업일 계획</h3><div class="grid">
    <label class="span2">날짜<input type="date" name="pd" value="${d.planDate}"></label>
    <label class="span2">작업 계획<textarea name="plan" rows="3" placeholder="예) A동 배관랙 중도 도장">${val(d.plan)}</textarea></label>
    <label>새로 오는 작업자(명)${num('name="nw"', d.nw || null)}</label><label>새로 오는 관리자(명)${num('name="nm"', d.nm || null)}</label></div>
    <p class="muted small">안전교육을 받아야 하는, 처음 오는 사람만 적습니다. 없으면 비워 두세요.</p></div>
  <div class="card"><h3>④ 자재 재고</h3><p class="muted small">오늘 들어온 자재만 입고 칸에 적으세요. 사용량은 작업 구역에 적은 도료에서 자동으로 뺍니다.</p>
    <div class="scroll"><table class="tbl stock"><tr><th>품명</th><th class="r">전일</th><th>입고</th><th class="r">사용</th><th class="r">재고</th>${cans ? '<th>입고(말)</th><th>재고(말)</th>' : ''}</tr>
    ${d.stock.map(m => `<tr data-key="${esc(m.key)}"><td>${esc(m.name)}${m.unit !== 'L' ? ` <span class="muted">(${esc(m.unit)})</span>` : ''}</td><td class="r">${amt(m.prev) || '-'}</td><td>${num('class="sin"', m.in)}</td>
      <td class="r">${amt(m.used) || '-'}</td><td class="r send">${amt(m.end) || '-'}</td>${cans ? `<td>${num('class="sic"', m.inC)}</td><td>${num('class="sec"', m.typedC, `placeholder="${amt(m.endC)}"`)}</td>` : ''}</tr>`).join('') || '<tr><td colspan="7" class="muted">아직 자재가 없습니다.</td></tr>'}</table></div>
    <p class="err" id="neg" style="display:none">재고가 0보다 작은 자재가 있습니다. 입고량이나 시작 재고를 확인하세요.</p>
    <div class="btns"><input id="newMat" placeholder="표에 없는 자재 이름" autocomplete="off" style="max-width:220px;margin:0"><button type="button" class="btn sm" id="addMat">＋ 자재 추가</button>
      <a class="btn sm" href="#/project/${pid}/stock">시작 재고 적기</a></div></div>
  </form>
  <div class="card"><h3>⑤ 보고 파일</h3>
    <p class="muted small">${esc(date.slice(0, 4))}년 ${Number(date.slice(5, 7))}월 파일 하나에 작업한 날마다 시트가 하나씩 들어갑니다.</p>
    <button class="btn primary big block" id="mk">📊 엑셀 만들기</button><div id="fbox"></div>
    <a class="btn block" id="pdf" href="#/project/${pid}/day/${date}/report">📄 인쇄 / PDF로 보기</a></div>
  <div class="card"><h3>⑥ 백업</h3><p class="muted small">기록은 이 휴대폰에만 있습니다. 휴대폰을 잃어버리면 사라지니, 보고한 날에는 백업 파일도 함께 보내 두세요.
    마지막 백업: ${lastB ? new Date(Number(lastB)).toLocaleString('ko-KR') : '없음'}</p>
    <button class="btn block" id="bk2">💾 백업 파일 만들기</button><div id="bbox"></div></div>`);

  const f = $('#dayForm'), g = k => $(`[name=${k}]`, f).value.trim(), ni = k => { const v = fnum(g(k)); return v === null ? null : Math.max(0, Math.round(v)); };
  const save = async () => {   // 적는 대로 저장. 작업자 수를 비워 두면 인원은 저장하지 않음
    const cur = await Store.getProject(pid), old = (cur.dayCrew || {})[date] || {}, e = { ...old, pd: g('pd') || undefined, plan: g('plan'), nw: ni('nw') || 0, nm: ni('nm') || 0 }, inn = { ...(old.in || {}) }, cn = { ...(old.cans || {}) };
    if (ni('w') === null) { delete e.w; delete e.m; } else { e.w = ni('w'); e.m = ni('m') || 0; }
    $$('tr[data-key]', f).forEach(tr => {
      const k = tr.dataset.key, q = fnum($('.sin', tr).value), ic = $('.sic', tr) ? fnum($('.sic', tr).value) : (inn[k] || [])[1] ?? null, ec = $('.sec', tr) ? fnum($('.sec', tr).value) : cn[k] ?? null;
      if (q === null && ic === null) delete inn[k]; else inn[k] = [q, ic];
      if (ec === null) delete cn[k]; else cn[k] = ec;
    });
    e.in = inn; e.cans = cn; cur.dayCrew = { ...(cur.dayCrew || {}), [date]: e }; D.p = cur; await Store.saveProject(cur);
  };
  const redraw = () => { const rows = stockRows(D.p, D.logs, D.paints, date);
    $$('tr[data-key]', f).forEach(tr => { const m = rows.find(x => x.key === tr.dataset.key); if (!m) return; const o = $('.send', tr); o.textContent = amt(m.end) || '-'; o.style.color = m.end < 0 ? 'var(--bad)' : ''; if ($('.sec', tr)) $('.sec', tr).placeholder = amt(m.endC); });
    $('#neg').style.display = rows.some(m => m.end < 0) ? '' : 'none'; };
  f.onsubmit = e => e.preventDefault(); redraw();
  let chain = Promise.resolve(); const queue = () => (chain = chain.then(save).then(redraw).catch(e => alert('저장하지 못했습니다: ' + (e.message || e))));
  f.addEventListener('change', e => { if (e.target.id !== 'newMat') { queue(); $('#fbox').innerHTML = ''; } });
  $('#addMat').onclick = async () => {
    const name = formName($('#newMat').value), k = matKey(name, 'L'); if (!name) { $('#newMat').focus(); return; }
    const has = $$('tr[data-key]', f).find(tr => tr.dataset.key === k); if (has) { $('#newMat').value = ''; $('.sin', has).focus(); return; }   // 이미 있는 자재면 그 줄로
    await queue(); const cur = await Store.getProject(pid);
    if (!(cur.stock || {})[k]) { cur.stock = { ...(cur.stock || {}), [k]: { name, unit: 'L', from: date } }; await Store.saveProject(cur); }
    const y = window.scrollY; await viewDay(pid, date); window.scrollTo(0, y);
  };
  const ready = async () => {
    if (ni('w') === null) { alert('오늘 나온 작업자 수를 적어 주세요.'); $('[name=w]', f).focus(); return false; }
    if (big > ni('w') + (ni('m') || 0)) { alert(`한 구역의 작업인원(${big}명)이 오늘 나온 인원보다 많습니다. 다시 확인해 주세요.`); $('[name=w]', f).focus(); return false; }
    await queue(); return true;
  };
  $('#mk').onclick = async () => { if (await ready()) await makeMonth(pid, date.slice(0, 7), $('#mk'), $('#fbox')); };
  $('#pdf').onclick = async e => { e.preventDefault(); if (await ready()) go(`#/project/${pid}/day/${date}/report`); };
  $('#bk2').onclick = () => busy($('#bk2'), '만드는 중…', async () => { await queue(); offerFile($('#bbox'), await makeBackup(), backupName(), () => localStorage.setItem('lastBackup', String(Date.now()))); });
}

// ---------------------------------------------------------------- 자재 시작 재고
async function viewStock(pid) {
  const p = await needProject(pid), all = p.stock || {}, rows = [...Object.entries(MAT_KEYS).map(([k, name]) => [k, { unit: 'L', ...all[k], name }]), ...Object.entries(all).filter(([k]) => !MAT_KEYS[k])];
  const line = (k = '', v = {}) => `<div class="row mat" data-key="${esc(k)}">${MAT_KEYS[k] ? `<b class="wide">${esc(v.name)}</b><input type="hidden" name="name" value="${val(v.name)}"><input type="hidden" name="unit" value="L">`
    : `<input class="wide" name="name" placeholder="품명" value="${val(v.name)}"><input class="unit" name="unit" placeholder="단위" value="${val(v.unit || 'L')}">`}
    <input name="s" inputmode="decimal" placeholder="리터" value="${val(v.s)}"><input name="c" inputmode="decimal" placeholder="말" value="${val(v.c)}">${MAT_KEYS[k] ? '' : '<button type="button" class="btn sm x">✕</button>'}</div>`;
  render(`
  ${crumb(p)}<h2>자재 시작 재고</h2>
  <p class="muted">앱을 쓰기 시작할 때 창고에 남아 있던 양입니다. 한 번만 적으면 그 뒤 재고는 입고와 사용으로 계산됩니다. 모르면 비워 두어도 됩니다.</p>
  <form id="sf" class="card"><div id="mats">${rows.map(([k, v]) => line(k, v)).join('')}</div>
    <button type="button" class="btn sm" id="addm">＋ 자재 추가</button>
    <label class="chk" style="margin-top:12px"><input type="checkbox" name="useCans" ${p.useCans ? 'checked' : ''}> 하루 보고에서 말(통) 수도 적기</label>
    <div class="btns"><button class="btn primary">저장</button><button type="button" class="btn" id="sb">취소</button></div></form>`);
  $('#addm').onclick = () => { $('#mats').insertAdjacentHTML('beforeend', line()); $$('#mats [name=name]').pop().focus(); };
  $('#mats').onclick = e => { if (e.target.classList.contains('x')) e.target.closest('.row').remove(); };
  $('#sb').onclick = () => history.back();
  $('#sf').onsubmit = async e => {
    e.preventDefault(); const cur = await Store.getProject(pid), out = {}, move = {};
    for (const r of $$('#mats .row')) {
      const v = k => $(`[name=${k}]`, r).value.trim(), name = formName(v('name')); if (!name) continue;
      const unit = v('unit') || 'L', k = matKey(name, unit), old = r.dataset.key;
      if (out[k]) { alert(`같은 자재가 두 번 있습니다: ${name}`); return; }
      const from = ((cur.stock || {})[old] || {}).from, s = fnum(v('s')), c = fnum(v('c'));
      if (MAT_KEYS[k] && s === null && c === null) { if (old && old !== k) move[old] = k; continue; }   // 양식에 있는 자재는 적은 값이 있을 때만 저장
      out[k] = { name, unit, s, c, ...(from && s === null && c === null ? { from } : {}) }; if (old && old !== k) move[old] = k;
    }
    // 품명을 고치면 그동안 적은 입고와 말 수도 새 이름으로 옮김
    for (const d of Object.values(cur.dayCrew || {})) for (const box of [d.in, d.cans]) if (box) for (const [a, b] of Object.entries(move)) if (box[a] !== undefined) { box[b] = box[a]; delete box[a]; }
    cur.stock = out; cur.useCans = $('[name=useCans]').checked; await Store.saveProject(cur); flash('저장했습니다.'); history.back();
  };
}
