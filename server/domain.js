import { APP_CONFIG } from "./config.js";
import { assetRemovalCounts, defaultPermissionsForRole, isPermissionLevel, isPersistablePermissionKey, normalizePersistedPermissions, sortPermissionLevels } from "../public/contracts.js";
import { normalizeAccessScope } from "./scope.js";

const isoDatePattern = /^\d{4}-\d{2}-\d{2}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const safeIdPattern = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const activityEntityTypes = new Set(["workspace", ...APP_CONFIG.collections.map((collection) => collection.key)]);

export function nowIso() {
  return new Date().toISOString();
}

export function todayIso(stateOrTimezone = null, clock = new Date()) {
  const timeZone = typeof stateOrTimezone === "string" ? stateOrTimezone : stateOrTimezone?.workspace?.timezone || "UTC";
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(clock);
  const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return `${value.year}-${value.month}-${value.day}`;
}

export function uid(prefix = "id") {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

export function clean(value) {
  return String(value ?? "").trim();
}

export function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

export function publicConfig() {
  const { seeds: _seeds, ...config } = APP_CONFIG;
  return clone(config);
}

export function collectionKeys() {
  return APP_CONFIG.collections.map((collection) => collection.key);
}

export function getCollectionConfig(key) {
  const config = APP_CONFIG.collections.find((collection) => collection.key === key);
  if (!config) throw new Error(`Unknown collection: ${key}`);
  return config;
}

export function createDefaultState() {
  const state = clone(APP_CONFIG.seeds);
  for (const collection of APP_CONFIG.collections) {
    state[collection.key] = Array.isArray(state[collection.key]) ? state[collection.key] : [];
  }
  state.activity = Array.isArray(state.activity) ? state.activity : [];
  state.users = Array.isArray(state.users) ? state.users : [];
  state.authSessions = Array.isArray(state.authSessions) ? state.authSessions : [];
  state.permissionProfiles ||= defaultPermissionProfiles();
  state.permissionProfileNotes ||= {};
  state.workspace ||= { id: `workspace_${APP_CONFIG.slug}` };
  state.session ||= { userId: "usr_local", userName: "Local Admin", role: "Administrator" };
  return state;
}

export function normalizeState(input) {
  const base = createDefaultState();
  const source = input && typeof input === "object" ? clone(input) : {};
  const state = { ...base, ...source };
  state.workspace = { ...base.workspace, ...(source.workspace || {}) };
  state.session = { ...base.session, ...(source.session || {}) };
  for (const collection of APP_CONFIG.collections) {
    state[collection.key] = Array.isArray(source[collection.key]) ? source[collection.key] : base[collection.key];
  }
  state.assets = state.assets.map((asset) => ({ ...asset, factory: clean(asset.factory), workshop: clean(asset.workshop) }));
  state.activity = Array.isArray(source.activity) ? source.activity : base.activity;
  state.users = Array.isArray(source.users) ? source.users.map((user) => {
    const legacyOwner = user?.level === "A1" && user?.role === "Administrator" && user?.approvedBy === "self";
    return legacyOwner ? { ...user, level: "A4", systemOwner: true, accessScope: normalizeAccessScope(user.accessScope) } : { ...user, systemOwner: Boolean(user?.systemOwner), accessScope: normalizeAccessScope(user?.accessScope) };
  }) : base.users;
  state.authSessions = Array.isArray(source.authSessions) ? source.authSessions : [];
  const defaults = defaultPermissionProfiles();
  const supplied = source.permissionProfiles && typeof source.permissionProfiles === "object" && !Array.isArray(source.permissionProfiles) ? source.permissionProfiles : {};
  const levels = sortPermissionLevels([...new Set([...Object.keys(defaults), ...Object.keys(supplied).filter(isPermissionLevel)])]);
  state.permissionProfiles = Object.fromEntries(levels.map((level) => [level,
    Array.isArray(supplied[level]) ? normalizePersistedPermissions(supplied[level]) : defaults[level]
  ]));
  const suppliedNotes = source.permissionProfileNotes && typeof source.permissionProfileNotes === "object" && !Array.isArray(source.permissionProfileNotes) ? source.permissionProfileNotes : {};
  state.permissionProfileNotes = Object.fromEntries(levels.map((level) => [level, typeof suppliedNotes[level] === "string" ? suppliedNotes[level].trim().slice(0, 500) : ""]));
  delete state.analytics;
  delete state.config;
  delete state.product;
  delete state.exportedAt;
  delete state.inspectionMedia;
  return state;
}

export function activeRows(state, collectionKey) {
  return (state[collectionKey] || []).filter((row) => !row.archivedAt);
}

function defaultPermissionProfiles() {
  return Object.fromEntries(Object.entries({ A1: "Administrator", A2: "Maintenance manager", A3: "Planner", A4: "Technician", A5: "Viewer" }).map(([level, role]) => [level, defaultPermissionsForRole(role)]));
}

export function addActivity(state, action, entityType, entityId, metadata = {}) {
  state.activity.unshift({
    id: uid("act"),
    actor: state.session?.userName || "Local Admin",
    action,
    entityType,
    entityId,
    metadata,
    createdAt: nowIso()
  });
}

export function validateWorkspace(input) {
  const value = {};
  const errors = [];
  const validationState = createDefaultState();
  for (const field of APP_CONFIG.workspaceFields) {
    value[field.name] = normalizeField(field, input?.[field.name], null, validationState, errors);
    validateRequired(field, value[field.name], errors);
  }
  if (Array.isArray(value.sites) && new Set(value.sites.map((site) => site.toLowerCase())).size !== value.sites.length) {
    errors.push("Sites must be unique.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: value.timezone }).format(new Date());
  } catch {
    errors.push("Operating timezone must be a valid IANA timezone.");
  }
  return result(errors, value);
}

export function updateWorkspace(state, patch) {
  const validation = validateWorkspace({ ...state.workspace, ...patch });
  if (!validation.ok) return validation;
  const removedSites = (state.workspace.sites || []).filter((site) => !validation.value.sites.includes(site));
  for (const site of removedSites) {
    const dependent = ["assets", "parts"].flatMap((key) => activeRows(state, key).filter((row) => row.site === site));
    if (dependent.length) return result([`Site ${site} is still assigned to ${dependent.length} active record${dependent.length === 1 ? "" : "s"}.`]);
  }
  state.workspace = { ...state.workspace, ...validation.value, updatedAt: nowIso() };
  addActivity(state, "updated workspace settings", "workspace", state.workspace.id, { organizationName: state.workspace.organizationName });
  return result([], shapeState(state));
}

export function validateSession(input) {
  const value = {};
  const errors = [];
  const validationState = createDefaultState();
  for (const field of APP_CONFIG.sessionFields || []) {
    value[field.name] = normalizeField(field, input?.[field.name], null, validationState, errors);
    validateRequired(field, value[field.name], errors);
  }
  return result(errors, value);
}

export function updateSession(state, patch) {
  const validation = validateSession({ ...state.session, ...patch });
  if (!validation.ok) return validation;
  state.session = { ...state.session, ...validation.value };
  addActivity(state, "updated local operator", "workspace", state.workspace.id, { role: state.session.role });
  return result([], shapeState(state));
}

export function validateEntity(state, collectionKey, input, existing = null, options = {}) {
  const collection = getCollectionConfig(collectionKey);
  const errors = [];
  const value = {};
  for (const field of collection.fields) {
    const hasInput = input && Object.hasOwn(input, field.name);
    const protectedValue = existing && (field.computed || field.generated) && !options.importing;
    const raw = protectedValue ? existing[field.name] : hasInput ? input[field.name] : existing?.[field.name] ?? field.default ?? "";
    value[field.name] = normalizeField(field, raw, collectionKey, state, errors, existing, options);
    if (!(options.importing && collectionKey === "assets" && ["factory", "workshop"].includes(field.name))) validateRequired(field, value[field.name], errors);
    if (field.unique && !isEmptyValue(value[field.name])) {
      const duplicate = activeRows(state, collectionKey).find((row) => row.id !== existing?.id && comparable(row[field.name]) === comparable(value[field.name]));
      if (duplicate) errors.push(`${field.label} must be unique.`);
    }
  }
  applyDerivedFields(collectionKey, value, existing, options);
  validateDomainRules(state, collectionKey, value, existing, errors);
  return result(errors, value);
}

export function createEntity(state, collectionKey, input, options = {}) {
  const collection = getCollectionConfig(collectionKey);
  const candidate = { ...(input || {}) };
  if (collectionKey === "assets") delete candidate.inspectionTemplate;
  if (collectionKey === "inspections" && !options.inspectionSubmission) delete candidate.inspectionAnswers;
  if (collectionKey === "workOrders" && !options.maintenanceReport) {
    delete candidate.maintenancePlanVersion;
    delete candidate.adHocMaintenance;
    for (const key of ["historicalBackfill", "backfillRecordedBy", "backfillBasis", "backfillRequestId"]) delete candidate[key];
  }
  if (collectionKey === "preventiveSchedules") candidate.planVersion = nowIso();
  if (collectionKey === "assets" && !clean(candidate.assetTag)) candidate.assetTag = nextAssetTag(state);
  if (collectionKey === "workOrders" && !options.allowPlannedStatus && candidate.status && candidate.status !== "Requested") {
    return result(["New work orders must begin in Requested status."]);
  }
  if (collectionKey === "workOrders" && !clean(candidate.number)) candidate.number = nextWorkOrderNumber(state);
  if (collectionKey === "workOrders") {
    candidate.laborCost = 0;
    candidate.partsCost = 0;
    if (candidate.actualHours === "" || candidate.actualHours === undefined) candidate.actualHours = 0;
    if (candidate.downtimeHours === "" || candidate.downtimeHours === undefined) candidate.downtimeHours = 0;
  }
  if (collectionKey === "parts") candidate.status = derivePartStatus(candidate);
  if (collectionKey === "inspections") candidate.followUpWorkOrderId = "";
  const validation = validateEntity(state, collectionKey, candidate);
  if (!validation.ok) return validation;
  const maintenanceDetails = collectionKey === "preventiveSchedules" ? validateMaintenanceDetails(candidate) : result([], {});
  if (!maintenanceDetails.ok) return maintenanceDetails;
  const timestamp = nowIso();
  const row = {
    id: uid(collection.prefix),
    ...validation.value,
    ...maintenanceDetails.value,
    ...(collectionKey === "workOrders" ? { partsUsed: [] } : {}),
    archivedAt: null,
    createdAt: timestamp,
    updatedAt: timestamp
  };
  state[collectionKey].push(row);
  if (collectionKey === "workOrders") state.workspace.nextWorkOrderNumber = Number(state.workspace.nextWorkOrderNumber) + 1;
  if (collectionKey === "meterReadings") synchronizeAssetMeter(state, row);
  addActivity(state, `created ${collection.singular.toLowerCase()}`, collectionKey, row.id, rowSummary(collection, row));
  return result([], shapeState(state), 201);
}

export function updateEntity(state, collectionKey, id, input) {
  if (collectionKey === "workOrders") {
    input = { ...(input || {}) };
    for (const key of ["historicalBackfill", "backfillRecordedBy", "backfillBasis", "backfillRequestId"]) delete input[key];
  }
  const collection = getCollectionConfig(collectionKey);
  const row = findRow(state, collectionKey, id);
  if (!row) return result([`${collection.singular} was not found.`], null, 404);
  if (collectionKey === "workOrders" && input && Object.hasOwn(input, "number") && clean(input.number) !== row.number) {
    return result(["Work-order number cannot be changed after creation."]);
  }
  if (collectionKey === "workOrders" && input && Object.hasOwn(input, "status") && input.status !== row.status) {
    return result(["Work-order status can only be changed with workflow actions."]);
  }
  const validation = validateEntity(state, collectionKey, input, row);
  if (!validation.ok) return validation;
  const hasMaintenanceDetails = collectionKey === "preventiveSchedules" && maintenanceDetailKeys.some((key) => Object.hasOwn(input || {}, key));
  const maintenanceDetails = hasMaintenanceDetails ? validateMaintenanceDetails({ ...row, ...input }) : result([], {});
  if (!maintenanceDetails.ok) return maintenanceDetails;
  Object.assign(row, validation.value, maintenanceDetails.value, { updatedAt: nowIso() });
  if (collectionKey === "preventiveSchedules") row.planVersion = row.updatedAt;
  if (collectionKey === "meterReadings") synchronizeAssetMeter(state, row);
  addActivity(state, `updated ${collection.singular.toLowerCase()}`, collectionKey, row.id, rowSummary(collection, row));
  return result([], shapeState(state));
}

export function saveInspectionTemplate(state, asset, input) {
  if (asset.archivedAt) return result(["已归档设备不能新增点检事项。"], null, 409);
  if ((asset.inspectionTemplate?.revision || "") !== input.revision) return result(["模板已变化，请刷新后重试。"], null, 409);
  const errors = [];
  const timestamp = nowIso();
  const template = normalizeInspectionTemplate({ name: input.name, revision: uid("check"), items: input.items }, errors);
  if (errors.length) return result(errors);
  asset.inspectionTemplate = template;
  asset.updatedAt = timestamp;
  addActivity(state, "updated inspection template", "assets", asset.id, { itemCount: template.items.length });
  return result([], shapeState(state));
}

export function recordInspection(state, asset, input) {
  const template = asset.inspectionTemplate;
  if (asset.archivedAt || !template?.items?.length || input.revision !== template.revision) {
    return result(["设备的点检事项不可用或已更新，请重新打开表单。"], null, 409);
  }
  if (!validDate(input.inspectionDate) || input.inspectionDate > todayIso(state)) return result(["请选择有效的点检日期，不能晚于今天。"]);
  if (!Array.isArray(input.items) || input.items.length !== template.items.length) return result(["请填写模板中的所有点检项。"]);
  const answers = template.items.map((item, index) => ({
    ...item, status: input.items[index]?.status, answer: input.items[index]?.answer, photos: input.items[index]?.photos
  }));
  const abnormal = answers.filter((item) => item.status === "abnormal");
  return createEntity(state, "inspections", {
    assetId: asset.id, template: template.name, inspectionDate: input.inspectionDate, inspector: state.session.userName,
    result: abnormal.length ? "Fail" : "Pass", score: Math.round((1 - abnormal.length / answers.length) * 100),
    failedChecks: abnormal.map((item) => item.question).join("；").slice(0, 2000), inspectionAnswers: answers
  }, { inspectionSubmission: true });
}

export function editInspectionRecord(state, row, input) {
  if (row.archivedAt) return result(["请先恢复此点检记录。"], null, 409);
  if (!Array.isArray(input?.items) || input.items.length !== row.inspectionAnswers.length) return result(["请填写所有点检项。"]);
  const errors = [];
  const answers = normalizeInspectionItems(row.inspectionAnswers.map((item, index) => ({
    ...item, status: input.items[index]?.status, answer: input.items[index]?.answer
  })), true, errors);
  if (errors.length) return result(errors);
  const abnormal = answers.filter(item => item.status === "abnormal");
  Object.assign(row, {
    inspectionAnswers: answers, result: abnormal.length ? "Fail" : "Pass",
    score: Math.round((1 - abnormal.length / answers.length) * 100),
    failedChecks: abnormal.map(item => item.question).join("；").slice(0, 2000), updatedAt: nowIso()
  });
  addActivity(state, "updated inspection", "inspections", row.id, { result: row.result });
  return result([], shapeState(state));
}

function normalizeInspectionTemplate(raw, errors) {
  if (raw === null || raw === undefined || raw === "") return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name || name.length > 160 || !safeId(raw.revision)) errors.push("点检事项名称或版本无效。");
  return { name, revision: raw.revision, items: normalizeInspectionItems(raw.items, false, errors) };
}

function normalizeInspectionItems(items, answers, errors) {
  if (!Array.isArray(items) || !items.length || items.length > 30) {
    errors.push("点检需要 1–30 个检查项。");
    return [];
  }
  return items.map((item, index) => {
    const question = clean(item?.question);
    const standard = clean(item?.standard);
    if (!question || question.length > 300 || standard.length > 1500) errors.push(`第 ${index + 1} 项问题或标准无效。`);
    const photos = (field, max) => {
      const source = item?.[field] ?? [];
      if (!Array.isArray(source) || source.length > max) { errors.push(`第 ${index + 1} 项照片数量无效。`); return []; }
      return source.map((photo) => {
        if (typeof photo?.id !== "string" || !/^[a-f0-9]{64}$/.test(photo.id) || typeof photo.note !== "string" || photo.note.length > 500) errors.push(`第 ${index + 1} 项照片编号或备注无效。`);
        return { id: photo?.id, note: photo?.note };
      });
    };
    const value = { question, standard, referencePhotos: photos("referencePhotos", 1) };
    if (!answers) return value;
    const answer = clean(item?.answer);
    const status = item?.status;
    if (!["normal", "abnormal"].includes(status) || answer.length > 2000) errors.push(`第 ${index + 1} 项请选择正常或异常，观察记录最多 2000 字。`);
    return { ...value, status, answer, photos: photos("photos", 3) };
  });
}

export function recordMaintenanceWork(state, schedule, input) {
  const asset = findRow(state, "assets", schedule.assetId);
  if (schedule.archivedAt || schedule.status !== "Active" || !asset || asset.archivedAt) {
    return result(["维护计划或设备已停用。"], null, 409);
  }
  const open = activeRows(state, "workOrders").filter((work) => work.preventiveScheduleId === schedule.id && !["Completed", "Cancelled"].includes(work.status));
  const current = open[0];
  const dueDate = current?.dueDate || schedule.nextDueDate;
  const today = todayIso(state);
  const completedDate = clean(input.completedDate);
  const resolution = clean(input.resolution);
  if (open.length > 1 || !dueDate || dueDate !== input.dueDate || (schedule.lastDueDate || "") !== input.lastDueDate ||
      (schedule.planVersion || schedule.updatedAt || schedule.createdAt) !== input.planVersion) {
    return result(["当前任务已变化或已登记，请刷新后重试。"], null, 409);
  }
  const reportError = maintenanceReportError(state, completedDate, resolution, today);
  if (reportError) return result([reportError]);
  if (schedule.lastDueDate && completedDate < schedule.lastDueDate) {
    return result([`实际维护日期不能早于此计划上次完成日期（${schedule.lastDueDate}）。`]);
  }
  if (schedule.lastDueDate === completedDate && dueDate > completedDate) {
    return result([`此计划已在 ${completedDate} 完成过一次。下一次计划日期是 ${dueDate}。同一天额外做的维护可以登记为临时维护。`]);
  }
  const technician = clean(input.technician) || state.session.userName;
  const fields = {
    status: "Completed", technician, startedDate: completedDate, completedDate, resolution,
    maintenancePlanVersion: schedule.planVersion || schedule.updatedAt || schedule.createdAt,
    images: input.images ?? []
  };
  const nextDueDate = schedule.planMode === "date" ? dueDate : nextRecordedMaintenanceDate(schedule, completedDate);
  if (current) {
    const candidate = validateEntity(state, "workOrders", fields, { ...current, maintenancePlanVersion: fields.maintenancePlanVersion });
    if (!candidate.ok) return candidate;
    Object.assign(current, candidate.value, { updatedAt: nowIso() });
    addActivity(state, "completed maintenance work", "workOrders", current.id, { number: current.number });
  } else {
    const created = createEntity(state, "workOrders", {
      ...fields, title: schedule.name, assetId: asset.id, preventiveScheduleId: schedule.id,
      workType: "Preventive", priority: "Medium", requester: state.session.userName,
      requestedDate: completedDate < dueDate ? completedDate : dueDate, dueDate,
      estimatedHours: 0, downtimeHours: 0
    }, { allowPlannedStatus: true, maintenanceReport: true });
    if (!created.ok) return created;
  }
  schedule.planVersion ||= fields.maintenancePlanVersion;
  schedule.lastDueDate = completedDate;
  schedule.nextDueDate = nextDueDate;
  if (schedule.planMode === "date") schedule.status = "Retired";
  schedule.updatedAt = nowIso();
  return result([], shapeState(state), current ? 200 : 201);
}

export function recordAdHocMaintenance(state, assetId, input) {
  const asset = findRow(state, "assets", assetId);
  if (!asset || asset.archivedAt) return result(["请选择在用设备。"], null, 409);
  const completedDate = clean(input.completedDate);
  const resolution = clean(input.resolution);
  const reportError = maintenanceReportError(state, completedDate, resolution);
  if (reportError) return result([reportError]);
  return createEntity(state, "workOrders", {
    assetId, title: "临时维护", workType: "Preventive", priority: "Medium", status: "Completed",
    requester: state.session.userName, technician: clean(input.technician) || state.session.userName,
    requestedDate: completedDate, dueDate: completedDate, startedDate: completedDate, completedDate,
    resolution, estimatedHours: 0, adHocMaintenance: true, images: input.images ?? []
  }, { allowPlannedStatus: true, maintenanceReport: true });
}

export function recordHistoricalMaintenance(state, schedule, input) {
  const date = clean(input.completedDate);
  const requestId = clean(input.requestId);
  if (!schedule || schedule.archivedAt) return result(["请选择有效的维护事项。"]);
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(requestId)) return result(["补录请求标识无效，请重新打开表单。"]);
  const existing = state.workOrders.find(row => row.backfillRequestId === requestId);
  if (existing) {
    if (existing.preventiveScheduleId !== schedule.id || existing.completedDate !== date || existing.resolution !== clean(input.resolution)) return result(["此请求已保存，请核对已有记录。"], null, 409);
    return result([], shapeState(state));
  }
  const error = maintenanceReportError(state, date, clean(input.resolution));
  if (error) return result([error]);
  if (activeRows(state, "workOrders").some(row => row.assetId === schedule.assetId && row.preventiveScheduleId === schedule.id && row.completedDate === date && row.status === "Completed")) return result(["该设备、维护事项和日期已有维护记录，请先核对，避免重复补录。"], null, 409);
  return createEntity(state, "workOrders", {
    assetId: schedule.assetId, preventiveScheduleId: schedule.id, title: schedule.name,
    workType: "Preventive", priority: "Medium", status: "Completed", requester: state.session.userName,
    technician: clean(input.technician) || state.session.userName, requestedDate: date, dueDate: date, startedDate: date, completedDate: date,
    resolution: clean(input.resolution), estimatedHours: 0, images: input.images || [],
    maintenancePlanVersion: schedule.planVersion || schedule.updatedAt || schedule.createdAt,
    historicalBackfill: true, backfillRecordedBy: state.session.userName, backfillRequestId: requestId
  }, { allowPlannedStatus: true, maintenanceReport: true });
}

