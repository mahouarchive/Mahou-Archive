import { collect, database, dateLabel, el, heading, link, path, safeUrl, section } from './shared.js';
import { comments } from './comments.js';
import { reader } from './reader.js';

const main = document.querySelector('main');
const params = new URLSearchParams(location.search);
const view = params.get('view') ?? 'home';
const id = params.get('id');
const postsPerPage = 10;
const library = { series: [], chapters: [], posts: [], playlists: [] };
const activeNav = { series: 'library', read: 'library', post: 'posts' }[view] ?? view;
document.querySelector(`[data-nav="${CSS.escape(activeNav)}"]`)?.setAttribute('aria-current', 'page');

const seriesById = id => library.series.find(item => item.id === id);
const sortChapters = (a, b) => a.number.localeCompare(b.number, 'en', { numeric: true }) || a.id - b.id;
const chaptersFor = id => library.chapters.filter(item => item.series === id).sort(sortChapters);
const postList = () => [...library.posts].sort((a, b) => b.id - a.id);
const normalize = string => String(string).toLowerCase().normalize('NFKC').replaceAll('ي', 'ی').replaceAll('ك', 'ک').trim();

function card(title, description, cover, href, badge, className = '') {
  const image = safeUrl(cover)?.href ?? 'assets/love-bullet-panels.webp';
  return el('a', { class: 'card ' + className, href },
    el('div', { class: 'card-media' }, el('img', { src: image, alt: '', loading: 'lazy' }),
      badge ? el('span', { class: 'card-tag', dir: 'auto' }, badge) : null),
    el('div', { class: 'card-info' }, el('div', {}, el('h3', { dir: 'auto' }, title),
      el('p', { dir: 'auto' }, description)), el('span', { class: 'card-arrow', 'aria-hidden': 'true' }, '↗')));
}

function chapterCard(chapter) {
  const series = seriesById(chapter.series);
  return card(chapter.title, series.title, safeUrl(chapter.cover ?? chapter.pages[Math.min(2, chapter.pages.length - 1)].src)?.href,
    path('read', { id: chapter.id }), chapter.language);
}

function seriesGrid() {
  return el('div', { class: 'series-grid' }, ...library.series.map(series =>
    card(series.title, series.subtitle || '', series.cover, path('series', { id: series.id }),
      `${chaptersFor(series.id).length} chapters`)));
}

function rows(items, empty = 'Nothing has been published here yet.') {
  return items.length ? el('ul', { class: 'reading-list' }, ...items.map(item => el('li', {},
    el('a', { href: item.href }, el('div', {}, el('strong', { dir: 'auto' }, item.title),
      item.detail ? el('p', { class: 'meta', dir: 'auto' }, item.detail) : null),
    el('span', { 'aria-hidden': 'true' }, '↗'))))) : el('p', { class: 'notice' }, empty);
}

function posts(items, page) {
  return rows(items.map(item => ({ title: item.title, detail: item.date ?? dateLabel(item.published_at),
    href: path('post', { id: item.id, ...(page && { from: page }) }) })));
}

function postsPath(page) {
  const number = Number(page);
  return path('posts', Number.isSafeInteger(number) && number > 1 ? { page: number } : {});
}

function postArchive() {
  const items = postList();
  const total = Math.max(1, Math.ceil(items.length / postsPerPage));
  const requested = Number(params.get('page'));
  const page = Number.isSafeInteger(requested) ? Math.min(total, Math.max(1, requested)) : 1;
  const start = (page - 1) * postsPerPage;
  const list = posts(items.slice(start, start + postsPerPage), page);
  if (total === 1) return [heading('Posts'), list];

  const visible = new Set([1, total]);
  const first = Math.max(1, Math.min(page - 2, total - 4));
  for (let number = first; number <= Math.min(total, first + 4); number++) visible.add(number);
  const nav = el('nav', { class: 'pagination', 'aria-label': 'Post pages' });
  if (page > 1) nav.append(link('← Previous', postsPath(page - 1), 'button'));
  let previous = 0;
  for (const number of [...visible].sort((a, b) => a - b)) {
    if (number - previous > 1) nav.append(el('span', { 'aria-hidden': 'true' }, '…'));
    nav.append(el('a', { class: 'button', href: postsPath(number), 'aria-label': 'Page ' + number,
      'aria-current': number === page ? 'page' : null }, String(number)));
    previous = number;
  }
  if (page < total) nav.append(link('Next →', postsPath(page + 1), 'button'));
  return [heading('Posts', `Page ${page} of ${total}`), list, nav];
}

