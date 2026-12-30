import {
  compareMeterRecords,
  compareRecords,
  recordSearchText,
  hasPermission,
  canViewPage,
  assetRemovalCounts, isMaintenanceRecord,
  matchesFilterValue,
  secondaryFilterFields,
  sortPermissionLevels
} from "./contracts.js?v=asset-purge-1";

const app = document.querySelector("#app");
const equipmentViews = ["assets", "maintenanceRecords", "repairRecords", "inspections"];
const compactEquipmentViews = [...equipmentViews, "parts"];
const mobileLayout = matchMedia("(max-width: 820px)");
const workspaceListPositions = new WeakMap();

const ui = {
  data: null,
  view: "calendar",
  lastEquipmentView: "assets",
  openEquipmentFilters: new Set(),
  mobileListPositions: new Map(),
  language: loadLanguagePreference(),
  sidebarCollapsed: loadSidebarPreference(),
  selected: null,
  search: "",
  filterField: "",
  filterValue: "",
  secondFilterField: "",
  secondFilterValue: "",
  sort: "",
  showArchived: false,
  busy: false,
  auth: null,
  authMode: "login",
  managedUsers: [],
  managedUsersLoaded: false,
  accountTab: "approval",
  accountSearch: "",
  permissionData: null,
  permissionLevel: "A1",
  permissionClipboard: null
};

let maintenanceCalendar = null;
let imageViewerState = null;

const zhLabels = {
  Assets: "设备管理", "Work orders": "工单", "Work Orders": "工单", "Preventive Maintenance": "预防性维护", Inspections: "巡检", Parts: "备件", "Parts & Inventory": "备件", "Meter readings": "计量记录", "Meter Readings": "计量记录",
  Asset: "设备", "Work order": "工单", "Preventive schedule": "维护计划", Inspection: "巡检", Part: "备件", "Meter reading": "计量记录",
  "Asset tag": "设备编号", "Asset name": "设备名称", Site: "地点", Status: "状态", Criticality: "重要程度", 临界性: "重要程度", Location: "具体位置", Category: "类别", Manufacturer: "制造商", Model: "型号", "Serial number": "序列号", Owner: "负责人", "Installation date": "启用日期", "Warranty end date": "保修截止日期", "Current meter": "当前计量值", "Meter unit": "计量单位", "Documentation URI": "文档地址",
  Organization: "组织名称", Sites: "地点列表", "Default labor rate": "默认人工费率", Currency: "货币", "Work-order prefix": "工单编号前缀", "Next work-order number": "下一个工单编号", "Operating timezone": "运行时区", "Criticality policy": "重要程度规则", "Operator name": "操作员姓名", "Operating role": "操作角色",
  Name: "名称", "Asset Tag": "设备编号", Template: "模板", Number: "编号", Title: "标题", Quantity: "数量", Result: "结果", Site: "地点",
  "Open work": "未完成工单", "Excludes completed and cancelled": "不含已完成和已取消工单", "Overdue work": "逾期工单", "Open and past due": "未完成且已超过到期日", "PM compliance": "预防性维护合规率", "Active schedules not overdue": "未逾期的启用计划", Downtime: "停机时间", "Recorded work-order hours": "工单记录的停机小时数", "Maintenance cost": "维护成本", "Labor and issued parts": "人工与已领用备件", "Low-stock parts": "低库存备件", "At or below reorder point": "库存达到或低于补货点", "Asset availability": "设备可用率", "Operational active assets": "正常运行的在用设备"
};
const enLabels = { 设备管理: "Assets", 设备: "Asset", 工单: "Work Orders", 预防性维护: "Preventive Maintenance", 维护计划: "Preventive Schedule", 巡检: "Inspections", 备件: "Parts & Inventory", 计量记录: "Meter Readings", 资产标签: "Asset tag", 资产名称: "Asset name", 厂区: "Factory", 车间: "Workshop", 地点: "Site", 状态: "Status", 临界性: "Criticality", 重要程度: "Criticality", 地址: "Location", 具体位置: "Specific location", 类别: "Category", 制造商: "Manufacturer", 型号: "Model", 序列号: "Serial number", 负责人: "Owner", 启用日期: "Installation date", 保修截止日期: "Warranty end date", 当前计量值: "Current meter", 计量单位: "Meter unit", 文档地址: "Documentation URI" };
const zhValues = { Active: "启用", Paused: "暂停", Retired: "停用", Operational: "正常运行", "Limited service": "限制运行", Down: "停机", Critical: "关键", Emergency: "紧急", High: "高", Medium: "中", Low: "低", Calendar: "按日期", Meter: "按计量", "Calendar + meter": "日期与计量", Requested: "已申请", Approved: "已批准", Scheduled: "已排期", "In progress": "进行中", Waiting: "等待中", Completed: "已完成", Cancelled: "已取消", "In stock": "库存充足", "Low stock": "库存偏低", "Out of stock": "缺货", Discontinued: "停用", Mechanical: "机械", Electrical: "电气", Hydraulic: "液压", Pneumatic: "气动", Lubrication: "润滑", Safety: "安全", Consumable: "消耗品", "Maintenance manager": "维护经理", Planner: "计划员", Technician: "维修人员", Storeroom: "库房人员", Administrator: "管理员" };
const zhActionLabels = {
  "Mark down": "设备停机", "Return to service": "恢复运行", Approve: "批准工单", Schedule: "安排工单",
  "Start work": "开始维修", "Place on hold": "暂停维修", "Complete work": "完成维修", Cancel: "取消工单",
  "Issue part": "工单领用备件", "Generate work order": "生成维护工单", "Pause schedule": "暂停维护计划",
  "Resume schedule": "恢复维护计划", "Raise follow-up work": "创建点检后续工单", Restock: "备件入库",
  "Issue to work order": "备件发放到工单", "Apply to asset": "更新设备计量值"
};

function tx(zh, en) { return ui.language === "en" ? en : zh; }
function localizeLabel(value) { return ui.language === "en" ? enLabels[value] || value : zhLabels[value] || value; }
function localizeValue(value) { return ui.language === "en" ? value : ({ Pass: "正常", Fail: "有异常", Conditional: "有条件通过" })[value] || zhValues[value] || value; }
function localizeActionLabel(value) { return ui.language === "en" ? value : zhActionLabels[value] || value; }

loadState();
window.addEventListener("resize", updateInventoryTableHeight);
mobileLayout.addEventListener("change", () => {
  if (!ui.data || !["calendar", "historyCalendar"].includes(ui.view)) return;
  disposeCalendar();
  renderMaintenanceCalendar();
});
document.addEventListener("error", (event) => {
  if (event.target instanceof HTMLImageElement && event.target.matches("[data-maintenance-image]")) {
    const card = event.target.closest("[data-maintenance-image-card]");
    card?.classList.add("is-broken");
    const zoom = card?.matches('[data-action="view-maintenance-image"]') ? card : card?.querySelector('[data-action="view-maintenance-image"]');
    if (zoom) zoom.disabled = true;
  }
}, true);

