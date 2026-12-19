/* Teacher Appraisal add-on (optional, plan-gated): class visits, anonymous student feedback, training record, growth plan.

   Why it is an add-on with its own server rules
   - A teacher's evaluation is sensitive. The browser can never be trusted to hide it, so who may see or change what is decided
     here on the server, and the decisions are plain functions below that are unit-tested without a database.
   - Class visit forms are written once and never edited. A mistake is "voided" by the Admin/Principal with a reason, and the
     void stays visible. The teacher can add one reply to each visit.
   - Student feedback is anonymous by design: one table only remembers THAT a student has answered (so nobody answers twice),
     a second table keeps the answers WITHOUT any student, and neither holds a time of day, so the two cannot be matched up.
     A teacher's result is shown only when enough students have answered (default 10), and only as averages.
   - Teachers see their own visits, feedback, training and plan. The Admin and Principal see everyone. Another role sees
     everyone only if Roles & Permissions gives it "Staff appraisal - see every teacher".
   The matching screens are public/modules/93b-teacher-appraisal-ui.js (and 93-teacher-appraisal-calc.js for the score). */

export const ADDON = {
  id: 'appraisal',
  moduleKey: 'staff_appraisal',
  kvKeys: [],
  scripts: ['93-teacher-appraisal-calc.js', '93b-teacher-appraisal-ui.js'],
};

/* ---------- fixed content (a school edits weights and switches, not the questions) ---------- */
export const RUBRIC = [
  { key: 'planning', label: 'Lesson planning and preparation' },
  { key: 'explain', label: 'Explains clearly and checks understanding' },
  { key: 'engage', label: 'Involves every student' },
  { key: 'manage', label: 'Class discipline and use of time' },
  { key: 'notebooks', label: 'Notebooks and homework checked' },
  { key: 'aids', label: 'Uses board, examples or learning aids well' },
];
export const RATING_WORDS = { 1: 'Needs support', 2: 'Developing', 3: 'Good', 4: 'Excellent' };

export const QUESTIONS = [
  { key: 'q1', en: 'My teacher explains lessons so that I understand.', te: 'మా టీచర్ పాఠాలను నాకు అర్థమయ్యేలా చెబుతారు.' },
  { key: 'q2', en: 'If I do not understand, my teacher explains it again in another way.', te: 'నాకు అర్థం కాకపోతే, టీచర్ మళ్లీ వేరే విధంగా చెబుతారు.' },
  { key: 'q3', en: 'My teacher is kind and respectful to me.', te: 'టీచర్ నాతో దయగా, గౌరవంగా ఉంటారు.' },
  { key: 'q4', en: 'My teacher keeps the class calm so that I can learn.', te: 'నేను నేర్చుకునేలా టీచర్ తరగతిని ప్రశాంతంగా ఉంచుతారు.' },
  { key: 'q5', en: 'My teacher gives me work that makes me think.', te: 'టీచర్ నన్ను ఆలోచింపజేసే పని ఇస్తారు.' },
  { key: 'q6', en: 'My teacher checks my notebook and homework.', te: 'టీచర్ నా నోట్‌బుక్, హోంవర్క్ చూస్తారు.' },
  { key: 'q7', en: 'I can ask my teacher a question without fear.', te: 'నేను భయం లేకుండా టీచర్‌ను ప్రశ్న అడగగలను.' },
  { key: 'q8', en: 'My teacher helps me to do better.', te: 'బాగా చేయడానికి టీచర్ నాకు సహాయం చేస్తారు.' },
];
export const ANSWER_WORDS = { 1: 'Never', 2: 'Sometimes', 3: 'Mostly', 4: 'Always' };

export const DEFAULT_WEIGHTS = { results: 35, visits: 25, survey: 20, record: 20, discipline: 10 };   // 'discipline' counts only when the school switches it on
export const DEFAULT_SETTINGS = {
  visits: true, survey: true, record: true, discipline: false, ranking: false,
  weights: DEFAULT_WEIGHTS, minResponses: 10, minClassNo: 6,
  term: 'Term 1', surveyOpen: false, trainingTarget: 50, yearStart: '', yearLabel: '',
};
const MAX = { text: 600, title: 160, label: 40 };

/* ---------- small helpers ---------- */
const clean = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').trim().slice(0, n);
const isIsoDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(Date.parse(s + 'T00:00:00Z'));
const rating = (v) => { const n = Number(v); return Number.isInteger(n) && n >= 1 && n <= 4 ? n : null; };
export const MANAGERS = ['Admin', 'Principal'];

/** "7th Class" / "Class 10" / "10th" -> 7 / 10 / 10. LKG, UKG, Nursery -> 0. */
export function classNumber(name) {
  const m = /(\d{1,2})/.exec(String(name || ''));
  return m ? Number(m[1]) : 0;
}

/** Does `role` hold `action` on `key`? An explicit saved choice wins, otherwise the built-in default (Admin and Principal). */
export function can(role, override, key, action, defaults) {
  if (role === 'Admin') return true;
  const o = override && override[key];
  if (o && o[action] !== undefined) return !!o[action];
  const d = defaults || { Principal: ['view', 'create', 'edit', 'all'] };
  return (d[role] || []).includes(action);
}

