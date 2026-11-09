import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import path from "node:path";
import { after, test } from "node:test";
import { handleApi } from "../server/routes.js";
import { readDb } from "../server/store.js";
import { exportSnapshot, importSnapshot } from "../server/domain.js";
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
    end(value) { this.value = JSON.parse(value); }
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
  assert.equal((await request("/api/auth/permissions/B2", "PUT", { permissions: ["manage:users", "create:assets", "edit:assets", "export:assets", "edit:parts", "export:parts", "action:restock-part"] }, ownerCookie)).status, 200);
  assert.equal((await request("/api/auth/permissions/C3", "PUT", { permissions: ["manage:users", "create:assets", "edit:assets", "export:assets"] }, ownerCookie)).status, 200);
  const manager = await register("manager", ownerCookie, "B2", { factories: ["南厂"], workshops: [] });
  const technician = await register("techuser", ownerCookie, "C3", { factories: [], workshops: [{ factory: "南厂", workshop: "一车间" }] });
  const outsider = await register("outsider", ownerCookie, "A5", { factories: ["北厂"], workshops: [] });
  assert.equal((await request(`/api/auth/users/${technician.id}/scope`, "PUT", { accessScope: { factories: ["不存在的厂"], workshops: [] } }, ownerCookie)).status, 400);
  const manageable = await request("/api/auth/users", "GET", null, manager.cookie);
  assert.deepEqual(manageable.value.users.map((user) => user.username), ["techuser"]);

  const techState = await request("/api/state", "GET", null, technician.cookie);
  assert.equal(techState.status, 200);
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
  const oldSnapshot = exportSnapshot(await readDb());
  assert.equal(oldSnapshot.schemaVersion, 2);
  oldSnapshot.schemaVersion = 1;
  for (const row of oldSnapshot.assets) { delete row.factory; delete row.workshop; }
  const restored = await readDb();
  restored.session = owner.value.user;
  const imported = importSnapshot(restored, oldSnapshot);
  assert.equal(imported.ok, true, imported.errors?.join("; "));
  assert.ok(restored.assets.every((row) => row.factory === "" && row.workshop === ""));
});
