import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { after, test } from "node:test";
import { handleApi } from "../server/routes.js";
import { readDb } from "../server/store.js";
import { collectionKeys, exportSnapshot, importSnapshot } from "../server/domain.js";
import { identityFor, updatePermissionProfile } from "../server/auth.js";
import { ALL_PERMISSIONS, PERMISSION_GROUPS, hasPermission, canViewPage } from "../public/contracts.js";
import { APP_CONFIG } from "../server/config.js";

const directory = await mkdtemp(path.join(process.cwd(), ".test-permissions-"));
process.env.MAINTAINSTUFF_DATA = path.join(directory, "workspace.json");
after(async () => {
  await rm(directory, { recursive: true, force: true });
});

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
    end(value) { this.value = JSON.parse(value); }
  };
  await handleApi(req, res, new URL(url, "http://localhost"));
  return { status: res.status, value: res.value, cookie: headers["set-cookie"]?.split(";")[0] || "" };
}

test("permission catalog covers every collection and workflow route", () => {
  const listed = PERMISSION_GROUPS.flatMap((group) => group.items.map(([key]) => key));
  assert.equal(new Set(listed).size, listed.length);
  for (const collection of collectionKeys()) {
    for (const operation of ["create", "edit", "lifecycle", "export"]) assert.ok(ALL_PERMISSIONS.includes(`${operation}:${collection}`));
  }
  for (const action of APP_CONFIG.actions) assert.ok(ALL_PERMISSIONS.includes(`action:${action.key}`));
});