function home() {
  const recent = library.chapters.filter(item => item.published_at)
    .sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at)).slice(0, 4);
  for (let index = 0; index < 2 && recent.length < 4; index++) {
    for (const series of library.series) {
      const chapter = chaptersFor(series.id).filter(item => !item.published_at).at(-index - 1);
      if (chapter && recent.length < 4) recent.push(chapter);
    }
  }
  const welcome = library.posts.find(item => item.id === 4);
  return [document.querySelector('#home-hero').content.cloneNode(true),
    section('Latest chapters', el('div', { class: 'chapter-grid' }, ...recent.map(chapterCard)),
      link('Full library ↗', path('library'), 'text-link')),
    section('Manga library', seriesGrid()),
    section('From the archive', posts([welcome, ...postList().filter(item => item !== welcome).slice(0, 4)].filter(Boolean)),
      link('All posts ↗', path('posts'), 'text-link'))];
}

const allowed = new Set(['A', 'B', 'BLOCKQUOTE', 'BR', 'CODE', 'DEL', 'DIV', 'EM', 'FIGCAPTION', 'FIGURE',
  'H2', 'H3', 'H4', 'H5', 'HR', 'I', 'IMG', 'LI', 'MARK', 'OL', 'P', 'PRE', 'S', 'SMALL', 'SPAN',
  'STRONG', 'SUB', 'SUP', 'TABLE', 'TBODY', 'TD', 'TH', 'THEAD', 'TR', 'U', 'UL']);
const removed = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'MATH', 'TEMPLATE']);
const preservedStyles = ['color', 'background-color', 'text-align', 'font-weight', 'font-style', 'text-decoration-line'];

function migratedBody(post) {
  const template = document.createElement('template');
  template.innerHTML = post.legacyHtml;
  function clean(original, parent) {
    if (original.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(original.data));
      return;
    }
    if (original.nodeType !== Node.ELEMENT_NODE || removed.has(original.tagName)) return;
    const tag = original.tagName;
    let node = parent;
    if (allowed.has(tag)) {
      if (tag === 'A') {
        const url = safeUrl(original.getAttribute('href'), post.legacyUrl);
        const legacyId = ['mahouarchive.blogfa.com', 'edgar.blogfa.com'].includes(url?.hostname) ?
          url.pathname.match(/^\/post\/(\d+)/)?.[1] : null;
        const knownPost = legacyId && library.posts.some(item => String(item.id) === legacyId);
        if (url) node = el('a', { href: knownPost ? path('post', { id: legacyId }) + url.hash : url.href });
      } else if (tag === 'IMG') {
        const url = safeUrl(original.getAttribute('src'), post.legacyUrl);
        if (url) {
          node = el('img', { src: url.href, loading: 'lazy', alt: original.getAttribute('alt') ?? '' });
          node.addEventListener('error', () => node.replaceWith(link('Open original image ↗', url.href, 'meta')));
        }
      } else {
        node = el(tag.toLowerCase());
      }
    }
    if (node !== parent) {
      for (const property of preservedStyles) {
        const value = original.style?.getPropertyValue(property);
        if (value) node.style.setProperty(property, value);
      }
      parent.append(node);
    }
    for (const child of original.childNodes) clean(child, node);
  }
  const output = document.createDocumentFragment();
  for (const child of template.content.childNodes) clean(child, output);
  return output;
}

