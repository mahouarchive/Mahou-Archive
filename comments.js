import { collect, database, dateLabel, el, link } from './shared.js';

export function comments(postId) {
  const list = el('div', { class: 'comment-list' });
  const status = el('p', { class: 'muted', role: 'status' }, 'Loading comments…');
  const name = el('input', { name: 'username', maxlength: 60, placeholder: 'Guest', dir: 'auto' });
  const content = el('textarea', { name: 'content', maxlength: 4000, required: '', dir: 'auto' });
  const button = el('button', { type: 'submit', class: 'button button-pink', disabled: '' }, 'Send comment');
  const cancel = el('button', { type: 'button', class: 'button', hidden: '' }, 'Cancel reply');
  const replying = el('p', { class: 'muted', hidden: '' });
  const form = el('form', { class: 'form comment-form' }, replying,
    el('label', {}, 'Name / نام', name), el('label', {}, 'Comment / نظر', content),
    el('div', { class: 'actions' }, button, cancel), status);
  let parentId = null;
  let client;

  function resetReply() {
    parentId = null;
    cancel.hidden = true;
    replying.hidden = true;
    button.textContent = 'Send comment';
  }
  cancel.addEventListener('click', resetReply);

  async function load() {
    try {
      client ??= await database();
      const rows = await collect(() => client.from('blog_comments')
        .select('id,parent_id,username,content,created_at').eq('post_id', postId)
        .order('created_at').order('id'));
      const children = new Map();
      const knownIds = new Set(rows.map(row => String(row.id)));
      for (const row of rows) {
        const key = row.parent_id != null && knownIds.has(String(row.parent_id)) ? String(row.parent_id) : null;
        if (!children.has(key)) children.set(key, []);
        children.get(key).push(row);
      }
      const output = document.createDocumentFragment();
      const seen = new Set();
      function render(row, depth) {
        const id = String(row.id);
        if (seen.has(id)) return;
        seen.add(id);
        const username = row.username || 'Guest';
        const reply = el('button', { type: 'button' }, 'Reply / پاسخ');
        reply.addEventListener('click', () => {
          parentId = row.id;
          replying.textContent = 'Replying to ' + username;
          replying.hidden = false;
          cancel.hidden = false;
          button.textContent = 'Send reply';
          content.focus();
        });
        output.append(el('article', { class: depth ? 'comment comment-reply' : 'comment' },
          el('header', {}, el('strong', { dir: 'auto' }, username),
            el('time', { class: 'meta', datetime: row.created_at }, dateLabel(row.created_at))),
          el('p', { class: 'comment-body', dir: 'auto' }, row.content ?? ''), reply));
        for (const child of children.get(id) ?? []) render(child, depth + 1);
      }
      for (const row of children.get(null) ?? []) render(row, 0);
      for (const row of rows) render(row, 0);
      list.replaceChildren(rows.length ? output : el('p', { class: 'muted' }, 'No comments yet.'));
      status.textContent = '';
      button.disabled = false;
    } catch {
      status.textContent = 'Comments are temporarily unavailable.';
      button.disabled = true;
      const retry = el('button', { type: 'button' }, 'Retry');
      retry.addEventListener('click', () => { status.textContent = 'Loading comments…'; load(); });
      status.append(' ', retry);
    }
  }

  form.addEventListener('submit', async event => {
    event.preventDefault();
    const message = content.value.trim();
    if (!client || !message) {
      status.textContent = 'Enter a comment before sending.';
      return;
    }
    button.disabled = true;
    status.textContent = 'Sending…';
    const row = { post_id: postId, username: name.value.trim() || 'ناشناس',
      avatar: new URL('assets/mark.svg', location.href).href, content: message };
    if (parentId !== null) row.parent_id = parentId;
    try {
      const { error } = await client.from('blog_comments').insert(row).abortSignal(AbortSignal.timeout(10000));
      if (error) throw error;
      content.value = '';
      resetReply();
      await load();
      if (!button.disabled) status.textContent = 'Comment sent.';
    } catch {
      status.textContent = 'Could not send this comment. Your message is still here.';
      button.disabled = false;
    }
  });
  load();
  return el('section', { id: 'comments-anchor', class: 'comments', 'aria-labelledby': 'comments-heading' },
    el('div', { class: 'section-heading' }, el('h2', { id: 'comments-heading' }, 'Comments / نظرات')),
    list, form);
}