function maintenanceReportError(state, completedDate, resolution, today = todayIso(state)) {
  if (!validDate(completedDate)) return "请选择有效的实际维护日期。";
  if (!resolution) return "请填写至少一项实际维护内容。";
  if (completedDate > today) return `实际维护日期不能选未来。工作区今天是 ${today}（${state.workspace.timezone || "UTC"}）。`;
  return "";
}

function nextRecordedMaintenanceDate(schedule, completedDate) {
  const count = Number(schedule.intervalCount);
  const unit = schedule.intervalUnit;
  if (!count || !unit) return addDays(completedDate, Number(schedule.intervalDays));
  if (unit === "day" || unit === "week") return addDays(completedDate, count * (unit === "week" ? 7 : 1));
  const date = new Date(`${completedDate}T12:00:00Z`);
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + count * ({ month: 1, quarter: 3, year: 12 }[unit] || 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, lastDay));
  return date.toISOString().slice(0, 10);
}

const maintenanceDetailKeys = ["component", "planMode", "intervalCount", "intervalUnit", "recommendedPeople", "estimatedMinutes", "steps", "tools", "consumables", "safetyNotes", "acceptanceCriteria", "videoUrl"];

function validateMaintenanceDetails(input) {
  if (!maintenanceDetailKeys.some((key) => Object.hasOwn(input || {}, key))) return result([], {});
  const errors = [];
  const planMode = clean(input.planMode) || "recurring";
  if (!["recurring", "date"].includes(planMode)) errors.push("Maintenance plan mode is invalid.");
  const intervalCount = Number(input.intervalCount);
  const intervalUnit = clean(input.intervalUnit);
  if (planMode === "recurring" && (!Number.isInteger(intervalCount) || intervalCount < 1 || intervalCount > 3650)) errors.push("Maintenance interval count must be a whole number between 1 and 3650.");
  if (planMode === "recurring" && !["day", "week", "month", "quarter", "year"].includes(intervalUnit)) errors.push("Maintenance interval unit is invalid.");
  const rawSteps = Array.isArray(input.steps) ? input.steps : [];
  if (!rawSteps.length || rawSteps.length > 50) errors.push("Maintenance requires between 1 and 50 operation steps.");
  const steps = rawSteps.slice(0, 50).map((step, index) => {
    const text = clean(step?.text);
    if (!text) errors.push(`Maintenance step ${index + 1} requires instructions.`);
    if (text.length > 1000) errors.push(`Maintenance step ${index + 1} must be 1000 characters or fewer.`);
    const images = [...new Set((Array.isArray(step?.images) ? step.images : []).map(clean).filter(Boolean))];
    if (images.length > 8) errors.push(`Maintenance step ${index + 1} supports no more than 8 images.`);
    for (const image of images) if (!isSafeImageReference(image)) errors.push(`Maintenance step ${index + 1} contains an invalid or oversized image.`);
    return { text, images };
  });
  const shortText = (key, limit) => {
    const value = clean(input[key]);
    if (value.length > limit) errors.push(`${key} must be ${limit} characters or fewer.`);
    return value;
  };
  const recommendedPeople = input.recommendedPeople === "" || input.recommendedPeople === undefined ? "" : Number(input.recommendedPeople);
  const estimatedMinutes = input.estimatedMinutes === "" || input.estimatedMinutes === undefined ? "" : Number(input.estimatedMinutes);
  if (recommendedPeople !== "" && (!Number.isInteger(recommendedPeople) || recommendedPeople < 1 || recommendedPeople > 100)) errors.push("Recommended people must be a whole number between 1 and 100.");
  if (estimatedMinutes !== "" && (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 100000)) errors.push("Estimated minutes must be a positive whole number.");
  const videoUrl = clean(input.videoUrl);
  if (videoUrl && !/^https?:\/\//.test(videoUrl)) errors.push("Video URL must begin with http:// or https://.");
  return result(errors, {
    component: shortText("component", 100),
    planMode,
    intervalCount: planMode === "recurring" ? intervalCount : "",
    intervalUnit: planMode === "recurring" ? intervalUnit : "",
    recommendedPeople,
    estimatedMinutes,
    steps,
    tools: shortText("tools", 2000),
    consumables: shortText("consumables", 2000),
    safetyNotes: shortText("safetyNotes", 3000),
    acceptanceCriteria: shortText("acceptanceCriteria", 3000),
    videoUrl
  });
}

export function archiveEntity(state, collectionKey, id) {
  const collection = getCollectionConfig(collectionKey);
  const row = findRow(state, collectionKey, id);
  if (!row) return result([`${collection.singular} was not found.`], null, 404);
  const dependent = findActiveDependent(state, collectionKey, id);
  if (dependent) {
    return result([`${collection.singular} cannot be archived while active ${dependent.collection.singular.toLowerCase()} “${dependent.label}” references it.`]);
  }
  row.archivedAt = nowIso();
  row.updatedAt = nowIso();
  addActivity(state, `archived ${collection.singular.toLowerCase()}`, collectionKey, row.id, rowSummary(collection, row));
  return result([], shapeState(state));
}

export function purgeAsset(state, asset, input) {
  if (!asset?.name || input?.name !== asset.name || input.assetTag !== asset.assetTag)
    return result(["设备名称或资产标签不匹配，请重新确认。"], null, 409);
  const counts = assetRemovalCounts(state, asset);
  if (Object.keys(counts).some(key => counts[key] !== input.counts?.[key]))
    return result(["关联数据已变化，请刷新后重新确认。"], null, 409);
  const deletedAt = nowIso();
  const logged = new Set(state.activity.map(event => event.entityType + ":" + event.entityId));
  for (const key of Object.keys(counts)) {
    if (key === "inspectionItems") continue;
    state[key] = state[key].filter(row => {
      if (row.assetId !== asset.id) return true;
      if (logged.has(key + ":" + row.id)) addActivity(state, "deleted with asset", key, row.id, { assetId: asset.id, deletedAt });
      return false;
    });
  }
  state.assets = state.assets.filter(row => row.id !== asset.id);
  addActivity(state, "deleted asset", "assets", asset.id, { name: asset.name, assetTag: asset.assetTag, counts, deletedAt });
  return result([], shapeState(state));
}

export function deleteEntity(state, collectionKey, id) {
  if (!['parts', 'assetSpareParts', 'repairRecords'].includes(collectionKey)) {
    return result(['Permanent deletion is not supported for this record type.'], null, 405);
  }
  const collection = getCollectionConfig(collectionKey);
  const index = (state[collectionKey] || []).findIndex((row) => row.id === id);
  if (index < 0) return result([`${collection.singular} was not found.`], null, 404);
  const row = state[collectionKey][index];
  const timestamp = nowIso();

  if (collectionKey === 'parts') {
    for (const workOrder of state.workOrders || []) {
      workOrder.partsUsed = (workOrder.partsUsed || []).map((usage) => usage.partId === id
        ? { ...usage, partName: usage.partName || row.name, partSku: usage.partSku || row.sku }
        : usage);
    }
    const linkedAssets = (state.assetSpareParts || []).filter((link) => link.partId === id).length;
    state.assetSpareParts = (state.assetSpareParts || []).filter((link) => link.partId !== id);
    state.parts.splice(index, 1);
    addActivity(state, 'deleted part', 'parts', id, { sku: row.sku, name: row.name, removedAssetLinks: linkedAssets, deletedAt: timestamp });
  } else if (collectionKey === 'repairRecords') {
    state.repairRecords.splice(index, 1);
    addActivity(state, 'deleted repair record', 'repairRecords', id, { title: row.title, assetId: row.assetId, deletedAt: timestamp });
  } else {
    state.assetSpareParts.splice(index, 1);
    const part = (state.parts || []).find((item) => item.id === row.partId);
    const asset = (state.assets || []).find((item) => item.id === row.assetId);
    addActivity(state, 'removed part from asset', 'assetSpareParts', id, { partId: row.partId, part: part?.name || row.partId, assetId: row.assetId, asset: asset?.name || row.assetId, deletedAt: timestamp });
  }
  return result([], shapeState(state));
}

export function restoreEntity(state, collectionKey, id) {
  const collection = getCollectionConfig(collectionKey);
  const row = (state[collectionKey] || []).find((item) => item.id === id);
  if (!row) return result([`${collection.singular} was not found.`], null, 404);
  if (!row.archivedAt) return result([`${collection.singular} is already active.`]);
  const validation = validateEntity(state, collectionKey, row, row);
  if (!validation.ok) return result([`Restore blocked: ${validation.errors.join(" ")}`]);
  Object.assign(row, validation.value, { archivedAt: null, updatedAt: nowIso() });
  addActivity(state, `restored ${collection.singular.toLowerCase()}`, collectionKey, row.id, rowSummary(collection, row));
  return result([], shapeState(state));
}

export function applyWorkflowAction(state, actionKey, payload = {}) {
  const action = APP_CONFIG.actions.find((item) => item.key === actionKey);
  if (!action) return result(["Workflow action is not supported."], null, 404);
  const priorPartOperation = findPriorPartOperation(state, action, payload);
  if (priorPartOperation) {
    if (!priorPartOperation.ok) return priorPartOperation;
    return result([], shapeState(state));
  }
  const collection = getCollectionConfig(action.collection);
  const row = findRow(state, action.collection, clean(payload.id));
  if (!row) return result([`${collection.singular} was not found.`], null, 404);
  const actionInput = validateActionFields(state, action, payload);
  if (!actionInput.ok) return actionInput;
  const actionPayload = actionInput.value;
  const status = actionStatus(action.collection, row);
  if (action.allowedStatuses && !action.allowedStatuses.includes(status)) {
    return result([`${action.label} is not available while ${collection.singular.toLowerCase()} status is ${status}.`]);
  }
  let outcome = null;
  if (action.type === "assetStatus") row.status = action.value;
  else if (action.type === "workOrderStatus") row.status = action.value;
  else if (action.type === "scheduleStatus") row.status = action.value;
  else if (action.type === "startWorkOrder") startWorkOrder(state, row);
  else if (action.type === "holdWorkOrder") holdWorkOrder(row, actionPayload);
  else if (action.type === "completeWorkOrder") completeWorkOrder(state, row, actionPayload);
  else if (action.type === "cancelWorkOrder") cancelWorkOrder(state, row, actionPayload);
  else if (action.type === "issuePartToWork") outcome = issuePartToWorkOrder(state, row, actionPayload.partId, actionPayload.quantity, actionPayload.operationKey);
  else if (action.type === "generatePreventiveWork") outcome = generatePreventiveWork(state, row);
  else if (action.type === "inspectionFollowUp") outcome = raiseInspectionFollowUp(state, row);
  else if (action.type === "restockPart") restockPart(row, actionPayload);
  else if (action.type === "issuePart") outcome = issuePartToWorkOrder(state, findRow(state, "workOrders", actionPayload.workOrderId), row.id, actionPayload.quantity, actionPayload.operationKey);
  else if (action.type === "applyMeter") outcome = applyExistingMeter(state, row);
  else return result(["Workflow action type is not implemented."]);
  if (outcome && !outcome.ok) return outcome;
  if (outcome?.idempotent) return result([], shapeState(state));
  row.updatedAt = nowIso();
  addActivity(state, action.activity, action.collection, row.id, {
    ...rowSummary(collection, row),
    ...actionPayload,
    ...(outcome?.metadata || {})
  });
  return result([], shapeState(state));
}

export function computeAnalytics(state) {
  const metrics = Object.fromEntries(APP_CONFIG.metrics.map((metric) => [metric.key, computeMetric(state, metric)]));
  const workOrders = activeRows(state, "workOrders");
  const priorityQueue = workOrders
    .filter((row) => !["Completed", "Cancelled"].includes(row.status))
    .sort((left, right) => priorityScore(state, right) - priorityScore(state, left) || dateTime(left.dueDate) - dateTime(right.dueDate))
    .slice(0, 8)
    .map((row) => ({ ...clone(row), assetName: relationLabel(state, "assets", row.assetId) }));
  const alerts = buildAlerts(state);
  return {
    metrics,
    primaryBreakdown: countBy(workOrders, "status"),
    priorityQueue,
    alerts,
    activity: [...state.activity].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  };
}

export function shapeState(state) {
  const normalized = normalizeState(state);
  delete normalized.users;
  delete normalized.authSessions;
  return {
    ...clone(normalized),
    analytics: computeAnalytics(normalized),
    config: publicConfig()
  };
}

export function toCsv(rows) {
  const normalizedRows = rows.map((row) => flatten(row));
  const columns = Array.from(normalizedRows.reduce((set, row) => {
    for (const key of Object.keys(row)) set.add(key);
    return set;
  }, new Set()));
  if (!columns.length) return "\n";
  const lines = [columns.map(csvCell).join(",")];
  for (const row of normalizedRows) lines.push(columns.map((column) => csvCell(row[column])).join(","));
  return `${lines.join("\n")}\n`;
}

export function exportSnapshot(state) {
  const snapshot = clone(normalizeState(state));
  delete snapshot.authSessions;
  delete snapshot.users;
  delete snapshot.session.systemOwner;
  delete snapshot.session.effectivePermissions;
  for (const workOrder of snapshot.workOrders || []) {
    workOrder.partsUsed = (workOrder.partsUsed || []).map((usage, index) => ({
      ...usage,
      operationKey: effectiveOperationKey(workOrder.id, usage, index)
    }));
  }
  return { ...snapshot, exportedAt: nowIso(), product: APP_CONFIG.slug, schemaVersion: 3 };
}

export function importSnapshot(state, snapshot) {
  const importActor = { ...state.session };
  const validation = validateSnapshot(snapshot);
  if (!validation.ok) return validation;
  const incoming = validation.value;
  const mergedActivity = mergeActivity(state.activity, incoming.activity);
  if (!mergedActivity.ok) return mergedActivity;
  for (const collectionKey of collectionKeys()) state[collectionKey] = incoming[collectionKey];
  state.workspace = incoming.workspace;
  state.permissionProfiles = importActor.systemOwner ? incoming.permissionProfiles : state.permissionProfiles;
  state.permissionProfileNotes = importActor.systemOwner ? incoming.permissionProfileNotes : state.permissionProfileNotes;
  state.session = { ...state.session, ...incoming.session };
  state.activity = mergedActivity.value;
  const importedSession = state.session;
  state.session = importActor;
  addActivity(state, "imported workspace snapshot", "workspace", state.workspace.id, { product: APP_CONFIG.slug });
  state.session = importedSession;
  return result([], shapeState(state));
}

function normalizeField(field, raw, currentCollection, state, errors, existing = null, options = {}) {
  if (field.type === "inspectionTemplate") return normalizeInspectionTemplate(raw, errors);
  if (field.type === "inspectionAnswers") return Array.isArray(raw) && !raw.length ? [] : normalizeInspectionItems(raw, true, errors);
  if (field.type === "repairImages") {
    if (raw === undefined || raw === null || raw === "") return [];
    if (!Array.isArray(raw)) {
      errors.push(`${field.label} must be an array.`);
      return [];
    }
    if (raw.length > 8) errors.push(`${field.label} supports no more than 8 images.`);
    return raw.slice(0, 8).map((image, index) => {
      if (!image || typeof image !== "object" || Array.isArray(image)) {
        errors.push(`${field.label} image ${index + 1} must include an image and a note.`);
        return { src: "", note: "" };
      }
      const src = typeof image.src === "string" ? image.src.trim() : "";
      const note = typeof image.note === "string" ? image.note.trim() : "";
      if (!src || !isSafeImageReference(src)) errors.push(`${field.label} image ${index + 1} is invalid or exceeds 5 MB.`);
      if (typeof image.note !== "string" || note.length > 500) errors.push(`${field.label} image ${index + 1} note must be 500 characters or fewer.`);
      return { src, note };
    });
  }
  if (field.type === "professionalParameters") {
    if (raw === "" || raw === null || raw === undefined) return [];
    if (!Array.isArray(raw)) {
      errors.push(`${field.label} must be an array.`);
      return [];
    }
    if (raw.length > 30) errors.push(`${field.label} cannot contain more than 30 entries.`);
    const allowedConstraints = new Set(["required", "compatible", "preferred", "reference"]);
    const names = new Set();
    return raw.slice(0, 30).map((item, index) => {
      const name = clean(item?.name);
      const value = clean(item?.value);
      const unit = clean(item?.unit);
      const constraint = clean(item?.constraint) || "reference";
      if (!item || typeof item !== "object" || Array.isArray(item)) errors.push(`${field.label} entry ${index + 1} must be an object.`);
      if (!name || name.length > 80) errors.push(`${field.label} entry ${index + 1} needs a parameter name of 80 characters or fewer.`);
      if (!value || value.length > 160) errors.push(`${field.label} entry ${index + 1} needs a value of 160 characters or fewer.`);
      if (unit.length > 30) errors.push(`${field.label} entry ${index + 1} unit must be 30 characters or fewer.`);
      if (!allowedConstraints.has(constraint)) errors.push(`${field.label} entry ${index + 1} has an invalid constraint.`);
      const comparableName = name.toLocaleLowerCase();
      if (comparableName && names.has(comparableName)) errors.push(`${field.label} cannot repeat parameter name “${name}”.`);
      names.add(comparableName);
      return { name, value, unit, constraint };
    });
  }
  if (field.type === "number") {
    if (raw === null || raw === undefined || (typeof raw === "string" && !raw.trim())) return "";
    if (!["number", "string"].includes(typeof raw)) {
      errors.push(`${field.label} must be a finite number.`);
      return 0;
    }
    const number = Number(raw);
    if (!Number.isFinite(number)) {
      errors.push(`${field.label} must be a finite number.`);
      return 0;
    }
    if (field.min !== undefined && number < field.min) errors.push(`${field.label} must be at least ${field.min}.`);
    if (field.minExclusive !== undefined && number <= field.minExclusive) errors.push(`${field.label} must be greater than ${field.minExclusive}.`);
    if (field.max !== undefined && number > field.max) errors.push(`${field.label} must be no more than ${field.max}.`);
    if (field.integer && !Number.isInteger(number)) errors.push(`${field.label} must be a whole number.`);
    return number;
  }
  if (field.type === "boolean") return raw === true || raw === "true" || raw === "on";
  if (field.type === "tags" || field.type === "multiselect") {
    const values = arrayValue(raw).map(clean).filter(Boolean);
    return [...new Set(values)];
  }
  if (field.type === "select") {
    const value = clean(raw);
    if (value && !field.options.includes(value)) errors.push(`${field.label} must be one of: ${field.options.join(", ")}.`);
    return value;
  }
  if (field.type === "workspaceOption") {
    const value = clean(raw);
    const options = state.workspace?.[field.workspaceField] || [];
    if (value && !options.includes(value)) errors.push(`${field.label} must match an active workspace option.`);
    return value;
  }
  if (field.type === "date") {
    const value = clean(raw);
    if (value && !validDate(value)) {
      errors.push(`${field.label} must be a valid date in YYYY-MM-DD format.`);
    }
    return value;
  }
  if (field.type === "email") {
    const value = clean(raw).toLowerCase();
    if (value && !emailPattern.test(value)) errors.push(`${field.label} must be a valid email address.`);
    return value;
  }
  if (field.type === "url") {
    const value = clean(raw);
    if (value && !isReasonableUrlOrPath(value)) errors.push(`${field.label} must be an http(s) URL or local path.`);
    return value;
  }
  if (field.type === "relation") {
    const value = clean(raw);
    const candidates = options.allowArchivedRelations ? state[field.collection] || [] : activeRows(state, field.collection);
    if (value && !candidates.some((row) => row.id === value)) {
      errors.push(`${field.label} must reference ${options.allowArchivedRelations ? "an existing" : "an active"} ${getCollectionConfig(field.collection).singular.toLowerCase()}.`);
    }
    return value;
  }
  if (field.type === "relationMany") {
    const values = [...new Set(arrayValue(raw).map(clean).filter(Boolean))];
    const candidates = options.allowArchivedRelations ? state[field.collection] || [] : activeRows(state, field.collection);
    const allowed = new Set(candidates.map((row) => row.id));
    const invalid = values.filter((value) => !allowed.has(value));
    if (invalid.length) errors.push(`${field.label} contains inactive or unknown records.`);
    return values;
  }
  const value = clean(raw);
  if (field.maxLength && value.length > field.maxLength) errors.push(`${field.label} must be ${field.maxLength} characters or fewer.`);
  if (field.pattern && value && !new RegExp(field.pattern).test(value)) errors.push(field.patternMessage || `${field.label} has an invalid format.`);
  if (field.generated && existing && value !== clean(existing[field.name])) errors.push(`${field.label} cannot be changed.`);
  return value;
}

function validateRequired(field, value, errors) {
  if (field.required && isEmptyValue(value)) errors.push(`${field.label} is required.`);
}

function applyDerivedFields(collectionKey, value, existing, options = {}) {
  if (collectionKey === "parts") value.status = options.importing ? derivePartStatus({ ...value, status: "" }) : existing?.status === "Discontinued" ? "Discontinued" : derivePartStatus(value);
  if (collectionKey === "workOrders") {
    value.laborCost = roundMoney(value.laborCost || 0);
    value.partsCost = roundMoney(value.partsCost || 0);
  }
}

function validateDomainRules(state, collectionKey, value, existing, errors) {
  if (collectionKey === "assets" && value.installDate && value.warrantyDate && value.warrantyDate < value.installDate) {
    errors.push("Warranty date cannot precede the installation date.");
  }
  if (collectionKey === "repairRecords" && value.repairDate && value.repairDate < value.reportedDate) {
    errors.push("Repair date cannot precede the reported date.");
  }
  if (collectionKey === "workOrders") {
    if (value.requestedDate && value.dueDate && value.dueDate < value.requestedDate) errors.push("Due date cannot precede the requested date.");
    if (value.completedDate && value.startedDate && value.completedDate < value.startedDate) errors.push("Completed date cannot precede the started date.");
    if (value.status === "Completed" && ((!value.maintenancePlanVersion && !value.adHocMaintenance && !(Number(value.actualHours) > 0)) || !clean(value.resolution))) errors.push("Completed work requires labor hours and resolution notes.");
    if (value.status === "Cancelled" && !clean(value.resolution)) errors.push("Cancelled work requires a cancellation reason.");
  }
  if (collectionKey === "preventiveSchedules") {
    const calendar = value.triggerType.includes("Calendar");
    const meter = value.triggerType.includes("meter") || value.triggerType === "Meter";
    if (calendar && (!(Number(value.intervalDays) > 0) || !value.nextDueDate)) errors.push("Calendar schedules require a positive day interval and next due date.");
    if (meter && (!(Number(value.meterInterval) > 0) || !(Number(value.nextMeter) > Number(value.lastMeter)))) errors.push("Meter schedules require a positive interval and next meter above the last meter.");
  }
  if (collectionKey === "inspections" && ["Conditional", "Fail"].includes(value.result) && !clean(value.failedChecks)) {
    errors.push(`${value.result} inspections require failed-check details.`);
  }
  if (collectionKey === "inspections" && value.inspectionAnswers.length &&
      value.result !== (value.inspectionAnswers.some((item) => item.status === "abnormal") ? "Fail" : "Pass")) {
    errors.push("点检结论必须和项目结果一致。");
  }
  if (collectionKey === "assetSpareParts") {
    const duplicate = activeRows(state, "assetSpareParts").find((row) => row.id !== existing?.id && row.assetId === value.assetId && row.partId === value.partId);
    if (duplicate) errors.push("This spare part is already linked to the selected asset.");
    if (value.installationImages.length > 8) errors.push("An asset spare-part link supports no more than 8 installation images.");
    for (const image of value.installationImages) if (!isSafeImageReference(image)) errors.push("Installation images must be supported local images or high-quality uploads under 5 MB.");
  }
  if (collectionKey === "parts" && value.imageUri && !isSafeImageReference(value.imageUri)) {
    errors.push("Part image must be a supported local image, URL, or high-quality upload under 5 MB.");
  }
  if (collectionKey === "meterReadings") validateMeterReading(state, value, existing, errors);
}

function validateMeterReading(state, value, existing, errors) {
  const asset = activeRows(state, "assets").find((row) => row.id === value.assetId);
  if (!asset) return;
  if (value.unit !== asset.meterUnit) errors.push(`Reading unit must match the asset meter unit (${asset.meterUnit}).`);
  const readings = activeRows(state, "meterReadings")
    .filter((row) => row.assetId === value.assetId && row.id !== existing?.id)
    .sort(compareMeterReadings);
  const candidate = {
    ...value,
    id: existing?.id || "~new",
    createdAt: existing?.createdAt || nowIso()
  };
  const previous = readings.filter((row) => compareMeterReadings(row, candidate) < 0).at(-1);
  const next = readings.find((row) => compareMeterReadings(row, candidate) > 0);
  if (previous && Number(value.value) < Number(previous.value)) errors.push(`Reading cannot be below the prior ${previous.readingDate} value of ${previous.value}.`);
  if (next && Number(value.value) > Number(next.value)) errors.push(`Reading cannot exceed the later ${next.readingDate} value of ${next.value}.`);
  if (!next && Number(value.value) < Number(asset.meterValue)) errors.push(`Latest reading cannot roll the asset meter back below ${asset.meterValue}.`);
}

function validateActionFields(state, action, payload) {
  const errors = [];
  const value = {};
  for (const field of action.fields || []) {
    value[field.name] = normalizeField(field, payload[field.name], action.collection, state, errors);
    validateRequired(field, value[field.name], errors);
  }
  return result(errors, value);
}

function startWorkOrder(state, row) {
  row.status = "In progress";
  row.startedDate ||= todayIso(state);
  const asset = findRow(state, "assets", row.assetId);
  if (asset?.status === "Operational") {
    asset.status = "Limited service";
    asset.updatedAt = nowIso();
  }
}

function holdWorkOrder(row, payload) {
  row.status = "Waiting";
  row.resolution = payload.resolution;
}

function completeWorkOrder(state, row, payload) {
  row.status = "Completed";
  row.startedDate ||= todayIso(state);
  row.completedDate = todayIso(state);
  row.actualHours = payload.actualHours;
  row.downtimeHours = payload.downtimeHours;
  row.findings = payload.findings;
  row.resolution = payload.resolution;
  row.evidenceUri = payload.evidenceUri;
  row.laborCost = roundMoney(Number(payload.actualHours) * Number(state.workspace.defaultLaborRate));
  const schedule = row.preventiveScheduleId ? findRow(state, "preventiveSchedules", row.preventiveScheduleId) : null;
  if (schedule) advancePreventiveSchedule(state, schedule, row.completedDate);
  const asset = findRow(state, "assets", row.assetId);
  if (asset) {
    const otherOpen = activeRows(state, "workOrders").some((work) => work.id !== row.id && work.assetId === asset.id && !["Completed", "Cancelled"].includes(work.status));
    if (!otherOpen && asset.status !== "Retired") {
      asset.status = "Operational";
      asset.updatedAt = nowIso();
    }
  }
}

function cancelWorkOrder(state, row, payload) {
  row.status = "Cancelled";
  row.completedDate = todayIso(state);
  row.resolution = payload.resolution;
}

function issuePartToWorkOrder(state, workOrder, partId, quantity, operationKey) {
  if (!workOrder) return result(["Work order was not found."], null, 404);
  workOrder.partsUsed = Array.isArray(workOrder.partsUsed) ? workOrder.partsUsed : [];
  const priorMatch = findPartOperation(state, operationKey);
  if (priorMatch) {
    if (priorMatch.workOrder.id !== workOrder.id || priorMatch.usage.partId !== partId || Number(priorMatch.usage.quantity) !== Number(quantity)) return result(["Operation key was already used for a different part issue."]);
    return { ok: true, idempotent: true, metadata: { operationKey, workOrder: workOrder.number } };
  }
  if (["Completed", "Cancelled"].includes(workOrder.status)) return result(["Parts cannot be issued to closed work."]);
  const part = findRow(state, "parts", partId);
  if (!part) return result(["Part was not found."], null, 404);
  const amount = Number(quantity);
  if (!(amount > 0) || amount > Number(part.onHand)) return result([`Issue quantity must be greater than zero and no more than ${part.onHand}.`]);
  const issuedAt = nowIso();
  const cost = roundMoney(amount * Number(part.unitCost));
  const remaining = roundQuantity(Number(part.onHand) - amount);
  if (remaining < 0) return result(["Part stock cannot become negative."]);
  part.onHand = remaining;
  part.status = derivePartStatus(part);
  part.updatedAt = issuedAt;
  workOrder.partsUsed.push({ partId: part.id, partName: part.name, partSku: part.sku, quantity: amount, unitCost: part.unitCost, issuedAt, actor: state.session?.userName || "Local Admin", operationKey });
  workOrder.partsCost = canonicalPartsCost(workOrder.partsUsed);
  workOrder.updatedAt = issuedAt;
  addActivity(state, "decremented part inventory", "parts", part.id, { sku: part.sku, quantity: amount, workOrder: workOrder.number });
  return { ok: true, metadata: { part: part.sku, quantity: amount, workOrder: workOrder.number, cost } };
}

function generatePreventiveWork(state, schedule) {
  const duplicate = activeRows(state, "workOrders").find((row) => row.preventiveScheduleId === schedule.id && !["Completed", "Cancelled"].includes(row.status));
  if (duplicate) return { ok: true, idempotent: true, metadata: { workOrder: duplicate.number } };
  const asset = findRow(state, "assets", schedule.assetId);
  const created = createEntity(state, "workOrders", {
    title: schedule.name,
    assetId: schedule.assetId,
    preventiveScheduleId: schedule.id,
    workType: "Preventive",
    priority: asset?.criticality === "Critical" ? "High" : "Medium",
    status: "Scheduled",
    requester: state.session?.userName || "Local Admin",
    technician: schedule.owner,
    requestedDate: todayIso(state),
    dueDate: preventiveDueDate(state, schedule),
    startedDate: "",
    completedDate: "",
    estimatedHours: 2,
    actualHours: 0,
    laborCost: 0,
    partsCost: 0,
    downtimeHours: 0,
    findings: "",
    resolution: "",
    evidenceUri: ""
  }, { allowPlannedStatus: true });
  if (!created.ok) return created;
  const workOrder = activeRows(state, "workOrders").at(-1);
  return { ok: true, metadata: { workOrder: workOrder.number } };
}

function raiseInspectionFollowUp(state, inspection) {
  if (inspection.followUpWorkOrderId && findRow(state, "workOrders", inspection.followUpWorkOrderId)) {
    const existing = findRow(state, "workOrders", inspection.followUpWorkOrderId);
    return { ok: true, idempotent: true, metadata: { workOrder: existing.number } };
  }
  const asset = findRow(state, "assets", inspection.assetId);
  const created = createEntity(state, "workOrders", {
    title: `Correct ${inspection.template} findings`,
    assetId: inspection.assetId,
    preventiveScheduleId: "",
    workType: inspection.result === "Fail" ? "Safety" : "Corrective",
    priority: inspection.result === "Fail" ? "Emergency" : "High",
    status: "Requested",
    requester: inspection.inspector,
    technician: asset?.owner || state.session?.userName || "Local Admin",
    requestedDate: todayIso(state),
    dueDate: inspection.result === "Fail" ? todayIso(state) : addDays(todayIso(state), 3),
    startedDate: "",
    completedDate: "",
    estimatedHours: 2,
    actualHours: 0,
    laborCost: 0,
    partsCost: 0,
    downtimeHours: 0,
    findings: inspection.failedChecks,
    resolution: "",
    evidenceUri: inspection.evidenceUri
  });
  if (!created.ok) return created;
  const workOrder = activeRows(state, "workOrders").at(-1);
  inspection.followUpWorkOrderId = workOrder.id;
  inspection.updatedAt = nowIso();
  return { ok: true, metadata: { workOrder: workOrder.number } };
}

function restockPart(row, payload) {
  row.onHand = roundQuantity(Number(row.onHand) + Number(payload.quantity));
  if (payload.unitCost !== "" && payload.unitCost !== undefined) row.unitCost = roundMoney(payload.unitCost);
  row.status = derivePartStatus(row);
}

function synchronizeAssetMeter(state, reading, force = false) {
  const asset = findRow(state, "assets", reading.assetId);
  if (!asset) return;
  const latest = activeRows(state, "meterReadings")
    .filter((row) => row.assetId === reading.assetId)
    .sort((left, right) => compareMeterReadings(right, left))[0];
  if (force || latest?.id === reading.id) {
    asset.meterValue = Number(reading.value);
    asset.meterUnit = reading.unit;
    asset.updatedAt = nowIso();
  }
}

function applyExistingMeter(state, reading) {
  const latest = activeRows(state, "meterReadings")
    .filter((row) => row.assetId === reading.assetId)
    .sort((left, right) => compareMeterReadings(right, left))[0];
  if (latest?.id !== reading.id) return result(["Only the latest reading for an asset can be applied."]);
  const asset = findRow(state, "assets", reading.assetId);
  if (!asset) return result(["Asset was not found."], null, 404);
  if (reading.unit !== asset.meterUnit) return result([`Reading unit must match the asset meter unit (${asset.meterUnit}).`]);
  if (Number(reading.value) < Number(asset.meterValue)) return result([`Reading cannot roll the asset meter back below ${asset.meterValue}.`]);
  synchronizeAssetMeter(state, reading, true);
  return { ok: true, metadata: { asset: asset.assetTag, value: reading.value, unit: reading.unit } };
}

function advancePreventiveSchedule(state, schedule, completedDate) {
  if (schedule.lastDueDate && schedule.lastDueDate >= completedDate) return;
  schedule.lastDueDate = completedDate;
  if (schedule.triggerType.includes("Calendar")) schedule.nextDueDate = addDays(completedDate, Number(schedule.intervalDays));
  if (schedule.triggerType.includes("meter") || schedule.triggerType === "Meter") {
    const asset = findRow(state, "assets", schedule.assetId);
    schedule.lastMeter = Number(asset?.meterValue || schedule.lastMeter);
    schedule.nextMeter = Number(schedule.lastMeter) + Number(schedule.meterInterval);
  }
  schedule.updatedAt = nowIso();
}

function validateSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return result(["Import must be a JSON object."]);
  if (snapshot.product !== APP_CONFIG.slug) return result([`Import must declare product ${APP_CONFIG.slug}.`]);
  if (![1, 2, 3].includes(snapshot.schemaVersion)) return result(["Import schemaVersion must be 1, 2 or 3."]);
  if (!validTimestamp(snapshot.exportedAt)) return result(["Import exportedAt must be a valid ISO timestamp."]);
  if (!snapshot.workspace || typeof snapshot.workspace !== "object") return result(["Import is missing workspace settings."]);
  const errors = [];
  for (const key of collectionKeys()) if (!Array.isArray(snapshot[key]) && !((key === "assetSpareParts" || (key === "repairRecords" && snapshot.schemaVersion < 3)) && snapshot[key] === undefined)) errors.push(`Import must include a ${key} array.`);
  if (!Array.isArray(snapshot.activity)) errors.push("Import must include an activity array.");
  else if (snapshot.activity.length === 0) errors.push("Import activity must contain at least one durable event.");
  if (snapshot.permissionProfiles !== undefined) {
    if (!snapshot.permissionProfiles || typeof snapshot.permissionProfiles !== "object" || Array.isArray(snapshot.permissionProfiles)) errors.push("Permission profiles must be an object.");
    else for (const [level, permissions] of Object.entries(snapshot.permissionProfiles)) {
      if (!isPermissionLevel(level) || !Array.isArray(permissions) || permissions.some((item) => !isPersistablePermissionKey(item))) errors.push(`${level} permission profile contains invalid permissions.`);
    }
  }
  if (snapshot.permissionProfileNotes !== undefined) {
    if (!snapshot.permissionProfileNotes || typeof snapshot.permissionProfileNotes !== "object" || Array.isArray(snapshot.permissionProfileNotes)) errors.push("Permission profile notes must be an object.");
    else for (const [level, note] of Object.entries(snapshot.permissionProfileNotes)) {
      if (!isPermissionLevel(level) || typeof note !== "string" || note.length > 500) errors.push(`${level} permission profile note is invalid.`);
    }
  }
  if (errors.length) return result(errors);
  const workspaceValidation = validateWorkspace(snapshot.workspace);
  if (!workspaceValidation.ok) errors.push(...workspaceValidation.errors.map((error) => `Workspace: ${error}`));
  const sessionValidation = validateSession(snapshot.session || {});
  if (!sessionValidation.ok) errors.push(...sessionValidation.errors.map((error) => `Session: ${error}`));
  if (!safeId(snapshot.workspace.id)) errors.push("Workspace id must be a safe identifier between 1 and 128 characters.");
  if (!validTimestamp(snapshot.workspace.createdAt) || !validTimestamp(snapshot.workspace.updatedAt)) errors.push("Workspace timestamps must be valid ISO timestamps.");
  if (!safeId(snapshot.session?.userId)) errors.push("Session userId must be a safe identifier between 1 and 128 characters.");
  const incoming = normalizeState(snapshot);
  incoming.workspace = {
    id: snapshot.workspace.id,
    ...(workspaceValidation.ok ? workspaceValidation.value : {}),
    createdAt: snapshot.workspace.createdAt,
    updatedAt: snapshot.workspace.updatedAt
  };
  incoming.session = {
    userId: snapshot.session?.userId,
    ...(sessionValidation.ok ? sessionValidation.value : {})
  };
  for (const key of collectionKeys()) {
    const ids = new Set();
    for (const row of incoming[key]) {
      if (!row || typeof row !== "object" || Array.isArray(row)) {
        errors.push(`${key} contains a non-object record.`);
        continue;
      }
      if (!safeId(row.id)) errors.push(`${key} contains an unsafe id; ids must be 1–128 characters using letters, numbers, dot, underscore, colon, or hyphen.`);
      else if (ids.has(row.id)) errors.push(`${key} contains duplicate id ${row.id}.`);
      ids.add(row.id);
      if (!validTimestamp(row.createdAt) || !validTimestamp(row.updatedAt) || (row.archivedAt !== null && !validTimestamp(row.archivedAt))) {
        errors.push(`${key}/${row.id || "unknown"} must have valid createdAt, updatedAt, and archive timestamps.`);
      }
    }
  }
  if (errors.length) return result(errors);
  const normalizedCollections = {};
  const operationKeys = new Set();
  for (const key of collectionKeys()) {
    normalizedCollections[key] = [];
    for (const row of incoming[key]) {
      const candidate = { ...row };
      let partsUsed;
      if (key === "workOrders") {
        const partsValidation = validatePartsUsed(incoming, row.partsUsed, row.id, operationKeys);
        if (!partsValidation.ok) errors.push(...partsValidation.errors);
        partsUsed = partsValidation.ok ? partsValidation.value : [];
        candidate.partsCost = canonicalPartsCost(partsUsed);
        candidate.laborCost = row.status === "Completed"
          ? roundMoney(Number(row.actualHours || 0) * Number(incoming.workspace.defaultLaborRate || 0))
          : 0;
      }
      const validation = validateEntity(incoming, key, candidate, row, {
        importing: true,
        allowArchivedRelations: Boolean(row.archivedAt)
      });
      if (!validation.ok) {
        errors.push(`${key}/${row.id}: ${validation.errors.join(" ")}`);
        continue;
      }
      normalizedCollections[key].push({
        id: row.id,
        ...validation.value,
        ...(key === "workOrders" ? { partsUsed } : {}),
        archivedAt: row.archivedAt,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt
      });
    }
  }
  const activityValidation = validateActivity(snapshot.activity, incoming);
  if (!activityValidation.ok) errors.push(...activityValidation.errors);
  if (errors.length) return result(errors);
  for (const key of collectionKeys()) incoming[key] = normalizedCollections[key];
  for (const asset of activeRows(incoming, "assets")) {
    const latest = activeRows(incoming, "meterReadings")
      .filter((reading) => reading.assetId === asset.id)
      .sort((left, right) => compareMeterReadings(right, left))[0];
    if (latest) {
      asset.meterValue = Number(latest.value);
      asset.meterUnit = latest.unit;
    }
  }
  incoming.activity = activityValidation.value;
  return result([], incoming);
}

