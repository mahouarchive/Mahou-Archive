import { fileOrder, importChapter, maxImportBytes, maxImportPages, maxSourcePageBytes,
  pageImageType, preparePageImage } from './chapter-import.js';
import { imageExtensions } from './studio-media.js';

const driveFiles = 'https://www.googleapis.com/drive/v3/files';
const fileFields = 'id,name,mimeType,size,resourceKey,capabilities(canDownload)';
const folderType = 'application/vnd.google-apps.folder';
const driveId = /^[a-zA-Z0-9_-]+$/;
const validId = value => typeof value === 'string' && driveId.test(value);

function parseLink(text) {
  let url;
  try { url = new URL(text); } catch {}
  if (url?.origin !== 'https://drive.google.com' || url.username || url.password) {
    throw new Error('Paste a Google Drive sharing link.');
  }
  const file = url.pathname.match(/^\/file\/d\/([^/]+)/);
  const folder = url.pathname.match(/^\/drive\/(?:u\/\d+\/)?folders\/([^/]+)/);
  const id = file?.[1] ?? folder?.[1] ??
    (['/open', '/uc'].includes(url.pathname) ? url.searchParams.get('id') : null);
  const resourceKey = url.searchParams.get('resourcekey') ?? url.searchParams.get('resourceKey') ?? '';
  if (!id || !driveId.test(id) || (resourceKey && !driveId.test(resourceKey))) {
    throw new Error('This link does not identify a Google Drive file or folder.');
  }
  return { id, resourceKey };
}

async function request(path, query, apiKey, resources = []) {
  const url = new URL(driveFiles + path);
  url.search = new URLSearchParams(query);
  const headers = { 'X-Goog-Api-Key': apiKey };
  const keys = resources.filter(item => validId(item.id) && validId(item.resourceKey))
    .map(item => item.id + '/' + item.resourceKey);
  if (keys.length) headers['X-Goog-Drive-Resource-Keys'] = [...new Set(keys)].join(',');
  let response;
  try {
    response = await fetch(url, { headers, signal: AbortSignal.timeout(180000) });
  } catch {
    throw new Error('Google Drive could not be reached. Check your connection and try again.');
  }
  if (response.ok) return response;
  const { error } = await response.json().catch(() => ({}));
  const reasons = [...(error?.details ?? []), ...(error?.errors ?? [])].map(item => item.reason);
  if (reasons.some(reason => ['API_KEY_INVALID', 'API_KEY_HTTP_REFERRER_BLOCKED', 'API_KEY_SERVICE_BLOCKED',
    'SERVICE_DISABLED', 'keyInvalid', 'accessNotConfigured'].includes(reason)) || response.status === 401) {
    throw new Error('Check the Google Drive API key and its website and API restrictions.');
  }
  if (response.status === 429 || reasons.some(reason => ['dailyLimitExceeded', 'rateLimitExceeded',
    'userRateLimitExceeded', 'downloadQuotaExceeded'].includes(reason))) {
    throw new Error('Google Drive has reached a request or download limit. Try again later.');
  }
  if ([403, 404].includes(response.status)) {
    throw new Error('Google Drive denied access. Set sharing to “Anyone with the link” and allow viewers to download.');
  }
  throw new Error('Google Drive could not open this file or folder. Try again.');
}

function imageType(file) {
  if (typeof file.name !== 'string' || file.mimeType?.startsWith('application/vnd.google-apps.')) return undefined;
  return Object.hasOwn(imageExtensions, file.mimeType) ? file.mimeType : pageImageType(file.name);
}

async function download(file, type, limit, apiKey, resources) {
  const tooLarge = () => new Error(file.name + ' exceeds the Google Drive import size limit.');
  if (Number(file.size) > limit) throw tooLarge();
  if (file.capabilities?.canDownload === false) throw new Error('Google Drive has disabled downloads for ' + file.name + '.');
  const response = await request('/' + file.id, { alt: 'media', supportsAllDrives: true }, apiKey, [...resources, file]);
  if (Number(response.headers.get('Content-Length')) > limit) {
    await response.body?.cancel();
    throw tooLarge();
  }
  if (!response.body) throw new Error(file.name + ' is empty.');
  const reader = response.body.getReader();
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw tooLarge();
      }
      parts.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!size) throw new Error(file.name + ' is empty.');
  return new File(parts, file.name, { type });
}

async function importFolder(folder, reference, apiKey, report) {
  report('Finding page images in Google Drive…');
  const images = [];
  let pageToken;
  let visited = 0;
  do {
    const response = await request('', { q: `'${folder.id}' in parents and trashed = false`,
      fields: `nextPageToken,files(${fileFields})`, pageSize: 100,
      supportsAllDrives: true, includeItemsFromAllDrives: true, ...(pageToken && { pageToken }) },
    apiKey, [reference, folder]);
    const result = await response.json();
    for (const file of result.files ?? []) {
      if (++visited > 2000) throw new Error('This Drive folder contains too many files. Use one folder per chapter.');
      const type = imageType(file);
      if (type && validId(file.id) && !file.name.startsWith('.')) images.push({ file, type });
    }
    if (images.length > maxImportPages) throw new Error('This folder has more than 250 page images. Split it before importing.');
    pageToken = result.nextPageToken;
  } while (pageToken);
  if (!images.length) throw new Error('No page images were found. Put the images directly inside the shared folder.');
  images.sort((a, b) => fileOrder.compare(a.file.name, b.file.name));
  const pages = [];
  let total = 0;
  for (const [index, { file, type }] of images.entries()) {
    report(`Importing Drive image ${index + 1} of ${images.length}…`);
    const source = await download(file, type, Math.min(maxSourcePageBytes, maxImportBytes - total),
      apiKey, [reference, folder]);
    total += source.size;
    pages.push(await preparePageImage(source));
  }
  return pages;
}

export async function importFromDrive(link, apiKey, report) {
  const reference = parseLink(link);
  report('Opening Google Drive link…');
  const response = await request('/' + reference.id, { fields: fileFields, supportsAllDrives: true }, apiKey, [reference]);
  const file = await response.json();
  if (file.id !== reference.id || typeof file.name !== 'string') throw new Error('Could not read the Google Drive file details.');
  if (file.mimeType === folderType) return importFolder(file, reference, apiKey, report);
  const type = imageType(file);
  if (type) return [await preparePageImage(await download(file, type, maxSourcePageBytes, apiKey, [reference]))];
  if (!/\.(pdf|zip)$/i.test(file.name)) throw new Error('Use a Drive link to a PDF, ZIP, page image, or folder of page images.');
  report('Downloading chapter from Google Drive…');
  const source = await download(file, file.mimeType, maxImportBytes, apiKey, [reference]);
  return importChapter(source, report);
}
