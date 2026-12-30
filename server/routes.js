import {
  APP_CONFIG
} from "./config.js";
import {
  applyWorkflowAction,
  archiveEntity,
  collectionKeys,
  createEntity,
  deleteEntity, purgeAsset,
  exportSnapshot,
  getCollectionConfig,
  importSnapshot,
  recordMaintenanceWork,
  recordAdHocMaintenance,
  recordHistoricalMaintenance,
  recordInspection,
  editInspectionRecord,
  saveInspectionTemplate,
  shapeState,
  todayIso,
  toCsv,
  updateEntity,
  updateSession,
  updateWorkspace,
  restoreEntity
} from "./domain.js";
import { readDb, writeDb } from "./store.js";
import { inspectionPhotoIds, prepareInspectionPhotos, readInspectionPhoto, restoreInspectionPhotos, writeInspectionPhotos } from "./inspection-media.js";
import {
  approveUser,
  authStatus,
  bootstrapOwner,
  changeUserLevel,
  changeUserScope,
  disableUser,
  createPermissionProfile,
  clearSessionCookie,
  manageableUsers,
  loginUser,
  logoutUser,
  readSessionToken,
  registerUser,
  rejectUser,
  removeUser,
  restoreUser,
  resolveSession,
  sessionCookie,
  updatePermissionProfile
} from "./auth.js";
import {
  ALL_ROLES,
  PERMISSION_CATALOG_VERSION,
  PERMISSION_GROUPS,
  compareRecords,
  hasPermission,
  isMaintenanceRecord,
  matchesFilterValue,
  secondaryFilterFields,
  recordSearchText
} from "../public/contracts.js";
import { canAccessRecord, scopeState } from "./scope.js";

const collectionSet = new Set(collectionKeys());
const allRoles = [...ALL_ROLES];
let mutationQueue = Promise.resolve();