function computeMetric(state, metric) {
  const active = activeRows(state, metric.collection);
  const rows = metric.collection === "workOrders" && ["sum", "sumFields"].includes(metric.type)
    ? [...active, ...(state.workOrders || []).filter((row) => row.archivedAt && row.status === "Completed")]
    : active;
  if (metric.type === "count") return rows.length;
  if (metric.type === "countWhere") return rows.filter((row) => matchesWhere(row, metric.where)).length;
  if (metric.type === "overdue") {
    return rows.filter((row) => matchesWhere(row, metric.where) && validDate(row[metric.dateField]) && row[metric.dateField] < todayIso(state)).length;
  }
  if (metric.type === "sum") return roundQuantity(rows.reduce((sum, row) => sum + Number(row[metric.field] || 0), 0));
  if (metric.type === "sumFields") return roundMoney(rows.reduce((sum, row) => sum + metric.fields.reduce((subtotal, field) => subtotal + Number(row[field] || 0), 0), 0));
  if (metric.type === "preventiveCompliance") {
    const active = rows.filter((row) => row.status === "Active");
    if (!active.length) return 100;
    return Math.round((active.filter((row) => !preventiveOverdue(state, row)).length / active.length) * 100);
  }
  if (metric.type === "lowStock") return rows.filter((row) => row.status !== "Discontinued" && Number(row.onHand) <= Number(row.reorderPoint)).length;
  if (metric.type === "assetAvailability") {
    const eligible = rows.filter((row) => row.status !== "Retired");
    if (!eligible.length) return 100;
    return Math.round((eligible.filter((row) => row.status === "Operational").length / eligible.length) * 100);
  }
  return 0;
}

