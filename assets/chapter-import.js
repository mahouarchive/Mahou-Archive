import { maxImageBytes, imageExtensions } from './studio-media.js';

const MiB = 1024 * 1024;
export const maxImportBytes = 256 * MiB;
export const maxSourcePageBytes = 32 * MiB;
export const maxImportPages = 250;
const maxEntries = 2000;
const imageType = new Map(Object.entries(imageExtensions).map(([type, extension]) => [extension, type]));
imageType.set('jpeg', 'image/jpeg');
export const fileOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export async function importChapter(file, report) {
  if (!file.size || file.size > maxImportBytes) {
    throw new Error('Choose a non-empty PDF or ZIP up to 256 MiB.');
  }
  const extension = file.name.split('.').pop().toLowerCase();
  if (extension === 'pdf') return importPdf(file, report);
  if (extension === 'zip') return importZip(file, report);
  throw new Error('Choose a PDF or ZIP file.');
}

function checkPageCount(count) {
  if (!count) throw new Error('No manga pages were found. A ZIP needs to contain page images.');
  if (count > maxImportPages) throw new Error('This file has more than 250 pages. Split it before importing.');
}

function pageSize(width, height) {
  if (!(width > 0) || !(height > 0) || !Number.isFinite(width * height)) {
    throw new Error('A page has invalid image dimensions.');
  }
  const scale = Math.min(1600 / width, 4800 / Math.max(width, height), Math.sqrt(8_000_000 / (width * height)));
  return { scale, width: Math.max(1, Math.ceil(width * scale)), height: Math.max(1, Math.ceil(height * scale)) };
}

function encodePage(canvas, name) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => {
      if (!blob || blob.size > maxImageBytes || !imageExtensions[blob.type]) {
        reject(new Error(name + ' could not be converted to an image under 6 MiB.'));
        return;
      }
      const basename = name.replace(/\.[^.]+$/, '');
      resolve(new File([blob], basename + '.' + imageExtensions[blob.type], { type: blob.type }));
    }, 'image/webp', 0.88);
  });
}

function checkOutput(bytes) {
  if (bytes > maxImportBytes) throw new Error('The imported pages total more than 256 MiB. Split this chapter before importing.');
}

async function importPdf(file, report) {
  report('Opening PDF…');
  const pdf = await import('./vendor/pdf/pdf.min.mjs');
  const resources = new URL('./vendor/pdf/', import.meta.url);
  pdf.GlobalWorkerOptions.workerSrc = new URL('pdf.worker.min.mjs', resources).href;
  const loading = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: new URL('cmaps/', resources).href,
    cMapPacked: true,
    standardFontDataUrl: new URL('standard_fonts/', resources).href,
    iccUrl: new URL('iccs/', resources).href,
    wasmUrl: new URL('wasm/', resources).href,
    enableXfa: false,
    isEvalSupported: false,
    stopAtErrors: true
  });
  const pages = [];
  let total = 0;
  const canvas = document.createElement('canvas');
  try {
    const doc = await loading.promise;
    checkPageCount(doc.numPages);
    for (let number = 1; number <= doc.numPages; number++) {
      report(`Converting PDF page ${number} of ${doc.numPages}…`);
      const page = await doc.getPage(number);
      try {
        const original = page.getViewport({ scale: 1 });
        const { scale, width, height } = pageSize(original.width, original.height);
        canvas.width = width;
        canvas.height = height;
        await page.render({ canvas, viewport: page.getViewport({ scale }), background: '#fff' }).promise;
        const image = await encodePage(canvas, `Page ${String(number).padStart(3, '0')}.webp`);
        total += image.size;
        checkOutput(total);
        pages.push(image);
      } finally {
        page.cleanup();
      }
    }
    return pages;
  } catch (error) {
    if (error.name === 'PasswordException') throw new Error('This PDF is password-protected. Import an unlocked copy.');
    if (error.name === 'InvalidPDFException') throw new Error('This PDF could not be read. Try re-exporting it.');
    throw error;
  } finally {
    canvas.width = canvas.height = 0;
    await loading.destroy();
  }
}

async function extractEntry(entry, name, type, budget) {
  const limit = Math.min(maxSourcePageBytes, budget);
  if (entry.uncompressedSize < 1 || entry.uncompressedSize > limit) {
    throw new Error(name + ' is empty or exceeds the ZIP import size limit.');
  }
  let size = 0;
  const parts = [];
  // Count actual output as well as the size declared in the ZIP directory.
  await entry.getData(new WritableStream({
    write(chunk) {
      size += chunk.byteLength;
      if (size > limit) throw new Error(name + ' exceeds the ZIP import size limit.');
      parts.push(chunk);
    }
  }), { checkSignature: true });
  return new File(parts, name, { type });
}

export async function preparePageImage(file) {
  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error(file.name + ' is damaged or is not a readable image.');
  }
  const canvas = document.createElement('canvas');
  try {
    if (file.size <= maxImageBytes) return file;
    const { width, height } = pageSize(bitmap.width, bitmap.height);
    canvas.width = width;
    canvas.height = height;
    canvas.getContext('2d').drawImage(bitmap, 0, 0, width, height);
    return await encodePage(canvas, file.name);
  } finally {
    bitmap.close();
    canvas.width = canvas.height = 0;
  }
}

async function importZip(file, report) {
  report('Opening ZIP…');
  await import('./vendor/zip/zip.min.js');
  const { BlobReader, ZipReader } = window.zip;
  const reader = new ZipReader(new BlobReader(file), { useWebWorkers: false });
  try {
    const images = [];
    let entries = 0;
    for await (const entry of reader.getEntriesGenerator()) {
      if (++entries > maxEntries) throw new Error('This ZIP contains too many files. Make a ZIP with only the chapter images.');
      const path = entry.filename.split(/[\\/]/);
      const name = path.at(-1);
      const type = pageImageType(name);
      if (entry.directory || !type || path.some(part => part === '__MACOSX' || part.startsWith('.'))) continue;
      if (entry.encrypted) throw new Error('This ZIP is password-protected. Import an unlocked copy.');
      images.push({ entry, name, type });
    }
    checkPageCount(images.length);
    images.sort((a, b) => fileOrder.compare(a.entry.filename, b.entry.filename));
    const pages = [];
    let expanded = 0;
    for (const [index, { entry, name, type }] of images.entries()) {
      report(`Importing ZIP page ${index + 1} of ${images.length}…`);
      const image = await extractEntry(entry, name, type, maxImportBytes - expanded);
      expanded += image.size;
      pages.push(await preparePageImage(image));
    }
    return pages;
  } finally {
    await reader.close();
  }
}

export function pageImageType(name) {
  return name.includes('.') ? imageType.get(name.split('.').pop().toLowerCase()) : undefined;
}
