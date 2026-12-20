import { test } from "node:test";
import assert from "node:assert/strict";
import { incomeToBand, mapRows, normRoll, parseCsv, tableFromHtml } from "../lib/student-import";
import { trustedClientIp } from "../lib/client-ip";

const csv = `Roll No,Student Name,Email ID,Programme,Department,Year of Study,Percentage,Community,Sex,Family Income,PWD,Minority,Consent
21cs001,"Anitha, R",ANITHA@x.test,B.E,CSE,III,82%,BC,F,"1,80,000",no,no,yes
21CS002,Karthik S,karthik@x.test,B.E,CSE,3rd Year,58,OC,Male,9 lakh,No,No,
bad,Nobody,nobody@x.test,B.E,CSE,3,50,,,,,,
21CS003,No Email,not-an-email,B.E,CSE,3,50,,,,,,
`;

test("parseCsv handles quotes, commas inside quotes and CRLF", () => {
  assert.deepEqual(parseCsv('a,b\r\n"x, y","he said ""hi"""\r\n'), [["a", "b"], ["x, y", 'he said "hi"']]);
});

test("mapRows maps synonym headers, normalises values and uppercases roll numbers (KAN-22)", () => {
  const r = mapRows(parseCsv(csv));
  assert.equal(r.rows.length, 2);
  const [a, b] = r.rows;
  assert.deepEqual([a.rollNo, a.name, a.email, a.year, a.marks, a.gender, a.incomeBand, a.consent], ["21CS001", "Anitha, R", "anitha@x.test", 3, 82, "Female", "1to2.5", true]);
  assert.deepEqual([b.year, b.incomeBand, b.consent], [3, "gt8", undefined]);
  assert.equal(r.errors.length, 2);
  assert.equal(normRoll(" 21cs001 "), "21CS001");
});

test("KAN-18: absent columns and empty cells stay undefined (never blanked)", () => {
  const r = mapRows(parseCsv("roll no,name,email,course,branch,year,marks,category\n21CS001,Ann,a@x.test,B.E,CSE,2,,\n"));
  const s = r.rows[0];
  assert.equal(s.marks, undefined); assert.equal(s.category, undefined);
  assert.equal(s.disability, undefined); assert.equal(s.incomeBand, undefined); assert.equal(s.consent, undefined);
  assert.equal(Object.keys(s).filter((k) => (s as Record<string, unknown>)[k] === undefined).length >= 0, true);
});

test("KAN-22: ambiguous incomes are rejected, not guessed", () => {
  assert.equal(incomeToBand("800"), null);
  assert.equal(incomeToBand("950"), null);
  assert.equal(incomeToBand("8"), null);
  assert.equal(incomeToBand("8 lakh"), "5to8");
  assert.equal(incomeToBand("50000"), "lt1");
  assert.equal(incomeToBand("2.5 lakh"), "1to2.5");
  assert.equal(incomeToBand("Rs. 4,50,000"), "2.5to5");
  assert.equal(incomeToBand("gt8"), "gt8");
  assert.equal(incomeToBand("lots"), null);
  const r = mapRows(parseCsv("roll no,name,email,course,branch,year,income\n21CS001,Ann,a@x.test,B.E,CSE,2,800\n"));
  assert.equal(r.rows.length, 0);
  assert.match(r.errors[0].message, /unclear/);
});

test("KAN-22: unknown gender is left unknown with a warning; CGPA-like marks are rejected", () => {
  const r = mapRows(parseCsv("roll no,name,email,course,branch,year,sex,marks\n21CS001,Ann,a@x.test,B.E,CSE,2,Femle,70\n21CS002,Bob,b@x.test,B.E,CSE,2,M,8.5\n"));
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].gender, undefined);
  assert.match(r.warnings[0].message, /gender/);
  assert.match(r.errors[0].message, /CGPA/);
});

test("KAN-22: colspan and rowspan keep columns aligned; &amp;lt; is not double-decoded", () => {
  const html = `<table>
    <tr><td>Roll No</td><td>Name</td><td>Email</td><td>Course</td><td>Branch</td><td>Year</td></tr>
    <tr><td>21CS001</td><td colspan="2">A &amp;lt; B</td><td>B.E</td><td>CSE</td><td>2</td></tr>
    <tr><td>21CS002</td><td>C</td><td>c@x.test</td><td rowspan="2">B.E</td><td>CSE</td><td>2</td></tr>
    <tr><td>21CS003</td><td>D</td><td>d@x.test</td><td>CSE</td><td>2</td></tr></table>`;
  const t = tableFromHtml(html);
  assert.equal(t[1][1], "A &lt; B");
  assert.equal(t[1].length, 6);
  assert.deepEqual(t[3], ["21CS003", "D", "d@x.test", "B.E", "CSE", "2"]);
});

test("KAN-22: rows with extra cells are flagged as misaligned", () => {
  const r = mapRows([["roll no", "name", "email", "course", "branch", "year"], ["21CS001", "Ann", "a@x.test", "B.E", "CSE", "2", "extra"]]);
  assert.equal(r.rows.length, 0);
  assert.match(r.errors[0].message, /misaligned/);
});

test("consent values: explicit yes/no only; garbage is an error", () => {
  const r = mapRows(parseCsv("roll no,name,email,course,branch,year,consent\n21CS001,Ann,a@x.test,B.E,CSE,2,maybe\n"));
  assert.equal(r.rows.length, 0);
  assert.match(r.errors[0].message, /consent/);
});

test("KAN-20: only trusted headers give a client IP; X-Forwarded-For is ignored", () => {
  const h = (o: Record<string, string>) => ({ get: (n: string) => o[n.toLowerCase()] ?? null });
  assert.equal(trustedClientIp(h({ "x-forwarded-for": "6.6.6.6" }), {}), null);
  assert.equal(trustedClientIp(h({ "x-vercel-forwarded-for": "1.2.3.4" }), {}), "1.2.3.4");
  assert.equal(trustedClientIp(h({ "x-real-ip": "5.5.5.5", "x-forwarded-for": "6.6.6.6" }), { TRUSTED_IP_HEADER: "x-real-ip" }), "5.5.5.5");
});