export async function handleApi(req, res, url) {
  try {
    if (["POST", "PATCH", "PUT", "DELETE"].includes(req.method || "")) {
      const guard = validateMutationRequest(req);
      if (!guard.ok) return sendJson(res, guard.status, { errors: guard.errors });
    }

    if (req.method === "GET" && url.pathname === "/api/auth/status") {
      const db = await readDb();
      const identity = resolveSession(db, readSessionToken(req));
      return sendJson(res, 200, { ...authStatus(db), authenticated: Boolean(identity), user: identity });
    }

    if (req.method === "POST" && url.pathname === "/api/auth/bootstrap") {
      return await publicAuthMutation(req, res, bootstrapOwner, true);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/register") {
      return await publicAuthMutation(req, res, registerUser, false);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/login") {
      return await publicAuthMutation(req, res, loginUser, true);
    }

    if (req.method === "POST" && url.pathname === "/api/auth/logout") {
      const token = readSessionToken(req);
      return await queuedWrite(res, async (db) => {
        const result = logoutUser(db, token);
        res.setHeader("set-cookie", clearSessionCookie(req));
        return result;
      });
    }

    if (req.method === "GET" && url.pathname === "/api/auth/users") {
      const context = await readAuthorized(req, allRoles);
      if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
      if (!context.identity.systemOwner && !hasPermission(context.identity, "manage:users")) return sendJson(res, 403, { errors: ["当前身份没有管理账号的权限。"] });
      return sendJson(res, 200, { users: manageableUsers(context.db, context.identity) });
    }

    if (req.method === "GET" && url.pathname === "/api/auth/permissions") {
      const context = await readAuthorized(req, allRoles);
      if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
      if (!context.identity.systemOwner) return sendJson(res, 403, { errors: ["只有系统所有者可以管理权限身份。"] });
      return sendJson(res, 200, { profiles: context.db.permissionProfiles, notes: context.db.permissionProfileNotes, groups: PERMISSION_GROUPS, catalogVersion: PERMISSION_CATALOG_VERSION });
    }

    if (req.method === "POST" && url.pathname === "/api/auth/permissions") {
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return createPermissionProfile(db, await readJson(req), identity.value);
      });
    }

    const profileMatch = url.pathname.match(/^\/api\/auth\/permissions\/([A-Z][1-9]\d{0,11})$/);
    if (req.method === "PUT" && profileMatch) {
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return updatePermissionProfile(db, profileMatch[1], await readJson(req), identity.value);
      });
    }

    const approvalMatch = url.pathname.match(/^\/api\/auth\/users\/([^/]+)\/approve$/);
    if (req.method === "POST" && approvalMatch) {
      const id = decodePathId(approvalMatch[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return approveUser(db, id.value, await readJson(req), identity.value);
      });
    }

    const rejectionMatch = url.pathname.match(/^\/api\/auth\/users\/([^/]+)\/reject$/);
    if (req.method === "POST" && rejectionMatch) {
      const id = decodePathId(rejectionMatch[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return rejectUser(db, id.value, identity.value);
      });
    }

    const userLevelMatch = url.pathname.match(/^\/api\/auth\/users\/([^/]+)\/level$/);
    if (req.method === "PUT" && userLevelMatch) {
      const id = decodePathId(userLevelMatch[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return changeUserLevel(db, id.value, await readJson(req), identity.value);
      });
    }

    const userScopeMatch = url.pathname.match(/^\/api\/auth\/users\/([^/]+)\/scope$/);
    if (req.method === "PUT" && userScopeMatch) {
      const id = decodePathId(userScopeMatch[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return changeUserScope(db, id.value, await readJson(req), identity.value);
      });
    }

    const userRemoveMatch = url.pathname.match(/^\/api\/auth\/users\/([^/]+)\/remove$/);
    if (req.method === "POST" && userRemoveMatch) {
      const id = decodePathId(userRemoveMatch[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return removeUser(db, id.value, identity.value);
      });
    }

    const userStatusMatch = url.pathname.match(/^\/api\/auth\/users\/([^/]+)\/(disable|restore)$/);
    if (req.method === "POST" && userStatusMatch) {
      const id = decodePathId(userStatusMatch[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      return await queuedWrite(res, async (db) => {
        const identity = resolveIdentity(req, db);
        if (!identity.ok) return identity;
        return userStatusMatch[2] === "disable" ? disableUser(db, id.value, identity.value) : restoreUser(db, id.value, identity.value);
      });
    }

    const calendarAccess = url.pathname.match(/^\/api\/calendars\/(plan|history)$/);
    if (req.method === "GET" && calendarAccess) {
      const context = await readAuthorized(req, allRoles);
      if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
      const permission = calendarAccess[1] === "plan" ? "view:planCalendar" : "view:historyCalendar";
      if (!hasPermission(context.identity, permission)) return sendJson(res, 403, { errors: ["当前身份没有查看此日历的权限。"] });
      return sendJson(res, 200, { allowed: true });
    }

    if (req.method === "GET" && url.pathname === "/api/state") {
      const context = await readAuthorized(req, allRoles);
      if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
      context.db.session = context.identity;
      const value = shapeState(scopeState(context.db, context.identity, true));
      value.config.proxyIdentityActive = trustProxyIdentity();
      return sendJson(res, 200, value);
    }

    const inspectionPhoto = url.pathname.match(/^\/api\/inspection-photos\/([a-f0-9]{64})$/);
    if (req.method === "GET" && inspectionPhoto) {
      const context = await readAuthorized(req, allRoles);
      if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
      const id = inspectionPhoto[1];
      if (inspectionPhotoIds(scopeState(context.db, context.identity)).has(id)) {
        try {
          const { bytes, mime } = await readInspectionPhoto(id);
          res.writeHead(200, { "content-type": mime, "content-length": bytes.length, "cache-control": "private, no-store", "x-content-type-options": "nosniff" });
          return res.end(bytes);
        } catch (error) {
          if (error.code !== "ENOENT") throw error;
        }
      }
      return sendJson(res, 404, { errors: ["点检照片不存在。"] });
    }

    const inspectionRoute = url.pathname.match(/^\/api\/assets\/([^/]+)\/(inspection-template|inspection-report)$/);
    if (inspectionRoute && ((req.method === "PUT" && inspectionRoute[2] === "inspection-template") ||
        (req.method === "POST" && inspectionRoute[2] === "inspection-report"))) {
      const id = decodePathId(inspectionRoute[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      const template = inspectionRoute[2] === "inspection-template";
      return await mutate(req, res, template ? "configure:inspectionTemplates" : "create:inspections", async (db, identity) => {
        const asset = db.assets.find((row) => row.id === id.value);
        if (!asset || !canAccessRecord(db, identity, "assets", asset, "write")) return scopeDenied();
        const body = await readJson(req) || {};
        const allowed = new Set((asset.inspectionTemplate?.items || []).flatMap((item) => item.referencePhotos.map((photo) => photo.id)));
        const { items, media } = prepareInspectionPhotos(body.items, template ? "referencePhotos" : "photos", template ? 1 : 3, template ? allowed : new Set());
        const result = template ? saveInspectionTemplate(db, asset, { ...body, items }) : recordInspection(db, asset, { ...body, items });
        if (result.ok) await writeInspectionPhotos(media);
        return result;
      });
    }

    if (req.method === "GET" && url.pathname === "/api/export/all.json") {
      const context = await readAuthorized(req, "fullData");
      if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
      if (!context.identity.systemOwner && !context.proxyIdentity) return sendJson(res, 403, { errors: ["完整备份仅限系统所有者。"] });
      const snapshot = exportSnapshot(context.db);
      const ids = inspectionPhotoIds(snapshot);
      if (ids.size) {
        snapshot.inspectionMedia = {};
        for (const id of ids) {
          const { bytes, mime } = await readInspectionPhoto(id);
          snapshot.inspectionMedia[id] = `data:${mime};base64,${bytes.toString("base64")}`;
        }
      }
      return download(res, `${APP_CONFIG.slug}-workspace.json`, "application/json", `${JSON.stringify(snapshot, null, 2)}\n`);
    }

    const exportMatch = url.pathname.match(/^\/api\/export\/([a-zA-Z0-9]+)\.(json|csv)$/);
    if (req.method === "GET" && exportMatch) {
      const [, collectionKey, format] = exportMatch;
      if (!collectionSet.has(collectionKey)) return sendJson(res, 400, { errors: ["Export collection is not supported."] });
      const context = await readAuthorized(req, `export:${collectionKey}`);
      if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
      const rows = filterExportRows(scopeState(context.db, context.identity), collectionKey, url.searchParams);
      if (format === "json") return download(res, `${APP_CONFIG.slug}-${collectionKey}.json`, "application/json", `${JSON.stringify(rows, null, 2)}\n`);
      return download(res, `${APP_CONFIG.slug}-${collectionKey}.csv`, "text/csv", toCsv(rows));
    }

    if (req.method === "POST" && url.pathname === "/api/import") {
      return await mutate(req, res, "fullData", async (db, identity) => {
        if (!identity.systemOwner) return scopeDenied("完整恢复仅限系统所有者。");
        const snapshot = await readJson(req);
        const result = importSnapshot(db, snapshot);
        if (result.ok) await restoreInspectionPhotos(db, snapshot.inspectionMedia);
        return result;
      });
    }

    if (req.method === "PATCH" && url.pathname === "/api/workspace") {
      return await mutate(req, res, "workspace", async (db, identity) => identity.systemOwner ? updateWorkspace(db, await readJson(req)) : scopeDenied("工作区设置仅限系统所有者。"));
    }

    if (req.method === "PATCH" && url.pathname === "/api/session") {
      return sendJson(res, 403, { errors: ["登录系统启用后不能在设置页切换身份。"] });
    }

    const actionMatch = url.pathname.match(/^\/api\/actions\/([^/]+)$/);
    const maintenanceReport = url.pathname.match(/^\/api\/preventiveSchedules\/([^/]+)\/record-work$/);
    if (req.method === "POST" && url.pathname === "/api/maintenance-records/backfill") {
      return await mutate(req, res, "backfill:maintenanceRecords", async (db, identity) => {
        const body = await readJson(req) || {};
        const schedule = db.preventiveSchedules.find(row => row.id === body.scheduleId);
        if (!schedule || !canAccessRecord(db, identity, "preventiveSchedules", schedule, "write")) return scopeDenied();
        return recordHistoricalMaintenance(db, schedule, body);
      });
    }
    if (req.method === "POST" && url.pathname === "/api/maintenance-records") {
      return await mutate(req, res, null, async (db, identity) => {
        const body = await readJson(req) || {};
        const denied = maintenanceWriteDenied(db, identity, body.completedDate);
        if (denied) return denied;
        const asset = db.assets.find((row) => row.id === body.assetId);
        if (!asset || !canAccessRecord(db, identity, "assets", asset, "write")) return scopeDenied();
        return recordAdHocMaintenance(db, asset.id, body);
      });
    }
    if (req.method === "POST" && maintenanceReport) {
      return await mutate(req, res, null, async (db, identity) => {
        const body = await readJson(req) || {};
        const denied = maintenanceWriteDenied(db, identity, body.completedDate);
        if (denied) return denied;
        const schedule = db.preventiveSchedules.find((row) => row.id === maintenanceReport[1]);
        if (!canAccessRecord(db, identity, "preventiveSchedules", schedule, "write") || !schedule) return scopeDenied();
        return recordMaintenanceWork(db, schedule, body);
      });
    }
    const maintenanceItem = url.pathname.match(/^\/api\/maintenance-records\/([^/]+)$/);
    if (maintenanceItem && ["PATCH", "DELETE"].includes(req.method)) {
      const id = decodePathId(maintenanceItem[1]);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      const deleting = req.method === "DELETE";
      return await mutate(req, res, deleting ? "delete:maintenanceRecords" : "edit:maintenanceRecords", async (db, identity) => {
        const row = db.workOrders.find((work) => work.id === id.value);
        if (!isMaintenanceRecord(row) || row.archivedAt || !canAccessRecord(db, identity, "workOrders", row, "write")) return scopeDenied("维护记录不存在或不在你的管理范围内。");
        if (deleting) return archiveEntity(db, "workOrders", row.id);
        const input = await readJson(req) || {};
        const patch = Object.fromEntries(["resolution", "technician", "images"].filter((field) => Object.hasOwn(input, field)).map((field) => [field, input[field]]));
        if (patch.technician === "") patch.technician = row.technician;
        return updateEntity(db, "workOrders", row.id, patch);
      });
    }
    if (req.method === "POST" && actionMatch) {
      const actionKey = actionMatch[1];
      return await mutate(req, res, `action:${actionKey}`, async (db, identity) => {
        const body = await readJson(req);
        const action = APP_CONFIG.actions.find((item) => item.key === actionKey);
        const row = (db[action?.collection] || []).find((item) => item.id === body.id);
        if (!action || !canAccessRecord(db, identity, action.collection, row, "write")) return scopeDenied();
        if (action.type === "completeWorkOrder" && (row?.workType === "Preventive" || row?.preventiveScheduleId)) {
          return scopeDenied("请从维护记录入口登记计划维护。");
        }
        if (body.workOrderId && !canAccessRecord(db, identity, "workOrders", db.workOrders.find((item) => item.id === body.workOrderId), "write")) return scopeDenied();
        if (body.partId && !canAccessRecord(db, identity, "parts", db.parts.find((item) => item.id === body.partId), "write")) return scopeDenied();
        return applyWorkflowAction(db, actionKey, body);
      });
    }

    const collectionRoot = url.pathname.match(/^\/api\/([a-zA-Z0-9]+)$/);
    if (collectionRoot && req.method === "POST" && collectionSet.has(collectionRoot[1])) {
      return await mutate(req, res, `create:${collectionRoot[1]}`, async (db, identity) => {
        const body = await readJson(req);
        return canAccessRecord(db, identity, collectionRoot[1], body, "write") && referencesInScope(db, identity, body) ? createEntity(db, collectionRoot[1], body) : scopeDenied();
      });
    }

    const itemMatch = url.pathname.match(/^\/api\/([a-zA-Z0-9]+)\/([^/]+)(?:\/(archive|restore))?$/);
    if (itemMatch && collectionSet.has(itemMatch[1])) {
      const [, collectionKey, encodedId, operation] = itemMatch;
      const id = decodePathId(encodedId);
      if (!id.ok) return sendJson(res, 400, { errors: id.errors });
      if (req.method === "PATCH" && !operation) return await mutate(req, res, `edit:${collectionKey}`, async (db, identity) => {
        const row = (db[collectionKey] || []).find((item) => item.id === id.value);
        const body = await readJson(req);
        if (collectionKey === "workOrders" && (isMaintenanceRecord(row) || isMaintenanceRecord({ ...row, ...body }))) return scopeDenied("请从维护记录入口修改此记录。");
        if (collectionKey === "inspections" && row?.inspectionAnswers?.length) {
          return canAccessRecord(db, identity, collectionKey, row, "write") ? editInspectionRecord(db, row, body) : scopeDenied();
        }
        if (!canAccessRecord(db, identity, collectionKey, row, "write") || !canAccessRecord(db, identity, collectionKey, { ...row, ...body }, "write") || !referencesInScope(db, identity, body)) return scopeDenied();
        return updateEntity(db, collectionKey, id.value, body);
      });
      if (collectionKey === "assets" && req.method === "DELETE" && !operation) {
        return await mutate(req, res, "purge:assets", async (db, identity) => {
          const asset = db.assets.find(row => row.id === id.value);
          if (!asset || !canAccessRecord(db, identity, "assets", asset, "write")) return scopeDenied();
          return purgeAsset(db, asset, await readJson(req));
        });
      }
      if (req.method === "DELETE" && !operation) return await mutate(req, res, `lifecycle:${collectionKey}`, async (db, identity) => canAccessRecord(db, identity, collectionKey, (db[collectionKey] || []).find((item) => item.id === id.value), "write") ? deleteEntity(db, collectionKey, id.value) : scopeDenied());
      if (req.method === "POST" && operation) return await mutate(req, res, `lifecycle:${collectionKey}`, async (db, identity) => {
        const row = (db[collectionKey] || []).find((item) => item.id === id.value);
        if (collectionKey === "workOrders" && isMaintenanceRecord(row)) return scopeDenied("请从维护记录入口管理此记录。");
        if (!canAccessRecord(db, identity, collectionKey, row, "write")) return scopeDenied();
        return operation === "archive" ? archiveEntity(db, collectionKey, id.value) : restoreEntity(db, collectionKey, id.value);
      });
      if (req.method === "GET" && !operation) {
        const context = await readAuthorized(req, allRoles);
        if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
        const row = (context.db[collectionKey] || []).find((item) => item.id === id.value);
        if (!row) return sendJson(res, 404, { errors: [`${getCollectionConfig(collectionKey).singular} was not found.`] });
        if (!canAccessRecord(context.db, context.identity, collectionKey, row)) return sendJson(res, 404, { errors: ["记录不存在。"] });
        return sendJson(res, 200, row);
      }
    }

    return sendJson(res, 404, { errors: ["Route was not found."] });
  } catch (error) {
    if (!error.status || error.status >= 500) console.error(error);
    return sendJson(res, error.status || 500, { errors: [error.publicMessage || "Unexpected server error."] });
  }
}

export async function readJson(req) {
  const maximumBodyBytes = maxImportBytes();
  const declaredLength = Number(req.headers?.["content-length"] || 0);
  if (Number.isFinite(declaredLength) && declaredLength > maximumBodyBytes) throw requestError(413, importLimitMessage());
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += buffer.length;
    if (bytes > maximumBodyBytes) throw requestError(413, importLimitMessage());
    chunks.push(buffer);
  }
  const body = Buffer.concat(chunks).toString("utf8");
  if (!body.trim()) return {};
  try {
    return JSON.parse(body);
  } catch {
    throw requestError(400, "Request body must be valid JSON.");
  }
}

export function sendJson(res, status, payload) {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  res.end(`${JSON.stringify(payload)}\n`);
}

async function mutate(req, res, permission, mutator) {
  const operation = mutationQueue.then(async () => {
    const context = await readAuthorized(req, permission);
    if (!context.ok) return sendJson(res, context.status, { errors: context.errors });
    const storedSession = context.db.session;
    context.db.session = context.identity;
    const result = await mutator(context.db, context.identity);
    if (!result.ok) return sendJson(res, result.status || 400, { errors: result.errors });
    if (context.proxyIdentity) {
      context.db.session = storedSession;
      if (result.value && typeof result.value === "object" && result.value.config) result.value.session = context.identity;
    }
    if (result.value && typeof result.value === "object" && result.value.config) {
      result.value = shapeState(scopeState(context.db, context.identity, true));
      result.value.session = context.identity;
      result.value.config.proxyIdentityActive = trustProxyIdentity();
    }
    await writeDb(context.db);
    return sendJson(res, result.status || 200, result.value);
  });
  mutationQueue = operation.catch(() => undefined);
  return operation;
}

async function readAuthorized(req, permission) {
  const db = await readDb();
  const identity = resolveIdentity(req, db);
  if (!identity.ok) return identity;
  if (typeof permission === "string" && !hasPermission(identity.value, permission)) {
    return { ok: false, status: 403, errors: ["当前身份没有执行此操作的权限。"] };
  }
  return { ok: true, db, identity: identity.value, proxyIdentity: identity.proxyIdentity };
}

function resolveIdentity(req, db) {
  if (!trustProxyIdentity()) {
    const identity = resolveSession(db, readSessionToken(req));
    if (!identity) return { ok: false, status: 401, errors: ["请先登录。"] };
    return { ok: true, value: identity, proxyIdentity: false };
  }
  const userName = cleanHeader(req.headers?.[APP_CONFIG.proxyUserHeader]);
  const role = cleanHeader(req.headers?.[APP_CONFIG.proxyRoleHeader]);
  if (!userName || userName.length > 100 || !allRoles.includes(role)) {
    return { ok: false, status: 401, errors: [`Trusted proxy identity requires valid ${APP_CONFIG.proxyUserHeader} and ${APP_CONFIG.proxyRoleHeader} headers.`] };
  }
  return {
    ok: true,
    value: { userId: `proxy:${userName.toLowerCase().replace(/[^a-z0-9._:-]+/g, "-").slice(0, 120)}`, userName, role },
    proxyIdentity: true
  };
}

async function publicAuthMutation(req, res, operation, setLoginCookie) {
  const body = await readJson(req);
  return queuedWrite(res, async (db) => {
    const result = operation(db, body);
    if (result.ok && setLoginCookie && result.value?.token) {
      res.setHeader("set-cookie", sessionCookie(result.value.token, req));
      result.value = { user: result.value.user };
    }
    return result;
  });
}

async function queuedWrite(res, operation) {
  const queued = mutationQueue.then(async () => {
    const db = await readDb();
    const result = await operation(db);
    if (!result.ok) return sendJson(res, result.status || 400, { errors: result.errors });
    await writeDb(db);
    return sendJson(res, result.status || 200, result.value);
  });
  mutationQueue = queued.catch(() => undefined);
  return queued;
}

function validateMutationRequest(req) {
  const contentType = String(req.headers?.["content-type"] || "").toLowerCase();
  const mediaType = contentType.split(";", 1)[0].trim();
  if (mediaType !== "application/json") return { ok: false, status: 415, errors: ["Mutations require Content-Type: application/json."] };
  const fetchSite = cleanHeader(req.headers?.["sec-fetch-site"]).toLowerCase();
  if (fetchSite && !["same-origin", "none"].includes(fetchSite)) return { ok: false, status: 403, errors: ["Cross-site mutations are not allowed."] };
  const origin = cleanHeader(req.headers?.origin);
  if (origin && origin !== expectedOrigin(req)) return { ok: false, status: 403, errors: ["Mutation origin does not match this MaintainStuff server."] };
  return { ok: true };
}

function expectedOrigin(req) {
  const useProxy = trustProxyIdentity();
  const host = cleanHeader(useProxy ? req.headers?.["x-forwarded-host"] : req.headers?.host).split(",")[0].trim();
  const forwardedProto = cleanHeader(req.headers?.["x-forwarded-proto"]).split(",")[0].trim();
  const protocol = useProxy && forwardedProto ? forwardedProto : req.socket?.encrypted ? "https" : "http";
  return `${protocol}://${host}`;
}

function filterExportRows(db, collectionKey, params) {
  const archive = params.get("archive") || "all";
  const terms = (params.get("search") || "").toLowerCase().split(/\s+/).filter(Boolean);
  const field = params.get("filterField") || "";
  const expected = params.get("filterValue") || "";
  const secondField = params.get("filterField2") || "";
  const secondExpected = params.get("filterValue2") || "";
  const sortField = params.get("sortField") || "";
  const direction = params.get("direction") === "desc" ? -1 : 1;
  const allowedFields = new Set(["id", "createdAt", "updatedAt", "archivedAt", ...getCollectionConfig(collectionKey).fields.map((item) => item.name)]);
  const secondAllowed = collectionKey === "assets" && field && expected &&
    secondaryFilterFields(getCollectionConfig(collectionKey).filters.map((name) => ({ name })), field).some((item) => item.name === secondField);
  const rows = (db[collectionKey] || []).filter((row) => {
    if (archive === "active" && row.archivedAt) return false;
    if (archive === "archived" && !row.archivedAt) return false;
    const haystack = recordSearchText(db, APP_CONFIG.collections, row).toLowerCase();
    if (terms.some((term) => !haystack.includes(term))) return false;
    if (field && expected && allowedFields.has(field) && !matchesFilterValue(row, field, expected)) return false;
    if (secondAllowed && secondExpected && !matchesFilterValue(row, secondField, secondExpected)) return false;
    return true;
  });
  if (sortField && allowedFields.has(sortField)) rows.sort((left, right) => compareRecords(left, right, sortField, direction === -1 ? "desc" : "asc"));
  return rows;
}

function decodePathId(value) {
  try {
    return { ok: true, value: decodeURIComponent(value) };
  } catch {
    return { ok: false, errors: ["Record id is not valid URL encoding."] };
  }
}

function maxImportMb() {
  const configured = Number(process.env[APP_CONFIG.maxImportMbEnv] || APP_CONFIG.defaultMaxImportMb);
  return Number.isFinite(configured) && configured >= 1 && configured <= 1024 ? configured : APP_CONFIG.defaultMaxImportMb;
}

function maxImportBytes() {
  return Math.floor(maxImportMb() * 1024 * 1024);
}

function importLimitMessage() {
  return `Request body exceeds the ${maxImportMb()} MiB import limit configured by ${APP_CONFIG.maxImportMbEnv}.`;
}

function trustProxyIdentity() {
  return String(process.env[APP_CONFIG.trustProxyIdentityEnv] || "").toLowerCase() === "true";
}

function cleanHeader(value) {
  return Array.isArray(value) ? String(value[0] || "").trim() : String(value || "").trim();
}

function download(res, filename, contentType, body) {
  res.writeHead(200, {
    "content-type": `${contentType}; charset=utf-8`,
    "content-disposition": `attachment; filename="${filename}"`,
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  res.end(body);
}

function requestError(status, publicMessage) {
  const error = new Error(publicMessage);
  error.status = status;
  error.publicMessage = publicMessage;
  return error;
}

function maintenanceWriteDenied(db, identity, completedDate) {
  const backfill = typeof completedDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(completedDate) && completedDate < todayIso(db);
  const key = backfill ? "backfill:maintenanceRecords" : "create:maintenanceRecords";
  if (!hasPermission(identity, key)) return scopeDenied(backfill ? "当前身份没有补录历史维护记录的权限。" : "当前身份没有新增当天维护记录的权限。");
  return null;
}

function scopeDenied(message = "该记录不在你的管理范围内。") {
  return { ok: false, status: 403, errors: [message] };
}

function referencesInScope(db, identity, body) {
  for (const [field, collection] of [["assetId", "assets"], ["workOrderId", "workOrders"], ["followUpWorkOrderId", "workOrders"], ["preventiveScheduleId", "preventiveSchedules"], ["partId", "parts"]]) {
    if (!body?.[field]) continue;
    const row = (db[collection] || []).find((item) => item.id === body[field]);
    if (!canAccessRecord(db, identity, collection, row, collection === "parts" ? "read" : "write")) return false;
  }
  return true;
}
