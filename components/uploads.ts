import { File, FileArchive, FileBox, FileImage, FileVideo, ScanLine, Sparkles, type LucideIcon } from "lucide-react";
import { accountRequest } from "./AccountAuth";

/** An icon for what a capture file holds, from its extension. */
export function fileIcon(name: string): LucideIcon {
  const extension = name.split(".").pop()?.toLowerCase() ?? "";
  if (/^(e57|las|laz|pts|ptx|xyz|rcp|rcs|fls|lsproj)$/.test(extension)) return ScanLine;
  if (/^(ply|splat|ksplat|spz|sog|spark)$/.test(extension)) return Sparkles;
  if (/^(jpe?g|png|heic|heif|webp|tiff?|dng|insp|exr|hdr)$/.test(extension)) return FileImage;
  if (/^(mp4|mov|m4v|insv|360|avi|mkv|webm)$/.test(extension)) return FileVideo;
  if (/^(zip|tar|gz|tgz|7z|rar)$/.test(extension)) return FileArchive;
  if (/^(glb|gltf|obj|fbx|usdz?|stl|dae|3ds|mtl)$/.test(extension)) return FileBox;
  return File;
}

/** A file chosen or dropped, with its path inside a dropped folder (or just its name). */
export type PickedFile = { file: File; path: string };

export type Transfer = {
  key: string; name: string; size: number; sent: number;
  state: "waiting" | "uploading" | "retrying" | "done" | "failed"; error?: string;
  /** Where hosting starts, when the failure is something a free preview does not cover (more files or bytes than it holds, or its window ended). */
  gate?: string;
  /** The server's record, once the upload has started. */
  uploadId?: string;
  /** The browser can no longer read the file it was given, so only choosing the file again can carry on. */
  lost?: boolean;
};

/** Said when the browser lost a chosen file: retrying the same handle cannot work, choosing the file again resumes it. */
export const lostFileMessage = "Your browser can no longer read this file. Choose it again and the upload carries on where it stopped.";

/**
 * Whether the browser can still read the file at `at`. A file moved, renamed or deleted after it was chosen, or one
 * whose handle Safari dropped, fails every chunk the same way, as a network error, so the retries only waited.
 */
export async function readable(file: Blob, at = 0) {
  const start = Math.max(0, Math.min(at, file.size - 1));
  try { await file.slice(start, start + 1).arrayBuffer(); return true; }
  catch { return false; }
}

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
/** Resolves when the browser is back online, or after a minute in case it never says so. */
const online = () => new Promise<void>(resolve => {
  const done = () => { window.removeEventListener("online", done); clearTimeout(timer); resolve(); };
  const timer = setTimeout(done, 60000);
  window.addEventListener("online", done);
});

/** Sends one chunk with the resumable protocol; resolves with the status and any persisted offset. */
function sendChunk(url: string, blob: Blob, start: number, total: number, progress: (bytes: number) => void) {
  return new Promise<{ status: number; offset?: number }>((resolve, reject) => {
    const request = new XMLHttpRequest();
    // A connection that stops moving (a network handoff, a captive portal) is dropped and retried, not left hanging.
    let stalled: ReturnType<typeof setTimeout> | undefined;
    const watch = () => { clearTimeout(stalled); stalled = setTimeout(() => request.abort(), 60000); };
    request.open("PUT", url);
    request.setRequestHeader("Content-Range", `bytes ${start}-${start + blob.size - 1}/${total}`);
    request.upload.onprogress = event => { watch(); progress(event.loaded); };
    request.onerror = () => { clearTimeout(stalled); reject(new Error("Network error")); };
    request.onabort = () => { clearTimeout(stalled); reject(new Error("The connection stalled")); };
    request.onload = () => {
      clearTimeout(stalled);
      // Cloud Storage does not expose Range to pages, and asking for it anyway logs an error in Chrome;
      // without it the persisted offset comes from the application.
      const range = /^range:/im.test(request.getAllResponseHeaders()) ? request.getResponseHeader("Range")?.match(/^bytes=0-(\d+)$/) : undefined;
      let offset = range ? Number(range[1]) + 1 : undefined;
      try { offset ??= JSON.parse(request.responseText).offset; } catch { /* Cloud Storage replies with object metadata. */ }
      resolve({ status: request.status, offset });
    };
    watch();
    request.send(blob);
  });
}

export async function getJson(url: string) {
  const response = await fetch(url, { method: "GET" });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Something went wrong. Try again.");
  return data;
}

/**
 * Uploads one file in resumable chunks, resuming from what storage kept after an interruption.
 * A file that fails keeps its server record, so choosing it again (after a reload, a lost
 * connection or "Try again") carries on where it stopped; "Skip" removes the record.
 */
export async function uploadFile(spaceId: string, file: File, update: (patch: Partial<Transfer>) => void) {
  const { upload, url, chunkSize, offset } = await accountRequest(`/api/account/spaces/${spaceId}/uploads`, { name: file.name, size: file.size, type: file.type });
  update({ uploadId: upload.id });
  await sendFile(upload.id, url, chunkSize, file, update, Number(offset) || 0);
  await accountRequest(`/api/account/uploads/${upload.id}/complete`);
  update({ sent: file.size, state: "done" });
}