test("dynamic A identities govern mutations and survive backup", async () => {
  const owner = await request("/api/auth/bootstrap", "POST", {
    realName: "系统所有者", username: "owner", password: "owner1234", confirmPassword: "owner1234"
  });
  assert.equal(owner.status, 201);
  assert.equal(owner.value.user.level, "A4");
  assert.equal(owner.value.user.systemOwner, true);
  assert.equal((await request("/api/assets", "POST", { name: "测试设备", factory: "南厂", workshop: "装配车间", site: "地球", status: "Operational", criticality: "Medium", location: "一号位", category: "Production" }, owner.cookie)).status, 201);

  const originalRandom = Math.random;
  let challenge;
  try {
    Math.random = () => 0;
    challenge = (await request("/api/auth/status")).value.challenge;
  } finally { Math.random = originalRandom; }
  assert.match(challenge.image, /^data:image\/svg\+xml;base64,/);
  assert.equal(challenge.question, undefined);
  const invalidPassword = await request("/api/auth/register", "POST", {
    realName: "普通员工", username: "worker", password: "12345678", confirmPassword: "12345678",
    challengeId: challenge.id, challengeAnswer: "22222"
  });
  assert.equal(invalidPassword.status, 400);
  const application = await request("/api/auth/register", "POST", {
    realName: "普通员工", username: "worker", password: "worker1234", confirmPassword: "worker1234",
    challengeId: challenge.id, challengeAnswer: "22222"
  });
  assert.equal(application.status, 201);
  const users = await request("/api/auth/users", "GET", null, owner.cookie);
  const worker = users.value.users.find((user) => user.username === "worker");
  assert.equal((await request(`/api/auth/users/${worker.id}/reject`, "POST", {}, owner.cookie)).status, 200);
  assert.equal((await request(`/api/auth/users/${worker.id}/approve`, "POST", { level: "A5" }, owner.cookie)).status, 404);
  let secondChallenge;
  try {
    Math.random = () => 0;
    secondChallenge = (await request("/api/auth/status")).value.challenge;
  } finally { Math.random = originalRandom; }
  assert.equal((await request("/api/auth/register", "POST", {
    realName: "普通员工", username: "worker", password: "worker1234", confirmPassword: "worker1234",
    challengeId: secondChallenge.id, challengeAnswer: "22222"
  })).status, 201);
  assert.equal((await request(`/api/auth/users/${worker.id}/approve`, "POST", { level: "A5" }, owner.cookie)).status, 400);
  assert.equal((await request(`/api/auth/users/${worker.id}/approve`, "POST", { level: "A5", accessScope: { factories: ["不存在的厂"], workshops: [] } }, owner.cookie)).status, 400);
  assert.equal((await request(`/api/auth/users/${worker.id}/approve`, "POST", { level: "A5", accessScope: { factories: ["南厂"], workshops: [] } }, owner.cookie)).status, 200);
  const login = await request("/api/auth/login", "POST", { username: "worker", password: "worker1234" });
  assert.equal(login.status, 200);
  assert.equal((await request("/api/maintenance-records/backfill", "POST", {}, login.cookie)).status, 403);
  assert.equal((await request("/api/calendars/plan", "GET", null, owner.cookie)).status, 200);
  assert.equal((await request("/api/calendars/history", "GET", null, owner.cookie)).status, 200);
  assert.equal((await request("/api/calendars/plan", "GET", null, login.cookie)).status, 403);
  assert.equal((await request("/api/calendars/history", "GET", null, login.cookie)).status, 403);
  await request("/api/auth/permissions/A5", "PUT", { permissions: ["view:historyCalendar"] }, owner.cookie);
  assert.equal((await request("/api/calendars/history", "GET", null, login.cookie)).status, 200);
  assert.equal((await request("/api/calendars/plan", "GET", null, login.cookie)).status, 403);
  await request("/api/auth/permissions/A5", "PUT", { permissions: [] }, owner.cookie);
  assert.equal((await request("/api/calendars/history", "GET", null, login.cookie)).status, 403);


  assert.equal((await request("/api/assets", "POST", {}, login.cookie)).status, 403);
  assert.equal((await request("/api/auth/permissions", "GET", null, login.cookie)).status, 403);
  const grant = await request("/api/auth/permissions/A5", "PUT", { permissions: ["create:assets"] }, owner.cookie);
  assert.equal(grant.status, 200);
  assert.equal((await request("/api/assets", "POST", { factory: "南厂", workshop: "装配车间" }, login.cookie)).status, 400);

  const snapshot = exportSnapshot(await readDb());
  assert.deepEqual(snapshot.permissionProfiles.A5, ["create:assets"]);
  assert.equal(snapshot.users, undefined);
  const restored = await readDb();
  restored.permissionProfiles.A5 = [];
  restored.session = login.value.user;
  assert.equal(importSnapshot(restored, snapshot).ok, true);
  assert.deepEqual(restored.permissionProfiles.A5, []);
  restored.session = owner.value.user;
  assert.equal(importSnapshot(restored, snapshot).ok, true);
  assert.deepEqual(restored.permissionProfiles.A5, ["create:assets"]);

  assert.equal((await request(`/api/auth/users/${worker.id}/level`, "PUT", { level: "A1" }, login.cookie)).status, 403);
  assert.equal((await request(`/api/auth/users/${worker.id}/level`, "PUT", { level: "A2" }, owner.cookie)).status, 200);
  const changedSession = await request("/api/auth/status", "GET", null, login.cookie);
  assert.equal(changedSession.value.user.level, "A2");
  assert.equal(changedSession.value.user.systemOwner, false);

  assert.equal((await request("/api/auth/permissions", "POST", { level: "A123456" }, login.cookie)).status, 403);
  assert.equal((await request("/api/auth/permissions", "POST", { level: "A123456" }, owner.cookie)).status, 201);
  assert.equal((await request("/api/auth/permissions", "POST", { level: "A123456" }, owner.cookie)).status, 409);
  assert.equal((await request(`/api/auth/users/${worker.id}/level`, "PUT", { level: "A123456" }, owner.cookie)).status, 200);
  assert.equal((await request("/api/assets", "POST", {}, login.cookie)).status, 403);
  assert.equal((await request("/api/auth/permissions/A123456", "PUT", { permissions: ["create:assets"] }, owner.cookie)).status, 200);
  assert.equal((await request("/api/assets", "POST", { factory: "南厂", workshop: "装配车间" }, login.cookie)).status, 400);
  assert.deepEqual((await readDb()).permissionProfiles.A123456, ["create:assets"]);

  assert.equal((await request("/api/auth/permissions", "POST", { level: "B2" }, owner.cookie)).status, 201);
  assert.equal((await request("/api/auth/permissions", "POST", { level: "C3" }, owner.cookie)).status, 201);
  const noted = await request("/api/auth/permissions/B2", "PUT", { permissions: ["create:assets"], remark: "设备科长" }, owner.cookie);
  assert.equal(noted.status, 200);
  assert.equal(noted.value.remark, "设备科长");
  assert.equal((await request("/api/auth/permissions", "GET", null, owner.cookie)).value.notes.B2, "设备科长");
  assert.equal((await request(`/api/auth/users/${worker.id}/level`, "PUT", { level: "B2" }, owner.cookie)).status, 200);
  assert.equal((await request("/api/auth/status", "GET", null, login.cookie)).value.user.level, "B2");
  assert.equal((await request("/api/assets", "POST", { factory: "南厂", workshop: "装配车间" }, login.cookie)).status, 400);

  const futureSnapshot = exportSnapshot(await readDb());
  assert.equal(futureSnapshot.permissionProfileNotes.B2, "设备科长");
  futureSnapshot.permissionProfiles.A123456.push("future:feature");
  const futureState = await readDb();
  futureState.session = owner.value.user;
  assert.equal(importSnapshot(futureState, futureSnapshot).ok, true);
  assert.deepEqual(futureState.permissionProfiles.A123456, ["create:assets", "future:feature"]);
  assert.equal(futureState.permissionProfileNotes.B2, "设备科长");
  assert.equal(identityFor(futureState.users.find((user) => user.id === worker.id), futureState).effectivePermissions.includes("future:feature"), false);
  assert.equal(updatePermissionProfile(futureState, "A123456", { permissions: [] }, owner.value.user).ok, true);
  assert.deepEqual(futureState.permissionProfiles.A123456, ["future:feature"]);
});

test("owner implicitly owns future capabilities while ordinary A4 uses explicit page grants", () => {
  const owner = identityFor({ id: "owner-test", realName: "石睿", level: "A4", systemOwner: true }, { permissionProfiles: { A4: [] } });
  assert.equal(hasPermission(owner, "future:capability"), true);
  assert.deepEqual(owner.effectivePermissions, [...ALL_PERMISSIONS]);
  const ordinary = { level: "A4", effectivePermissions: ["view:inspections"] };
  assert.equal(canViewPage(ordinary, "inspections"), true);
  for (const page of ["assets", "maintenanceRecords", "repairRecords", "calendar", "historyCalendar", "parts", "activity"]) {
    assert.equal(canViewPage(ordinary, page), false);
    assert.equal(canViewPage(owner, page), true);
  }
  assert.equal(canViewPage(ordinary, "permissions"), false);
});
