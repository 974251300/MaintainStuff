export const ALL_ROLES = Object.freeze([
  "Maintenance manager",
  "Planner",
  "Technician",
  "Storeroom",
  "Administrator",
  "Viewer"
]);

const allCollections = Object.freeze(["assets", "workOrders", "repairRecords", "preventiveSchedules", "inspections", "parts", "assetSpareParts", "meterReadings"]);
const allActions = Object.freeze([
  "mark-asset-down", "return-asset-service", "approve-work-order", "schedule-work-order",
  "start-work-order", "hold-work-order", "complete-work-order", "cancel-work-order",
  "issue-part-to-work", "generate-pm-work", "pause-pm", "resume-pm",
  "raise-inspection-follow-up", "restock-part", "issue-part", "apply-meter-reading"
]);

const roleMatrix = Object.freeze({
  "Maintenance manager": fullAccess(),
  Administrator: fullAccess(),
  Planner: Object.freeze({
    workspace: true,
    fullData: false,
    create: ["assets", "workOrders", "preventiveSchedules", "assetSpareParts"],
    edit: ["assets", "workOrders", "preventiveSchedules", "assetSpareParts"],
    lifecycle: ["assets", "workOrders", "preventiveSchedules", "assetSpareParts"],
    export: allCollections,
    actions: [
      "mark-asset-down", "return-asset-service", "approve-work-order", "schedule-work-order",
      "cancel-work-order", "generate-pm-work", "pause-pm", "resume-pm"
    ]
  }),
  Technician: Object.freeze({
    workspace: false,
    fullData: false,
    create: ["inspections", "meterReadings"],
    edit: ["inspections", "meterReadings"],
    lifecycle: [],
    export: ["workOrders", "inspections", "meterReadings"],
    actions: ["start-work-order", "hold-work-order", "complete-work-order", "issue-part-to-work", "raise-inspection-follow-up", "apply-meter-reading"]
  }),
  Storeroom: Object.freeze({
    workspace: false,
    fullData: false,
    create: ["parts", "assetSpareParts"],
    edit: ["parts", "assetSpareParts"],
    lifecycle: ["parts", "assetSpareParts"],
    export: ["parts", "assetSpareParts"],
    actions: ["restock-part", "issue-part", "issue-part-to-work"]
  }),
  Viewer: Object.freeze({ workspace: false, fullData: false, create: [], edit: [], lifecycle: [], export: [], actions: [] })
});

export const VIEW_PERMISSIONS = Object.freeze({ calendar: "view:planCalendar", historyCalendar: "view:historyCalendar", assets: "view:assets", maintenanceRecords: "view:maintenanceRecords", inspections: "view:inspections", repairRecords: "view:repairRecords", parts: "view:parts", activity: "view:activity" });
export function canViewPage(identity, view) {
  if (view === "permissions") return Boolean(identity?.systemOwner);
  return !VIEW_PERMISSIONS[view] || hasPermission(identity, VIEW_PERMISSIONS[view]);
}

