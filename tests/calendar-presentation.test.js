import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { test } from "node:test";
const source = readFileSync(new URL("../public/app.js", import.meta.url), "utf8");
function calendarContext(view) {
  const data = {
    assets: [{ id: "a", name: "设备A" }],
    preventiveSchedules: [{ id: "p", assetId: "a", name: "未来维护", status: "Active", nextDueDate: "2026-12-01" }],
    workOrders: [{ id: "m", assetId: "a", status: "Completed", completedDate: "2025-11-18", createdAt: "2026-11-19", number: "M1" }],
    inspections: [{ id: "i", assetId: "a", inspectionDate: "2025-11-18", template: "点检" }],
    repairRecords: [{ id: "r", assetId: "a", repairDate: "2025-11-18", title: "维修" }]
  };
  const context = { ui: { view, data: { session: {} } }, hasPermission: () => true, todayIsoLocal: () => "2026-11-19", tx: zh => zh, activeRows: key => data[key], findRecord: (key, id) => data[key].find(row => row.id === id), isMaintenanceRecord: row => row.status === "Completed" };
  vm.createContext(context);
  vm.runInContext(source.slice(source.indexOf("function historyCalendarEvents()"), source.indexOf("function syncCalendarDateInput()")), context);
  return context;
}
test("date calendar combines future plan and actual-date history without mixing plan calendar", () => {
  const context = calendarContext("historyCalendar");
  const events = vm.runInContext("maintenanceCalendarEvents()", context);
  assert.equal(events.length, 4);
  assert.equal(events.filter(event => event.start === "2025-11-18").length, 3);
  assert.ok(events.filter(event => event.extendedProps.kind === "record").every(event => event.classNames.includes("calendar-event-recorded")));
  assert.equal(events.find(event => event.extendedProps.kind === "plan").start, "2026-12-01");
  context.ui.view = "calendar";
  assert.equal(vm.runInContext("maintenanceCalendarEvents().length", context), 1);
});

test("backfill calendar stepping clamps month ends and retains explicit day intervals", () => {
  const code = source.slice(source.indexOf("function shiftBackfillDate("),source.indexOf("function renderBackfillCalendar("));
  const context = vm.createContext({});
  vm.runInContext(code,context);
  assert.equal(vm.runInContext('shiftBackfillDate("2024-03-31", {intervalCount:1,intervalUnit:"month"}, -1)',context),"2024-02-29");
  assert.equal(vm.runInContext('shiftBackfillDate("2026-11-30", {intervalCount:7,intervalUnit:"day"}, -1)',context),"2026-11-23");
});
