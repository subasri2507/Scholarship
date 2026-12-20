import { requireUser } from "@/lib/auth";
import { Page } from "@/app/ui";
import ImportForm from "./form";

export const maxDuration = 60;

export default async function ImportPage() {
  await requireUser(["admin"]);
  return (
    <Page title="Import students">
      <div className="card space-y-2 text-sm">
        <p>Upload a CSV, or a Word file whose first table is the student list. The first row must be the column headings. Existing roll numbers are updated only for the columns in your file (empty cells keep the stored value); students who opted out stay opted out. Use Preview first.</p>
        <table className="tbl"><thead><tr><th>Column</th><th>Needed</th><th>Accepted headings (examples)</th></tr></thead><tbody>
          <tr><td>Roll number</td><td>Yes</td><td>Roll No, Register No</td></tr>
          <tr><td>Name, Email</td><td>Yes</td><td>Name, Student Name · Email, Email ID</td></tr>
          <tr><td>Course, Branch, Year</td><td>Yes</td><td>Course/Programme · Branch/Department · Year (3, III, 3rd year)</td></tr>
          <tr><td>Marks</td><td>For marks rules</td><td>Marks, Percentage (0 to 100)</td></tr>
          <tr><td>Family income</td><td>For income rules</td><td>Income per year: 180000 or "1.8 lakh" (small bare numbers are rejected as unclear)</td></tr>
          <tr><td>Category, Gender, State</td><td>For those rules</td><td>Category/Community · Gender/Sex · State</td></tr>
          <tr><td>Minority, Disability</td><td>For those rules</td><td>yes / no</td></tr>
          <tr><td>Consent</td><td>Before any email</td><td>Consent (yes / no)</td></tr>
        </tbody></table>
        <p className="text-slate-500">This page contains personal data. Only admins can use it, and every import is recorded in the audit log.</p>
      </div>
      <ImportForm />
    </Page>
  );
}