export const PERMISSION_GROUPS = Object.freeze([
  { label: "页面查看", items: [["view:assets", "查看设备管理"], ["view:maintenanceRecords", "查看维护记录"], ["view:inspections", "查看点检记录"], ["view:repairRecords", "查看维修记录"], ["view:parts", "查看备件"], ["view:activity", "查看活动记录"]] },
  { label: "日历查看", items: [["view:planCalendar", "查看计划表"], ["view:historyCalendar", "查看日期表"]] },
  { label: "点检事项", items: [["configure:inspectionTemplates", "配置设备点检事项"]] },
  { label: "维护记录", items: [["create:maintenanceRecords", "新增当天维护记录"], ["backfill:maintenanceRecords", "补录历史维护记录"], ["edit:maintenanceRecords", "修改维护记录"], ["delete:maintenanceRecords", "删除维护记录"]] },
  { label: "系统与数据", items: [["workspace", "修改工作区设置（仅所有者）"], ["fullData", "完整备份与恢复（仅所有者）"], ["manage:users", "管理低等级账号"]] },
  { label: "设备", items: [["create:assets", "新增设备"], ["edit:assets", "编辑设备"], ["lifecycle:assets", "归档设备"], ["purge:assets", "永久删除设备及关联记录"], ["export:assets", "导出设备"]] },
  { label: "维护事项", items: [["create:preventiveSchedules", "新增维护事项"], ["edit:preventiveSchedules", "编辑维护事项"], ["lifecycle:preventiveSchedules", "归档维护事项"], ["export:preventiveSchedules", "导出维护事项"]] },
  { label: "维修记录", items: [["create:repairRecords", "新增维修记录"], ["edit:repairRecords", "编辑维修记录"], ["lifecycle:repairRecords", "删除维修记录"], ["export:repairRecords", "导出维修记录"]] },
  { label: "备用件", items: [["create:parts", "新增备件"], ["edit:parts", "编辑备件"], ["lifecycle:parts", "删除备件"], ["export:parts", "导出备件"], ["create:assetSpareParts", "添加设备备用件"], ["edit:assetSpareParts", "编辑设备备用件"], ["lifecycle:assetSpareParts", "移除设备备用件"]] },
  { label: "点检与其他记录", items: [["create:inspections", "填写点检"], ["edit:inspections", "修改点检"], ["lifecycle:inspections", "归档点检"], ["export:inspections", "导出点检"], ["create:workOrders", "新建工单"], ["edit:workOrders", "编辑工单"], ["lifecycle:workOrders", "归档工单"], ["export:workOrders", "导出工单"], ["create:meterReadings", "新增计量"], ["edit:meterReadings", "编辑计量"], ["lifecycle:meterReadings", "归档计量"], ["export:meterReadings", "导出计量"], ["export:assetSpareParts", "导出设备备用件"]] },
  { label: "业务操作", items: allActions.map((key) => [`action:${key}`, key]) }
]);

export const PERMISSION_CATALOG_VERSION = 8;
export const ALL_PERMISSIONS = Object.freeze([...new Set(PERMISSION_GROUPS.flatMap((group) => group.items.map(([key]) => key)))]);

export function assetRemovalCounts(state, asset) {
  const counts = { inspectionItems: asset.inspectionTemplate?.items?.length || 0 };
  for (const key of ["preventiveSchedules", "workOrders", "inspections", "repairRecords", "assetSpareParts", "meterReadings"]) {
    counts[key] = (state[key] || []).filter(row => row.assetId === asset.id).length;
  }
  return counts;
}

export function isMaintenanceRecord(row) {
  return Boolean(row?.status === "Completed" && row.completedDate &&
    (row.workType === "Preventive" || row.maintenancePlanVersion || row.adHocMaintenance));
}

// Keep permission keys stable. If a key is renamed, add oldKey: newKey here so
// persisted profiles and older backups continue to grant the intended action.
export const PERMISSION_ALIASES = Object.freeze({});

export function isPermissionLevel(value) {
  return typeof value === "string" && /^[A-Z][1-9]\d{0,11}$/.test(value);
}

export function sortPermissionLevels(levels) {
  return [...levels].sort((left, right) => {
    if (left[0] !== right[0]) return left[0].localeCompare(right[0]);
    const numeric = BigInt(left.slice(1)) - BigInt(right.slice(1));
    return numeric < 0n ? -1 : numeric > 0n ? 1 : 0;
  });
}

export function isPersistablePermissionKey(value) {
  return typeof value === "string" && /^[a-z][a-zA-Z0-9._:-]{0,119}$/.test(value);
}

export function normalizePersistedPermissions(values) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.filter(isPersistablePermissionKey)
    .map((value) => PERMISSION_ALIASES[value] || value))];
}