document.addEventListener("click", async (event) => {
  const target = event.target.closest("[data-action]");
  if (!target || ui.busy) return;
  const action = target.dataset.action;
  const value = target.dataset.value || "";
  if (action === "export-maintenance") {
    openMaintenanceExport();
  } else if (action === "edit-inspection-record") {
    openInspectionRecordEditor(target.dataset.id);
  } else if (action === "delete-inspection-record") {
    if (window.confirm(tx("删除这条点检记录？可在已归档中恢复。", "Remove this inspection record? It can be restored from Archived."))) {
      if (await mutate(`/api/inspections/${encodeURIComponent(target.dataset.id)}/archive`, { method: "POST" }, tx("点检记录已删除。", "Inspection deleted."))) closeAllModals();
    }
  } else if (action === "open-maintenance-backfill") {
    openMaintenanceBackfill();
  } else if (action === "backfill-month") {
    const form = target.closest("form");
    const date = new Date(`${form.dataset.month}-01T12:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + Number(value));
    form.dataset.month = date.toISOString().slice(0, 7);
    renderBackfillCalendar(form);
  } else if (action === "backfill-date") {
    const form = target.closest("form");
    if (!form.dataset.saving) { form.elements.completedDate.value = target.dataset.date; renderBackfillCalendar(form); }
  } else if (action === "history-record") {
    openCalendarDate(target.dataset.date, target.dataset.id, true);
  } else if (action === "select-calendar-entry") {
    const modal = target.closest(".date-history-modal");
    const entry = maintenanceCalendarEvents().find(event => event.id === target.dataset.id && event.start === modal?.dataset.date);
    if (!entry) return;
    modal.querySelectorAll(".maintenance-item-button").forEach(button => button.classList.toggle("active", button.dataset.id === entry.id));
    modal.querySelector("[data-maintenance-detail]").innerHTML = calendarEntryDetail(entry);
    showMobileWorkspaceDetail(modal);
  } else if (action === "nav") {
    if (value === "inspections") ui.inspectionAssetId = "";
    if (value === "maintenanceRecords") ui.maintenanceRecords = {};
    ui.view = value;
    ui.selected = null;
    restoreControls(value);
    render();
    if (matchMedia("(max-width: 820px)").matches) window.scrollTo(0, 0);
    if (value === "permissions") void loadPermissionProfiles();
  } else if (action === "toggle-equipment-filters") {
    const expanded = target.getAttribute("aria-expanded") !== "true";
    if (expanded) ui.openEquipmentFilters.add(ui.view);
    else ui.openEquipmentFilters.delete(ui.view);
    target.setAttribute("aria-expanded", String(expanded));
    target.closest(".equipment-filter-tools")?.classList.toggle("filters-open", expanded);
  } else if (action === "calendar-prev") {
    maintenanceCalendar?.prev();
    syncCalendarDateInput();
  } else if (action === "calendar-next") {
    maintenanceCalendar?.next();
    syncCalendarDateInput();
  } else if (action === "calendar-today") {
    maintenanceCalendar?.today();
    syncCalendarDateInput();
  } else if (action === "calendar-go-date") {
    const dateInput = document.querySelector("[data-calendar-date]");
    if (dateInput?.value) maintenanceCalendar?.gotoDate(dateInput.value);
    syncCalendarDateInput();
  } else if (action === "mobile-calendar-date") {
    ui.mobilePlanDate = target.dataset.date;
    renderMobilePlanCalendar(maintenanceCalendarEvents());
    document.querySelector('.mobile-month-day[aria-pressed="true"]')?.focus({ preventScroll: true });
  } else if (action === "mobile-calendar-month") {
    const [year, month] = (ui.mobilePlanDate || todayIsoLocal()).split("-").map(Number);
    ui.mobilePlanDate = new Date(Date.UTC(year, month - 1 + Number(value), 1)).toISOString().slice(0, 10);
    renderMobilePlanCalendar(maintenanceCalendarEvents());
    document.querySelector(`[data-action="mobile-calendar-month"][data-value="${value}"]`)?.focus({ preventScroll: true });
  } else if (action === "mobile-calendar-today") {
    ui.mobilePlanDate = todayIsoLocal();
    renderMobilePlanCalendar(maintenanceCalendarEvents());
    document.querySelector('.mobile-month-day[aria-pressed="true"]')?.focus({ preventScroll: true });
  } else if (action === "open-mobile-calendar-task") {
    openDateMaintenanceItems(target.dataset.date, target.dataset.id, true);
  } else if (action === "select-row") {
    rememberMobileRecordList(ui.view);
    ui.selected = { collection: target.dataset.collection, id: target.dataset.id };
    renderCollection(ui.view);
    focusMobileRecordDetail(ui.view);
  } else if (action === "open-record") {
    ui.view = target.dataset.collection;
    ui.selected = { collection: target.dataset.collection, id: target.dataset.id };
    restoreControls(ui.view);
    render();
    focusMobileRecordDetail(ui.view);
  } else if (action === "new") {
    value === "parts" ? openSparePartEditor() : openEditor(value);
  } else if (action === "new-repair-global") {
    openAssetRepairEditor("", "", true);
  } else if (action === "open-asset-inspections") {
    ui.inspectionAssetId = target.dataset.id;
    ui.view = "inspections";
    ui.selected = null;
    restoreControls(ui.view);
    render();
    if (mobileLayout.matches) window.scrollTo(0, 0);
  } else if (action === "new-inspection") {
    openInspectionReport(ui.inspectionAssetId || "");
  } else if (action === "edit-inspection-template") {
    openInspectionTemplate(target.dataset.id);
  } else if (action === "add-inspection-question") {
    const rows = target.form.querySelector("[data-inspection-questions]");
    if (rows.childElementCount >= 30) return showToast(tx("最多 30 个点检项。", "Up to 30 inspection questions."), true);
    rows.insertAdjacentHTML("beforeend", inspectionQuestionEditor());
    rows.lastElementChild.querySelector("input").focus();
  } else if (action === "remove-inspection-question") {
    target.closest("[data-inspection-question]")?.remove();
  } else if (action === "inspection-abnormal-only") {
    const active = target.getAttribute("aria-pressed") !== "true";
    target.setAttribute("aria-pressed", String(active));
    target.closest(".inspection-detail").classList.toggle("inspection-abnormal-only", active);
  } else if (action === "edit") {
    target.dataset.collection === "parts" ? openSparePartEditor(target.dataset.id) : openEditor(target.dataset.collection, target.dataset.id);
  } else if (action === "open-maintenance-items") {
    openMaintenanceItems(target.dataset.id);
  } else if (action === "open-asset-repairs") {
    openAssetRepairs(target.dataset.id);
  } else if (action === "select-asset-repair") {
    selectAssetRepair(target.dataset.assetId, target.dataset.id);
  } else if (action === "add-asset-repair") {
    openAssetRepairEditor(target.dataset.assetId);
  } else if (action === "edit-asset-repair") {
    openAssetRepairEditor(target.dataset.assetId, target.dataset.id, ui.view === "repairRecords");
  } else if (action === "remove-repair-image") {
    const editor = target.closest(".repair-image-editor");
    const images = readRepairImages(editor);
    images.splice(Number(target.dataset.index), 1);
    renderRepairImagePreviews(editor, images);
  } else if (action === "delete-asset-repair") {
    const record = findRecord("repairRecords", target.dataset.id);
    if (record && window.confirm(tx(`确定永久删除维修记录“${record.title}”吗？此操作无法恢复。`, `Permanently delete repair record “${record.title}”?`))) {
      const assetId = record.assetId;
      if (await mutate(`/api/repairRecords/${encodeURIComponent(record.id)}`, { method: "DELETE" }, tx("维修记录已删除。", "Repair record deleted."))) {
        closeAllModals();
        if (ui.view === "repairRecords") {
          ui.selected = null;
          renderCollection("repairRecords");
        } else openAssetRepairs(assetId);
      }
    }
  } else if (action === "open-asset-parts") {
    openAssetSpareParts(target.dataset.id);
  } else if (action === "open-part-asset-usage") {
    openPartAssetUsage(target.dataset.id, target.dataset.linkId || "");
  } else if (action === "select-part-asset-usage") {
    selectPartAssetUsage(target.dataset.id, target.dataset.linkId);
  } else if (action === "select-asset-spare-part") {
    selectAssetSparePart(target.dataset.assetId, target.dataset.id);
  } else if (action === "add-asset-spare-part") {
    openAssetSparePartEditor(target.dataset.assetId);
  } else if (action === "edit-asset-spare-part") {
    openAssetSparePartEditor(target.dataset.assetId, target.dataset.id);
  } else if (action === "add-spare-part-device") {
    addSparePartDevice(target.closest("form"), target.dataset.assetId);
  } else if (action === "remove-spare-part-device") {
    removeSparePartDevice(target.closest("form"), target.dataset.assetId);
  } else if (action === "add-professional-parameter") {
    addProfessionalParameter(target.closest("form"));
  } else if (action === "remove-professional-parameter") {
    target.closest("[data-professional-parameter]")?.remove();
  } else if (action === "toggle-spare-part-device") {
    toggleSparePartDevice(target);
  } else if (action === "set-language") {
    setLanguagePreference(value);
  } else if (action === "toggle-sidebar") {
    setSidebarPreference(!ui.sidebarCollapsed);
  } else if (action === "select-maintenance-item") {
    selectMaintenanceItem(target.dataset.assetId, target.dataset.id, target.dataset.dueDate || "");
  } else if (action === "add-maintenance-item") {
    openMaintenanceItemEditor(target.dataset.assetId);
  } else if (action === "edit-maintenance-item") {
    openMaintenanceItemEditor(target.dataset.assetId, target.dataset.id);
  } else if (action === "record-maintenance-work") {
    openMaintenanceWorkEditor(target.dataset.id, target.dataset.dueDate);
  } else if (action === "asset-maintenance-records") {
    showMaintenanceRecords(target.dataset.id);
  } else if (action === "new-maintenance-record") {
    openMaintenanceWorkEditor("", "", ui.maintenanceRecords?.assetId || "");
  } else if (action === "edit-maintenance-record") {
    const row = findRecord("workOrders", target.dataset.id);
    if (isMaintenanceRecord(row) && !row.archivedAt && hasPermission(ui.data.session, "edit:maintenanceRecords")) {
      openMaintenanceWorkEditor("", "", row.assetId, row);
    }
  } else if (action === "delete-maintenance-record") {
    const row = findRecord("workOrders", target.dataset.id);
    if (isMaintenanceRecord(row) && !row.archivedAt && hasPermission(ui.data.session, "delete:maintenanceRecords") &&
        window.confirm(tx("删除后，这条记录将从维护列表移除，已安排的维护日期保持不变。确定删除？", "Remove this maintenance record? Scheduled dates will stay as they are."))) {
      await mutate(`/api/maintenance-records/${encodeURIComponent(row.id)}`, { method: "DELETE" }, tx("维护记录已删除。", "Maintenance record removed."));
    }
  } else if (action === "select-maintenance-record") {
    rememberMobileRecordList("maintenanceRecords");
    ui.maintenanceRecords.selectedId = target.dataset.id;
    renderMaintenanceRecords();
    focusMobileRecordDetail("maintenanceRecords");
  } else if (action === "back-to-record-list") {
    returnToMobileRecordList();
  } else if (action === "back-to-workspace-list") {
    const workspace = target.closest(".maintenance-workspace");
    const backdrop = workspace?.closest(".modal-backdrop");
    if (!backdrop) return;
    workspace.classList.remove("shows-mobile-detail");
    workspace.querySelector(".maintenance-item-button.active")?.focus({ preventScroll: true });
    backdrop.scrollTop = workspaceListPositions.get(workspace) || 0;
    workspaceListPositions.delete(workspace);
  } else if (action === "clear-maintenance-record-filters") {
    showMaintenanceRecords(ui.maintenanceRecords?.assetId || "");
  } else if (action === "view-maintenance-image") {
    openMaintenanceImage(target.dataset.src, target.closest("[data-repair-image]")?.querySelector("textarea")?.value.trim() || target.dataset.caption);
  } else if (action === "image-zoom-in") {
    setImageViewerZoom((imageViewerState?.scale || 1) + .25);
  } else if (action === "image-zoom-out") {
    setImageViewerZoom((imageViewerState?.scale || 1) - .25);
  } else if (action === "image-zoom-reset") {
    resetImageViewer();
  } else if (action === "add-maintenance-step") {
    addMaintenanceStep(target.closest("form"));
  } else if (action === "remove-maintenance-step") {
    const form = target.closest("form");
    if ((form?.querySelectorAll(".maintenance-step-row").length || 0) <= 1) {
      showToast("至少保留一个操作步骤。", true);
      return;
    }
    target.closest(".maintenance-step-row")?.remove();
    renumberMaintenanceSteps(form);
  } else if (action === "remove-maintenance-step-image") {
    const row = target.closest(".maintenance-step-row");
    const hidden = row?.querySelector('input[name="stepExistingImages"]');
    if (!hidden) return;
    const images = JSON.parse(hidden.value || "[]");
    images.splice(Number(target.dataset.index), 1);
    hidden.value = JSON.stringify(images);
    row.querySelector("[data-existing-step-images]").innerHTML = maintenanceExistingImageMarkup(images);
  } else if (action === "close-modal") {
    closeModal();
  } else if (action === "purge-asset") {
    const asset = findRecord("assets", target.dataset.id);
    if (!asset) return;
    const counts = assetRemovalCounts(ui.data, asset);
    const lines = [
      tx("永久删除设备及以下数据（含已归档），无法撤销", "Permanently delete asset and all listed data including archives"),
      asset.assetTag + " · " + asset.name,
      tx("维护事项 / 工单及维护记录", "Schedules / work orders") + "  " + counts.preventiveSchedules + " / " + counts.workOrders,
      tx("点检项 / 点检记录", "Inspection items / records") + "  " + counts.inspectionItems + " / " + counts.inspections,
      tx("维修记录 / 计量记录", "Repairs / readings") + "  " + counts.repairRecords + " / " + counts.meterReadings,
      tx("备件关联（保留备件）", "Part links (parts retained)") + "  " + counts.assetSpareParts,
    ];
    openModal(`<header><div><h3>${escapeHtml(lines[1])}</h3><p>${lines[0]}</p></div>
      <button class="icon-btn" data-action="close-modal" aria-label="${tx("关闭","Close")}">${icon("close")}</button></header>
      <form id="asset-purge-form">
        <div class="maintenance-info-block">${lines.slice(2,6).map(line => escapeHtml(line)).join("<br>")}</div>
        <div class="form-actions"><button type="button" class="btn" data-action="close-modal">${tx("取消","Cancel")}</button>
        <button class="btn danger-quiet" type="submit">${tx("确认永久删除","Delete permanently")}</button></div>
      </form>`);
    const form = document.getElementById("asset-purge-form");
    const submit = form.querySelector("[type=submit]");
    form.querySelector("button[type=button]").focus();
    form.onsubmit = async event => {
      event.preventDefault();
      event.stopPropagation();
      if (submit.disabled) return;
      submit.disabled = true;
      if (await mutate("/api/assets/" + encodeURIComponent(asset.id), { method: "DELETE", body: { name: asset.name, assetTag: asset.assetTag, counts } }, tx("设备及关联记录已删除。", "Asset and records deleted."))) {
        if (form.isConnected) closeModal();
        ui.selected = null;
        render();
      } else {
        submit.disabled = false;
      }
    };
  } else if (action === "delete-part") {
    const part = findRecord("parts", target.dataset.id);
    if (!part) return;
    const linkCount = activeRows("assetSpareParts").filter((link) => link.partId === part.id).length;
    const prompt = tx(
      `确定永久删除“${part.name}”吗？这会同时解除 ${linkCount} 条设备关联，且无法恢复。历史工单中的领用记录会保留。`,
      `Permanently delete “${part.name}”? This also removes ${linkCount} asset link(s) and cannot be undone. Historical work-order usage is preserved.`
    );
    if (window.confirm(prompt)) {
      ui.selected = null;
      await mutate(`/api/parts/${encodeURIComponent(part.id)}`, { method: "DELETE" }, tx("备件已删除。", "Part deleted."));
    }
  } else if (action === "delete-asset-spare-part") {
    const link = findRecord("assetSpareParts", target.dataset.id);
    const asset = findRecord("assets", target.dataset.assetId);
    const part = link ? findRecord("parts", link.partId) : null;
    if (!link || !asset) return;
    const prompt = tx(
      `确定从“${asset.name}”移除“${part?.name || "该备件"}”吗？备件库主档不会被删除。`,
      `Remove “${part?.name || "this part"}” from “${asset.name}”? The part-library record will not be deleted.`
    );
    if (window.confirm(prompt)) {
      await mutate(`/api/assetSpareParts/${encodeURIComponent(link.id)}`, { method: "DELETE" }, tx("已从当前设备移除备件。", "Part removed from this asset."));
      openAssetSpareParts(asset.id);
    }
  } else if (action === "archive") {
    if (window.confirm("Archive this record? Related active records may block the action.")) {
      if (await mutate(`/api/${encodeURIComponent(target.dataset.collection)}/${encodeURIComponent(target.dataset.id)}/archive`, { method: "POST" }, tx("已归档", "Record archived")) && target.dataset.collection === "preventiveSchedules") closeAllModals();
    }
  } else if (action === "restore") {
    await mutate(`/api/${encodeURIComponent(target.dataset.collection)}/${encodeURIComponent(target.dataset.id)}/restore`, { method: "POST" }, "Record restored.");
  } else if (action === "workflow") {
    const workflow = ui.data.config.actions.find((item) => item.key === value);
    if (workflow?.fields?.length) openWorkflow(workflow, target.dataset.id);
    else await mutate(`/api/actions/${value}`, { method: "POST", body: { id: target.dataset.id } }, `${workflow?.label || "Workflow"} saved.`);
  } else if (action === "export-all") {
    window.location.href = "/api/export/all.json";
  } else if (action === "export-json") {
    window.location.href = exportUrl(value, "json");
  } else if (action === "export-csv") {
    window.location.href = exportUrl(value, "csv");
  } else if (action === "import") {
    openImport();
  } else if (action === "clear-filters") {
    resetControls();
    clearSavedControls(ui.view);
    renderCollection(ui.view);
  } else if (action === "auth-mode") {
    ui.authMode = value;
    if (value === "register") await refreshAuthStatus();
    else renderAuth();
  } else if (action === "refresh-challenge") {
    await refreshAuthChallenge();
  } else if (action === "logout") {
    await authRequest("/api/auth/logout", {});
    ui.data = null;
    ui.managedUsers = [];
    ui.managedUsersLoaded = false;
    await loadState();
  } else if (action === "approve-user") {
    const select = document.querySelector(`[data-user-level="${CSS.escape(target.dataset.id)}"]`);
    const ok = await authRequest(`/api/auth/users/${encodeURIComponent(target.dataset.id)}/approve`, { level: select?.value || "A5", accessScope: selectedAccountScope(target.closest("article")) });
    if (ok) await refreshAccountModal();
  } else if (action === "reject-user") {
    if (!window.confirm("确定拒绝这项加入申请吗？对方可以重新提交申请。")) return;
    const ok = await authRequest(`/api/auth/users/${encodeURIComponent(target.dataset.id)}/reject`, {});
    if (ok) await refreshAccountModal();
  } else if (action === "change-user-level") {
    const select = target.closest("article")?.querySelector("[data-user-level]");
    const ok = await authRequest(`/api/auth/users/${encodeURIComponent(target.dataset.id)}/level`, { level: select?.value || "A5" }, "PUT");
    if (ok) await refreshAccountModal();
  } else if (action === "change-user-scope") {
    const ok = await authRequest(`/api/auth/users/${encodeURIComponent(target.dataset.id)}/scope`, { accessScope: selectedAccountScope(target.closest("article")) }, "PUT");
    if (ok) await refreshAccountModal();
  } else if (action === "remove-user") {
    if (!window.confirm("确定删除这个账号吗？该账号会立即退出，今后需要重新申请才能使用。")) return;
    const ok = await authRequest(`/api/auth/users/${encodeURIComponent(target.dataset.id)}/remove`, {});
    if (ok) await refreshAccountModal();
  } else if (action === "disable-user" || action === "restore-user") {
    const disabling = action === "disable-user";
    if (disabling && !window.confirm("确定禁用这个账号吗？该账号会立即退出，恢复后才能重新登录。")) return;
    const ok = await authRequest(`/api/auth/users/${encodeURIComponent(target.dataset.id)}/${disabling ? "disable" : "restore"}`, {});
    if (ok) await refreshAccountModal();
  } else if (action === "open-approvals") {
    ui.accountTab = "approval";
    ui.accountSearch = "";
    openApprovalModal();
  } else if (action === "account-tab") {
    ui.accountTab = value;
    ui.accountSearch = "";
    openApprovalModal(false);
  } else if (action === "select-permission-level") {
    ui.permissionLevel = value;
    renderPermissions();
  } else if (action === "copy-permissions") {
    const form = target.closest("form");
    ui.permissionClipboard = {
      level: ui.permissionLevel,
      permissions: [...form.querySelectorAll('input[name="permissions"]:checked')].map((input) => input.value)
    };
    form.querySelector('[data-action="paste-permissions"]')?.removeAttribute("disabled");
    showToast(`已复制 ${ui.permissionLevel} 的权限选项。`);
  } else if (action === "paste-permissions") {
    if (!ui.permissionClipboard) return;
    const copied = new Set(ui.permissionClipboard.permissions);
    target.closest("form")?.querySelectorAll('input[name="permissions"]').forEach((input) => { input.checked = copied.has(input.value); });
    showToast(`已粘贴 ${ui.permissionClipboard.level} 的权限，请检查并保存。`);
  }
});

document.addEventListener("keydown", (event) => {
  if ((event.key === "Enter" || event.key === " ") && event.target.matches("tr[data-action='select-row'], tr[data-action='select-maintenance-record']")) {
    event.preventDefault();
    event.target.click();
  }
  if (event.key === "Escape") closeModal();
});

document.addEventListener("wheel", (event) => {
  if (!event.target.closest("[data-image-viewer-stage]")) return;
  event.preventDefault();
  setImageViewerZoom((imageViewerState?.scale || 1) + (event.deltaY < 0 ? .2 : -.2));
}, { passive: false });

document.addEventListener("pointerdown", beginImageViewerPan);
document.addEventListener("pointermove", moveImageViewerPan);
document.addEventListener("pointerup", endImageViewerPan);
document.addEventListener("pointercancel", endImageViewerPan);

document.addEventListener("input", (event) => {
  const target = event.target;
  if (target.closest("[data-auth-form]") && target.dataset.authTouched === "true") validateAuthField(target);
  if (target.matches("[data-search]")) {
    ui.search = target.value;
    saveControls(ui.view);
    const cursor = target.selectionStart;
    renderCollection(ui.view);
    const replacement = document.querySelector("[data-search]");
    replacement?.focus();
    replacement?.setSelectionRange(cursor, cursor);
  } else if (target.matches("[data-filter-field]")) {
    ui.filterField = target.value;
    ui.filterValue = "";
    ui.secondFilterField = "";
    ui.secondFilterValue = "";
    saveControls(ui.view);
    renderCollection(ui.view);
  } else if (target.matches("[data-filter-value]")) {
    ui.filterValue = target.value;
    ui.secondFilterField = "";
    ui.secondFilterValue = "";
    saveControls(ui.view);
    renderCollection(ui.view);
  } else if (target.matches("[data-second-filter-field]")) {
    ui.secondFilterField = target.value;
    ui.secondFilterValue = "";
    saveControls(ui.view);
    renderCollection(ui.view);
  } else if (target.matches("[data-second-filter-value]")) {
    ui.secondFilterValue = target.value;
    saveControls(ui.view);
    renderCollection(ui.view);
  } else if (target.matches("[data-sort]")) {
    ui.sort = target.value;
    saveControls(ui.view);
    renderCollection(ui.view);
  } else if (target.matches("[data-show-archived]")) {
    ui.showArchived = target.checked;
    ui.selected = null;
    saveControls(ui.view);
    renderCollection(ui.view);
  } else if (target.matches('select[name="planMode"]')) {
    syncMaintenancePlanMode(target.closest("form"));
  } else if (target.matches("[data-device-search]")) {
    renderSparePartDeviceResults(target.closest("form"), target.value);
  } else if (target.matches("[data-account-search]")) {
    ui.accountSearch = target.value;
    const results = document.querySelector("[data-account-results]");
    if (results) results.innerHTML = renderAccountResults();
  }
});

document.addEventListener("focusout", (event) => {
  if (event.target.closest("[data-auth-form]") && event.target.matches("input:not([type=hidden])")) validateAuthField(event.target, true);
});

document.addEventListener("change", async (event) => {
  const input = event.target;
  if (input.matches("[data-backfill-period]")) {
    const form = input.form;
    const calendar = input.closest("[data-backfill-calendar]");
    const year = calendar.querySelector("[data-backfill-year]").value;
    const month = calendar.querySelector("[data-backfill-month]").value;
    form.dataset.month = `${year}-${month}`;
    renderBackfillCalendar(form);
    form.querySelector(input.matches("[data-backfill-year]") ? "[data-backfill-year]" : "[data-backfill-month]").focus();
  }
  if (input.matches("[data-backfill-asset]")) {
    const select = input.form.elements.scheduleId;
    select.innerHTML = `<option value="">${tx("请选择维护事项", "Select maintenance item")}</option>` + activeRows("preventiveSchedules").filter(row => row.assetId === input.value).map(row => `<option value="${escapeAttr(row.id)}">${escapeHtml(row.name)}</option>`).join("");
    renderBackfillCalendar(input.form);
  }
  if (input.matches("[data-backfill-plan], [data-backfill-date]")) {
    if (input.name === "completedDate" && input.value) input.form.dataset.month = input.value.slice(0, 7);
    renderBackfillCalendar(input.form);
  }
  if (input.matches("[data-inspection-asset]")) renderInspectionQuestions(input.form, input.value);
  if (input.matches("[data-inspection-template-asset]")) renderInspectionTemplateFields(input.form, input.value);
  if (input.matches("[data-maintenance-record-asset]")) {
    const form = input.form;
    form.elements.planId.innerHTML = maintenanceTaskOptions(input.value);
    form.elements.planId.disabled = !input.value;
  }
  if (!input.files?.[0]) return;
  if (input.matches('[data-image-upload="single"]')) await previewCompressedImage(input);
  if (input.matches('[data-image-upload="installation"]')) await previewInstallationImages(input);
  if (input.matches('[data-image-upload="repair"]')) await previewRepairImages(input);
});

document.addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.target;
  if (form.matches("[data-entity-form]")) await submitEntityForm(form);
  else if (form.matches("[data-settings-form]")) await submitSettingsForm(form);
  else if (form.matches("[data-session-form]")) await submitSessionForm(form);
  else if (form.matches("[data-import-form]")) await submitImportForm(form);
  else if (form.matches("[data-workflow-form]")) await submitWorkflowForm(form);
  else if (form.matches("[data-maintenance-item-form]")) await submitMaintenanceItemForm(form);
  else if (form.matches("[data-inspection-template-form], [data-inspection-report-form]")) await submitInspection(form);
  else if (form.matches("[data-spare-part-form]")) await submitSparePartForm(form);
  else if (form.matches("[data-repair-form]")) await submitAssetRepairForm(form);
  else if (form.matches("[data-maintenance-export]")) exportMaintenanceTable(form);
  else if (form.matches("[data-inspection-record-edit]")) {
    const items = [...form.querySelectorAll("fieldset")].map((item, index) => ({
      status: form.elements[`result-${index}`].value, answer: item.querySelector("textarea").value
    }));
    if (await mutate(`/api/inspections/${encodeURIComponent(form.dataset.id)}`, { method: "PATCH", body: { items } }, tx("点检记录已更新。", "Inspection updated."))) closeAllModals();
  }
  else if (form.matches("[data-maintenance-backfill-form]")) await submitMaintenanceBackfill(form, event.submitter);
  else if (form.matches("[data-maintenance-work-form]")) await submitMaintenanceWork(form);
  else if (form.matches("[data-maintenance-record-filters]")) {
    const { filterAsset, from, to, query } = form.elements;
    if (from.value && to.value && from.value > to.value) return showToast(tx("开始日期不能晚于结束日期。", "Start date must not follow end date."), true);
    Object.assign(ui.maintenanceRecords, { filterAsset: filterAsset?.value || "", from: from.value, to: to.value, query: query.value.trim(), selectedId: "" });
    renderMaintenanceRecords();
  }
  else if (form.matches("[data-auth-form]")) await submitAuthForm(form);
  else if (form.matches("[data-permission-form]")) await submitPermissionForm(form);
  else if (form.matches("[data-new-permission-form]")) await submitNewPermissionForm(form);
});

async function loadState() {
  setBusy(true);
  try {
    const authResponse = await fetch("/api/auth/status");
    ui.auth = await authResponse.json();
    if (!ui.auth.authenticated) {
      ui.authMode = ui.auth.bootstrapRequired ? "bootstrap" : "login";
      renderAuth();
      return;
    }
    const response = await fetch("/api/state");
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["State request failed."]).join(" "));
    ui.data = payload;
    document.title = `${ui.data.config.name} · Maintenance control`;
    render();
  } catch (error) {
    app.innerHTML = `<main class="boot-panel"><div class="brand-mark large">${icon("wrench")}</div><h1>MaintainStuff is offline</h1><p>${escapeHtml(error.message)}</p><p class="small">Start the local server, then reload this page.</p></main>`;
  } finally {
    setBusy(false);
  }
}

function renderAuth(message = "", isError = false) {
  const status = ui.auth || {};
  const mode = status.bootstrapRequired ? "bootstrap" : ui.authMode;
  const isRegistration = mode === "register";
  const title = mode === "bootstrap" ? "创建系统所有者" : isRegistration ? "申请加入系统" : "登录 MaintainStuff";
  const fields = mode === "login" ? `
    <label><span>账号名</span><input name="username" autocomplete="username" required></label>
    <label><span>密码</span><input name="password" type="password" autocomplete="current-password" required></label>` : `
    <label><span>真实姓名</span><input name="realName" autocomplete="name" maxlength="50" required><small data-auth-feedback="realName" aria-live="polite"></small></label>
    <label><span>账号名</span><input name="username" autocomplete="username" maxlength="32" required><small>3–32位字母、数字、点、下划线或短横线</small><small data-auth-feedback="username" aria-live="polite"></small></label>
    <label><span>密码</span><input name="password" type="password" autocomplete="new-password" minlength="8" required><small>至少8位，并包含字母和数字</small><small data-auth-feedback="password" aria-live="polite"></small></label>
    <label><span>重复密码</span><input name="confirmPassword" type="password" autocomplete="new-password" minlength="8" required><small data-auth-feedback="confirmPassword" aria-live="polite"></small></label>
    ${isRegistration ? `<label><span>图片验证</span><span class="auth-challenge"><img data-challenge-image src="${escapeAttr(status.challenge?.image || "")}" alt="五位数字验证码"><button class="btn compact" data-action="refresh-challenge" type="button">换一张</button></span><input name="challengeAnswer" inputmode="numeric" maxlength="5" autocomplete="off" placeholder="输入图片中的五位数字" required ${status.challenge?.id ? "" : "disabled"}><small data-auth-feedback="challengeAnswer" aria-live="polite"></small><input name="challengeId" type="hidden" value="${escapeAttr(status.challenge?.id || "")}"></label>` : ""}`;
  app.className = "auth-shell";
  app.innerHTML = `<main class="auth-page"><section class="auth-card"><div class="brand-mark large">${icon("wrench")}</div><p class="eyebrow">设备管理系统</p><h1>${title}</h1><p>${mode === "bootstrap" ? "首次使用需要创建系统所有者；对外显示身份为 A4。" : isRegistration ? "提交后需要管理员审批才能登录。" : "请使用已审批的账号进入系统。"}</p><div data-auth-message ${message ? `class="auth-message${isError ? " error" : ""}"` : "hidden"}>${escapeHtml(message)}</div><form data-auth-form data-mode="${mode}" novalidate>${fields}<button class="btn primary" type="submit">${mode === "login" ? "登录" : mode === "bootstrap" ? "创建账号并进入系统" : "提交申请"}</button></form>${!status.bootstrapRequired ? `<div class="auth-switch">${mode === "login" ? `没有账号？<button data-action="auth-mode" data-value="register" type="button">申请加入</button>` : `已有账号？<button data-action="auth-mode" data-value="login" type="button">返回登录</button>`}</div>` : ""}</section></main>`;
}

async function refreshAuthStatus() {
  try {
    const response = await fetch(`/api/auth/status?refresh=${Date.now()}`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["验证码加载失败。 "]).join(" "));
    ui.auth = payload;
    ui.authMode = payload.bootstrapRequired ? "bootstrap" : "register";
    renderAuth();
  } catch (error) { renderAuth(error.message, true); }
}

async function refreshAuthChallenge() {
  try {
    const response = await fetch(`/api/auth/status?refresh=${Date.now()}`, { cache: "no-store" });
    const payload = await response.json();
    if (!response.ok || !payload.challenge?.image) throw new Error("验证码加载失败，请稍后重试。");
    ui.auth = payload;
    const form = document.querySelector('[data-auth-form][data-mode="register"]');
    if (!form) return;
    form.querySelector("[data-challenge-image]").src = payload.challenge.image;
    form.elements.challengeId.value = payload.challenge.id;
    form.elements.challengeAnswer.value = "";
    validateAuthField(form.elements.challengeAnswer);
  } catch (error) { showAuthMessage(error.message, true); }
}

function showAuthMessage(message, isError = false) {
  const box = document.querySelector("[data-auth-message]");
  if (!box) return;
  box.hidden = !message;
  box.className = `auth-message${isError ? " error" : ""}`;
  box.textContent = message;
}

function validateAuthField(input, force = false) {
  const form = input.closest("[data-auth-form]");
  if (!form || !input.name || input.name === "challengeId") return true;
  if (force) input.dataset.authTouched = "true";
  const value = input.value.trim();
  let error = "";
  if (force || value) {
    if (input.name === "realName" && (value.length < 2 || value.length > 50)) error = "请填写 2–50 个字符的真实姓名。";
    if (input.name === "username" && !/^[a-z0-9][a-z0-9._-]{2,31}$/i.test(value)) error = "账号名须为 3–32 位字母、数字、点、下划线或短横线。";
    if (input.name === "password" && form.dataset.mode !== "login") {
      if (input.value.length < 8 || input.value.length > 128) error = "密码需要 8–128 位。";
      else if (!/[a-z]/i.test(input.value) || !/\d/.test(input.value)) error = "密码至少包含一个字母和一个数字。";
    }
    if (input.name === "confirmPassword" && input.value !== form.elements.password.value) error = "两次输入的密码不一致。";
    if (input.name === "challengeAnswer" && !/^\d{5}$/.test(value)) error = "请输入图片中的五位数字。";
    if (form.dataset.mode === "login" && !value) error = "请填写账号名和密码。";
  }
  const feedback = form.querySelector(`[data-auth-feedback="${input.name}"]`);
  if (feedback) {
    feedback.textContent = error || (value ? "符合要求" : "");
    feedback.className = error ? "auth-feedback error" : value ? "auth-feedback valid" : "auth-feedback";
  }
  input.setAttribute("aria-invalid", error ? "true" : "false");
  if (input.name === "password" && form.elements.confirmPassword?.value) validateAuthField(form.elements.confirmPassword);
  return !error;
}

async function submitAuthForm(form) {
  const fields = form.dataset.mode === "login" ? ["username", "password"] : ["realName", "username", "password", "confirmPassword", ...(form.dataset.mode === "register" ? ["challengeAnswer"] : [])];
  const invalid = fields.map((name) => form.elements[name]).filter((input) => !validateAuthField(input, true));
  if (invalid.length) {
    if (form.dataset.mode === "login") showAuthMessage("请填写有效的账号名和密码。", true);
    invalid[0].focus();
    return;
  }
  const body = Object.fromEntries(new FormData(form));
  const mode = form.dataset.mode;
  const path = mode === "bootstrap" ? "/api/auth/bootstrap" : mode === "register" ? "/api/auth/register" : "/api/auth/login";
  const result = await authRequest(path, body);
  if (!result) {
    if (mode === "register") await refreshAuthChallenge();
    return;
  }
  if (mode === "register") {
    const response = await fetch("/api/auth/status");
    ui.auth = await response.json();
    ui.authMode = "login";
    renderAuth("申请已提交，等待管理员审批。");
    return;
  }
  await loadState();
}

async function authRequest(path, body, method = "POST") {
  setBusy(true);
  try {
    const response = await fetch(path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["请求失败。 "]).join(" "));
    return payload || true;
  } catch (error) {
    if (ui.data) showToast(error.message, true);
    else showAuthMessage(error.message, true);
    return null;
  } finally { setBusy(false); }
}

async function mutate(path, options, successMessage) {
  setBusy(true);
  try {
    const response = await fetch(path, {
      method: options.method || "POST",
      headers: { "content-type": "application/json" },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["Request failed."]).join(" "));
    ui.data = payload;
    showToast(successMessage);
    render();
    return true;
  } catch (error) {
    showToast(error.message, true);
    return false;
  } finally {
    setBusy(false);
  }
}

function render() {
  if (!ui.data) return;
  if (!canViewPage(ui.data.session, ui.view)) {
    ui.view = ["calendar", "historyCalendar", ...equipmentViews, "parts", "settings"].find(view => canViewPage(ui.data.session, view));
    ui.selected = null;
  }
  if (!canViewPage(ui.data.session, ui.lastEquipmentView)) ui.lastEquipmentView = equipmentViews.find(view => canViewPage(ui.data.session, view)) || "settings";
  if (equipmentViews.includes(ui.view)) ui.lastEquipmentView = ui.view;
  disposeCalendar();
  applyTheme(ui.data.config.theme);
  app.className = `app-shell${ui.busy ? " is-busy" : ""}${ui.sidebarCollapsed ? " sidebar-collapsed" : ""}`;
  app.innerHTML = `
    <aside class="sidebar">
      <div class="brand">
        <div class="brand-mark">${icon("wrench")}</div>
      <div><h1>${escapeHtml(ui.data.config.name)}</h1><p>${tx("设备维护管理", "Local maintenance control")}</p></div>
      </div>
      <div class="workspace-chip user-chip" title="@${escapeAttr(ui.data.session.username || "")}"><div class="user-chip-copy"><span>${escapeHtml(ui.data.session.userName || ui.data.session.username || "")}</span><small>${escapeHtml(ui.data.session.level || "")}</small></div><button class="user-chip-logout" data-action="logout" type="button" aria-label="${tx("退出登录", "Sign out")}" title="${tx("退出登录", "Sign out")}">${icon("logout")}</button></div>
      <nav class="nav" aria-label="Product navigation">
        ${hasPermission(ui.data.session, "view:planCalendar") ? navButton("calendar", tx("计划表", "Schedule"), "calendar") : ""}
        ${hasPermission(ui.data.session, "view:historyCalendar") ? navButton("historyCalendar", tx("日期表", "History calendar"), "calendar") : ""}
        ${navButton("maintenanceRecords", tx("维护记录", "Maintenance records"), "work")}
        ${navButton("inspections", tx("点检记录", "Inspections"), "inspection")}
        ${ui.data.config.collections.filter((collection) => ["assets", "repairRecords", "parts"].includes(collection.key)).map((collection) => navButton(collection.key, localizeLabel(collection.label), collection.icon || "table")).join("")}
        ${navButton("activity", tx("活动记录", "Activity"), "activity")}
        ${ui.data.session.systemOwner ? navButton("permissions", tx("权限管理", "Permissions"), "shield") : ""}
        ${navButton("settings", tx("设置", "Settings"), "settings")}
      </nav>
      <div class="sidebar-foot">
        <div class="sidebar-tool-row">${canUseFullData() ? `<button class="sidebar-action" data-action="export-all" title="${tx("导出全部数据", "Export workspace")}">${icon("download")} <span>${tx("导出全部数据", "Export workspace")}</span></button>` : ""}${languageSwitcher()}${sidebarToggle()}</div>
        <span>Self-hosted · SQLite-free JSON store · MIT</span>
      </div>
    </aside>
    ${mobileNavigation()}
    <main class="main"><div id="view-root"></div></main>
  `;
  if (["calendar", "historyCalendar"].includes(ui.view)) renderMaintenanceCalendar();
  else if (ui.view === "maintenanceRecords") renderMaintenanceRecords();
  else if (ui.view === "dashboard") renderDashboard();
  else if (ui.view === "settings") renderSettings();
  else if (ui.view === "permissions") renderPermissions();
  else if (ui.view === "activity") renderActivityView();
  else renderCollection(ui.view);
}

function mobileNavigation() {
  const session = ui.data.session;
  const equipmentActive = equipmentViews.includes(ui.view);
  const items = [
    ...hasPermission(session, "view:planCalendar") ? [["calendar", tx("计划表", "Schedule"), "calendar", ui.view === "calendar"]] : [],
    ...hasPermission(session, "view:historyCalendar") ? [["historyCalendar", tx("日期表", "History"), "calendar", ui.view === "historyCalendar"]] : [],
    [ui.lastEquipmentView, tx("设备相关", "Equipment"), "asset", equipmentActive],
    ["parts", tx("备件", "Parts"), "parts", ui.view === "parts"],
    ["settings", tx("设置", "Settings"), "settings", ["settings", "activity", "permissions"].includes(ui.view)]
  ];
  const tabs = [
    ["assets", tx("设备管理", "Assets")],
    ["maintenanceRecords", tx("维护记录", "Maintenance")],
    ["repairRecords", tx("维修记录", "Repairs")],
    ["inspections", tx("点检记录", "Inspections")]
  ].filter(([view]) => canViewPage(session, view));
  return `
    <header class="mobile-header">
      <div class="mobile-account-bar">
        <strong class="mobile-brand">${escapeHtml(ui.data.config.name)}</strong>
        <div class="mobile-account-name"><strong>${escapeHtml(session.userName || session.username || "")}</strong><small>${escapeHtml(session.level || "")}</small></div>
        <button class="user-chip-logout" data-action="logout" type="button" aria-label="${tx("退出登录", "Sign out")}">${icon("logout")}</button>
      </div>
    </header>
    ${equipmentActive ? `<nav class="mobile-equipment-tabs" aria-label="${tx("设备相关", "Equipment pages")}">
      ${tabs.map(([view, label]) => `<button type="button" data-action="nav" data-value="${view}" ${view === ui.view ? 'aria-current="page"' : ""}>${label}</button>`).join("")}
    </nav>` : ""}
    <nav class="mobile-bottom-nav" aria-label="${tx("主导航", "Main navigation")}">
      ${items.filter(([view, label]) => canViewPage(session, view) && (label !== tx("设备相关", "Equipment") || tabs.length)).map(([view, label, iconName, active]) => `<button type="button" data-action="nav" data-value="${view}" ${active ? 'aria-current="page"' : ""}>${icon(iconName)}<span>${label}</span></button>`).join("")}
    </nav>`;
}

function languageSwitcher() {
  const language = ui.language === "en" ? "en" : "zh";
  return `<div class="language-control"><div class="language-switch ${language === "en" ? "is-en" : "is-zh"}" role="radiogroup" aria-label="${tx("界面语言", "Interface language")}"><span class="language-thumb" aria-hidden="true">${language === "en" ? "EN" : "中"}</span><button data-action="set-language" data-value="en" role="radio" aria-checked="${language === "en"}" aria-label="${tx("切换到英文", "Switch to English")}" type="button">EN</button><button data-action="set-language" data-value="zh" role="radio" aria-checked="${language === "zh"}" aria-label="${tx("切换到中文", "Switch to Chinese")}" type="button">中</button></div></div>`;
}

function sidebarToggle() {
  const label = ui.sidebarCollapsed ? tx("展开侧栏", "Expand sidebar") : tx("收起侧栏", "Collapse sidebar");
  const iconName = ui.sidebarCollapsed ? "sidebar-expand" : "sidebar-collapse";
  return `<button class="sidebar-collapse" data-action="toggle-sidebar" type="button" aria-label="${label}" title="${label}">${icon(iconName)}</button>`;
}

function loadLanguagePreference() {
  try { return window.localStorage.getItem("maintainstuff-language") === "en" ? "en" : "zh"; } catch { return "zh"; }
}

function setLanguagePreference(language) {
  ui.language = language === "en" ? "en" : "zh";
  try { window.localStorage.setItem("maintainstuff-language", ui.language); } catch {}
  render();
}

function loadSidebarPreference() {
  try { return window.localStorage.getItem("maintainstuff-sidebar-collapsed") === "true"; } catch { return false; }
}

function setSidebarPreference(collapsed) {
  ui.sidebarCollapsed = Boolean(collapsed);
  try { window.localStorage.setItem("maintainstuff-sidebar-collapsed", String(ui.sidebarCollapsed)); } catch {}
  render();
}

async function renderMaintenanceCalendar() {
  const root = document.querySelector("#view-root");
  const view = ui.view;
  root.innerHTML = `<div class="empty-state">${tx("正在加载日历…", "Loading calendar…")}</div>`;
  try {
    const response = await fetch(`/api/calendars/${view === "historyCalendar" ? "history" : "plan"}`);
    if (ui.view !== view || !root.isConnected) return;
    if (!response.ok) {
      const message = response.status === 403 ? tx("当前身份没有此日历的查看权限。", "Calendar access denied.") : response.status === 401 ? tx("登录已失效，请重新登录。", "Please sign in again.") : tx("日历服务未能加载，请确认程序已重启后刷新页面。", "Calendar service unavailable. Restart the server and refresh.");
      root.innerHTML = `<div class="empty-state">${message}</div>`; return;
    }
  } catch { if (root.isConnected) root.innerHTML = `<div class="empty-state">${tx("日历加载失败，请刷新重试。", "Calendar failed to load. Please retry.")}</div>`; return; }
  const history = view === "historyCalendar";
  const events = maintenanceCalendarEvents();
  const overdueCount = events.filter((event) => event.extendedProps.overdueDays > 0).length;
  root.innerHTML = `
    <section class="topbar calendar-head">
      <div><span class="eyebrow">${tx("设备任务", "Equipment tasks")}</span><h2>${history ? tx("日期表", "History calendar") : tx("计划表", "Schedule")}</h2><p>${history ? tx("按日期查看待执行计划与历史维护、点检、维修记录。", "View pending plans and past maintenance, inspection and repair records by date.") : tx("查看待执行计划，包含今天、未来和逾期未完成的任务。", "View pending plans, including today, future and overdue tasks.")}</p></div>
      <div class="calendar-summary"><span><b>${events.length}</b> ${history ? tx("条记录", "records") : tx("个当前计划", "current plans")}</span><span ${history ? "hidden" : ""} class="${overdueCount ? "is-overdue" : ""}"><b>${overdueCount}</b> ${tx("个逾期", "overdue")}</span></div>
    </section>
    ${mobileLayout.matches ? '<div id="mobile-plan-calendar"></div>' : `
    <section class="calendar-toolbar" aria-label="日历导航">
      <div class="calendar-stepper">
        <button class="btn" data-action="calendar-prev" aria-label="${tx("上个月", "Previous month")}">${icon("chevron-left")} ${tx("上个月", "Previous")}</button>
        <button class="btn" data-action="calendar-today">${tx("今天", "Today")}</button>
        <button class="btn" data-action="calendar-next" aria-label="${tx("下个月", "Next month")}">${tx("下个月", "Next")} ${icon("chevron-right")}</button>
      </div>
      <label class="calendar-date-jump"><span>${tx("跳转到日期", "Go to date")}</span><input type="date" data-calendar-date value="${escapeAttr(todayIsoLocal())}"><button class="btn primary" data-action="calendar-go-date">${tx("查看", "Go")}</button></label>
    </section>
    <section class="panel calendar-panel">
      <div id="maintenance-calendar"></div>
    </section>
    ${history ? `<section class="calendar-legend"><span><i class="legend-dot scheduled"></i>${tx("待执行计划", "Pending plans")}</span><span><i class="legend-dot recorded"></i>${tx("历史记录", "Recorded work")}</span></section>` : ""}
    <section ${history ? "hidden" : ""} class="calendar-legend" aria-label="${tx("状态说明", "Status legend")}"><span><i class="legend-dot scheduled"></i>${tx("已有任务", "Task created")}</span><span><i class="legend-dot pending"></i>${tx("计划待生成", "Pending generation")}</span><span><i class="legend-dot overdue"></i>${tx("已逾期", "Overdue")}</span></section>
    `}
  `;

  if (mobileLayout.matches) {
    renderMobilePlanCalendar(events);
    return;
  }

  const calendarElement = document.querySelector("#maintenance-calendar");
  if (!calendarElement || !window.FullCalendar?.Calendar) {
    calendarElement.innerHTML = `<div class="empty-state"><strong>日历组件未能加载</strong><span>请刷新页面后重试。</span></div>`;
    return;
  }
  maintenanceCalendar = new window.FullCalendar.Calendar(calendarElement, {
    initialView: "dayGridMonth",
    height: "auto",
    locale: ui.language === "en" ? "en" : "zh-cn",
    firstDay: 1,
    fixedWeekCount: false,
    showNonCurrentDates: true,
    headerToolbar: { left: "", center: "title", right: "" },
    dayMaxEvents: 3,
    moreLinkContent(arg) {
      return history ? tx(`还有 ${arg.num} 条记录`, `${arg.num} more records`) : tx(`还有 ${arg.num} 个计划`, `${arg.num} more plan${arg.num === 1 ? "" : "s"}`);
    },
    moreLinkDidMount(info) {
      info.el.classList.add("maintenance-calendar-more");
      info.el.title = tx("查看当天全部维护计划", "View all maintenance plans for this date");
    },
    moreLinkClick(info) {
      openCalendarDate(dateToLocalIso(info.date));
      return false;
    },
    dateClick(info) { openCalendarDate(info.dateStr); },
    events,
    eventDidMount(info) {
      info.el.classList.add("maintenance-calendar-event");
      info.el.classList.toggle("calendar-event-recorded", info.event.extendedProps.kind === "record");
      info.el.title = info.event.title;
    },
    dayCellDidMount(info) {
      if (info.isOther) info.el.classList.add("calendar-outside-month");
    },
    eventClick(info) {
      const { scheduleId } = info.event.extendedProps;
      if (history) return openCalendarDate(dateToLocalIso(info.event.start), info.event.id);
      if (!scheduleId) return;
      openCalendarDate(dateToLocalIso(info.event.start), scheduleId);
    }
  });
  maintenanceCalendar.render();
  syncCalendarDateInput();
}

function renderMobilePlanCalendar(events) {
  const root = document.querySelector("#mobile-plan-calendar");
  if (!root) return;
  const today = todayIsoLocal();
  const selectedDate = ui.mobilePlanDate ||= today;
  const [year, month] = selectedDate.split("-").map(Number);
  const first = new Date(Date.UTC(year, month - 1, 1));
  const leading = (first.getUTCDay() + 6) % 7;
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const locale = ui.language === "en" ? "en" : "zh-CN";
  const monthLabel = new Intl.DateTimeFormat(locale, { year: "numeric", month: "long", timeZone: "UTC" }).format(first);
  const weekdays = ui.language === "en" ? ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] : ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
  const byDate = new Map();
  for (const event of events) {
    if (!byDate.has(event.start)) byDate.set(event.start, []);
    byDate.get(event.start).push(event);
  }
  const selectedEvents = byDate.get(selectedDate) || [];
  root.innerHTML = `
    <section class="panel mobile-month">
      <div class="mobile-month-heading">
        <button class="icon-btn" data-action="mobile-calendar-month" data-value="-1" type="button" aria-label="${tx("上个月", "Previous month")}">${icon("chevron-left")}</button>
        <h3>${escapeHtml(monthLabel)}</h3>
        <button class="icon-btn" data-action="mobile-calendar-month" data-value="1" type="button" aria-label="${tx("下个月", "Next month")}">${icon("chevron-right")}</button>
        <button class="btn compact" data-action="mobile-calendar-today" type="button">${tx("今天", "Today")}</button>
      </div>
      <div class="mobile-month-grid">
        ${weekdays.map((day) => `<span class="mobile-weekday">${day}</span>`).join("")}
        ${'<span aria-hidden="true"></span>'.repeat(leading)}
        ${Array.from({ length: days }, (_, index) => {
          const day = index + 1;
          const date = `${selectedDate.slice(0, 7)}-${String(day).padStart(2, "0")}`;
          const dateEvents = byDate.get(date) || [];
          const count = dateEvents.length;
          const recordedOnly = count && dateEvents.every(event => event.extendedProps.kind === "record");
          const label = `${formatDate(date)} · ${tx(`${count} 项任务`, `${count} tasks`)}`;
          return `<button class="mobile-month-day${count ? recordedOnly ? " has-records" : " has-plans" : ""}" type="button" data-action="mobile-calendar-date" data-date="${date}"
            aria-label="${escapeAttr(label)}" aria-pressed="${date === selectedDate}" ${date === today ? 'aria-current="date"' : ""}>
            <span>${day}</span>${count ? '<i aria-hidden="true"></i>' : ""}
          </button>`;
        }).join("")}
      </div>
    </section>
    <section class="mobile-day-plans" aria-label="${tx("当天任务", "Daily tasks")}">
      <header><h3>${formatDate(selectedDate)}</h3><span>${tx(`${selectedEvents.length} 项任务`, `${selectedEvents.length} tasks`)}</span></header>
      ${ui.view === "historyCalendar" ? historyDateButtons(selectedDate) : selectedEvents.map(({ extendedProps: task }) => {
        const schedule = findRecord("preventiveSchedules", task.scheduleId);
        const asset = findRecord("assets", task.assetId);
        if (!schedule || !asset) return "";
        return `<button class="maintenance-mobile-card" type="button" data-action="open-mobile-calendar-task" data-date="${selectedDate}" data-id="${escapeAttr(schedule.id)}">
          <strong>${escapeHtml(asset.name)} · ${escapeHtml(schedule.name)}</strong>
          ${task.overdueDays ? `<span>${tx(`逾期 ${task.overdueDays} 天`, `${task.overdueDays} days overdue`)} · ${tx("原定", "Due")} ${formatDate(task.originalDueDate)}</span>` : ""}
          ${icon("chevron-right")}
        </button>`;
      }).join("") || `<div class="panel empty-state">${tx("当天没有任务。", "No tasks on this date.")}</div>`}
    </section>`;
}

function historyCalendarEvents() {
  if (!hasPermission(ui.data.session, "view:historyCalendar")) return [];
  const today = todayIsoLocal();
  const sources = [["workOrders", "completedDate", tx("维护", "Maintenance")], ["inspections", "inspectionDate", tx("点检", "Inspection")], ["repairRecords", "repairDate", tx("维修", "Repair")]];
  return sources.flatMap(([collection, field, label]) => activeRows(collection)
    .filter(row => (collection !== "workOrders" || isMaintenanceRecord(row)) && row[field] && row[field] <= today)
    .map(row => ({ id: `${collection}-${row.id}`, start: row[field], title: `${label} · ${findRecord("assets", row.assetId)?.name || ""} · ${row.title || row.template || row.name || row.number || label}`, allDay: true, classNames: ["calendar-event-recorded"], extendedProps: { kind: "record", collection, recordId: row.id, overdueDays: 0 } })));
}

function maintenanceCalendarEvents() {
  const pending = pendingCalendarEvents();
  return ui.view === "historyCalendar" ? [...pending, ...historyCalendarEvents()] : pending;
}

function historyDateButtons(date) {
  return maintenanceCalendarEvents().filter(event => event.start === date).map(event => `<button class="maintenance-mobile-card" type="button" data-action="history-record" data-date="${escapeAttr(date)}" data-id="${escapeAttr(event.id)}"><strong>${escapeHtml(event.title)}</strong><span>${event.extendedProps.kind === "record" ? tx("历史记录", "Recorded") : tx("待执行计划", "Pending plan")}</span>${icon("chevron-right")}</button>`).join("") || `<div class="empty-state">${tx("当天没有计划或记录。", "No plans or records on this date.")}</div>`;
}

function calendarEntryDetail(event) {
  const task = event.extendedProps;
  if (task.kind === "plan") {
    const schedule = findRecord("preventiveSchedules", task.scheduleId);
    const asset = findRecord("assets", task.assetId);
    return schedule && asset ? maintenanceDetailMarkup(asset, schedule, { dueDate: task.originalDueDate }) : "";
  }
  const row = findRecord(task.collection, task.recordId);
  if (!row) return "";
  if (task.collection === "workOrders") return maintenanceRecordDetail(row);
  if (task.collection === "inspections") return inspectionRecordDetail(row);
  return assetRepairDetail(findRecord("assets", row.assetId) || { name: "", assetTag: "", id: row.assetId }, row);
}

function openCalendarDate(date, selectedId = "", detailOnly = false) {
  if (ui.view !== "historyCalendar") return openDateMaintenanceItems(date, selectedId);
  if (!canViewPage(ui.data.session, "historyCalendar")) return;
  const events = maintenanceCalendarEvents().filter(event => event.start === date);
  const selected = events.find(event => event.id === selectedId) || events[0];
  openModal(`<header><div><span class="eyebrow">${tx("当日计划与记录", "Plans and records")}</span><h3>${formatDate(date)}</h3><p>${tx(`共 ${events.length} 项`, `${events.length} entries`)}</p></div><button class="icon-btn" data-action="close-modal" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <div class="maintenance-workspace date-maintenance-workspace ${detailOnly ? "shows-mobile-detail" : ""}">
      <aside class="maintenance-item-nav"><div class="maintenance-item-nav-head"><strong>${tx("当日事项", "Daily entries")}</strong><span>${events.length}</span></div><div class="maintenance-item-list">
      ${events.map(event => `<button class="maintenance-item-button ${event.id === selected?.id ? "active" : ""}" data-action="select-calendar-entry" data-id="${escapeAttr(event.id)}" type="button"><span><b>${escapeHtml(event.title)}</b><small>${event.extendedProps.kind === "record" ? tx("历史记录", "Recorded") : tx("待执行计划", "Pending plan")}</small></span></button>`).join("") || `<div class="maintenance-nav-empty">${tx("当天没有计划或记录。", "No entries on this date.")}</div>`}
      </div></aside><section class="maintenance-item-detail" data-maintenance-detail>${selected ? calendarEntryDetail(selected) : `<div class="empty-state">${tx("当天没有计划或记录。", "No entries on this date.")}</div>`}</section>
    </div>`, "wide-modal maintenance-items-modal date-maintenance-modal date-history-modal");
  document.querySelector(".date-history-modal").dataset.date = date;
}

function pendingCalendarEvents() {
  const today = todayIsoLocal();
  return activeRows("preventiveSchedules")
    .filter((schedule) => schedule.status === "Active")
    .map((schedule) => {
      const currentWork = activeRows("workOrders").find((work) => work.preventiveScheduleId === schedule.id && !["Completed", "Cancelled"].includes(work.status));
      const asset = findRecord("assets", schedule.assetId);
      const dueDate = currentWork?.dueDate || schedule.nextDueDate;
      if (!dueDate) return null;
      const overdueDays = dueDate < today ? daysBetween(dueDate, today) : 0;
      const displayDate = overdueDays && schedule.planMode !== "date" ? today : dueDate;
      const title = `${asset?.name || "未指定设备"} · ${schedule.name}`;
      return {
        id: `plan-${schedule.id}`,
        title: overdueDays ? `${title} · 逾期${overdueDays}天（原定${formatDate(dueDate)}）` : title,
        start: displayDate,
        allDay: true,
        classNames: [overdueDays ? "maintenance-event-overdue" : currentWork ? "maintenance-event-scheduled" : "maintenance-event-pending"],
        extendedProps: {
          kind: "plan",
          collection: currentWork ? "workOrders" : "preventiveSchedules",
          recordId: currentWork?.id || schedule.id,
          scheduleId: schedule.id,
          assetId: schedule.assetId,
          originalDueDate: dueDate,
          overdueDays
        }
      };
    })
    .filter(Boolean);
}

function syncCalendarDateInput() {
  const input = document.querySelector("[data-calendar-date]");
  if (input && maintenanceCalendar) input.value = dateToLocalIso(maintenanceCalendar.getDate());
}

function disposeCalendar() {
  if (!maintenanceCalendar) return;
  maintenanceCalendar.destroy();
  maintenanceCalendar = null;
}

function todayIsoLocal() {
  return dateToLocalIso(new Date());
}

function maintenanceToday() {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: ui.data.workspace.timezone || "UTC", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const date = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${date.year}-${date.month}-${date.day}`;
}

function dateToLocalIso(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function daysBetween(from, to) {
  return Math.max(0, Math.floor((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000));
}

function renderDashboard() {
  const root = document.querySelector("#view-root");
  const config = ui.data.config;
  const metrics = config.metrics.map((metric) => {
    const value = ui.data.analytics.metrics[metric.key] ?? 0;
    const tone = metricTone(metric.key, value);
    return `<article class="metric ${tone}"><div class="metric-top"><span>${escapeHtml(localizeLabel(metric.label))}</span>${icon(metricIcon(metric.key))}</div><strong>${formatMetric(value, metric)}</strong><small>${escapeHtml(localizeLabel(metric.helper || ""))}</small></article>`;
  }).join("");
  const queue = ui.data.analytics.priorityQueue || [];
  const alerts = ui.data.analytics.alerts || [];
  root.innerHTML = `
    <section class="topbar dashboard-head">
      <div><span class="eyebrow">${tx("维护运营", "Maintenance operations")} · ${escapeHtml(todayLabel())}</span><h2>${tx("控制台", "Control room")}</h2><p>${tx("根据本地维护历史集中查看实时优先事项、可靠性风险、人工、库存和设备可用情况。", "Live priorities, reliability exposure, labor, inventory, and asset availability from your local maintenance history.")}</p></div>
      <div class="toolbar">
        ${canCreateCollection("workOrders") ? `<button class="btn primary" data-action="new" data-value="workOrders">${icon("plus")} ${tx("新建工单", "New work order")}</button>` : ""}
        ${canCreateCollection("meterReadings") ? `<button class="btn" data-action="new" data-value="meterReadings">${icon("meter")} ${tx("记录计量", "Record meter")}</button>` : ""}
      </div>
    </section>
    <section class="grid metrics">${metrics}</section>
    <section class="grid dashboard-grid">
      <article class="panel span-two">
        <div class="panel-header"><div><span class="eyebrow">${tx("执行", "Execution")}</span><h3>${tx("优先工单队列", "Priority work queue")}</h3><p>${tx("按逾期风险和优先级排列未完成工单。", "Open work ranked by overdue exposure and priority.")}</p></div><button class="btn compact" data-action="nav" data-value="workOrders">${tx("查看全部", "View all")} ${icon("arrow")}</button></div>
        <div class="queue-table">
          ${queue.map((row) => `<button data-action="open-record" data-collection="workOrders" data-id="${escapeAttr(row.id)}"><span><b>${escapeHtml(row.number)}</b><small>${escapeHtml(row.assetName)}</small></span><strong>${escapeHtml(row.title)}</strong><span class="pill ${statusTone(row.priority)}">${escapeHtml(localizeValue(row.priority))}</span><span class="pill ${statusTone(row.status)}">${escapeHtml(localizeValue(row.status))}</span><time>${formatDate(row.dueDate)}</time></button>`).join("") || `<div class="empty-state">${icon("check")}<strong>${tx("暂无未完成工单", "No open work")}</strong><span>${tx("当前维护队列为空。", "The maintenance queue is clear.")}</span></div>`}
        </div>
      </article>
      <article class="panel alerts-panel">
        <div class="panel-header"><div><span class="eyebrow">${tx("注意", "Attention")}</span><h3>${tx("运行提醒", "Operational alerts")}</h3><p>${tx("需要处理或决策的情况。", "Conditions that need a decision.")}</p></div><span class="count-badge">${alerts.length}</span></div>
        <div class="alert-list">${alerts.map((alert) => `<button class="alert ${escapeAttr(alert.type)}" data-action="open-record" data-collection="${escapeAttr(alert.collection)}" data-id="${escapeAttr(alert.id)}"><span class="alert-dot"></span><span><b>${escapeHtml(alert.title)}</b><small>${escapeHtml(alert.detail)}</small></span>${icon("arrow")}</button>`).join("") || `<div class="empty-state small-empty">${icon("check")}<strong>${tx("暂无运行提醒", "No active alerts")}</strong></div>`}</div>
      </article>
      <article class="panel">
        <div class="panel-header"><div><span class="eyebrow">${tx("流程", "Flow")}</span><h3>${tx("工单状态分布", "Work by status")}</h3><p>${tx("根据全部在用工单计算。", "Computed across active work orders.")}</p></div></div>
        <div class="chart">${renderBreakdown(ui.data.analytics.primaryBreakdown)}</div>
      </article>
      <article class="panel">
        <div class="panel-header"><div><span class="eyebrow">${tx("审计", "Audit")}</span><h3>${tx("最近活动", "Recent activity")}</h3><p>${tx("记录谁在何时修改了什么。", "Who changed what, and when.")}</p></div><button class="btn compact" data-action="nav" data-value="activity">${tx("完整日志", "Full log")} ${icon("arrow")}</button></div>
        <ul class="activity-list">${renderActivity(7)}</ul>
      </article>
    </section>
  `;
}

function renderCollection(collectionKey) {
  const root = document.querySelector("#view-root");
  if (!root) return;
  const collection = collectionConfig(collectionKey);
  if (!collection) {
    ui.view = "dashboard";
    return render();
  }
  if (collection.key === "repairRecords") ui.showArchived = false;
  const inspectionAsset = collection.key === "inspections" ? findRecord("assets", ui.inspectionAssetId) : null;
  const previousWorkbench = root.querySelector(".workbench");
  const previousTable = previousWorkbench?.dataset.collection === collection.key ? previousWorkbench.querySelector(".table-wrap") : null;
  const previousScroll = previousTable ? { top: previousTable.scrollTop, left: previousTable.scrollLeft } : null;
  if (collection.key !== "assets" && !ui.sort) ui.sort = collection.defaultSort || `${collection.displayField}:asc`;
  const tableTools = renderTableTools(collection);
  const rows = filteredRows(collection);
  const selected = selectedRow(collection.key);
  const mobileDetail = compactEquipmentViews.includes(collection.key);
  const activeCount = activeRows(collection.key).length;
  const archivedCount = (ui.data[collection.key] || []).length - activeCount;
  root.innerHTML = `
    ${mobileDetail ? `<div class="mobile-record-page${selected ? " has-selected-record" : ""}">` : ""}
    <section class="topbar collection-topbar${compactEquipmentViews.includes(collection.key) ? " equipment-page-topbar" : ""}${inspectionAsset ? " is-device-specific" : ""}">
      <div><h2>${escapeHtml(localizeLabel(collection.label))}</h2><p>${escapeHtml(inspectionAsset ? `${inspectionAsset.assetTag} · ${inspectionAsset.name}` : collection.key === "assets" ? tx("登记和维护设备的基础资料、位置、状态与分类。", collection.description) : collection.key === "parts" ? tx("查看备件库存、补货情况、供应商及使用设备。", collection.description) : collection.description)}</p></div>
      <div class="toolbar">
        ${inspectionAsset ? `<button class="btn" data-action="open-record" data-collection="assets" data-id="${escapeAttr(inspectionAsset.id)}">${tx("返回设备", "Back to asset")}</button>` : ""}
        ${collection.key === "inspections" && !inspectionAsset?.archivedAt && hasPermission(ui.data.session, "configure:inspectionTemplates") ? `<button class="btn" data-action="edit-inspection-template" data-id="${escapeAttr(inspectionAsset?.id || "")}">${inspectionAsset ? tx("新增点检事项", "Configure template") : tx("新增点检事项", "Add inspection template")}</button>` : ""}
        ${canCreateCollection(collection.key) ? collection.key === "inspections" ? `<button class="btn primary" data-action="new-inspection">${icon("plus")} ${tx("开始点检", "Start inspection")}</button>` : collection.key === "repairRecords" ? `<button class="btn primary" data-action="new-repair-global">${icon("plus")} ${tx("添加维修记录", "Add repair record")}</button>` : `<button class="btn primary" data-action="new" data-value="${escapeAttr(collection.key)}">${icon("plus")} ${collection.key === "assets" ? tx("添加设备", "Add asset") : tx("新建", "New")} ${collection.key === "assets" ? "" : escapeHtml(localizeLabel(collection.singular))}</button>` : ""}
        ${!inspectionAsset && canExportCollection(collection.key) ? `<button class="btn" data-action="export-csv" data-value="${escapeAttr(collection.key)}" title="${tx("导出表格文件（CSV）", "Export table file (CSV)")}" aria-label="${tx("导出表格文件（CSV）", "Export table file (CSV)")}">${icon("download")} ${tx("导出表格", "Export CSV")}</button><button class="btn" data-action="export-json" data-value="${escapeAttr(collection.key)}" title="${tx("导出数据文件（JSON）", "Export data file (JSON)")}" aria-label="${tx("导出数据文件（JSON）", "Export data file (JSON)")}">${icon("download")} ${tx("导出数据", "Export JSON")}</button>` : ""}
      </div>
    </section>
    <section class="record-summary"><span><b>${activeCount}</b> ${collection.key === "repairRecords" ? tx("条维修记录", "repair records") : tx("在用", "active")}</span>${collection.key === "repairRecords" ? "" : `<span><b>${archivedCount}</b> ${tx("已归档", "archived")}</span>`}<span><b>${rows.length}</b> ${tx("条显示", "shown")}</span></section>
    ${collection.key === "assets" && ui.data.session.systemOwner && activeRows("assets").some((asset) => !asset.factory || !asset.workshop) ? `<p class="asset-scope-notice">${tx("已有设备中有未填写厂区或车间的记录。请逐台编辑补齐；补齐前，这些设备只对系统所有者可见。", "Some existing assets have no factory or workshop. Edit them to assign their real location; until then only the system owner can see them.")}</p>` : ""}
    ${recordWorkbench({
      key: collection.key,
      inventory: ["assets", "parts", "repairRecords"].includes(collection.key),
      tools: tableTools,
      table: `
        <table class="${collection.key === "assets" ? "asset-record-table" : ""}">
        <thead><tr>${tableFields(collection).map((field) => `<th>${escapeHtml(localizeLabel(field.label))}</th>`).join("")}<th>${tx("更新时间", "Updated")}</th></tr></thead>
        <tbody>${rows.map((row) => renderTableRow(collection, row)).join("") || `<tr><td colspan="${tableFields(collection).length + 1}"><div class="empty-state"><strong>${tx("没有符合条件的记录", "No matching records")}</strong><span>${tx("可以调整搜索或筛选条件。", "Adjust the search or filters.")}</span><button class="btn" data-action="clear-filters">${tx("清除筛选", "Clear filters")}</button></div></td></tr>`}</tbody>
        </table>
      `,
      detailClass: collection.key === "repairRecords" ? "repair-inspector" : "",
      detail: selected ? (mobileDetail ? mobileRecordBackButton() : "") + renderInspector(collection, selected) : `<div class="inspector-empty">${icon(collection.icon || "table")}<h3>${collection.key === "repairRecords" ? tx("维修记录详情", "Repair details") : `${escapeHtml(localizeLabel(collection.singular))}${tx("详情", " details")}`}</h3><p>${collection.key === "repairRecords" ? tx("选择左侧维修记录，查看维修经过、图片与说明。", "Select a repair record to view its work, images, and notes.") : tx("请选择一条记录，查看完整资料、关联记录、审计事件和可用操作。", "Select a row to inspect its complete record, relationships, audit events, and available workflow actions.")}</p></div>`
    })}
    ${mobileDetail ? "</div>" : ""}
  `;
  updateInventoryTableHeight();
  if (previousScroll) {
    const table = root.querySelector(".table-wrap");
    table.scrollTop = previousScroll.top;
    table.scrollLeft = previousScroll.left;
  }
}

function mobileRecordBackButton(action = "back-to-record-list") {
  return `<button class="btn mobile-record-back" data-action="${action}" type="button">${icon("chevron-left")} ${tx("返回列表", "Back to list")}</button>`;
}

function showMobileWorkspaceDetail(container) {
  if (!mobileLayout.matches) return;
  const workspace = container.matches(".maintenance-workspace") ? container : container.querySelector(".maintenance-workspace");
  const backdrop = workspace?.closest(".modal-backdrop");
  if (!backdrop) return;
  workspaceListPositions.set(workspace, backdrop.scrollTop);
  workspace.classList.add("shows-mobile-detail");
  workspace.querySelector('[data-action="back-to-workspace-list"]')?.focus({ preventScroll: true });
  backdrop.scrollTop = 0;
}

function rememberMobileRecordList(view) {
  if (!mobileLayout.matches || !compactEquipmentViews.includes(view)) return;
  const table = document.querySelector(".mobile-record-page .table-wrap");
  ui.mobileListPositions.set(view, { pageTop: window.scrollY, top: table?.scrollTop || 0, left: table?.scrollLeft || 0 });
}

function focusMobileRecordDetail(view) {
  if (!mobileLayout.matches || !compactEquipmentViews.includes(view)) return;
  document.querySelector('[data-action="back-to-record-list"]')?.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

function returnToMobileRecordList() {
  const view = ui.view;
  const maintenance = view === "maintenanceRecords";
  const selectedId = maintenance ? ui.maintenanceRecords.selectedId : ui.selected?.id;
  if (maintenance) {
    ui.maintenanceRecords.selectedId = "";
    renderMaintenanceRecords();
  } else {
    ui.selected = null;
    renderCollection(view);
  }
  if (selectedId) {
    const list = maintenance ? ".maintenance-mobile-list" : ".table-wrap";
    document.querySelector(`.mobile-record-page ${list} [data-id="${CSS.escape(selectedId)}"]`)?.focus({ preventScroll: true });
  }
  const position = ui.mobileListPositions.get(view);
  const table = document.querySelector(".mobile-record-page .table-wrap");
  if (table && position) {
    table.scrollTop = position.top;
    table.scrollLeft = position.left;
  }
  window.scrollTo(0, position?.pageTop || 0);
  ui.mobileListPositions.delete(view);
}

function recordWorkbench({ key, inventory = true, tools, table, detail, detailClass = "" }) {
  return `<section class="workbench ${inventory ? "inventory-workbench" : ""}" data-collection="${escapeAttr(key)}">
    <div class="records-pane">${tools}<div class="table-wrap">${table}</div></div>
    <aside class="panel inspector ${detailClass}">${detail}</aside>
  </section>`;
}

function updateInventoryTableHeight() {
  const table = document.querySelector(".inventory-workbench .table-wrap");
  if (!table) return;
  const available = Math.min(560, Math.max(180, window.innerHeight - table.getBoundingClientRect().top - 24));
  table.style.setProperty("--table-available-height", `${available}px`);
}

function renderEquipmentFilterSearch(view, search, active) {
  const expanded = ui.openEquipmentFilters.has(view);
  const label = tx("筛选选项", "Filter options");
  return `<div class="equipment-search-row">${search}<button class="btn equipment-filter-toggle${active ? " has-filters" : ""}" type="button"
    data-action="toggle-equipment-filters" aria-expanded="${expanded}" aria-controls="equipment-filter-fields" aria-label="${label}" title="${label}">${icon("filter")}</button></div>`;
}

function renderTableTools(collection) {
  const filterFields = collection.filters.map((name) => collection.fields.find((field) => field.name === name)).filter(Boolean);
  const activeFilter = filterFields.find((field) => field.name === ui.filterField) || filterFields[0];
  if (activeFilter && ui.filterField !== activeFilter.name) {
    ui.filterField = activeFilter.name;
    ui.filterValue = "";
  }
  const filterOptions = activeFilter ? uniqueValues(collection.key, activeFilter.name) : [];
  if (ui.filterValue && !filterOptions.includes(ui.filterValue)) ui.filterValue = "";
  const secondFields = collection.key === "assets" && ui.filterValue ? secondaryFilterFields(filterFields, ui.filterField) : [];
  if (!secondFields.some((field) => field.name === ui.secondFilterField)) {
    ui.secondFilterField = "";
    ui.secondFilterValue = "";
  }
  const secondFilter = secondFields.find((field) => field.name === ui.secondFilterField);
  const secondOptions = secondFilter ? uniqueValues(collection.key, secondFilter.name, (row) => matchesFilterValue(row, ui.filterField, ui.filterValue)) : [];
  if (ui.secondFilterValue && !secondOptions.includes(ui.secondFilterValue)) ui.secondFilterValue = "";
  const controlsActive = ui.search || ui.filterValue || ui.secondFilterValue;
  const equipmentFilters = compactEquipmentViews.includes(collection.key);
  const search = `<label class="field search-field"><span>${tx("搜索全部字段", "Search all fields")}</span><div class="input-with-icon">${icon("search")}<input data-search value="${escapeAttr(ui.search)}" autocomplete="off"></div></label>`;
  return `
    <div class="table-tools ${collection.key === "assets" ? "assets-tools" : ""}${equipmentFilters ? " equipment-filter-tools" : ""}${ui.openEquipmentFilters.has(collection.key) ? " filters-open" : ""}">
      ${equipmentFilters ? renderEquipmentFilterSearch(collection.key, search, ui.filterValue || ui.secondFilterValue || ui.showArchived) : search}
      ${equipmentFilters ? '<div class="equipment-filter-fields" id="equipment-filter-fields">' : ""}
      <label class="field"><span>${tx("筛选字段", "Filter")}</span><select data-filter-field>${filterFields.map((field) => `<option value="${field.name}" ${field.name === ui.filterField ? "selected" : ""}>${escapeHtml(localizeLabel(field.label))}</option>`).join("")}</select></label>
      <label class="field"><span>${tx("筛选值", "Value")}</span><select data-filter-value><option value="">${tx("全部", "All values")}</option>${filterOptions.map((value) => `<option value="${escapeAttr(value)}" ${value === ui.filterValue ? "selected" : ""}>${escapeHtml(activeFilter?.type === "relation" ? displayRelated(activeFilter, value) : localizeValue(value))}</option>`).join("")}</select></label>
      ${collection.key === "assets" ? `<label class="field"><span>${tx("第二条件字段", "Second filter")}</span><select data-second-filter-field ${ui.filterValue ? "" : "disabled"}><option value="">${tx("不添加", "None")}</option>${secondFields.map((field) => `<option value="${field.name}" ${field.name === ui.secondFilterField ? "selected" : ""}>${escapeHtml(localizeLabel(field.label))}</option>`).join("")}</select></label><label class="field"><span>${tx("第二条件值", "Second value")}</span><select data-second-filter-value ${secondFilter ? "" : "disabled"}><option value="">${tx("全部", "All values")}</option>${secondOptions.map((value) => `<option value="${escapeAttr(value)}" ${value === ui.secondFilterValue ? "selected" : ""}>${escapeHtml(secondFilter?.type === "relation" ? displayRelated(secondFilter, value) : localizeValue(value))}</option>`).join("")}</select></label>` : `<label class="field"><span>${tx("排序", "Sort")}</span><select data-sort>${tableFields(collection).flatMap((field) => [`${field.name}:asc`, `${field.name}:desc`].map((sortValue) => `<option value="${sortValue}" ${sortValue === ui.sort ? "selected" : ""}>${escapeHtml(localizeLabel(field.label))} · ${sortValue.endsWith(":asc") ? tx("升序", "ascending") : tx("降序", "descending")}</option>`)).join("")}</select></label>`}
      ${collection.key === "repairRecords" ? "" : `<label class="archive-toggle"><input type="checkbox" data-show-archived ${ui.showArchived ? "checked" : ""}><span>${tx("已归档", "Archived")}</span></label>`}
      ${controlsActive ? `<button class="btn compact" data-action="clear-filters">${tx("清除", "Clear")}</button>` : ""}
      ${equipmentFilters ? "</div>" : ""}
    </div>
  `;
}

function renderTableRow(collection, row) {
  const selected = ui.selected?.collection === collection.key && ui.selected?.id === row.id;
  return `
    <tr class="${selected ? "selected" : ""} ${row.archivedAt ? "archived" : ""}" tabindex="0" data-action="select-row" data-collection="${escapeAttr(collection.key)}" data-id="${escapeAttr(row.id)}" aria-selected="${selected}">
      ${tableFields(collection).map((field, index) => `<td>${index === 0 && row.archivedAt ? `<span class="archive-mark">Archived</span>` : ""}${collection.key === "assets" && field.name === "assetTag" ? `<span class="asset-tag-preview" title="${escapeAttr(row.assetTag || "")}">${escapeHtml(row.assetTag || "")}</span>` : formatField(field, row[field.name])}</td>`).join("")}
      <td><span class="small">${formatDateTime(row.updatedAt)}</span></td>
    </tr>
  `;
}

function renderInspector(collection, row) {
  if (collection.key === "inspections" && row.inspectionAnswers?.length) return inspectionRecordDetail(row);
  if (collection.key === "repairRecords") {
    const asset = findRecord("assets", row.assetId);
    return asset ? assetRepairDetail(asset, row) : `<div class="inspector-empty"><h3>${tx("关联设备不可用", "Linked asset unavailable")}</h3></div>`;
  }
  const status = collection.key === "inspections" ? row.result : row.status;
  const writable = row.scopeWritable !== false && !(collection.key === "workOrders" && isMaintenanceRecord(row));
  const actions = ui.data.config.actions.filter((action) => writable && action.collection === collection.key && !row.archivedAt && canUseWorkflow(action) && actionAvailable(action, row) && (!action.allowedStatuses || action.allowedStatuses.includes(status)));
  const entityActivity = ui.data.activity.filter((item) => item.entityType === collection.key && item.entityId === row.id).slice(0, 5);
  const purgeButton = collection.key === "assets" && writable && hasPermission(ui.data.session, "purge:assets") ? `<button class="btn danger-quiet" data-action="purge-asset" data-id="${escapeAttr(row.id)}">${tx("永久删除", "Delete permanently")}</button>` : "";
  const assetArchive = collection.key === "assets" && !row.archivedAt && writable && canLifecycleCollection("assets") ?
    `<button class="btn danger-quiet" data-action="archive" data-collection="assets" data-id="${escapeAttr(row.id)}">${icon("archive")} ${tx("归档", "Archive")}</button>` : "";
  return `
    <div class="inspector-heading">
      <div><span class="eyebrow">${escapeHtml(collection.singular)} record</span><h3>${escapeHtml(row[collection.displayField] || collection.singular)}</h3><p>${escapeHtml(summaryLine(collection, row))}</p></div>
      ${row.archivedAt ? `<span class="pill muted">${tx("已归档", "Archived")}</span>` : status ? `<span class="pill ${statusTone(status)}">${escapeHtml(localizeValue(status))}</span>` : ""}
    </div>
    <div class="actions primary-actions">
      ${row.archivedAt ? canLifecycleCollection(collection.key) && writable ? `<button class="btn primary" data-action="restore" data-collection="${escapeAttr(collection.key)}" data-id="${escapeAttr(row.id)}">${icon("refresh")} ${tx("恢复", "Restore")}</button>` : "" : `${canEditCollection(collection.key) && writable ? `<button class="btn primary" data-action="edit" data-collection="${escapeAttr(collection.key)}" data-id="${escapeAttr(row.id)}">${icon("edit")} ${tx("编辑记录", "Edit record")}</button>` : ""}${collection.key === "assets" ? `<button class="btn" data-action="open-maintenance-items" data-id="${escapeAttr(row.id)}">${icon("calendar")} ${tx("维护事项", "维护事项")}</button><button class="btn" data-action="asset-maintenance-records" data-id="${escapeAttr(row.id)}">${icon("work")} ${tx("维护记录", "维护记录")}</button>${hasPermission(ui.data.session, "configure:inspectionTemplates") ? `<button class="btn" data-action="edit-inspection-template" data-id="${escapeAttr(row.id)}">${icon("inspection")} ${tx("点检事项", "点检事项")}</button>` : ""}<button class="btn" data-action="open-asset-inspections" data-id="${escapeAttr(row.id)}">${icon("inspection")} ${tx("点检记录", "点检记录")}</button><button class="btn" data-action="open-asset-repairs" data-id="${escapeAttr(row.id)}">${icon("work")} ${tx("维修记录", "维修记录")}</button><button class="btn" data-action="open-asset-parts" data-id="${escapeAttr(row.id)}">${icon("parts")} ${tx("备用件", "备用件")}</button>` : ""}${collection.key === "parts" && canLifecycleCollection(collection.key) && writable ? `<button class="btn danger-quiet" data-action="delete-part" data-id="${escapeAttr(row.id)}">${icon("archive")} ${tx("删除", "Delete")}</button>` : !["assets", "parts"].includes(collection.key) && canLifecycleCollection(collection.key) && writable ? `<button class="btn danger-quiet" data-action="archive" data-collection="${escapeAttr(collection.key)}" data-id="${escapeAttr(row.id)}">${icon("archive")} ${tx("归档", "Archive")}</button>` : ""}`}
    </div>
      ${actions.length || assetArchive || purgeButton ? `<section class="inspector-section"><h4>${tx("可用操作", "Available actions")}</h4><div class="actions">${assetArchive}${purgeButton}${actions.map((action) => `<button class="btn workflow" data-action="workflow" data-value="${escapeAttr(action.key)}" data-id="${escapeAttr(row.id)}">${icon(actionIcon(action.type))} ${escapeHtml(localizeActionLabel(action.label))}</button>`).join("")}</div></section>` : ""}
    ${collection.key === "parts" ? "" : renderRelated(collection.key, row)}
    <section class="inspector-section"><h4>${tx("记录详情", "Record details")}</h4><dl class="detail-list">${collection.fields.filter((field) => !["inspectionTemplate", "inspectionAnswers"].includes(field.type) && !(collection.key === "assets" && field.name === "site")).map((field) => `<div><dt>${escapeHtml(localizeLabel(field.label))}</dt><dd>${formatField(field, row[field.name]) || `<span class="small">${tx("未记录", "Not recorded")}</span>`}</dd></div>`).join("")}</dl></section>
    ${collection.key === "parts" ? renderRelated(collection.key, row) : ""}
    ${collection.key === "parts" ? renderPartAssetUsage(row) : ""}
    ${entityActivity.length ? `<section class="inspector-section"><h4>${tx("最近审计事件", "Recent audit events")}</h4><ul class="mini-activity">${entityActivity.map(activityItem).join("")}</ul></section>` : ""}
    <p class="record-stamp">${tx("创建于", "Created")} ${formatDateTime(row.createdAt)} · ${tx("更新于", "Updated")} ${formatDateTime(row.updatedAt)}</p>
  `;
}

function renderRelated(collectionKey, row) {
  const links = [];
  if (collectionKey === "assets") {
    links.push(...activeRows("workOrders").filter((item) => item.assetId === row.id).slice(0, 4).map((item) => relatedLink("workOrders", item, `${item.number} · ${item.status}`)));
    links.push(...activeRows("preventiveSchedules").filter((item) => item.assetId === row.id).slice(0, 3).map((item) => relatedLink("preventiveSchedules", item, `PM · ${item.status}`)));
  } else if (collectionKey === "workOrders") {
    const asset = findRecord("assets", row.assetId);
    if (asset) links.push(relatedLink("assets", asset, asset.assetTag));
    const schedule = findRecord("preventiveSchedules", row.preventiveScheduleId);
    if (schedule) links.push(relatedLink("preventiveSchedules", schedule, "Preventive plan"));
  } else if (collectionKey === "preventiveSchedules") {
    const asset = findRecord("assets", row.assetId);
    if (asset) links.push(relatedLink("assets", asset, asset.assetTag));
    links.push(...activeRows("workOrders").filter((item) => item.preventiveScheduleId === row.id).slice(0, 4).map((item) => relatedLink("workOrders", item, `${item.number} · ${item.status}`)));
  } else if (collectionKey === "inspections") {
    for (const id of [row.assetId, row.workOrderId, row.followUpWorkOrderId]) {
      const relatedCollection = id === row.assetId ? "assets" : "workOrders";
      const record = findRecord(relatedCollection, id);
      if (record) links.push(relatedLink(relatedCollection, record, relatedCollection === "assets" ? record.assetTag : record.number));
    }
  } else if (collectionKey === "parts") {
    for (const work of activeRows("workOrders")) {
      const usage = (work.partsUsed || []).filter((item) => item.partId === row.id);
      if (usage.length) links.push(relatedLink("workOrders", work, `${work.number} · ${usage.reduce((sum, item) => sum + Number(item.quantity), 0)} issued`));
    }
  } else if (collectionKey === "meterReadings") {
    const asset = findRecord("assets", row.assetId);
    if (asset) links.push(relatedLink("assets", asset, `${asset.assetTag} · current ${asset.meterValue} ${asset.meterUnit}`));
  }
  const partsUsed = collectionKey === "workOrders" && row.partsUsed?.length ? `<div class="parts-used"><h4>${tx("已领用备件", "Issued parts")}</h4>${row.partsUsed.map((use) => { const part = findRecord("parts", use.partId); return `<div><span><b>${escapeHtml(part?.name || use.partName || tx("已删除备件", "Deleted part"))}</b><small>${escapeHtml(part?.sku || use.partSku || use.partId)} · ${formatDateTime(use.issuedAt)}</small></span><strong>${formatNumber(use.quantity)} × ${formatCurrency(use.unitCost)}</strong></div>`; }).join("")}</div>` : "";
  if (!links.length && !partsUsed) return "";
  return `<section class="inspector-section related-section">${links.length ? `<h4>${tx("关联记录", "Related records")}</h4><div class="related-list">${links.join("")}</div>` : ""}${partsUsed}</section>`;
}

function renderPartAssetUsage(part) {
  const usages = activeRows("assetSpareParts")
    .filter((link) => link.partId === part.id)
    .map((link) => ({ link, asset: findRecord("assets", link.assetId) }))
    .filter((item) => item.asset);
  if (!usages.length) return "";
  const visible = usages.slice(0, 5);
  const remaining = usages.length - visible.length;
  return `<section class="inspector-section related-section part-asset-usage"><h4>${tx("使用设备", "Assets using this part")} <span>${usages.length}</span></h4><div class="related-list">${visible.map(({ link, asset }) => partAssetUsageLink(part, asset, link)).join("")}${remaining ? `<button class="part-usage-more" data-action="open-part-asset-usage" data-id="${escapeAttr(part.id)}" data-link-id="${escapeAttr(usages[5].link.id)}" type="button"><span><b>${tx(`还有 ${remaining} 台设备使用…`, `${remaining} more asset${remaining === 1 ? "" : "s"}…`)}</b><small>${tx("点击查看全部设备及关联详情", "View all assets and relationship details")}</small></span>${icon("arrow")}</button>` : ""}</div></section>`;
}

function partAssetUsageLink(part, asset, link) {
  return `<button data-action="open-part-asset-usage" data-id="${escapeAttr(part.id)}" data-link-id="${escapeAttr(link.id)}" type="button"><span><b>${escapeHtml(asset.name)}</b><small>${escapeHtml(asset.assetTag)}${link.usageLocation ? ` · ${escapeHtml(link.usageLocation)}` : ""}</small></span>${icon("arrow")}</button>`;
}

function openPartAssetUsage(partId, selectedLinkId = "") {
  const part = findRecord("parts", partId);
  if (!part) return;
  const links = activeRows("assetSpareParts").filter((link) => link.partId === partId && findRecord("assets", link.assetId));
  const selected = links.find((link) => link.id === selectedLinkId) || links[0] || null;
  const selectedAsset = selected ? findRecord("assets", selected.assetId) : null;
  openModal(`
    <header><div><span class="eyebrow">${tx("备件使用设备", "Part usage by asset")}</span><h3>${escapeHtml(part.name)}</h3><p>${escapeHtml(part.sku)}${part.model ? ` · ${escapeHtml(part.model)}` : ""}</p></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <div class="maintenance-workspace asset-parts-workspace part-usage-workspace${selectedLinkId && selected?.id === selectedLinkId ? " shows-mobile-detail" : ""}">
      <aside class="maintenance-item-nav"><div class="maintenance-item-nav-head"><strong>${tx("使用该备件的设备", "Assets using this part")}</strong><span>${links.length}</span></div><div class="maintenance-item-list">${links.map((link) => partUsageDeviceButton(partId, link, link.id === selected?.id)).join("")}</div></aside>
      <section class="maintenance-item-detail" data-part-usage-detail>${selectedAsset ? assetSparePartDetail(selectedAsset, selected) : `<div class="maintenance-detail-empty">${icon("parts")}<h4>${tx("暂无使用设备", "No linked assets")}</h4></div>`}</section>
    </div>
  `, "wide-modal maintenance-items-modal asset-parts-modal part-usage-modal");
}

function partUsageDeviceButton(partId, link, active = false) {
  const asset = findRecord("assets", link.assetId);
  if (!asset) return "";
  return `<button class="maintenance-item-button ${active ? "active" : ""}" data-action="select-part-asset-usage" data-id="${escapeAttr(partId)}" data-link-id="${escapeAttr(link.id)}" type="button"><span><b>${escapeHtml(asset.name)}</b><small>${escapeHtml(asset.assetTag)}${link.usageLocation ? ` · ${escapeHtml(link.usageLocation)}` : ""}</small></span>${icon("arrow")}</button>`;
}

function selectPartAssetUsage(partId, linkId) {
  const modal = document.querySelector(".part-usage-modal");
  const link = findRecord("assetSpareParts", linkId);
  const asset = link ? findRecord("assets", link.assetId) : null;
  if (!modal || !asset || link?.partId !== partId) return;
  modal.querySelectorAll(".maintenance-item-button").forEach((button) => button.classList.toggle("active", button.dataset.linkId === linkId));
  modal.querySelector("[data-part-usage-detail]").innerHTML = assetSparePartDetail(asset, link);
  showMobileWorkspaceDetail(modal);
}

function openAssetSpareParts(assetId, selectedLinkId = "") {
  const asset = findRecord("assets", assetId);
  if (!asset) return;
  const links = activeRows("assetSpareParts").filter((link) => link.assetId === assetId);
  const selected = links.find((link) => link.id === selectedLinkId) || links[0] || null;
  openModal(`
    <header><div><span class="eyebrow">${tx("设备备用件", "Asset spare parts")}</span><h3>${tx("备用件", "Spare parts")}</h3><p>${escapeHtml(asset.name)} · ${escapeHtml(asset.assetTag)}</p></div><div class="actions">${canCreateCollection("assetSpareParts") ? `<button class="btn primary" data-action="add-asset-spare-part" data-asset-id="${escapeAttr(assetId)}" type="button">${icon("plus")} ${tx("添加", "Add")}</button>` : ""}<button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></div></header>
    <div class="maintenance-workspace asset-parts-workspace${selectedLinkId && selected?.id === selectedLinkId ? " shows-mobile-detail" : ""}">
      <aside class="maintenance-item-nav"><div class="maintenance-item-nav-head"><strong>${tx("当前设备备用件", "Spare parts for this asset")}</strong><span>${links.length}</span></div><div class="maintenance-item-list">${links.map((link) => assetSparePartButton(asset, link, link.id === selected?.id)).join("") || `<div class="maintenance-nav-empty"><strong>${tx("暂无备用件", "No spare parts")}</strong><span>${tx("点击右上角“添加”关联备用件。", "Use Add to link a spare part.")}</span></div>`}</div></aside>
      <section class="maintenance-item-detail" data-asset-spare-detail>${assetSparePartDetail(asset, selected)}</section>
    </div>
  `, "wide-modal maintenance-items-modal asset-parts-modal");
}

function assetSparePartButton(asset, link, active = false) {
  const part = findRecord("parts", link.partId);
  return `<button class="maintenance-item-button ${active ? "active" : ""}" data-action="select-asset-spare-part" data-asset-id="${escapeAttr(asset.id)}" data-id="${escapeAttr(link.id)}" type="button"><span><b>${escapeHtml(part?.name || tx("未知备用件", "Unknown part"))}</b><small>${escapeHtml(part?.model || part?.sku || tx("未填写型号", "No model"))} · ${escapeHtml(link.usageLocation)}</small></span><span class="pill ${statusTone(part?.status)}">${escapeHtml(localizeValue(part?.status || ""))}</span></button>`;
}

function selectAssetSparePart(assetId, linkId) {
  const modal = document.querySelector(".asset-parts-modal");
  const asset = findRecord("assets", assetId);
  const link = findRecord("assetSpareParts", linkId);
  if (!modal || !asset || !link) return;
  modal.querySelectorAll(".maintenance-item-button").forEach((button) => button.classList.toggle("active", button.dataset.id === linkId));
  modal.querySelector("[data-asset-spare-detail]").innerHTML = assetSparePartDetail(asset, link);
  showMobileWorkspaceDetail(modal);
}

function assetSparePartDetail(asset, link) {
  if (!link) return `<div class="maintenance-detail-empty">${icon("parts")}<h4>${tx("还没有备用件", "No spare parts yet")}</h4><p>${tx("点击右上角“添加”，为当前设备关联备用件。", "Use Add to link a spare part to this asset.")}</p></div>`;
  const part = findRecord("parts", link.partId);
  if (!part) return `<div class="maintenance-detail-empty"><h4>${tx("备用件资料不存在", "Part record unavailable")}</h4></div>`;
  const localImage = part.imageUri && (part.imageUri.startsWith("/") || part.imageUri.startsWith("data:image/"));
  const installationImages = Array.isArray(link.installationImages) ? link.installationImages : [];
  return `<div class="maintenance-detail-head"><div><span class="eyebrow">${escapeHtml(asset.name)}</span><h4>${escapeHtml(part.name)}</h4><p>${escapeHtml(part.sku)}${part.model ? ` · ${escapeHtml(part.model)}` : ""}</p></div>${canEditCollection("assetSpareParts") ? `<div class="actions">${part.scopeWritable !== false ? `<button class="btn compact" data-action="edit-asset-spare-part" data-asset-id="${escapeAttr(asset.id)}" data-id="${escapeAttr(link.id)}">${icon("edit")} ${tx("编辑", "Edit")}</button>` : ""}<button class="btn compact danger-quiet" data-action="delete-asset-spare-part" data-asset-id="${escapeAttr(asset.id)}" data-id="${escapeAttr(link.id)}">${icon("archive")} ${tx("移除", "Remove")}</button></div>` : ""}</div>
    <div class="asset-part-hero">${localImage ? `<button class="asset-part-image-button" data-action="view-maintenance-image" data-src="${escapeAttr(part.imageUri)}" data-caption="${escapeAttr(part.name)}" type="button" title="${tx("点击查看大图", "View full image")}"><img src="${escapeAttr(part.imageUri)}" alt="${escapeAttr(part.name)}"><span>${tx("点击放大", "Zoom")}</span></button>` : `<div class="asset-part-image-empty">${icon("parts")}<span>${tx("暂无外观图片", "No appearance image")}</span></div>`}<div class="maintenance-detail-grid">${maintenanceInfoBlock(tx("型号", "Model"), part.model || tx("未记录", "Not recorded"))}${maintenanceInfoBlock(tx("制造商", "Manufacturer"), part.manufacturer || tx("未记录", "Not recorded"))}${maintenanceInfoBlock(tx("设备使用位置", "Usage location"), link.usageLocation)}${maintenanceInfoBlock(tx("安装数量", "Installed quantity"), String(link.installedQuantity))}</div></div>
    <div class="impact-summary" data-impact="${escapeAttr(link.impactLevel || "No production impact")}"><span class="impact-dot"></span><div><b>${escapeHtml(impactLabel(link.impactLevel))}</b><small>${escapeHtml(link.impactRationale || tx("未填写判定说明", "No assessment note"))}</small></div></div>
    <div class="maintenance-detail-grid">${maintenanceInfoBlock(tx("建议备用数量", "Recommended quantity"), link.recommendedQuantity || tx("未设置", "Not set"))}${maintenanceInfoBlock(tx("当前库存", "On hand"), part.onHand)}${maintenanceInfoBlock(tx("存放位置", "Storage bin"), part.bin || tx("未记录", "Not recorded"))}${maintenanceInfoBlock(tx("交货周期", "Lead time"), part.leadTimeDays ? `${part.leadTimeDays} ${tx("天", "days")}` : tx("未记录", "Not recorded"))}${maintenanceInfoBlock(tx("规格参数", "Specification"), part.specification || tx("未记录", "Not recorded"))}${maintenanceInfoBlock(tx("替代型号", "Alternative models"), part.alternativeModels || tx("未记录", "Not recorded"))}${maintenanceInfoBlock(tx("供应商", "Supplier"), part.supplier || tx("未记录", "Not recorded"))}${maintenanceInfoBlock(tx("供应商联系方式", "Supplier contact"), part.supplierContact || tx("未记录", "Not recorded"))}</div>
    ${renderProfessionalParameters(part.professionalParameters)}
    ${installationImages.length ? `<section class="maintenance-detail-section"><h5>${tx("安装位置图片", "Installation images")}</h5><div class="maintenance-step-thumbnails">${installationImages.map((image, index) => `<button data-action="view-maintenance-image" data-src="${escapeAttr(image)}" data-caption="${escapeAttr(`${part.name} · ${tx("安装位置", "Installation")} ${index + 1}`)}" type="button"><img src="${escapeAttr(image)}" alt=""><span>${tx("安装位置", "Installation")} ${index + 1}</span></button>`).join("")}</div></section>` : ""}
    ${part.purchaseUrl ? `<section class="maintenance-detail-section"><h5>${tx("购买方式", "Purchasing")}</h5><a class="btn compact" href="${escapeAttr(part.purchaseUrl)}" target="_blank" rel="noopener noreferrer">${tx("打开购买链接", "Open purchase link")}</a></section>` : ""}
    <section class="maintenance-detail-section"><h5>${tx("设备专属备注", "Asset-specific notes")}</h5><p class="maintenance-muted">${escapeHtml(link.notes || tx("暂无备注。", "No notes."))}</p></section>`;
}

function openAssetSparePartEditor(assetId, linkId = "") {
  const link = linkId ? findRecord("assetSpareParts", linkId) : null;
  openSparePartEditor(link?.partId || "", { assetId, linkId });
}

function openSparePartEditor(partId = "", context = {}) {
  const part = partId ? findRecord("parts", partId) : null;
  const asset = context.assetId ? findRecord("assets", context.assetId) : null;
  const link = context.linkId ? findRecord("assetSpareParts", context.linkId) : null;
  if ((partId && !part) || (context.assetId && !asset) || (context.linkId && !link)) return;
  const existingLinks = part ? activeRows("assetSpareParts").filter((item) => item.partId === part.id) : [];
  const deviceLinks = [...existingLinks];
  if (asset && !deviceLinks.some((item) => item.assetId === asset.id)) deviceLinks.push({ assetId: asset.id, partId: part?.id || "", usageLocation: "", installedQuantity: 1, recommendedQuantity: "", impactLevel: "No production impact", impactRationale: "", installationImages: [], notes: "" });
  const content = `<header><div><span class="eyebrow">${asset ? escapeHtml(asset.name) : tx("备件库", "Parts catalog")}</span><h3>${part ? tx("编辑备用件", "Edit spare part") : tx("新建备用件", "New spare part")}</h3><p>${tx("设备入口与备件库使用同一套资料；设备入口额外记录安装关系。", "Both entry points use the same part record; asset context adds installation details.")}</p></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <form data-spare-part-form data-part-id="${escapeAttr(partId)}" data-asset-id="${escapeAttr(context.assetId || "")}" data-link-id="${escapeAttr(context.linkId || "")}" class="spare-part-editor-form"><div class="form-grid">
      <label class="field"><span>${tx("备用件名称", "Part name")} *</span><input name="name" required maxlength="160" value="${escapeAttr(part?.name || "")}"></label>
      <label class="field"><span>${tx("备件编号", "SKU")} *</span><input name="sku" required maxlength="60" value="${escapeAttr(part?.sku || "")}" placeholder="${tx("例如：FLT-GA37-INT", "e.g. FLT-GA37-INT")}"></label>
      <label class="field"><span>${tx("型号", "Model")}</span><input name="model" maxlength="120" value="${escapeAttr(part?.model || "")}"></label>
      <label class="field"><span>${tx("品牌／制造商", "Brand / manufacturer")}</span><input name="manufacturer" maxlength="120" value="${escapeAttr(part?.manufacturer || "")}"></label>
      <label class="field wide image-upload-field"><span>${tx("产品图片", "Product image")}</span><input type="hidden" name="imageUri" value="${escapeAttr(part?.imageUri || "")}"><input type="file" accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif" data-image-upload="single"><div class="image-upload-preview" data-image-preview>${part?.imageUri ? `<img src="${escapeAttr(part.imageUri)}" alt="${escapeAttr(part.name)}">` : `<span>${icon("parts")} ${tx("上传后在这里预览", "Preview appears here after upload")}</span>`}</div><small>${tx("支持 JPG、PNG、WebP、HEIC／HEIF；原图最大 50MB，生成最长边 3200px 的高清 WebP 预览。", "JPG, PNG, WebP, HEIC or HEIF; up to 50 MB, saved as a high-quality WebP preview up to 3200 px.")}</small></label>
      <label class="field wide"><span>${tx("规格参数", "Specification")}</span><textarea name="specification" maxlength="2000">${escapeHtml(part?.specification || "")}</textarea></label>
      <details class="field wide professional-parameters" ${part?.professionalParameters?.length ? "open" : ""}><summary><span><b>${tx("专业参数（选填）", "Professional parameters (optional)")}</b><small>${tx("懂技术参数时填写，用于精确搜索与判断替代品；不填写也能保存。", "Add technical knowledge for precise search and substitution checks; it is safe to leave this empty.")}</small></span><span>${tx("展开填写", "Expand")}</span></summary><div class="professional-parameter-body"><div class="professional-parameter-head"><span>${tx("参数名", "Parameter")}</span><span>${tx("参数值", "Value")}</span><span>${tx("单位", "Unit")}</span><span>${tx("约束", "Constraint")}</span><span></span></div><div data-professional-parameters>${professionalParameterRows(part?.professionalParameters || [])}</div><button class="btn compact" data-action="add-professional-parameter" type="button">${icon("plus")} ${tx("添加参数", "Add parameter")}</button><p>${tx("参数名会优先提示已有规范词条；仍可输入新词条。相同备件内参数名不能重复。", "Parameter names suggest existing terms but still accept new ones. A parameter name cannot repeat within one part.")}</p>${professionalParameterDatalist()}</div></details>
      <label class="field"><span>${tx("当前库存", "On hand")} *</span><input type="number" name="onHand" min="0" step="0.01" required value="${escapeAttr(part?.onHand ?? 0)}"></label>
      <label class="field"><span>${tx("补货点", "Reorder point")} *</span><input type="number" name="reorderPoint" min="0" step="0.01" required value="${escapeAttr(part?.reorderPoint ?? 0)}"></label>
      <label class="field"><span>${tx("存放位置", "Storage bin")}</span><input name="bin" maxlength="80" value="${escapeAttr(part?.bin || "")}"></label>
      <label class="field"><span>${tx("供应商", "Supplier")}</span><input name="supplier" maxlength="120" value="${escapeAttr(part?.supplier || "")}"></label>
      <label class="field"><span>${tx("供应商联系方式", "Supplier contact")}</span><input name="supplierContact" maxlength="240" value="${escapeAttr(part?.supplierContact || "")}"></label>
      <label class="field"><span>${tx("购买链接", "Purchase link")}</span><input type="url" name="purchaseUrl" value="${escapeAttr(part?.purchaseUrl || "")}"></label>
      <label class="field"><span>${tx("交货周期（天）", "Lead time (days)")}</span><input type="number" name="leadTimeDays" min="0" max="3650" step="1" value="${escapeAttr(part?.leadTimeDays ?? "")}"></label>
      <label class="field wide"><span>${tx("替代型号", "Alternative models")}</span><textarea name="alternativeModels" maxlength="500" placeholder="${tx("每行填写一个可替代型号", "Enter one alternative model per line")}">${escapeHtml(part?.alternativeModels || "")}</textarea></label>
      <section class="field wide spare-device-section"><div class="form-section-title"><strong>${tx("适用设备", "Applicable assets")} *</strong><span>${tx("至少选择一台设备", "Select at least one asset")}</span></div><label class="device-search"><span>${icon("search")}</span><input data-device-search autocomplete="off" placeholder="${tx("输入设备名称或编号，例如：铆", "Search by asset name or tag")}"></label><div class="device-search-results" data-device-results hidden></div><div class="selected-device-chips" data-device-chips>${deviceLinks.map((item) => sparePartDeviceChip(item.assetId)).join("")}</div><div class="spare-device-cards" data-device-cards>${deviceLinks.map((item) => sparePartDeviceCard(item, item.assetId === asset?.id || item.id === link?.id)).join("")}</div></section>
    </div><div class="form-footer"><span>${tx("图片会随 JSON 备份一起保存和迁移。", "The image is preserved in JSON backup and migration.")}</span><div class="actions"><button class="btn" data-action="close-modal" type="button">${tx("取消", "Cancel")}</button><button class="btn primary" type="submit">${icon("save")} ${tx("保存备用件", "Save part")}</button></div></div></form>`;
  if (asset) openNestedModal(content, "wide-modal spare-part-editor-modal");
  else openModal(content, "wide-modal spare-part-editor-modal");
}

function sparePartDeviceChip(assetId) {
  const asset = findRecord("assets", assetId);
  if (!asset) return "";
  return `<button class="device-chip" data-action="toggle-spare-part-device" data-asset-id="${escapeAttr(asset.id)}" type="button"><b>${escapeHtml(asset.name)}</b><small>${escapeHtml(asset.assetTag)}</small></button>`;
}

function sparePartDeviceCard(link, expanded = false) {
  const asset = findRecord("assets", link.assetId);
  if (!asset) return "";
  const impactValue = link.impactLevel || "No production impact";
  return `<article class="spare-device-card ${expanded ? "expanded" : ""}" data-device-card data-asset-id="${escapeAttr(asset.id)}" data-link-id="${escapeAttr(link.id || "")}"><div class="spare-device-card-head"><button data-action="toggle-spare-part-device" type="button"><span class="impact-dot" data-card-impact></span><span><b>${escapeHtml(asset.name)}</b><small>${escapeHtml(asset.assetTag)} · ${escapeHtml(asset.location || asset.site || "")}</small></span>${icon(expanded ? "chevron-left" : "chevron-right")}</button><button class="icon-btn" data-action="remove-spare-part-device" data-asset-id="${escapeAttr(asset.id)}" type="button" aria-label="${tx("移除设备", "Remove asset")}">${icon("close")}</button></div><div class="spare-device-card-body"><div class="form-grid"><label class="field"><span>${tx("设备使用位置", "Usage location")} *</span><input data-link-field="usageLocation" required maxlength="180" value="${escapeAttr(link.usageLocation || "")}"></label><label class="field"><span>${tx("安装数量", "Installed quantity")} *</span><input type="number" data-link-field="installedQuantity" min="0.01" step="0.01" required value="${escapeAttr(link.installedQuantity || 1)}"></label><label class="field"><span>${tx("建议备用数量", "Recommended quantity")}</span><input type="number" data-link-field="recommendedQuantity" min="0" step="0.01" value="${escapeAttr(link.recommendedQuantity ?? "")}"></label><label class="field"><span>${tx("损坏影响", "Failure impact")} *</span><div class="impact-select" data-impact-select data-impact="${escapeAttr(impactValue)}"><span class="impact-dot"></span><select data-link-field="impactLevel" name="impactLevel" required>${impactOptions(impactValue)}</select></div></label><label class="field wide"><span>${tx("判定说明", "Assessment note")}</span><textarea data-link-field="impactRationale" maxlength="2000" placeholder="${tx("说明为什么属于该影响等级", "Explain why this impact level applies")}">${escapeHtml(link.impactRationale || "")}</textarea></label><label class="field wide image-upload-field"><span>${tx("安装位置图片", "Installation images")}</span><input type="hidden" data-link-field="installationImages" value="${escapeAttr(JSON.stringify(link.installationImages || []))}"><input type="file" accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif" multiple data-image-upload="installation"><div class="installation-image-preview" data-installation-preview>${installationImagePreviews(link.installationImages || [])}</div><small>${tx("最多 8 张；支持 HEIC／HEIF；每张原图最大 50MB，保存前统一压缩为 WebP。", "Up to 8; HEIC/HEIF supported; each source may be 50 MB and is converted to WebP before saving.")}</small></label><label class="field wide"><span>${tx("设备专属备注", "Asset-specific notes")}</span><textarea data-link-field="notes" maxlength="3000">${escapeHtml(link.notes || "")}</textarea></label></div></div></article>`;
}

function renderSparePartDeviceResults(form, query) {
  const results = form?.querySelector("[data-device-results]");
  if (!results) return;
  const term = query.trim().toLowerCase();
  if (!term) { results.hidden = true; results.innerHTML = ""; return; }
  const selected = new Set(Array.from(form.querySelectorAll("[data-device-card]")).map((card) => card.dataset.assetId));
  const matches = activeRows("assets").filter((asset) => !selected.has(asset.id) && [asset.name, asset.assetTag, asset.location, asset.site].some((value) => String(value || "").toLowerCase().includes(term))).slice(0, 8);
  results.hidden = false;
  results.innerHTML = matches.length ? matches.map((asset) => `<button data-action="add-spare-part-device" data-asset-id="${escapeAttr(asset.id)}" type="button"><span><b>${escapeHtml(asset.name)}</b><small>${escapeHtml(asset.assetTag)} · ${escapeHtml(asset.location || asset.site || "")}</small></span>${icon("plus")}</button>`).join("") : `<div class="device-search-empty">${tx(`没有找到“${query.trim()}”`, `No asset found for “${query.trim()}”`)}</div>`;
}

function addSparePartDevice(form, assetId) {
  if (!form || form.querySelector(`[data-device-card][data-asset-id="${CSS.escape(assetId)}"]`)) return;
  form.querySelectorAll("[data-device-card]").forEach((card) => card.classList.remove("expanded"));
  form.querySelector("[data-device-cards]")?.insertAdjacentHTML("beforeend", sparePartDeviceCard({ assetId, installedQuantity: 1, impactLevel: "No production impact", installationImages: [] }, true));
  form.querySelector("[data-device-chips]")?.insertAdjacentHTML("beforeend", sparePartDeviceChip(assetId));
  const search = form.querySelector("[data-device-search]");
  if (search) search.value = "";
  renderSparePartDeviceResults(form, "");
}

function removeSparePartDevice(form, assetId) {
  form?.querySelector(`[data-device-card][data-asset-id="${CSS.escape(assetId)}"]`)?.remove();
  form?.querySelector(`[data-device-chips] [data-asset-id="${CSS.escape(assetId)}"]`)?.remove();
}

function toggleSparePartDevice(cardOrButton) {
  const directCard = cardOrButton?.closest?.("[data-device-card]");
  const assetId = cardOrButton?.dataset?.assetId;
  const card = directCard || (assetId ? cardOrButton?.closest?.("form")?.querySelector(`[data-device-card][data-asset-id="${CSS.escape(assetId)}"]`) : null);
  if (!card) return;
  const expand = !card.classList.contains("expanded");
  card.closest("[data-device-cards]")?.querySelectorAll("[data-device-card]").forEach((item) => item.classList.remove("expanded"));
  card.classList.toggle("expanded", expand);
}

async function submitSparePartForm(form) {
  const upload = form.querySelector('[data-image-upload="single"]');
  if (upload?.files?.[0] && !form.elements.imageUri.value.startsWith("data:image/")) await previewCompressedImage(upload);
  if (upload?.dataset.imageError === "true") return;
  const deviceCards = Array.from(form.querySelectorAll("[data-device-card]"));
  if (!deviceCards.length) return showToast(tx("请至少选择一台使用该备用件的设备。", "Select at least one asset that uses this part."), true);
  for (const installationUpload of form.querySelectorAll('[data-image-upload="installation"]')) {
    if (installationUpload.files?.length && Number(installationUpload.dataset.processedCount || 0) !== installationUpload.files.length) await previewInstallationImages(installationUpload);
    if (installationUpload.dataset.imageError === "true") return;
  }
  const numberOrBlank = (name) => form.elements[name].value === "" ? "" : Number(form.elements[name].value);
  const existingPart = form.dataset.partId ? findRecord("parts", form.dataset.partId) : null;
  const professionalParameters = Array.from(form.querySelectorAll("[data-professional-parameter]")).map((row) => ({ name: row.querySelector('[data-parameter-field="name"]').value.trim(), value: row.querySelector('[data-parameter-field="value"]').value.trim(), unit: row.querySelector('[data-parameter-field="unit"]').value.trim(), constraint: row.querySelector('[data-parameter-field="constraint"]').value })).filter((item) => item.name || item.value || item.unit);
  const body = { sku: form.elements.sku.value.trim(), name: form.elements.name.value.trim(), onHand: Number(form.elements.onHand.value), reorderPoint: Number(form.elements.reorderPoint.value), category: existingPart?.category || "", site: existingPart?.site || "", bin: form.elements.bin.value.trim(), supplier: form.elements.supplier.value.trim(), unitCost: existingPart?.unitCost || 0, manufacturer: form.elements.manufacturer.value.trim(), model: form.elements.model.value.trim(), specification: form.elements.specification.value.trim(), professionalParameters, imageUri: form.elements.imageUri.value, supplierContact: form.elements.supplierContact.value.trim(), purchaseUrl: form.elements.purchaseUrl.value.trim(), leadTimeDays: numberOrBlank("leadTimeDays"), alternativeModels: form.elements.alternativeModels.value.trim() };
  const partId = form.dataset.partId;
  const originAssetId = form.dataset.assetId;
  const saved = await mutate(partId ? `/api/parts/${encodeURIComponent(partId)}` : "/api/parts", { method: partId ? "PATCH" : "POST", body }, partId ? tx("备用件已更新。", "Part updated.") : tx("备用件已创建。", "Part created."));
  if (!saved) return;
  const savedPart = partId ? findRecord("parts", partId) : activeRows("parts").find((item) => item.sku === body.sku);
  if (!savedPart) return showToast(tx("备用件已保存，但未能建立设备关系。", "Part saved, but the asset link could not be created."), true);
  const selectedAssetIds = new Set(deviceCards.map((card) => card.dataset.assetId));
  const removedLinks = activeRows("assetSpareParts").filter((item) => item.partId === savedPart.id && !selectedAssetIds.has(item.assetId));
  for (const removed of removedLinks) {
    const deleted = await mutate(`/api/assetSpareParts/${encodeURIComponent(removed.id)}`, { method: "DELETE" }, tx("设备关联已移除。", "Asset link removed."));
    if (!deleted) return;
  }
  for (const card of deviceCards) {
    const value = (name) => card.querySelector(`[data-link-field="${name}"]`);
    const linkId = card.dataset.linkId;
    const linkBody = { assetId: card.dataset.assetId, partId: savedPart.id, usageLocation: value("usageLocation").value.trim(), installedQuantity: Number(value("installedQuantity").value), recommendedQuantity: value("recommendedQuantity").value === "" ? "" : Number(value("recommendedQuantity").value), impactLevel: value("impactLevel").value, impactRationale: value("impactRationale").value.trim(), installationImages: JSON.parse(value("installationImages").value || "[]"), notes: value("notes").value.trim() };
    const linked = await mutate(linkId ? `/api/assetSpareParts/${encodeURIComponent(linkId)}` : "/api/assetSpareParts", { method: linkId ? "PATCH" : "POST", body: linkBody }, linkId ? tx("设备备用件信息已更新。", "Asset spare-part details updated.") : tx("备用件已添加到设备。", "Part added to asset."));
    if (!linked) return;
  }
  closeAllModals();
  if (originAssetId) {
    const selectedLink = activeRows("assetSpareParts").find((item) => item.assetId === originAssetId && item.partId === savedPart.id);
    openAssetSpareParts(originAssetId, selectedLink?.id);
  }
}

function renderActivityView() {
  const root = document.querySelector("#view-root");
  const activity = ui.data.analytics.activity || [];
  root.innerHTML = `
    <section class="topbar"><div><span class="eyebrow">${tx("责任追溯", "Accountability")}</span><h2>${tx("活动记录", "Activity history")}</h2><p>${tx("按时间倒序保存本地维护与数据变更的完整审计记录。", "A durable, newest-first audit trail for local maintenance and data changes.")}</p></div><div class="toolbar">${canUseFullData() ? `<button class="btn" data-action="export-all">${icon("download")} ${tx("随工作区导出", "Export with workspace")}</button>` : ""}</div></section>
    <section class="panel activity-ledger">
      <div class="ledger-head"><span>${tx("事件", "Event")}</span><span>${tx("记录", "Record")}</span><span>${tx("操作人", "Actor")}</span><span>${tx("时间", "Time")}</span></div>
      ${activity.map((item) => `<article><span class="activity-icon">${icon(activityIcon(item.entityType))}</span><div><b>${escapeHtml(localizeActivityAction(item.action))}</b><small>${escapeHtml(metadataSummary(item.metadata))}</small></div><code>${escapeHtml(localizeEntityType(item.entityType))} / ${escapeHtml(item.entityId)}</code><span>${escapeHtml(item.actor || tx("本地管理员", "Local Admin"))}</span><time>${formatDateTime(item.createdAt)}</time></article>`).join("") || `<div class="empty-state"><strong>${tx("暂无活动记录", "No activity recorded")}</strong></div>`}
    </section>
  `;
}

function renderSettings() {
  const root = document.querySelector("#view-root");
  root.innerHTML = `
    <section class="topbar settings-head"><div><span class="eyebrow">${tx("系统管理", "Administration")}</span><h2>${tx("设置", "Settings")}</h2><p>${tx("账号审批、数据备份与存储信息。", "Account approval, data backup, and storage information.")}</p>${ui.data.session.systemOwner ? `<button class="btn compact" data-action="nav" data-value="permissions" type="button">${tx("配置权限身份", "Configure permission identities")}</button>` : ""}</div>${canManageUsers() ? renderUserManagement() : ""}</section>
    <nav class="mobile-settings-links" aria-label="${tx("设置入口", "Settings links")}"><button class="btn" data-action="nav" data-value="activity" type="button">${icon("activity")} ${tx("活动记录", "Activity")}</button></nav>
    <section class="settings-data-grid">
        ${canUseFullData() ? `<article class="panel data-card"><span class="eyebrow">${tx("无数据锁定", "No lock-in")}</span><h3>${tx("维护历史可完整迁移", "Your maintenance history stays portable.")}</h3><p>${tx("可导出完整工作区快照用于备份或迁移，也可将筛选后的记录下载为 JSON 或 CSV。", "Export one complete workspace snapshot for backup or migration, or download a filtered record set as JSON or CSV.")}</p><div class="stack-actions"><button class="btn primary" data-action="export-all">${icon("download")} ${tx("导出完整工作区", "Export complete workspace")}</button><button class="btn" data-action="import">${icon("upload")} ${tx("校验并导入 JSON", "Validate & import JSON")}</button></div></article>` : ""}
        <article class="panel data-card"><span class="eyebrow">${tx("存储", "Storage")}</span><h3>${tx("默认自托管", "Self-hosted by default")}</h3><dl class="compact-dl"><div><dt>${tx("数据引擎", "Data engine")}</dt><dd>${tx("原子写入 JSON 文件", "Atomic JSON file")}</dd></div><div><dt>${tx("凭据", "Credentials")}</dt><dd>${tx("无需配置", "None required")}</dd></div><div><dt>${tx("核心限制", "Core limits")}</dt><dd>${tx("无限制", "Unlimited")}</dd></div><div><dt>${tx("许可证", "License")}</dt><dd>MIT</dd></div></dl></article>
    </section>
  `;
  if (canManageUsers() && !ui.managedUsersLoaded) void loadManagedUsers();
}

function canManageUsers() { return Boolean(ui.data?.session?.systemOwner || ui.data?.session?.effectivePermissions?.includes("manage:users")); }

function renderUserManagement() {
  const pendingCount = ui.managedUsers.filter((user) => user.status === "pending").length;
  const session = ui.data.session;
  return `<section class="panel user-management approval-launch"><div><strong>${escapeHtml(session.userName || session.username)} <span class="pill success">${escapeHtml(session.level || "")}</span></strong><small>@${escapeHtml(session.username || "")}</small></div><button class="btn compact approval-button" data-action="open-approvals" type="button">账号管理${pendingCount ? `<span class="approval-count">${pendingCount > 99 ? "99+" : pendingCount}</span>` : ""}</button></section>`;
}

async function openApprovalModal(load = true) {
  if (load) await loadManagedUsers();
  const pending = ui.managedUsers.filter((user) => user.status === "pending");
  const approval = ui.accountTab === "approval" && ui.data.session.systemOwner;
  if (!ui.data.session.systemOwner) ui.accountTab = "accounts";
  openModal(`<header><div><span class="eyebrow">账号管理</span><h3>${approval ? "审批申请" : "管理账号"}</h3><p>${approval ? `${pending.length} 项待审批` : "搜索姓名、账号名或身份编号"}</p></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="关闭">${icon("close")}</button></header><nav class="account-tabs" aria-label="账号管理功能">${ui.data.session.systemOwner ? `<button class="${approval ? "active" : ""}" data-action="account-tab" data-value="approval" type="button">审批申请${pending.length ? ` (${pending.length})` : ""}</button>` : ""}<button class="${!approval ? "active" : ""}" data-action="account-tab" data-value="accounts" type="button">管理账号</button></nav><div class="approval-modal-body">${approval ? `<div class="user-list">${pending.map((user) => `<article><div><strong>${escapeHtml(user.realName)}</strong><small>@${escapeHtml(user.username)}</small></div><div class="actions"><select data-user-level="${escapeAttr(user.id)}" aria-label="分配身份">${accountLevelOptions("A5")}</select><button class="btn primary compact" data-action="approve-user" data-id="${escapeAttr(user.id)}" type="button">批准</button><button class="btn compact" data-action="reject-user" data-id="${escapeAttr(user.id)}" type="button">拒绝</button></div>${accountScopeOptions()}</article>`).join("") || `<p class="approval-empty">当前没有待审批申请。</p>`}</div>` : `<label class="account-search"><span>搜索账号</span><input data-account-search type="search" value="${escapeAttr(ui.accountSearch)}" placeholder="输入姓名、账号名或身份编号" autocomplete="off"></label><div data-account-results>${renderAccountResults()}</div>`}</div>`, "modal wide-modal approval-modal");
}

async function refreshAccountModal() {
  await loadManagedUsers();
  await openApprovalModal(false);
}

function accountLevelOptions(current) {
  const levels = sortPermissionLevels(Object.keys(ui.permissionData?.profiles || ui.data?.permissionProfiles || {}));
  return levels.map((level) => `<option ${level === current ? "selected" : ""}>${escapeHtml(level)}</option>`).join("");
}

function renderAccountResults() {
  const query = ui.accountSearch.trim().toLocaleLowerCase();
  if (!query) return `<p class="approval-empty account-search-empty">输入关键词后显示匹配账号。</p>`;
  const users = ui.managedUsers.filter((user) => ["active", "disabled"].includes(user.status) && !user.systemOwner && [user.realName, user.username, user.level].some((value) => String(value || "").toLocaleLowerCase().includes(query)));
  return `<div class="user-list">${users.map((user) => `<article><div><strong>${escapeHtml(user.realName)} <span class="pill ${user.status === "disabled" ? "" : "success"}">${escapeHtml(user.level)}</span></strong><small>@${escapeHtml(user.username)}${user.status === "disabled" ? " · 已冻结" : ""}</small></div><div class="actions">${ui.data.session.systemOwner ? `<select data-user-level="${escapeAttr(user.id)}" aria-label="调整身份">${accountLevelOptions(user.level)}</select><button class="btn compact" data-action="change-user-level" data-id="${escapeAttr(user.id)}" type="button" ${user.status === "disabled" ? "disabled" : ""}>保存身份</button><button class="btn compact" data-action="change-user-scope" data-id="${escapeAttr(user.id)}" type="button" ${user.status === "disabled" ? "disabled" : ""}>保存范围</button>` : ""}<button class="btn compact" data-action="${user.status === "disabled" ? "restore-user" : "disable-user"}" data-id="${escapeAttr(user.id)}" type="button">${user.status === "disabled" ? "恢复" : "禁用"}</button><button class="btn compact danger" data-action="remove-user" data-id="${escapeAttr(user.id)}" type="button">删除</button></div>${ui.data.session.systemOwner && user.status === "active" ? accountScopeOptions(user.accessScope) : `<small class="account-scope-summary">${escapeHtml(accountScopeSummary(user.accessScope))}</small>`}</article>`).join("") || `<p class="approval-empty">没有找到匹配的账号。</p>`}</div>`;
}

function accountScopeOptions(selected = { factories: [], workshops: [] }) {
  const assets = (ui.data.assets || []).filter((asset) => !asset.archivedAt && asset.factory && asset.workshop);
  const factories = [...new Set(assets.map((asset) => asset.factory))].sort();
  return `<details class="account-scope" open><summary>管理范围：可选择整个厂区或多个车间</summary>${!factories.length ? `<p class="approval-empty">请先给设备填写厂区和车间，才能分配管理范围。</p>` : ""}${factories.map((factory) => {
    const workshops = [...new Set(assets.filter((asset) => asset.factory === factory).map((asset) => asset.workshop))].sort();
    return `<div class="scope-factory"><label><input type="checkbox" data-scope-factory value="${escapeAttr(factory)}" ${selected?.factories?.includes(factory) ? "checked" : ""}> 整个${escapeHtml(factory)}</label><div>${workshops.map((workshop) => `<label><input type="checkbox" data-scope-workshop value="${escapeAttr(JSON.stringify({ factory, workshop }))}" ${selected?.workshops?.some((item) => item.factory === factory && item.workshop === workshop) ? "checked" : ""}> ${escapeHtml(workshop)}</label>`).join("")}</div></div>`;
  }).join("")}</details>`;
}

function selectedAccountScope(article) {
  return { factories: [...article.querySelectorAll("[data-scope-factory]:checked")].map((input) => input.value), workshops: [...article.querySelectorAll("[data-scope-workshop]:checked")].map((input) => JSON.parse(input.value)) };
}

function accountScopeSummary(scope) {
  return [...(scope?.factories || []), ...(scope?.workshops || []).map((item) => `${item.factory} / ${item.workshop}`)].join("、") || "未分配管理范围";
}

function renderPermissions() {
  const root = document.querySelector("#view-root");
  if (!root) return;
  const data = ui.permissionData;
  const levels = data ? sortPermissionLevels(Object.keys(data.profiles)) : [];
  if (data && !levels.includes(ui.permissionLevel)) ui.permissionLevel = levels[0] || "A1";
  const level = ui.permissionLevel;
  const selected = data?.profiles?.[level] || [];
  const remark = data?.notes?.[level] || "";
  root.innerHTML = `<section class="topbar settings-head"><div><span class="eyebrow">系统管理</span><h2>权限管理</h2><p>权限由勾选项决定，厂区与车间范围在账号管理中分配；管理账号按编号数字比较等级，数字越小等级越高。</p></div>${renderUserManagement()}</section>
    ${!data ? `<section class="panel data-card">正在读取权限配置…</section>` : `<section class="panel permission-panel"><div class="permission-tabs">${levels.map((item) => `<button class="${item === level ? "active" : ""}" data-action="select-permission-level" data-value="${escapeAttr(item)}" type="button">${escapeHtml(item)}</button>`).join("")}</div><form class="new-permission-form" data-new-permission-form><label>新增身份 <input name="level" type="text" maxlength="13" pattern="[A-Za-z][1-9][0-9]*" placeholder="例如 A6、B1、C1" required></label><button class="btn" type="submit">${icon("plus")} 新增身份</button><small>新身份从空权限开始。</small></form><form data-permission-form><div class="permission-intro"><div class="permission-intro-head"><h3>${escapeHtml(level)} 身份</h3><div class="actions"><button class="btn compact" data-action="copy-permissions" type="button">复制权限</button><button class="btn compact" data-action="paste-permissions" type="button" ${ui.permissionClipboard ? "" : "disabled"}>粘贴权限</button></div></div><label class="permission-remark">备注 <textarea name="remark" maxlength="500" rows="2" placeholder="例如：适用于厂长、设备科长">${escapeHtml(remark)}</textarea></label></div><div class="permission-groups">${data.groups.map((group) => `<fieldset><legend>${escapeHtml(group.label)}</legend><div class="permission-options">${group.items.map(([key, label]) => `<label><input type="checkbox" name="permissions" value="${escapeAttr(key)}" ${selected.includes(key) ? "checked" : ""}><span>${escapeHtml(key.startsWith("action:") ? localizeActionLabel(ui.data.config.actions.find((action) => action.key === key.slice(7))?.label || label) : label)}</span></label>`).join("")}</div></fieldset>`).join("")}</div><div class="form-footer"><span>粘贴后可以修改选项，点击保存才会生效。</span><button class="btn primary" type="submit">${icon("save")} 保存 ${escapeHtml(level)} 权限</button></div></form></section>`}`;
  if (!ui.managedUsersLoaded) void loadManagedUsers();
}

async function loadPermissionProfiles() {
  try {
    const response = await fetch("/api/auth/permissions");
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["无法读取权限配置。 "]).join(" "));
    ui.permissionData = payload;
    if (ui.view === "permissions") renderPermissions();
  } catch (error) { showToast(error.message, true); }
}

async function submitPermissionForm(form) {
  const permissions = [...form.querySelectorAll('input[name="permissions"]:checked')].map((input) => input.value);
  const remark = String(new FormData(form).get("remark") || "");
  setBusy(true);
  try {
    const response = await fetch(`/api/auth/permissions/${ui.permissionLevel}`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ permissions, remark }) });
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["保存失败。 "]).join(" "));
    ui.permissionData.profiles[ui.permissionLevel] = payload.permissions;
    ui.permissionData.notes[ui.permissionLevel] = payload.remark;
    showToast(`${ui.permissionLevel} 权限已保存。`);
    renderPermissions();
  } catch (error) { showToast(error.message, true); }
  finally { setBusy(false); }
}

