import { APP_CONFIG } from "./config.js";
import { isPermissionLevel } from "../public/contracts.js";

export function normalizeAccessScope(input) {
  const text = (value) => typeof value === "string" ? value.trim() : "";
  const factories = [...new Set((Array.isArray(input?.factories) ? input.factories : []).map(text).filter((name) => name && name.length <= 80))];
  const workshops = (Array.isArray(input?.workshops) ? input.workshops : [])
    .map((entry) => ({ factory: text(entry?.factory), workshop: text(entry?.workshop) }))
    .filter((entry) => entry.factory && entry.workshop && entry.factory.length <= 80 && entry.workshop.length <= 80);
  return { factories, workshops: workshops.filter((entry, index) => workshops.findIndex((item) => item.factory === entry.factory && item.workshop === entry.workshop) === index && !factories.includes(entry.factory)) };
}

export function validAccessScope(input) {
  if (!input || typeof input !== "object" || !Array.isArray(input.factories) || !Array.isArray(input.workshops)) return false;
  if (input.factories.length > 100 || input.workshops.length > 500) return false;
  if (input.factories.some((value) => typeof value !== "string" || !value.trim() || value.trim().length > 80)) return false;
  return !input.workshops.some((entry) => !entry || typeof entry !== "object" || typeof entry.factory !== "string" || typeof entry.workshop !== "string" || !entry.factory.trim() || !entry.workshop.trim() || entry.factory.trim().length > 80 || entry.workshop.trim().length > 80);
}

export function scopeExistsOnAssets(state, input) {
  const assets = (state.assets || []).filter((asset) => !asset.archivedAt && asset.factory && asset.workshop);
  const scope = normalizeAccessScope(input);
  return scope.factories.every((factory) => assets.some((asset) => asset.factory === factory)) &&
    scope.workshops.every(({ factory, workshop }) => assets.some((asset) => asset.factory === factory && asset.workshop === workshop));
}

export function levelOutranks(actor, target) {
  return isPermissionLevel(actor) && isPermissionLevel(target) && BigInt(actor.slice(1)) < BigInt(target.slice(1));
}

export function scopeContains(scope, factory, workshop) {
  const normalized = normalizeAccessScope(scope);
  return Boolean(factory && workshop && (normalized.factories.includes(factory) || normalized.workshops.some((item) => item.factory === factory && item.workshop === workshop)));
}

export function scopeCovers(actorScope, targetScope) {
  const target = normalizeAccessScope(targetScope);
  const actor = normalizeAccessScope(actorScope);
  return target.factories.every((factory) => actor.factories.includes(factory)) &&
    target.workshops.every((entry) => scopeContains(actor, entry.factory, entry.workshop));
}

export function canAccessAsset(identity, asset) {
  if (identity?.systemOwner || String(identity?.userId || "").startsWith("proxy:")) return true;
  return scopeContains(identity?.accessScope, asset?.factory, asset?.workshop);
}

export function canAccessRecord(state, identity, collectionKey, row, mode = "read") {
  if (identity?.systemOwner || String(identity?.userId || "").startsWith("proxy:")) return true;
  if (!row) return false;
  if (collectionKey === "assets") return canAccessAsset(identity, row);
  if (collectionKey === "parts") {
    const links = (state.assetSpareParts || []).filter((item) => item.partId === row.id);
    if (!links.length) return true; // Unassigned catalog entries remain available for linking.
    const visibility = links.map((link) => canAccessAsset(identity, state.assets.find((asset) => asset.id === link.assetId)));
    return mode === "write" ? visibility.every(Boolean) : visibility.some(Boolean);
  }
  if (row.assetId) return canAccessAsset(identity, state.assets.find((asset) => asset.id === row.assetId));
  return false;
}

export function scopeState(state, identity, includeWriteHints = false) {
  if (identity?.systemOwner || String(identity?.userId || "").startsWith("proxy:")) return state;
  const scoped = { ...state };
  for (const collection of APP_CONFIG.collections) {
    const visible = (state[collection.key] || []).filter((row) => canAccessRecord(state, identity, collection.key, row));
    scoped[collection.key] = includeWriteHints && collection.key === "parts"
      ? visible.map((row) => ({ ...row, scopeWritable: canAccessRecord(state, identity, "parts", row, "write") }))
      : visible;
  }
  const ids = Object.fromEntries(APP_CONFIG.collections.map((collection) => [collection.key, new Set(scoped[collection.key].map((row) => row.id))]));
  scoped.activity = (state.activity || []).filter((event) => ids[event.entityType]?.has(event.entityId));
  return scoped;
}