export function writtenBody(post) {
  const output = document.createDocumentFragment();
  for (const paragraph of (post.body ?? '').trim().split(/\r?\n\s*\r?\n/)) {
    if (!paragraph) continue;
    const node = el('p', { dir: 'auto' });
    const urls = /https?:\/\/[^\s<>"]+/gi;
    let position = 0;
    for (const match of paragraph.matchAll(urls)) {
      const text = match[0].replace(/[.,!?،؛]+$/, '');
      const url = safeUrl(text);
      if (!url) continue;
      node.append(paragraph.slice(position, match.index), link(text, url.href));
      position = match.index + text.length;
    }
    node.append(paragraph.slice(position));
    output.append(node);
  }
  return output;
}

function postPage(post) {
  const seriesId = { 22: 'get-schooled', 25: 'twisted-wonderland' }[post.id];
  const cover = safeUrl(post.cover);
  return el('div', { class: 'content-column' },
    heading(post.title, post.date ?? dateLabel(post.published_at), link('← Posts', postsPath(params.get('from')), 'back')),
    el('article', { class: 'post' },
      seriesId ? link('Read in the manga reader ↗', path('series', { id: seriesId }), 'button button-pink') : null,
      cover ? el('img', { src: cover.href, alt: '' }) : null,
      el('div', { class: 'post-copy', dir: 'auto' }, post.legacyHtml ? migratedBody(post) : writtenBody(post)),
      el('div', { class: 'actions' }, ...(post.tags ?? []).map(tag => link(tag, path('search', { q: tag }), 'button')),
        post.legacyUrl ? link('Original on Blogfa ↗', post.legacyUrl, 'button') : null)),
    comments(post.id));
}

function searchPage() {
  const input = el('input', { type: 'search', name: 'q', value: params.get('q') ?? '', placeholder: 'Search manga and posts…', dir: 'auto' });
  const results = el('div', { 'aria-live': 'polite' });
  const form = el('form', { class: 'form', role: 'search' }, el('label', {}, 'Title or tag', input));
  function filter() {
    const items = [
      ...library.series.map(item => ({ title: item.title, detail: item.subtitle, href: path('series', { id: item.id }) })),
      ...postList().map(item => ({ title: item.title, detail: 'Post', tags: item.tags, href: path('post', { id: item.id }) })),
      ...library.chapters.map(item => ({ title: item.title, detail: seriesById(item.series).title,
        href: path('read', { id: item.id }) }))
    ];
    const words = normalize(input.value).split(/\s+/).filter(Boolean);
    const found = words.length ? items.filter(item => {
      const haystack = normalize([item.title, item.detail, ...(item.tags ?? [])].join(' '));
      return words.every(word => haystack.includes(word));
    }) : [];
    results.replaceChildren(words.length ? rows(found, 'No results match your search.') :
      el('p', { class: 'muted' }, 'Enter a manga title, post title, or tag.'));
  }
  input.addEventListener('input', filter);
  form.addEventListener('submit', event => { event.preventDefault(); filter(); });
  main.addEventListener('catalogupdate', filter, { once: true });
  filter();
  return [heading('Search'), form, results];
}

function missing() {
  return [heading('Page not found'), link('Back to the archive', './', 'button')];
}

function playlists() {
  const audio = el('audio', { controls: '', preload: 'none', class: 'playlist-player' });
  const status = el('p', { class: 'muted', role: 'status' }, 'Select a track.');
  const tracks = [];
  function play(index) {
    const item = tracks[index];
    if (!item) return;
    for (const track of tracks) track.button.setAttribute('aria-pressed', String(track === item));
    audio.src = item.url.href;
    status.textContent = item.title;
    audio.play().catch(() => { status.textContent = 'Could not play ' + item.title + ' from the original host.'; });
  }
  const lists = library.playlists.map(group => {
    const choices = el('ol', { class: 'track-list' });
    for (const track of group.tracks) {
      const url = safeUrl(track.url);
      if (!url) continue;
      const button = el('button', { type: 'button', class: 'button', 'aria-pressed': 'false' }, track.title);
      const index = tracks.length;
      tracks.push({ ...track, url, button });
      button.addEventListener('click', () => play(index));
      choices.append(el('li', {}, button));
    }
    return section(group.title, choices);
  });
  audio.addEventListener('ended', () => play(tracks.findIndex(track => track.url.href === audio.src) + 1));
  return el('div', { class: 'content-column' }, heading('Playlists'), status, audio, ...lists);
}

function render() {
  let title = 'MAHOU ARCHIVE';
  let nodes;
  switch (view) {
    case 'home': nodes = home(); break;
    case 'library': title = 'Manga library'; nodes = [heading(title), seriesGrid()]; break;
    case 'series': {
      const series = seriesById(id);
      if (!series) break;
      title = series.title;
      nodes = [heading(title, series.subtitle, link('← Manga library', path('library'), 'back')),
        rows(chaptersFor(id).map(item => ({ title: item.title, detail: item.language, href: path('read', { id: item.id }) })))];
      break;
    }
    case 'read': {
      const chapter = library.chapters.find(item => String(item.id) === id);
      if (!chapter) break;
      title = chapter.title;
      nodes = [reader(chapter, seriesById(chapter.series), chaptersFor(chapter.series), params.get('page'))];
      break;
    }
    case 'posts': title = 'Posts'; nodes = postArchive(); break;
    case 'playlists': title = 'Playlists'; nodes = [playlists()]; break;
    case 'post': {
      const post = library.posts.find(item => String(item.id) === id);
      if (!post) break;
      title = post.title;
      nodes = [postPage(post)];
      break;
    }
    case 'search': title = 'Search'; nodes = searchPage(); break;
  }
  document.title = title === 'MAHOU ARCHIVE' ? title : title + ' | MAHOU ARCHIVE';
  main.replaceChildren(...(nodes ?? missing()));
  if (location.hash === '#comments-anchor') document.getElementById('comments-anchor')?.scrollIntoView();
}

async function loadPublished() {
  const client = await database();
  const records = await Promise.allSettled(['mahou_series', 'mahou_posts', 'mahou_chapters'].map(table =>
    collect(() => client.from(table).select('*').eq('published', true).order('id'))));
  const [series, posts, chapters] = records.map(result => result.status === 'fulfilled' ? result.value : []);
  library.series.push(...series.filter(item => !seriesById(item.id)));
  library.posts.push(...posts);
  library.chapters.push(...chapters.filter(item => seriesById(item.series) && Array.isArray(item.pages) && item.pages.length));
  return records.some(result => result.status === 'fulfilled');
}

async function start() {
  const response = await fetch('catalog.json');
  if (!response.ok) throw new Error('Could not load catalog.');
  Object.assign(library, await response.json());
  if (view === 'studio') {
    document.title = 'Writer studio | MAHOU ARCHIVE';
    const { studio } = await import('./studio.js');
    main.replaceChildren(studio(library));
    return;
  }
  if (view === 'playlists') {
    render();
    return;
  }
  const pending = loadPublished().catch(() => false);
  const localDetail = (view === 'read' && library.chapters.some(item => String(item.id) === id)) ||
    (view === 'post' && library.posts.some(item => String(item.id) === id));
  if (localDetail) {
    render();
    return;
  }
  if (['post', 'read'].includes(view) || (view === 'series' && !seriesById(id))) {
    await pending;
    render();
    return;
  }
  render();
  const settled = await pending;
  if (settled && view === 'search') main.dispatchEvent(new Event('catalogupdate'));
  else if (settled && !main.contains(document.activeElement)) render();
}

start().catch(() => main.replaceChildren(el('p', { class: 'notice', role: 'alert' },
  'The archive could not load. Refresh the page to try again.')));