async function submitNewPermissionForm(form) {
  const level = String(new FormData(form).get("level") || "").trim().toUpperCase();
  setBusy(true);
  try {
    const response = await fetch("/api/auth/permissions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ level }) });
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["新增身份失败。"]).join(" "));
    ui.permissionData.profiles[payload.level] = payload.permissions;
    ui.permissionData.notes[payload.level] = payload.remark;
    ui.permissionLevel = payload.level;
    showToast(`${payload.level} 身份已创建，请设置权限。`);
    renderPermissions();
  } catch (error) { showToast(error.message, true); }
  finally { setBusy(false); }
}

async function loadManagedUsers() {
  try {
    const response = await fetch("/api/auth/users");
    const payload = await response.json();
    if (!response.ok) throw new Error((payload.errors || ["无法读取账号。 "]).join(" "));
    ui.managedUsers = payload.users || [];
    ui.managedUsersLoaded = true;
    if (ui.view === "settings") renderSettings();
    if (ui.view === "permissions") renderPermissions();
  } catch (error) { showToast(error.message, true); }
}

function openEditor(collectionKey, id = "") {
  const collection = collectionConfig(collectionKey);
  const row = id ? findRecord(collectionKey, id) : {};
  const entityName = collection.uiSingular || collection.singular.toLowerCase();
  const isLocalizedAsset = collection.key === "assets";
  openModal(`
    <header><div><span class="eyebrow">${isLocalizedAsset ? id ? "更新设备档案" : "新建设备档案" : id ? "Update record" : "Create record"}</span><h3>${isLocalizedAsset ? id ? "编辑设备" : "添加设备" : `${id ? "Edit" : "New"} ${escapeHtml(entityName)}`}</h3></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="${isLocalizedAsset ? "关闭" : "Close"}">${icon("close")}</button></header>
    <form data-entity-form data-collection="${escapeAttr(collection.key)}" data-id="${escapeAttr(id)}">
      <div class="form-grid">${collection.fields.filter((field) => !["inspectionTemplate", "inspectionAnswers"].includes(field.type) && !(isLocalizedAsset && field.name === "site")).map((field) => renderFieldInput(field, row?.[field.name] ?? field.default ?? "", { editing: Boolean(id) })).join("")}</div>${isLocalizedAsset ? `<input type="hidden" name="site" value="${escapeAttr(row?.site || ui.data.workspace.sites?.[0] || "")}">${assetLocationDatalists()}` : ""}
      <div class="form-footer"><span>${isLocalizedAsset ? "* 为必填字段" : "* Required fields"}</span><div class="actions"><button class="btn" data-action="close-modal" type="button">${isLocalizedAsset ? "取消" : "Cancel"}</button><button class="btn primary" type="submit">${icon("save")} ${isLocalizedAsset ? "保存设备" : `Save ${escapeHtml(entityName)}`}</button></div></div>
    </form>
  `, "modal wide-modal");
}