/* ---------- settings ---------- */
export function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const w = {};
  let sum = 0;
  for (const k of Object.keys(DEFAULT_WEIGHTS)) {
    const n = Number(s.weights && s.weights[k]);
    w[k] = Number.isFinite(n) && n >= 0 && n <= 100 ? Math.round(n) : DEFAULT_WEIGHTS[k];
    if (k !== 'discipline') sum += w[k];   // the four main parts must not all be zero; homework follow-up is optional
  }
  const weights = sum > 0 ? w : Object.assign({}, DEFAULT_WEIGHTS);
  const min = Number(s.minResponses);
  const minC = Number(s.minClassNo);
  return {
    visits: s.visits !== false, survey: s.survey !== false, record: s.record !== false, discipline: s.discipline === true, ranking: s.ranking === true,
    weights,
    minResponses: Number.isInteger(min) && min >= 5 && min <= 50 ? min : DEFAULT_SETTINGS.minResponses,   // never below 5, so a result cannot point at one child
    minClassNo: Number.isInteger(minC) && minC >= 0 && minC <= 12 ? minC : DEFAULT_SETTINGS.minClassNo,
    term: clean(s.term, MAX.label) || DEFAULT_SETTINGS.term,
    surveyOpen: s.surveyOpen === true,
    yearStart: isIsoDate(s.yearStart) ? s.yearStart : '', yearLabel: clean(s.yearLabel, MAX.label),
    trainingTarget: Number.isInteger(Number(s.trainingTarget)) && Number(s.trainingTarget) >= 5 && Number(s.trainingTarget) <= 200 ? Number(s.trainingTarget) : DEFAULT_SETTINGS.trainingTarget,
  };
}

/** The appraisal year a profile counts: visits, training and feedback from this window only, so last year's figures never leak in.
 *  Set in Settings; until then it is the school year starting 1 June (the usual Indian school year). */
export function appraisalYear(set, today) {
  const t = isIsoDate(today) ? today : new Date().toISOString().slice(0, 10);
  const y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7));
  const sy = m >= 6 ? y : y - 1;
  const start = set && set.yearStart ? set.yearStart : `${sy}-06-01`;
  const sY = Number(start.slice(0, 4));
  const label = (set && set.yearLabel) || `${sY}-${String((sY + 1) % 100).padStart(2, '0')}`;
  return { start, label };
}

/* ---------- class visits ---------- */
export function validateVisit(b, today) {
  if (!b || typeof b !== 'object') return { error: 'Invalid form.' };
  const staffId = clean(b.staffId, 191);
  if (!staffId) return { error: 'Choose the teacher.' };
  const date = clean(b.date, 10);
  if (!isIsoDate(date)) return { error: 'Enter the visit date.' };
  if (today && date > today) return { error: 'The visit date cannot be in the future.' };
  const ratings = {};
  for (const r of RUBRIC) {
    const v = rating(b.ratings && b.ratings[r.key]);
    if (v === null) return { error: `Give a rating from 1 to 4 for "${r.label}".` };
    ratings[r.key] = v;
  }
  const strengths = clean(b.strengths, MAX.text), improve = clean(b.improve, MAX.text);
  if (strengths.length < 5) return { error: 'Write at least one thing that went well.' };
  if (improve.length < 5) return { error: 'Write at least one thing to improve.' };
  const g = validateGoal(b.goal, date);
  if (g.error) return { error: g.error };
  return {
    ok: { goal: g.ok, staffId, date, className: clean(b.className, MAX.label), section: clean(b.section, 10), subject: clean(b.subject, MAX.label), ratings, strengths, improve },
  };
}
export const visitScore = (ratings) => {
  const v = RUBRIC.map(r => Number(ratings && ratings[r.key])).filter(n => n >= 1 && n <= 4);
  return v.length === RUBRIC.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 100) / 100 : null;
};

/** Average of valid (not voided) visits, each observer counted equally so one strict or generous observer cannot decide alone. */
export function aggregateVisits(rows) {
  const live = (rows || []).filter(r => !r.voided);
  const by = new Map();
  live.forEach(r => { const s = visitScore(r.ratings); if (s !== null) { const a = by.get(r.observerId) || []; a.push(s); by.set(r.observerId, a); } });
  const per = Array.from(by.values()).map(a => a.reduce((x, y) => x + y, 0) / a.length);
  return {
    visits: live.length, observers: by.size,
    avg: per.length ? Math.round(per.reduce((x, y) => x + y, 0) / per.length * 100) / 100 : null,
    needsSecondObserver: live.length > 0 && by.size < 2,
  };
}

/* ---------- student feedback ---------- */
export function validateSurveyAnswers(answers) {
  if (!Array.isArray(answers) || answers.length !== QUESTIONS.length) return null;
  const out = answers.map(rating);
  return out.some(v => v === null) ? null : out;
}
/** Teachers (with subject) that a student of `className`/`section` may rate, from the saved subject list. */
export function teachersOfStudent(subjects, className, section) {
  const out = [], seen = new Set();
  (Array.isArray(subjects) ? subjects : []).forEach(s => {
    if (!s || s.className !== className || !(s.sections || []).includes(section) || s.countable === false) return;
    const ids = (s.sectionStaff && s.sectionStaff[section]) || s.staffIds || [];
    ids.forEach(id => { const k = id + '|' + s.name; if (id && !seen.has(k)) { seen.add(k); out.push({ teacherId: String(id), subject: String(s.name) }); } });
  });
  return out;
}
/** Averages only when enough different students answered; below that the number is withheld, not rounded away. */
export function aggregateSurvey(rows, minResponses) {
  const list = rows || [];
  const n = list.length;
  if (n < minResponses) return { n, hidden: true, need: minResponses };
  const perQ = QUESTIONS.map((_, i) => Math.round(list.reduce((a, r) => a + Number(r.answers[i]), 0) / n * 100) / 100);
  return { n, hidden: false, perQ, avg: Math.round(perQ.reduce((a, b) => a + b, 0) / perQ.length * 100) / 100 };
}