function preventiveOverdue(state, schedule) {
  const calendarDue = schedule.triggerType.includes("Calendar") && validDate(schedule.nextDueDate) && schedule.nextDueDate < todayIso(state);
  const asset = activeRows(state, "assets").find((row) => row.id === schedule.assetId);
  const meterDue = (schedule.triggerType.includes("meter") || schedule.triggerType === "Meter") && Number(schedule.nextMeter) > 0 && Number(asset?.meterValue || 0) >= Number(schedule.nextMeter);
  return calendarDue || meterDue;
}

function buildAlerts(state) {
  const alerts = [];
  for (const work of activeRows(state, "workOrders")) {
    if (!["Completed", "Cancelled"].includes(work.status) && work.dueDate < todayIso(state)) {
      alerts.push({ type: "danger", collection: "workOrders", id: work.id, title: `${work.number} is overdue`, detail: `${work.title} was due ${work.dueDate}.` });
    }
  }
  for (const schedule of activeRows(state, "preventiveSchedules")) {
    if (schedule.status === "Active" && preventiveOverdue(state, schedule)) {
      alerts.push({ type: "warning", collection: "preventiveSchedules", id: schedule.id, title: `${schedule.name} is due`, detail: relationLabel(state, "assets", schedule.assetId) });
    }
  }
  for (const part of activeRows(state, "parts")) {
    if (part.status === "Out of stock") alerts.push({ type: "danger", collection: "parts", id: part.id, title: `${part.sku} is out of stock`, detail: part.name });
  }
  return alerts.slice(0, 12);
}

