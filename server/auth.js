import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { ALL_PERMISSIONS, defaultPermissionsForRole, hasPermission, isPermissionLevel, normalizePersistedPermissions } from "../public/contracts.js";
import { levelOutranks, normalizeAccessScope, scopeCovers, scopeExistsOnAssets, validAccessScope } from "./scope.js";

const LEGACY_LEVEL_ROLE = Object.freeze({ A1: "Administrator", A2: "Maintenance manager", A3: "Planner", A4: "Technician", A5: "Viewer" });
const SESSION_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const challenges = new Map();

export function authStatus(state) {
  const challenge = createChallenge();
  return { bootstrapRequired: !hasSystemOwner(state), challenge, registrationFields: ["realName", "username", "password", "confirmPassword"] };
}

export function bootstrapOwner(state, input) {
  if (hasSystemOwner(state)) return failure("系统已经完成初始化。");
  const validation = validateRegistration(input);
  if (!validation.ok) return validation;
  const user = makeUser(validation.value, "A4", "active", true);
  state.users ||= [];
  if (findUser(state, user.username)) return failure("账号名已经被使用。");
  state.users.push(user);
  return success({ user: identityFor(user, state), token: createSession(state, user) }, 201);
}

export function registerUser(state, input) {
  if (!(state.users || []).length) return failure("请先创建系统所有者账号。", 409);
  const validation = validateRegistration(input);
  if (!validation.ok) return validation;
  const existing = findUser(state, validation.value.username);
  if (existing && !["rejected", "removed"].includes(existing.status)) return failure("账号名已经被使用。");
  const challenge = verifyChallenge(input?.challengeId, input?.challengeAnswer);
  if (!challenge.ok) return challenge;
  const user = makeUser(validation.value, "A5", "pending");
  if (existing) Object.assign(existing, { ...user, id: existing.id, createdAt: existing.createdAt });
  else state.users.push(user);
  return success({ status: "pending", message: "申请已提交，等待管理员审批。" }, 201);
}

export function loginUser(state, input) {
  const user = findUser(state, input?.username);
  const candidate = passwordDigest(String(input?.password || ""), user?.passwordSalt || randomBytes(16).toString("hex"));
  const expected = Buffer.from(user?.passwordHash || "0".repeat(128), "hex");
  const actual = Buffer.from(candidate, "hex");
  if (!user || expected.length !== actual.length || !timingSafeEqual(expected, actual)) return failure("账号名或密码不正确。", 401);
  if (user.status === "pending") return failure("账号正在等待管理员审批。", 403);
  if (user.status === "disabled") return failure("身份已被冻结。", 403);
  if (user.status !== "active") return failure("账号已被删除或拒绝。", 403);
  user.lastLoginAt = new Date().toISOString();
  user.updatedAt = user.lastLoginAt;
  return success({ user: identityFor(user, state), token: createSession(state, user) });
}

export function logoutUser(state, token) {
  const hash = tokenHash(token);
  state.authSessions = (state.authSessions || []).filter((item) => item.tokenHash !== hash);
  return success({ ok: true });
}

export function resolveSession(state, token) {
  if (!token) return null;
  const now = Date.now();
  state.authSessions = (state.authSessions || []).filter((item) => Date.parse(item.expiresAt) > now);
  const session = state.authSessions.find((item) => item.tokenHash === tokenHash(token));
  if (!session) return null;
  const user = (state.users || []).find((item) => item.id === session.userId && item.status === "active");
  return user ? identityFor(user, state) : null;
}

export function listUsers(state) {
  return (state.users || []).map(publicUser);
}

export function manageableUsers(state, actor) {
  if (actor.systemOwner) return listUsers(state);
  if (!hasPermission(actor, "manage:users")) return [];
  return (state.users || []).filter((user) => ["active", "disabled"].includes(user.status) && !user.systemOwner && levelOutranks(actor.level, user.level) && scopeCovers(actor.accessScope, user.accessScope)).map(publicUser);
}

export function approveUser(state, id, input, actor) {
  if (!actor.systemOwner) return failure("目前只有系统所有者可以审批账号。", 403);
  const user = (state.users || []).find((item) => item.id === id);
  if (!user || user.status !== "pending") return failure("待审批申请不存在。", 404);
  const level = String(input?.level || "");
  if (!isPermissionLevel(level) || !Array.isArray(state.permissionProfiles?.[level])) return failure("请选择已创建的权限身份。");
  if (!validAccessScope(input?.accessScope)) return failure("请为账号选择厂区或车间范围。");
  const accessScope = normalizeAccessScope(input.accessScope);
  if (!accessScope.factories.length && !accessScope.workshops.length) return failure("至少分配一个厂区或车间。");
  if (!scopeExistsOnAssets(state, accessScope)) return failure("只能分配当前在用设备所在的厂区或车间。");
  user.level = level;
  user.role = LEGACY_LEVEL_ROLE[level] || "Viewer";
  user.status = "active";
  user.permissions = [];
  user.accessScope = accessScope;
  user.approvedBy = actor.userId;
  user.approvedAt = new Date().toISOString();
  user.updatedAt = user.approvedAt;
  return success(publicUser(user));
}

