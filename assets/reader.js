import { el, heading, link, path, safeUrl } from './shared.js';
import { comments } from './comments.js';

export function reader(chapter, series, chapters, requestedPage) {
  const stage = el('div', { class: 'reader-stage' });
  const mode = el('select', { 'aria-label': 'Reading mode' },
    el('option', { value: 'scroll' }, 'Vertical scroll'), el('option', { value: 'paged' }, 'Single page'));
  const selector = el('select', { 'aria-label': 'Page' }, ...chapter.pages.map((_, index) =>
    el('option', { value: index + 1 }, String(index + 1))));
  const chapterSelect = el('select', { 'aria-label': 'Chapter' }, ...chapters.map(item =>
    el('option', { value: item.id }, item.number)));
  chapterSelect.value = chapter.id;
  chapterSelect.addEventListener('change', () => { location.href = path('read', { id: chapterSelect.value }); });
  const previous = el('button', { type: 'button', class: 'button' }, 'Previous page');
  const next = el('button', { type: 'button', class: 'button' }, 'Next page');
  const progress = el('output', { 'aria-label': 'Reading progress' });
  const toolbar = el('div', { class: 'reader-toolbar' },
    el('label', {}, 'Chapter', chapterSelect), el('label', {}, 'Layout', mode),
    el('label', {}, 'Page', selector), previous, next, progress);

  function loadSaved(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  }
  function save(key, value) {
    try { localStorage.setItem(key, value); } catch {}
  }
  const key = 'mahou-chapter-' + chapter.id;
  const validPage = value => /^\d+$/.test(value ?? '') && Number(value) >= 1 && Number(value) <= chapter.pages.length;
  let page = Number(validPage(requestedPage) ? requestedPage : loadSaved(key)) || 1;
  if (!validPage(String(page))) page = 1;
  mode.value = loadSaved('mahou-reading-mode') === 'paged' ? 'paged' : 'scroll';

  const panels = chapter.pages.map((item, index) => {
    const url = safeUrl(item.src);
    const img = el('img', { alt: 'Page ' + (index + 1), loading: 'lazy', decoding: 'async',
      width: item.width, height: item.height, src: url?.href });
    const panel = el('figure', { class: 'reader-page' }, img);
    function failed() {
      const notice = el('p', { class: 'notice' }, `Page ${index + 1} could not load.`);
      if (url) {
        const retry = el('button', { type: 'button', class: 'button' }, 'Retry image');
        retry.addEventListener('click', () => {
          panel.replaceChildren(img);
          const retried = new URL(url);
          retried.searchParams.set('retry', Date.now());
          img.src = retried.href;
        });
        notice.append(' ', retry);
      }
      panel.replaceChildren(notice);
    }
    img.addEventListener('error', failed);
    if (!url) failed();
    return panel;
  });
  stage.append(...panels);

  function update() {
    selector.value = page;
    previous.disabled = page === 1;
    next.disabled = page === panels.length;
    progress.value = `${page} / ${panels.length}`;
    save(key, page);
  }

  function show(target, jump = true) {
    page = Math.max(1, Math.min(panels.length, target));
    const paged = mode.value === 'paged';
    stage.classList.toggle('paged', paged);
    panels.forEach((panel, index) => { panel.hidden = paged && index + 1 !== page; });
    const visible = panels[page - 1].querySelector('img');
    if (visible) visible.loading = 'eager';
    update();
    if (jump) panels[page - 1].scrollIntoView({ block: 'start' });
  }

  previous.addEventListener('click', () => show(page - 1));
  next.addEventListener('click', () => show(page + 1));
  selector.addEventListener('change', () => show(Number(selector.value)));
  mode.addEventListener('change', () => {
    save('mahou-reading-mode', mode.value);
    show(page);
  });
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || mode.value !== 'paged' ||
      event.target.closest('input, textarea, select, button, a, [contenteditable]') ||
      !['ArrowLeft', 'ArrowRight'].includes(event.key)) return;
    const advance = chapter.direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    event.preventDefault();
    show(page + (event.key === advance ? 1 : -1));
  });

  let scrollFrame;
  window.addEventListener('scroll', () => {
    if (mode.value !== 'scroll' || scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = null;
      const mark = toolbar.getBoundingClientRect().bottom + 25;
      if (stage.getBoundingClientRect().bottom <= mark) return;
      const current = panels.findLastIndex(panel => panel.getBoundingClientRect().top <= mark) + 1;
      if (current && current !== page) {
        page = current;
        update();
      }
    });
  }, { passive: true });

  const position = chapters.findIndex(item => item.id === chapter.id);
  const chapterLink = (item, label) => item ? link(label, path('read', { id: item.id }), 'button') : el('span');
  const end = el('div', { class: 'actions reader-end' },
    chapterLink(chapters[position - 1], '← Previous chapter'),
    chapterLink(chapters[position + 1], 'Next chapter →'));
  const commentLink = link('Comments ↓', '#comments-anchor', 'back');
  const view = el('article', {},
    heading(chapter.title, `${series.title} · ${chapter.language}`, link('← ' + series.title, path('series', { id: series.id }), 'back')),
    commentLink, toolbar, stage, end, el('div', { class: 'content-column' }, comments(chapter.comment_id ?? chapter.id)));
  show(page, false);
  if (page > 1 && !location.hash) requestAnimationFrame(() => show(page));
  return view;
}