/* ---------- a goal for the next visit ---------- */
export const GOAL_CHECKS = ['progress', 'met', 'notmet'];
const addDays = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
/** One goal may be set with a visit: what the teacher will work on, and by when (within 180 days). Optional on the server so an older screen still works. */
export function validateGoal(g, visitDate) {
  if (g === undefined || g === null || (typeof g === 'object' && !clean(g.text, MAX.text) && !clean(g.due, 10))) return { ok: null };
  if (typeof g !== 'object') return { error: 'Invalid goal.' };
  const text = clean(g.text, MAX.text), due = clean(g.due, 10);
  if (text.length < 5) return { error: 'Write the goal in a few words.' };
  if (!isIsoDate(due)) return { error: 'Choose the date by which the goal should be checked.' };
  if (isIsoDate(visitDate) && (due < visitDate || due > addDays(visitDate, 180))) return { error: 'The goal date must be after the visit and within 6 months.' };
  return { ok: { text, due } };
}
export function validateGoalCheck(b) {
  const status = clean(b && b.status, 12), note = clean(b && b.note, MAX.text);
  if (!GOAL_CHECKS.includes(status)) return { error: 'Choose Met, In progress or Not met.' };
  if (note.length < 3) return { error: 'Write a short note about what you saw.' };
  return { ok: { status, note } };
}
/** Suggested help, matched to the teacher's weakest area across live visits. Only when that area averages below 3 ("Good"). */
export const TRAINING_HINTS = {
  planning: 'A short workshop on writing a simple weekly lesson plan, and sharing plans with a senior teacher',
  explain: 'Watching a colleague who explains clearly, and a session on checking understanding with quick questions',
  engage: 'Training on involving every student: pair work, mixed-ability groups, asking different children each time',
  manage: 'A workshop on classroom routines and using every minute of the period',
  notebooks: 'Notebook and homework checking routines, such as a weekly rota and a simple tick system',
  aids: 'Making low-cost teaching aids and using the board and everyday examples',
};
export function weakestSkill(visits) {
  const live = (visits || []).filter(v => !v.voided && v.ratings);
  if (!live.length) return null;
  let worst = null;
  for (const r of RUBRIC) {
    const vals = live.map(v => Number(v.ratings[r.key])).filter(n => n >= 1 && n <= 4);
    if (!vals.length) continue;
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    if (!worst || avg < worst.avg) worst = { key: r.key, label: r.label, avg: Math.round(avg * 100) / 100 };
  }
  return worst && worst.avg < 3 ? Object.assign(worst, { hint: TRAINING_HINTS[worst.key] }) : null;
}

/* ---------- observer check: is one observer much more generous or strict than the others? ---------- */
const mean = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const r2 = (n) => Math.round(n * 100) / 100;
export function calibrateObservers(visits) {
  const live = (visits || []).filter(v => !v.voided && visitScore(v.ratings) !== null);
  const by = new Map();
  live.forEach(v => {
    const o = by.get(v.observerId) || { id: v.observerId, name: v.observerName || '', visits: [] };
    o.visits.push(v); by.set(v.observerId, o);
  });
  const perTeacher = new Map();   // staffId -> observerId -> average of that observer's visit scores
  live.forEach(v => {
    const m = perTeacher.get(v.staffId) || new Map(); const a = m.get(v.observerId) || [];
    a.push(visitScore(v.ratings)); m.set(v.observerId, a); perTeacher.set(v.staffId, m);
  });
  const all = live.map(v => visitScore(v.ratings));
  const overall = all.length ? r2(mean(all)) : null;
  const out = Array.from(by.values()).map(o => {
    const scores = o.visits.map(v => visitScore(v.ratings));
    const items = []; o.visits.forEach(v => RUBRIC.forEach(r => items.push(Number(v.ratings[r.key]))));
    const counts = [0, 0, 0, 0, 0]; items.forEach(n => { counts[n] += 1; });
    const modal = Math.max(counts[1], counts[2], counts[3], counts[4]);
    const diffs = [];
    perTeacher.forEach(m => { if (m.has(o.id) && m.size > 1) { const others = []; m.forEach((a, k) => { if (k !== o.id) others.push(mean(a)); }); diffs.push(mean(m.get(o.id)) - mean(others)); } });
    const vsOthers = diffs.length >= 2 ? r2(mean(diffs)) : null;
    const flags = [];
    if (vsOthers !== null && vsOthers >= 0.5) flags.push({ key: 'generous', text: 'Rates higher than other observers on the same teachers' });
    if (vsOthers !== null && vsOthers <= -0.5) flags.push({ key: 'strict', text: 'Rates lower than other observers on the same teachers' });
    if (vsOthers === null && scores.length >= 5 && overall !== null && mean(scores) - overall >= 0.7) flags.push({ key: 'generous', text: 'Average well above the school average (no teacher yet seen by a second observer to compare)' });
    if (vsOthers === null && scores.length >= 5 && overall !== null && overall - mean(scores) >= 0.7) flags.push({ key: 'strict', text: 'Average well below the school average (no teacher yet seen by a second observer to compare)' });
    if (scores.length >= 4 && modal / items.length >= 0.8) flags.push({ key: 'flat', text: 'Gives almost the same rating to every item, so the form tells little' });
    return { observerId: o.id, name: o.name, visits: scores.length, teachers: new Set(o.visits.map(v => v.staffId)).size, avg: r2(mean(scores)), fours: r2(counts[4] / items.length * 100), vsOthers, sharedTeachers: diffs.length, flags };
  }).sort((a, b) => b.visits - a.visits);
  return { overall, observers: out, enough: out.length >= 2 };
}

/* ---------- daily discipline: was the homework followed up? (only when the school switches this part on) ---------- */
export const DISCIPLINE_MIN_ITEMS = 5;
export const DISCIPLINE_GRACE_DAYS = 3;
/** items: [{ id, due }], firstMarked: Map(homeworkId -> 'YYYY-MM-DD' the day it was first marked). A homework counts once its due date plus 3 days has passed;
 *  it is "followed up" if the class was marked within those 3 days. Fewer than 5 counted homework: no score (too few to judge). */
export function homeworkFollowUp(items, firstMarked, todayIso) {
  const list = (items || []).filter(i => i && isIsoDate(i.due) && addDays(i.due, DISCIPLINE_GRACE_DAYS) <= todayIso);
  const followed = list.filter(i => { const m = firstMarked && firstMarked.get(i.id); return m && m <= addDays(i.due, DISCIPLINE_GRACE_DAYS); }).length;
  return { items: list.length, followed, pct: list.length ? Math.round(followed / list.length * 1000) / 10 : null, low: list.length < DISCIPLINE_MIN_ITEMS };
}