export function rejectUser(state, id, actor) {
  if (!actor.systemOwner) return failure("只有系统所有者可以拒绝申请。", 403);
  const user = (state.users || []).find((item) => item.id === id && item.status === "pending");
  if (!user) return failure("待审批申请不存在。", 404);
  user.status = "rejected";
  user.updatedAt = new Date().toISOString();
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "rejected account application", entityType: "workspace", entityId: state.workspace.id, metadata: { account: user.username }, createdAt: user.updatedAt });
  return success(publicUser(user));
}

export function changeUserLevel(state, id, input, actor) {
  if (!actor.systemOwner) return failure("只有系统所有者可以调整账号身份。", 403);
  const user = (state.users || []).find((item) => item.id === id);
  if (!user || user.status !== "active") return failure("已启用账号不存在。", 404);
  if (user.systemOwner) return failure("系统所有者的显示身份不能在这里修改。", 403);
  const level = String(input?.level || "");
  if (!isPermissionLevel(level) || !Array.isArray(state.permissionProfiles?.[level])) return failure("请选择已创建的权限身份。");
  if (user.level === level) return success(publicUser(user));
  const previousLevel = user.level;
  user.level = level;
  user.role = LEGACY_LEVEL_ROLE[level] || "Viewer";
  user.updatedAt = new Date().toISOString();
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "changed account identity", entityType: "workspace", entityId: state.workspace.id, metadata: { account: user.username, from: previousLevel, to: level }, createdAt: user.updatedAt });
  return success(publicUser(user));
}

export function changeUserScope(state, id, input, actor) {
  if (!actor.systemOwner) return failure("只有系统所有者可以调整管理范围。", 403);
  const user = (state.users || []).find((item) => item.id === id && item.status === "active" && !item.systemOwner);
  if (!user) return failure("已启用账号不存在。", 404);
  if (!validAccessScope(input?.accessScope)) return failure("管理范围格式不正确。");
  const next = normalizeAccessScope(input.accessScope);
  if (!next.factories.length && !next.workshops.length) return failure("至少分配一个厂区或车间。");
  if (!scopeExistsOnAssets(state, next)) return failure("只能分配当前在用设备所在的厂区或车间。");
  const previous = normalizeAccessScope(user.accessScope);
  user.accessScope = next;
  user.updatedAt = new Date().toISOString();
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "changed account scope", entityType: "workspace", entityId: state.workspace.id, metadata: { account: user.username, from: previous, to: next }, createdAt: user.updatedAt });
  return success(publicUser(user));
}

export function removeUser(state, id, actor) {
  const checked = checkAccountAction(state, id, actor);
  if (!checked.ok) return checked;
  const user = checked.value;
  user.status = "removed";
  user.passwordSalt = "";
  user.passwordHash = "";
  user.permissions = [];
  user.updatedAt = new Date().toISOString();
  state.authSessions = (state.authSessions || []).filter((session) => session.userId !== user.id);
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "removed account", entityType: "workspace", entityId: state.workspace.id, metadata: { account: user.username, level: user.level, accessScope: user.accessScope }, createdAt: user.updatedAt });
  return success(publicUser(user));
}

export function disableUser(state, id, actor) {
  const checked = checkAccountAction(state, id, actor);
  if (!checked.ok) return checked;
  const user = checked.value;
  if (user.status !== "active") return failure("账号已被冻结。", 409);
  user.status = "disabled";
  user.updatedAt = new Date().toISOString();
  state.authSessions = (state.authSessions || []).filter((session) => session.userId !== user.id);
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "disabled account", entityType: "workspace", entityId: state.workspace.id, metadata: { account: user.username }, createdAt: user.updatedAt });
  return success(publicUser(user));
}

export function restoreUser(state, id, actor) {
  const checked = checkAccountAction(state, id, actor);
  if (!checked.ok) return checked;
  const user = checked.value;
  if (user.status !== "disabled") return failure("账号没有被冻结。", 409);
  user.status = "active";
  user.updatedAt = new Date().toISOString();
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "restored account", entityType: "workspace", entityId: state.workspace.id, metadata: { account: user.username }, createdAt: user.updatedAt });
  return success(publicUser(user));
}

