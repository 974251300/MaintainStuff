import test from "node:test";
import assert from "node:assert/strict";
import { createDefaultState, createEntity, deleteEntity, exportSnapshot, importSnapshot, updateEntity } from "../server/domain.js";

test("device repair records can be created, edited, deleted and restored from backup", () => {
  const state = createDefaultState();
  const assetId = state.assets[0].id;
  const image = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=";
  const created = createEntity(state, "repairRecords", {
    assetId, title: "轴承异响", reportedDate: "2026-11-15", symptom: "运行时有异响",
    images: [{ src: image, note: "更换前的轴承" }]
  });
  assert.equal(created.ok, true, created.errors?.join("; "));
  assert.equal(state.repairRecords.length, 1);
  const id = state.repairRecords[0].id;
  assert.equal(state.repairRecords[0].assetId, assetId);
  assert.deepEqual(state.repairRecords[0].images, [{ src: image, note: "更换前的轴承" }]);

  const edited = updateEntity(state, "repairRecords", id, {
    repairDate: "2026-11-15", repairAction: "更换轴承", result: "已修复", followUp: "一周后复查",
    images: [{ src: image, note: "轴承拆下后的状态" }]
  });
  assert.equal(edited.ok, true, edited.errors?.join("; "));
  assert.equal(state.repairRecords[0].repairAction, "更换轴承");
  assert.equal(state.repairRecords[0].images[0].note, "轴承拆下后的状态");
  const snapshot = exportSnapshot(state);
  assert.equal(snapshot.schemaVersion, 3);
  assert.equal(snapshot.repairRecords.length, 1);
  assert.equal(deleteEntity(state, "repairRecords", id).ok, true);
  assert.equal(state.repairRecords.length, 0);
  assert.ok(state.activity.some((event) => event.action === "deleted repair record" && event.entityId === id));
  const restored = importSnapshot(state, snapshot);
  assert.equal(restored.ok, true, restored.errors?.join("; "));
  assert.equal(state.repairRecords[0].id, id);
  assert.equal(state.repairRecords[0].images[0].note, "轴承拆下后的状态");
});

test("repair image count, source and per-image note are validated", () => {
  const state = createDefaultState();
  const base = { assetId: state.assets[0].id, title: "测试维修", reportedDate: "2026-11-15", symptom: "测试" };
  const image = { src: "data:image/png;base64,AAAA", note: "现场照片" };
  assert.equal(createEntity(state, "repairRecords", { ...base, images: Array(9).fill(image) }).ok, false);
  assert.equal(createEntity(state, "repairRecords", { ...base, images: [{ src: "javascript:alert(1)", note: "不安全" }] }).ok, false);
  assert.equal(createEntity(state, "repairRecords", { ...base, images: [{ ...image, note: "长".repeat(501) }] }).ok, false);
  assert.equal(createEntity(state, "repairRecords", { ...base, images: [image] }).ok, true);
  assert.equal(updateEntity(state, "repairRecords", state.repairRecords[0].id, { images: [] }).ok, true);
  assert.deepEqual(state.repairRecords[0].images, []);
});

test("older backups without repair records remain importable", () => {
  const state = createDefaultState();
  const snapshot = exportSnapshot(state);
  snapshot.schemaVersion = 2;
  delete snapshot.repairRecords;
  const imported = importSnapshot(state, snapshot);
  assert.equal(imported.ok, true, imported.errors?.join("; "));
  assert.deepEqual(state.repairRecords, []);
});