/* ---------- who sees what ---------- */
export const canSeeAll = (role, override) => can(role, override, 'staff_appraisal_all', 'view', { Principal: ['view'] });
export const canRecordVisit = (role, override) => can(role, override, 'staff_appraisal', 'create');
export const canManage = (role, override) => can(role, override, 'staff_appraisal', 'edit');
export const canSeeRanking = (role) => MANAGERS.includes(role);

/* ---------- training and growth plan ---------- */
export function validateTraining(b, today) {
  if (!b || typeof b !== 'object') return { error: 'Invalid entry.' };
  const staffId = clean(b.staffId, 191), title = clean(b.title, MAX.title), date = clean(b.date, 10);
  const hours = Number(b.hours);
  if (!staffId) return { error: 'Choose the teacher.' };
  if (title.length < 3) return { error: 'Write the name of the training.' };
  if (!isIsoDate(date) || (today && date > today)) return { error: 'Enter the date the training was attended.' };
  if (!Number.isFinite(hours) || hours <= 0 || hours > 100) return { error: 'Hours must be between 0.5 and 100.' };
  return { ok: { staffId, title, date, hours: Math.round(hours * 2) / 2 } };
}
export function validatePlan(b) {
  if (!b || typeof b !== 'object') return { error: 'Invalid plan.' };
  const staffId = clean(b.staffId, 191), year = clean(b.year, MAX.label);
  const strengths = clean(b.strengths, MAX.text), focus = clean(b.focus, MAX.text), actions = clean(b.actions, MAX.text);
  if (!staffId) return { error: 'Choose the teacher.' };
  if (!year) return { error: 'Write the school year.' };
  if (focus.length < 5 || actions.length < 5) return { error: 'Write what to improve and what will be done about it.' };
  return { ok: { staffId, year, strengths, focus, actions } };
}

/* ======================================================================================================
   Routes
   ====================================================================================================== */
