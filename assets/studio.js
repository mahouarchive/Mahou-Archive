import { collect, database, el, heading, link, path, safeUrl } from './shared.js';
import { maxImageBytes, imageExtensions } from './studio-media.js';

const tables = { Post: 'mahou_posts', Chapter: 'mahou_chapters', Series: 'mahou_series' };
const driveKeyStorage = 'mahou-drive-browser-key';

function field(label, input) {
  return el('label', {}, label, input);
}
function button(text, type = 'button', important = false) {
  return el('button', { type, class: 'button' + (important ? ' button-pink' : '') }, text);
}
function input(name, attrs = {}) {
  return el('input', { name, ...attrs });
}
function select(name, options) {
  return el('select', { name }, ...options.map(([value, title]) => el('option', { value }, title)));
}
function mediaInput(name, multiple = false) {
  return input(name, { type: 'file', accept: Object.keys(imageExtensions).join(','), multiple: multiple ? '' : null });
}

export function studio(library) {
  const body = el('div', {}, el('p', { class: 'notice', role: 'status' }, 'Connecting to the writer studio…'));
  const page = el('div', { class: 'content-column' }, heading('Writer studio'), body);
  let client;

  function signIn(message = '') {
    const email = input('email', { type: 'email', autocomplete: 'username', required: '' });
    const password = input('password', { type: 'password', autocomplete: 'current-password', required: '' });
    const submit = button('Sign in', 'submit', true);
    const status = el('p', { role: 'status', class: 'muted' }, message);
    const form = el('form', { class: 'form studio-panel' }, field('Studio email', email),
      field('Password', password), submit, status);
    form.addEventListener('submit', async event => {
      event.preventDefault();
      submit.disabled = true;
      status.textContent = 'Signing in…';
      try {
        const { data, error } = await client.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
        if (error) throw error;
        await open(data.user);
      } catch {
        status.textContent = 'Sign-in failed. Check your email and password.';
      } finally {
        password.value = '';
        submit.disabled = false;
      }
    });
    body.replaceChildren(form);
  }

  async function connect() {
    try {
      client = await database();
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (data.session) await open(data.session.user);
      else signIn();
    } catch (error) {
      const retry = button('Retry');
      retry.addEventListener('click', connect);
      body.replaceChildren(el('p', { class: 'notice' }, error.message), retry);
    }
  }

  async function open(user) {
    const logout = button('Sign out');
    logout.addEventListener('click', async () => {
      const { error } = await client.auth.signOut();
      if (error) logout.textContent = 'Retry sign-out';
      else signIn('Signed out.');
    });
    body.replaceChildren(el('p', { role: 'status' }, 'Checking publishing access…'));
    const membership = await client.from('mahou_editors').select('user_id').eq('user_id', user.id).maybeSingle();
    if (membership.error || !membership.data) {
      body.replaceChildren(el('p', { class: 'notice' }, membership.error ?
        'The studio database setup is unavailable.' : 'This account has no publishing access.'), logout);
      return;
    }
    const lists = await Promise.all(Object.entries(tables).map(async ([kind, table]) =>
      [kind, await collect(() => client.from(table).select('*').order('id'))]));
    const records = Object.fromEntries(lists);
    const controls = el('div', { class: 'actions' }, el('span', { class: 'muted' }, user.email ?? 'Studio account'), logout);
    const workspace = el('div');
    const kind = select('kind', Object.keys(tables).map(key => [key, key]));
    const entry = select('entry', []);
    const selectors = el('div', { class: 'form studio-panel field-row' }, field('Content type', kind), field('Entry', entry));
    body.replaceChildren(controls, selectors, workspace);
    function showEditor(id = '') {
      const current = records[kind.value].find(row => String(row.id) === id);
      workspace.replaceChildren(editor(kind.value, current, records, user, (saved, action) => {
        const index = records[kind.value].findIndex(row => row.id === saved.id);
        if (index >= 0) records[kind.value][index] = saved;
        else records[kind.value].push(saved);
        setEntries(String(saved.id));
        workspace.prepend(el('p', { role: 'status', class: 'notice' }, action));
      }));
    }
    function setEntries(id = '') {
      entry.replaceChildren(el('option', { value: '' }, 'New ' + kind.value.toLowerCase()),
        ...[...records[kind.value]].reverse().map(row => el('option', { value: row.id },
          (row.published ? '' : 'Draft · ') + row.title)));
      entry.value = id;
      showEditor(id);
    }
    kind.addEventListener('change', () => setEntries());
    entry.addEventListener('change', () => showEditor(entry.value));
    setEntries();
  }

  async function upload(file, user, dimensions = false) {
    const extension = imageExtensions[file.type];
    if (!extension || file.size > maxImageBytes) throw new Error(`${file.name} must be a supported image up to 6 MiB.`);
    let size;
    if (dimensions) {
      const image = await createImageBitmap(file);
      size = { width: image.width, height: image.height };
      image.close();
    }
    const bucket = client.storage.from('mahou-media');
    const key = `${user.id}/${crypto.randomUUID()}.${extension}`;
    const { error } = await bucket.upload(key, file, { contentType: file.type });
    if (error) throw error;
    return { src: bucket.getPublicUrl(key).data.publicUrl, ...size };
  }

  function editor(kind, current, records, user, onSaved) {
    const entryKey = current?.entry_key ?? crypto.randomUUID();
    const title = input('title', { value: current?.title, required: '', maxlength: 180, dir: 'auto' });
    const form = el('form', { class: 'form studio-panel' }, el('h2', {}, current ? 'Edit ' + kind.toLowerCase() : 'New ' + kind.toLowerCase()),
      field('Title', title));
    const status = el('p', { class: 'muted', role: 'status' });
    const draft = button(current?.published ? 'Unpublish' : 'Save draft', 'submit');
    draft.value = 'draft';
    const publish = button(current?.published ? 'Update published entry' : 'Publish', 'submit', true);
    publish.value = 'publish';
    const coverUrl = input('cover', { type: 'url', value: current?.cover, placeholder: 'https://…' });
    const coverFile = mediaInput('coverFile');
    const pageFiles = mediaInput('pageFiles', true);
    const queue = el('ol', { class: 'queue', 'aria-label': 'Page order' });
    const pages = (current?.pages ?? []).map((page, index) => ({ data: page, name: 'Existing page ' + (index + 1) }));
    let savedCover = current?.cover ?? '';
    let uploadedCover;
    let busy = false;

    function lock() {
      busy = true;
      const controls = [...body.querySelectorAll('button, select, input, textarea')]
        .filter(element => !element.disabled);
      controls.forEach(element => { element.disabled = true; });
      return () => {
        controls.forEach(element => { element.disabled = false; });
        busy = false;
      };
    }

    function updateQueue() {
      queue.replaceChildren(...pages.map((item, index) => {
        const up = button('↑');
        const down = button('↓');
        const remove = button('Remove');
        up.setAttribute('aria-label', 'Move page ' + (index + 1) + ' up');
        down.setAttribute('aria-label', 'Move page ' + (index + 1) + ' down');
        remove.setAttribute('aria-label', 'Remove page ' + (index + 1));
        up.disabled = index === 0;
        down.disabled = index === pages.length - 1;
        function shift(direction) {
          [pages[index], pages[index + direction]] = [pages[index + direction], pages[index]];
          updateQueue();
          queue.children[index + direction].querySelector('button').focus();
        }
        up.addEventListener('click', () => shift(-1));
        down.addEventListener('click', () => shift(1));
        remove.addEventListener('click', () => { pages.splice(index, 1); updateQueue(); });
        return el('li', {}, el('span', { dir: 'auto' }, `${index + 1}. ${item.name}`), up, down, remove);
      }));
    }

    if (kind === 'Post') {
      const text = el('textarea', { name: 'body', maxlength: 100000, dir: 'auto' }, current?.body ?? '');
      form.append(field('Post text', text), field('Tags, separated by commas', input('tags', { value: current?.tags?.join(', '), dir: 'auto' })));
    } else if (kind === 'Series') {
      form.append(field('Series URL name', input('slug', { value: current?.id, placeholder: 'example-manga',
        pattern: '[a-z0-9]+(?:-[a-z0-9]+)*', required: '', readonly: current ? '' : null, maxlength: 80 })),
      field('Subtitle', input('subtitle', { value: current?.subtitle, maxlength: 180, dir: 'auto' })));
    } else {
      const series = select('series', [['', 'Choose a series'], ...[...library.series, ...records.Series]
        .map(row => [row.id, row.title + (row.published === false ? ' (draft)' : '')])]);
      series.required = true;
      series.value = current?.series ?? '';
      const direction = select('direction', [['rtl', 'Right to left'], ['ltr', 'Left to right']]);
      direction.value = current?.direction ?? 'rtl';
      const chapterFile = input('chapterFile', { type: 'file', accept: '.pdf,.zip,application/pdf,application/zip' });
      const importStatus = el('p', { class: 'muted', role: 'status' });
      const driveLink = input('driveLink', { type: 'text', inputmode: 'url', placeholder: 'https://drive.google.com/…', autocomplete: 'off' });
      const driveKey = el('input', { type: 'password', autocomplete: 'off', spellcheck: 'false' });
      try { driveKey.value = localStorage.getItem(driveKeyStorage) ?? ''; } catch {}
      const driveSetup = el('details', { class: 'drive-settings' }, el('summary', {}, 'Google Drive setup'),
        el('div', { class: 'form' }, field('Google Drive API key', driveKey),
          el('p', { class: 'muted' }, 'Enable Google Drive API and create a browser API key. Under Websites, allow ',
            el('code', {}, location.origin + '/*'), ' and restrict the key to Google Drive API. The key stays in this browser.',
            ' ', link('Enable Drive API ↗', 'https://console.cloud.google.com/apis/library/drive.googleapis.com'),
            ' · ', link('Google Cloud credentials ↗', 'https://console.cloud.google.com/apis/credentials'))));
      driveKey.addEventListener('change', () => {
        try {
          if (driveKey.value.trim()) localStorage.setItem(driveKeyStorage, driveKey.value.trim());
          else localStorage.removeItem(driveKeyStorage);
        } catch {}
      });
      const driveImport = button('Import from Drive');
      form.append(field('Series', series), el('div', { class: 'field-row' },
        field('Chapter number', input('number', { value: current?.number, required: '', maxlength: 32 })),
        field('Language', input('language', { value: current?.language ?? 'فارسی', required: '', maxlength: 60, dir: 'auto' }))),
      field('Page-turn direction', direction),
      field('Import a PDF or ZIP', chapterFile),
      el('p', { class: 'muted' }, 'Upload one chapter PDF or a ZIP of page images. Up to 256 MiB and 250 pages per import.'),
      field('Google Drive link', driveLink), driveImport,
      el('p', { class: 'muted' }, 'Use a PDF, ZIP, image, or folder of images shared as “Anyone with the link”.'),
      driveSetup,
      importStatus,
      field('Add chapter images', pageFiles),
      el('p', { class: 'muted' }, 'Add JPG, PNG, GIF, WebP or AVIF images up to 6 MiB each. Use the arrows to change the reading order.'),
      queue);
      async function addImported(load) {
        if (busy) return;
        const unlock = lock();
        importStatus.textContent = 'Preparing import…';
        try {
          const images = await load(message => { importStatus.textContent = message; });
          pages.push(...images.map(file => ({ file, name: file.name })));
          updateQueue();
          importStatus.textContent = `Added ${images.length} ${images.length === 1 ? 'page' : 'pages'}. Review the order before publishing.`;
        } catch (error) {
          importStatus.textContent = error instanceof Error ? error.message : 'Could not import this file.';
        } finally {
          unlock();
        }
      }
      chapterFile.addEventListener('change', () => {
        const file = chapterFile.files[0];
        chapterFile.value = '';
        if (file) addImported(async report => {
          const { importChapter } = await import('./chapter-import.js');
          return importChapter(file, report);
        });
      });
      function startDriveImport() {
        const address = driveLink.value.trim();
        const key = driveKey.value.trim();
        if (!address) {
          driveLink.focus();
          importStatus.textContent = 'Paste a Google Drive sharing link first.';
          return;
        }
        if (!key) {
          driveSetup.open = true;
          driveKey.focus();
          importStatus.textContent = 'Add a Google Drive API key under Google Drive setup first.';
          return;
        }
        addImported(async report => {
          const { importFromDrive } = await import('./chapter-drive.js');
          return importFromDrive(address, key, report);
        });
      }
      driveImport.addEventListener('click', startDriveImport);
      driveLink.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          startDriveImport();
        }
      });
      pageFiles.addEventListener('change', () => {
        const files = [...pageFiles.files].sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
        pages.push(...files.map(file => ({ file, name: file.name })));
        pageFiles.value = '';
        updateQueue();
      });
      updateQueue();
    }
    form.append(el('div', { class: 'field-row' }, field('Cover image URL', coverUrl), field('Upload a cover', coverFile)));
    const publicPage = current?.published ? link('Open published page ↗',
      path({ Post: 'post', Chapter: 'read', Series: 'series' }[kind], { id: current.id }), 'button') : null;
    form.append(el('div', { class: 'actions' }, publish, draft, publicPage), status);

    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (busy) return;
      const published = event.submitter?.value !== 'draft';
      const formData = new FormData(form);
      const val = name => String(formData.get(name) ?? '').trim();
      const row = { title: val('title'), published };
      if (!row.title) {
        status.textContent = 'Enter a title.';
        return;
      }
      if (kind === 'Post' && published && !val('body')) {
        status.textContent = 'Write the post before publishing.';
        return;
      }
      if (kind === 'Chapter' && published && !pages.length) {
        status.textContent = 'Add at least one page before publishing.';
        return;
      }
      if (kind === 'Chapter' && published && records.Series.some(item => item.id === val('series') && !item.published)) {
        status.textContent = 'Publish the series first.';
        return;
      }
      if (kind === 'Series' && !current && (library.series.some(item => item.id === val('slug')) ||
        records.Series.some(item => item.id === val('slug')))) {
        status.textContent = 'That series URL name is already in use.';
        return;
      }
      if (val('cover') && !safeUrl(val('cover'))) {
        status.textContent = 'Use an HTTP or HTTPS cover image URL.';
        return;
      }
      const unlock = lock();
      try {
        status.textContent = 'Saving…';
        const file = coverFile.files[0];
        if (file && file !== uploadedCover) {
          status.textContent = 'Uploading cover…';
          savedCover = (await upload(file, user)).src;
          uploadedCover = file;
        }
        row.cover = file ? savedCover : val('cover') || null;
        if (kind !== 'Series') {
          row.entry_key = entryKey;
          row.published_at = published ? current?.published_at ?? new Date().toISOString() : current?.published_at ?? null;
        }
        if (kind === 'Post') {
          row.body = val('body');
          row.tags = [...new Set(val('tags').split(/[,،]/).map(tag => tag.trim()).filter(Boolean))];
        } else if (kind === 'Series') {
          row.id = val('slug');
          row.subtitle = val('subtitle');
        } else {
          for (const [index, item] of pages.entries()) {
            if (item.data) continue;
            status.textContent = `Uploading page ${index + 1} of ${pages.length}…`;
            item.data = await upload(item.file, user, true);
          }
          Object.assign(row, { series: val('series'), number: val('number'), language: val('language'),
            direction: val('direction'), pages: pages.map(item => item.data) });
        }
        status.textContent = 'Saving…';
        const table = client.from(tables[kind]);
        const query = kind === 'Series'
          ? current ? table.update(row).eq('id', current.id) : table.insert(row)
          : table.upsert(row, { onConflict: 'entry_key' });
        const { data, error } = await query.select().single();
        if (error) throw error;
        onSaved(data, published ? `${kind} published.` : current?.published ? `${kind} unpublished.` : 'Draft saved.');
      } catch (error) {
        status.textContent = error.message || 'Could not save your changes. Try again.';
      } finally {
        unlock();
      }
    });
    return form;
  }

  connect();
  return page;
}