function checkAccountAction(state, id, actor) {
  if (!actor.systemOwner && !hasPermission(actor, "manage:users")) return failure("当前身份没有管理账号的权限。", 403);
  const user = (state.users || []).find((item) => item.id === id && ["active", "disabled"].includes(item.status));
  if (!user) return failure("可管理账号不存在。", 404);
  if (user.systemOwner || user.id === actor.userId) return failure("不能操作系统所有者或自己。", 403);
  if (!actor.systemOwner && (!levelOutranks(actor.level, user.level) || !scopeCovers(actor.accessScope, user.accessScope))) return failure("只能管理等级更低且范围在自己权限内的账号。", 403);
  return success(user);
}

export function identityFor(user, state) {
  const profile = Array.isArray(state?.permissionProfiles?.[user.level]) ? state.permissionProfiles[user.level] : defaultPermissionsForRole(user.role);
  const effectivePermissions = user.systemOwner ? [...ALL_PERMISSIONS] : normalizePersistedPermissions([...profile, ...(user.permissions || [])]).filter((item) => ALL_PERMISSIONS.includes(item));
  return { userId: user.id, userName: user.realName, username: user.username, level: user.level, role: user.role, effectivePermissions, accessScope: normalizeAccessScope(user.accessScope), systemOwner: Boolean(user.systemOwner) };
}

export function updatePermissionProfile(state, level, input, actor) {
  if (!actor.systemOwner) return failure("只有系统所有者可以修改权限身份。", 403);
  if (!isPermissionLevel(level) || !Array.isArray(state.permissionProfiles?.[level])) return failure("权限身份不存在。", 404);
  if (!Array.isArray(input?.permissions) || input.permissions.some((item) => !ALL_PERMISSIONS.includes(item))) return failure("权限列表包含无效项目。");
  if (input.remark !== undefined && (typeof input.remark !== "string" || input.remark.trim().length > 500)) return failure("身份备注不能超过 500 字。");
  const previous = normalizePersistedPermissions(state.permissionProfiles[level]);
  const next = [...new Set([...input.permissions, ...previous.filter((item) => !ALL_PERMISSIONS.includes(item))])];
  const previousRemark = state.permissionProfileNotes?.[level] || "";
  const remark = input.remark === undefined ? previousRemark : input.remark.trim();
  state.permissionProfiles ||= {};
  state.permissionProfileNotes ||= {};
  state.permissionProfiles[level] = next;
  state.permissionProfileNotes[level] = remark;
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "updated permission profile", entityType: "workspace", entityId: state.workspace.id, metadata: { level, added: next.filter((item) => !previous.includes(item)), removed: previous.filter((item) => !next.includes(item)), remarkChanged: remark !== previousRemark }, createdAt: new Date().toISOString() });
  return success({ level, permissions: next, remark });
}

export function createPermissionProfile(state, input, actor) {
  if (!actor.systemOwner) return failure("只有系统所有者可以新增权限身份。", 403);
  const level = String(input?.level || "").trim().toUpperCase();
  if (!isPermissionLevel(level)) return failure("身份编号应为大写字母加正整数，最多 12 位数字。");
  state.permissionProfiles ||= {};
  if (Object.hasOwn(state.permissionProfiles, level)) return failure("这个身份编号已经存在。", 409);
  if (Object.keys(state.permissionProfiles).length >= 200) return failure("权限身份数量已达上限。", 409);
  state.permissionProfiles[level] = [];
  state.permissionProfileNotes ||= {};
  state.permissionProfileNotes[level] = "";
  state.activity.unshift({ id: `act_${randomBytes(12).toString("hex")}`, actor: actor.userName, action: "created permission profile", entityType: "workspace", entityId: state.workspace.id, metadata: { level }, createdAt: new Date().toISOString() });
  return success({ level, permissions: [], remark: "" }, 201);
}

