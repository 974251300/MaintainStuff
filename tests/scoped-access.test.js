import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, unlink } from "node:fs/promises";
import path from "node:path";
import { after, test } from "node:test";
import { handleApi } from "../server/routes.js";
import { readDb } from "../server/store.js";
import { exportSnapshot, importSnapshot, todayIso } from "../server/domain.js";
import { levelOutranks } from "../server/scope.js";
import { secondaryFilterFields } from "../public/contracts.js";

const directory = await mkdtemp(path.join(process.cwd(), ".test-scoped-access-"));
process.env.MAINTAINSTUFF_DATA = path.join(directory, "workspace.json");
after(async () => rm(directory, { recursive: true, force: true }));

async function request(url, method = "GET", body, cookie = "") {
  const req = {
    method,
    headers: { host: "localhost", ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    socket: { encrypted: false },
    async *[Symbol.asyncIterator]() { if (body) yield Buffer.from(JSON.stringify(body)); }
  };
  const headers = {};
  const res = {
    setHeader(name, value) { headers[name] = value; },
    writeHead(status) { this.status = status; },
    end(value) { this.value = Buffer.isBuffer(value) ? value : JSON.parse(value); }
  };
  await handleApi(req, res, new URL(url, "http://localhost"));
  return { status: res.status, value: res.value, cookie: headers["set-cookie"]?.split(";")[0] || "" };
}

async function register(username, ownerCookie, level, accessScope) {
  const originalRandom = Math.random;
  let challenge;
  try {
    Math.random = () => 0;
    challenge = (await request("/api/auth/status")).value.challenge;
  } finally { Math.random = originalRandom; }
  const password = `${username}1234`;
  assert.equal((await request("/api/auth/register", "POST", { realName: username, username, password, confirmPassword: password, challengeId: challenge.id, challengeAnswer: "22222" })).status, 201);
  const users = await request("/api/auth/users", "GET", null, ownerCookie);
  const id = users.value.users.find((user) => user.username === username).id;
  assert.equal((await request(`/api/auth/users/${id}/approve`, "POST", { level, accessScope }, ownerCookie)).status, 200);
  const login = await request("/api/auth/login", "POST", { username, password });
  assert.equal(login.status, 200);
  return { id, cookie: login.cookie };
}

function asset(name, factory, workshop) {
  return { name, factory, workshop, site: "地球", status: "Operational", criticality: "Medium", location: `${factory}${workshop}`, category: "Production" };
}

test("factory/workshop boundaries and numeric identity rank protect account removal", async () => {
  const fields = ["status", "criticality", "factory", "workshop"].map((name) => ({ name }));
  assert.deepEqual(secondaryFilterFields(fields, "workshop").map((item) => item.name), ["status", "criticality"]);
  assert.deepEqual(secondaryFilterFields(fields, "factory").map((item) => item.name), ["status", "criticality", "workshop"]);
  assert.equal(levelOutranks("B2", "C3"), true);
  assert.equal(levelOutranks("A2", "B2"), false);
  assert.equal(levelOutranks("C3", "A2"), false);
  const owner = await request("/api/auth/bootstrap", "POST", { realName: "系统所有者", username: "owner", password: "owner1234", confirmPassword: "owner1234" });
  assert.equal(owner.status, 201);
  const ownerCookie = owner.cookie;
  const southOne = await request("/api/assets", "POST", asset("南厂一号", "南厂", "一车间"), ownerCookie);
  const southTwo = await request("/api/assets", "POST", asset("南厂二号", "南厂", "二车间"), ownerCookie);
  const north = await request("/api/assets", "POST", asset("北厂一号", "北厂", "一车间"), ownerCookie);
  assert.equal(southOne.status, 201);
  assert.equal(southTwo.status, 201);
  assert.equal(north.status, 201);
  const twoConditions = await request("/api/export/assets.json?archive=active&filterField=factory&filterValue=南厂&filterField2=workshop&filterValue2=一车间", "GET", null, ownerCookie);
  assert.equal(twoConditions.status, 200);
  assert.deepEqual(twoConditions.value.map((row) => row.name), ["南厂一号"]);
  assert.equal((await request("/api/auth/users/missing/scope", "PUT", { accessScope: { factories: ["不存在的厂"], workshops: [] } }, ownerCookie)).status, 404);
  const ids = Object.fromEntries([southOne, southTwo, north].map((result) => {
    const name = result.value.assets.at(-1).name;
    return [name, result.value.assets.at(-1).id];
  }));
  assert.equal((await request("/api/assets", "POST", { ...asset("缺少车间", "南厂", ""), workshop: "" }, ownerCookie)).status, 400);
  const part = await request("/api/parts", "POST", { sku: "SCOPE-PART", name: "跨厂共用备件", onHand: 1, reorderPoint: 1, unitCost: 0 }, ownerCookie);
  assert.equal(part.status, 201);
  const partId = part.value.parts.at(-1).id;
  for (const assetId of [ids["南厂一号"], ids["北厂一号"]]) {
    assert.equal((await request("/api/assetSpareParts", "POST", { assetId, partId, usageLocation: "机架", installedQuantity: 1 }, ownerCookie)).status, 201);
  }

  assert.equal((await request("/api/auth/permissions", "POST", { level: "B2" }, ownerCookie)).status, 201);
  assert.equal((await request("/api/auth/permissions", "POST", { level: "C3" }, ownerCookie)).status, 201);
  const managerPermissions = ["manage:users", "create:assets", "edit:assets", "export:assets", "edit:parts", "export:parts", "action:restock-part", "backfill:maintenanceRecords", "edit:workOrders", "lifecycle:workOrders", "configure:inspectionTemplates"];
  assert.equal((await request("/api/auth/permissions/B2", "PUT", { permissions: managerPermissions }, ownerCookie)).status, 200);
  assert.equal((await request("/api/auth/permissions/C3", "PUT", { permissions: ["manage:users", "create:assets", "edit:assets", "export:assets", "create:maintenanceRecords", "create:inspections"] }, ownerCookie)).status, 200);
  const manager = await register("manager", ownerCookie, "B2", { factories: ["南厂"], workshops: [] });
  const technician = await register("techuser", ownerCookie, "C3", { factories: [], workshops: [{ factory: "南厂", workshop: "一车间" }] });
  const outsider = await register("outsider", ownerCookie, "A5", { factories: ["北厂"], workshops: [] });
  assert.equal((await request(`/api/auth/users/${technician.id}/scope`, "PUT", { accessScope: { factories: ["不存在的厂"], workshops: [] } }, ownerCookie)).status, 400);
  const manageable = await request("/api/auth/users", "GET", null, manager.cookie);
  assert.deepEqual(manageable.value.users.map((user) => user.username), ["techuser"]);

  const techState = await request("/api/state", "GET", null, technician.cookie);
  assert.equal(techState.status, 200);
  const inspectionAssetId = ids["南厂一号"];
  const templateUrl = `/api/assets/${inspectionAssetId}/inspection-template`;
  const inspectionUrl = `/api/assets/${inspectionAssetId}/inspection-report`;
  const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=";
  const templateBody = { revision: "", name: "巡查", items: [
    { question: "电机声音", standard: "无异响", referencePhotos: [{ src: image, note: "电机位置" }] },
    { question: "测量间距", standard: "按现场标准" }
  ] };
  assert.equal((await request(templateUrl, "PUT", templateBody, technician.cookie)).status, 403);
  const configured = await request(templateUrl, "PUT", templateBody, manager.cookie);
  assert.equal(configured.status, 200, JSON.stringify(configured.value.errors));
  const template = configured.value.assets.find((asset) => asset.id === inspectionAssetId).inspectionTemplate;
  const photo = template.items[0].referencePhotos[0];
  const inspectionBody = { revision: template.revision, inspectionDate: "2025-01-31", items: [
    { status: "abnormal", answer: "有异响", photos: [{ src: image, note: "现场位置" }] },
    { status: "normal", answer: "1 cm" }
  ] };
  assert.equal((await request(inspectionUrl, "POST", inspectionBody, manager.cookie)).status, 403);
  assert.equal((await request(`/api/assets/${ids["北厂一号"]}/inspection-report`, "POST", inspectionBody, technician.cookie)).status, 403);
  const submitted = await request(inspectionUrl, "POST", inspectionBody, technician.cookie);
  assert.equal(submitted.status, 201, JSON.stringify(submitted.value.errors));
  const inspection = submitted.value.inspections.find((row) => row.assetId === inspectionAssetId);
  assert.equal(inspection.result, "Fail");
  assert.deepEqual(inspection.inspectionAnswers[0].photos, [{ id: photo.id, note: "现场位置" }]);
  assert.equal((await readFile(process.env.MAINTAINSTUFF_DATA, "utf8")).includes(image), false);
  const photoUrl = `/api/inspection-photos/${photo.id}`;
  assert.equal((await request(photoUrl, "GET", null, outsider.cookie)).status, 404);
  assert.deepEqual((await request(photoUrl, "GET", null, technician.cookie)).value, Buffer.from(image.split(",")[1], "base64"));
  const changed = await request(templateUrl, "PUT", { ...templateBody, revision: template.revision, items: [{ question: "新版问题" }] }, manager.cookie);
  assert.equal(changed.status, 200);
  assert.equal(changed.value.inspections.find((row) => row.id === inspection.id).inspectionAnswers[0].question, "电机声音");
  assert.equal((await request(inspectionUrl, "POST", inspectionBody, technician.cookie)).status, 409);
  const backup = await request("/api/export/all.json", "GET", null, ownerCookie);
  assert.equal(backup.value.inspectionMedia[photo.id], image);
  await unlink(path.join(`${process.env.MAINTAINSTUFF_DATA}.inspection-media`, photo.id));
  assert.equal((await request("/api/import", "POST", backup.value, ownerCookie)).status, 200);
  assert.equal((await request(photoUrl, "GET", null, technician.cookie)).status, 200);
  const report = { assetId: ids["南厂一号"], completedDate: "2025-01-31", resolution: "清理进气口", images: [{ src: "/photo.png", note: "清理后" }] };
  const beforeReport = await readDb();
  assert.equal((await request("/api/maintenance-records", "POST", report, technician.cookie)).status, 403);
  const todayReport = { ...report, completedDate: todayIso(beforeReport) };
  assert.equal((await request("/api/maintenance-records", "POST", todayReport, manager.cookie)).status, 403);
  assert.equal((await request("/api/maintenance-records", "POST", todayReport, technician.cookie)).status, 201);
  assert.equal((await request("/api/maintenance-records", "POST", { ...report, assetId: ids["北厂一号"] }, manager.cookie)).status, 403);
  const maintenance = await request("/api/maintenance-records", "POST", report, manager.cookie);
  assert.equal(maintenance.status, 201, JSON.stringify(maintenance.value.errors));
  const work = maintenance.value.workOrders.find((row) => row.adHocMaintenance && row.assetId === report.assetId && row.completedDate === report.completedDate);
  assert.equal(work.status, "Completed");
  assert.equal(work.preventiveScheduleId, "");
  assert.deepEqual(work.images, report.images);
  const afterReport = await readDb();
  assert.deepEqual(afterReport.preventiveSchedules, beforeReport.preventiveSchedules);
  const restoredReport = importSnapshot(afterReport, exportSnapshot(afterReport));
  assert.equal(restoredReport.ok, true, JSON.stringify(restoredReport.errors));
  const entryUrl = `/api/maintenance-records/${work.id}`;
  const correction = { resolution: "清洁并检查进气口", completedDate: "2024-01-01" };
  assert.equal((await request(entryUrl, "PATCH", correction, manager.cookie)).status, 403);
  assert.equal((await request(`/api/workOrders/${work.id}`, "PATCH", correction, manager.cookie)).status, 403);
  assert.equal((await request(`/api/workOrders/${work.id}/archive`, "POST", {}, manager.cookie)).status, 403);
  assert.equal((await request("/api/auth/permissions/B2", "PUT", { permissions: [...managerPermissions, "edit:maintenanceRecords"] }, ownerCookie)).status, 200);
  const corrected = await request(entryUrl, "PATCH", correction, manager.cookie);
  assert.equal(corrected.status, 200);
  const correctedWork = corrected.value.workOrders.find((record) => record.id === work.id);
  assert.equal(correctedWork.completedDate, report.completedDate);
  assert.equal(correctedWork.resolution, correction.resolution);
  assert.equal((await request(entryUrl, "DELETE", {}, manager.cookie)).status, 403);
  assert.equal((await request("/api/auth/permissions/B2", "PUT", { permissions: [...managerPermissions, "delete:maintenanceRecords"] }, ownerCookie)).status, 200);
  assert.equal((await request(entryUrl, "DELETE", {}, manager.cookie)).status, 200);
  const deletedReport = await readDb();
  assert.ok(deletedReport.workOrders.find((record) => record.id === work.id).archivedAt);
  assert.deepEqual(deletedReport.preventiveSchedules, beforeReport.preventiveSchedules);
  assert.deepEqual(techState.value.assets.map((row) => row.name), ["南厂一号"]);
  assert.equal((await request(`/api/assets/${ids["南厂二号"]}`, "GET", null, technician.cookie)).status, 404);
  assert.equal((await request(`/api/assets/${ids["南厂二号"]}`, "PATCH", { name: "越权" }, technician.cookie)).status, 403);
  assert.equal((await request("/api/assets", "POST", asset("跨车间", "南厂", "二车间"), technician.cookie)).status, 403);
  assert.equal((await request("/api/assets", "POST", asset("本车间新增", "南厂", "一车间"), technician.cookie)).status, 201);
  const exportedAssets = await request("/api/export/assets.json", "GET", null, technician.cookie);
  assert.equal(exportedAssets.status, 200);
  assert.deepEqual(exportedAssets.value.map((row) => row.name).sort(), ["南厂一号", "本车间新增"].sort());
  assert.deepEqual((await request("/api/state", "GET", null, manager.cookie)).value.assets.filter((row) => row.name.includes("厂")).map((row) => row.name).sort(), ["南厂一号", "南厂二号"]);
  assert.equal((await request("/api/state", "GET", null, manager.cookie)).value.parts.find((row) => row.id === partId).scopeWritable, false);
  assert.equal((await request(`/api/parts/${partId}`, "PATCH", { name: "越权修改共用件" }, manager.cookie)).status, 403);
  assert.equal((await request("/api/actions/restock-part", "POST", { id: partId, quantity: 1 }, manager.cookie)).status, 403);
  assert.equal((await request(`/api/parts/${partId}`, "PATCH", { name: "允许的修改" }, ownerCookie)).status, 200);
  assert.equal((await request(`/api/auth/users/${manager.id}/remove`, "POST", {}, technician.cookie)).status, 403);
  assert.equal((await request(`/api/auth/users/${outsider.id}/remove`, "POST", {}, manager.cookie)).status, 403);
  assert.equal((await request(`/api/auth/users/${owner.value.user.userId}/disable`, "POST", {}, ownerCookie)).status, 403);
  assert.equal((await request(`/api/auth/users/${technician.id}/disable`, "POST", {}, manager.cookie)).status, 200);
  assert.equal((await request("/api/auth/login", "POST", { username: "techuser", password: "techuser1234" })).value.errors[0], "身份已被冻结。");
  assert.equal((await request("/api/state", "GET", null, technician.cookie)).status, 401);
  assert.equal((await request(`/api/auth/users/${technician.id}/restore`, "POST", {}, manager.cookie)).status, 200);
  assert.equal((await request("/api/auth/login", "POST", { username: "techuser", password: "techuser1234" })).status, 200);
  assert.equal((await request(`/api/auth/users/${technician.id}/remove`, "POST", {}, manager.cookie)).status, 200);
  assert.equal((await readDb()).users.find((user) => user.id === technician.id).passwordHash, "");
  assert.equal((await request("/api/auth/status", "GET", null, technician.cookie)).value.authenticated, false);
  assert.equal((await request("/api/state", "GET", null, technician.cookie)).status, 401);
  assert.equal((await request(`/api/auth/users/${owner.value.user.userId}/remove`, "POST", {}, ownerCookie)).status, 403);
  assert.ok((await readDb()).activity.some((event) => event.action === "removed account" && event.metadata.account === "techuser"));
  const noSpecificLocation = await request("/api/assets", "POST", { ...asset("无具体位置", "南厂", "一车间"), location: "" }, ownerCookie);
  assert.equal(noSpecificLocation.status, 201);
  assert.equal(noSpecificLocation.value.assets.at(-1).location, "");
  const doomed = noSpecificLocation.value.assets.at(-1);
  const pathToDelete = "/api/assets/" + doomed.id;
  const counts = (await import("../public/contracts.js")).assetRemovalCounts(noSpecificLocation.value, doomed);
  const confirmation = { name: doomed.name, assetTag: doomed.assetTag, counts };
  assert.equal((await request(pathToDelete, "DELETE", { ...confirmation, name: "wrong" }, ownerCookie)).status, 409);
  assert.equal((await request(pathToDelete, "DELETE", confirmation, ownerCookie)).status, 200);
  assert.ok(!(await readDb()).assets.some(row => row.id === doomed.id));
  const oldSnapshot = exportSnapshot(await readDb());
  assert.equal(oldSnapshot.schemaVersion, 3);
  oldSnapshot.schemaVersion = 1;
  delete oldSnapshot.repairRecords;
  for (const row of oldSnapshot.assets) { delete row.factory; delete row.workshop; }
  const restored = await readDb();
  restored.session = owner.value.user;
  const imported = importSnapshot(restored, oldSnapshot);
  assert.equal(imported.ok, true, imported.errors?.join("; "));
  assert.ok(restored.assets.every((row) => row.factory === "" && row.workshop === ""));
});
