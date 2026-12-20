import { test } from "node:test";
import assert from "node:assert/strict";
import { incomeToBand, mapRows, parseCsv, tableFromHtml } from "../lib/student-import";

const csv = `Roll No,Student Name,Email ID,Programme,Department,Year of Study,Percentage,Community,Sex,Family Income,PWD,Minority,Consent
21CS001,"Anitha, R",ANITHA@x.test,B.E,CSE,III,82%,BC,F,"1,80,000",no,no,yes
21CS002,Karthik S,karthik@x.test,B.E,CSE,3rd Year,58,OC,Male,9 lakh,No,No,
bad,Nobody,nobody@x.test,B.E,CSE,3,50,,,,,,
21CS003,No Email,not-an-email,B.E,CSE,3,50,,,,,,
`;

test("parseCsv handles quotes, commas inside quotes and CRLF", () => {
  const rows = parseCsv('a,b\r\n"x, y","he said ""hi"""\r\n');
  assert.deepEqual(rows, [["a", "b"], ["x, y", 'he said "hi"']]);
});

test("mapRows maps synonym headers and normalises values", () => {
  const r = mapRows(parseCsv(csv));
  assert.equal(r.rows.length, 2);
  const [a, b] = r.rows;
  assert.deepEqual([a.rollNo, a.name, a.email, a.year, a.marks, a.gender, a.incomeBand, a.emailConsent], ["21CS001", "Anitha, R", "anitha@x.test", 3, 82, "Female", "1to2.5", true]);
  assert.deepEqual([b.year, b.incomeBand, b.emailConsent], [3, "gt8", false]);
  assert.equal(r.errors.length, 2);
  assert.match(r.errors.map((e) => e.message).join("|"), /Invalid roll number/);
  assert.match(r.errors.map((e) => e.message).join("|"), /invalid email/);
});

test("consent is not touched when the file has no consent column", () => {
  const r = mapRows(parseCsv("roll no,name,email,course,branch,year\n21CS001,Ann,a@x.test,B.E,CSE,2\n"));
  assert.equal(r.rows.length, 1);
  assert.ok(!("emailConsent" in r.rows[0]));
});

test("missing required columns are reported", () => {
  const r = mapRows(parseCsv("roll no,name\n21CS001,Ann\n"));
  assert.equal(r.rows.length, 0);
  assert.ok(r.errors.some((e) => /email/.test(e.message)));
});

test("incomeToBand", () => {
  assert.equal(incomeToBand("50000"), "lt1");
  assert.equal(incomeToBand("2.5 lakh"), "1to2.5");
  assert.equal(incomeToBand("Rs. 4,50,000"), "2.5to5");
  assert.equal(incomeToBand("8"), "5to8");
  assert.equal(incomeToBand("gt8"), "gt8");
  assert.equal(incomeToBand("lots"), null);
});

test("tableFromHtml reads a Word table", () => {
  const html = "<p>x</p><table><tr><td><p>Roll No</p></td><td>Name</td></tr><tr><td>21CS001</td><td>A &amp; B</td></tr></table>";
  assert.deepEqual(tableFromHtml(html), [["Roll No", "Name"], ["21CS001", "A & B"]]);
});