function findActiveDependent(state, targetCollection, targetId) {
  for (const collection of APP_CONFIG.collections) {
    for (const field of collection.fields.filter((item) => ["relation", "relationMany"].includes(item.type) && item.collection === targetCollection)) {
      const row = activeRows(state, collection.key).find((item) => {
        if (collection.key === targetCollection && item.id === targetId) return false;
        return field.type === "relation" ? item[field.name] === targetId : (item[field.name] || []).includes(targetId);
      });
      if (row) return { collection, label: row[collection.displayField] || row.id };
    }
  }
  return null;
}

function actionStatus(collectionKey, row) {
  if (collectionKey === "inspections") return row.result;
  return row.status || "";
}

function nextWorkOrderNumber(state) {
  const prefix = clean(state.workspace.workOrderPrefix).toUpperCase();
  return `${prefix}-${Number(state.workspace.nextWorkOrderNumber)}`;
}

function nextAssetTag(state) {
  const highest = (state.assets || []).reduce((maximum, asset) => {
    const match = /^EQ-(\d+)$/.exec(clean(asset.assetTag).toUpperCase());
    return match ? Math.max(maximum, Number(match[1])) : maximum;
  }, 0);
  return `EQ-${String(highest + 1).padStart(4, "0")}`;
}

function preventiveDueDate(state, schedule) {
  if (schedule.nextDueDate && schedule.nextDueDate >= todayIso(state)) return schedule.nextDueDate;
  return todayIso(state);
}