async function sendFile(uploadId: string, url: string, chunkSize: number, file: File, update: (patch: Partial<Transfer>) => void, start = 0) {
  let offset = Math.min(start, file.size), failures = 0;
  update({ state: "uploading", sent: offset });
  while (offset < file.size) {
    const end = Math.min(offset + chunkSize, file.size);
    try {
      const result = await sendChunk(url, file.slice(offset, end), offset, file.size, bytes => update({ sent: offset + bytes }));
      if (result.status === 200 || result.status === 201) offset = file.size;
      else if (result.status === 308) offset = result.offset ?? (await getJson(`/api/account/uploads/${uploadId}`)).offset;
      else if (result.status >= 500 || result.status === 429 || result.status === 416) throw new Error(`HTTP ${result.status}`);
      else throw Object.assign(new Error("The upload was rejected."), { final: true });
      failures = 0;
      update({ sent: offset, state: "uploading" });
    } catch (failure) {
      if ((failure as { final?: boolean }).final) throw failure;
      if (!(await readable(file, offset))) throw Object.assign(new Error(lostFileMessage), { final: true, lost: true });
      update({ state: "retrying" });
      // Time offline (a train tunnel, a laptop asleep) does not count against the file.
      if (navigator.onLine === false) await online();
      else if (++failures > 12) throw new Error("The connection kept dropping. Try again to carry on where it stopped.");
      else await wait(Math.min(30000, 1000 * 2 ** failures));
      // Resume from what the storage service actually kept.
      offset = await getJson(`/api/account/uploads/${uploadId}`).then(result => result.offset).catch(() => offset);
    }
  }
}

// System clutter that folders pick up on the way: Finder and Windows metadata, dotfiles.
const clutter = /(?:^|\/)(?:\.[^/]*|__MACOSX|Thumbs\.db|desktop\.ini)(?:\/|$)/i;

export function keepCaptures(files: PickedFile[]) {
  return files.filter(item => item.file.size > 0 && !clutter.test(item.path));
}

export function fromList(list: FileList | File[]): PickedFile[] {
  return Array.from(list).map(file => ({ file, path: file.webkitRelativePath || file.name }));
}

/**
 * Reads dropped files and whole folders. The entries must be taken while the drop
 * event is being handled; walking the folders can finish afterwards.
 */
export function readDrop(transfer: DataTransfer): Promise<PickedFile[]> {
  const entries = Array.from(transfer.items ?? []).filter(item => item.kind === "file").map(item => item.webkitGetAsEntry?.() ?? null);
  if (!entries.length || entries.some(entry => !entry)) return Promise.resolve(fromList(transfer.files));
  const files: PickedFile[] = [];
  // A file that cannot be read (no permission, a cloud placeholder, a very long path) is left out
  // instead of losing the whole drop.
  async function walk(entry: FileSystemEntry, prefix: string): Promise<void> {
    if (entry.isFile) {
      const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)).catch(() => undefined);
      if (file) files.push({ file, path: prefix + file.name });
      return;
    }
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject)).catch(() => [] as FileSystemEntry[]);
      if (!batch.length) return;
      for (const child of batch) await walk(child, `${prefix}${entry.name}/`);
    }
  }
  return Promise.all(entries.map(entry => walk(entry!, ""))).then(() => files);
}

// Names cameras and scanners give files on their own say nothing about the place.
const cameraNames = /^(?:img|dsc|dscn|dji|pxl|gopr|gs|r00|mvimg|vid|pano|insta|photo|image|scan|capture|untitled|export|download)s?$/i;
const innerExtensions = /\.(?:tar|spark|compressed|splat|ply)$/i;

function tidy(value: string) {
  const text = value
    .replace(/_+/g, " ")
    .replace(/(\D)-+|-+(\D)/g, "$1 $2")
    .replace(/\s*\(\d+\)$/, "")
    .replace(/\s+/g, " ")
    .trim();
  return text && text === text.toLowerCase() ? text[0].toUpperCase() + text.slice(1) : text;
}

function baseName(name: string) {
  return name.replace(/\.[a-z0-9]{1,8}$/i, "").replace(innerExtensions, "");
}

/** Whether a name reads like a title rather than a counter or a camera default. */
function meaningful(value: string) {
  const words = value.replace(/[\d\s._-]+/g, " ").trim();
  return words.length >= 3 && !cameraNames.test(words);
}

/**
 * A title from what was dropped: the folder's name, the one file's name, or the
 * part every file name shares. Counters and camera defaults fall back to the date.
 */
export function titleFromFiles(files: PickedFile[], now = new Date()) {
  const folders = new Set(files.map(item => item.path.includes("/") ? item.path.split("/")[0] : ""));
  const folder = folders.size === 1 ? [...folders][0] : "";
  if (folder && meaningful(folder)) return tidy(folder).slice(0, 200);
  const names = files.map(item => baseName(item.file.name));
  if (names.length) {
    const sorted = [...files].sort((a, b) => b.file.size - a.file.size);
    // One file, or a capture much larger than its sidecars (a mesh with its .mtl and textures), names the space;
    // a set of similar-sized photos without a shared prefix falls back to the date instead of whichever compressed largest.
    const dominant = sorted.length === 1 || sorted[0].file.size >= Math.max(1, sorted[1].file.size) * 4;
    const main = baseName(sorted[0].file.name);
    let shared = names[0];
    for (const name of names) while (!name.startsWith(shared)) shared = shared.slice(0, -1);
    shared = shared.replace(/[\s._-]*\d*[\s._-]*$/, "");
    for (const candidate of names.length === 1 ? [main] : dominant ? [shared, main] : [shared]) {
      if (meaningful(candidate)) return tidy(candidate).slice(0, 200);
    }
  }
  return `Capture from ${now.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
}