function openWorkflow(workflow, id) {
  const row = findRecord(workflow.collection, id);
  const collection = collectionConfig(workflow.collection);
  openModal(`
    <header><div><span class="eyebrow">Workflow action</span><h3>${escapeHtml(workflow.label)}</h3><p>${escapeHtml(row?.[collection.displayField] || collection.singular)}</p></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="Close">${icon("close")}</button></header>
    <form data-workflow-form data-workflow="${escapeAttr(workflow.key)}" data-id="${escapeAttr(id)}">
      <div class="form-grid">${workflow.fields.map((field) => renderFieldInput(field, field.hidden ? crypto.randomUUID() : "")).join("")}</div>
      <div class="form-footer"><span>This action updates related records and the audit trail.</span><div class="actions"><button class="btn" data-action="close-modal" type="button">Cancel</button><button class="btn primary" type="submit">${icon(actionIcon(workflow.type))} ${escapeHtml(workflow.label)}</button></div></div>
    </form>
  `);
}

function assetRepairRows(assetId) {
  return activeRows("repairRecords").filter((row) => row.assetId === assetId)
    .sort((left, right) => right.reportedDate.localeCompare(left.reportedDate) || right.createdAt.localeCompare(left.createdAt));
}

function openAssetRepairs(assetId, selectedId = "") {
  const asset = findRecord("assets", assetId);
  if (!asset) return showToast(tx("没有找到该设备。", "Asset not found."), true);
  const rows = assetRepairRows(assetId);
  const selected = rows.find((row) => row.id === selectedId) || rows[0] || null;
  openModal(`
    <header><div><span class="eyebrow">${tx("设备维修", "Equipment repairs")}</span><h3>${tx("维修记录", "Repair records")}</h3><p>${escapeHtml(asset.name)} · ${escapeHtml(asset.assetTag)}</p></div><div class="actions">${canCreateCollection("repairRecords") ? `<button class="btn primary" data-action="add-asset-repair" data-asset-id="${escapeAttr(assetId)}" type="button">${icon("plus")} ${tx("添加", "Add")}</button>` : ""}<button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></div></header>
    <div class="maintenance-workspace${selectedId && selected?.id === selectedId ? " shows-mobile-detail" : ""}" data-repair-asset="${escapeAttr(assetId)}">
      <aside class="maintenance-item-nav"><div class="maintenance-item-nav-head"><strong>${tx("维修记录", "Repair records")}</strong><span>${rows.length}</span></div>
        <div class="maintenance-item-list">${rows.map((row) => `<button class="maintenance-item-button ${row.id === selected?.id ? "active" : ""}" data-action="select-asset-repair" data-asset-id="${escapeAttr(assetId)}" data-id="${escapeAttr(row.id)}" type="button"><span><b>${escapeHtml(row.title)}</b><small>${formatDate(row.reportedDate)} · ${escapeHtml(row.technician || tx("未填写维修人员", "No technician"))}</small></span>${row.result ? `<span class="pill ${row.result === "未修复" ? "danger" : "success"}">${escapeHtml(row.result)}</span>` : ""}</button>`).join("") || `<div class="maintenance-nav-empty"><strong>${tx("暂无维修记录", "No repair records")}</strong><span>${tx("点击右上角“添加”记录这台设备的维修情况。", "Use Add to record a repair.")}</span></div>`}</div>
      </aside><section class="maintenance-item-detail" data-repair-detail>${assetRepairDetail(asset, selected)}</section>
    </div>`, "wide-modal maintenance-items-modal");
}

