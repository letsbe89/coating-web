// ===================================================================
//  데이터 저장소 — 현재: 이 기기의 브라우저(IndexedDB)에 저장
//  나중에 PC 서버에 연결할 때는 이 파일의 함수들을 같은 이름 그대로
//  fetch('/api/...') 호출로 바꾸면 화면(app.js)은 고치지 않아도 됩니다.
//
//  레코드 구조
//   project : {id, name, client, contractor, location, contractNo, startDate, endDate,
//              plannedArea, manager, spec, closed, createdAt}
//   paint   : {id, projectId, name, maker, coat, color, plannedQty, unit, specDft, createdAt}
//   log     : {id, projectId, workDate, weather, temp, humidity, steelTemp, workers, area,
//              location, coat, description, issues, author, createdAt, updatedAt,
//              usages:[{paintId, qty, thinner}], dfts:[{location, coat, spec, readings}]}
//   photo   : {id, logId, blob, type, category, caption, createdAt}
// ===================================================================
const Store = (() => {
  const DB_NAME = 'coating-web', DB_VER = 1;
  let dbPromise = null;

  function open() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, DB_VER);
      r.onupgradeneeded = () => {
        const d = r.result;
        d.createObjectStore('projects', { keyPath: 'id' });
        d.createObjectStore('paints', { keyPath: 'id' }).createIndex('projectId', 'projectId');
        d.createObjectStore('logs', { keyPath: 'id' }).createIndex('projectId', 'projectId');
        d.createObjectStore('photos', { keyPath: 'id' }).createIndex('logId', 'logId');
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('다른 탭에서 앱이 열려 있습니다. 다른 탭을 닫고 다시 시도하세요.'));
    });
    return dbPromise;
  }
  const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  async function tx(stores, mode, fn) {
    const d = await open();
    return new Promise((resolve, reject) => {
      const t = d.transaction(stores, mode);
      let out;
      Promise.resolve(fn(t)).then(v => { out = v; }, e => { try { t.abort(); } catch (_) {} reject(e); });
      t.oncomplete = () => resolve(out);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error('저장 취소됨'));
    });
  }
  const all = (store, index, key) => tx([store], 'readonly', t => {
    const s = t.objectStore(store);
    return req(index ? s.index(index).getAll(key) : s.getAll());
  });
  const get = (store, id) => tx([store], 'readonly', t => req(t.objectStore(store).get(id)));
  const put = (store, obj) => tx([store], 'readwrite', t => req(t.objectStore(store).put(obj))).then(() => obj);
  const del = (store, id) => tx([store], 'readwrite', t => req(t.objectStore(store).delete(id)));

  function uid() {
    if (crypto.randomUUID) return crypto.randomUUID();
    return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
  }
  function stamp() {
    const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
    return d.toISOString().slice(0, 16).replace('T', ' ');
  }
  // 입력 순서 번호 (같은 분에 여러 건을 입력해도 순서가 유지되도록)
  let seq = 0;
  const nextOrd = () => Date.now() * 1000 + (seq++ % 1000);
  const byCreated = (a, b) => (a.ord || 0) - (b.ord || 0) || (a.createdAt || '').localeCompare(b.createdAt || '');
  let persistAsked = false;
  function askPersist() {   // 브라우저가 저장공간을 임의로 지우지 않도록 요청
    if (persistAsked) return; persistAsked = true;
    try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (_) {}
  }

  // ---- 공사 ----
  const listProjects = () => all('projects');
  const getProject = async id => fixMats(await get('projects', id));   // 자재 이름 맞추기는 day.js
  function saveProject(p) {
    askPersist();
    if (!p.id) { p.id = uid(); p.createdAt = stamp(); p.ord = nextOrd(); }
    return put('projects', p);
  }
  async function deleteProject(id) {
    for (const l of await all('logs', 'projectId', id)) await deleteLog(l.id);
    for (const p of await all('paints', 'projectId', id)) await del('paints', p.id);
    await del('projects', id);
  }

  // ---- 도료 ----
  const listPaints = pid => all('paints', 'projectId', pid).then(a => a.sort(byCreated));
  function savePaint(p) {
    if (!p.id) { p.id = uid(); p.createdAt = stamp(); p.ord = nextOrd(); }
    return put('paints', p);
  }
  const deletePaint = id => del('paints', id);

  // ---- 일일작업 ----
  const listLogs = pid => all('logs', 'projectId', pid);
  const getLog = id => get('logs', id);
  function saveLog(l) {
    askPersist();
    if (!l.id) { l.id = uid(); l.createdAt = stamp(); l.ord = nextOrd(); } else l.updatedAt = stamp();
    return put('logs', l);
  }
  async function deleteLog(id) {
    for (const ph of await all('photos', 'logId', id)) await del('photos', ph.id);
    await del('logs', id);
  }

  // ---- 사진 ----
  const listPhotos = lid => all('photos', 'logId', lid).then(a => a.sort(byCreated));
  const getPhoto = id => get('photos', id);
  function addPhoto(logId, blob, category, caption) {
    const ph = { id: uid(), logId, blob, type: blob.type || 'image/jpeg', category, caption: caption || '',
                 createdAt: stamp(), ord: nextOrd() };
    return put('photos', ph);
  }
  async function updatePhoto(id, fields) {
    const ph = await get('photos', id);
    if (ph) { Object.assign(ph, fields); await put('photos', ph); }
  }
  const deletePhoto = id => del('photos', id);

  // ---- 백업 / 복원 / 초기화 ----
  async function exportAll() {
    const [projects, paints, logs, photos] = await Promise.all([all('projects'), all('paints'), all('logs'), all('photos')]);
    return { projects, paints, logs, photos };
  }
  async function replaceAll(data) {
    const names = ['projects', 'paints', 'logs', 'photos'];
    await tx(names, 'readwrite', async t => {
      for (const n of names) await req(t.objectStore(n).clear());
      for (const n of names) for (const rec of (data[n] || [])) t.objectStore(n).put(rec);
    });
  }
  const clearAll = () => replaceAll({});
  async function counts() {
    const d = await open(), names = ['projects', 'paints', 'logs', 'photos'], out = {};
    await tx(names, 'readonly', async t => { for (const n of names) out[n] = await req(t.objectStore(n).count()); });
    return out;
  }

  return { uid, stamp, listProjects, getProject, saveProject, deleteProject, listPaints, savePaint, deletePaint,
           listLogs, getLog, saveLog, deleteLog, listPhotos, getPhoto, addPhoto, updatePhoto, deletePhoto,
           exportAll, replaceAll, clearAll, counts };
})();
