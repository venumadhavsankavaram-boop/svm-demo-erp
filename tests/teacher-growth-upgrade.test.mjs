// Growth upgrade: visit goals, observer check, homework follow-up part.   Run:  node tests/teacher-growth-upgrade.test.mjs
import assert from 'node:assert/strict';
import { test, done } from './helpers.mjs';
import * as A from '../addons/teacher-appraisal.js';
globalThis.window = {};
await import('../public/modules/93-teacher-appraisal-calc.js');
const C = window.AppraisalCalc;

test('goal: optional, but when given it needs words and a date within 6 months of the visit', () => {
  assert.equal(A.validateGoal(undefined, '2026-12-01').ok, null);
  assert.equal(A.validateGoal({ text: '', due: '' }, '2026-12-01').ok, null);
  assert.ok(A.validateGoal({ text: 'abc', due: '2026-12-20' }, '2026-12-01').error);
  assert.ok(A.validateGoal({ text: 'Ask different children', due: '30-12-2026' }, '2026-12-01').error);
  assert.ok(A.validateGoal({ text: 'Ask different children', due: '2026-11-30' }, '2026-12-01').error, 'before the visit');
  assert.ok(A.validateGoal({ text: 'Ask different children', due: '2027-06-30' }, '2026-12-01').error, 'beyond 180 days');
  assert.deepEqual(A.validateGoal({ text: ' Ask different children ', due: '2027-01-15' }, '2026-12-01').ok, { text: 'Ask different children', due: '2027-01-15' });
});
test('goal check: only met, progress or not met, with a note', () => {
  assert.ok(A.validateGoalCheck({ status: 'open', note: 'xx yy' }).error); assert.ok(A.validateGoalCheck({ status: 'met', note: '' }).error);
  assert.equal(A.validateGoalCheck({ status: 'met', note: 'Seen in class' }).ok.status, 'met');
});
const rt = (v, o = {}) => Object.assign({ planning: v, explain: v, engage: v, manage: v, notebooks: v, aids: v }, o);
test('suggested help follows the weakest area, and only when it is below Good', () => {
  const w = A.weakestSkill([{ ratings: rt(3, { notebooks: 2 }) }, { ratings: rt(3, { notebooks: 1 }) }]);
  assert.equal(w.key, 'notebooks'); assert.equal(w.avg, 1.5); assert.ok(w.hint.length > 10);
  assert.equal(A.weakestSkill([{ ratings: rt(3) }, { ratings: rt(4) }]), null);
  assert.equal(A.weakestSkill([{ ratings: rt(1), voided: true }]), null, 'cancelled forms never count');
  assert.equal(A.weakestSkill([]), null);
});
const V = (obs, staff, v) => ({ observerId: obs, observerName: obs, staffId: staff, voided: false, ratings: rt(v) });
test('observer check: higher or lower than others on the SAME teachers', () => {
  const r = A.calibrateObservers([V('p', 't1', 4), V('p', 't2', 4), V('h', 't1', 3), V('h', 't2', 3)]);
  assert.equal(r.observers.find(o => o.observerId === 'p').vsOthers, 1); assert.ok(r.observers.find(o => o.observerId === 'p').flags.some(f => f.key === 'generous'));
  assert.ok(r.observers.find(o => o.observerId === 'h').flags.some(f => f.key === 'strict'));
  assert.equal(r.enough, true);
});
test('observer check: similar observers are in line; one observer alone is not compared; cancelled forms are ignored', () => {
  const same = A.calibrateObservers([V('p', 't1', 3), V('p', 't2', 4), V('h', 't1', 3), V('h', 't2', 4)]);
  assert.ok(same.observers.every(o => !o.flags.some(f => f.key === 'generous' || f.key === 'strict')));
  const one = A.calibrateObservers([V('p', 't1', 3), V('p', 't2', 4)]); assert.equal(one.enough, false); assert.equal(one.observers[0].vsOthers, null);
  const ign = A.calibrateObservers([Object.assign(V('p', 't1', 4), { voided: true })]); assert.equal(ign.observers.length, 0);
});
test('observer check: an observer who gives the same rating to every item is flagged after 4 forms', () => {
  const flat = [V('p', 't1', 3), V('p', 't2', 3), V('p', 't3', 3), V('p', 't4', 3)];
  assert.ok(A.calibrateObservers(flat).observers[0].flags.some(f => f.key === 'flat'));
  assert.ok(!A.calibrateObservers(flat.slice(0, 3)).observers[0].flags.some(f => f.key === 'flat'), 'too few forms to say');
});
test('homework follow-up: due + 3 days must have passed; marked within 3 days counts; under 5 is too few', () => {
  const items = ['2026-11-01', '2026-11-02', '2026-11-03', '2026-11-04', '2026-11-05', '2026-12-09'].map((due, i) => ({ id: 'h' + i, due }));
  const first = new Map([['h0', '2026-11-04'], ['h1', '2026-11-06'], ['h2', '2026-11-03'], ['h3', '2026-11-10']]);
  const r = A.homeworkFollowUp(items, first, '2026-12-10');
  assert.equal(r.items, 5); assert.equal(r.followed, 2); assert.equal(r.pct, 40); assert.equal(r.low, false);
  const few = A.homeworkFollowUp(items.slice(0, 3), first, '2026-12-10'); assert.equal(few.low, true);
  assert.equal(A.homeworkFollowUp([], new Map(), '2026-12-10').pct, null);
});
test('score: the homework part is OFF unless switched on, and a part with too little data is left out', () => {
  const parts = { results: { score: 80 }, visits: { score: 60 }, survey: { score: null }, record: { score: 70 }, discipline: { score: 40 } };
  const w = { results: 35, visits: 25, survey: 20, record: 20, discipline: 10 };
  const off = C.composite(parts, w, { discipline: false });
  assert.ok(!off.used.some(u => u.key === 'discipline'));
  const on = C.composite(parts, w, { discipline: true });
  assert.ok(on.used.some(u => u.key === 'discipline')); assert.ok(on.score < off.score, 'a low homework score lowers the total when counted');
  const none = C.composite(Object.assign({}, parts, { discipline: C.disciplinePart({ items: 2, followed: 2, pct: 100, low: true }) }), w, { discipline: true });
  assert.ok(!none.used.some(u => u.key === 'discipline'), 'fewer than 5 homework: not counted');
  assert.equal(C.disciplinePart({ items: 8, followed: 6, pct: 75, low: false }).score, 75);
  assert.equal(C.disciplinePart(null).score, null);
  assert.equal(on.of, 5, 'four measured parts and one not yet measured (feedback)');
});
done('Growth upgrade');
