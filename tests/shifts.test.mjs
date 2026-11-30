// Double-shift schools: one building, a morning and an afternoon batch.   Run:  node tests/shifts.test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test, done } from './helpers.mjs';
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = f => fs.readFileSync(path.join(root, f), 'utf8');
const server = rd('server.js'), br = rd('branches.js'), ui = rd('public/modules/33-branches.js');
const grab = (a, b) => { const i = server.indexOf(a); assert.ok(i > -1, a); const j = server.indexOf(b, i); assert.ok(j > i, b); return server.slice(i, j); };
const brSrc = fs.readFileSync(path.join(root, 'branches.js'), 'utf8');
const pure = brSrc.slice(brSrc.indexOf('export const validHM'), brSrc.indexOf('const userCache')).replace(/export /g, '');
const { isShiftMode, currentShiftId, validHM } = new Function(pure + '; return { isShiftMode, currentShiftId, validHM };')();
const parseSrc = brSrc.slice(brSrc.indexOf('export function parseShiftSetting'), brSrc.indexOf('export async function applyShiftSettingFromEnv')).replace(/export /g, '');
const { parseShiftSetting } = new Function('validHM', parseSrc + '; return { parseShiftSetting };')(validHM);
const watch = new Function(grab('const hmToMin', 'async function attendanceWatchTick') + '; return { attendanceWatchTimes, attendanceWatchStage };')();
const M = { id: 'main', kind: 'shift', startTime: '08:00', endTime: '12:30' }, A = { id: 'a', kind: 'shift', startTime: '12:45', endTime: '17:15' };
const cfg = { nudge: '09:15', escalate: '09:45', summary: '10:00' };

test('shift mode needs two or more branches and every one of them a shift; a campus school is unchanged', () => {
  assert.equal(isShiftMode([M, A]), true); assert.equal(isShiftMode([M]), false);
  assert.equal(isShiftMode([M, { id: 'n', kind: 'campus' }]), false); assert.equal(isShiftMode([]), false);
});
test('the shift running now is chosen by the clock; between shifts and before school it is the nearest one', () => {
  const g = t => currentShiftId([A, M], t);
  assert.equal(g('08:00'), 'main'); assert.equal(g('12:29'), 'main'); assert.equal(g('12:30'), 'main');
  assert.equal(g('12:45'), 'a'); assert.equal(g('16:00'), 'a'); assert.equal(g('05:00'), 'main'); assert.equal(g('21:00'), 'a');
  assert.equal(currentShiftId([{ id: 'x', kind: 'shift' }, { id: 'y', kind: 'shift' }], '10:00'), 'x');
});
test('times are validated as HH:MM', () => {
  assert.equal(validHM('08:05'), '08:05'); assert.equal(validHM('8:05'), ''); assert.equal(validHM('24:00'), ''); assert.equal(validHM(null), '');
});
test('attendance reminders follow each shift: the same gaps after its own start, stopping when it ends', () => {
  assert.deepEqual(watch.attendanceWatchTimes(cfg, null), { nudge: '09:15', escalate: '09:45', summary: '10:00', cutoff: '13:00' });
  assert.deepEqual(watch.attendanceWatchTimes(cfg, M), { nudge: '08:15', escalate: '08:45', summary: '09:00', cutoff: '12:30' });
  const a = watch.attendanceWatchTimes(cfg, A);
  assert.deepEqual(a, { nudge: '13:00', escalate: '13:30', summary: '13:45', cutoff: '17:15' });
  // afternoon classes are never reported "unmarked" during the morning, and the afternoon nudge is not cut off at 1 pm
  assert.equal(watch.attendanceWatchStage('09:50', a, a.cutoff), null);
  assert.equal(watch.attendanceWatchStage('13:10', a, a.cutoff), 'nudge'); assert.equal(watch.attendanceWatchStage('17:15', a, a.cutoff), null);
  assert.equal(watch.attendanceWatchStage('13:10', cfg, undefined), null); // an ordinary school still stops at 1 pm
});
test('the watch checks each shift separately: its own students, its own alerts and a shift name in the message', () => {
  const t = grab('async function attendanceWatchTick', 'setInterval(attendanceWatchTick');
  assert.ok(t.includes('isShiftMode(branches)') && t.includes('(s.branch_id || mainId) === sh.id') && t.includes("ek('att_nudge')") && t.includes("ek('att_escalate')") && t.includes("ek('att_summary')") && t.includes('${tag}'));
  assert.ok(!/INSERT INTO attendance_records|UPDATE attendance_records/.test(t));
});
test('a teacher with no shift can work in either shift; a login given a shift stays locked to it; nobody but the Admin sets this up', () => {
  assert.ok(br.includes('out.switchable = true') && br.includes('currentShiftId(branches, nowHM(ctx.schoolTz))'));
  assert.ok(/info\.branchId && ids\.has\(info\.branchId\)\) \{\s*out\.locked = true; out\.branchId = info\.branchId;/.test(br));
  assert.ok(br.includes("scope.switchable && want === 'all'"));
  const route = br.slice(br.indexOf("app.post('/api/branches/setup-shifts'"), br.indexOf('// Move students (with everything'));
  assert.ok(route.includes('groupAdmin(req, res)') && route.includes('list.length >= 2') && route.includes("kind = 'shift'") && route.includes("'br-afternoon'"));
  assert.ok(!/DELETE|DROP|TRUNCATE/.test(route));
});
test('both shifts share the school rooms; exam hall tickets still follow their students', () => {
  assert.ok(br.includes("(scope.shiftMode && resource === 'rooms')"));
  assert.ok(br.includes("'exam-hall-tickets': { table: 'exam_hall_tickets', studentKey: 'studentId' }"));
});
test('the screens say Shift, show timings, print the school name, and offer one-click setup', () => {
  assert.ok(ui.includes('function W(t)') && ui.includes('brSetupShifts') && ui.includes('Set up two shifts') && ui.includes('B.switchable'));
  assert.ok(ui.includes("B.shiftMode || B.all || !B.branchId")); // receipts keep the school's own name
  assert.ok(ui.includes('Both shifts') && ui.includes('Either shift'));
});
test('the Launch Wizard setting SCHOOL_SHIFTS: two shifts only from a valid line; single or nothing changes nothing; it never repeats', () => {
  assert.deepEqual(parseShiftSetting('double:08:00-12:30,12:45-17:15'), { ms: '08:00', me: '12:30', as: '12:45', ae: '17:15' });
  assert.deepEqual(parseShiftSetting(' Double '), { ms: '08:00', me: '12:30', as: '12:45', ae: '17:15' });
  assert.equal(parseShiftSetting('single'), null); assert.equal(parseShiftSetting(''), null); assert.equal(parseShiftSetting(undefined), null);
  assert.equal(parseShiftSetting('double:12:30-08:00,12:45-17:15'), null); // morning ends before it starts
  assert.equal(parseShiftSetting('double:08:00-12:30,12:00-17:15'), null); // afternoon starts before the morning ends
  assert.equal(parseShiftSetting('double:8:00-12:30,12:45-17:15'), null);
  const fn = brSrc.slice(brSrc.indexOf('export async function applyShiftSettingFromEnv'), brSrc.indexOf('// ---- Routes ----'));
  assert.ok(fn.includes('list.length !== 1 || list[0].kind === \'shift\'') && !/DELETE|DROP|TRUNCATE/.test(fn));
  assert.ok(server.includes('applyShiftSettingFromEnv(process.env.SCHOOL_SHIFTS)'));
});
done();