export function sessionCookie(token, req) {
  const secure = Boolean(req.socket?.encrypted) || String(req.headers?.["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
  return `maintainstuff_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_AGE_MS / 1000)}${secure ? "; Secure" : ""}`;
}

export function clearSessionCookie(req) {
  const secure = Boolean(req.socket?.encrypted) || String(req.headers?.["x-forwarded-proto"] || "").split(",")[0].trim() === "https";
  return `maintainstuff_session=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? "; Secure" : ""}`;
}

export function readSessionToken(req) {
  const cookies = String(req.headers?.cookie || "").split(";");
  for (const cookie of cookies) {
    const [name, ...value] = cookie.trim().split("=");
    if (name === "maintainstuff_session") return decodeURIComponent(value.join("="));
  }
  return "";
}

function validateRegistration(input) {
  const realName = String(input?.realName || "").trim();
  const username = String(input?.username || "").trim().toLowerCase();
  const password = String(input?.password || "");
  const errors = [];
  if (realName.length < 2 || realName.length > 50) errors.push("真实姓名需要填写 2–50 个字符。");
  if (!/^[a-z0-9][a-z0-9._-]{2,31}$/.test(username)) errors.push("账号名需要 3–32 位，只能使用字母、数字、点、下划线或短横线。");
  if (password.length < 8 || password.length > 128) errors.push("密码需要 8–128 位。");
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) errors.push("密码至少包含一个字母和一个数字。");
  if (password !== String(input?.confirmPassword || "")) errors.push("两次输入的密码不一致。");
  return errors.length ? { ok: false, status: 400, errors } : success({ realName, username, password });
}

function makeUser(value, level, status, systemOwner = false) {
  const salt = randomBytes(16).toString("hex");
  const now = new Date().toISOString();
  return { id: `usr_${randomBytes(12).toString("hex")}`, realName: value.realName, username: value.username, passwordSalt: salt, passwordHash: passwordDigest(value.password, salt), level, role: systemOwner ? "Administrator" : LEGACY_LEVEL_ROLE[level] || "Viewer", permissions: [], accessScope: { factories: [], workshops: [] }, systemOwner, status, createdAt: now, updatedAt: now, approvedAt: systemOwner ? now : null, approvedBy: systemOwner ? "self" : null, lastLoginAt: null };
}

function createSession(state, user) {
  const token = randomBytes(32).toString("base64url");
  const now = Date.now();
  state.authSessions ||= [];
  state.authSessions.push({ id: `ses_${randomBytes(10).toString("hex")}`, tokenHash: tokenHash(token), userId: user.id, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + SESSION_AGE_MS).toISOString() });
  return token;
}

function createChallenge() {
  for (const [key, value] of challenges) if (value.expiresAt < Date.now()) challenges.delete(key);
  while (challenges.size >= 2000) challenges.delete(challenges.keys().next().value);
  const digits = Array.from({ length: 5 }, () => String(2 + Math.floor(Math.random() * 8))).join("");
  const id = randomBytes(12).toString("hex");
  challenges.set(id, { answer: digits, expiresAt: Date.now() + 10 * 60 * 1000 });
  return { id, image: `data:image/svg+xml;base64,${Buffer.from(challengeSvg(digits)).toString("base64")}` };
}

function challengeSvg(digits) {
  const glyphs = {
    2: ["11110", "00001", "00001", "01110", "10000", "10000", "11111"],
    3: ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
    4: ["10010", "10010", "10010", "11111", "00010", "00010", "00010"],
    5: ["11111", "10000", "10000", "11110", "00001", "00001", "11110"],
    6: ["01111", "10000", "10000", "11110", "10001", "10001", "01110"],
    7: ["11111", "00001", "00010", "00100", "00100", "01000", "01000"],
    8: ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
    9: ["01110", "10001", "10001", "01111", "00001", "00001", "11110"]
  };
  const paths = [...digits].map((digit, index) => {
    const x = 13 + index * 40 + Math.floor(Math.random() * 5);
    const y = 8 + Math.floor(Math.random() * 6);
    const blocks = glyphs[digit].flatMap((row, rowIndex) => [...row].flatMap((cell, column) => cell === "1" ? [`M${x + column * 5} ${y + rowIndex * 5}h4v4h-4z`] : []));
    return `<path d="${blocks.join("")}" fill="#183c33"/>`;
  });
  const noise = Array.from({ length: 9 }, () => `<path d="M${Math.floor(Math.random() * 210)} ${Math.floor(Math.random() * 55)}l${15 + Math.floor(Math.random() * 35)} ${-12 + Math.floor(Math.random() * 25)}" stroke="#9cbbb0" stroke-width="1"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="226" height="56" viewBox="0 0 226 56"><rect width="226" height="56" rx="7" fill="#eff6f2"/>${noise.join("")}${paths.join("")}</svg>`;
}

function verifyChallenge(id, answer) {
  const challenge = challenges.get(String(id || ""));
  challenges.delete(String(id || ""));
  if (!challenge || challenge.expiresAt < Date.now() || String(answer || "").trim() !== challenge.answer) return failure("验证码不正确或已过期，请换一张后重试。");
  return success(true);
}

function publicUser(user) {
  const { passwordSalt: _salt, passwordHash: _hash, ...value } = user;
  return value;
}
function findUser(state, username) { return (state.users || []).find((item) => item.username === String(username || "").trim().toLowerCase()); }
function hasSystemOwner(state) { return (state.users || []).some((user) => user?.systemOwner && user?.status === "active"); }
function passwordDigest(password, salt) { return scryptSync(password, salt, 64).toString("hex"); }
function tokenHash(token) { return createHash("sha256").update(String(token || "")).digest("hex"); }
function success(value, status = 200) { return { ok: true, value, status }; }
function failure(message, status = 400) { return { ok: false, status, errors: [message] }; }

