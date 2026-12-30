import test from "node:test";
import assert from "node:assert/strict";
import { createDefaultState, purgeAsset, exportSnapshot, importSnapshot, addActivity } from "../server/domain.js";
import { assetRemovalCounts } from "../public/contracts.js";

test("asset purge preserves parts, unrelated rows and restorable audit history", () => {
  const state = createDefaultState();
  const order = state.workOrders[0];
  const asset = state.assets.find(row => row.id === order.assetId);
  addActivity(state, "created", "workOrders", order.id);
  const counts = assetRemovalCounts(state, asset);
  const parts = structuredClone(state.parts);
  const remaining = state.workOrders.filter(row => row.assetId !== asset.id);
  const input = { name: asset.name, assetTag: asset.assetTag, counts };
  assert.equal(purgeAsset(state, asset, { ...input, counts: {} }).ok, false);
  assert.equal(purgeAsset(state, asset, input).ok, true);
  assert.deepEqual(state.parts, parts);
  assert.deepEqual(state.workOrders, remaining);
  const restored = importSnapshot(createDefaultState(), exportSnapshot(state));
  assert.ok(restored.ok, restored.errors?.join("; "));
});