function derivePartStatus(part) {
  if (part?.status === "Discontinued") return "Discontinued";
  const onHand = Number(part?.onHand || 0);
  if (onHand <= 0) return "Out of stock";
  if (onHand <= Number(part?.reorderPoint || 0)) return "Low stock";
  return "In stock";
}

function relationLabel(state, collectionKey, id) {
  const collection = getCollectionConfig(collectionKey);
  const row = (state[collectionKey] || []).find((item) => item.id === id);
  return row?.[collection.displayField] || id || "Unassigned";
}

function priorityScore(state, row) {
  const priority = { Emergency: 400, High: 300, Medium: 200, Low: 100 }[row.priority] || 0;
  const overdue = row.dueDate < todayIso(state) ? 1000 : 0;
  return overdue + priority;
}

function matchesWhere(row, where = {}) {
  for (const [field, expected] of Object.entries(where || {})) {
    const actual = row[field];
    if (Array.isArray(expected) && !expected.includes(actual)) return false;
    if (expected && typeof expected === "object" && !Array.isArray(expected)) {
      if ("not" in expected && actual === expected.not) return false;
      if ("notIn" in expected && expected.notIn.includes(actual)) return false;
      if ("in" in expected && !expected.in.includes(actual)) return false;
    } else if (!Array.isArray(expected) && actual !== expected) return false;
  }
  return true;
}

