// Kora Go two-role E2E: replays the Flutter app's real requests (owner + 2 employees)
// against the running backend, creates data, and checks cross-role effects.
// Usage (backend running, demo seeded): node scripts/verifyKoraGoE2E.mjs [path to .env.demo-users.local]
// Creates tagged demo data ("E2E <time>") in the Fade Masters demo org only. KORA_E2E_ASK=0 skips Ask Kora (OpenAI).
import fs from 'node:fs';
import crypto from 'node:crypto';

const BASE = process.env.KORA_API || 'http://localhost:5009/api/v1';
const env = Object.fromEntries(fs.readFileSync(process.argv[2] || '.env.demo-users.local', 'utf8').split(/\r?\n/).filter(l => /^\w+=/.test(l)).map(l => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
const TAG = `E2E ${new Date().toISOString().slice(0, 16)}`;
const results = [];
const opId = () => crypto.randomBytes(16).toString('hex');
const DEVICE = crypto.randomBytes(16).toString('hex');
const day = (d) => d.toISOString().slice(0, 10);
const addDays = (n) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + n); return d; };

function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${ok ? '' : `  -> ${typeof detail === 'string' ? detail : JSON.stringify(detail).slice(0, 400)}`}`);
  return !!ok;
}

async function raw(method, path, { token, org, body, query, form } = {}) {
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(query || {})) if (v !== undefined) url.searchParams.set(k, v);
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (org) headers['x-organization-id'] = org;
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['content-type'] = 'application/json'; payload = JSON.stringify(body); }
  const started = Date.now();
  const res = await fetch(url, { method, headers, body: payload });
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = text; }
  return { status: res.status, body: json, data: json?.data, ms: Date.now() - started };
}

class Actor {
  constructor(label, email, password) { Object.assign(this, { label, email, password }); }
  async login() {
    const r = await raw('POST', '/auth/login', { body: { email: this.email, password: this.password } });
    check(`${this.label}: login`, r.status === 200 && r.data?.accessToken, r.body);
    this.token = r.data.accessToken;
    const c = await raw('GET', '/auth/mobile/context', { token: this.token });
    check(`${this.label}: mobile context`, c.status === 200 && c.data?.organizations?.length, c.body);
    this.org = c.data.organizations[0].id; this.experience = c.data.organizations[0].experience; this.id = c.data.user.id;
    return this;
  }
  api(method, path, opts = {}) { return raw(method, path, { token: this.token, org: this.org, ...opts }); }
  mobile(method, path, opts = {}) { return this.api(method, `/business/mobile${path}`, opts); }
}

// Mirrors MobileSession._mobileRequest: success needs a Map `data`.
const okMobile = (r) => r.status >= 200 && r.status < 300 && r.data && typeof r.data === 'object' && !Array.isArray(r.data);
const ok = (r) => r.status >= 200 && r.status < 300;

async function shared(a) {
  const L = a.label;
  const profile = await a.api('GET', '/user/profile');
  check(`${L}: GET /user/profile`, ok(profile) && profile.data?.email === a.email, profile.body);
  const unread = await a.api('GET', '/notifications/unread-count');
  check(`${L}: GET /notifications/unread-count`, ok(unread) && typeof (unread.data?.unreadCount ?? unread.data?.count ?? unread.data) === 'number', unread.body);
  const notes = await a.api('GET', '/notifications');
  check(`${L}: GET /notifications`, ok(notes), notes.body);
  const settings = await a.mobile('GET', '/settings');
  check(`${L}: GET settings`, okMobile(settings), settings.body);
  const put = await a.mobile('PUT', '/settings', { body: { notifications: { push: true, schedule: true, messages: true } } });
  check(`${L}: PUT settings`, okMobile(put) && put.data?.notifications?.push === true, put.body);
  const home = await a.mobile('GET', '/home');
  check(`${L}: GET home`, okMobile(home) && typeof home.data?.utcOffsetMinutes === 'number', home.body);
  const from = day(addDays(-3)), to = day(addDays(10));
  const sched = await a.mobile('GET', '/schedule', { query: { from, to } });
  check(`${L}: GET schedule`, okMobile(sched) && Array.isArray(sched.data?.appointments), sched.body);
  const inbox = await a.api('GET', '/inbox');
  check(`${L}: GET /inbox (list)`, ok(inbox) && Array.isArray(inbox.data), inbox.body);
  const search = await a.api('GET', '/inbox/search', { query: { q: 'la' } });
  check(`${L}: GET /inbox/search`, ok(search) && Array.isArray(search.data), search.body);
  const recips = await a.api('GET', '/inbox/recipients');
  check(`${L}: GET /inbox/recipients`, ok(recips) && Array.isArray(recips.data), recips.body);
  const mail = await a.api('GET', '/mail', { query: { type: 'inbox', limit: 50 } });
  check(`${L}: GET /mail inbox`, ok(mail) && Array.isArray(mail.data?.mails), mail.body);
  const starred = await a.api('GET', '/mail', { query: { type: 'starred', limit: 50 } });
  check(`${L}: GET /mail starred`, ok(starred) && Array.isArray(starred.data?.mails), starred.body);
  const hist = await a.api('GET', '/kora-agent/history');
  check(`${L}: GET /kora-agent/history`, ok(hist) && Array.isArray(hist.data?.messages ?? []), hist.body);
  const articles = await a.mobile('GET', '/help/articles');
  check(`${L}: GET help articles`, okMobile(articles), articles.body);
  const list = articles.data?.articles || articles.data?.items || [];
  if (list.length) {
    const key = list[0].key || list[0].id || list[0]._id;
    const art = await a.mobile('GET', `/help/articles/${key}`);
    check(`${L}: GET help article detail`, okMobile(art), art.body);
  } else check(`${L}: help articles not empty`, false, articles.data);
  const qa = await a.mobile('GET', '/help/articles', { query: { q: 'time' } });
  check(`${L}: search help articles`, okMobile(qa), qa.body);
  const t = await a.mobile('POST', '/help/tickets', { body: { subject: `${TAG} ${L} ticket`, description: 'App E2E support ticket, safe to close.', type: 'technical_issue' } });
  check(`${L}: POST help ticket`, okMobile(t), t.body);
  const tid = t.data?.ticket?._id || t.data?.ticket?.id || t.data?._id || t.data?.id;
  const tickets = await a.mobile('GET', '/help/tickets');
  check(`${L}: GET help tickets`, okMobile(tickets) && JSON.stringify(tickets.data).includes(`${TAG} ${L} ticket`), tickets.body);
  if (tid) {
    const td = await a.mobile('GET', `/help/tickets/${tid}`);
    check(`${L}: GET help ticket detail`, okMobile(td), td.body);
    const rep = await a.mobile('POST', `/help/tickets/${tid}/reply`, { body: { message: 'Follow-up from E2E.' } });
    check(`${L}: POST help ticket reply`, okMobile(rep), rep.body);
  } else check(`${L}: ticket id in response`, false, t.data);
  const form = new FormData();
  form.set('category', 'other'); form.set('description', `${TAG}: ${L} bug report from E2E. Safe to ignore.`);
  form.set('diagnostics', JSON.stringify({ appVersion: '1.0.0', platform: 'android', screen: '412x915', locale: 'en', route: a.experience }));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
  form.set('attachment', new Blob([png], { type: 'image/png' }), 'shot.png');
  const bug = await a.mobile('POST', '/bug-reports', { form });
  check(`${L}: POST bug report (multipart + image)`, okMobile(bug), bug.body);
  const bugs = await a.mobile('GET', '/bug-reports');
  check(`${L}: GET bug reports`, okMobile(bugs), bugs.body);
  const reqs = await a.mobile('GET', '/my-requests');
  check(`${L}: GET my-requests`, okMobile(reqs) && Array.isArray(reqs.data?.items), reqs.body);
  const prof = await a.api('PUT', '/user/profile', { body: { phoneNumber: '+49 30 1234567' } });
  check(`${L}: PUT /user/profile`, ok(prof), prof.body);
  return { home: home.data, sched: sched.data };
}

async function main() {
  const owner = await new Actor('OWNER', env.KORA_GO_OWNER_EMAIL, env.KORA_GO_OWNER_PASSWORD).login();
  const laura = await new Actor('LAURA', env.KORA_GO_LAURA_EMAIL, env.KORA_GO_LAURA_PASSWORD).login();
  const jonas = await new Actor('JONAS', env.KORA_GO_JONAS_EMAIL, env.KORA_GO_JONAS_PASSWORD).login();
  check('roles: owner=owner, laura/jonas=employee', owner.experience === 'owner' && laura.experience === 'employee' && jonas.experience === 'employee');

  console.log('\n--- shared screens (both roles) ---');
  const oShared = await shared(owner);
  const lShared = await shared(laura);
  await shared(jonas);

  console.log('\n--- permissions ---');
  for (const p of ['/owner/attention', '/owner/revenue', '/owner/reports', '/owner/activity']) {
    const r = await laura.mobile('GET', p);
    check(`LAURA blocked from ${p}`, r.status === 403, `${r.status} ${JSON.stringify(r.body).slice(0, 120)}`);
  }
  for (const p of ['/business/overview', '/business/team', '/business/live', '/business/operations/requests']) {
    const r = await laura.api('GET', p);
    check(`LAURA blocked from ${p}`, r.status === 403 || r.status === 401, `${r.status}`);
  }

  console.log('\n--- owner dashboard ---');
  for (const [p, q] of [['/owner/attention'], ['/owner/revenue'], ['/owner/reports', { days: 7 }], ['/owner/reports', { days: 30 }], ['/owner/activity']]) {
    const r = await owner.mobile('GET', p, { query: q });
    check(`OWNER GET ${p}${q ? `?days=${q.days}` : ''}`, okMobile(r), r.body);
  }
  for (const p of ['/business/overview', '/business/live', '/business/team', '/business/operations/requests', '/business/operations/context', '/business/operations/tasks']) {
    const r = await owner.api('GET', p);
    check(`OWNER GET ${p}`, ok(r), r.body);
  }
  const ctx = (await owner.api('GET', '/business/operations/context')).data;
  const lauraStaff = (ctx?.staff || []).find(s => /laura/i.test(s.name || ''));
  check('operations/context lists Laura as staff', lauraStaff?._id, ctx?.staff);

  console.log('\n--- employee time clock (Laura) ---');
  let time = await laura.mobile('GET', '/time');
  check('LAURA GET /time', okMobile(time) && typeof time.data?.revision === 'string' && ['off', 'working', 'break'].includes(time.data?.state), time.body);
  const sendEvent = async (kind) => {
    const r = await laura.mobile('PATCH', '/time/events', { body: { kind, occurredAt: new Date().toISOString(), operationId: opId(), deviceId: DEVICE, expectedRevision: time.data.revision } });
    const good = check(`LAURA time ${kind}`, okMobile(r) && r.data?.snapshot && typeof r.data.snapshot === 'object', r.body);
    if (good) time = { data: r.data.snapshot };
    return r;
  };
  if (time.data?.state === 'break') await sendEvent('break_end');
  if (time.data?.state === 'working') await sendEvent('clock_out');
  await sendEvent('clock_in');
  check('LAURA state working after clock_in', time.data?.state === 'working', time.data?.state);
  const team1 = await owner.api('GET', '/business/team');
  const lauraRow = (team1.data?.employees || []).find(e => /laura/i.test(e.userId?.name || ''));
  check('OWNER team shows Laura clocked in', lauraRow?.attendance?.isActiveSession === true, lauraRow?.attendance);
  await sendEvent('break_start');
  check('LAURA state break', time.data?.state === 'break', time.data?.state);
  await sendEvent('break_end');
  await sendEvent('clock_out');
  check('LAURA state off after clock_out', time.data?.state === 'off', time.data?.state);
  const dup = await laura.mobile('PATCH', '/time/events', { body: { kind: 'clock_out', occurredAt: new Date().toISOString(), operationId: opId(), deviceId: DEVICE, expectedRevision: time.data.revision } });
  check('LAURA clock_out while off is rejected (4xx)', dup.status >= 400 && dup.status < 500, dup.status);

  const entries = await laura.mobile('GET', '/time/entries', { query: { from: day(addDays(-13)), to: day(addDays(0)) } });
  check('LAURA GET /time/entries', okMobile(entries) && Array.isArray(entries.data?.entries), entries.body);
  const entry = (entries.data?.entries || []).find(e => e.date === day(new Date()) || (e.sessions || []).length) || entries.data?.entries?.[0];
  let correctionId;
  if (check('LAURA has a time entry today', entry?.id, entries.data)) {
    const det = await laura.mobile('GET', `/time/entries/${entry.id}`);
    check('LAURA GET /time/entries/:id', okMobile(det), det.body);
    const full = det.data?.entry || det.data;
    const sessions = full.sessions || entry.sessions || [];
    // Like the app: correct the last session to start earlier (forgot to clock in), ending when it ended.
    const last = sessions[sessions.length - 1] || {};
    const prev = sessions[sessions.length - 2]; const sEnd = new Date(last.end || Date.now() - 60e3), sStart = new Date(Math.max(Date.parse(last.start || sEnd) - 20 * 60e3, prev?.end ? Date.parse(prev.end) + 1000 : 0, Date.parse(`${full.date || entry.date}T00:00:00Z`)));
    const corr = await laura.mobile('PATCH', '/time/corrections', { body: { attendanceId: full.id || entry.id, operationId: opId(), baseRevision: full.revision || entry.revision, sessionIndex: sessions.length - 1, start: sStart.toISOString(), end: sEnd.toISOString(), breakMinutes: 0, reason: `Forgot to clock in: ${TAG}` } });
    check('LAURA PATCH /time/corrections (submit)', okMobile(corr), corr.body);
    correctionId = corr.data?.correction?._id || corr.data?.correction?.id || corr.data?.id;
    const mine = await laura.mobile('GET', '/time/corrections', { query: { status: 'all' } });
    check('LAURA GET own corrections', okMobile(mine) && JSON.stringify(mine.data).includes(TAG), mine.body);
  }

  console.log('\n--- employee requests (Laura) ---');
  const slot = 30 + Math.floor(Date.now() / 60000) % 150 * 2; // unique future dates per run
  const leaveFrom = day(addDays(slot)), leaveTo = day(addDays(slot + 1));
  const leave = await laura.api('POST', '/work/leave', { body: { startDate: leaveFrom, endDate: leaveTo, leaveType: 'Casual Leave', reason: `Family visit ${TAG}` } });
  check('LAURA POST /work/leave', ok(leave), leave.body);
  const change = await laura.mobile('POST', '/my-requests', { body: { type: 'schedule_change', reason: `Start at 11:00 ${TAG}`, from: day(addDays(3)), to: day(addDays(3)) } });
  check('LAURA POST my-requests schedule_change', okMobile(change), change.body);
  const brk = await laura.mobile('POST', '/my-requests', { body: { type: 'break_adjustment', reason: `Longer lunch ${TAG}`, from: day(addDays(4)), to: day(addDays(4)), durationMinutes: 45 } });
  check('LAURA POST my-requests break_adjustment', okMobile(brk), brk.body);
  const mineReq = await laura.mobile('GET', '/my-requests');
  check('LAURA sees her 3 new requests', (mineReq.data?.items || []).filter(r => JSON.stringify(r).includes(TAG)).length >= 3, (mineReq.data?.items || []).map(r => [r.source, r.type, r.status]));

  console.log('\n--- owner decisions ---');
  const opsReq = await owner.api('GET', '/business/operations/requests');
  const items = opsReq.data?.items || [];
  const mineInOwner = items.filter(r => JSON.stringify(r).includes(TAG));
  check('OWNER sees Laura requests (leave + 2 employee)', mineInOwner.length >= 3, items.slice(0, 5).map(r => [r.source, r.title, r.status]));
  for (const r of mineInOwner) {
    for (const f of ['_id', 'source', 'status', 'createdAt']) if (r[f] === undefined && r.id === undefined) check(`request has ${f}`, false, r);
  }
  const leaveItem = mineInOwner.find(r => r.source === 'leave');
  const changeItem = mineInOwner.find(r => r.source === 'employee' && r.type === 'schedule_change');
  const brkItem = mineInOwner.find(r => r.source === 'employee' && r.type === 'break_adjustment');
  if (check('OWNER request item for leave', leaveItem, mineInOwner.map(r => r.source))) {
    const d = await owner.api('POST', `/business/operations/requests/leave/${leaveItem._id || leaveItem.id}/decision`, { body: { decision: 'approve', reason: 'Approved' } });
    check('OWNER approves leave', ok(d), d.body);
  }
  if (check('OWNER request item for schedule change', changeItem)) {
    const d = await owner.api('POST', `/business/operations/requests/employee/${changeItem._id || changeItem.id}/decision`, { body: { decision: 'reject', reason: 'Fully booked that morning' } });
    check('OWNER declines schedule change', ok(d), d.body);
  }
  if (check('OWNER request item for break change', brkItem)) {
    const d = await owner.api('POST', `/business/operations/requests/employee/${brkItem._id || brkItem.id}/decision`, { body: { decision: 'approve', reason: 'Approved' } });
    check('OWNER approves break change', ok(d), d.body);
  }
  const ownerCorr = await owner.mobile('GET', '/time/corrections', { query: { status: 'pending' } });
  const myCorr = (ownerCorr.data?.corrections || []).find(c => JSON.stringify(c).includes(TAG));
  if (check('OWNER sees Laura time correction (pending)', myCorr, ownerCorr.body)) {
    for (const f of ['employeeName', 'proposed', 'original', 'reason', 'createdAt']) check(`correction field ${f} present`, myCorr[f] !== undefined, Object.keys(myCorr));
    const d = await owner.mobile('PATCH', `/time/corrections/${myCorr._id || myCorr.id}/decision`, { body: { decision: 'approve', reason: 'Approved', operationId: opId() } });
    check('OWNER approves time correction', okMobile(d), d.body);
  }
  const after = await laura.mobile('GET', '/my-requests');
  const st = (pred) => (after.data?.items || []).find(r => JSON.stringify(r).includes(TAG) && pred(r))?.status;
  check('LAURA sees leave approved', st(r => r.source === 'leave') === 'approved', after.data?.items?.filter(r => JSON.stringify(r).includes(TAG)).map(r => [r.source, r.type, r.status]));
  check('LAURA sees schedule change rejected', st(r => r.type === 'schedule_change') === 'rejected');
  check('LAURA sees break change approved', st(r => r.type === 'break_adjustment') === 'approved');
  const corrAfter = await laura.mobile('GET', '/time/corrections', { query: { status: 'all' } });
  check('LAURA sees correction approved', (corrAfter.data?.corrections || []).find(c => JSON.stringify(c).includes(TAG))?.status === 'approved', corrAfter.data?.corrections?.map(c => c.status));
  const lNotes = await laura.api('GET', '/notifications');
  check('LAURA got a notification about a decision', JSON.stringify(lNotes.data || '').match(/approv|declin|reject/i), JSON.stringify(lNotes.data).slice(0, 300));

  console.log('\n--- tasks ---');
  const due = new Date(Date.now() + 3 * 3600e3).toISOString();
  const task = await owner.api('POST', '/business/operations/tasks', { body: { title: `Restock wash station ${TAG}`, description: 'From E2E', assignee_id: lauraStaff?._id, dueAt: due, priority: 'high', checklist: [{ title: 'Shampoo' }, { title: 'Towels' }] } });
  check('OWNER creates task for Laura', ok(task), task.body);
  const ownerTasks = await owner.api('GET', '/business/operations/tasks');
  check('OWNER task list has new task', JSON.stringify(ownerTasks.data).includes(TAG), '');
  const lTasks = await laura.mobile('GET', '/tasks', { query: { status: 'open', limit: 100 } });
  const lt = (lTasks.data?.tasks || []).find(t => (t.title || '').includes(TAG));
  if (check('LAURA sees assigned task', lt, (lTasks.data?.tasks || []).map(t => t.title))) {
    const jt = await jonas.mobile('GET', '/tasks', { query: { status: 'all', limit: 100 } });
    check('JONAS does not see Laura task', !(jt.data?.tasks || []).some(t => (t.title || '').includes(TAG)));
    let td = await laura.mobile('GET', `/tasks/${lt.id}`);
    check('LAURA task detail', okMobile(td) && td.data?.id, td.body);
    let tk = td.data;
    check('task detail has checklist + revision + canWrite', Array.isArray(tk.checklist) && tk.checklist.length === 2 && tk.revision !== undefined && tk.canWrite === true, tk);
    const patch = async (body, label) => {
      const r = await laura.mobile('PATCH', `/tasks/${lt.id}`, { body: { ...body, expectedRevision: tk.revision, operationId: opId() } });
      if (check(`LAURA task ${label}`, okMobile(r) && r.data?.task, r.body)) tk = r.data.task;
    };
    await patch({ action: 'status', status: 'in_progress' }, 'start');
    for (const item of tk.checklist || []) await patch({ action: 'checklist', itemId: item.id, completed: true }, `check "${item.title}"`);
    await patch({ action: 'status', status: 'completed' }, 'complete');
    check('task now completed', tk.status === 'completed', tk.status);
    const stale = await laura.mobile('PATCH', `/tasks/${lt.id}`, { body: { action: 'status', status: 'open', expectedRevision: 'f'.repeat(64), operationId: opId() } });
    check('stale task revision is rejected (409)', stale.status === 409, stale.status);
    const done = await laura.mobile('GET', '/tasks', { query: { status: 'completed', limit: 100 } });
    check('LAURA completed list has task', (done.data?.tasks || []).some(t => (t.title || '').includes(TAG)));
  }

  console.log('\n--- messages ---');
  const lRec = (await laura.api('GET', '/inbox/recipients')).data || [];
  const ownerRec = lRec.find(p => p.role === 'business_owner');
  if (check('LAURA can pick owner as recipient', ownerRec?._id, lRec.map(p => [p.name, p.role]))) {
    const m = await laura.api('POST', '/inbox', { body: { recipientId: ownerRec._id, content: `Hi, running 5 min late ${TAG}` } });
    check('LAURA sends message to owner', ok(m), m.body);
    const convId = m.data?.conversation?._id || m.data?.conversationId || m.data?.message?.conversation;
    check('send response carries conversation id (app opens chat)', convId, m.data);
    const oInbox = await owner.api('GET', '/inbox');
    const conv = (oInbox.data || []).find(c => (c.lastMessage || '').includes(TAG));
    if (check('OWNER inbox shows conversation with unread', conv && conv.unreadCount > 0, (oInbox.data || []).map(c => [c.lastMessage, c.unreadCount]))) {
      const full = await owner.api('GET', `/inbox/${conv._id}`);
      check('OWNER opens conversation', ok(full) && Array.isArray(full.data?.messages) && full.data.messages.some(x => (x.content || '').includes(TAG)), full.body);
      const read = await owner.api('PATCH', `/inbox/${conv._id}/read`);
      check('OWNER marks read', ok(read), read.body);
      const other = (full.data?.participants || []).find(p => String(p._id) !== owner.id);
      const reply = await owner.api('POST', '/inbox', { body: { recipientId: other?._id, content: `No problem ${TAG}` } });
      check('OWNER replies (recipientId from participants)', ok(reply), reply.body);
      const lInbox = await laura.api('GET', '/inbox');
      check('LAURA sees reply unread', (lInbox.data || []).some(c => (c.lastMessage || '').includes('No problem') && c.unreadCount > 0), (lInbox.data || []).map(c => [c.lastMessage, c.unreadCount]));
      const oAfter = await owner.api('GET', '/inbox');
      check('OWNER unread cleared after read', ((oAfter.data || []).find(c => c._id === conv._id)?.unreadCount ?? 0) === 0);
    }
  }
  const jRec = (await jonas.api('GET', '/inbox/recipients')).data || [];
  check('JONAS recipients load', Array.isArray(jRec) && jRec.length > 0, jRec);

  console.log('\n--- internal email ---');
  const sent = await laura.api('POST', '/mail', { body: { to: owner.email, subject: `Shift notes ${TAG}`, body: 'Internal email from E2E.' } });
  check('LAURA sends internal email to owner', ok(sent), sent.body);
  const oMail = await owner.api('GET', '/mail', { query: { type: 'inbox', limit: 50 } });
  const om = (oMail.data?.mails || []).find(m => (m.subject || '').includes(TAG));
  if (check('OWNER email inbox has it', om, (oMail.data?.mails || []).map(m => m.subject).slice(0, 5))) {
    check('mail row has from.name/email', om.from && (om.from.name || om.from.email), om.from);
    const det = await owner.api('GET', `/mail/${om._id}`);
    check('OWNER opens email', ok(det) && det.data?.subject, det.body);
    const star = await owner.api('PUT', `/mail/${om._id}/star`);
    check('OWNER stars email', ok(star), star.body);
    const st2 = await owner.api('GET', '/mail', { query: { type: 'starred', limit: 50 } });
    check('starred filter has it', (st2.data?.mails || []).some(m => m._id === om._id));
    const rep = await owner.api('POST', `/mail/${om._id}/action`, { body: { type: 'reply', to: laura.email, subject: `Re: Shift notes ${TAG}`, body: 'Thanks!' } });
    check('OWNER replies to email', ok(rep), rep.body);
    const lMail = await laura.api('GET', '/mail', { query: { type: 'inbox', limit: 50 } });
    check('LAURA receives email reply', (lMail.data?.mails || []).some(m => (m.subject || '').includes(`Re: Shift notes ${TAG}`)), (lMail.data?.mails || []).map(m => m.subject).slice(0, 5));
  }

  console.log('\n--- appointments ---');
  const oSched = await owner.mobile('GET', '/schedule', { query: { from: day(addDays(-7)), to: day(addDays(14)) } });
  const appts = oSched.data?.appointments || [];
  check('OWNER schedule has appointments', appts.length > 0, oSched.data);
  const lAppts = lShared.sched?.appointments || [];
  check('LAURA schedule has her appointments', lAppts.length > 0, lShared.sched);
  const ap = appts.find(a => !['cancelled', 'completed', 'no_show'].includes(a.status) && Date.parse(a.startsAt) > Date.now()) || appts[0];
  if (ap) {
    const id = ap.id || ap._id;
    const det = await owner.mobile('GET', `/appointments/${id}`);
    check('OWNER appointment detail', okMobile(det), det.body);
    const a = det.data?.appointment || det.data;
    for (const f of ['startsAt', 'durationMinutes', 'status']) check(`appointment detail field ${f}`, a?.[f] !== undefined, Object.keys(a || {}));
    const custId = a?.customerId || a?.customer?.id || a?.customer?._id;
    if (custId) {
      const c = await owner.api('GET', `/business/operations/customers/${custId}`);
      check('OWNER customer detail', ok(c), c.body);
    }
    const notes = await owner.api('PUT', `/business/schedule/appointments/${id}`, { body: { bookingNotes: `Prefers quiet chair ${TAG}` } });
    check('OWNER edits appointment notes', ok(notes), notes.body);
    const re = await owner.mobile('GET', `/appointments/${id}`);
    check('notes visible after edit', JSON.stringify(re.data).includes(TAG), JSON.stringify(re.data).slice(0, 300));
    const lId = lAppts[0]?.id || lAppts[0]?._id;
    if (lId) {
      const ld = await laura.mobile('GET', `/appointments/${lId}`);
      check('LAURA appointment detail', okMobile(ld), ld.body);
    }
    const foreign = appts.find(x => x.employee && !/laura/i.test(x.employee));
    if (foreign) {
      const fd = await laura.mobile('GET', `/appointments/${foreign.id || foreign._id}`);
      check('LAURA cannot open another employee appointment', fd.status === 403 || fd.status === 404, fd.status);
    }
    const lPut = await laura.api('PUT', `/business/schedule/appointments/${id}`, { body: { bookingNotes: 'hack' } });
    check('LAURA cannot edit appointments', lPut.status === 403 || lPut.status === 401, lPut.status);
  }

  console.log('\n--- owner feeds after activity ---');
  const att = await owner.mobile('GET', '/owner/attention');
  check('OWNER attention feed loads', okMobile(att), att.body);
  const act = await owner.mobile('GET', '/owner/activity');
  check('OWNER activity has recent team actions', okMobile(act) && JSON.stringify(act.data).match(/Laura/i), JSON.stringify(act.data).slice(0, 300));
  const ar = await owner.mobile('POST', '/owner/attention/read');
  check('OWNER attention mark read', okMobile(ar), ar.body);
  const acr = await owner.mobile('POST', '/owner/activity/read');
  check('OWNER activity mark read', okMobile(acr), acr.body);
  const rn = await laura.api('PUT', '/notifications/read-all');
  check('LAURA notifications read-all', ok(rn), rn.body);

  if (process.env.KORA_E2E_ASK !== '0') {
    console.log('\n--- Ask Kora ---');
    for (const a of [owner, laura]) {
      const r = await a.api('POST', '/kora-agent/chat', { body: { message: '[Current screen: home] What is on my schedule today?', context: 'main' } });
      check(`${a.label} Ask Kora reply (${r.ms}ms)`, ok(r) && typeof r.data?.reply === 'string' && r.data.reply.length > 0, r.body);
    }
  }

  console.log('\n--- session ---');
  const lo = await raw('POST', '/auth/mobile/logout', { token: jonas.token });
  check('JONAS mobile logout', ok(lo), lo.body);
  const afterLo = await jonas.mobile('GET', '/home');
  check('JONAS token rejected after logout', afterLo.status === 401, afterLo.status);

  const failed = results.filter(r => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed. Tag: "${TAG}"`);
  if (failed.length) { console.log('FAILED:'); for (const f of failed) console.log(' -', f.name); }
  process.exit(failed.length ? 1 : 0);
}
main().catch(e => { console.error('CRASH', e); process.exit(2); });