export function installRoutes(app, d) {
  const { sql, addonOn, crypto, log, myStudents, getRoleOverride, getMyStaffRow, auditNote, today, kvGet } = d;
  /* Admin Tools > Teacher portal / Parent portal switches. Off by default for a school; tests and old callers that pass nothing keep today's behaviour. */
  const portalFlag = d.portalFlag || (async () => true);
  let ready = false;
  async function ensure() {
    if (ready) return;
    await sql`CREATE TABLE IF NOT EXISTS appraisal_settings (k VARCHAR(40) PRIMARY KEY, v TEXT)`;
    await sql`CREATE TABLE IF NOT EXISTS appraisal_visits (id VARCHAR(40) PRIMARY KEY, staff_id VARCHAR(191) NOT NULL, observer_id VARCHAR(191) NOT NULL, observer_name VARCHAR(200), observer_role VARCHAR(60),
      visit_date DATE NOT NULL, term VARCHAR(40), class_name VARCHAR(40), section VARCHAR(10), subject VARCHAR(40), ratings TEXT NOT NULL, strengths TEXT, improve TEXT,
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, voided TINYINT(1) NOT NULL DEFAULT 0, void_reason TEXT, voided_by VARCHAR(200), voided_at DATETIME,
      reply TEXT, reply_at DATETIME, INDEX idx_apv_staff (staff_id))`;
    await sql`CREATE TABLE IF NOT EXISTS appraisal_survey_done (term VARCHAR(40) NOT NULL, student_id VARCHAR(191) NOT NULL, teacher_id VARCHAR(191) NOT NULL, subject VARCHAR(40) NOT NULL, day DATE NOT NULL,
      PRIMARY KEY (term, student_id, teacher_id, subject))`;
    await sql`CREATE TABLE IF NOT EXISTS appraisal_survey_answers (id VARCHAR(40) PRIMARY KEY, term VARCHAR(40) NOT NULL, teacher_id VARCHAR(191) NOT NULL, subject VARCHAR(40) NOT NULL, answers VARCHAR(40) NOT NULL,
      INDEX idx_apa_teacher (teacher_id, term))`;
    await sql`CREATE TABLE IF NOT EXISTS appraisal_training (id VARCHAR(40) PRIMARY KEY, staff_id VARCHAR(191) NOT NULL, title VARCHAR(200), hours DOUBLE, attended_on DATE, entered_by VARCHAR(200),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, voided TINYINT(1) NOT NULL DEFAULT 0, INDEX idx_apt_staff (staff_id))`;
    await sql`CREATE TABLE IF NOT EXISTS appraisal_plans (id VARCHAR(40) PRIMARY KEY, staff_id VARCHAR(191) NOT NULL, year_label VARCHAR(40), strengths TEXT, focus TEXT, actions TEXT, written_by VARCHAR(200),
      created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP, acknowledged_at DATETIME, INDEX idx_app_staff (staff_id))`;
    try { await sql`ALTER TABLE appraisal_survey_answers ADD COLUMN year_label VARCHAR(40) NULL`; } catch (_) { /* column already there */ }
    await sql`CREATE TABLE IF NOT EXISTS appraisal_goals (id VARCHAR(40) PRIMARY KEY, staff_id VARCHAR(191) NOT NULL, visit_id VARCHAR(40) NOT NULL, goal TEXT NOT NULL, due_date DATE NOT NULL,
      status VARCHAR(12) NOT NULL DEFAULT 'open', set_by VARCHAR(200), created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
      check_note TEXT, checked_by VARCHAR(200), checked_at DATETIME, INDEX idx_apg_staff (staff_id))`;
    ready = true;
  }
  const rnd = (n) => crypto.randomBytes(n).toString('hex');
  const closed = (res) => res.status(403).json({ error: "This add-on isn't included in your school's plan. Please contact SVM EdTech to add it.", planRestricted: true });
  const fail = (res, e, what) => { (log || console.error)(`appraisal ${what} error:`, e); return res.status(500).json({ error: 'Something went wrong on the server.' }); };
  const todayStr = () => (today ? today() : new Date().toISOString().slice(0, 10));
  const noImpersonation = (req, res) => {
    if (req.authUser && req.authUser.impersonatedBy) { res.status(403).json({ error: 'This cannot be done while using "Log in as" another person.' }); return false; }
    return true;
  };
  const settings = async () => {
    const rows = await sql`SELECT k, v FROM appraisal_settings`; const m = {};
    rows.forEach(r => { try { m[r.k] = JSON.parse(r.v); } catch (_) { m[r.k] = r.v; } });
    return normalizeSettings(m);
  };
  const ctx = async (req, res) => {
    if (!req.authUser) { res.status(401).json({ error: 'Please sign in.' }); return null; }
    if (!addonOn(ADDON.id)) { closed(res); return null; }
    await ensure();
    const role = req.authUser.role;
    const ov = (role === 'Student' || role === 'Parent') ? undefined : await getRoleOverride(role);
    if (ov && role !== 'Admin' && ov.staff_appraisal && ov.staff_appraisal.view === false) { res.status(403).json({ error: 'Your role does not have access to teacher profiles.' }); return null; }
    const me = (role === 'Student' || role === 'Parent') ? null : await getMyStaffRow(req.authUser.id);
    const all = !['Student', 'Parent'].includes(role) && canSeeAll(role, ov);
    /* a teacher's own "My Growth" is closed unless the school has switched it on (someone who records visits is a reviewer, not just a teacher) */
    const ownOff = !all && !['Student', 'Parent'].includes(role) && !canRecordVisit(role, ov) && !(await portalFlag('teacher', 'myGrowth'));
    return { role, ov, staffId: me ? String(me.id) : '', all, ownOff };
  };
  const growthOff = (c, res) => { if (c.ownOff) { res.status(403).json({ error: 'My Growth is not switched on for teachers yet. Please ask the Admin or Principal.', code: 'TEACHER_FEATURE_OFF' }); return true; } return false; };
  const visitRow = (r) => ({
    id: r.id, staffId: r.staff_id, observer: r.observer_name, observerRole: r.observer_role, date: String(r.visit_date).slice(0, 10), term: r.term,
    className: r.class_name, section: r.section, subject: r.subject, ratings: JSON.parse(r.ratings || '{}'), score: visitScore(JSON.parse(r.ratings || '{}')),
    strengths: r.strengths, improve: r.improve, voided: !!r.voided, voidReason: r.voided ? r.void_reason : '', reply: r.reply || '', replyAt: r.reply_at || null,
  });

  /* settings: everyone signed in may read the switches (the screen needs them); only a manager changes them */
  app.get('/api/appraisal/settings', async (req, res) => {
    try { const c = await ctx(req, res); if (!c) return; return res.json({ settings: await settings(), questions: QUESTIONS, rubric: RUBRIC, answerWords: ANSWER_WORDS, ratingWords: RATING_WORDS }); }
    catch (e) { return fail(res, e, 'settings'); }
  });
  app.put('/api/appraisal/settings', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!noImpersonation(req, res)) return;
      if (!canManage(c.role, c.ov)) return res.status(403).json({ error: 'Only the Admin or Principal can change these settings.' });
      const before = await settings();
      const next = normalizeSettings(Object.assign({}, before, req.body || {}, { weights: Object.assign({}, before.weights, (req.body || {}).weights || {}) }));
      for (const k of Object.keys(next)) await sql`INSERT INTO appraisal_settings (k, v) VALUES (${k}, ${JSON.stringify(next[k])}) ON DUPLICATE KEY UPDATE v = VALUES(v)`;
      if (JSON.stringify(before) !== JSON.stringify(next)) await auditNote(req.authUser.name, c.role, 'PUT', 'teacher-appraisal-settings', null, 'Appraisal settings changed', req.ip);
      return res.json({ settings: next });
    } catch (e) { return fail(res, e, 'settings save'); }
  });

  /* ---- class visits ---- */
  app.get('/api/appraisal/visits', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return; if (growthOff(c, res)) return;
      const staffId = String(req.query.staffId || '');
      if (!c.all && staffId && staffId !== c.staffId) return res.status(403).json({ error: 'You can see only your own class visits.' });
      const who = c.all ? staffId : c.staffId;
      if (!c.all && !who) return res.json({ visits: [] });
      const rows = who ? await sql`SELECT * FROM appraisal_visits WHERE staff_id = ${who} ORDER BY visit_date DESC, created_at DESC`
        : await sql`SELECT * FROM appraisal_visits ORDER BY visit_date DESC, created_at DESC LIMIT 500`;
      return res.json({ visits: rows.map(r => visitRow(r)) });
    } catch (e) { return fail(res, e, 'visits'); }
  });
  app.post('/api/appraisal/visits', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!noImpersonation(req, res)) return;
      if (!(await settings()).visits) return res.status(400).json({ error: 'Class visits are switched off.' });
      if (!canRecordVisit(c.role, c.ov)) return res.status(403).json({ error: 'You do not have permission to record class visits.' });
      const v = validateVisit(req.body, todayStr());
      if (v.error) return res.status(400).json({ error: v.error });
      if (v.ok.staffId === c.staffId) return res.status(403).json({ error: 'You cannot record a visit for yourself.' });
      const st = await sql`SELECT id FROM staff WHERE id = ${v.ok.staffId}`;
      if (!st.length) return res.status(400).json({ error: 'That teacher was not found.' });
      const dup = await sql`SELECT id FROM appraisal_visits WHERE staff_id = ${v.ok.staffId} AND observer_id = ${String(req.authUser.id)} AND visit_date = ${v.ok.date} AND subject = ${v.ok.subject} AND class_name = ${v.ok.className} AND voided = 0`;
      if (dup.length) return res.status(409).json({ error: 'You have already recorded this visit.' });
      const id = 'vis_' + rnd(8), term = (await settings()).term, o = v.ok;
      await sql`INSERT INTO appraisal_visits (id, staff_id, observer_id, observer_name, observer_role, visit_date, term, class_name, section, subject, ratings, strengths, improve)
        VALUES (${id}, ${o.staffId}, ${String(req.authUser.id)}, ${String(req.authUser.name || '').slice(0, 200)}, ${c.role}, ${o.date}, ${term}, ${o.className}, ${o.section}, ${o.subject}, ${JSON.stringify(o.ratings)}, ${o.strengths}, ${o.improve})`;
      if (o.goal) await sql`INSERT INTO appraisal_goals (id, staff_id, visit_id, goal, due_date, set_by) VALUES (${'goal_' + rnd(8)}, ${o.staffId}, ${id}, ${o.goal.text}, ${o.goal.due}, ${String(req.authUser.name || '').slice(0, 200)})`;
      await auditNote(req.authUser.name, c.role, 'POST', 'teacher-appraisal-visit', id, `Class visit recorded for staff ${o.staffId}`, req.ip);
      return res.json({ ok: true, id });
    } catch (e) { return fail(res, e, 'visit save'); }
  });
  app.post('/api/appraisal/visits/:id/void', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!noImpersonation(req, res)) return;
      if (!canManage(c.role, c.ov)) return res.status(403).json({ error: 'Only the Admin or Principal can cancel a visit form.' });
      const reason = clean(req.body && req.body.reason, MAX.text);
      if (reason.length < 8) return res.status(400).json({ error: 'Write why this form is being cancelled.' });
      const r = (await sql`SELECT id, voided FROM appraisal_visits WHERE id = ${req.params.id}`)[0];
      if (!r) return res.status(404).json({ error: 'Not found.' });
      if (r.voided) return res.status(409).json({ error: 'Already cancelled.' });
      await sql`UPDATE appraisal_visits SET voided = 1, void_reason = ${reason}, voided_by = ${String(req.authUser.name || '').slice(0, 200)}, voided_at = NOW() WHERE id = ${req.params.id}`;
      await auditNote(req.authUser.name, c.role, 'POST', 'teacher-appraisal-visit-void', req.params.id, reason, req.ip);
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'visit void'); }
  });
  app.post('/api/appraisal/visits/:id/reply', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return; if (growthOff(c, res)) return;
      if (!noImpersonation(req, res)) return;
      const r = (await sql`SELECT id, staff_id, reply FROM appraisal_visits WHERE id = ${req.params.id}`)[0];
      if (!r || !c.staffId || String(r.staff_id) !== c.staffId) return res.status(403).json({ error: 'You can reply only to a visit about you.' });
      if (r.reply) return res.status(409).json({ error: 'You have already replied to this visit.' });
      const text = clean(req.body && req.body.text, MAX.text);
      if (text.length < 3) return res.status(400).json({ error: 'Write your reply.' });
      await sql`UPDATE appraisal_visits SET reply = ${text}, reply_at = NOW() WHERE id = ${req.params.id}`;
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'visit reply'); }
  });


  /* ---- goals set at a class visit ---- */
  const goalRow = (r) => ({ id: r.id, staffId: r.staff_id, visitId: r.visit_id, goal: r.goal, due: String(r.due_date).slice(0, 10), status: r.status, setBy: r.set_by,
    note: r.check_note || '', checkedBy: r.checked_by || '', checkedAt: r.checked_at || null, createdAt: r.created_at });
  app.get('/api/appraisal/goals', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return; if (growthOff(c, res)) return;
      if (['Student', 'Parent'].includes(c.role)) return res.status(403).json({ error: 'Not available.' });
      const staffId = String(req.query.staffId || '');
      if (!c.all && staffId && staffId !== c.staffId) return res.status(403).json({ error: 'You can see only your own goals.' });
      const who = c.all ? staffId : c.staffId;
      if (!who) return res.json({ goals: [] });
      const rows = await sql`SELECT * FROM appraisal_goals WHERE staff_id = ${who} ORDER BY due_date DESC, created_at DESC`;
      const visits = (await sql`SELECT * FROM appraisal_visits WHERE staff_id = ${who}`).map(visitRow);
      return res.json({ goals: rows.map(goalRow), today: todayStr(), suggestion: weakestSkill(visits) });
    } catch (e) { return fail(res, e, 'goals'); }
  });
  app.post('/api/appraisal/goals/:id/check', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!noImpersonation(req, res)) return;
      if (!canRecordVisit(c.role, c.ov)) return res.status(403).json({ error: 'Only someone who records class visits can check a goal.' });
      const v = validateGoalCheck(req.body);
      if (v.error) return res.status(400).json({ error: v.error });
      const g = (await sql`SELECT id, staff_id, status FROM appraisal_goals WHERE id = ${req.params.id}`)[0];
      if (!g) return res.status(404).json({ error: 'Not found.' });
      if (String(g.staff_id) === c.staffId) return res.status(403).json({ error: 'You cannot check your own goal.' });
      if (g.status === 'met' || g.status === 'notmet') return res.status(409).json({ error: 'This goal has already been decided.' });
      await sql`UPDATE appraisal_goals SET status = ${v.ok.status}, check_note = ${v.ok.note}, checked_by = ${String(req.authUser.name || '').slice(0, 200)}, checked_at = NOW() WHERE id = ${req.params.id}`;
      await auditNote(req.authUser.name, c.role, 'POST', 'teacher-appraisal-goal-check', req.params.id, v.ok.status, req.ip);
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'goal check'); }
  });

  /* ---- observer check (managers only) ---- */
  app.get('/api/appraisal/calibration', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!MANAGERS.includes(c.role) && !c.all) return res.status(403).json({ error: 'Only the Admin or Principal can see this.' });
      const yr = appraisalYear(await settings(), todayStr());
      const rows = await sql`SELECT * FROM appraisal_visits WHERE visit_date >= ${yr.start}`;
      const list = rows.map(r => ({ observerId: r.observer_id, observerName: r.observer_name, staffId: r.staff_id, voided: !!r.voided, ratings: JSON.parse(r.ratings || '{}') }));
      return res.json(Object.assign({ year: yr }, calibrateObservers(list)));
    } catch (e) { return fail(res, e, 'calibration'); }
  });

  /* ---- student feedback ---- */
  // What this student (or parent) can rate now.
  app.get('/api/appraisal/survey/open', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!['Student', 'Parent'].includes(c.role)) return res.json({ open: false, items: [] });
      if (!(await portalFlag('parent', 'teacherFeedback'))) return res.json({ open: false, items: [] });
      const set = await settings();
      if (!set.survey || !set.surveyOpen) return res.json({ open: false, items: [] });
      const kids = await myStudents(req);
      const subjects = await kvGet('master-subjects', []);
      const staff = await sql`SELECT id, first_name, last_name FROM staff`;
      const nm = new Map(staff.map(s => [String(s.id), `${s.first_name || ''} ${s.last_name || ''}`.trim()]));
      const out = [];
      for (const k of kids) {
        const row = (await sql`SELECT class_name, section FROM students WHERE id = ${k.id}`)[0];
        if (!row || classNumber(row.class_name) < set.minClassNo) continue;
        for (const t of teachersOfStudent(subjects, row.class_name, row.section)) {
          const done = await sql`SELECT 1 AS x FROM appraisal_survey_done WHERE term = ${set.term} AND student_id = ${String(k.id)} AND teacher_id = ${t.teacherId} AND subject = ${t.subject}`;
          out.push({ studentId: String(k.id), studentName: k.name, teacherId: t.teacherId, teacherName: nm.get(t.teacherId) || 'Teacher', subject: t.subject, answered: done.length > 0 });
        }
      }
      return res.json({ open: true, term: set.term, items: out, questions: QUESTIONS, answerWords: ANSWER_WORDS });
    } catch (e) { return fail(res, e, 'survey open'); }
  });
  app.post('/api/appraisal/survey/submit', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!['Student', 'Parent'].includes(c.role)) return res.status(403).json({ error: 'Only a student or parent login can give feedback.' });
      if (!(await portalFlag('parent', 'teacherFeedback'))) return res.status(403).json({ error: 'Feedback is not switched on for the parent portal.' });
      if (!noImpersonation(req, res)) return;     // an Admin using "Log in as" must never answer for a child
      const set = await settings();
      if (!set.survey || !set.surveyOpen) return res.status(400).json({ error: 'Feedback is not open now.' });
      const b = req.body || {};
      const answers = validateSurveyAnswers(b.answers);
      if (!answers) return res.status(400).json({ error: 'Please answer every question.' });
      const kids = await myStudents(req);
      const kid = kids.find(k => String(k.id) === String(b.studentId));
      if (!kid) return res.status(403).json({ error: 'This child is not linked to your login.' });
      const row = (await sql`SELECT class_name, section FROM students WHERE id = ${kid.id}`)[0];
      if (!row || classNumber(row.class_name) < set.minClassNo) return res.status(403).json({ error: 'Feedback is not open for this class.' });
      const okT = teachersOfStudent(await kvGet('master-subjects', []), row.class_name, row.section).some(t => t.teacherId === String(b.teacherId) && t.subject === String(b.subject));
      if (!okT) return res.status(400).json({ error: 'That teacher does not teach this child.' });
      try {
        await sql`INSERT INTO appraisal_survey_done (term, student_id, teacher_id, subject, day) VALUES (${set.term}, ${String(kid.id)}, ${String(b.teacherId)}, ${String(b.subject)}, ${todayStr()})`;
      } catch (e) {
        if (e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062 || /Duplicate entry/i.test(String(e.message || '')))) return res.status(409).json({ error: 'Feedback for this teacher has already been given.' });
        throw e;
      }
      // the answer row carries NO student, NO time and NO class - it cannot be matched back to the "done" row above
      await sql`INSERT INTO appraisal_survey_answers (id, term, teacher_id, subject, answers, year_label) VALUES (${'sa_' + rnd(8)}, ${set.term}, ${String(b.teacherId)}, ${String(b.subject)}, ${answers.join('')}, ${appraisalYear(set, todayStr()).label})`;
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'survey submit'); }
  });
  const surveyFor = async (teacherId, label, set) => {
    // rows saved before the year label existed (NULL) count as the current year
    const rows = await sql`SELECT answers FROM appraisal_survey_answers WHERE teacher_id = ${teacherId} AND (year_label = ${label} OR year_label IS NULL)`;
    return aggregateSurvey(rows.map(r => ({ answers: String(r.answers).split('') })), set.minResponses);
  };

  /* ---- training and growth plan ---- */
  app.post('/api/appraisal/training', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!noImpersonation(req, res)) return;
      if (!canManage(c.role, c.ov)) return res.status(403).json({ error: 'Only the Admin or Principal can record training.' });
      const v = validateTraining(req.body, todayStr());
      if (v.error) return res.status(400).json({ error: v.error });
      const id = 'trn_' + rnd(8);
      await sql`INSERT INTO appraisal_training (id, staff_id, title, hours, attended_on, entered_by) VALUES (${id}, ${v.ok.staffId}, ${v.ok.title}, ${v.ok.hours}, ${v.ok.date}, ${String(req.authUser.name || '').slice(0, 200)})`;
      await auditNote(req.authUser.name, c.role, 'POST', 'teacher-appraisal-training', id, `${v.ok.hours} h: ${v.ok.title}`, req.ip);
      return res.json({ ok: true, id });
    } catch (e) { return fail(res, e, 'training save'); }
  });
  app.post('/api/appraisal/training/:id/void', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!noImpersonation(req, res)) return;
      if (!canManage(c.role, c.ov)) return res.status(403).json({ error: 'Only the Admin or Principal can cancel a training entry.' });
      await sql`UPDATE appraisal_training SET voided = 1 WHERE id = ${req.params.id}`;
      await auditNote(req.authUser.name, c.role, 'POST', 'teacher-appraisal-training-void', req.params.id, 'Training entry cancelled', req.ip);
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'training void'); }
  });
  app.post('/api/appraisal/plans', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return;
      if (!noImpersonation(req, res)) return;
      if (!canManage(c.role, c.ov)) return res.status(403).json({ error: 'Only the Admin or Principal can write a growth plan.' });
      const v = validatePlan(req.body);
      if (v.error) return res.status(400).json({ error: v.error });
      const id = 'pln_' + rnd(8), o = v.ok;
      await sql`INSERT INTO appraisal_plans (id, staff_id, year_label, strengths, focus, actions, written_by) VALUES (${id}, ${o.staffId}, ${o.year}, ${o.strengths}, ${o.focus}, ${o.actions}, ${String(req.authUser.name || '').slice(0, 200)})`;
      await auditNote(req.authUser.name, c.role, 'POST', 'teacher-appraisal-plan', id, `Growth plan for staff ${o.staffId}`, req.ip);
      return res.json({ ok: true, id });
    } catch (e) { return fail(res, e, 'plan save'); }
  });
  app.post('/api/appraisal/plans/:id/acknowledge', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return; if (growthOff(c, res)) return;
      if (!noImpersonation(req, res)) return;
      const r = (await sql`SELECT staff_id, acknowledged_at FROM appraisal_plans WHERE id = ${req.params.id}`)[0];
      if (!r || !c.staffId || String(r.staff_id) !== c.staffId) return res.status(403).json({ error: 'This plan is not yours to acknowledge.' });
      if (r.acknowledged_at) return res.json({ ok: true });
      await sql`UPDATE appraisal_plans SET acknowledged_at = NOW() WHERE id = ${req.params.id}`;
      return res.json({ ok: true });
    } catch (e) { return fail(res, e, 'plan ack'); }
  });

  /* ---- one summary the screen turns into profiles. A teacher gets only their own row; managers get everyone. ---- */
  app.get('/api/appraisal/summary', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return; if (growthOff(c, res)) return;
      if (['Student', 'Parent'].includes(c.role)) return res.status(403).json({ error: 'Not available.' });
      const set = await settings();
      const wanted = c.all ? null : (c.staffId ? [c.staffId] : []);
      if (wanted && !wanted.length) return res.json({ settings: set, people: {}, ranking: false });
      const yr = appraisalYear(set, todayStr());
      const staff = await sql`SELECT id FROM staff`;
      const ids = (wanted || staff.map(s => String(s.id)));
      const people = {};
      let hw = null;   // homework follow-up, only when the school switched the part on and the homework marking tables exist
      if (set.discipline) {
        try {
          const items = await sql`SELECT id, staff_id, due_date FROM homework_items WHERE due_date >= ${yr.start}`;
          const marks = await sql`SELECT homework_id, MIN(marked_at) AS m FROM homework_marks GROUP BY homework_id`;
          const first = new Map(marks.map(m => [String(m.homework_id), m.m ? new Date(m.m).toISOString().slice(0, 10) : null]));
          hw = { items, first };
        } catch (_) { hw = null; }
      }
      for (const id of ids) {
        const visits = (await sql`SELECT * FROM appraisal_visits WHERE staff_id = ${id} AND visit_date >= ${yr.start}`).map(r => ({ observerId: r.observer_id, voided: !!r.voided, ratings: JSON.parse(r.ratings || '{}') }));
        const training = await sql`SELECT hours FROM appraisal_training WHERE staff_id = ${id} AND voided = 0 AND attended_on >= ${yr.start}`;
        const plan = (await sql`SELECT id, year_label, strengths, focus, actions, written_by, created_at, acknowledged_at FROM appraisal_plans WHERE staff_id = ${id} ORDER BY created_at DESC LIMIT 1`)[0] || null;
        people[id] = {
          visits: set.visits ? aggregateVisits(visits) : null,
          survey: set.survey ? await surveyFor(id, yr.label, set) : null,
          trainingHours: training.reduce((a, r) => a + Number(r.hours || 0), 0),
          discipline: hw ? homeworkFollowUp(hw.items.filter(i => String(i.staff_id) === id).map(i => ({ id: String(i.id), due: String(i.due_date).slice(0, 10) })), hw.first, todayStr()) : null,
          plan: plan ? { id: plan.id, year: plan.year_label, strengths: plan.strengths, focus: plan.focus, actions: plan.actions, by: plan.written_by, at: plan.created_at, acknowledgedAt: plan.acknowledged_at || null } : null,
        };
      }
      return res.json({ settings: set, year: yr, people, ranking: set.ranking && canSeeRanking(c.role) });
    } catch (e) { return fail(res, e, 'summary'); }
  });
  app.get('/api/appraisal/training', async (req, res) => {
    try {
      const c = await ctx(req, res); if (!c) return; if (growthOff(c, res)) return;
      const staffId = c.all ? String(req.query.staffId || '') : c.staffId;
      if (!c.all && req.query.staffId && String(req.query.staffId) !== c.staffId) return res.status(403).json({ error: 'You can see only your own training.' });
      if (!staffId) return res.json({ training: [] });
      const rows = await sql`SELECT id, title, hours, attended_on, entered_by FROM appraisal_training WHERE staff_id = ${staffId} AND voided = 0 ORDER BY attended_on DESC`;
      return res.json({ training: rows.map(r => ({ id: r.id, title: r.title, hours: Number(r.hours), date: String(r.attended_on).slice(0, 10), by: r.entered_by })) });
    } catch (e) { return fail(res, e, 'training list'); }
  });
}