function findRow(state, collectionKey, id) {
  return activeRows(state, collectionKey).find((row) => row.id === id);
}

function validatePartsUsed(state, input, workOrderId, globalOperationKeys = new Set()) {
  if (!Array.isArray(input)) return result([`workOrders/${workOrderId}: partsUsed must be an array.`]);
  const errors = [];
  const parts = new Set((state.parts || []).map((part) => part.id));
  const value = input.map((usage, index) => {
    const key = effectiveOperationKey(workOrderId, usage, index);
    if (!usage || typeof usage !== "object" || Array.isArray(usage)) errors.push(`workOrders/${workOrderId}: partsUsed/${index} must be an object.`);
    const hasHistoricalSnapshot = Boolean(clean(usage?.partName) && clean(usage?.partSku));
    if (!safeId(usage?.partId) || (!parts.has(usage?.partId) && !hasHistoricalSnapshot)) errors.push(`workOrders/${workOrderId}: partsUsed/${index} must reference an existing part or include its historical name and SKU.`);
    if (clean(usage?.partName).length > 200 || clean(usage?.partSku).length > 128) errors.push(`workOrders/${workOrderId}: partsUsed/${index} historical part identity is too long.`);
    if (!(Number(usage?.quantity) > 0) || !Number.isFinite(Number(usage?.quantity))) errors.push(`workOrders/${workOrderId}: partsUsed/${index} quantity must be positive and finite.`);
    if (Number(usage?.unitCost) < 0 || !Number.isFinite(Number(usage?.unitCost))) errors.push(`workOrders/${workOrderId}: partsUsed/${index} unit cost must be nonnegative and finite.`);
    if (!validTimestamp(usage?.issuedAt)) errors.push(`workOrders/${workOrderId}: partsUsed/${index} issuedAt must be a valid ISO timestamp.`);
    if (!clean(usage?.actor) || clean(usage?.actor).length > 100) errors.push(`workOrders/${workOrderId}: partsUsed/${index} actor is invalid.`);
    if (!safeId(key) || globalOperationKeys.has(key)) errors.push(`workOrders/${workOrderId}: partsUsed/${index} operation key is invalid or duplicated across the workspace.`);
    globalOperationKeys.add(key);
    return {
      partId: usage?.partId,
      partName: clean(usage?.partName),
      partSku: clean(usage?.partSku),
      quantity: roundQuantity(usage?.quantity),
      unitCost: roundMoney(usage?.unitCost),
      issuedAt: usage?.issuedAt,
      actor: clean(usage?.actor),
      operationKey: key
    };
  });
  return result(errors, value);
}