function selectAssetRepair(assetId, recordId) {
  const modal = document.querySelector("[data-repair-asset]");
  const asset = findRecord("assets", assetId);
  const record = findRecord("repairRecords", recordId);
  if (!modal || !asset || !record || record.assetId !== assetId) return;
  modal.querySelectorAll(".maintenance-item-button").forEach((button) => button.classList.toggle("active", button.dataset.id === recordId));
  modal.querySelector("[data-repair-detail]").innerHTML = assetRepairDetail(asset, record);
  showMobileWorkspaceDetail(modal);
}

function assetRepairDetail(asset, record) {
  if (!record) return `<div class="maintenance-detail-empty">${icon("work")}<h4>${tx("还没有维修记录", "No repair records yet")}</h4><p>${tx("点击右上角“添加”，记录第一次维修。", "Use Add to create the first record.")}</p></div>`;
  const detail = (label, value) => maintenanceInfoBlock(label, value || tx("未填写", "Not recorded"));
  return `<div class="maintenance-detail-head"><div><span class="eyebrow">${escapeHtml(asset.name)} · ${escapeHtml(asset.assetTag)}</span><h4>${escapeHtml(record.title)}</h4></div><div class="actions">${canEditCollection("repairRecords") ? `<button class="btn compact" data-action="edit-asset-repair" data-asset-id="${escapeAttr(asset.id)}" data-id="${escapeAttr(record.id)}" type="button">${icon("edit")} ${tx("编辑", "Edit")}</button>` : ""}${canLifecycleCollection("repairRecords") ? `<button class="btn compact danger-quiet" data-action="delete-asset-repair" data-id="${escapeAttr(record.id)}" type="button">${icon("archive")} ${tx("删除", "Delete")}</button>` : ""}</div></div>
    <div class="maintenance-facts"><div><span>${tx("发现日期", "Reported")}</span><b>${formatDate(record.reportedDate)}</b></div><div><span>${tx("维修日期", "Repair date")}</span><b>${record.repairDate ? formatDate(record.repairDate) : tx("未填写", "Not recorded")}</b></div><div><span>${tx("维修人员", "Technician")}</span><b>${escapeHtml(record.technician || tx("未填写", "Not recorded"))}</b></div><div><span>${tx("处理结果", "Result")}</span><b>${escapeHtml(record.result || tx("未填写", "Not recorded"))}</b></div></div>
    <div class="maintenance-detail-grid">${detail(tx("异常现象", "Symptom"), record.symptom)}${detail(tx("故障原因", "Cause"), record.cause)}${detail(tx("维修过程", "Repair work"), record.repairAction)}${detail(tx("使用物品", "Items used"), record.usedItems)}${detail(tx("后续注意事项", "Follow-up"), record.followUp)}</div>
    ${record.images?.length ? `<section class="maintenance-detail-section"><h5>${tx("维修图片", "Repair images")}</h5><div class="repair-image-detail-grid">${record.images.map((image, index) => `<article><button data-action="view-maintenance-image" data-src="${escapeAttr(image.src)}" data-caption="${escapeAttr(image.note || tx(`维修图片 ${index + 1}`, `Repair image ${index + 1}`))}" type="button" aria-label="${escapeAttr(tx(`查看维修图片 ${index + 1}`, `View repair image ${index + 1}`))}"><img src="${escapeAttr(image.src)}" alt="${escapeAttr(image.note || tx(`维修图片 ${index + 1}`, `Repair image ${index + 1}`))}"></button><p>${escapeHtml(image.note || tx(`图片 ${index + 1} · 未填写说明`, `Image ${index + 1} · No note`))}</p></article>`).join("")}</div></section>` : ""}
    ${record.diagnosisNotes ? `<section class="maintenance-detail-section"><h5>${tx("排查过程", "Diagnosis notes")}</h5><p class="maintenance-record-notes">${escapeHtml(record.diagnosisNotes)}</p></section>` : ""}
    <p class="record-stamp">${tx("创建于", "Created")} ${formatDateTime(record.createdAt)} · ${tx("更新于", "Updated")} ${formatDateTime(record.updatedAt)}</p>`;
}

function openAssetRepairEditor(assetId, recordId = "", globalPage = false) {
  const asset = assetId ? findRecord("assets", assetId) : null;
  const record = recordId ? findRecord("repairRecords", recordId) : null;
  if ((!asset && (!globalPage || recordId)) || recordId && (!record || record.assetId !== assetId)) return;
  const availableAssets = activeRows("assets").filter((row) => row.scopeWritable !== false);
  if (globalPage && !recordId && !availableAssets.length) return showToast(tx("请先添加一台设备，再建立维修记录。", "Add an asset before creating a repair record."), true);
  const fields = collectionConfig("repairRecords").fields.filter((field) => !["assetId", "images"].includes(field.name));
  const summaryFields = ["title", "reportedDate", "technician", "repairDate", "result"];
  fields.sort((left, right) => {
    const order = (field) => summaryFields.includes(field.name) ? summaryFields.indexOf(field.name) : summaryFields.length;
    return order(left) - order(right);
  });
  const openRepairModal = globalPage ? openModal : openNestedModal;
  const repairCases = `<section class="maintenance-detail-section wide"><h5>${tx("相似维修案例", "Similar repairs")}</h5><div data-repair-cases></div></section>`;
  openRepairModal(`<header><div><span class="eyebrow">${asset ? `${escapeHtml(asset.name)} · ${escapeHtml(asset.assetTag)}` : tx("全部设备", "All assets")}</span><h3>${record ? tx("编辑维修记录", "Edit repair record") : tx("添加维修记录", "Add repair record")}</h3></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <form data-repair-form data-asset-id="${escapeAttr(assetId)}" data-id="${escapeAttr(recordId)}" data-return-view="${globalPage ? "repairRecords" : "assets"}"><div class="form-grid">${globalPage && !recordId ? `<label class="field"><span>${tx("设备", "Asset")} *</span><select name="assetId" required><option value="">${tx("请选择设备", "Select an asset")}</option>${availableAssets.map((row) => `<option value="${escapeAttr(row.id)}">${escapeHtml(row.assetTag)} · ${escapeHtml(row.name)}</option>`).join("")}</select></label>` : ""}${fields.map((field) => (field.name === "cause" ? repairCases : "") + renderFieldInput(field, record?.[field.name] ?? (field.name === "reportedDate" ? todayIsoLocal() : ""))).join("")}</div>
    ${annotatedImageEditor(tx("维修图片", "Repair images"), record?.images || [])}
    <div class="form-footer"><span>${tx("按实际情况填写，其他内容可之后补充。", "Record the actual repair; other details can be added later.")}</span><div class="actions"><button class="btn" data-action="close-modal" type="button">${tx("取消", "Cancel")}</button><button class="btn primary" type="submit">${icon("save")} ${tx("保存维修记录", "Save repair record")}</button></div></div></form>`, "wide-modal repair-editor-modal");
  renderRepairCases(document.querySelector(".repair-editor-modal [data-repair-form]"));
}


document.addEventListener("input", (event) => {
  const form = event.target.closest("[data-repair-form]");
  if (form && ["symptom", "assetId"].includes(event.target.name)) renderRepairCases(form);
});

function renderRepairCases(form) {
  if (!form) return;
  const panel = form.querySelector("[data-repair-cases]");
  const assetId = form.elements.assetId?.value || form.dataset.assetId;
  const asset = findRecord("assets", assetId);
  const symptom = form.elements.symptom.value;
  const terms = (value) => {
    const words = String(value || "").toLowerCase().match(/[\p{Script=Han}]+|[a-z0-9]+/gu) || [];
    return new Set(words.flatMap(word => /\p{Script=Han}/u.test(word)
      ? Array.from({ length: Math.max(0, word.length - 1) }, (_, index) => word.slice(index, index + 2))
      : word.length > 1 ? [word] : []));
  };
  const query = terms(symptom);
  const cases = asset && query.size ? activeRows("repairRecords").flatMap(record => {
    if (record.id === form.dataset.id) return [];
    const sameAsset = record.assetId === assetId;
    const other = findRecord("assets", record.assetId);
    if (!sameAsset && (!asset.category || asset.category !== other?.category)) return [];
    const match = [...terms(`${record.title} ${record.symptom}`)].filter(term => query.has(term)).length;
    return match ? [{ record, sameAsset, match, other }] : [];
  }).sort((left, right) => Number(right.sameAsset) - Number(left.sameAsset) || right.match - left.match).slice(0, 5) : [];
  panel.innerHTML = cases.map(({ record, other, sameAsset }) => `<details class="maintenance-detail-section">
    <summary>${escapeHtml(record.title)} · ${escapeHtml(other?.name || "")} · ${sameAsset ? tx("同一设备", "Same asset") : tx("同类设备", "Same category")}</summary>
    <p>${escapeHtml(record.symptom || "")}</p>
    <p class="maintenance-record-notes">${escapeHtml(record.diagnosisNotes || tx("这条记录未填写排查过程。", "No diagnosis notes recorded."))}</p>
    <p>${tx("记录的原因", "Recorded cause")}：${escapeHtml(record.cause || "—")}</p>
    <p>${tx("维修过程", "Repair work")}：${escapeHtml(record.repairAction || "—")}</p>
    <p>${tx("处理结果", "Result")}：${escapeHtml(record.result || "—")}</p>
  </details>`).join("") || `<small>${asset && query.size ? tx("暂无相似案例。", "No similar cases yet.") : tx("选择设备并填写异常现象后查看。", "Select an asset and describe the symptom.")}</small>`;
}

async function submitAssetRepairForm(form) {
  if (form.querySelector('[data-image-upload="repair"]')?.dataset.processing === "true") return showToast(tx("图片仍在处理中，请稍后保存。", "Images are still processing. Please save again shortly."), true);
  const id = form.dataset.id;
  const assetId = form.elements.assetId?.value || form.dataset.assetId;
  const fields = collectionConfig("repairRecords").fields.filter((field) => !["assetId", "images"].includes(field.name));
  const body = { assetId, ...Object.fromEntries(fields.map((field) => [field.name, readFieldValue(form, field)])), images: readRepairImages(form) };
  if (!await mutate(id ? `/api/repairRecords/${encodeURIComponent(id)}` : "/api/repairRecords", { method: id ? "PATCH" : "POST", body }, id ? tx("维修记录已更新。", "Repair record updated.") : tx("维修记录已保存。", "Repair record saved."))) return;
  const selectedId = id || activeRows("repairRecords").filter((row) => row.assetId === assetId).at(-1)?.id || "";
  closeAllModals();
  if (form.dataset.returnView === "repairRecords") {
    ui.selected = { collection: "repairRecords", id: selectedId };
    renderCollection("repairRecords");
  } else openAssetRepairs(assetId, selectedId);
}

function openMaintenanceItems(assetId) {
  const asset = findRecord("assets", assetId);
  if (!asset) return showToast("没有找到该设备。", true);
  const schedules = activeRows("preventiveSchedules").filter((schedule) => schedule.assetId === assetId);
  const selected = schedules[0] || null;
  openModal(`
    <header><div><span class="eyebrow">${tx("设备维护", "Equipment maintenance")}</span><h3>${tx("维护事项", "Maintenance items")}</h3><p>${escapeHtml(asset.name)} · ${escapeHtml(asset.assetTag)}</p></div><div class="actions"><button class="btn primary" data-action="add-maintenance-item" data-asset-id="${escapeAttr(assetId)}" type="button">${icon("plus")} ${tx("添加", "Add")}</button><button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></div></header>
    <div class="maintenance-workspace" data-maintenance-asset="${escapeAttr(assetId)}">
      <aside class="maintenance-item-nav">
        <div class="maintenance-item-nav-head"><strong>${tx("维护项目", "Maintenance items")}</strong><span>${schedules.length}</span></div>
        <div class="maintenance-item-list">
          ${schedules.map((schedule, index) => maintenanceItemButton(assetId, schedule, index === 0)).join("") || `<div class="maintenance-nav-empty"><strong>暂无项目</strong><span>点击右上角“添加”开始配置。</span></div>`}
        </div>
      </aside>
      <section class="maintenance-item-detail" data-maintenance-detail>${maintenanceDetailMarkup(asset, selected)}</section>
    </div>
  `, "wide-modal maintenance-items-modal");
}

function inspectionPhotoSources(photos = []) {
  return photos.map(({ id, note }) => ({ src: `/api/inspection-photos/${id}`, note }));
}

function inspectionPhotoDetails(photos) {
  return formatField({ type: "repairImages" }, inspectionPhotoSources(photos));
}

function inspectionQuestionEditor(item = {}) {
  return `<fieldset class="inspection-question" data-inspection-question>
    <legend>${tx("点检项", "Check")}</legend>
    <label class="field"><span>${tx("检查问题", "Question")} *</span><input data-inspection-question-text required maxlength="300" value="${escapeAttr(item.question || "")}" placeholder="${tx("例如：电机运行时有无异响？", "For example: Any unusual motor noise?")}"></label>
    <label class="field"><span>${tx("正常范围或判定标准", "Normal range or standard")}</span><textarea data-inspection-standard maxlength="1500">${escapeHtml(item.standard || "")}</textarea></label>
    ${annotatedImageEditor(tx("参考图（选填）", "Reference photo (optional)"), inspectionPhotoSources(item.referencePhotos), 1)}
    <button class="btn compact danger-quiet" type="button" data-action="remove-inspection-question">${tx("移除此项", "Remove check")}</button>
  </fieldset>`;
}

function openInspectionTemplate(assetId) {
  const asset = findRecord("assets", assetId);
  if ((assetId && (!asset || asset.archivedAt)) || !hasPermission(ui.data.session, "configure:inspectionTemplates")) return;
  const available = activeRows("assets");
  if (!available.length) return showToast(tx("请先添加设备。", "Add an asset first."), true);
  openModal(`
    ${inspectionModalHeader(asset?.name, asset ? tx("新增点检事项", "Configure inspection template") : tx("新增点检事项", "Add inspection template"))}
    <form data-inspection-template-form data-asset-id="${escapeAttr(assetId)}">
      ${asset ? "" : `<label class="field"><span>${tx("设备", "Asset")} *</span><select name="assetId" data-inspection-template-asset required><option value="">${tx("请选择设备", "Select an asset")}</option>${maintenanceAssetOptions(available)}</select></label>`}
      <div data-inspection-template-fields></div>
    </form>`, "wide-modal");
  renderInspectionTemplateFields(document.querySelector("[data-inspection-template-form]"), assetId);
}

function renderInspectionTemplateFields(form, assetId) {
  const asset = findRecord("assets", assetId);
  const template = asset?.inspectionTemplate;
  form.dataset.revision = template?.revision || "";
  form.querySelector("[data-inspection-template-fields]").innerHTML = asset ? `
    <label class="field"><span>${tx("事项名称", "Template name")} *</span><input required name="templateName" maxlength="160" value="${escapeAttr(template?.name || tx("日常点检", "Routine inspection"))}"></label>
    <div class="inspection-questions" data-inspection-questions>${(template?.items || [{}]).map(inspectionQuestionEditor).join("")}</div>
    <button class="btn compact" type="button" data-action="add-inspection-question">${icon("plus")} ${tx("增加点检项", "Add check")}</button>
    ${inspectionFormFooter(tx("保存点检事项", "Save template"))}` : "";
}

function inspectionModalHeader(assetName, title) {
  return `<header><div>${assetName ? `<span class="eyebrow">${escapeHtml(assetName)}</span>` : ""}<h3>${title}</h3></div>
    <button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>`;
}

function inspectionFormFooter(label) {
  return `<div class="form-footer"><div class="actions"><button class="btn" data-action="close-modal" type="button">${tx("取消", "Cancel")}</button>
    <button class="btn primary" type="submit">${icon("save")} ${label}</button></div></div>`;
}

function openInspectionReport(assetId) {
  if (!canCreateCollection("inspections")) return;
  const asset = assetId ? findRecord("assets", assetId) : null;
  const available = activeRows("assets").filter((row) => row.inspectionTemplate?.items?.length);
  if (assetId && (!asset || !available.some((row) => row.id === assetId))) return showToast(tx("请先为这台设备新增点检事项。", "Configure an inspection template for this asset first."), true);
  if (!available.length) return showToast(tx("还没有已新增点检事项的设备。", "No assets have an inspection template yet."), true);
  openModal(`
    ${inspectionModalHeader(asset?.name, tx("填写点检记录", "Record an inspection"))}
    <form data-inspection-report-form data-asset-id="${escapeAttr(assetId)}">
      <div class="form-grid">
        ${asset ? "" : `<label class="field"><span>${tx("设备", "Asset")} *</span><select name="assetId" data-inspection-asset required><option value="">${tx("请选择设备", "Select an asset")}</option>${maintenanceAssetOptions(available)}</select></label>`}
        <label class="field"><span>${tx("点检日期", "Inspection date")} *</span><input name="inspectionDate" type="date" value="${maintenanceToday()}" max="${maintenanceToday()}" required></label>
      </div>
      <div class="inspection-questions" data-inspection-questions></div>
      ${inspectionFormFooter(tx("提交点检", "Submit inspection"))}
    </form>`, "wide-modal");
  renderInspectionQuestions(document.querySelector("[data-inspection-report-form]"), assetId);
}

function renderInspectionQuestions(form, assetId) {
  const template = findRecord("assets", assetId)?.inspectionTemplate;
  form.dataset.revision = template?.revision || "";
  form.querySelector('button[type="submit"]').disabled = !template?.items.length;
  form.querySelector("[data-inspection-questions]").innerHTML = template?.items.map((item, index) => `
    <fieldset class="inspection-question" data-inspection-question>
      <legend>${index + 1}. ${escapeHtml(item.question)}</legend>
      ${item.standard ? `<p class="maintenance-record-notes">${escapeHtml(item.standard)}</p>` : ""}
      ${inspectionPhotoDetails(item.referencePhotos)}
      <div class="inspection-status-options">
        <label class="inspection-normal"><input type="radio" name="status-${index}" value="normal" required> ${tx("正常", "Normal")}</label>
        <label class="inspection-abnormal"><input type="radio" name="status-${index}" value="abnormal"> ${tx("异常", "Abnormal")}</label>
      </div>
      <label class="field"><span>${tx("实际观察或读数", "Observation or reading")}</span><textarea data-inspection-answer maxlength="2000"></textarea></label>
      ${annotatedImageEditor(tx("现场照片（选填）", "Site photos (optional)"), [], 3)}
    </fieldset>`).join("") || "";
}

async function submitInspection(form) {
  const editingTemplate = form.matches("[data-inspection-template-form]");
  if (form.querySelector('[data-processing="true"]')) return showToast(tx("照片正在处理，请稍后保存。", "Images are still processing."), true);
  const assetId = form.elements.assetId?.value || form.dataset.assetId;
  const questions = [...form.querySelectorAll("[data-inspection-question]")];
  if (!assetId || !questions.length) return showToast(tx("请选择设备并填写至少一项。", "Select an asset and enter at least one check."), true);
  const items = questions.map((item, index) => {
    const images = readRepairImages(item);
    if (editingTemplate) return {
      question: item.querySelector("[data-inspection-question-text]").value.trim(),
      standard: item.querySelector("[data-inspection-standard]").value.trim(),
      referencePhotos: images.map(({ src, note }) => src.startsWith("/api/inspection-photos/") ? { id: src.split("/").at(-1), note } : { src, note })
    };
    return { status: form.elements[`status-${index}`].value, answer: item.querySelector("[data-inspection-answer]").value.trim(), photos: images };
  });
  const body = { revision: form.dataset.revision, items, ...(editingTemplate ? { name: form.elements.templateName.value } : { inspectionDate: form.elements.inspectionDate.value }) };
  const before = new Set(ui.data.inspections.map((row) => row.id));
  const path = `/api/assets/${encodeURIComponent(assetId)}/${editingTemplate ? "inspection-template" : "inspection-report"}`;
  if (!await mutate(path, { method: editingTemplate ? "PUT" : "POST", body }, editingTemplate ? tx("点检事项已保存。", "Template saved.") : tx("点检记录已保存。", "Inspection saved."))) return;
  closeAllModals();
  if (!editingTemplate) {
    const saved = ui.data.inspections.find((row) => row.assetId === assetId && !before.has(row.id));
    if (saved) {
      resetControls();
      ui.selected = { collection: "inspections", id: saved.id };
      renderCollection("inspections");
      focusMobileRecordDetail("inspections");
    }
  }
}

