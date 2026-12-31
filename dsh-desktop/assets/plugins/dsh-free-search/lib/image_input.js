// 图片输入与校验：以图搜图各引擎（DeepSeek / 百度识图 / trace.moe）共用。
//
// 输入形态统一成三种：http(s) URL、本地图片文件、base64（data URL 会剥掉前缀）。
// 本地文件与 base64 先按文件头识别格式与尺寸，避免把不支持的文件发给远端。
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const IMAGE_SEARCH_MAX_BYTES = 32 * 1024 * 1024;
export const IMAGE_SEARCH_URL_MAX_CHARS = 8192;
export const IMAGE_SEARCH_MIN_SIDE = 10;
export const IMAGE_SEARCH_MAX_SIDE = 8192;

const MIB = 1024 * 1024;

/** 按文件头识别格式与尺寸（JPEG / PNG / GIF / WebP）。不认识的格式返回 null。 */
export function sniffImage(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  // PNG：8 字节签名 + IHDR（宽高在 16/20 的大端 uint32）
  if (
    buffer.length >= 24 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return { mime: "image/png", width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20) };
  }
  // GIF：GIF87a / GIF89a，宽高在 6/8 的小端 uint16
  const gifHead = buffer.toString("ascii", 0, 6);
  if (gifHead === "GIF87a" || gifHead === "GIF89a") {
    return { mime: "image/gif", width: buffer.readUInt16LE(6), height: buffer.readUInt16LE(8) };
  }
  // JPEG：扫描段直到 SOF（C0–CF，去掉 C4/C8/CC），宽高在 SOF 段里
  if (buffer[0] === 0xff && buffer[1] === 0xd8) {
    let i = 2;
    while (i + 3 < buffer.length) {
      if (buffer[i] !== 0xff) {
        i += 1;
        continue;
      }
      const marker = buffer[i + 1];
      if (marker === 0xff) {
        i += 1;
        continue;
      }
      if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
        i += 2;
        continue;
      }
      if (marker === 0xd9 || marker === 0xda) break;
      if (i + 4 > buffer.length) break;
      const length = buffer.readUInt16BE(i + 2);
      if (length < 2) break;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        if (i + 9 > buffer.length) break;
        return { mime: "image/jpeg", height: buffer.readUInt16BE(i + 5), width: buffer.readUInt16BE(i + 7) };
      }
      i += 2 + length;
    }
    return { mime: "image/jpeg", width: 0, height: 0 };
  }
  // WebP：RIFF....WEBP，三种块各自编码宽高
  if (buffer.length >= 16 && buffer.toString("ascii", 0, 4) === "RIFF" && buffer.toString("ascii", 8, 12) === "WEBP") {
    const chunk = buffer.toString("ascii", 12, 16);
    if (chunk === "VP8X" && buffer.length >= 30) {
      const width = 1 + (buffer[24] | (buffer[25] << 8) | (buffer[26] << 16));
      const height = 1 + (buffer[27] | (buffer[28] << 8) | (buffer[29] << 16));
      return { mime: "image/webp", width, height };
    }
    if (chunk === "VP8 " && buffer.length >= 30) {
      const width = buffer.readUInt16LE(26) & 0x3fff;
      const height = buffer.readUInt16LE(28) & 0x3fff;
      return { mime: "image/webp", width, height };
    }
    if (chunk === "VP8L" && buffer.length >= 25) {
      const bits = buffer.readUInt32LE(21);
      const width = 1 + (bits & 0x3fff);
      const height = 1 + ((bits >> 14) & 0x3fff);
      return { mime: "image/webp", width, height };
    }
    return { mime: "image/webp", width: 0, height: 0 };
  }
  return null;
}

/** 尺寸必须在 API 支持的单边 10–8192 像素内；读不出尺寸（0）时交给远端判定。 */
export function assertImageSides(info, label = "image") {
  const { width, height } = info ?? {};
  if (!width || !height) return;
  if (
    width < IMAGE_SEARCH_MIN_SIDE || height < IMAGE_SEARCH_MIN_SIDE ||
    width > IMAGE_SEARCH_MAX_SIDE || height > IMAGE_SEARCH_MAX_SIDE
  ) {
    throw new Error(
      `${label} is ${width}x${height}; each side must be between ${IMAGE_SEARCH_MIN_SIDE} and ${IMAGE_SEARCH_MAX_SIDE} pixels`,
    );
  }
}

