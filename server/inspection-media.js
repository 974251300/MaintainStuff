import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { dataFilePath } from "./store.js";

const inspectionPhotoId = /^[a-f0-9]{64}$/;

function mimeOf(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))) return "image/png";
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return "image/jpeg";
  if (bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  return "";
}

function mediaError(message) {
  return Object.assign(new Error(message), { status: 400, publicMessage: message });
}

export function parseInspectionPhoto(src) {
  const match = typeof src === "string" && src.length <= 7_000_000 && /^data:(image\/(?:webp|png|jpeg));base64,([a-zA-Z0-9+/]+={0,2})$/.exec(src);
  if (!match) throw mediaError("点检照片格式不支持，或压缩后超过 5 MB。");
  const bytes = Buffer.from(match[2], "base64");
  const mime = mimeOf(bytes);
  if (bytes.length > 5 * 1024 * 1024 || mime !== match[1]) throw mediaError("点检照片文件无效，或压缩后超过 5 MB。");
  return { id: createHash("sha256").update(bytes).digest("hex"), bytes, mime };
}

function photoPath(id) {
  if (!inspectionPhotoId.test(id)) throw mediaError("点检照片编号无效。");
  return path.join(`${dataFilePath()}.inspection-media`, id);
}

export async function readInspectionPhoto(id) {
  const bytes = await readFile(photoPath(id));
  const mime = mimeOf(bytes);
  if (!mime) throw new Error("Invalid inspection photo on disk");
  return { bytes, mime };
}

export async function writeInspectionPhotos(photos) {
  for (const { id, bytes } of photos.values()) {
    const file = photoPath(id);
    await mkdir(path.dirname(file), { recursive: true });
    const temp = `${file}.${process.pid}.tmp`;
    await writeFile(temp, bytes);
    await rename(temp, file);
  }
}

export function inspectionPhotoIds(state) {
  const ids = new Set();
  for (const asset of state.assets || []) for (const item of asset.inspectionTemplate?.items || []) {
    for (const photo of item.referencePhotos || []) ids.add(photo.id);
  }
  for (const record of state.inspections || []) for (const item of record.inspectionAnswers || []) {
    for (const photo of [...(item.referencePhotos || []), ...(item.photos || [])]) ids.add(photo.id);
  }
  return ids;
}

export function prepareInspectionPhotos(items, field, limit, allowed = new Set()) {
  const media = new Map();
  if (!Array.isArray(items) || items.length > 30) throw mediaError("点检项目最多 30 项。");
  const prepared = items.map((item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) throw mediaError("点检项目格式无效。");
    const photos = item[field] ?? [];
    if (!Array.isArray(photos) || photos.length > limit) throw mediaError(`每项最多 ${limit} 张图片。`);
    return { ...item, [field]: photos.map((photo) => {
      const note = typeof photo?.note === "string" ? photo.note.trim() : "";
      if (photo?.id && allowed.has(photo.id)) return { id: photo.id, note };
      const upload = parseInspectionPhoto(photo?.src);
      media.set(upload.id, upload);
      return { id: upload.id, note };
    }) };
  });
  return { items: prepared, media };
}

export async function restoreInspectionPhotos(state, bundle) {
  const media = new Map();
  for (const id of inspectionPhotoIds(state)) {
    if (bundle && Object.hasOwn(bundle, id)) {
      const photo = parseInspectionPhoto(bundle[id]);
      if (photo.id !== id) throw mediaError("备份中的点检照片校验失败。");
      media.set(id, photo);
    } else {
      try { await readInspectionPhoto(id); }
      catch { throw mediaError("备份缺少点检照片，请使用包含照片的完整备份。"); }
    }
  }
  await writeInspectionPhotos(media);
}
