'use strict';
// 도장 작업관리 — 웹(브라우저 저장) 버전. 화면/계산/보고서
const APP_VERSION = '1.2.0';
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const COATS = ['하도', '중도', '상도', '터치업', '기타'];
const PHOTO_CATS = ['작업전', '표면처리', '작업중', '작업후', '도막측정', '기타'];
const WEATHERS = ['맑음', '구름', '흐림', '비', '눈', '바람'];
const appEl = $('#app'), repEl = $('#report'), topEl = $('#top');

// ---------------------------------------------------------------- 공통
let urls = [];
const blobURL = b => { const u = URL.createObjectURL(b); urls.push(u); return u; };
let flashMsg = null;
const flash = m => { flashMsg = m; };
const go = h => { if (location.hash === h || (h === '#/' && !location.hash)) router(); else location.hash = h; };
function today() { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
function fnum(v) { if (v === null || v === undefined) return null; v = String(v).trim().replace(/,/g, ''); if (v === '') return null; const n = Number(v); return isFinite(n) ? n : null; }
function n(v, d = 1) {
  if (v === null || v === undefined || v === '') return '-';
  v = Number(v); if (!isFinite(v)) return '-';
  if (Number.isInteger(v)) return v.toLocaleString('en-US');
  return v.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}
const r1 = v => Math.round(v * 10) / 10, r3 = v => Math.round(v * 1000) / 1000;
const opts = (list, sel) => list.map(o => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('');
const val = v => (v === null || v === undefined) ? '' : esc(v);
const byDate = (a, b) => (a.workDate || '').localeCompare(b.workDate || '') || (a.ord || 0) - (b.ord || 0);
const chunk = (a, k) => { const o = []; for (let i = 0; i < a.length; i += k) o.push(a.slice(i, i + k)); return o; };
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
const fileSafe = s => String(s || '').replace(/[\\/:*?"<>|\r\n\t]+/g, '_').replace(/^[ ._]+|[ ._]+$/g, '') || 'project';

// ---------------------------------------------------------------- 계산 (서버 버전과 같은 기준)
function dewPoint(t, rh) {   // Magnus 식 이슬점(°C)
  if (t == null || rh == null || rh <= 0) return null;
  const a = 17.62, b = 243.12, g = Math.log(rh / 100) + a * t / (b + t);
  return r1(b * g / (a - g));
}
function condition(l) {     // 도장 가능: 습도 ≤85%, 강판온도 ≥ 이슬점+3℃
  const dp = dewPoint(l.temp, l.humidity), msgs = []; let ok = true;
  if (l.humidity != null && l.humidity > 85) { ok = false; msgs.push('습도 85% 초과'); }
  if (dp != null && l.steelTemp != null && l.steelTemp < dp + 3) { ok = false; msgs.push('강판온도 < 이슬점+3℃'); }
  if (dp == null && l.humidity == null) return { dp, ok: null, msg: '기록없음' };
  return { dp, ok, msg: msgs.length ? msgs.join(', ') : '적합' };
}
const parseReadings = s => (String(s || '').match(/\d+(?:\.\d+)?/g) || []).map(Number);
function dftStats(d) {      // 판정: 평균 ≥ 규정, 최소 ≥ 규정×80% (반올림 전 평균으로 비교)
  const r = parseReadings(d.readings), spec = d.spec;
  if (!r.length) return { n: 0, avg: null, min: null, max: null, ok: null };
  const raw = r.reduce((a, b) => a + b, 0) / r.length, mn = Math.min(...r), mx = Math.max(...r);
  return { n: r.length, avg: r1(raw), min: mn, max: mx, ok: spec ? (raw >= spec && mn >= spec * 0.8) : null };
}
const judge = ok => ok === true ? '합격' : ok === false ? '불합격' : '-';

// ---- 날짜별 묶음: 일지는 구역마다 하나씩, 하루 인원(작업자/관리자)은 공사 정보의 dayCrew에 날짜별로 한 번만 저장
// 하루 인원을 적기 전의 예전 일지는, 같은 인원이 옮겨 다닌 것으로 보고 가장 많은 구역의 인원을 작업자로 봄
function dayGroups(logs, dayCrew) {
  const m = new Map();
  for (const l of [...logs].sort(byDate)) { if (!m.has(l.workDate)) m.set(l.workDate, []); m.get(l.workDate).push(l); }
  return [...m].map(([date, ls]) => {
    const c = (dayCrew || {})[date], w = c ? c.w || 0 : Math.max(...ls.map(l => l.workers || 0)), mg = c ? c.m || 0 : 0;
    return { date, logs: ls, w, m: mg, workers: w + mg, area: r3(ls.reduce((a, l) => a + (l.area || 0), 0)) };
  });
}
const crewText = d => `작업자 ${n(d.w)}명${d.m ? `, 관리자 ${n(d.m)}명` : ''}`;
async function saveDayCrew(pid, date, crew) {
  const p = await Store.getProject(pid); if (!p) return;
  const dc = { ...(p.dayCrew || {}) }, dates = new Set((await Store.listLogs(pid)).map(l => l.workDate));
  if (crew) dc[date] = crew;
  for (const k of Object.keys(dc)) if (!dates.has(k)) delete dc[k];   // 일지가 없어진 날은 정리
  if (JSON.stringify(dc) !== JSON.stringify(p.dayCrew || {})) { p.dayCrew = dc; await Store.saveProject(p); }
}
async function summary(pid, d1, d2) {
  const logs = (await Store.listLogs(pid)).filter(l => (!d1 || l.workDate >= d1) && (!d2 || l.workDate <= d2)).sort(byDate);
  const paints = await Store.listPaints(pid), used = {}, dayList = dayGroups(logs, ((await Store.getProject(pid)) || {}).dayCrew);
  for (const l of logs) for (const u of (l.usages || [])) {
    const k = u.paintId; used[k] = used[k] || { used: 0, thinner: 0 };
    used[k].used += u.qty || 0; used[k].thinner += u.thinner || 0;
  }
  return {
    logs, dayList, days: dayList.length,
    w: dayList.reduce((a, d) => a + d.w, 0), m: dayList.reduce((a, d) => a + d.m, 0),
    workers: dayList.reduce((a, d) => a + d.workers, 0),
    area: r3(logs.reduce((a, l) => a + (l.area || 0), 0)),
    paints: paints.map(p => ({ ...p, used: r3(used[p.id]?.used || 0), thinner: r3(used[p.id]?.thinner || 0) })),
  };
}

// ---------------------------------------------------------------- 화면 전환
function setMode(mode) {
  const report = mode === 'report';
  $('#cssApp').disabled = report; $('#cssReport').disabled = !report;
  topEl.style.display = appEl.style.display = report ? 'none' : '';
  repEl.style.display = report ? '' : 'none';
  if (report) appEl.innerHTML = ''; else repEl.innerHTML = '';
}
function render(html) {
  setMode('app'); document.title = '도장 작업관리';
  appEl.innerHTML = (flashMsg ? `<div class="flash">${esc(flashMsg)}</div>` : '') + html;
  flashMsg = null; window.scrollTo(0, 0);
}
const crumb = p => `<div class="crumb"><a href="#/">공사 목록</a> ›${p ? ` <a href="#/project/${p.id}">${esc(p.name)}</a> ›` : ''}</div>`;
async function needProject(id) { const p = await Store.getProject(id); if (!p) throw new Error('공사를 찾을 수 없습니다.'); return p; }

const routes = [
  [/^#?\/?$/, () => viewList()],
  [/^#\/project\/new$/, () => viewProjectForm(null)],
  [/^#\/project\/([\w-]+)\/edit$/, m => viewProjectForm(m[1])],
  [/^#\/project\/([\w-]+)\/paints$/, m => viewPaints(m[1])],
  [/^#\/project\/([\w-]+)\/log\/new(?:\?date=(\d{4}-\d{2}-\d{2}))?$/, m => viewLogForm(m[1], null, m[2])],
  [/^#\/project\/([\w-]+)\/day\/(\d{4}-\d{2}-\d{2})$/, m => viewDailyReport(m[1], m[2], `#/project/${m[1]}`)],
  [/^#\/project\/([\w-]+)\/report(?:\?(.*))?$/, m => viewFinalReport(m[1], new URLSearchParams(m[2] || ''))],
  [/^#\/project\/([\w-]+)$/, m => viewProject(m[1])],
  [/^#\/log\/([\w-]+)\/edit$/, m => viewLogForm(null, m[1])],
  [/^#\/log\/([\w-]+)\/report$/, async m => { const l = await Store.getLog(m[1]); if (!l) throw new Error('일지를 찾을 수 없습니다.'); return viewDailyReport(l.projectId, l.workDate, `#/log/${l.id}`); }],
  [/^#\/log\/([\w-]+)$/, m => viewLog(m[1])],
  [/^#\/settings$/, () => viewSettings()],
];
async function router() {
  urls.forEach(u => URL.revokeObjectURL(u)); urls = [];
  const h = location.hash || '#/';
  for (const [re, fn] of routes) {
    const m = h.match(re);
    if (m) { try { await fn(m); } catch (e) { console.error(e); render(`<div class="card"><p class="err">${esc(e.message || e)}</p><a class="btn" href="#/">처음으로</a></div>`); } return; }
  }
  render(`<div class="card"><p>페이지를 찾을 수 없습니다.</p><a class="btn" href="#/">처음으로</a></div>`);
}
window.addEventListener('hashchange', router);

// ---------------------------------------------------------------- 공사 목록
function backupNotice(total) {
  if (!total) return '';
  const last = localStorage.getItem('lastBackup');
  const days = last ? Math.floor((Date.now() - Number(last)) / 86400000) : null;
  if (days !== null && days < 7) return '';
  return `<div class="notice warn">⚠ <b>${days === null ? '아직 백업한 적이 없습니다.' : `마지막 백업 후 ${days}일 지났습니다.`}</b>
    데이터는 이 휴대폰에만 저장됩니다. <a href="#/settings">설정·백업</a>에서 백업 파일을 저장해 두세요.</div>`;
}
async function viewList() {
  const ps = await Store.listProjects();
  const rows = await Promise.all(ps.map(async p => {
    const logs = await Store.listLogs(p.id);
    return { p, n: logs.length, area: r3(logs.reduce((a, l) => a + (l.area || 0), 0)), last: logs.map(l => l.workDate).sort().pop() };
  }));
  rows.sort((a, b) => (a.p.closed ? 1 : 0) - (b.p.closed ? 1 : 0) || (b.p.ord || 0) - (a.p.ord || 0));
  const total = rows.reduce((a, r) => a + r.n, 0);
  render(`
  ${backupNotice(total)}
  <div class="bar"><h2>공사 목록</h2><a class="btn primary" href="#/project/new">＋ 새 공사</a></div>
  ${rows.map(({ p, n: cnt, area, last }) => `
    <a class="card link ${p.closed ? 'closed' : ''}" href="#/project/${p.id}">
      <div class="bar"><strong>${esc(p.name)}</strong>${p.closed ? '<span class="tag">완료</span>' : ''}</div>
      <div class="muted">${esc(p.client || '')} · ${esc(p.location || '')} · ${esc(p.startDate || '')} ~ ${esc(p.endDate || '')}</div>
      <div class="stats small"><span>작업일지 <b>${cnt}</b>건</span>
        <span>누계면적 <b>${n(area)}</b>㎡${p.plannedArea ? ` / ${n(p.plannedArea)}㎡ (${(area / p.plannedArea * 100).toFixed(1)}%)` : ''}</span>
        <span>최근 ${esc(last || '-')}</span></div>
    </a>`).join('') || `<div class="card">등록된 공사가 없습니다. <b>＋ 새 공사</b>를 눌러 시작하세요.</div>`}
  <div class="notice">📱 이 앱은 <b>이 기기(브라우저)에 데이터를 저장</b>합니다. 다른 사람과 공유되지 않으며, 인터넷이 없어도 사용할 수 있습니다.</div>`);
}

// ---------------------------------------------------------------- 공사 등록/수정
async function viewProjectForm(id) {
  const p = id ? await needProject(id) : {};
  const f = (k, label, extra = '') => `<label>${label}<input name="${k}" value="${val(p[k])}" ${extra}></label>`;
  render(`
  <form id="pf" class="card">
    <h2>${id ? '공사 정보 수정' : '새 공사 등록'}</h2>
    <div class="grid">
      <label class="span2">공사명 *<input name="name" value="${val(p.name)}" required></label>
      ${f('client', '발주처')}${f('contractor', '시공사(용역사)')}${f('location', '공사 위치')}${f('contractNo', '계약번호')}
      ${f('startDate', '착공일', 'type="date"')}${f('endDate', '준공(예정)일', 'type="date"')}
      ${f('plannedArea', '계획 도장면적(㎡)', 'inputmode="decimal"')}${f('manager', '현장 책임자')}
      <label class="span2">도장 사양 / 비고<textarea name="spec" rows="3" placeholder="예) 표면처리 SSPC-SP10, 에폭시 하도 125㎛ + 우레탄 상도 50㎛">${val(p.spec)}</textarea></label>
      ${id ? `<label class="chk"><input type="checkbox" name="closed" ${p.closed ? 'checked' : ''}> 완료된 공사</label>` : ''}
    </div>
    <button class="btn primary">저장</button>
    <a class="btn" href="${id ? '#/project/' + id : '#/'}">취소</a>
  </form>
  ${id ? `<button class="btn danger" id="pdel">공사 삭제</button>` : ''}`);
  $('#pf').onsubmit = async e => {
    e.preventDefault();
    const fd = new FormData(e.target), g = k => (fd.get(k) || '').trim();
    if (!g('name')) { alert('공사명을 입력하세요.'); return; }
    Object.assign(p, { name: g('name'), client: g('client'), contractor: g('contractor'), location: g('location'),
      contractNo: g('contractNo'), startDate: g('startDate'), endDate: g('endDate'), plannedArea: fnum(g('plannedArea')),
      manager: g('manager'), spec: g('spec'), closed: id ? !!fd.get('closed') : false });
    await Store.saveProject(p);
    if (!id) { flash('공사를 등록했습니다.'); go(`#/project/${p.id}`); }
    else go(`#/project/${p.id}`);
  };
  if (id) $('#pdel').onclick = async () => {
    if (!confirm('공사와 모든 일지·사진이 삭제됩니다. 정말 삭제할까요?')) return;
    await Store.deleteProject(id); flash('공사를 삭제했습니다.'); go('#/');
  };
}

// ---------------------------------------------------------------- 공사 현황
async function viewProject(id) {
  const p = await needProject(id), s = await summary(id);
  const photoCounts = Object.fromEntries(await Promise.all(s.logs.map(async l => [l.id, (await Store.listPhotos(l.id)).length])));
  const todayCnt = s.logs.filter(l => l.workDate === today()).length;
  const rate = p.plannedArea ? s.area / p.plannedArea * 100 : null;
  render(`
  ${crumb()}
  <div class="bar"><h2>${esc(p.name)}</h2><a class="btn sm" href="#/project/${id}/edit">정보수정</a></div>
  <div class="muted">${esc(p.client || '')} · ${esc(p.location || '')} · ${esc(p.startDate || '')} ~ ${esc(p.endDate || '')}</div>
  <a class="btn primary big block" href="#/project/${id}/log/new">📷 ${todayCnt ? `오늘 다른 구역 입력 (${todayCnt}곳 입력됨)` : `오늘 작업 입력 (${today()})`}</a>
  <div class="kpis">
    <div><small>작업일수</small><b>${s.days}</b>일</div>
    <div><small>연인원</small><b>${s.workers}</b>명<small>작업자 ${s.w} · 관리자 ${s.m}</small></div>
    <div><small>누계 도장면적</small><b>${n(s.area)}</b>㎡</div>
    <div><small>진척률</small><b>${rate === null ? '-' : rate.toFixed(1)}</b>%</div>
  </div>
  ${rate !== null ? `<div class="progress"><i style="width:${Math.min(rate, 100)}%"></i></div>` : ''}
  <div class="card">
    <div class="bar"><h3>도료 사용 현황</h3><a class="btn sm" href="#/project/${id}/paints">도료 관리</a></div>
    ${s.paints.length ? `<table class="tbl"><tr><th>도료</th><th>공정</th><th class="r">계획</th><th class="r">사용</th><th class="r">시너</th><th>사용률</th></tr>
      ${s.paints.map(x => { const ur = x.plannedQty ? x.used / x.plannedQty * 100 : null; return `
      <tr><td>${esc(x.name)}${x.color ? ` <span class="muted">(${esc(x.color)})</span>` : ''}</td><td>${esc(x.coat || '')}</td>
        <td class="r">${n(x.plannedQty)}</td><td class="r">${n(x.used)}</td><td class="r">${n(x.thinner)}</td>
        <td>${ur === null ? '-' : `<div class="progress sm ${ur > 100 ? 'over' : ''}"><i style="width:${Math.min(ur, 100)}%"></i></div>${ur.toFixed(1)}%`}</td></tr>`; }).join('')}
    </table>` : `<p class="muted">아직 사용한 도료가 없습니다. 일일작업에 도료명과 사용량을 적으면 여기에 모입니다.</p>`}
  </div>
  <div class="card">
    <h3>보고서</h3>
    <form id="rf" class="grid">
      <label>보고서 제목<input name="title" value="도장공사 결과보고서"></label>
      <label>시작일<input type="date" name="from" value="${val(p.startDate)}"></label>
      <label>종료일<input type="date" name="to" value="${today()}"></label>
      <div class="span2 btns">
        <button class="btn primary">📄 결과보고서 만들기</button>
        <button type="button" class="btn" id="xl">📊 엑셀 다운로드</button>
      </div>
    </form>
  </div>
  <h3>일일 작업 내역</h3>
  ${[...s.dayList].reverse().map(d => `
    <div class="bar dayhd"><strong>${esc(d.date)}</strong>
      <span class="muted small">${d.logs.length > 1 ? `${d.logs.length}개 구역 · ` : ''}${crewText(d)} · 면적 ${n(d.area)}㎡</span>
      <a class="btn sm" href="#/project/${id}/day/${d.date}">📄 일일보고서</a></div>
    ${d.logs.map(l => { const c = condition(l), q = (l.usages || []).reduce((a, u) => a + (u.qty || 0), 0); return `
    <a class="card link" href="#/log/${l.id}">
      <div class="bar"><strong>${esc(l.location || '(위치 없음)')}</strong>
        <span>${c.ok === false ? `<span class="tag bad">⚠ ${esc(c.msg)}</span>` : ''}<span class="tag">${esc(l.coat || '')}</span></span></div>
      <div>${esc((l.description || '').slice(0, 60))}</div>
      <div class="stats small"><span>${esc(l.weather || '')}</span><span>구역 인원 ${l.workers || 0}</span><span>면적 ${n(l.area)}㎡</span>
        <span>도료 ${n(r3(q))}</span><span>📷 ${photoCounts[l.id]}</span><span class="muted">${esc(l.author || '')}</span></div>
    </a>`; }).join('')}`).join('') || '<div class="card muted">아직 작업 기록이 없습니다.</div>'}`);
  $('#rf').onsubmit = e => {
    e.preventDefault();
    go(`#/project/${id}/report?` + new URLSearchParams(new FormData(e.target)).toString());
  };
  $('#xl').onclick = () => exportXlsx(id).catch(err => alert('엑셀 만들기 실패: ' + err.message));
}

// ---------------------------------------------------------------- 도료 관리
async function viewPaints(pid) {
  const p = await needProject(pid), paints = await Store.listPaints(pid);
  const fields = (x = {}) => `
    <div class="grid g4">
      <label class="span2">도료명 *<input name="name" value="${val(x.name)}" required placeholder="예) 에폭시 프라이머"></label>
      <label>제조사<input name="maker" value="${val(x.maker)}" placeholder="예) KCC"></label>
      <label>공정<select name="coat">${opts(COATS, x.coat)}</select></label>
      <label>색상<input name="color" value="${val(x.color)}"></label>
      <label>계획량<input name="plannedQty" inputmode="decimal" value="${val(x.plannedQty)}"></label>
      <label>단위<input name="unit" value="${val(x.unit || 'L')}"></label>
      <label>규정 DFT(㎛)<input name="specDft" inputmode="decimal" value="${val(x.specDft)}"></label>
    </div>`;
  render(`
  ${crumb(p)}
  <h2>도료 관리</h2>
  <p class="muted">일일작업에 적은 도료가 자동으로 모입니다. 미리 등록하지 않아도 됩니다. 계획량을 적으면 사용률이, 제조사와 색상을 적으면 보고서에 나옵니다.</p>
  ${paints.map(x => `<form class="card pform" data-id="${x.id}">${fields(x)}
    <button class="btn sm primary">수정</button> <button type="button" class="btn sm danger pdel">삭제</button></form>`).join('')}
  <form class="card add pform"><h3>＋ 도료 추가</h3>${fields()}<button class="btn primary">추가</button></form>
  <a class="btn" href="#/project/${pid}">← 공사로 돌아가기</a>`);
  for (const f of $$('.pform')) {
    f.onsubmit = async e => {
      e.preventDefault();
      const fd = new FormData(f), g = k => (fd.get(k) || '').trim();
      const old = f.dataset.id ? paints.find(x => x.id === f.dataset.id) : {};
      Object.assign(old, { projectId: pid, name: g('name'), maker: g('maker'), coat: g('coat'), color: g('color'),
        plannedQty: fnum(g('plannedQty')), unit: g('unit') || 'L', specDft: fnum(g('specDft')) });
      delete old.auto;   // 직접 고친 도료는 사용 기록이 없어도 남겨 둠
      await Store.savePaint(old); flash(f.dataset.id ? '도료를 수정했습니다.' : '도료를 추가했습니다.'); router();
    };
    const d = $('.pdel', f);
    if (d) d.onclick = async () => {
      if (!confirm('삭제할까요? (기존 사용기록의 도료명이 비게 됩니다)')) return;
      await Store.deletePaint(f.dataset.id); router();
    };
  }
}

// ---------------------------------------------------------------- 일일작업 입력/수정
async function shrink(file, max = 1600, q = 0.82) {   // 사진 축소 (긴 변 1600px, JPEG)
  try {
    let bmp;
    try { bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
    catch (_) { bmp = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(file); }); }
    const w = bmp.width, h = bmp.height, s = Math.min(1, max / Math.max(w, h));
    const c = document.createElement('canvas'); c.width = Math.round(w * s); c.height = Math.round(h * s);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return (await new Promise(r => c.toBlob(r, 'image/jpeg', q))) || file;
  } catch (_) { return file; }
}
// ---- 일지에 바로 적은 도료를 도료 목록과 연결 (도료명·공정·단위가 같으면 같은 도료로 봄)
const paintKey = (name, coat, unit) => [name, coat, unit].map(s => String(s || '').trim().replace(/\s+/g, ' ').toLowerCase()).join('|');
async function resolvePaint(pid, paints, u) {
  const key = paintKey(u.name, u.coat, u.unit), same = x => paintKey(x.name, x.coat, x.unit || 'L') === key;
  let x = paints.find(x => x.id === u.paintId && same(x)) || paints.find(same);
  if (!x) {
    x = { projectId: pid, name: u.name.replace(/\s+/g, ' '), coat: u.coat, unit: u.unit, plannedQty: null, specDft: null, auto: true };
    await Store.savePaint(x); paints.push(x);
  }
  return x.id;
}
async function pruneAutoPaints(pid) {   // 도료명을 고치거나 일지를 지워서 아무 데도 안 쓰이는 자동 등록 도료를 정리
  const used = new Set((await Store.listLogs(pid)).flatMap(l => (l.usages || []).map(u => u.paintId)));
  for (const x of await Store.listPaints(pid)) if (x.auto && !used.has(x.id)) await Store.deletePaint(x.id);
}
async function viewLogForm(pid, lid, date) {
  const l = lid ? await Store.getLog(lid) : null;
  if (lid && !l) throw new Error('일지를 찾을 수 없습니다.');
  if (l) pid = l.projectId;
  const p = await needProject(pid), paints = await Store.listPaints(pid);
  const photos = l ? await Store.listPhotos(lid) : [];
  const allLogs = (await Store.listLogs(pid)).sort(byDate), prev = l ? null : allLogs[allLogs.length - 1];
  const day0 = l ? l.workDate : date || today(), mates = d => allLogs.filter(x => x.workDate === d && x.id !== lid);
  const mate = l ? null : mates(day0).pop();   // 같은 날 먼저 적은 구역이 있으면 날씨와 인원만 이어받고, 위치는 새로 적음
  const crews = p.dayCrew || {}, lastCrew = Object.keys(crews).sort().pop();
  const crew0 = crews[day0] || (!l && lastCrew ? crews[lastCrew] : {});   // 새 날이면 지난번 인원을 미리 채움
  const src = l || (mate ? { ...mate, location: '' } : prev) || {};
  const usageRow = (u = {}) => { const x = paints.find(x => x.id === u.paintId) || {}; return `<div class="row usage" data-pid="${val(x.id)}">
      <input name="u_name" class="wide" list="paintNames" autocomplete="off" placeholder="도료명 (예: 에폭시 프라이머)" value="${val(x.name)}">
      <select name="u_coat" aria-label="도료 공정">${opts(COATS, x.coat || ($('#logForm [name=coat]') || {}).value || src.coat)}</select>
      <input name="u_qty" inputmode="decimal" placeholder="사용량" value="${val(u.qty)}">
      <input name="u_unit" class="unit" list="paintUnits" autocomplete="off" placeholder="단위" aria-label="단위" value="${val(x.unit || 'L')}">
      <input name="u_thinner" inputmode="decimal" placeholder="시너" value="${val(u.thinner)}">
      <button type="button" class="btn sm x">✕</button></div>`; };
  const dftRow = (d = {}) => `<div class="row dft">
      <input name="d_loc" placeholder="측정위치" value="${val(d.location)}">
      <select name="d_coat">${opts(COATS, d.coat)}</select>
      <input name="d_spec" inputmode="decimal" placeholder="규정㎛" value="${val(d.spec)}">
      <input name="d_read" class="wide" inputmode="decimal" placeholder="측정값(㎛)" value="${val(d.readings)}">
      <span class="dftres"></span><button type="button" class="btn sm x">✕</button></div>`;
  render(`
  ${crumb(p)}
  <h2>${l ? '일일작업 수정' : '일일작업 입력'}</h2>
  <form id="logForm">
  <div class="card"><h3>① 작업 개요</h3><div class="grid">
    <label>작업일<input type="date" name="workDate" value="${val(day0)}" required></label>
    <label>날씨<select name="weather">${opts(WEATHERS, (l || mate || {}).weather)}</select></label>
    <label>작업위치<input name="location" value="${val(src.location)}" placeholder="예) A동 배관랙 3번"></label>
    <label>공정<select name="coat">${opts(COATS, src.coat)}</select></label>
    <label>이 구역 작업인원(명)<input name="workers" inputmode="numeric" value="${val(src.workers)}"></label>
    <label>도장면적(㎡)<input name="area" inputmode="decimal" value="${val(l && l.area)}"></label>
    <label class="span2">작성자<input name="author" value="${val(l ? l.author : localStorage.getItem('author') || '')}" placeholder="이름 (다음부터 자동 입력)"></label>
  </div>
  <div class="notice"><b>하루 인원</b> <span class="small">구역이 여러 곳이어도 그날 나온 인원을 한 번만 적습니다.</span>
    <div class="grid" style="margin-top:8px">
      <label>작업자(명) *<input name="crewW" inputmode="numeric" value="${val(crew0.w)}"></label>
      <label>관리자(명)<input name="crewM" inputmode="numeric" value="${val(crew0.m)}"></label></div>
    <div class="small" id="dayInfo"></div></div></div>
  <div class="card"><h3>② 도장 환경 <span id="cond" class="tag"></span></h3><div class="grid g4">
    <label>기온(℃)<input name="temp" id="t" inputmode="decimal" value="${val(l && l.temp)}"></label>
    <label>상대습도(%)<input name="humidity" id="rh" inputmode="decimal" value="${val(l && l.humidity)}"></label>
    <label>강판온도(℃)<input name="steelTemp" id="st" inputmode="decimal" value="${val(l && l.steelTemp)}"></label>
    <label>이슬점(℃)<input id="dp" readonly tabindex="-1" placeholder="자동계산"></label>
  </div><p class="muted small">판정 기준: 습도 85% 이하, 강판온도 ≥ 이슬점 + 3℃</p></div>
  <div class="card"><h3>③ 도료 사용량</h3>
    <p class="muted small">도료명을 바로 적으세요. 한 번 적은 도료는 다음부터 목록에 나옵니다.</p>
    <datalist id="paintNames">${[...new Set(paints.map(x => x.name))].map(s => `<option value="${esc(s)}"></option>`).join('')}</datalist>
    <datalist id="paintUnits"><option value="L"></option><option value="kg"></option><option value="통"></option><option value="캔"></option></datalist>
    <div id="usageRows">${((l && l.usages && l.usages.length) ? l.usages : [{}]).map(usageRow).join('')}</div>
    <button type="button" class="btn sm" id="addUsage">＋ 도료 추가</button></div>
  <div class="card"><h3>④ 도막두께(DFT) 측정 <span class="muted small">선택</span></h3>
    <p class="muted small">측정값은 띄어쓰기나 쉼표로 구분해 입력 (예: 125 130 118 140 122)</p>
    <div id="dftRows">${((l && l.dfts && l.dfts.length) ? l.dfts : [{}]).map(dftRow).join('')}</div>
    <button type="button" class="btn sm" id="addDft">＋ 측정위치 추가</button></div>
  <div class="card"><h3>⑤ 작업 사진</h3>
    ${photos.length ? `<div class="photos">${photos.map(ph => `<div class="ph" data-id="${ph.id}">
        <img src="${blobURL(ph.blob)}" loading="lazy">
        <select class="pcat">${opts(PHOTO_CATS, ph.category)}</select>
        <input class="pcap" value="${val(ph.caption)}" placeholder="설명">
        <button type="button" class="btn sm danger pdel">삭제</button></div>`).join('')}</div>` : ''}
    <div class="photos" id="newPhotos"></div>
    <div class="btns">
      <label class="btn primary">📷 사진 촬영<input type="file" accept="image/*" capture="environment" hidden class="pick"></label>
      <label class="btn">🖼 앨범에서 선택<input type="file" accept="image/*" multiple hidden class="pick"></label>
    </div>
    <p class="muted small">사진은 자동으로 줄여서(최대 1600px) 저장공간을 아낍니다.</p></div>
  <div class="card"><h3>⑥ 작업 내용 / 특이사항</h3>
    <label>작업 내용<textarea name="description" rows="4" placeholder="예) A동 배관랙 3번 구간 에폭시 하도 도장 완료">${val(l && l.description)}</textarea></label>
    <label>특이사항<textarea name="issues" rows="2" placeholder="예) 오후 강우로 14시 작업 중지">${val(l && l.issues)}</textarea></label></div>
  <div class="savebar">
    <a class="btn" href="${l ? '#/log/' + l.id : '#/project/' + pid}">취소</a>
    <button class="btn primary" id="saveBtn">저장</button>
  </div>
  </form>`);

  // 같은 날 다른 구역
  const updDay = () => {
    const ms = mates($('[name=workDate]').value);
    $('#dayInfo').innerHTML = ms.length ? `이 날 입력한 다른 구역: ${ms.map(x => `<b>${esc(x.location || '(위치 없음)')}</b> ${x.workers || 0}명`).join(', ')}` : '';
  };
  $('[name=workDate]').addEventListener('change', e => {
    const c = crews[e.target.value]; if (c) { $('[name=crewW]').value = c.w ?? ''; $('[name=crewM]').value = c.m ?? ''; } updDay(); });
  updDay();
  // 이슬점 / 도장 조건
  const updCond = () => {
    const c = condition({ temp: fnum($('#t').value), humidity: fnum($('#rh').value), steelTemp: fnum($('#st').value) });
    $('#dp').value = c.dp == null ? '' : c.dp.toFixed(1);
    const tag = $('#cond');
    if (c.ok === null) { tag.textContent = ''; tag.className = 'tag'; return; }
    tag.textContent = c.ok ? '✔ 도장 가능' : '⚠ ' + c.msg; tag.className = 'tag ' + (c.ok ? 'good' : 'bad');
  };
  ['t', 'rh', 'st'].forEach(i => $('#' + i).addEventListener('input', updCond)); updCond();
  // DFT 실시간 판정
  const updDft = row => {
    const st = dftStats({ spec: fnum($('[name=d_spec]', row).value), readings: $('[name=d_read]', row).value }), out = $('.dftres', row);
    if (!st.n) { out.textContent = ''; return; }
    let s = `n=${st.n}  평균 ${st.avg.toFixed(1)}  최소 ${st.min}  최대 ${st.max}`;
    if (st.ok !== null) { s += st.ok ? '  → 합격' : '  → 불합격'; out.style.color = st.ok ? 'var(--good)' : 'var(--bad)'; } else out.style.color = '';
    out.textContent = s;
  };
  $('#dftRows').addEventListener('input', e => { const r = e.target.closest('.row'); if (r) updDft(r); });
  $$('#dftRows .row').forEach(updDft);
  // 행 추가/삭제
  const addRow = (box, html) => { box.insertAdjacentHTML('beforeend', html); };
  $('#addUsage').onclick = () => addRow($('#usageRows'), usageRow());
  $('#addDft').onclick = () => addRow($('#dftRows'), dftRow());
  $('#logForm').addEventListener('click', e => {
    if (!e.target.classList.contains('x')) return;
    const row = e.target.closest('.row'), box = row.parentElement;
    if (box.querySelectorAll('.row').length > 1) row.remove();
    else { $$('input', row).forEach(i => i.value = i.name === 'u_unit' ? 'L' : ''); const r = $('.dftres', row); if (r) r.textContent = ''; }
  });
  // 도료: 전에 쓴 도료명을 고르면 공정과 단위를 맞춰 주고, 도료명이 빈 줄은 ①의 공정을 따라감
  $('#usageRows').addEventListener('change', e => {
    const r = e.target.closest('.row'); if (!r) return;
    if (e.target.name === 'u_coat' || e.target.name === 'u_unit') { r.dataset.set = '1'; return; }
    if (e.target.name !== 'u_name' || r.dataset.set) return;
    const nm = paintKey(e.target.value), hit = paints.filter(x => paintKey(x.name) === nm), coat = $('[name=u_coat]', r).value;
    const x = hit.find(x => x.coat === coat) || (hit.length === 1 ? hit[0] : null);
    if (x) { if (COATS.includes(x.coat)) $('[name=u_coat]', r).value = x.coat; $('[name=u_unit]', r).value = x.unit || 'L'; }
  });
  $('#logForm [name=coat]').addEventListener('change', e => $$('#usageRows .row').forEach(r => {
    if (!r.dataset.set && !$('[name=u_name]', r).value.trim()) $('[name=u_coat]', r).value = e.target.value;
  }));
  // 기존 사진 삭제
  $$('.ph[data-id] .pdel').forEach(b => b.onclick = async () => {
    if (!confirm('이 사진을 삭제할까요?')) return;
    const box = b.closest('.ph'); await Store.deletePhoto(box.dataset.id); box.remove();
  });
  // 새 사진
  const newPhotos = [];
  $$('.pick').forEach(inp => inp.onchange = async () => {
    for (const f of inp.files) {
      const div = document.createElement('div'); div.className = 'ph new';
      div.innerHTML = `<img><select>${opts(PHOTO_CATS, '작업중')}</select><input placeholder="설명"><button type="button" class="btn sm danger">취소</button>`;
      $('#newPhotos').appendChild(div);
      const item = { blob: null, el: div, ready: null }; newPhotos.push(item);
      $('button', div).onclick = () => { div.remove(); newPhotos.splice(newPhotos.indexOf(item), 1); };
      item.ready = shrink(f).then(b => { item.blob = b; $('img', div).src = blobURL(b); });
      await item.ready;
    }
    inp.value = '';
  });
  // 저장
  $('#logForm').onsubmit = async e => {
    e.preventDefault();
    const noName = $$('#usageRows .row').find(r => !$('[name=u_name]', r).value.trim() && ($('[name=u_qty]', r).value.trim() || $('[name=u_thinner]', r).value.trim()));
    if (noName) { alert('사용량을 적은 줄에 도료명을 적어 주세요.'); $('[name=u_name]', noName).focus(); return; }
    const cw = fnum($('[name=crewW]').value), cm = fnum($('[name=crewM]').value) || 0, here = fnum($('[name=workers]').value) || 0;
    if (cw === null) { alert('그날 나온 작업자 수를 적어 주세요.'); $('[name=crewW]').focus(); return; }
    const most = Math.max(here, ...mates($('[name=workDate]').value || today()).map(x => x.workers || 0));
    if (most > cw + cm) { alert(`한 구역의 작업인원(${most}명)이 하루 인원(${cw + cm}명)보다 많습니다. 다시 확인해 주세요.`); $('[name=crewW]').focus(); return; }
    const btn = $('#saveBtn'); btn.disabled = true; btn.textContent = '저장 중…';
    try {
      await Promise.all(newPhotos.map(x => x.ready));
      const fd = new FormData(e.target), g = k => (fd.get(k) || '').trim();
      const usages = [], dfts = [];
      for (const r of $$('#usageRows .row')) {
        const name = $('[name=u_name]', r).value.trim(); if (!name) continue;
        const paintId = await resolvePaint(pid, paints, { paintId: r.dataset.pid, name, coat: $('[name=u_coat]', r).value, unit: $('[name=u_unit]', r).value.trim() || 'L' });
        usages.push({ paintId, qty: fnum($('[name=u_qty]', r).value), thinner: fnum($('[name=u_thinner]', r).value) });
      }
      $$('#dftRows .row').forEach(r => {
        const rd = parseReadings($('[name=d_read]', r).value);
        if (rd.length) dfts.push({ location: $('[name=d_loc]', r).value.trim(), coat: $('[name=d_coat]', r).value,
          spec: fnum($('[name=d_spec]', r).value), readings: rd.map(x => n(x).replace(/,/g, '')).join(' ') });
      });
      const rec = Object.assign(l || { projectId: pid }, {
        workDate: g('workDate') || today(), weather: g('weather'), temp: fnum(g('temp')), humidity: fnum(g('humidity')),
        steelTemp: fnum(g('steelTemp')), workers: Math.round(fnum(g('workers')) || 0), area: fnum(g('area')),
        location: g('location'), coat: g('coat'), description: g('description'), issues: g('issues'),
        author: g('author'), usages, dfts });
      if (rec.author) localStorage.setItem('author', rec.author);
      await Store.saveLog(rec); await pruneAutoPaints(pid);
      await saveDayCrew(pid, rec.workDate, { w: Math.round(cw), m: Math.round(cm) });
      for (const box of $$('.ph[data-id]')) await Store.updatePhoto(box.dataset.id, { category: $('.pcat', box).value, caption: $('.pcap', box).value });
      for (const x of newPhotos) if (x.blob) await Store.addPhoto(rec.id, x.blob, $('select', x.el).value, $('input', x.el).value);
      go(`#/log/${rec.id}`);
    } catch (err) {
      console.error(err); btn.disabled = false; btn.textContent = '저장';
      alert('저장하지 못했습니다: ' + (err.message || err) + '\n휴대폰 저장공간이 부족하면 백업 후 오래된 공사를 정리하세요.');
    }
  };
}

// ---------------------------------------------------------------- 일일작업 보기
async function logBundle(lid) {
  const l = await Store.getLog(lid); if (!l) throw new Error('일지를 찾을 수 없습니다.');
  const p = await needProject(l.projectId), paints = await Store.listPaints(l.projectId), photos = await Store.listPhotos(lid);
  const pm = Object.fromEntries(paints.map(x => [x.id, x]));
  const usages = (l.usages || []).map(u => ({ ...u, paint: pm[u.paintId] || null }));
  return { l, p, usages, dfts: l.dfts || [], photos };
}
async function viewLog(lid) {
  const { l, p, usages, dfts, photos } = await logBundle(lid), c = condition(l);
  const day = (await summary(p.id, l.workDate, l.workDate)).dayList[0], mates = day.logs.filter(x => x.id !== lid);
  render(`
  ${crumb(p)}
  <div class="bar"><h2>${esc(l.workDate)} 일일작업</h2>
    <span class="btns"><a class="btn sm" href="#/log/${l.id}/edit">수정</a>
    <a class="btn sm primary" href="#/log/${l.id}/report">📄 일일보고서</a></span></div>
  <div class="card"><table class="kv">
    <tr><th>작업위치</th><td>${esc(l.location || '-')}</td><th>공정</th><td>${esc(l.coat || '-')}</td></tr>
    <tr><th>날씨</th><td>${esc(l.weather || '-')}</td><th>구역 작업인원</th><td>${l.workers || 0}명</td></tr>
    <tr><th>기온 / 습도</th><td>${n(l.temp)}℃ / ${n(l.humidity)}%</td><th>도장면적</th><td>${n(l.area)}㎡</td></tr>
    <tr><th>강판온도 / 이슬점</th><td>${n(l.steelTemp)}℃ / ${n(c.dp)}℃</td><th>도장조건</th><td><span class="tag ${c.ok === false ? 'bad' : c.ok ? 'good' : ''}">${esc(c.msg)}</span></td></tr>
    <tr><th>작성자</th><td colspan="3">${esc(l.author || '')} <span class="muted small">${esc(l.createdAt || '')}${l.updatedAt ? ` (수정 ${esc(l.updatedAt)})` : ''}</span></td></tr>
  </table></div>
  <div class="card"><h3>${esc(l.workDate)} 작업 구역 (${day.logs.length}곳)</h3>
    <p>하루 인원: <b>${crewText(day)}</b> · 면적 ${n(day.area)}㎡</p>
    ${mates.length ? `<p>다른 구역<br>${mates.map(x => `<a href="#/log/${x.id}">${esc(x.location || '(위치 없음)')}${x.coat ? ` · ${esc(x.coat)}` : ''}</a>`).join('<br>')}</p>
    <p class="muted small">일일보고서는 이 날의 구역을 모두 묶어 하나로 만들어집니다.</p>` : ''}
    <a class="btn sm" href="#/project/${p.id}/log/new?date=${l.workDate}">＋ 같은 날 다른 구역 입력</a></div>
  <div class="card"><h3>작업 내용</h3><p class="pre">${esc(l.description || '-')}</p>
    ${l.issues ? `<h3>특이사항</h3><p class="pre">${esc(l.issues)}</p>` : ''}</div>
  <div class="card"><h3>도료 사용량</h3>
    ${usages.length ? `<table class="tbl"><tr><th>도료</th><th>공정</th><th class="r">사용량</th><th class="r">시너</th></tr>
      ${usages.map(u => `<tr><td>${esc(u.paint ? u.paint.name : '(삭제된 도료)')}</td><td>${esc(u.paint ? u.paint.coat || '' : '')}</td>
        <td class="r">${n(u.qty)} ${esc(u.paint ? u.paint.unit || '' : '')}</td><td class="r">${n(u.thinner)}</td></tr>`).join('')}</table>`
      : '<p class="muted">기록 없음</p>'}</div>
  ${dfts.length ? `<div class="card"><h3>도막두께 측정</h3><table class="tbl">
    <tr><th>위치</th><th>공정</th><th class="r">규정</th><th>측정값(㎛)</th><th class="r">평균</th><th class="r">최소</th><th>판정</th></tr>
    ${dfts.map(d => { const st = dftStats(d); return `<tr><td>${esc(d.location)}</td><td>${esc(d.coat)}</td><td class="r">${n(d.spec)}</td>
      <td>${esc(d.readings)}</td><td class="r">${n(st.avg)}</td><td class="r">${n(st.min)}</td>
      <td>${st.ok === true ? '<span class="tag good">합격</span>' : st.ok === false ? '<span class="tag bad">불합격</span>' : '-'}</td></tr>`; }).join('')}
  </table></div>` : ''}
  <div class="card"><h3>사진 (${photos.length})</h3><div class="photos">
    ${photos.map(ph => { const u = blobURL(ph.blob); return `<a class="ph" href="${u}" target="_blank"><img src="${u}" loading="lazy">
      <span><span class="tag">${esc(ph.category)}</span> ${esc(ph.caption || '')}</span></a>`; }).join('') || '<p class="muted">사진 없음</p>'}
  </div></div>
  <button class="btn danger sm" id="ldel">이 일지 삭제</button>`);
  $('#ldel').onclick = async () => {
    if (!confirm('이 일일작업과 사진을 모두 삭제할까요?')) return;
    await Store.deleteLog(lid); await pruneAutoPaints(l.projectId); await saveDayCrew(l.projectId); flash('일일작업을 삭제했습니다.'); go(`#/project/${l.projectId}`);
  };
}

// ---------------------------------------------------------------- 보고서 (인쇄/PDF)
const SIGN = `<table class="sign"><tr><th rowspan="2" class="v">결<br>재</th><th>작 성</th><th>검 토</th><th>승 인</th></tr><tr><td></td><td></td><td></td></tr></table>`;
function reportShell(title, back, body) {
  setMode('report'); document.title = title; window.scrollTo(0, 0);
  repEl.innerHTML = `<div class="toolbar noprint">
      <button class="sec" id="rBack">← 돌아가기</button>
      <button id="rPrint">🖨 인쇄 / PDF 저장</button>
      <span>인쇄 창에서 <b>"PDF로 저장"</b>을 고르면 PDF 파일이 됩니다. (용지 A4, "배경 그래픽" 체크)</span>
    </div>${body}`;
  $('#rBack').onclick = () => go(back);
  $('#rPrint').onclick = () => window.print();
}
const photoPages = (photos, title, cap) => chunk(photos, 6).map((c, i, a) => `
  <section class="page"><h2>${esc(title)}${a.length > 1 ? ` (${i + 1}/${a.length})` : ''}</h2>
  <div class="pgrid">${c.map(ph => `<figure><img src="${blobURL(ph.blob)}"><figcaption>${cap(ph)}</figcaption></figure>`).join('')}</div></section>`).join('');

// 같은 날 구역이 여러 곳이면 보고서 하나에 구역별로 나누어 적음
async function viewDailyReport(pid, date, back) {
  const p = await needProject(pid), cum = await summary(pid, null, date);
  const day = cum.dayList.find(d => d.date === date); if (!day) throw new Error('이 날의 작업 기록이 없습니다.');
  const bs = await Promise.all(day.logs.map(l => logBundle(l.id))), multi = bs.length > 1;
  const uniq = k => [...new Set(day.logs.map(l => (l[k] || '').trim()).filter(Boolean))].join(', ');
  const loc = b => esc(b.l.location || '-'), th = multi ? '<th>작업위치</th>' : '', td = b => multi ? `<td>${loc(b)}</td>` : '';
  const area = r3(day.logs.reduce((a, l) => a + (l.area || 0), 0));
  const us = bs.flatMap(b => b.usages.map(u => ({ b, u }))), ds = bs.flatMap(b => b.dfts.map(d => ({ b, d })));
  const texts = k => multi
    ? bs.filter(b => b.l[k]).map(b => `<b>[${loc(b)}${b.l.coat ? ' · ' + esc(b.l.coat) : ''}]</b>\n${esc(b.l[k])}`).join('\n\n') : esc(bs[0].l[k] || '');
  // 여러 구역에서 같이 쓴 도료는 하루 합계 줄을 붙임
  const sums = new Map();
  us.forEach(({ u }) => { const s = sums.get(u.paintId) || { x: u.paint, qty: 0, thinner: 0, c: 0 }; s.qty += u.qty || 0; s.thinner += u.thinner || 0; s.c++; sums.set(u.paintId, s); });
  const sumRows = multi ? [...sums.values()].filter(s => s.c > 1).map(s => `<tr class="sum"><td>하루 합계</td><td>${esc(s.x ? s.x.name : '(삭제된 도료)')}</td><td>${esc(s.x?.maker || '')}</td><td>${esc(s.x?.coat || '')}</td>
        <td>${esc(s.x?.color || '')}</td><td class="r">${n(r3(s.qty))} ${esc(s.x?.unit || '')}</td><td class="r">${n(r3(s.thinner))}</td></tr>`).join('') : '';
  let no = 0; const h = t => `<h2>${++no}. ${t}</h2>`;
  reportShell(`일일작업보고서_${date}`, back, `
  <section class="page">
    <div class="hd"><h1>도장공사 일일작업보고서</h1>${SIGN}</div>
    <table class="kv">
      <tr><th>공사명</th><td colspan="3">${esc(p.name)}</td></tr>
      <tr><th>발주처</th><td>${esc(p.client || '')}</td><th>시공사</th><td>${esc(p.contractor || '')}</td></tr>
      <tr><th>작업일자</th><td>${esc(date)}</td><th>날씨</th><td>${esc(uniq('weather'))}</td></tr>
      <tr><th>작업위치</th><td>${esc(uniq('location'))}</td><th>공정</th><td>${esc(uniq('coat'))}</td></tr>
      <tr><th>투입인원</th><td>${crewText(day)}</td><th>도장면적</th><td>금일 ${multi || day.logs[0].area != null ? n(area) : '-'} ㎡ / 누계 ${n(cum.area)} ㎡${p.plannedArea ? ` (${(cum.area / p.plannedArea * 100).toFixed(1)}%)` : ''}</td></tr>
    </table>
    ${multi ? `${h('구역별 작업 현황')}
    <table class="grid"><tr><th>작업위치</th><th>공정</th><th>작업인원(명)</th><th>도장면적(㎡)</th></tr>
      ${bs.map(b => `<tr>${td(b)}<td>${esc(b.l.coat || '')}</td><td class="r">${b.l.workers || 0}</td><td class="r">${n(b.l.area)}</td></tr>`).join('')}
      <tr class="sum"><td colspan="2">하루 합계 (${bs.length}개 구역)</td><td class="r">${crewText(day)}</td><td class="r">${n(area)}</td></tr></table>
    <p class="note">※ 하루 합계의 인원은 그날 나온 인원입니다. 구역별 작업인원을 더한 수가 아닙니다.</p>` : ''}
    ${h('도장 환경')}
    <table class="grid"><tr>${th}<th>기온(℃)</th><th>상대습도(%)</th><th>강판온도(℃)</th><th>이슬점(℃)</th><th>판정</th></tr>
      ${bs.map(b => { const l = b.l, c = condition(l); return `<tr>${td(b)}<td>${n(l.temp)}</td><td>${n(l.humidity)}</td><td>${n(l.steelTemp)}</td><td>${n(c.dp)}</td><td class="${c.ok === false ? 'bad' : ''}">${esc(c.msg)}</td></tr>`; }).join('')}</table>
    ${h('작업 내용')}<div class="box pre">${texts('description')}</div>
    ${h('도료 사용량')}
    <table class="grid"><tr>${th}<th>도료명</th><th>제조사</th><th>공정</th><th>색상</th><th>사용량</th><th>시너</th></tr>
      ${us.map(({ b, u }) => `<tr>${td(b)}<td>${esc(u.paint ? u.paint.name : '(삭제된 도료)')}</td><td>${esc(u.paint?.maker || '')}</td><td>${esc(u.paint?.coat || '')}</td>
        <td>${esc(u.paint?.color || '')}</td><td class="r">${n(u.qty)} ${esc(u.paint?.unit || '')}</td><td class="r">${n(u.thinner)}</td></tr>`).join('') || `<tr><td colspan="${multi ? 7 : 6}">기록 없음</td></tr>`}${sumRows}</table>
    ${ds.length ? `${h('도막두께(DFT) 측정')}
    <table class="grid"><tr>${th}<th>측정위치</th><th>공정</th><th>규정(㎛)</th><th>측정값(㎛)</th><th>평균</th><th>최소</th><th>최대</th><th>판정</th></tr>
      ${ds.map(({ b, d }) => { const st = dftStats(d); return `<tr>${td(b)}<td>${esc(d.location)}</td><td>${esc(d.coat)}</td><td class="r">${n(d.spec)}</td><td>${esc(d.readings)}</td>
        <td class="r">${n(st.avg)}</td><td class="r">${n(st.min)}</td><td class="r">${n(st.max)}</td><td class="${st.ok === false ? 'bad' : ''}">${judge(st.ok)}</td></tr>`; }).join('')}</table>` : ''}
    ${h('특이사항')}<div class="box pre">${texts('issues') || '없음'}</div>
    <div class="foot">작성자: ${esc(uniq('author'))} · 출력: ${Store.stamp()}</div>
  </section>
  ${photoPages(bs.flatMap(b => b.photos.map(ph => ({ ...ph, location: b.l.location }))), `사진대지 (${date})`,
    ph => `<b>[${esc(ph.category)}]</b> ${multi && ph.location ? esc(ph.location) + (ph.caption ? ' · ' : '') : ''}${esc(ph.caption || (multi ? '' : ph.location) || '')}`)}`);
}

async function viewFinalReport(pid, q) {
  const p = await needProject(pid), d1 = q.get('from') || null, d2 = q.get('to') || null;
  const title = q.get('title') || '도장공사 결과보고서';
  const s = await summary(pid, d1, d2), logs = s.logs;
  const pm = Object.fromEntries(s.paints.map(x => [x.id, x]));
  const dfts = logs.flatMap(l => (l.dfts || []).map(d => ({ ...d, workDate: l.workDate, area: l.location })));
  const stats = dfts.map(dftStats), judged = stats.filter(x => x.ok !== null), pass = judged.filter(x => x.ok).length;
  const photos = [];
  for (const l of logs) for (const ph of await Store.listPhotos(l.id)) photos.push({ ...ph, workDate: l.workDate, location: l.location });
  const issues = logs.filter(l => l.issues);
  const usedSum = r3(s.paints.reduce((a, x) => a + x.used, 0)), thinSum = r3(s.paints.reduce((a, x) => a + x.thinner, 0));
  reportShell(`${title}_${p.name}`, `#/project/${pid}`, `
  <section class="page cover">
    <div class="ctitle">${esc(title)}</div>
    <div class="cname">${esc(p.name)}</div>
    <table class="kv cover-kv">
      <tr><th>발주처</th><td>${esc(p.client || '')}</td></tr>
      <tr><th>시공사</th><td>${esc(p.contractor || '')}</td></tr>
      <tr><th>공사위치</th><td>${esc(p.location || '')}</td></tr>
      <tr><th>보고기간</th><td>${esc(d1 || (logs[0] ? logs[0].workDate : ''))} ~ ${esc(d2 || (logs.length ? logs[logs.length - 1].workDate : ''))}</td></tr>
    </table>
    <div class="cdate">${today()}</div>
    <div class="corg">${esc(p.contractor || '')}</div>
  </section>
  <section class="page">
    <div class="hd"><h1>${esc(title)}</h1>${SIGN}</div>
    <h2>1. 공사 개요</h2>
    <table class="kv">
      <tr><th>공사명</th><td colspan="3">${esc(p.name)}</td></tr>
      <tr><th>발주처</th><td>${esc(p.client || '')}</td><th>시공사</th><td>${esc(p.contractor || '')}</td></tr>
      <tr><th>계약번호</th><td>${esc(p.contractNo || '')}</td><th>현장책임자</th><td>${esc(p.manager || '')}</td></tr>
      <tr><th>공사기간</th><td>${esc(p.startDate || '')} ~ ${esc(p.endDate || '')}</td><th>공사위치</th><td>${esc(p.location || '')}</td></tr>
      <tr><th>도장사양</th><td colspan="3" class="pre">${esc(p.spec || '')}</td></tr>
    </table>
    <h2>2. 작업 실적 요약</h2>
    <table class="grid"><tr><th>작업일수</th><th>연인원</th><th>도장면적 계</th><th>계획면적</th><th>진척률</th><th>DFT 합격률</th></tr>
      <tr><td>${s.days} 일</td><td>${s.workers} 명<br>(작업자 ${s.w}, 관리자 ${s.m})</td><td>${n(s.area)} ㎡</td><td>${n(p.plannedArea)} ㎡</td>
        <td>${p.plannedArea ? (s.area / p.plannedArea * 100).toFixed(1) + ' %' : '-'}</td>
        <td>${judged.length ? `${(pass / judged.length * 100).toFixed(1)} % (${pass}/${judged.length})` : '-'}</td></tr></table>
    <h2>3. 도료 사용 현황</h2>
    <table class="grid"><tr><th>도료명</th><th>제조사</th><th>공정</th><th>색상</th><th>계획량</th><th>사용량</th><th>시너</th><th>사용률</th></tr>
      ${s.paints.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.maker || '')}</td><td>${esc(x.coat || '')}</td><td>${esc(x.color || '')}</td>
        <td class="r">${n(x.plannedQty)}</td><td class="r">${n(x.used)} ${esc(x.unit || '')}</td><td class="r">${n(x.thinner)}</td>
        <td class="r">${x.plannedQty ? (x.used / x.plannedQty * 100).toFixed(1) + '%' : '-'}</td></tr>`).join('') || '<tr><td colspan="8">등록된 도료 없음</td></tr>'}
      <tr class="sum"><td colspan="5">합 계</td><td class="r">${n(usedSum)}</td><td class="r">${n(thinSum)}</td><td></td></tr>
    </table>
  </section>
  <section class="page">
    <h2>4. 일자별 작업 내역</h2>
    <table class="grid small"><tr><th style="width:12%">작업일</th><th style="width:7%">날씨</th><th style="width:16%">위치</th><th style="width:7%">공정</th><th style="width:8%">인원</th><th style="width:8%">면적(㎡)</th><th>작업내용 / 도료사용</th><th style="width:9%">도장조건</th></tr>
      ${s.dayList.map(d => d.logs.map(l => { const c = condition(l), us = (l.usages || []).map(u => `${esc(pm[u.paintId]?.name || '(삭제된 도료)')} ${n(u.qty)}${esc(pm[u.paintId]?.unit || '')}`).join(', '); return `
      <tr><td>${esc(l.workDate)}</td><td>${esc(l.weather || '')}</td><td>${esc(l.location || '')}</td><td>${esc(l.coat || '')}</td>
        <td class="r">${d.logs.length > 1 ? l.workers || 0 : `${d.w}+${d.m}`}</td><td class="r">${n(l.area)}</td>
        <td class="l">${esc(l.description || '')}${us ? `<div class="muted">${us}</div>` : ''}</td>
        <td class="${c.ok === false ? 'bad' : ''}">${esc(c.msg)}</td></tr>`; }).join('') + (d.logs.length > 1 ? `
      <tr class="sum"><td>${esc(d.date)}</td><td colspan="3">하루 합계 (${d.logs.length}개 구역)</td><td class="r">${d.w}+${d.m}</td><td class="r">${n(d.area)}</td><td colspan="2"></td></tr>` : '')).join('') || '<tr><td colspan="8">기간 내 작업 기록 없음</td></tr>'}
    </table>
    <p class="note">※ 인원은 작업자+관리자입니다. 하루에 구역이 여러 곳이면 구역 줄에는 그 구역의 작업인원을 적고, 연인원은 하루 합계만 더합니다.</p>
    ${dfts.length ? `<h2>5. 도막두께(DFT) 측정 결과</h2>
    <table class="grid small"><tr><th>측정일</th><th>작업위치</th><th>측정위치</th><th>공정</th><th>규정(㎛)</th><th>측정수</th><th>평균</th><th>최소</th><th>최대</th><th>판정</th></tr>
      ${dfts.map((d, i) => { const st = stats[i]; return `<tr><td>${esc(d.workDate)}</td><td>${esc(d.area || '')}</td><td>${esc(d.location)}</td><td>${esc(d.coat)}</td><td class="r">${n(d.spec)}</td>
        <td class="r">${st.n}</td><td class="r">${n(st.avg)}</td><td class="r">${n(st.min)}</td><td class="r">${n(st.max)}</td>
        <td class="${st.ok === false ? 'bad' : ''}">${judge(st.ok)}</td></tr>`; }).join('')}
    </table><p class="note">※ 판정 기준: 평균 ≥ 규정 DFT, 개별 최소값 ≥ 규정 DFT의 80%</p>` : ''}
    <h2>${dfts.length ? 6 : 5}. 특이사항</h2>
    <table class="grid small">${issues.map(l => `<tr><td style="width:14%">${esc(l.workDate)}</td><td style="width:20%">${esc(l.location || '')}</td><td class="l">${esc(l.issues)}</td></tr>`).join('') || '<tr><td>없음</td></tr>'}</table>
  </section>
  ${photoPages(photos, '사진대지', ph => `<b>${esc(ph.workDate)} [${esc(ph.category)}]</b> ${esc(ph.caption || ph.location || '')}`)}`);
}

// ---------------------------------------------------------------- 엑셀
async function exportXlsx(pid) {
  const p = await needProject(pid), s = await summary(pid);
  const pm = Object.fromEntries(s.paints.map(x => [x.id, x]));
  let cum = 0;
  const daily = s.logs.map(l => { cum = r3(cum + (l.area || 0)); const c = condition(l);
    return [l.workDate, l.weather, l.temp, l.humidity, l.steelTemp, c.dp, c.msg, l.location, l.coat, l.workers, l.area, cum, l.description, l.issues, l.author]; });
  let cumDay = 0;
  const days = s.dayList.map(d => { cumDay = r3(cumDay + d.area);
    return [d.date, d.logs.length, d.logs.map(l => l.location).filter(Boolean).join(', '), d.w, d.m, d.workers, d.area, cumDay]; });
  days.push(['합계', null, null, s.w, s.m, s.workers, s.area, null]);
  const usage = s.logs.flatMap(l => (l.usages || []).map(u => { const x = pm[u.paintId] || {};
    return [l.workDate, l.location, x.name || '(삭제된 도료)', x.maker, x.coat, x.color, u.qty, u.thinner, x.unit]; }));
  const agg = s.paints.map(x => [x.name, x.maker, x.coat, x.color, x.plannedQty, x.used, x.thinner, x.unit, x.plannedQty ? r1(x.used / x.plannedQty * 100) : null]);
  const dft = s.logs.flatMap(l => (l.dfts || []).map(d => { const st = dftStats(d);
    return [l.workDate, l.location, d.location, d.coat, d.spec, d.readings, st.n, st.avg, st.min, st.max, judge(st.ok)]; }));
  const blob = await Xlsx.build([
    { name: '일일작업', headers: ['작업일', '날씨', '기온(℃)', '습도(%)', '강판온도(℃)', '이슬점(℃)', '도장조건', '작업위치', '공정', '구역인원', '도장면적(㎡)', '누계면적(㎡)', '작업내용', '특이사항', '작성자'], rows: daily, widths: [12, 7, 8, 8, 10, 9, 16, 18, 8, 8, 11, 11, 40, 30, 10] },
    { name: '일자별집계', headers: ['작업일', '구역 수', '작업위치', '작업자', '관리자', '하루 인원', '도장면적(㎡)', '누계면적(㎡)'], rows: days, widths: [12, 8, 36, 8, 8, 10, 11, 11] },
    { name: '도료사용', headers: ['작업일', '작업위치', '도료명', '제조사', '공정', '색상', '사용량', '시너', '단위'], rows: usage, widths: [12, 18, 22, 14, 8, 10, 10, 10, 6] },
    { name: '도료집계', headers: ['도료명', '제조사', '공정', '색상', '계획량', '사용량', '시너', '단위', '사용률(%)'], rows: agg, widths: [22, 14, 8, 10, 10, 10, 10, 6, 10] },
    { name: '도막두께', headers: ['측정일', '작업위치', '측정위치', '공정', '규정DFT(㎛)', '측정값(㎛)', '측정수', '평균', '최소', '최대', '판정'], rows: dft, widths: [12, 18, 20, 8, 11, 36, 7, 8, 8, 8, 8] },
  ]);
  download(blob, `${fileSafe(p.name)}_${today().replace(/-/g, '')}.xlsx`);
}

// ---------------------------------------------------------------- 설정 · 백업
const BACKUP_FORMAT = 'coating-backup';
async function makeBackup() {
  const data = await Store.exportAll(), files = [];
  const photos = data.photos.map(ph => {
    const ext = (ph.type || '').includes('png') ? 'png' : 'jpg', file = `photos/${ph.id}.${ext}`;
    files.push({ name: file, data: ph.blob });
    const { blob, ...meta } = ph; return { ...meta, file };
  });
  const json = { format: BACKUP_FORMAT, version: 1, app: APP_VERSION, exportedAt: Store.stamp(),
                 projects: data.projects, paints: data.paints, logs: data.logs, photos };
  files.unshift({ name: 'backup.json', data: JSON.stringify(json, null, 1) });
  return Zip.build(files);
}
async function restoreBackup(file) {
  const entries = await Zip.read(file);
  const key = Object.keys(entries).find(k => k === 'backup.json' || k.endsWith('/backup.json'));
  if (!key) throw new Error('backup.json이 없습니다. 이 앱에서 만든 백업 파일인지 확인하세요.');
  const prefix = key.slice(0, -'backup.json'.length);
  const json = JSON.parse(new TextDecoder().decode(entries[key]));
  if (json.format !== BACKUP_FORMAT) throw new Error('이 앱의 백업 파일 형식이 아닙니다.');
  const photos = json.photos.map(m => {
    const bytes = entries[prefix + m.file];
    if (!bytes) throw new Error('사진 파일이 빠져 있습니다: ' + m.file);
    const { file: _f, ...rest } = m;
    return { ...rest, blob: new Blob([bytes], { type: m.type || 'image/jpeg' }) };
  });
  const c = await Store.counts();
  const msg = `백업 파일 (${json.exportedAt} 저장)\n공사 ${json.projects.length}건 · 일지 ${json.logs.length}건 · 사진 ${photos.length}장\n\n` +
    `현재 이 기기의 데이터(공사 ${c.projects}건 · 일지 ${c.logs}건 · 사진 ${c.photos}장)는 모두 지워지고 백업 내용으로 바뀝니다. 계속할까요?`;
  if (!confirm(msg)) return false;
  await Store.replaceAll({ projects: json.projects, paints: json.paints, logs: json.logs, photos });
  return true;
}
async function viewSettings() {
  const c = await Store.counts();
  let est = null, persisted = null;
  try { est = navigator.storage && navigator.storage.estimate ? await navigator.storage.estimate() : null; } catch (_) {}
  try { persisted = navigator.storage && navigator.storage.persisted ? await navigator.storage.persisted() : null; } catch (_) {}
  const last = localStorage.getItem('lastBackup');
  const mb = b => (b / 1048576).toFixed(1) + 'MB';
  render(`
  ${crumb()}
  <h2>설정 · 백업</h2>
  <div class="card"><h3>저장 현황</h3>
    <p>공사 <b>${c.projects}</b>건 · 도료 <b>${c.paints}</b>종 · 일지 <b>${c.logs}</b>건 · 사진 <b>${c.photos}</b>장</p>
    ${est && est.quota ? `<div class="meter"><i style="width:${Math.min(100, est.usage / est.quota * 100).toFixed(1)}%"></i></div>
      <p class="muted small">사용 ${mb(est.usage)} / 사용 가능 ${mb(est.quota)}</p>` : ''}
    <p class="muted small">저장공간 보호: ${persisted === true ? '✔ 켜짐 (브라우저가 임의로 지우지 않음)' : persisted === false ? '꺼짐 — 홈 화면에 추가하고 자주 백업하세요' : '확인 불가'}</p>
    <p class="muted small">마지막 백업: ${last ? new Date(Number(last)).toLocaleString('ko-KR') : '없음'}</p>
  </div>
  <div class="card"><h3>백업 / 복원</h3>
    <p class="muted small">모든 공사·일지·사진을 zip 파일 하나로 저장합니다. 휴대폰을 바꾸거나 다른 기기로 옮길 때, 나중에 PC 서버로 옮길 때 이 파일을 씁니다.</p>
    <div class="btns">
      <button class="btn primary" id="bk">💾 백업 파일 저장</button>
      <label class="btn">📂 백업 파일로 복원<input type="file" accept=".zip,application/zip" hidden id="rs"></label>
    </div>
    <p class="muted small" id="bkmsg"></p>
  </div>
  <div class="card"><h3>기본 작성자</h3>
    <form id="af" class="btns"><input name="author" value="${val(localStorage.getItem('author') || '')}" placeholder="이름" style="max-width:220px;margin:0"><button class="btn">저장</button></form>
  </div>
  <div class="notice"><b>꼭 읽어 주세요</b><br>
    · 데이터는 <b>이 기기의 이 브라우저에만</b> 저장됩니다. 다른 휴대폰·PC와 자동으로 공유되지 않습니다.<br>
    · 브라우저 "인터넷 기록/사이트 데이터 삭제"를 하면 데이터가 지워집니다.<br>
    · iPhone은 <b>홈 화면에 추가</b>해서 쓰세요. 추가하지 않고 Safari에서만 쓰면 7일간 안 열었을 때 데이터가 지워질 수 있습니다.<br>
    · <b>일주일에 한 번 이상 백업 파일을 저장</b>해서 PC·메일·클라우드에 보관하세요.</div>
  <div class="card"><h3>전체 삭제</h3><button class="btn danger" id="wipe">이 기기의 모든 데이터 삭제</button></div>
  <p class="muted small">앱 버전 ${APP_VERSION}</p>`);
  $('#bk').onclick = async () => {
    const b = $('#bk'); b.disabled = true; b.textContent = '백업 파일 만드는 중…';
    try {
      const blob = await makeBackup(), d = new Date();
      // 백업 파일명은 영문으로 (일부 브라우저가 한글 다운로드 파일명을 'download'로 바꾸는 경우 대비)
      const name = `coating_backup_${today().replace(/-/g, '')}_${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}.zip`;
      download(blob, name); localStorage.setItem('lastBackup', String(Date.now()));
      $('#bkmsg').textContent = `저장됨: ${name} (${mb(blob.size)}) — 다운로드 폴더를 확인하세요.`;
    } catch (e) { alert('백업 실패: ' + e.message); }
    b.disabled = false; b.textContent = '💾 백업 파일 저장';
  };
  $('#rs').onchange = async e => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { if (await restoreBackup(f)) { flash('백업 파일로 복원했습니다.'); go('#/'); } }
    catch (err) { alert('복원 실패: ' + err.message); }
  };
  $('#af').onsubmit = e => { e.preventDefault(); localStorage.setItem('author', new FormData(e.target).get('author').trim()); flash('저장했습니다.'); router(); };
  $('#wipe').onclick = async () => {
    if (!confirm('이 기기의 모든 공사·일지·사진을 삭제합니다. 백업 파일이 없으면 되살릴 수 없습니다. 계속할까요?')) return;
    if (prompt('정말 삭제하려면 "삭제"라고 입력하세요.') !== '삭제') return;
    await Store.clearAll(); flash('모든 데이터를 삭제했습니다.'); go('#/');
  };
}

// ---------------------------------------------------------------- 시작
router();
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(e => console.warn('오프라인 기능을 켜지 못했습니다', e));
}