/** 图片地址：http/https、带 host、不带账号密码、不超过 8192 字符。 */
export function resolveImageUrl(value) {
  const raw = String(value ?? "").trim();
  if (raw === "") throw new Error("image URL is empty");
  if (raw.length > IMAGE_SEARCH_URL_MAX_CHARS) {
    throw new Error(`image URL is too long (${raw.length} chars, max ${IMAGE_SEARCH_URL_MAX_CHARS})`);
  }
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("image must be an http(s) URL, an existing local image file, or base64 data");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("image URL must be http(s)");
  }
  if (!url.hostname) throw new Error("image URL must include a host");
  if (url.username !== "" || url.password !== "") {
    throw new Error("image URL must not carry a username or password");
  }
  return { url: url.toString() };
}

/** 纯 Base64（不接受 data: 前缀；这里顺手剥掉，方便调用方直接传 data URL）。 */
export function resolveImageBase64(value) {
  const clean = String(value ?? "").replace(/\s+/g, "");
  if (clean === "" || !/^[A-Za-z0-9+/]+={0,2}$/.test(clean)) {
    throw new Error("image base64 is not valid standard base64");
  }
  const padding = clean.endsWith("==") ? 2 : clean.endsWith("=") ? 1 : 0;
  const bytes = Math.floor((clean.length * 3) / 4) - padding;
  if (bytes > IMAGE_SEARCH_MAX_BYTES) {
    throw new Error(`image is too large (${(bytes / MIB).toFixed(1)} MiB, max 32 MiB)`);
  }
  const buffer = Buffer.from(clean, "base64");
  const info = sniffImage(buffer);
  if (!info) throw new Error("unsupported image format (use JPEG, PNG, GIF or WebP)");
  assertImageSides(info);
  return { base64: clean, meta: { ...info, bytes } };
}

/** 本地文件：先 stat 再读，限制 32 MiB，按文件头校验格式与尺寸。 */
export function resolveImageFile(filePath, stat) {
  const info = stat ?? fs.statSync(filePath);
  if (info.size > IMAGE_SEARCH_MAX_BYTES) {
    throw new Error(`image file is too large (${(info.size / MIB).toFixed(1)} MiB, max 32 MiB)`);
  }
  const buffer = fs.readFileSync(filePath);
  const sniffed = sniffImage(buffer);
  if (!sniffed) throw new Error("unsupported image format (use JPEG, PNG, GIF or WebP)");
  assertImageSides(sniffed);
  return { base64: buffer.toString("base64"), meta: { ...sniffed, bytes: buffer.length, file: filePath } };
}

/**
 * 把参数里的 `image` 归一成 { url } 或 { base64, meta }。
 * 接受：http(s) URL、本地图片路径（支持 ~）、data:image/...;base64 或纯 base64。
 */
export function resolveImageInput(image) {
  const raw = typeof image === "string" ? image.trim() : "";
  if (raw === "") throw new Error("image is required: pass an http(s) image URL, a local image file path, or base64");
  if (/^data:image\/[a-z0-9.+-]+;base64,/i.test(raw)) {
    return resolveImageBase64(raw.slice(raw.indexOf(",") + 1));
  }
  if (/^https?:\/\//i.test(raw)) return resolveImageUrl(raw);
  const filePath = raw.startsWith("~") ? path.join(os.homedir(), raw.slice(1)) : raw;
  let stat = null;
  try {
    stat = fs.statSync(filePath);
  } catch {
    stat = null;
  }
  if (stat !== null && stat.isFile()) return resolveImageFile(filePath, stat);
  const compact = raw.replace(/\s+/g, "");
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(compact) && compact.length >= 16) {
    try {
      return resolveImageBase64(compact);
    } catch (error) {
      // 解码出来不是图片：按「既不是 URL 也不是文件」处理，别把普通单词报成图片格式错误。
      if (!/unsupported image format/.test(String(error?.message ?? ""))) throw error;
    }
  }
  throw new Error("image must be an http(s) URL, an existing local image file, or base64 data");
}