function openInspectionRecordEditor(id) {
  const row = findRecord("inspections", id);
  if (!row?.inspectionAnswers?.length || !canEditCollection("inspections")) return;
  openNestedModal(`<header><h3>${tx("修改点检记录", "Edit inspection")}</h3><button class="icon-btn" data-action="close-modal" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <form data-inspection-record-edit data-id="${escapeAttr(id)}">
    ${row.inspectionAnswers.map((item, index) => `<fieldset class="inspection-question"><legend>${escapeHtml(item.question)}</legend>
      <label class="field"><span>${tx("结果", "Result")}</span><select name="result-${index}"><option value="normal" ${item.status === "normal" ? "selected" : ""}>${tx("正常", "Normal")}</option><option value="abnormal" ${item.status === "abnormal" ? "selected" : ""}>${tx("异常", "Abnormal")}</option></select></label>
      <label class="field"><span>${tx("实际观察或读数", "Observation or reading")}</span><textarea maxlength="2000">${escapeHtml(item.answer)}</textarea></label></fieldset>`).join("")}
    <div class="form-footer"><button class="btn primary" type="submit">${tx("保存", "Save")}</button></div></form>`, "wide-modal");
}

function inspectionRecordDetail(row) {
  const asset = findRecord("assets", row.assetId);
  const abnormalCount = row.inspectionAnswers.filter((item) => item.status === "abnormal").length;
  return `<div class="inspection-detail">
    <div class="inspector-heading"><div><h3>${escapeHtml(row.template)}</h3><p>${escapeHtml(asset?.name || "")} · ${formatDate(row.inspectionDate)} · ${escapeHtml(row.inspector)}</p></div>
      <span class="pill ${abnormalCount ? "danger" : "success"}">${abnormalCount ? tx("有异常", "Abnormal") : tx("正常", "Normal")}</span></div>
    <div class="actions">
      ${!row.archivedAt && canEditCollection("inspections") ? `<button class="btn compact" data-action="edit-inspection-record" data-id="${escapeAttr(row.id)}">${tx("修改", "Edit")}</button>` : ""}
      ${canLifecycleCollection("inspections") ? `<button class="btn compact danger-quiet" data-action="${row.archivedAt ? "restore" : "delete-inspection-record"}" data-collection="inspections" data-id="${escapeAttr(row.id)}">${row.archivedAt ? tx("恢复", "Restore") : tx("删除", "Delete")}</button>` : ""}
    </div>
    ${abnormalCount ? `<button class="btn compact" type="button" data-action="inspection-abnormal-only" aria-pressed="false">${tx("仅看异常项", "Only abnormal checks")}</button>` : ""}
    <ol class="inspection-questions">${row.inspectionAnswers.map((item) => `<li class="inspection-question" data-inspection-result="${item.status}">
      <div class="inspection-item-heading"><strong>${escapeHtml(item.question)}</strong><span class="pill ${item.status === "abnormal" ? "danger" : "success"}">${item.status === "abnormal" ? tx("异常", "Abnormal") : tx("正常", "Normal")}</span></div>
      ${item.standard ? maintenanceInfoBlock(tx("判定标准", "Inspection standard"), item.standard) : ""}
      ${item.answer ? maintenanceInfoBlock(tx("实际观察或读数", "Observation or reading"), item.answer) : ""}
      ${item.referencePhotos.length ? `<div><small>${tx("参考图", "Reference photo")}</small>${inspectionPhotoDetails(item.referencePhotos)}</div>` : ""}
      ${item.photos.length ? `<div><small>${tx("现场照片", "Site photos")}</small>${inspectionPhotoDetails(item.photos)}</div>` : ""}
    </li>`).join("")}</ol>
  </div>`;
}

function annotatedImageEditor(label, images = [], limit = 8) {
  return `<section class="repair-image-editor image-upload-field" data-image-limit="${limit}"><div class="repair-image-editor-head"><strong>${label}</strong><small>${tx(`最多 ${limit} 张；每张可单独填写说明。`, `Up to ${limit} images, each with its own note.`)}</small></div><input type="file" accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif" multiple data-image-upload="repair" aria-label="${escapeAttr(label)}"><div data-repair-image-previews>${repairImagePreviews(images)}</div><small>${tx("沿用现有高清图片处理：原图最大 50MB，保存为 WebP；点击缩略图可放大。", "Uses the existing high-quality WebP processing; source up to 50 MB. Click a thumbnail to zoom.")}</small></section>`;
}

function showMaintenanceRecords(assetId = "", selectedId = "") {
  ui.maintenanceRecords = { assetId, selectedId };
  ui.mobileListPositions.delete("maintenanceRecords");
  ui.view = "maintenanceRecords";
  render();
  focusMobileRecordDetail("maintenanceRecords");
}

function maintenanceAssetOptions(assets, selectedId = "") {
  return assets.map((asset) => `<option value="${escapeAttr(asset.id)}" ${asset.id === selectedId ? "selected" : ""}>${escapeHtml(asset.assetTag)} · ${escapeHtml(asset.name)}</option>`).join("");
}

function renderMaintenanceRecords() {
  const root = document.querySelector("#view-root");
  const previousTable = root.querySelector('[data-collection="maintenanceRecords"] .table-wrap');
  const previousScroll = previousTable ? { top: previousTable.scrollTop, left: previousTable.scrollLeft } : null;
  const filters = ui.maintenanceRecords ||= {};
  const asset = filters.assetId ? findRecord("assets", filters.assetId) : null;
  const assets = ui.data.assets;
  const assetId = filters.assetId || filters.filterAsset;
  const allRecords = ui.data.workOrders.filter((row) => !row.archivedAt && isMaintenanceRecord(row) &&
    (!filters.assetId || row.assetId === filters.assetId));
  const records = allRecords.filter((row) =>
    (!assetId || row.assetId === assetId) && (!filters.from || row.completedDate >= filters.from) &&
    (!filters.to || row.completedDate <= filters.to) &&
    (!filters.query || `${maintenanceRecordTitle(row)} ${recordSearchText(ui.data, ui.data.config.collections, row)}`.toLowerCase().includes(filters.query.toLowerCase()))
  ).sort((a, b) => b.completedDate.localeCompare(a.completedDate) || String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const selected = records.find((row) => row.id === filters.selectedId);
  const title = tx("维护记录", "Maintenance records");
  const canAdd = canAddMaintenanceRecord() && (filters.assetId ? asset && !asset.archivedAt : activeRows("assets").length > 0);
  const search = `<label class="field search-field"><span>${tx("搜索全部字段", "Search all fields")}</span><div class="input-with-icon">${icon("search")}<input name="query" type="search" enterkeyhint="search" value="${escapeAttr(filters.query || "")}"></div></label>`;
  const tools = `<form class="table-tools assets-tools equipment-filter-tools${ui.openEquipmentFilters.has("maintenanceRecords") ? " filters-open" : ""}" data-maintenance-record-filters>
      ${renderEquipmentFilterSearch("maintenanceRecords", search, filters.filterAsset || filters.from || filters.to)}
      <div class="equipment-filter-fields" id="equipment-filter-fields">
      ${filters.assetId ? "" : `<label class="field"><span>${tx("设备", "Asset")}</span><select name="filterAsset"><option value="">${tx("全部设备", "All assets")}</option>${maintenanceAssetOptions(assets, filters.filterAsset)}</select></label>`}
      <label class="field"><span>${tx("开始日期", "Start date")}</span><input type="date" name="from" value="${escapeAttr(filters.from || "")}"></label>
      <label class="field"><span>${tx("结束日期", "End date")}</span><input type="date" name="to" value="${escapeAttr(filters.to || "")}"></label>
      <div class="actions"><button class="btn" type="submit">${tx("筛选", "Filter")}</button><button class="btn" type="button" data-action="clear-maintenance-record-filters">${tx("清除", "Clear")}</button></div>
      </div>
    </form>
    <div class="maintenance-mobile-list">
      ${records.map((row) => `<button class="maintenance-mobile-card" type="button" data-action="select-maintenance-record" data-id="${escapeAttr(row.id)}">
        <strong>${escapeHtml(maintenanceRecordTitle(row))}</strong>
        <span>${formatDate(row.completedDate)}${asset ? "" : ` · ${escapeHtml(findRecord("assets", row.assetId)?.name || "")}`}</span>
        ${icon("chevron-right")}
      </button>`).join("") || `<div class="panel empty-state">${tx("没有符合条件的维护记录", "No matching maintenance records")}</div>`}
    </div>`;
  const table = `<table>
    <thead><tr><th>${tx("实际维护日期", "Maintenance date")}</th>${asset ? "" : `<th>${tx("设备", "Asset")}</th>`}<th>${tx("维护事项", "Maintenance task")}</th><th>${tx("维护人员", "Technician")}</th><th>${tx("编号", "Number")}</th></tr></thead>
    <tbody>${records.map((row) => `
      <tr class="${row.id === selected?.id ? "selected" : ""}" tabindex="0" aria-selected="${row.id === selected?.id}" data-action="select-maintenance-record" data-id="${escapeAttr(row.id)}">
        <td>${formatDate(row.completedDate)}</td>
        ${asset ? "" : `<td>${formatField({ type: "relation", collection: "assets" }, row.assetId)}</td>`}
        <td>${escapeHtml(maintenanceRecordTitle(row))}</td><td>${escapeHtml(row.technician)}</td><td>${escapeHtml(row.number)}</td>
      </tr>`).join("") || `<tr><td colspan="${asset ? 4 : 5}"><div class="empty-state"><strong>${tx("没有符合条件的维护记录", "No matching maintenance records")}</strong></div></td></tr>`}</tbody>
    </table>`;
  const detail = selected ? mobileRecordBackButton() + maintenanceRecordDetail(selected) :
    `<div class="inspector-empty">${icon("work")}<h3>${tx("维护记录详情", "Maintenance details")}</h3><p>${tx("选择左侧记录，查看维护内容、图片与说明。", "Select a maintenance record to view the work and photos.")}</p></div>`;
  root.innerHTML = `
    <div class="mobile-record-page maintenance-record-page${selected ? " has-selected-record" : ""}">
    <section class="topbar collection-topbar equipment-page-topbar${asset ? " is-device-specific" : ""}"><div><h2>${title}</h2><p>${asset ? escapeHtml(`${asset.assetTag} · ${asset.name}`) : tx("查看设备的计划维护与临时维护。", "Review scheduled and ad hoc equipment maintenance.")}</p></div>
      <div class="toolbar">
        ${asset ? `<button class="btn" data-action="open-record" data-collection="assets" data-id="${escapeAttr(asset.id)}">${tx("返回设备", "Back to asset")}</button>` : ""}
        ${hasPermission(ui.data.session, "export:workOrders") ? `<button class="btn" data-action="export-maintenance">${tx("导出 Excel", "Export Excel")}</button>` : ""}
        ${hasPermission(ui.data.session, "backfill:maintenanceRecords") ? `<button class="btn" data-action="open-maintenance-backfill">${tx("补档维护记录", "Backfill maintenance records")}</button>` : ""}
        ${canAdd ? `<button class="btn primary" data-action="new-maintenance-record">${icon("plus")} ${tx("添加维护记录", "Add maintenance record")}</button>` : ""}
      </div>
    </section>
    <section class="record-summary"><span><b>${allRecords.length}</b> ${tx("条维护记录", "maintenance records")}</span><span><b>${records.length}</b> ${tx("条显示", "shown")}</span></section>
    ${recordWorkbench({ key: "maintenanceRecords", tools, table, detail, detailClass: "repair-inspector" })}
    </div>`;
  updateInventoryTableHeight();
  if (previousScroll) {
    const tableWrap = root.querySelector(".table-wrap");
    tableWrap.scrollTop = previousScroll.top;
    tableWrap.scrollLeft = previousScroll.left;
  }
}

function openMaintenanceExport() {
  if (!hasPermission(ui.data.session, "export:workOrders")) return;
  const filters = ui.maintenanceRecords || {};
  openModal(`<header><h3>${tx("导出维护记录", "Export maintenance records")}</h3><button class="icon-btn" data-action="close-modal" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <form data-maintenance-export><div class="form-grid">
    <label class="field"><span>${tx("开始日期", "Start date")}</span><input type="date" name="from" value="${escapeAttr(filters.from || "")}"></label>
    <label class="field"><span>${tx("结束日期", "End date")}</span><input type="date" name="to" value="${escapeAttr(filters.to || "")}"></label>
    <fieldset class="wide"><legend>${tx("设备（不勾选时导出全部）", "Assets (none selected means all)")}</legend>
    ${ui.data.assets.map(asset => `<label class="backfill-export-asset"><input type="checkbox" name="assets" value="${escapeAttr(asset.id)}" ${asset.id === (filters.assetId || filters.filterAsset) ? "checked" : ""}> ${escapeHtml(`${asset.assetTag} · ${asset.name}`)}</label>`).join("")}
    </fieldset></div><div class="form-footer"><button class="btn primary" type="submit">${tx("导出 Excel", "Export Excel")}</button></div></form>`, "wide-modal");
}

function exportMaintenanceTable(form) {
  if (!hasPermission(ui.data.session, "export:workOrders")) return;
  const data = new FormData(form);
  const from = data.get("from"), to = data.get("to");
  if (from && to && from > to) return showToast(tx("开始日期不能晚于结束日期。", "Start date must not follow end date."), true);
  const ids = new Set(data.getAll("assets"));
  const rows = ui.data.workOrders.filter(row => !row.archivedAt && isMaintenanceRecord(row) &&
    (!from || row.completedDate >= from) && (!to || row.completedDate <= to) && (!ids.size || ids.has(row.assetId)))
    .sort((left, right) => right.completedDate.localeCompare(left.completedDate));
  if (!rows.length) return showToast(tx("没有符合条件的维护记录。", "No matching maintenance records."), true);
  const headings = ["实际维护日期", "设备编号", "设备名称", "维护事项", "维护人员", "实际维护内容", "记录来源", "记录编号"];
  const values = rows.map(row => {
    const asset = findRecord("assets", row.assetId);
    return [row.completedDate, asset?.assetTag, asset?.name, row.title, row.technician, row.resolution, row.historicalBackfill ? "补录" : "正常录入", row.number];
  });
  const table = [headings, ...values].map(row => `<Row>${row.map(value => `<Cell><Data ss:Type="String">${escapeHtml(String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, ""))}</Data></Cell>`).join("")}</Row>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="维护记录"><Table>${table}</Table></Worksheet></Workbook>`;
  const url = URL.createObjectURL(new Blob([xml], { type: "application/xml;charset=utf-8" }));
  const link = Object.assign(document.createElement("a"), { href: url, download: `维护记录-${maintenanceToday()}.xml` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  closeAllModals();
}

function maintenanceRecordTitle(row) {
  return row.adHocMaintenance ? tx("临时维护", "Ad hoc maintenance") : row.title;
}

function maintenanceRecordDetail(row) {
  const asset = findRecord("assets", row.assetId);
  return `
    <div class="maintenance-detail-head"><div><span class="eyebrow">${escapeHtml(asset?.name || "")} · ${escapeHtml(row.number)}</span><h4>${escapeHtml(maintenanceRecordTitle(row))}</h4></div>
      <div class="actions">
        ${hasPermission(ui.data.session, "edit:maintenanceRecords") ? `<button class="btn compact" data-action="edit-maintenance-record" data-id="${escapeAttr(row.id)}" type="button">${icon("edit")} ${tx("修改", "Edit")}</button>` : ""}
        ${hasPermission(ui.data.session, "delete:maintenanceRecords") ? `<button class="btn compact danger-quiet" data-action="delete-maintenance-record" data-id="${escapeAttr(row.id)}" type="button">${tx("删除", "Delete")}</button>` : ""}
      </div>
    </div>
    <div class="maintenance-detail-grid">
      ${maintenanceInfoBlock(tx("实际维护日期", "Maintenance date"), formatDate(row.completedDate))}
      ${maintenanceInfoBlock(tx("维护人员", "Technician"), row.technician)}
      ${row.preventiveScheduleId ? maintenanceInfoBlock(tx("原计划日期", "Original due date"), formatDate(row.dueDate)) : ""}
      ${row.maintenancePlanVersion ? maintenanceInfoBlock(tx("方案版本", "Plan version"), formatDateTime(row.maintenancePlanVersion)) : ""}
    </div>
    <section class="maintenance-detail-section"><h5>${tx("实际维护内容", "Work performed")}</h5><p class="maintenance-record-notes">${escapeHtml(row.resolution)}</p></section>
    ${row.images?.length ? `<section class="maintenance-detail-section"><h5>${tx("现场图片", "Maintenance photos")}</h5>${formatField({ type: "repairImages" }, row.images)}</section>` : ""}`;
}

function maintenanceTaskOptions(assetId) {
  const options = activeRows("preventiveSchedules").filter((plan) => plan.assetId === assetId && plan.status === "Active").map((plan) => {
    const open = activeRows("workOrders").find((work) => work.preventiveScheduleId === plan.id && !["Completed", "Cancelled"].includes(work.status));
    const dueDate = open?.dueDate || plan.nextDueDate;
    if (!dueDate) return "";
    return `<option value="${escapeAttr(plan.id)}" data-due-date="${escapeAttr(dueDate)}" data-last-due-date="${escapeAttr(plan.lastDueDate || "")}" data-plan-version="${escapeAttr(plan.planVersion || plan.updatedAt || plan.createdAt)}">${escapeHtml(plan.name)} · ${formatDate(dueDate)}</option>`;
  });
  return `<option value="">${tx("临时维护（不关联计划）", "Ad hoc maintenance (no plan)")}</option>${options.join("")}`;
}

function canAddMaintenanceRecord() {
  return hasPermission(ui.data.session, "create:maintenanceRecords") || hasPermission(ui.data.session, "backfill:maintenanceRecords");
}

function showBackfillToast(message, error = false) {
  showToast(message, error);
  document.querySelector(".toast")?.classList.add("backfill-toast");
}

function openMaintenanceBackfill() {
  if (!hasPermission(ui.data.session, "backfill:maintenanceRecords")) return;
  openModal(`<header><div><h3>${tx("补档维护记录", "Backfill maintenance records")}</h3><p>${tx("仅补记实际发生的维护；不会改变当前计划日期。", "Record work actually performed. Current plan dates stay unchanged.")}</p></div><button class="icon-btn" data-action="close-modal" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <form data-maintenance-backfill-form data-month="${maintenanceToday().slice(0,7)}"><div class="backfill-layout"><div class="backfill-fields">
    <label class="field"><span>${tx("设备", "Asset")} *</span><select name="assetId" data-backfill-asset required><option value="">${tx("请选择设备", "Select an asset")}</option>${maintenanceAssetOptions(activeRows("assets"))}</select></label>
    <div class="backfill-plan-row"><label class="field"><span>${tx("维护事项", "Maintenance item")} *</span><select name="scheduleId" data-backfill-plan required><option value="">${tx("请先选择设备", "Select an asset first")}</option></select></label><div class="field"><span>${tx("维护周期", "Interval")}</span><output class="backfill-cycle" data-backfill-cycle>—</output></div></div>
    <label class="field"><span>${tx("实际维护日期", "Maintenance date")} *</span><input type="date" name="completedDate" data-backfill-date required max="${maintenanceToday()}" value="${maintenanceToday()}"></label>
    <label class="field"><span>${tx("维护人员", "Technician")}</span><input name="technician" maxlength="100"></label>
    </div><div data-backfill-calendar></div></div><div class="form-grid">
    <label class="field wide"><span>${tx("实际维护内容", "Work performed")} *</span><textarea name="resolution" required maxlength="3000"></textarea></label>
    </div>
    ${annotatedImageEditor(tx("现场图片", "Photos"), [])}
    <div class="form-footer"><div class="actions"><button type="submit" class="btn primary" value="save">${tx("保存", "Save")}</button><button type="submit" class="btn" value="previous" data-backfill-continue>${tx("保存并继续上一个周期", "Save and previous cycle")}</button><button type="button" class="btn" data-action="close-modal">${tx("关闭", "Close")}</button></div></div></form>`, "wide-modal repair-editor-modal");
  renderBackfillCalendar(document.querySelector("[data-maintenance-backfill-form]"));
}

function shiftBackfillDate(date, schedule, direction) {
  const count = Number(schedule.intervalCount) || Number(schedule.intervalDays) || 1;
  const unit = schedule.intervalUnit || "day";
  const value = new Date(`${date}T12:00:00Z`);
  if (["day", "week"].includes(unit)) value.setUTCDate(value.getUTCDate() + direction * count * (unit === "week" ? 7 : 1));
  else {
    const day = value.getUTCDate(); value.setUTCDate(1);
    value.setUTCMonth(value.getUTCMonth() + direction * count * ({month:1,quarter:3,year:12}[unit] || 1));
    value.setUTCDate(Math.min(day, new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth()+1, 0)).getUTCDate()));
  }
  return value.toISOString().slice(0,10);
}

function renderBackfillCalendar(form) {
  const root = form.querySelector("[data-backfill-calendar]");
  const schedule = findRecord("preventiveSchedules", form.elements.scheduleId.value);
  const cycle = form.querySelector("[data-backfill-cycle]");
  cycle.textContent = !schedule ? "—" : schedule.planMode === "date"
    ? tx("指定日期", "Specific date")
    : schedule.intervalCount && schedule.intervalUnit
      ? `${schedule.intervalCount} ${cycleUnitLabel(schedule.intervalUnit)}`
      : schedule.intervalDays ? `${schedule.intervalDays} ${cycleUnitLabel("day")}` : "—";
  const button = form.querySelector("[data-backfill-continue]");
  button.textContent = schedule?.planMode === "date" ? tx("保存并指定下一个日期", "Save and choose another date") : tx("保存并继续上一个周期", "Save and previous cycle");
  button.disabled = !schedule || Boolean(form.dataset.saving);
  const month = form.dataset.month;
  const [year, mon] = month.split("-").map(Number);
  const leading = (new Date(Date.UTC(year,mon-1,1)).getUTCDay()+6)%7;
  const days = new Date(Date.UTC(year,mon,0)).getUTCDate();
  const rows = activeRows("workOrders").filter(row => isMaintenanceRecord(row) && row.assetId === form.elements.assetId.value && row.preventiveScheduleId === schedule?.id);
  const selected = form.elements.completedDate.value;
  const currentYear = Number(maintenanceToday().slice(0, 4));
  const firstYear = Math.min(year, currentYear - 100);
  const lastYear = Math.max(year, currentYear);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, index) => lastYear - index);
  const months = Array.from({ length: 12 }, (_, index) => index + 1);
  const monthNames = new Intl.DateTimeFormat(ui.language === "en" ? "en" : "zh-CN", { month: "short", timeZone: "UTC" });
  root.innerHTML = `<section class="panel backfill-mini-calendar"><div class="actions"><button type="button" class="icon-btn" data-action="backfill-month" data-value="-1" aria-label="${tx("上个月", "Previous month")}">${icon("chevron-left")}</button><div class="backfill-period">
    <select data-backfill-period data-backfill-year aria-label="${tx("年份", "Year")}">${years.map(value => `<option value="${String(value).padStart(4, "0")}" ${value === year ? "selected" : ""}>${value}</option>`).join("")}</select>
    <select data-backfill-period data-backfill-month aria-label="${tx("月份", "Month")}">${months.map(value => `<option value="${String(value).padStart(2, "0")}" ${value === mon ? "selected" : ""}>${monthNames.format(new Date(Date.UTC(2024, value - 1, 1)))}</option>`).join("")}</select>
    </div><button type="button" class="icon-btn" data-action="backfill-month" data-value="1" aria-label="${tx("下个月", "Next month")}">${icon("chevron-right")}</button></div><div class="backfill-mini-grid">${["一","二","三","四","五","六","日"].map(day=>`<span>${day}</span>`).join("")}${"<span></span>".repeat(leading)}${Array.from({length:days},(_,i)=>{
    const date = `${month}-${String(i+1).padStart(2,"0")}`;
    const daily=rows.filter(row=>row.completedDate===date);
    const tooltip = daily.length ? `<span class="backfill-tooltip"><span class="backfill-tooltip-text">${daily.map(row => `${tx("维护人员", "Technician")} · ${escapeHtml(row.technician || "—")}<br>${tx("实际维护内容", "Work performed")} · ${escapeHtml(row.resolution)}`).join("<br>")}</span></span>` : "";
    return `<button type="button" data-action="backfill-date" data-date="${date}" class="${daily.length ? "has-maintenance" : ""}" aria-pressed="${date === selected}" ${date > maintenanceToday() ? "disabled" : ""}><span class="${date === maintenanceToday() ? "is-today" : ""}">${i + 1}</span>${tooltip}</button>`;
  }).join("")}</div></section>`;
}

async function submitMaintenanceBackfill(form, submitter) {
  if (form.dataset.saving) return;
  const schedule = findRecord("preventiveSchedules", form.elements.scheduleId.value);
  if (!schedule) return;
  const payload = Object.fromEntries(new FormData(form));
  payload.images = readRepairImages(form);
  const signature = JSON.stringify(payload);
  if (signature !== form.dataset.requestSignature) { form.dataset.requestId = crypto.randomUUID(); form.dataset.requestSignature = signature; }
  payload.requestId = form.dataset.requestId;
  form.dataset.saving = "true";
  const fields = [...form.querySelectorAll("input, select, textarea")];
  fields.forEach(field => { field.disabled = true; });
  const buttons = [...form.querySelectorAll('button[type="submit"]')];
  buttons.forEach(button=>{button.dataset.label=button.textContent;button.disabled=true;button.textContent=tx("正在保存…", "Saving…");});
  try {
    const response = await fetch("/api/maintenance-records/backfill", {method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(payload)});
    const data = await response.json();
    if (!response.ok) throw new Error((data.errors || [tx("保存失败", "Save failed")]).join(" "));
    ui.data = data; render();
    showBackfillToast(tx("维护记录补录成功。", "Historical maintenance saved."));
    if (form.isConnected) {
      if (submitter?.value === "previous") {
        if (schedule.planMode === "date") form.elements.completedDate.value = "";
        else form.elements.completedDate.value = shiftBackfillDate(payload.completedDate, schedule, -1);
        if (form.elements.completedDate.value) form.dataset.month = form.elements.completedDate.value.slice(0,7);
        // Photos describe a specific occurrence and must be selected anew.
        renderRepairImagePreviews(form, []);
        const upload = form.querySelector('[data-image-upload="repair"]');
        if (upload) upload.value = "";
        form.elements.completedDate.focus();
      }
    }
  } catch(error) { showBackfillToast(error.message, true); }
  finally {
    delete form.dataset.saving;
    fields.forEach(field => { field.disabled = false; });
    buttons.forEach(button=>{button.disabled=false;button.textContent=button.dataset.label;});
    if (form.isConnected) renderBackfillCalendar(form);
  }
}

function openMaintenanceWorkEditor(scheduleId, dueDate, assetId = "", record = null) {
  const schedule = findRecord("preventiveSchedules", scheduleId);
  const asset = findRecord("assets", schedule?.assetId || assetId);
  const availableAssets = activeRows("assets");
  if (!record && (!canAddMaintenanceRecord() || (scheduleId && (!schedule || !asset || !dueDate)) ||
      (assetId && !asset) || asset?.archivedAt || !availableAssets.length)) return;
  const canCreateToday = hasPermission(ui.data.session, "create:maintenanceRecords");
  const canBackfill = hasPermission(ui.data.session, "backfill:maintenanceRecords");
  const today = maintenanceToday();
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  const planVersion = schedule ? schedule.planVersion || schedule.updatedAt || schedule.createdAt : "";
  const showEditor = schedule ? openNestedModal : openModal;
  showEditor(`
    <header><div><span class="eyebrow">${escapeHtml(asset?.name || "")}</span><h3>${record ? tx("修改维护记录", "Edit maintenance record") : tx("添加维护记录", "Add maintenance record")}${schedule ? ` · ${escapeHtml(schedule.name)}` : ""}</h3>
    ${schedule ? `<p>${tx("原计划日期", "Original due date")} ${formatDate(dueDate)} · ${tx("方案版本", "Plan version")} ${escapeHtml(formatDateTime(planVersion))}</p>` : ""}</div>
    <button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <form data-maintenance-work-form data-record-id="${escapeAttr(record?.id || "")}" data-id="${escapeAttr(scheduleId)}" data-asset-id="${escapeAttr(asset?.id || "")}" data-due-date="${escapeAttr(dueDate)}" data-last-due-date="${escapeAttr(schedule?.lastDueDate || "")}" data-plan-version="${escapeAttr(planVersion)}">
      <div class="form-grid">
        ${!asset ? `<label class="field"><span>${tx("设备", "Asset")} *</span><select name="assetId" data-maintenance-record-asset required><option value="">${tx("请选择设备", "Select an asset")}</option>${maintenanceAssetOptions(availableAssets)}</select></label>` : ""}
        ${!record && !schedule ? `<label class="field"><span>${tx("关联待办任务", "Link a pending task")}</span><select name="planId" ${asset ? "" : "disabled"}>${maintenanceTaskOptions(asset?.id)}</select><small>${tx("选中任务后保存会结清该任务。", "Saving with a linked task completes it.")}</small></label>` : ""}
        <label class="field"><span>${tx("实际维护日期", "Maintenance date")} *</span><input name="completedDate" type="date" value="${escapeAttr(record?.completedDate || (canCreateToday ? today : ""))}" ${record ? "readonly" : `max="${canCreateToday ? today : yesterday}" ${canBackfill ? "" : `min="${today}"`}`} required></label>
        <label class="field"><span>${tx("维护人员（选填）", "Technician (optional)")}</span><input name="technician" value="${escapeAttr(record?.technician || "")}" maxlength="100" placeholder="${tx("留空使用当前账号姓名", "Defaults to your account name")}"></label>
        <label class="field wide"><span>${tx("实际维护内容", "Work performed")} *</span><textarea name="resolution" required maxlength="3000" placeholder="${tx("至少填写一项，可顺手记下发现的问题", "Describe at least one action and any issues found")}">${escapeHtml(record?.resolution || "")}</textarea></label>
      </div>
      ${annotatedImageEditor(tx("现场图片", "Maintenance photos"), record?.images || [])}
      <div class="form-footer"><div class="actions"><button class="btn" data-action="close-modal" type="button">${tx("取消", "Cancel")}</button><button class="btn primary" type="submit">${icon("save")} ${tx("保存维护记录", "Save maintenance record")}</button></div></div>
    </form>`, "wide-modal repair-editor-modal");
}

async function submitMaintenanceWork(form) {
  if (form.querySelector('[data-image-upload="repair"]')?.dataset.processing === "true") return showToast(tx("图片仍在处理中，请稍后保存。", "Images are still processing."), true);
  const task = form.elements.planId?.selectedOptions[0];
  const id = form.dataset.id || task?.value;
  const { dueDate, lastDueDate, planVersion } = form.dataset.id ? form.dataset : task?.dataset || {};
  const assetId = form.dataset.assetId || form.elements.assetId?.value;
  const deviceView = ui.view === "maintenanceRecords" ? ui.maintenanceRecords?.assetId : "";
  const existingIds = new Set(ui.data.workOrders.map((row) => row.id));
  const body = { assetId, dueDate, lastDueDate, planVersion, completedDate: form.elements.completedDate.value,
    technician: form.elements.technician.value.trim(), resolution: form.elements.resolution.value.trim(), images: readRepairImages(form) };
  if (!body.resolution) return showToast(tx("请填写至少一项维护内容。", "Describe at least one action."), true);
  if (form.dataset.recordId) {
    const { technician, resolution, images } = body;
    if (await mutate(`/api/maintenance-records/${encodeURIComponent(form.dataset.recordId)}`, { method: "PATCH", body: { technician, resolution, images } }, tx("维护记录已修改。", "Maintenance record updated."))) closeModal();
    return;
  }
  const endpoint = id ? `/api/preventiveSchedules/${encodeURIComponent(id)}/record-work` : "/api/maintenance-records";
  if (!await mutate(endpoint, { body }, tx("维护记录已保存。", "Maintenance record saved."))) return;
  const work = ui.data.workOrders.findLast((item) => item.assetId === assetId && item.status === "Completed" &&
    item.completedDate === body.completedDate && (id ? item.preventiveScheduleId === id && item.dueDate === dueDate &&
      item.maintenancePlanVersion === planVersion : item.adHocMaintenance && !existingIds.has(item.id)));
  closeAllModals();
  showMaintenanceRecords(deviceView || "", work?.id || "");
}

function openDateMaintenanceItems(date, selectedScheduleId = "", detailOnly = false) {
  const events = maintenanceCalendarEvents().filter((event) => event.start === date);
  const items = events.map((event) => {
    const schedule = findRecord("preventiveSchedules", event.extendedProps.scheduleId);
    const asset = schedule ? findRecord("assets", schedule.assetId) : null;
    return schedule && asset ? { event, schedule, asset } : null;
  }).filter(Boolean);
  if (!items.length) return showToast(tx("该日期没有维护计划。", "No maintenance plans on this date."), true);
  const selected = items.find((item) => item.schedule.id === selectedScheduleId) || items[0];
  if (detailOnly) {
    openModal(`
      <header><div><span class="eyebrow">${tx("任务详情", "Task details")}</span><h3>${formatDate(date)}</h3></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
      <section class="maintenance-item-detail">${maintenanceDetailMarkup(selected.asset, selected.schedule, { dueDate: selected.event.extendedProps.originalDueDate })}</section>
    `, "wide-modal maintenance-items-modal");
    return;
  }
  openModal(`
    <header><div><span class="eyebrow">${tx("日期维护计划", "Maintenance plans by date")}</span><h3>${formatDate(date)}</h3><p>${tx(`共 ${items.length} 个维护计划`, `${items.length} maintenance plan${items.length === 1 ? "" : "s"}`)}</p></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></header>
    <div class="maintenance-workspace date-maintenance-workspace" data-maintenance-date="${escapeAttr(date)}">
      <aside class="maintenance-item-nav">
        <div class="maintenance-item-nav-head"><strong>${tx("当日计划", "Plans on this date")}</strong><span>${items.length}</span></div>
        <div class="maintenance-item-list">
          ${items.map((item) => dateMaintenanceItemButton(item, item.schedule.id === selected.schedule.id)).join("")}
        </div>
      </aside>
      <section class="maintenance-item-detail" data-maintenance-detail>${maintenanceDetailMarkup(selected.asset, selected.schedule, { dueDate: selected.event.extendedProps.originalDueDate || selected.event.start })}</section>
    </div>
  `, "wide-modal maintenance-items-modal date-maintenance-modal");
}