export function defaultPermissionsForRole(role) {
  const matrix = roleMatrix[role];
  if (!matrix) return [];
  return ALL_PERMISSIONS.filter((key) => {
    if (key.startsWith("action:")) return matrix.actions?.includes(key.slice(7));
    if (key.includes(":")) {
      const [type, collection] = key.split(":");
      return matrix[type]?.includes(collection);
    }
    return matrix[key] === true;
  });
}

export function hasPermission(identity, permission) {
  if (identity?.systemOwner) return true;
  if (Array.isArray(identity?.effectivePermissions)) return identity.effectivePermissions.includes(permission);
  const role = typeof identity === "string" ? identity : identity?.role;
  return defaultPermissionsForRole(role).includes(permission);
}

export function roleCan(role, capability) {
  return Boolean(roleMatrix[role]?.[capability]);
}

export function roleCanCollection(role, capability, collectionKey) {
  return Boolean(roleMatrix[role]?.[capability]?.includes(collectionKey));
}

export function roleCanAction(role, actionKey) {
  return Boolean(roleMatrix[role]?.actions?.includes(actionKey));
}

export function rolesFor(capability) {
  return ALL_ROLES.filter((role) => roleCan(role, capability));
}

export function rolesForCollection(capability, collectionKey) {
  return ALL_ROLES.filter((role) => roleCanCollection(role, capability, collectionKey));
}

export function rolesForAction(actionKey) {
  return ALL_ROLES.filter((role) => roleCanAction(role, actionKey));
}

export function recordSearchText(data, collections, row) {
  const references = new Set(Object.values(row || {}).flatMap((value) => Array.isArray(value) ? value : [value]));
  const related = [];
  for (const collection of collections || []) {
    const match = (data?.[collection.key] || []).find((item) => references.has(item.id));
    if (match) related.push(relationLabel(collection, match));
  }
  const searchable = JSON.stringify(row, (_key, value) => typeof value === "string" && value.startsWith("data:image/") ? "[image]" : value);
  return `${searchable} ${related.join(" ")}`;
}

export function compareFieldValues(left, right, field) {
  const ranks = {
    criticality: { Low: 1, Medium: 2, High: 3, Critical: 4 },
    priority: { Low: 1, Medium: 2, High: 3, Emergency: 4 }
  }[field];
  if (ranks) return (ranks[left] || 0) - (ranks[right] || 0);
  if (typeof left === "number" || typeof right === "number") return Number(left || 0) - Number(right || 0);
  return String(left ?? "").localeCompare(String(right ?? ""), undefined, { numeric: true, sensitivity: "base" });
}

export function compareRecords(left, right, field, direction = "asc") {
  const multiplier = direction === "desc" ? -1 : 1;
  return compareFieldValues(left?.[field], right?.[field], field) * multiplier
    || compareFieldValues(left?.id, right?.id, "id");
}

export function secondaryFilterFields(fields, firstField) {
  return fields.filter((field) => field.name !== firstField && !(firstField === "workshop" && field.name === "factory"));
}

export function matchesFilterValue(row, field, expected) {
  if (!field || !expected) return true;
  const value = row?.[field];
  return Array.isArray(value) ? value.includes(expected) : String(value ?? "") === expected;
}

export function compareMeterRecords(left, right) {
  return String(left?.readingDate || "").localeCompare(String(right?.readingDate || ""))
    || String(left?.createdAt || "").localeCompare(String(right?.createdAt || ""))
    || String(left?.id || "").localeCompare(String(right?.id || ""));
}

function fullAccess() {
  return Object.freeze({
    workspace: true,
    fullData: true,
    create: allCollections,
    edit: allCollections,
    lifecycle: allCollections,
    export: allCollections,
    actions: allActions
  });
}

function relationLabel(collection, row) {
  if (row.number) return `${row.number} · ${row[collection.displayField]}`;
  if (row.assetTag) return `${row.assetTag} · ${row[collection.displayField]}`;
  if (row.sku) return `${row.sku} · ${row[collection.displayField]}`;
  return row[collection.displayField] || row.id;
}
