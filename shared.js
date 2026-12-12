import { supabaseUrl, supabasePublicKey } from './config.js';

let connection;
export function database() {
  connection ??= new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js';
    const timer = setTimeout(() => reject(new Error('Supabase connection timed out.')), 8000);
    script.onload = () => {
      clearTimeout(timer);
      try {
        resolve(window.supabase.createClient(supabaseUrl, supabasePublicKey, {
          auth: { storageKey: 'mahou-archive-studio', detectSessionInUrl: false }
        }));
      } catch (error) {
        reject(error);
      }
    };
    script.onerror = () => {
      clearTimeout(timer);
      reject(new Error('Could not load Supabase.'));
    };
    document.head.append(script);
  }).catch(error => {
    connection = undefined;
    throw error;
  });
  return connection;
}

export function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value !== undefined && value !== null) node.setAttribute(name, value);
  }
  node.append(...children.filter(child => child !== null && child !== undefined));
  return node;
}

export function link(text, href, className) {
  return el('a', { href, class: className }, text);
}

export function path(view, values = {}) {
  return '?' + new URLSearchParams({ view, ...values });
}

export function dateLabel(date) {
  const utc = new Date(date);
  return Number.isNaN(+utc) ? '' : utc.toLocaleDateString('fa-IR', { timeZone: 'Asia/Tehran' });
}

export function safeUrl(value, base = location.href) {
  if (!value) return null;
  try {
    const url = new URL(value, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export async function collect(query, size = 200) {
  const records = [];
  for (let offset = 0; ; offset += size) {
    const { data, error } = await query().range(offset, offset + size - 1).abortSignal(AbortSignal.timeout(6000));
    if (error) throw error;
    records.push(...data);
    if (data.length < size) return records;
  }
}

export function heading(title, description, back) {
  return el('header', { class: 'page-heading' }, back, el('h1', { dir: 'auto' }, title),
    description ? el('p', { class: 'muted', dir: 'auto' }, description) : null);
}

export function section(title, content, action) {
  return el('section', { class: 'section' }, el('div', { class: 'section-heading' },
    el('h2', {}, title), action), content);
}