function dateMaintenanceItemButton(item, active = false) {
  const overdueDays = item.event.extendedProps.overdueDays || 0;
  const dueDate = item.event.extendedProps.originalDueDate || item.event.start;
  const state = overdueDays ? tx(`逾期 ${overdueDays} 天`, `${overdueDays} days overdue`) : item.event.extendedProps.collection === "workOrders" ? tx("已有任务", "Task created") : tx("计划待生成", "Pending generation");
  return `<button class="maintenance-item-button ${active ? "active" : ""}" data-action="select-maintenance-item" data-asset-id="${escapeAttr(item.asset.id)}" data-id="${escapeAttr(item.schedule.id)}" data-due-date="${escapeAttr(dueDate)}" type="button"><span><b>${escapeHtml(item.schedule.name)}</b><small>${escapeHtml(item.asset.name)} · ${escapeHtml(state)}</small></span><span class="pill ${overdueDays ? "danger" : statusTone(item.schedule.status)}">${formatDate(dueDate)}</span></button>`;
}

function maintenanceItemButton(assetId, schedule, active = false) {
  return `<button class="maintenance-item-button ${active ? "active" : ""}" data-action="select-maintenance-item" data-asset-id="${escapeAttr(assetId)}" data-id="${escapeAttr(schedule.id)}" type="button"><span><b>${escapeHtml(schedule.name)}</b><small>${escapeHtml(localizeValue(schedule.triggerType))} · ${formatDate(schedule.nextDueDate)}</small></span><span class="pill ${statusTone(schedule.status)}">${escapeHtml(localizeValue(schedule.status))}</span></button>`;
}

function selectMaintenanceItem(assetId, scheduleId, dueDate = "") {
  const modal = document.querySelector(".maintenance-items-modal");
  const asset = findRecord("assets", assetId);
  const schedule = findRecord("preventiveSchedules", scheduleId);
  if (!modal || !asset || !schedule) return;
  modal.querySelectorAll(".maintenance-item-button").forEach((button) => button.classList.toggle("active", button.dataset.id === scheduleId));
  modal.querySelector("[data-maintenance-detail]").innerHTML = maintenanceDetailMarkup(asset, schedule, { dueDate });
  showMobileWorkspaceDetail(modal);
}

function maintenanceDetailMarkup(asset, schedule, context = {}) {
  if (!schedule) return `<div class="maintenance-detail-empty">${icon("calendar")}<h4>还没有维护事项</h4><p>点击右上角“添加”，创建这个设备的第一个维护项目。</p></div>`;
  const steps = Array.isArray(schedule.steps) && schedule.steps.length
    ? schedule.steps
    : String(schedule.procedure || "").split(/[，,；;。]/).map((text) => ({ text: text.trim(), images: [] })).filter((step) => step.text);
  const cycleLabel = schedule.planMode === "date" ? tx("指定日期", "Specific date") : schedule.intervalCount && schedule.intervalUnit ? `${schedule.intervalCount} ${cycleUnitLabel(schedule.intervalUnit)}` : schedule.triggerType;
  const recordButton = context.dueDate && canAddMaintenanceRecord() ? `<button class="btn primary compact" data-action="record-maintenance-work" data-id="${escapeAttr(schedule.id)}" data-due-date="${escapeAttr(context.dueDate)}" type="button">${icon("plus")} ${tx("添加维护记录", "Add maintenance record")}</button>` : "";
  return `
    <div class="maintenance-detail-head"><div><span class="eyebrow">${escapeHtml(asset.name)}</span><h4>${escapeHtml(schedule.name)}</h4></div><div class="actions">${recordButton}${canEditCollection("preventiveSchedules") ? `<button class="btn compact" data-action="edit-maintenance-item" data-asset-id="${escapeAttr(asset.id)}" data-id="${escapeAttr(schedule.id)}" type="button">${icon("edit")} ${tx("编辑", "Edit")}</button>` : ""}${canLifecycleCollection("preventiveSchedules") ? `<button class="btn compact danger-quiet" data-action="archive" data-collection="preventiveSchedules" data-id="${escapeAttr(schedule.id)}" type="button">${tx("删除", "Delete")}</button>` : ""}<span class="pill ${statusTone(schedule.status)}">${escapeHtml(localizeValue(schedule.status))}</span></div></div>
    <div class="maintenance-facts"><div><span>${tx("维护周期", "Interval")}</span><b>${escapeHtml(cycleLabel)}</b></div><div><span>${context.dueDate ? tx("计划日期", "Planned date") : tx("下次日期", "Next due")}</span><b>${formatDate(context.dueDate || schedule.nextDueDate)}</b></div><div><span>${tx("建议人数", "Recommended people")}</span><b>${schedule.recommendedPeople || tx("未设置", "Not set")}</b></div><div><span>${tx("预计耗时", "Estimated time")}</span><b>${schedule.estimatedMinutes ? `${schedule.estimatedMinutes} ${tx("分钟", "minutes")}` : tx("未设置", "Not set")}</b></div></div>
    <section class="maintenance-detail-section"><h5>${tx("操作步骤", "Procedure steps")}</h5><ol class="maintenance-steps">${steps.map((step) => `<li><span class="maintenance-step-copy">${escapeHtml(step.text)}</span>${maintenanceStepThumbnails((step.images || []).map((src) => ({ src, caption: step.text })))}</li>`).join("") || `<li class="muted-step">${tx("尚未填写操作步骤", "No procedure steps recorded")}</li>`}</ol></section>
    <div class="maintenance-detail-grid">
      ${maintenanceInfoBlock(tx("所需工具", "Required tools"), schedule.tools || tx("未配置", "Not configured"))}
      ${maintenanceInfoBlock(tx("消耗品与备用件", "Consumables and spares"), schedule.consumables || tx("未配置", "Not configured"))}
      ${maintenanceInfoBlock(tx("安全注意事项", "Safety notes"), schedule.safetyNotes || tx("未配置", "Not configured"))}
      ${maintenanceInfoBlock(tx("完成标准", "Acceptance criteria"), schedule.acceptanceCriteria || tx("未配置", "Not configured"))}
    </div>
    <section class="maintenance-detail-section"><h5>${tx("视频资料", "Video reference")}</h5>${schedule.videoUrl ? `<div class="maintenance-video-card"><div>${icon("play")}<span><b>${tx("维护视频参考", "Maintenance video")}</b><small>${escapeHtml(videoSource(schedule.videoUrl))} · ${tx("外部链接", "External link")}</small></span></div><a class="btn compact" href="${escapeAttr(schedule.videoUrl)}" target="_blank" rel="noopener noreferrer">${tx("打开视频网站", "Open video site")}</a></div>` : `<p class="maintenance-muted">${tx("暂未添加视频链接。", "No video link added.")}</p>`}</section>
  `;
}

function cycleUnitLabel(unit) {
  const labels = ui.language === "en" ? { day: "day(s)", week: "week(s)", month: "month(s)", quarter: "quarter(s)", year: "year(s)" } : { day: "日", week: "周", month: "月", quarter: "季度", year: "年" };
  return labels[unit] || unit;
}

function videoSource(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return "外部网站"; }
}

function maintenanceStepThumbnails(images) {
  if (!images.length) return "";
  return `<div class="maintenance-step-thumbnails">${images.map((image) => `<button data-maintenance-image-card data-action="view-maintenance-image" data-src="${escapeAttr(image.src)}" data-caption="${escapeAttr(image.caption)}" type="button"><img data-maintenance-image src="${escapeAttr(image.src)}" alt=""><span class="maintenance-image-fallback">${tx("找不到这张图片", "Image unavailable")}</span><span>${escapeHtml(image.caption)}</span></button>`).join("")}</div>`;
}

function openMaintenanceImage(src, caption = "参考图片") {
  imageViewerState = { scale: 1, x: 0, y: 0, pointers: new Map(), pinchDistance: 0, dragStart: null };
  openNestedModal(`<header><div><span class="eyebrow">${tx("图片查看", "Image viewer")}</span><h3>${escapeHtml(caption)}</h3></div><div class="image-viewer-actions"><button class="btn compact" data-action="image-zoom-out" type="button" aria-label="${tx("缩小", "Zoom out")}">−</button><button class="btn compact image-zoom-value" data-action="image-zoom-reset" type="button">100%</button><button class="btn compact" data-action="image-zoom-in" type="button" aria-label="${tx("放大", "Zoom in")}">＋</button><button class="icon-btn" data-action="close-modal" type="button" aria-label="${tx("关闭", "Close")}">${icon("close")}</button></div></header><div class="maintenance-image-viewer" data-image-viewer-stage><img data-image-viewer-image src="${escapeAttr(src)}" alt="${escapeAttr(caption)}" draggable="false"></div>`, "wide-modal maintenance-image-modal");
  applyImageViewerTransform();
}

function setImageViewerZoom(value) {
  if (!imageViewerState) return;
  imageViewerState.scale = Math.min(6, Math.max(.5, Math.round(value * 100) / 100));
  if (imageViewerState.scale <= 1) imageViewerState.x = imageViewerState.y = 0;
  applyImageViewerTransform();
}

function resetImageViewer() {
  if (!imageViewerState) return;
  Object.assign(imageViewerState, { scale: 1, x: 0, y: 0, pinchDistance: 0, dragStart: null });
  applyImageViewerTransform();
}

function applyImageViewerTransform() {
  const image = document.querySelector("[data-image-viewer-image]");
  const label = document.querySelector(".image-zoom-value");
  if (!image || !imageViewerState) return;
  image.style.transform = `translate(${imageViewerState.x}px, ${imageViewerState.y}px) scale(${imageViewerState.scale})`;
  if (label) label.textContent = `${Math.round(imageViewerState.scale * 100)}%`;
}

function beginImageViewerPan(event) {
  if (!event.target.closest("[data-image-viewer-stage]") || !imageViewerState) return;
  event.preventDefault();
  event.target.setPointerCapture?.(event.pointerId);
  imageViewerState.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (imageViewerState.pointers.size === 1) imageViewerState.dragStart = { x: event.clientX - imageViewerState.x, y: event.clientY - imageViewerState.y };
  if (imageViewerState.pointers.size === 2) imageViewerState.pinchDistance = imageViewerPointerDistance();
}

function moveImageViewerPan(event) {
  if (!imageViewerState?.pointers.has(event.pointerId)) return;
  imageViewerState.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (imageViewerState.pointers.size === 2) {
    const distance = imageViewerPointerDistance();
    if (imageViewerState.pinchDistance) setImageViewerZoom(imageViewerState.scale * distance / imageViewerState.pinchDistance);
    imageViewerState.pinchDistance = distance;
  } else if (imageViewerState.dragStart) {
    imageViewerState.x = event.clientX - imageViewerState.dragStart.x;
    imageViewerState.y = event.clientY - imageViewerState.dragStart.y;
    applyImageViewerTransform();
  }
}

function endImageViewerPan(event) {
  if (!imageViewerState) return;
  imageViewerState.pointers.delete(event.pointerId);
  imageViewerState.pinchDistance = imageViewerState.pointers.size === 2 ? imageViewerPointerDistance() : 0;
  imageViewerState.dragStart = null;
}

function imageViewerPointerDistance() {
  const points = [...(imageViewerState?.pointers.values() || [])];
  if (points.length < 2) return 0;
  return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
}

function maintenanceInfoBlock(title, value) {
  return `<section class="maintenance-info-block"><h5>${escapeHtml(title)}</h5><p>${escapeHtml(value)}</p></section>`;
}

function openMaintenanceItemEditor(assetId, scheduleId = "") {
  const asset = findRecord("assets", assetId);
  const schedule = scheduleId ? findRecord("preventiveSchedules", scheduleId) : null;
  if (!asset) return showToast("没有找到该设备。", true);
  if (scheduleId && (!schedule || schedule.assetId !== assetId)) return showToast("没有找到该维护事项。", true);
  const editing = Boolean(schedule);
  const steps = editing && Array.isArray(schedule.steps) && schedule.steps.length ? schedule.steps : [{ text: "", images: [] }, { text: "", images: [] }];
  openNestedModal(`
    <header><div><span class="eyebrow">${escapeHtml(asset.name)}</span><h3>${editing ? "修改维护事项" : "添加维护事项"}</h3><p>${editing ? "调整现有维护内容，保存后立即更新。" : "填写设备的维护内容和执行周期。"}</p></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="关闭">${icon("close")}</button></header>
    <form data-maintenance-item-form data-asset-id="${escapeAttr(assetId)}" data-schedule-id="${escapeAttr(scheduleId)}" class="maintenance-editor-form">
      <div class="form-grid">
        <label class="field"><span>事项名称 *</span><input name="name" required maxlength="160" value="${escapeAttr(schedule?.name || "")}" placeholder="例如：电机日常检查"></label>
        <label class="field"><span>维护部位</span><input name="component" maxlength="100" value="${escapeAttr(schedule?.component || "")}" placeholder="例如：电机、转子风扇"></label>
        <label class="field"><span>计划方式 *</span><select name="planMode" required><option value="recurring" ${schedule?.planMode !== "date" ? "selected" : ""}>周期执行</option><option value="date" ${schedule?.planMode === "date" ? "selected" : ""}>指定日期执行</option></select></label>
        <label class="field"><span>${editing ? "当前计划日期" : "首次计划日期"} *</span><input type="date" name="firstDueDate" value="${escapeAttr(schedule?.nextDueDate || "")}" required></label>
        <label class="field" data-recurrence-fields ${schedule?.planMode === "date" ? "hidden" : ""}><span>周期 *</span><div class="inline-fields"><input type="number" name="intervalCount" min="1" step="1" value="${escapeAttr(schedule?.intervalCount || 1)}" ${schedule?.planMode === "date" ? "" : "required"}><select name="intervalUnit" ${schedule?.planMode === "date" ? "" : "required"}>${["day", "week", "month", "quarter", "year"].map((unit) => `<option value="${unit}" ${unit === (schedule?.intervalUnit || "month") ? "selected" : ""}>${cycleUnitLabel(unit)}</option>`).join("")}</select></div></label>
        <label class="field"><span>建议行动人数</span><input type="number" name="recommendedPeople" min="1" step="1" value="${escapeAttr(schedule?.recommendedPeople ?? 1)}"></label>
        <label class="field"><span>预计耗时（分钟）</span><input type="number" name="estimatedMinutes" min="1" step="1" value="${escapeAttr(schedule?.estimatedMinutes ?? "")}"></label>
        <div class="field wide maintenance-step-editor"><span>操作步骤 *</span><div data-maintenance-steps>${steps.map((step, index) => maintenanceStepRow(index + 1, step)).join("")}</div><button class="btn compact" data-action="add-maintenance-step" type="button">${icon("plus")} 增加步骤</button></div>
        <label class="field wide"><span>所需工具</span><textarea name="tools" maxlength="2000" placeholder="扳手、万用表、清洁刷……">${escapeHtml(schedule?.tools || "")}</textarea></label>
        <label class="field wide"><span>消耗品与备用件</span><textarea name="consumables" maxlength="2000" placeholder="润滑脂、滤芯、备用风扇……">${escapeHtml(schedule?.consumables || "")}</textarea></label>
        <label class="field wide"><span>安全注意事项</span><textarea name="safetyNotes" maxlength="3000" placeholder="断电、挂牌上锁、佩戴防护用品……">${escapeHtml(schedule?.safetyNotes || "")}</textarea></label>
        <label class="field wide"><span>完成标准</span><textarea name="acceptanceCriteria" maxlength="3000" placeholder="描述怎样才算维护完成">${escapeHtml(schedule?.acceptanceCriteria || "")}</textarea></label>
        <label class="field wide maintenance-media-field"><span>视频链接</span><input type="url" name="videoUrl" value="${escapeAttr(schedule?.videoUrl || "")}" placeholder="YouTube、B站、抖音或其他链接"><small>视频只保存外部链接，不上传视频文件。</small></label>
      </div>
      <div class="form-footer"><span>* 为必填字段；保存后会写入当前 JSON 数据。</span><div class="actions"><button class="btn" data-action="close-modal" type="button">取消</button><button class="btn primary" type="submit">${icon("save")} ${editing ? "保存修改" : "保存维护事项"}</button></div></div>
    </form>
  `, "wide-modal maintenance-editor-modal");
}

async function submitMaintenanceItemForm(form) {
  const existingSchedule = findRecord("preventiveSchedules", form.dataset.scheduleId);
  const intervalCount = Number(form.elements.intervalCount.value);
  const intervalUnit = form.elements.intervalUnit.value;
  const planMode = form.elements.planMode.value;
  const dayFactors = { day: 1, week: 7, month: 30, quarter: 90, year: 365 };
  const stepRows = Array.from(form.querySelectorAll(".maintenance-step-row"));
  const steps = [];
  for (const row of stepRows) {
    let images = [];
    try { images = JSON.parse(row.querySelector('input[name="stepExistingImages"]')?.value || "[]"); } catch {}
    const files = Array.from(row.querySelector('input[name="stepImages"]')?.files || []);
    if (images.length + files.length > 8) return showToast(tx("每个步骤最多保存 8 张图片。", "Each step supports up to 8 images."), true);
    try {
      for (const file of files) images.push(await compressImageFile(file));
    } catch (error) {
      return showToast(error.message, true);
    }
    steps.push({ text: row.querySelector('input[name="steps"]').value.trim(), images: Array.isArray(images) ? images : [] });
  }
  const body = {
    name: form.elements.name.value.trim(), assetId: form.dataset.assetId, triggerType: "Calendar", status: "Active",
    intervalDays: planMode === "recurring" ? intervalCount * dayFactors[intervalUnit] : 1, meterInterval: 0, lastDueDate: existingSchedule?.lastDueDate || "", nextDueDate: form.elements.firstDueDate.value,
    lastMeter: 0, nextMeter: 0, owner: ui.data.session?.userName || "Local Admin", procedure: steps.map((step) => step.text).join(", "),
    component: form.elements.component.value.trim(), planMode, intervalCount: planMode === "recurring" ? intervalCount : "", intervalUnit: planMode === "recurring" ? intervalUnit : "",
    recommendedPeople: form.elements.recommendedPeople.value === "" ? "" : Number(form.elements.recommendedPeople.value),
    estimatedMinutes: form.elements.estimatedMinutes.value === "" ? "" : Number(form.elements.estimatedMinutes.value),
    steps, tools: form.elements.tools.value.trim(), consumables: form.elements.consumables.value.trim(),
    safetyNotes: form.elements.safetyNotes.value.trim(), acceptanceCriteria: form.elements.acceptanceCriteria.value.trim(), videoUrl: form.elements.videoUrl.value.trim()
  };
  const scheduleId = form.dataset.scheduleId;
  const success = await mutate(scheduleId ? `/api/preventiveSchedules/${encodeURIComponent(scheduleId)}` : "/api/preventiveSchedules", { method: scheduleId ? "PATCH" : "POST", body }, scheduleId ? "维护事项已更新。" : "维护事项已保存。");
  if (success) { closeAllModals(); openMaintenanceItems(form.dataset.assetId); }
}

function maintenanceStepRow(index, step = {}) {
  return `<div class="maintenance-step-row"><input type="hidden" name="stepExistingImages" value="${escapeAttr(JSON.stringify(step.images || []))}"><div class="maintenance-step-main"><span>${index}</span><input name="steps" value="${escapeAttr(step.text || "")}" ${index === 1 ? "required" : ""} maxlength="1000" placeholder="${tx(`填写第 ${index} 步`, `Describe step ${index}`)}"><button class="icon-btn" data-action="remove-maintenance-step" type="button" aria-label="${tx("删除步骤", "Remove step")}">${icon("close")}</button></div><div data-existing-step-images>${maintenanceExistingImageMarkup(step.images || [])}</div><label class="maintenance-step-images"><span>${tx("本步骤参考图片", "Reference images for this step")}</span><input type="file" name="stepImages" accept=".jpg,.jpeg,.png,.webp,.heic,.heif,image/jpeg,image/png,image/webp,image/heic,image/heif" multiple><small>${tx("每步最多 8 张；支持 JPG、PNG、WebP、HEIC／HEIF，原图最大 50MB；上传后生成高清 WebP 图片。", "Up to 8 per step; JPG, PNG, WebP, HEIC/HEIF up to 50 MB; saved as high-quality WebP.")}</small></label></div>`;
}

function maintenanceExistingImageMarkup(images) {
  if (!images.length) return "";
  return `<div class="maintenance-existing-images">${images.map((src, index) => `<article data-maintenance-image-card><button class="maintenance-existing-image-zoom" data-action="view-maintenance-image" data-src="${escapeAttr(src)}" data-caption="${escapeAttr(tx(`步骤图片 ${index + 1}`, `Step image ${index + 1}`))}" type="button"><img data-maintenance-image src="${escapeAttr(src)}" alt=""><span class="maintenance-image-fallback">${tx("找不到这张图片", "Image unavailable")}</span></button><button class="maintenance-existing-image-remove" data-action="remove-maintenance-step-image" data-index="${index}" type="button" aria-label="${escapeAttr(tx(`删除第 ${index + 1} 张图片`, `Remove image ${index + 1}`))}">${icon("close")}</button></article>`).join("")}</div>`;
}

async function previewCompressedImage(input) {
  input.dataset.imageError = "false";
  const form = input.closest("form");
  const preview = form?.querySelector("[data-image-preview]");
  try {
    const dataUrl = await compressImageFile(input.files[0]);
    form.elements.imageUri.value = dataUrl;
    if (preview) preview.innerHTML = `<img src="${escapeAttr(dataUrl)}" alt="${tx("产品图片预览", "Product image preview")}">`;
  } catch (error) {
    input.dataset.imageError = "true";
    input.value = "";
    showToast(error.message, true);
  }
}

async function previewInstallationImages(input) {
  input.dataset.imageError = "false";
  input.dataset.processedCount = "0";
  const card = input.closest("[data-device-card]");
  const hidden = card?.querySelector('[data-link-field="installationImages"]');
  const preview = card?.querySelector("[data-installation-preview]");
  let existing = [];
  try { existing = JSON.parse(hidden?.value || "[]"); } catch {}
  const files = Array.from(input.files || []);
  if (existing.length + files.length > 8) {
    input.dataset.imageError = "true";
    input.value = "";
    return showToast(tx("安装位置图片最多保存 8 张。", "Up to 8 installation images are supported."), true);
  }
  try {
    for (const file of files) existing.push(await compressImageFile(file));
    hidden.value = JSON.stringify(existing);
    input.dataset.processedCount = String(files.length);
    if (preview) preview.innerHTML = installationImagePreviews(existing);
  } catch (error) {
    input.dataset.imageError = "true";
    input.value = "";
    showToast(error.message, true);
  }
}

function installationImagePreviews(images) {
  return images.length ? images.map((image, index) => `<img src="${escapeAttr(image)}" alt="${escapeAttr(`${tx("安装位置", "Installation")} ${index + 1}`)}">`).join("") : `<span>${icon("parts")} ${tx("上传后在这里预览", "Preview appears here after upload")}</span>`;
}

function readRepairImages(form) {
  return Array.from(form?.querySelectorAll("[data-repair-image]") || []).map((card) => ({
    src: card.querySelector('input[type="hidden"]')?.value || "",
    note: card.querySelector("textarea")?.value.trim() || ""
  }));
}

function repairImagePreviews(images) {
  if (!images.length) return `<p class="repair-image-empty">${tx("尚未添加图片。", "No images added yet.")}</p>`;
  return `<div class="repair-image-editor-grid">${images.map((image, index) => `<article data-repair-image><input type="hidden" value="${escapeAttr(image.src)}"><button class="repair-image-zoom" data-action="view-maintenance-image" data-src="${escapeAttr(image.src)}" data-caption="${escapeAttr(image.note || tx(`维修图片 ${index + 1}`, `Repair image ${index + 1}`))}" type="button" aria-label="${escapeAttr(tx(`查看维修图片 ${index + 1}`, `View repair image ${index + 1}`))}"><img src="${escapeAttr(image.src)}" alt=""></button><label class="field"><span>${tx(`图片 ${index + 1} 的说明`, `Note for image ${index + 1}`)}</span><textarea maxlength="500" placeholder="${tx("例如：更换前的轴承状态", "For example: bearing before replacement")}">${escapeHtml(image.note || "")}</textarea></label><button class="icon-btn" data-action="remove-repair-image" data-index="${index}" type="button" aria-label="${escapeAttr(tx(`移除图片 ${index + 1}`, `Remove image ${index + 1}`))}">${icon("close")}</button></article>`).join("")}</div>`;
}

function renderRepairImagePreviews(form, images) {
  const preview = form?.querySelector("[data-repair-image-previews]");
  if (preview) preview.innerHTML = repairImagePreviews(images);
}

async function previewRepairImages(input) {
  const editor = input.closest(".repair-image-editor");
  if (!editor || input.dataset.processing === "true") return;
  const limit = Number(editor.dataset.imageLimit) || 8;
  const current = readRepairImages(editor);
  const files = Array.from(input.files || []);
  if (current.length + files.length > limit) {
    input.value = "";
    return showToast(tx(`此处最多保存 ${limit} 张图片。`, `Up to ${limit} images are supported here.`), true);
  }
  input.dataset.processing = "true";
  input.disabled = true;
  try {
    const added = [];
    for (const file of files) added.push({ src: await compressImageFile(file, limit < 8), note: "" });
    renderRepairImagePreviews(editor, [...readRepairImages(editor), ...added]);
  } catch (error) {
    showToast(error.message, true);
  } finally {
    input.value = "";
    input.dataset.processing = "false";
    input.disabled = false;
  }
}

const sparePartImpactLevels = ["Stop production", "Manual intervention", "Reduced efficiency", "Latent risk", "No production impact"];

function impactLabel(value) {
  const labels = {
    "Stop production": tx("损坏即停机", "Failure stops production"),
    "Manual intervention": tx("需人工接管，增加生产人力", "Manual intervention required"),
    "Reduced efficiency": tx("影响产能或效率", "Reduced capacity or efficiency"),
    "Latent risk": tx("暂不影响生产，但存在潜在风险", "No immediate loss, but latent risk"),
    "No production impact": tx("损坏不影响生产", "No production impact")
  };
  return labels[value] || tx("未判定", "Not assessed");
}

function impactOptions(selected) {
  const dots = { "Stop production": "🔴", "Manual intervention": "🟠", "Reduced efficiency": "🟡", "Latent risk": "🔵", "No production impact": "🟢" };
  return sparePartImpactLevels.map((value) => `<option value="${escapeAttr(value)}" ${value === selected ? "selected" : ""}>${dots[value]} ${escapeHtml(impactLabel(value))}</option>`).join("");
}

async function compressImageFile(file, compact = false) {
  const maxSourceBytes = 50 * 1024 * 1024;
  const targetBytes = compact ? 800 * 1024 : 3 * 1024 * 1024;
  const supportedMimeTypes = ["image/jpeg", "image/png", "image/webp", "image/heic", "image/heif"];
  const extension = String(file?.name || "").split(".").pop().toLowerCase();
  const supportedExtension = ["jpg", "jpeg", "png", "webp", "heic", "heif"].includes(extension);
  const heicSource = ["image/heic", "image/heif"].includes(file?.type) || ["heic", "heif"].includes(extension);
  if (!file || (!supportedMimeTypes.includes(file.type) && !supportedExtension)) throw new Error(tx("仅支持 JPG、PNG、WebP、HEIC 或 HEIF 图片。", "Only JPG, PNG, WebP, HEIC or HEIF images are supported."));
  if (file.size > maxSourceBytes) throw new Error(tx("图片原文件不能超过 50MB。", "The source image must not exceed 50 MB."));
  let decoded;
  try {
    decoded = await decodeImageFile(file);
  } catch {
    if (heicSource) throw new Error(tx("当前浏览器无法解码这张 HEIC／HEIF 图片。请使用 Safari 17 以上版本上传，或先在手机中导出为 JPEG。", "This browser cannot decode this HEIC/HEIF image. Upload with Safari 17 or later, or export it as JPEG first."));
    throw new Error(tx("无法读取这张图片，请确认文件没有损坏。", "The image could not be decoded; check that the file is not damaged."));
  }
  let scale = Math.min(1, (compact ? 2560 : 3200) / Math.max(decoded.width, decoded.height));
  let result = "";
  try {
    for (let pass = 0; pass < 4; pass += 1) {
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(decoded.width * scale));
      canvas.height = Math.max(1, Math.round(decoded.height * scale));
      const context = canvas.getContext("2d", { alpha: false });
      if (!context) throw new Error(tx("当前浏览器无法处理这张图片。", "This browser cannot process the image."));
      context.drawImage(decoded.source, 0, 0, canvas.width, canvas.height);
      result = canvas.toDataURL("image/webp", Math.max(.84, .94 - pass * .03));
      if (Math.ceil(result.length * .75) <= targetBytes) break;
      scale *= .92;
    }
  } finally {
    decoded.close();
  }
  if (Math.ceil(result.length * .75) > 5 * 1024 * 1024) throw new Error(tx("高清处理后图片仍超过 5MB，请裁剪无关区域后重试。", "The high-quality preview still exceeds 5 MB; crop unnecessary areas and try again."));
  return result;
}

async function decodeImageFile(file) {
  try {
    const bitmap = await createImageBitmap(file);
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close?.() };
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.decoding = "async";
      image.src = url;
      await image.decode();
      return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => URL.revokeObjectURL(url) };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  }
}

function addMaintenanceStep(form) {
  const container = form?.querySelector("[data-maintenance-steps]");
  if (!container) return;
  container.insertAdjacentHTML("beforeend", maintenanceStepRow(container.children.length + 1));
  container.lastElementChild?.querySelector("input")?.focus();
}

function renumberMaintenanceSteps(form) {
  form?.querySelectorAll(".maintenance-step-row").forEach((row, index) => {
    row.querySelector(".maintenance-step-main > span").textContent = String(index + 1);
    const input = row.querySelector('input[name="steps"]');
    input.placeholder = `填写第 ${index + 1} 步`;
    input.required = index === 0;
  });
}

function syncMaintenancePlanMode(form) {
  const recurring = form?.elements.planMode?.value !== "date";
  const fields = form?.querySelector("[data-recurrence-fields]");
  if (!fields) return;
  fields.hidden = !recurring;
  fields.querySelectorAll("input, select").forEach((control) => { control.required = recurring; });
}

function openImport() {
  openModal(`
    <header><div><span class="eyebrow">Data portability</span><h3>Import workspace snapshot</h3><p>All records and relationships are validated before anything is replaced.</p></div><button class="icon-btn" data-action="close-modal" type="button" aria-label="Close">${icon("close")}</button></header>
    <form data-import-form><label class="field wide"><span>Complete MaintainStuff JSON</span><textarea class="import-box" name="snapshot" required spellcheck="false"></textarea><small>Use a complete MaintainStuff export. The validated snapshot replaces operational records; durable activity is merged and never deleted.</small></label><label class="field wide"><span>Destructive confirmation</span><input name="confirmation" required autocomplete="off" aria-label="Type REPLACE"><small>Type REPLACE to confirm replacement of current records.</small></label><label class="field wide"><span><input type="checkbox" name="acknowledge" required> I exported a current backup and understand this replaces operational records.</span></label><div class="form-footer"><span>Import is all-or-nothing after complete graph validation.</span><div class="actions"><button class="btn" data-action="close-modal" type="button">Cancel</button><button class="btn primary" type="submit">${icon("upload")} Validate & replace</button></div></div></form>
  `);
}

function openModal(content, className = "modal") {
  closeAllModals();
  document.body.insertAdjacentHTML("beforeend", `<div class="modal-backdrop" role="dialog" aria-modal="true"><article class="${className}">${content}</article></div>`);
  const workspace = document.body.lastElementChild.querySelector(".maintenance-workspace");
  if (workspace) {
    workspace.insertAdjacentHTML("afterbegin", mobileRecordBackButton("back-to-workspace-list"));
    if (workspace.classList.contains("shows-mobile-detail")) showMobileWorkspaceDetail(workspace);
  }
  document.querySelector(".modal input:not([readonly]), .modal select, .modal textarea, .wide-modal input:not([readonly]), .wide-modal select, .wide-modal textarea")?.focus();
}

function openNestedModal(content, className = "modal") {
  document.body.insertAdjacentHTML("beforeend", `<div class="modal-backdrop nested-modal-backdrop" role="dialog" aria-modal="true"><article class="${className}">${content}</article></div>`);
  const backdrops = document.querySelectorAll(".modal-backdrop");
  const backdrop = backdrops[backdrops.length - 1];
  backdrop?.querySelector("input:not([readonly]), select, textarea")?.focus();
}

