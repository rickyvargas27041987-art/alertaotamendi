import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = path => readFileSync(new URL("../"+path,import.meta.url),"utf8");
test("The desktop report panel owns scrolling for the filters, diagnostics and report list",()=>{
 const css=source("app/globals.css");
 assert.match(css,/\.monitor-desk-redesigned \.monitor-report-panel\s*\{[^}]*overflow-y:\s*auto;[^}]*overscroll-behavior:\s*contain;/s);
 assert.match(css,/\.monitor-desk-redesigned \.monitor-report-list\s*\{[^}]*overflow:\s*visible;/s);
 assert.match(css,/\.monitor-desk-redesigned \.monitor-workspace\s*\{ grid-template-rows: minmax\(0, 1fr\); \}/);
});
test("Opening the report desk does not scroll the desktop page; detailed information is expandable",()=>{
 const desk=source("app/admin/page.tsx");
 const fn=desk.slice(desk.indexOf("function showDeskReports()"),desk.indexOf("function resetDeskReportFilters()"));
 assert.match(fn,/matchMedia\("\(min-width: 1000px\) and \(min-height: 560px\)"\)/);
 assert.match(fn,/panel\.scrollTo\(\{ top: 0, behavior: "auto" \}\)/);
 assert.match(desk,/<details className="monitor-jurisdiction-details">/);
 assert.match(desk,/Más información y revisión manual/);
 assert.match(desk,/onClick=\{\(\)=>void recoverBatch\(recoverableBatch\)\}/);
});