function findPriorPartOperation(state, action, payload) {
  if (!["issuePartToWork", "issuePart"].includes(action.type)) return null;
  const operationKey = clean(payload?.operationKey);
  if (!operationKey) return null;
  const workOrderId = clean(action.type === "issuePartToWork" ? payload?.id : payload?.workOrderId);
  const partId = clean(action.type === "issuePartToWork" ? payload?.partId : payload?.id);
  const priorMatch = findPartOperation(state, operationKey);
  if (!priorMatch) return null;
  if (priorMatch.workOrder.id !== workOrderId || priorMatch.usage.partId !== partId || Number(priorMatch.usage.quantity) !== Number(payload?.quantity)) {
    return result(["Operation key was already used for a different part issue."]);
  }
  return { ok: true, idempotent: true };
}

function findPartOperation(state, operationKey) {
  for (const workOrder of state.workOrders || []) {
    const usages = Array.isArray(workOrder.partsUsed) ? workOrder.partsUsed : [];
    const index = usages.findIndex((usage, usageIndex) => effectiveOperationKey(workOrder.id, usage, usageIndex) === operationKey);
    if (index >= 0) return { workOrder, usage: usages[index] };
  }
  return null;
}

function effectiveOperationKey(workOrderId, usage, index) {
  return clean(usage?.operationKey) || `legacy:${workOrderId}:${index}`;
}

function validateActivity(input, state) {
  const errors = [];
  const ids = new Set();
  const deletedTargets = new Set(input
    .filter((event) => ["deleted asset", "deleted with asset", "deleted part", "removed part from asset", "deleted repair record"].includes(event?.action) && validTimestamp(event?.metadata?.deletedAt))
    .map((event) => `${event.entityType}:${event.entityId}`));
  const value = input.map((event, index) => {
    const prefix = `activity/${index}`;
    if (!event || typeof event !== "object" || Array.isArray(event)) {
      errors.push(`${prefix} must be an object.`);
      return null;
    }
    if (!safeId(event.id) || ids.has(event.id)) errors.push(`${prefix} id is unsafe or duplicated.`);
    ids.add(event.id);
    if (!clean(event.actor) || clean(event.actor).length > 100) errors.push(`${prefix} actor is invalid.`);
    if (!clean(event.action) || clean(event.action).length > 200) errors.push(`${prefix} action is invalid.`);
    if (!activityEntityTypes.has(event.entityType)) errors.push(`${prefix} entityType is invalid.`);
    if (!safeId(event.entityId)) errors.push(`${prefix} entityId is unsafe.`);
    const targetExists = event.entityType === "workspace"
      ? event.entityId === state.workspace.id
      : (state[event.entityType] || []).some((row) => row.id === event.entityId);
    if (!targetExists && !deletedTargets.has(`${event.entityType}:${event.entityId}`)) errors.push(`${prefix} must reference an existing record or a validated deletion event.`);
    if (!event.metadata || typeof event.metadata !== "object" || Array.isArray(event.metadata)) errors.push(`${prefix} metadata must be an object.`);
    if (!validTimestamp(event.createdAt)) errors.push(`${prefix} createdAt must be a valid ISO timestamp.`);
    return {
      id: event.id,
      actor: clean(event.actor),
      action: clean(event.action),
      entityType: event.entityType,
      entityId: event.entityId,
      metadata: clone(event.metadata || {}),
      createdAt: event.createdAt
    };
  }).filter(Boolean);
  return result(errors, value);
}

function mergeActivity(current, incoming) {
  const events = new Map((current || []).map((event) => [event.id, clone(event)]));
  for (const event of incoming) {
    const existing = events.get(event.id);
    if (existing && JSON.stringify(existing) !== JSON.stringify(event)) return result([`Activity event ${event.id} conflicts with durable history.`]);
    if (!existing) events.set(event.id, clone(event));
  }
  return result([], [...events.values()].sort((left, right) => right.createdAt.localeCompare(left.createdAt)));
}

function canonicalPartsCost(partsUsed = []) {
  return roundMoney(partsUsed.reduce((sum, usage) => sum + Number(usage.quantity) * Number(usage.unitCost), 0));
}

function compareMeterReadings(left, right) {
  return String(left.readingDate || "").localeCompare(String(right.readingDate || ""))
    || String(left.createdAt || "").localeCompare(String(right.createdAt || ""))
    || String(left.id || "").localeCompare(String(right.id || ""));
}

function rowSummary(collection, row) {
  const summary = { [collection.displayField]: row[collection.displayField] || row.id };
  if (row.number) summary.number = row.number;
  if (row.assetTag) summary.assetTag = row.assetTag;
  if (row.sku) summary.sku = row.sku;
  return summary;
}

function result(errors, value = null, status = 200) {
  return errors.length ? { ok: false, errors, status: status >= 400 ? status : 400 } : { ok: true, value, status };
}

export function addDays(dateValue, days) {
  const date = new Date(`${dateValue}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + Number(days));
  return date.toISOString().slice(0, 10);
}

function arrayValue(raw) {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === "string") return raw.split(",");
  return [];
}

function isEmptyValue(value) {
  return value === "" || value === null || value === undefined || (Array.isArray(value) && value.length === 0);
}

function isReasonableUrlOrPath(value) {
  return /^(https?:\/\/|file:\/\/|\/|\.\/|\.\.\/|[a-zA-Z]:\\)/.test(value);
}

function isSafeImageReference(value) {
  if (value.length <= 500 && isReasonableUrlOrPath(value)) return true;
  return value.length <= 7000000 && /^data:image\/(?:webp|jpeg|png);base64,[a-zA-Z0-9+/=]+$/.test(value);
}

function safeId(value) {
  return typeof value === "string" && safeIdPattern.test(value);
}

function validTimestamp(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T/.test(value)) return false;
  const date = new Date(value);
  return !Number.isNaN(date.getTime()) && date.toISOString() === value;
}

function comparable(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : value;
}

function validDate(value) {
  const cleanValue = clean(value);
  if (!isoDatePattern.test(cleanValue)) return false;
  const date = new Date(`${cleanValue}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === cleanValue;
}

function dateTime(value) {
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : Number.MAX_SAFE_INTEGER;
}

function countBy(rows, field) {
  return rows.reduce((counts, row) => {
    const key = row[field] || "Unspecified";
    counts[key] = (counts[key] || 0) + 1;
    return counts;
  }, {});
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function roundQuantity(value) {
  return Math.round((Number(value) + Number.EPSILON) * 10_000) / 10_000;
}

function flatten(value, prefix = "", output = {}) {
  if (Array.isArray(value)) {
    output[prefix] = value.map((item) => typeof item === "object" ? JSON.stringify(item) : item).join("|");
    return output;
  }
  if (value && typeof value === "object") {
    for (const [key, nested] of Object.entries(value)) flatten(nested, prefix ? `${prefix}.${key}` : key, output);
    return output;
  }
  output[prefix] = value ?? "";
  return output;
}

function csvCell(value) {
  let text = String(value ?? "");
  if (typeof value === "string" && /^[\s\uFEFF]*[=+\-@]/.test(text)) text = `'${text}`;
  if (/[",\n]/.test(text)) return `"${text.replaceAll('"', '""')}"`;
  return text;
}