async function submitEntityForm(form) {
  const collectionKey = form.dataset.collection;
  const id = form.dataset.id;
  const collection = collectionConfig(collectionKey);
  const body = Object.fromEntries(collection.fields.filter((field) => field.type !== "repairImages").map((field) => [field.name, readFieldValue(form, field)]));
  const success = await mutate(id ? `/api/${encodeURIComponent(collectionKey)}/${encodeURIComponent(id)}` : `/api/${encodeURIComponent(collectionKey)}`, { method: id ? "PATCH" : "POST", body }, id ? "Record updated." : "Record created.");
  if (success) closeModal();
}

async function submitSettingsForm(form) {
  const body = Object.fromEntries(ui.data.config.workspaceFields.map((field) => [field.name, readFieldValue(form, field)]));
  await mutate("/api/workspace", { method: "PATCH", body }, "Workspace settings saved.");
}

async function submitSessionForm(form) {
  const body = Object.fromEntries(ui.data.config.sessionFields.map((field) => [field.name, readFieldValue(form, field)]));
  await mutate("/api/session", { method: "PATCH", body }, "Local operator updated.");
}

async function submitWorkflowForm(form) {
  const workflow = ui.data.config.actions.find((item) => item.key === form.dataset.workflow);
  const body = { id: form.dataset.id, ...Object.fromEntries(workflow.fields.map((field) => [field.name, readFieldValue(form, field)])) };
  const success = await mutate(`/api/actions/${workflow.key}`, { method: "POST", body }, `${workflow.label} saved.`);
  if (success) closeModal();
}

async function submitImportForm(form) {
  try {
    if (form.elements.confirmation.value !== "REPLACE" || !form.elements.acknowledge.checked) throw new Error("Type REPLACE and acknowledge the backup requirement before importing.");
    const snapshot = JSON.parse(form.elements.snapshot.value);
    const success = await mutate("/api/import", { method: "POST", body: snapshot }, "Workspace imported and validated.");
    if (success) closeModal();
  } catch (error) {
    showToast(error.message || "The import text is not valid JSON.", true);
  }
}

function renderFieldInput(field, value, context = {}) {
  if (field.type === "repairImages") return "";
  const name = escapeAttr(field.name);
  const label = `<span>${escapeHtml(localizeLabel(field.label))}${field.required ? " *" : ""}${field.computed ? `<em>${tx("自动计算", "Computed")}</em>` : field.generated ? `<em>${tx("自动生成", "Generated")}</em>` : ""}</span>`;
  const wide = ["textarea", "relationMany", "tags"].includes(field.type) ? " wide" : "";
  const readOnly = field.computed || field.generated || field.workflowControlled;
  const help = (field.generated || field.autoGenerated) && !value ? `<small>${tx("留空时由系统自动生成。", "Generated automatically when left blank.")}</small>` : field.computed ? `<small>${tx("由维护工作流自动更新。", "Updated by maintenance workflows.")}</small>` : "";
  if (field.hidden) return `<input type="hidden" name="${name}" value="${escapeAttr(value)}">`;
  if (field.type === "textarea") return `<label class="field${wide}">${label}<textarea name="${name}" maxlength="${field.maxLength || ""}" ${field.required && !readOnly ? "required" : ""} ${readOnly ? "readonly" : ""}>${escapeHtml(value ?? "")}</textarea>${help}</label>`;
  if (field.type === "select") {
    const options = field.options.map((option) => `<option value="${escapeAttr(option)}" ${option === value ? "selected" : ""}>${escapeHtml(localizeValue(option))}</option>`).join("");
    return `<label class="field${wide}">${label}<select name="${name}" ${readOnly ? "disabled" : ""}>${!field.required ? `<option value="">${tx("无", "None")}</option>` : ""}${options}</select>${readOnly ? `<input type="hidden" name="${name}" value="${escapeAttr(value || field.options[0] || "")}">` : ""}${help}</label>`;
  }
  if (field.type === "workspaceOption") {
    const options = ui.data.workspace[field.workspaceField] || [];
    return `<label class="field${wide}">${label}<select name="${name}">${!field.required ? `<option value="">未选择</option>` : ""}${options.map((option) => `<option value="${escapeAttr(option)}" ${option === value ? "selected" : ""}>${escapeHtml(option)}</option>`).join("")}</select></label>`;
  }
  if (field.type === "relation") return `<label class="field${wide}">${label}<select name="${name}" ${readOnly ? "disabled" : ""}><option value="">${field.required ? tx("选择记录", "Select a record") : tx("无", "None")}</option>${relationOptions(field, value)}</select>${readOnly ? `<input type="hidden" name="${name}" value="${escapeAttr(value || "")}">` : ""}${help}</label>`;
  if (field.type === "relationMany") return `<label class="field${wide}">${label}<select name="${name}" multiple size="5">${relationOptions(field, value)}</select></label>`;
  if (field.type === "tags" || field.type === "multiselect") return `<label class="field${wide}">${label}<input name="${name}" value="${escapeAttr(Array.isArray(value) ? value.join(", ") : value || "")}"><small>${tx("请使用逗号分隔多个值。", "Separate values with commas.")}</small></label>`;
  if (field.type === "boolean") return `<label class="field${wide}">${label}<select name="${name}"><option value="true" ${value ? "selected" : ""}>${tx("是", "Yes")}</option><option value="false" ${!value ? "selected" : ""}>${tx("否", "No")}</option></select></label>`;
  const htmlType = field.type === "date" ? "date" : field.type === "email" ? "email" : field.type === "number" ? "number" : "text";
  const min = field.minExclusive !== undefined ? Number(field.minExclusive) + Number(field.step || 0.01) : field.min;
  const attributes = [field.required && !readOnly ? "required" : "", field.maxLength ? `maxlength="${field.maxLength}"` : "", min !== undefined ? `min="${min}"` : "", field.max !== undefined ? `max="${field.max}"` : "", field.step !== undefined ? `step="${field.step}"` : "", field.pattern ? `pattern="${escapeAttr(field.pattern)}"` : "", readOnly ? "readonly" : ""].filter(Boolean).join(" ");
  return `<label class="field${wide}">${label}<input type="${htmlType}" name="${name}" value="${escapeAttr(value ?? "")}" ${["factory", "workshop"].includes(field.name) ? `list="asset-${name}-options"` : ""} ${attributes}>${help}</label>`;
}

function assetLocationDatalists() {
  return ["factory", "workshop"].map((key) => `<datalist id="asset-${key}-options">${[...new Set((ui.data.assets || []).map((asset) => asset[key]).filter(Boolean))].map((value) => `<option value="${escapeAttr(value)}"></option>`).join("")}</datalist>`).join("");
}

function professionalParameterRows(parameters = []) {
  return parameters.map(professionalParameterRow).join("");
}

function professionalParameterRow(parameter = {}) {
  const constraint = parameter.constraint || "reference";
  const options = [
    ["required", tx("必须一致", "Must match")],
    ["compatible", tx("兼容范围", "Compatible range")],
    ["preferred", tx("优先一致", "Preferred match")],
    ["reference", tx("仅供参考", "Reference only")]
  ];
  return `<div class="professional-parameter-row" data-professional-parameter><input data-parameter-field="name" list="professional-parameter-names" required maxlength="80" value="${escapeAttr(parameter.name || "")}" placeholder="${tx("例如：检测距离", "e.g. sensing distance")}"><input data-parameter-field="value" required maxlength="160" value="${escapeAttr(parameter.value || "")}" placeholder="${tx("例如：15–20", "e.g. 15–20")}"><input data-parameter-field="unit" maxlength="30" value="${escapeAttr(parameter.unit || "")}" placeholder="${tx("例如：mm", "e.g. mm")}"><select data-parameter-field="constraint">${options.map(([value, label]) => `<option value="${value}" ${value === constraint ? "selected" : ""}>${label}</option>`).join("")}</select><button class="icon-btn" data-action="remove-professional-parameter" type="button" aria-label="${tx("删除参数", "Remove parameter")}">${icon("close")}</button></div>`;
}

function professionalParameterDatalist() {
  const defaults = tx(["检测距离", "安装形式", "输出方式", "接点逻辑", "工作电压", "光源", "外形", "接口规格", "防护等级"], ["Sensing distance", "Mounting style", "Output type", "Contact logic", "Operating voltage", "Light source", "Form factor", "Connector", "IP rating"]);
  const existing = activeRows("parts").flatMap((part) => (part.professionalParameters || []).map((item) => item.name));
  const names = [...new Set([...defaults, ...existing].filter(Boolean))].sort((left, right) => left.localeCompare(right, ui.language === "en" ? "en" : "zh-CN"));
  return `<datalist id="professional-parameter-names">${names.map((name) => `<option value="${escapeAttr(name)}"></option>`).join("")}</datalist>`;
}

function addProfessionalParameter(form) {
  const container = form?.querySelector("[data-professional-parameters]");
  if (!container) return;
  if (container.children.length >= 30) return showToast(tx("每个备件最多添加 30 条专业参数。", "A part can have up to 30 professional parameters."), true);
  container.insertAdjacentHTML("beforeend", professionalParameterRow());
  container.lastElementChild?.querySelector("input")?.focus();
}

function renderProfessionalParameters(parameters = []) {
  if (!Array.isArray(parameters) || !parameters.length) return "";
  return `<section class="maintenance-detail-section professional-parameter-detail"><h5>${tx("专业参数", "Professional parameters")}</h5><div>${parameters.map((item) => `<article><span><b>${escapeHtml(item.name)}</b><small>${escapeHtml(professionalConstraintLabel(item.constraint))}</small></span><strong>${escapeHtml(item.value)}${item.unit ? ` ${escapeHtml(item.unit)}` : ""}</strong></article>`).join("")}</div></section>`;
}

function professionalConstraintLabel(constraint) {
  const labels = { required: tx("必须一致", "Must match"), compatible: tx("兼容范围", "Compatible range"), preferred: tx("优先一致", "Preferred match"), reference: tx("仅供参考", "Reference only") };
  return labels[constraint] || labels.reference;
}

function readFieldValue(form, field) {
  const element = form.elements[field.name];
  if (!element) return "";
  const control = typeof RadioNodeList !== "undefined" && element instanceof RadioNodeList ? element[0] : element;
  if (field.type === "relationMany") return Array.from(control.selectedOptions).map((option) => option.value);
  if (field.type === "tags" || field.type === "multiselect") return control.value.split(",").map((item) => item.trim()).filter(Boolean);
  if (field.type === "number") return control.value === "" ? "" : Number(control.value);
  if (field.type === "boolean") return control.value === "true";
  return control.value;
}

function relationOptions(field, value) {
  const selected = new Set(Array.isArray(value) ? value : [value]);
  const collection = collectionConfig(field.collection);
  return activeRows(field.collection).map((row) => `<option value="${escapeAttr(row.id)}" ${selected.has(row.id) ? "selected" : ""}>${escapeHtml(relationOptionLabel(collection, row))}</option>`).join("");
}

function relationOptionLabel(collection, row) {
  if (row.number) return `${row.number} · ${row[collection.displayField]}`;
  if (row.assetTag) return `${row.assetTag} · ${row[collection.displayField]}`;
  if (row.sku) return `${row.sku} · ${row[collection.displayField]}`;
  return row[collection.displayField] || row.id;
}

function filteredRows(collection) {
  const terms = ui.search.toLowerCase().split(/\s+/).filter(Boolean);
  const rows = (ui.data[collection.key] || []).filter((row) => {
    if (collection.key === "inspections" && ui.inspectionAssetId && row.assetId !== ui.inspectionAssetId) return false;
    if (ui.showArchived ? !row.archivedAt : row.archivedAt) return false;
    const haystack = recordSearchText(ui.data, ui.data.config.collections, row).toLowerCase();
    const matchesSearch = terms.every((term) => haystack.includes(term));
    return matchesSearch && matchesFilterValue(row, ui.filterField, ui.filterValue) &&
      (collection.key !== "assets" || matchesFilterValue(row, ui.secondFilterField, ui.secondFilterValue));
  });
  const [field, direction] = (collection.key === "assets" ? collection.defaultSort : ui.sort || collection.defaultSort || `${collection.displayField}:asc`).split(":");
  return rows.sort((left, right) => compareRecords(left, right, field, direction));
}

function exportUrl(collectionKey, format) {
  const params = new URLSearchParams({ archive: ui.showArchived ? "archived" : "active" });
  if (ui.search) params.set("search", ui.search);
  if (ui.filterField && ui.filterValue) {
    params.set("filterField", ui.filterField);
    params.set("filterValue", ui.filterValue);
    if (collectionKey === "assets" && ui.secondFilterField && ui.secondFilterValue) {
      params.set("filterField2", ui.secondFilterField);
      params.set("filterValue2", ui.secondFilterValue);
    }
  }
  const [sortField, direction] = (collectionKey === "assets" ? collectionConfig(collectionKey)?.defaultSort || "" : ui.sort || "").split(":");
  if (sortField) params.set("sortField", sortField);
  if (direction) params.set("direction", direction);
  return `/api/export/${encodeURIComponent(collectionKey)}.${format}?${params}`;
}

function canUseFullData() {
  return Boolean(ui.data?.session?.systemOwner || (ui.data?.config?.proxyIdentityActive && hasPermission(ui.data?.session, "fullData")));
}

function canChangeWorkspace() {
  return Boolean(ui.data?.session?.systemOwner || (ui.data?.config?.proxyIdentityActive && hasPermission(ui.data?.session, "workspace")));
}

function canCreateCollection(collectionKey) {
  return hasPermission(ui.data?.session, `create:${collectionKey}`);
}

function canEditCollection(collectionKey) {
  return hasPermission(ui.data?.session, `edit:${collectionKey}`);
}

function canLifecycleCollection(collectionKey) {
  return hasPermission(ui.data?.session, `lifecycle:${collectionKey}`);
}

function canExportCollection(collectionKey) {
  return hasPermission(ui.data?.session, `export:${collectionKey}`);
}

function canUseWorkflow(action) {
  return hasPermission(ui.data?.session, `action:${action.key}`);
}

function actionAvailable(action, row) {
  if (action.key === "raise-inspection-follow-up") return !row.followUpWorkOrderId;
  if (action.key === "generate-pm-work") return !activeRows("workOrders").some((work) => work.preventiveScheduleId === row.id && !["Completed", "Cancelled"].includes(work.status));
  if (action.key === "apply-meter-reading") {
    const latest = activeRows("meterReadings").filter((reading) => reading.assetId === row.assetId).sort((left, right) => compareMeterRecords(right, left))[0];
    return latest?.id === row.id;
  }
  return true;
}

function tableFields(collection) {
  const names = collection.tableFields || collection.fields.slice(0, 5).map((field) => field.name);
  return names.map((name) => collection.fields.find((field) => field.name === name)).filter(Boolean);
}

function activeRows(collectionKey) {
  return (ui.data?.[collectionKey] || []).filter((row) => !row.archivedAt);
}

function selectedRow(collectionKey) {
  if (ui.selected?.collection !== collectionKey) return null;
  return findRecord(collectionKey, ui.selected.id);
}

function findRecord(collectionKey, id) {
  return (ui.data?.[collectionKey] || []).find((row) => row.id === id) || null;
}

function collectionConfig(collectionKey) {
  return ui.data?.config.collections.find((collection) => collection.key === collectionKey);
}

function uniqueValues(collectionKey, field, predicate = () => true) {
  const values = new Set();
  for (const row of ui.showArchived ? (ui.data[collectionKey] || []).filter((item) => item.archivedAt) : activeRows(collectionKey)) {
    if (!predicate(row)) continue;
    const value = row[field];
    if (Array.isArray(value)) value.forEach((item) => values.add(item));
    else if (value !== "" && value !== undefined && value !== null) values.add(String(value));
  }
  return [...values].sort((left, right) => left.localeCompare(right, undefined, { numeric: true }));
}

function formatField(field, value) {
  if (field.type === "inspectionTemplate" || field.type === "inspectionAnswers") return "";
  if (field.type === "repairImages") return Array.isArray(value) && value.length ? `<div class="repair-image-detail-grid">${value.map(({ src, note }) => `<article><button data-action="view-maintenance-image" data-src="${escapeAttr(src)}" data-caption="${escapeAttr(note)}" type="button"><img src="${escapeAttr(src)}" alt="${escapeAttr(note || tx("查看现场图片", "View maintenance photo"))}"></button>${note ? `<p>${escapeHtml(note)}</p>` : ""}</article>`).join("")}</div>` : "";
  if (field.type === "professionalParameters") return Array.isArray(value) && value.length ? `<span class="pill-row">${value.map((item) => `<span class="pill muted">${escapeHtml(item.name)}：${escapeHtml(item.value)}${item.unit ? ` ${escapeHtml(item.unit)}` : ""}</span>`).join("")}</span>` : "";
  if (field.name === "imageUri" && value) return isDisplayableImage(value) ? `<button class="record-image-preview" data-action="view-maintenance-image" data-src="${escapeAttr(value)}" data-caption="${escapeAttr(tx("备用件外观图片", "Part appearance"))}" type="button"><img src="${escapeAttr(value)}" alt="${escapeAttr(tx("备用件外观图片", "Part appearance"))}"><span>${tx("点击查看大图", "View full image")}</span></button>` : `<span class="small">${tx("图片地址不可用", "Image reference unavailable")}</span>`;
  if (Array.isArray(value)) return value.length ? `<span class="pill-row">${value.map((item) => `<span class="pill muted">${escapeHtml(displayRelated(field, item))}</span>`).join("")}</span>` : "";
  if (field.type === "relation") return value ? `<span class="relation-value">${escapeHtml(displayRelated(field, value))}</span>` : "";
  if (field.type === "url" && value) return /^https?:\/\//.test(value) ? `<a href="${escapeAttr(value)}" target="_blank" rel="noreferrer">${escapeHtml(value)} ${icon("external")}</a>` : `<code>${escapeHtml(value)}</code>`;
  if (field.type === "date" && value) return formatDate(value);
  if (field.type === "number") {
    if (["laborCost", "partsCost", "unitCost"].includes(field.name)) return formatCurrency(value);
    if (field.name.toLowerCase().includes("hours")) return `${formatNumber(value)} h`;
    return formatNumber(value);
  }
  if (field.name === "status" || field.name === "result" || field.name === "priority" || field.name === "criticality") return `<span class="pill ${statusTone(value)}">${escapeHtml(value ? localizeValue(value) : tx("无", "None"))}</span>`;
  return escapeHtml(value ?? "");
}

function isDisplayableImage(value) {
  return typeof value === "string" && (/^data:image\/(?:webp|jpeg|png);base64,[a-zA-Z0-9+/=]+$/.test(value) || /^\/(?!\/)[^<>]*\.(?:webp|jpe?g|png)(?:\?[^<>]*)?$/i.test(value));
}

function displayRelated(field, value) {
  if (!value) return "";
  if (!field.collection) return value;
  const collection = collectionConfig(field.collection);
  const row = findRecord(field.collection, value);
  return row ? relationOptionLabel(collection, row) : value;
}

function displayPlain(field, value) {
  if (Array.isArray(value)) return value.join(", ") || "None";
  if (field.type === "relation") return displayRelated(field, value) || "None";
  return value === 0 ? "0" : value || "None";
}

function summaryLine(collection, row) {
  return tableFields(collection).slice(1, 4).map((field) => `${field.label}: ${displayPlain(field, row[field.name])}`).join(" · ");
}

function renderBreakdown(counts) {
  const entries = Object.entries(counts);
  const total = entries.reduce((sum, [, count]) => sum + count, 0);
  return entries.map(([label, count]) => `<div class="bar-row"><span><b>${escapeHtml(label)}</b><small>${total ? Math.round((count / total) * 100) : 0}%</small></span><div class="bar-track"><div class="bar-fill ${statusTone(label)}" style="width:${Math.max(5, total ? (count / total) * 100 : 0)}%"></div></div><strong>${count}</strong></div>`).join("") || `<div class="empty-state"><strong>No active work</strong></div>`;
}

function renderActivity(limit = 8) {
  return (ui.data.analytics.activity || []).slice(0, limit).map(activityItem).join("") || `<li class="empty-state small-empty"><strong>No activity recorded</strong></li>`;
}

function activityItem(item) {
  return `<li><span class="activity-icon">${icon(activityIcon(item.entityType))}</span><span><b>${escapeHtml(localizeActivityAction(item.action))}</b><small>${escapeHtml(item.actor || tx("本地管理员", "Local Admin"))} · ${formatDateTime(item.createdAt)}</small></span></li>`;
}

function relatedLink(collectionKey, row, context) {
  const collection = collectionConfig(collectionKey);
  return `<button data-action="open-record" data-collection="${escapeAttr(collectionKey)}" data-id="${escapeAttr(row.id)}"><span><b>${escapeHtml(row[collection.displayField] || collection.singular)}</b><small>${escapeHtml(context)}</small></span>${icon("arrow")}</button>`;
}

function navButton(view, label, iconName) {
  if (!canViewPage(ui.data.session, view)) return "";
  const count = collectionConfig(view) ? activeRows(view).length : "";
  return `<button class="${ui.view === view ? "active" : ""}" data-action="nav" data-value="${escapeAttr(view)}">${icon(iconName)}<span>${escapeHtml(label)}</span>${count !== "" ? `<small>${count}</small>` : ""}</button>`;
}

function closeModal() {
  const modals = document.querySelectorAll(".modal-backdrop");
  modals[modals.length - 1]?.remove();
  if (!document.querySelector("[data-image-viewer-stage]")) imageViewerState = null;
}

function closeAllModals() {
  document.querySelectorAll(".modal-backdrop").forEach((modal) => modal.remove());
  imageViewerState = null;
}

function resetControls() {
  ui.search = "";
  ui.filterField = "";
  ui.filterValue = "";
  ui.secondFilterField = "";
  ui.secondFilterValue = "";
  ui.sort = "";
  ui.showArchived = false;
}

function controlsStorageKey(collectionKey) {
  return `maintainstuff-table-preferences:${collectionKey}`;
}

function saveControls(collectionKey) {
  if (!collectionConfig(collectionKey)) return;
  const preferences = { search: ui.search, filterField: ui.filterField, filterValue: ui.filterValue, secondFilterField: ui.secondFilterField, secondFilterValue: ui.secondFilterValue, sort: collectionKey === "assets" ? "" : ui.sort, showArchived: ui.showArchived };
  try { window.localStorage.setItem(controlsStorageKey(collectionKey), JSON.stringify(preferences)); } catch {}
}

function restoreControls(collectionKey) {
  resetControls();
  if (!collectionConfig(collectionKey)) return;
  try {
    const saved = JSON.parse(window.localStorage.getItem(controlsStorageKey(collectionKey)) || "null");
    if (!saved || typeof saved !== "object") return;
    ui.search = typeof saved.search === "string" ? saved.search : "";
    ui.filterField = typeof saved.filterField === "string" ? saved.filterField : "";
    ui.filterValue = typeof saved.filterValue === "string" ? saved.filterValue : "";
    ui.secondFilterField = collectionKey === "assets" && typeof saved.secondFilterField === "string" ? saved.secondFilterField : "";
    ui.secondFilterValue = collectionKey === "assets" && typeof saved.secondFilterValue === "string" ? saved.secondFilterValue : "";
    ui.sort = collectionKey === "assets" ? "" : typeof saved.sort === "string" ? saved.sort : "";
    ui.showArchived = saved.showArchived === true;
  } catch {}
}

function clearSavedControls(collectionKey) {
  try { window.localStorage.removeItem(controlsStorageKey(collectionKey)); } catch {}
}

function setBusy(isBusy) {
  ui.busy = isBusy;
  document.body.classList.toggle("busy", isBusy);
  app.setAttribute("aria-busy", String(isBusy));
}

function showToast(message, error = false) {
  document.querySelector(".toast")?.remove();
  const element = document.createElement("div");
  element.className = `toast ${error ? "error" : "success"}`;
  element.innerHTML = `${icon(error ? "alert" : "check")}<span>${escapeHtml(message)}</span>`;
  document.body.append(element);
  setTimeout(() => element.remove(), 4500);
}

function formatMetric(value, metric) {
  if (metric.format === "currency") return formatCurrency(value, 0);
  if (metric.format === "percent") return `${value}%`;
  if (metric.format === "hours") return `${formatNumber(value)} h`;
  return formatNumber(value);
}

function formatCurrency(value, digits = 2) {
  return new Intl.NumberFormat(undefined, { style: "currency", currency: ui.data?.workspace?.currency || "USD", minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Number(value || 0));
}

function formatNumber(value) {
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(Number(value || 0));
}

function formatDate(value) {
  if (!value) return tx("未记录", "Not recorded");
  return new Date(`${value}T12:00:00`).toLocaleDateString(ui.language === "en" ? "en-US" : "zh-CN", { month: "short", day: "numeric", year: "numeric" });
}

function formatDateTime(value) {
  if (!value) return tx("未记录", "Not recorded");
  return new Date(value).toLocaleString(ui.language === "en" ? "en-US" : "zh-CN", { dateStyle: "medium", timeStyle: "short" });
}

function todayLabel() {
  return new Date().toLocaleDateString(ui.language === "en" ? "en-US" : "zh-CN", { weekday: "long", month: "long", day: "numeric" });
}

function metricTone(key, value) {
  if (["overdueWorkOrders", "lowStockParts"].includes(key) && value > 0) return "metric-risk";
  if (["preventiveCompliance", "assetAvailability"].includes(key) && value < 80) return "metric-warn";
  return "";
}

function metricIcon(key) {
  return ({ openWorkOrders: "work", overdueWorkOrders: "alert", preventiveCompliance: "calendar", downtimeHours: "clock", maintenanceCost: "cost", lowStockParts: "parts", assetAvailability: "asset" })[key] || "dashboard";
}

function actionIcon(type) {
  if (type.includes("complete") || type.includes("Status")) return "check";
  if (type.includes("Part") || type.includes("part")) return "parts";
  if (type.includes("Meter") || type.includes("meter")) return "meter";
  if (type.includes("Preventive")) return "calendar";
  return "workflow";
}

function activityIcon(entityType) {
  return ({ assets: "asset", workOrders: "work", preventiveSchedules: "calendar", inspections: "inspection", parts: "parts", meterReadings: "meter", workspace: "settings" })[entityType] || "activity";
}

function statusTone(value) {
  const text = String(value || "").toLowerCase();
  if (["emergency", "critical", "down", "fail", "out of stock", "cancelled"].some((item) => text.includes(item))) return "danger";
  if (["high", "waiting", "limited", "conditional", "low stock", "paused", "requested"].some((item) => text.includes(item))) return "warning";
  if (["operational", "completed", "pass", "in stock", "active", "approved"].some((item) => text.includes(item))) return "success";
  if (["in progress", "scheduled", "preventive"].some((item) => text.includes(item))) return "info";
  return "muted";
}

function metadataSummary(metadata = {}) {
  return Object.entries(metadata).slice(0, 4).map(([key, value]) => `${localizeLabel(sentenceCase(key))}: ${String(value)}`).join(" · ") || tx("无附加信息", "No additional details");
}

function localizeEntityType(entityType) {
  if (entityType === "workspace") return tx("工作区", "workspace");
  const collection = collectionConfig(entityType);
  return collection ? localizeLabel(collection.label) : entityType;
}

function localizeActivityAction(action) {
  if (ui.language === "en") return sentenceCase(action);
  const translations = {
    "returned asset to service": "设备恢复运行",
    "created asset": "创建设备",
    "updated asset": "更新设备",
    "marked asset down": "设备标记为停机",
    "added workspace site": "添加工作区地点",
    "updated inspection": "更新巡检记录",
    "created inspection": "创建巡检记录",
    "started work order": "开始工单",
    "created work order": "创建工单",
    "completed work order": "完成工单",
    "updated workspace": "更新工作区",
    "created preventive schedule": "创建维护计划",
    "updated preventive schedule": "更新维护计划",
    "issued part to work order": "向工单领用备件",
    "recorded failed inspection": "记录未通过的巡检"
  };
  return translations[String(action || "").toLowerCase()] || sentenceCase(action);
}

function sentenceCase(value) {
  const text = String(value || "").replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function applyTheme(theme = {}) {
  const root = document.documentElement;
  if (theme.accent) root.style.setProperty("--accent", theme.accent);
  if (theme.accentDark) root.style.setProperty("--nav", theme.accentDark);
  if (theme.highlight) root.style.setProperty("--highlight", theme.highlight);
  if (theme.danger) root.style.setProperty("--danger", theme.danger);
}

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[char]);
}

function escapeAttr(value) {
  return escapeHtml(value).replace(/`/g, "&#096;");
}

function icon(name) {
  const paths = {
    wrench: "<path d='m14.7 6.3 3-3a4.2 4.2 0 0 0-5.4 5.4L4 17v3h3l8.3-8.3a4.2 4.2 0 0 0 5.4-5.4l-3 3-3-3Z'/>",
    dashboard: "<rect x='3' y='3' width='7' height='7' rx='1'/><rect x='14' y='3' width='7' height='4' rx='1'/><rect x='14' y='11' width='7' height='10' rx='1'/><rect x='3' y='14' width='7' height='7' rx='1'/>",
    table: "<path d='M4 5h16v14H4z'/><path d='M4 10h16M10 5v14'/>",
    asset: "<path d='M5 8h14v10H5z'/><path d='M8 8V5h8v3M8 18v2m8-2v2M3 12h2m14 0h2'/>",
    work: "<path d='M4 7h16v13H4z'/><path d='M9 7V4h6v3M4 12h16M10 12v2h4v-2'/>",
    calendar: "<rect x='3' y='5' width='18' height='16' rx='2'/><path d='M16 3v4M8 3v4M3 10h18M8 14h2M14 14h2M8 18h2'/>",
    preventive: "<path d='M20 7v5h-5M4 17v-5h5'/><path d='M18.2 9A7 7 0 0 0 6.7 6.7L4 9m16 6-2.7 2.3A7 7 0 0 1 5.8 15'/><circle cx='12' cy='12' r='2'/>",
    "sidebar-collapse": "<rect x='3' y='4' width='18' height='16' rx='3'/><path d='M8 9v6'/>",
    "sidebar-expand": "<rect x='3' y='4' width='18' height='16' rx='3'/><path d='M9 4v16'/>",
    "chevron-left": "<path d='m15 18-6-6 6-6'/>",
    "chevron-right": "<path d='m9 18 6-6-6-6'/>",
    inspection: "<path d='M9 5h6l1 2h3v14H5V7h3l1-2Z'/><path d='m8 14 2 2 5-5'/>",
    parts: "<path d='M12 2v6M4.2 6.5l5.2 3M4.2 17.5l5.2-3M12 22v-6m7.8 1.5-5.2-3m5.2-8-5.2 3'/><circle cx='12' cy='12' r='4'/>",
    meter: "<path d='M4 18a8 8 0 1 1 16 0'/><path d='m12 15 4-5M6 18h12'/>",
    activity: "<path d='M3 12h4l2-7 4 14 2-7h6'/>",
    settings: "<circle cx='12' cy='12' r='3'/><path d='M19 12a7 7 0 0 0-.1-1l2-1.5-2-3.4-2.4 1a7 7 0 0 0-1.8-1L12.4 3H8.6l-.4 3a7 7 0 0 0-1.8 1L4 6 2 9.5 4 11a7 7 0 0 0 0 2l-2 1.5L4 18l2.4-1a7 7 0 0 0 1.8 1l.4 3h3.8l.4-3a7 7 0 0 0 1.8-1l2.4 1 2-3.5-2-1.5c.1-.3.1-.6.1-1Z'/>",
    shield: "<path d='M12 2 4 5v6c0 5 3.2 8.5 8 11 4.8-2.5 8-6 8-11V5l-8-3Z'/><path d='m9 12 2 2 4-4'/>",
    download: "<path d='M12 3v12m-5-5 5 5 5-5M5 21h14'/>",
    logout: "<path d='M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5M14 16l4-4-4-4M8 12h10'/>",
    upload: "<path d='M12 21V9m-5 5 5-5 5 5M5 3h14'/>",
    plus: "<path d='M12 5v14M5 12h14'/>",
    edit: "<path d='M4 20h4L19 9l-4-4L4 16v4Zm9-13 4 4'/>",
    archive: "<path d='M4 7h16M6 7v13h12V7M9 11h6M5 4h14v3H5z'/>",
    refresh: "<path d='M20 12a8 8 0 0 1-14 5M4 17h6v-6M4 12A8 8 0 0 1 18 7m2 0h-6v6'/>",
    check: "<path d='m5 12 4 4L19 6'/>",
    save: "<path d='M5 4h12l2 2v14H5zM8 4v6h8V4M8 20v-6h8v6'/>",
    close: "<path d='m6 6 12 12m0-12L6 18'/>",
    search: "<circle cx='11' cy='11' r='7'/><path d='m20 20-4-4'/>",
    filter: "<path d='M4 5h16l-6 7v6l-4 2v-8z'/>",
    arrow: "<path d='M5 12h14m-5-5 5 5-5 5'/>",
    external: "<path d='M14 4h6v6m0-6-9 9'/><path d='M19 13v7H4V5h7'/>",
    play: "<circle cx='12' cy='12' r='9'/><path d='m10 8 6 4-6 4Z'/>",
    alert: "<path d='M12 3 2 21h20L12 3Zm0 6v5m0 3v.1'/>",
    clock: "<circle cx='12' cy='12' r='9'/><path d='M12 7v5l3 2'/>",
    cost: "<circle cx='12' cy='12' r='9'/><path d='M15 8.5c-.6-.7-1.5-1-3-1-1.7 0-3 .8-3 2s1 1.8 3 2.2 3 1 3 2.3-1.3 2.2-3 2.2c-1.5 0-2.7-.4-3.4-1.2M12 5v14'/>",
    workflow: "<path d='M6 4v10a4 4 0 0 0 4 4h8'/><path d='m14 14 4 4-4 4'/>"
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${paths[name] || paths.table}</svg>`;
}
