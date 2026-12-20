import { test } from "node:test";
import assert from "node:assert/strict";
import { failedRules, isEligible, type Rule, type StudentProfile } from "../lib/matching";

const stu: StudentProfile = {
  rollNo: "21CS001", course: "B.E", branch: "CSE", year: 3, marks: 80, category: "BC", gender: "Female",
  state: "Tamil Nadu", incomeBand: "1to2.5", disability: false, minority: false,
};
const open: Rule = { minMarks: null, maxIncome: null, categories: [], courses: [], years: [], states: [], gender: null, minorityOnly: false, disabilityOnly: false };

test("open rule matches anyone", () => assert.ok(isEligible(stu, open)));
test("marks threshold", () => {
  assert.ok(isEligible(stu, { ...open, minMarks: 80 }));
  assert.deepEqual(failedRules(stu, { ...open, minMarks: 81 }), ["marks"]);
});
test("income uses the band's upper bound", () => {
  assert.ok(isEligible(stu, { ...open, maxIncome: 250000 }));
  assert.deepEqual(failedRules(stu, { ...open, maxIncome: 200000 }), ["income"]);
});
test("unknown data fails a rule that needs it", () => {
  assert.deepEqual(failedRules({ ...stu, marks: null }, { ...open, minMarks: 50 }), ["marks"]);
  assert.deepEqual(failedRules({ ...stu, incomeBand: null }, { ...open, maxIncome: 999999 }), ["income"]);
});
test("list rules are case-insensitive", () => {
  assert.ok(isEligible(stu, { ...open, categories: ["bc", "mbc"], states: ["tamil nadu"], courses: ["b.e"] }));
  assert.deepEqual(failedRules(stu, { ...open, categories: ["SC"] }), ["category"]);
});
test("year, gender, minority", () => {
  assert.deepEqual(failedRules(stu, { ...open, years: [1, 2] }), ["year"]);
  assert.deepEqual(failedRules(stu, { ...open, gender: "Male" }), ["gender"]);
  assert.deepEqual(failedRules(stu, { ...open, minorityOnly: true }), ["minority"]);
});
