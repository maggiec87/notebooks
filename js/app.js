/* 随记本 — 纯前端本地笔记，无任何外部依赖 */
(function () {
  'use strict';

  var LS_KEY = 'suijiben_notes';
  var THEME_KEY = 'suijiben_theme';
  var DB_NAME = 'suijiben_db';
  var STORE = 'notes';

  var $ = function (id) { return document.getElementById(id); };
  var el = {
    themeBtn: $('themeBtn'), exportBtn: $('exportBtn'), exportMenu: $('exportMenu'),
    searchInput: $('searchInput'), noteCount: $('noteCount'), sortBtn: $('sortBtn'),
    sortLabel: $('sortLabel'), tagFilters: $('tagFilters'), noteList: $('noteList'),
    storageHint: $('storageHint'), newNoteBtn: $('newNoteBtn'), emptyNewBtn: $('emptyNewBtn'),
    editorEmpty: $('editorEmpty'), editor: $('editor'), editorMeta: $('editorMeta'),
    backBtn: $('backBtn'), pinBtn: $('pinBtn'), deleteBtn: $('deleteBtn'),
    title: $('noteTitle'), tags: $('noteTags'), toolbar: $('toolbar'),
    body: $('noteBody'), saveStatus: $('saveStatus'), wordCount: $('wordCount'),
    imageInput: $('imageInput'), restoreInput: $('restoreInput'),
    toast: $('toast'), confirmModal: $('confirmModal'), confirmMessage: $('confirmMessage'),
    confirmOk: $('confirmOk'), confirmCancel: $('confirmCancel'), confirmTitle: $('confirmTitle'),
    typeBtn: $('typeBtn'), typeLabel: $('typeLabel'), typeIcon: $('typeIcon'),
    typeModal: $('typeModal'), typeOptions: $('typeOptions'), typeCancelBtn: $('typeCancelBtn'),
    customFormBar: $('customFormBar'), formNotebook: $('formNotebook'),
    formMemo: $('formMemo'), memoList: $('memoList'), memoAddBtn: $('memoAddBtn'),
    formDiary: $('formDiary'), diaryList: $('diaryList'), diaryAddBtn: $('diaryAddBtn')
  };

  var state = {
    notes: [], activeId: null, query: '', tag: null, sort: 'updated',
    dirty: false, db: null, localMode: false, imageTarget: null, typeAction: 'new', ready: false
  };
  var saveTimer = null;
  var toastTimer = null;
  var savedRange = null;
  var confirmResolve = null;

  var TYPES = {
    notebook: { label: '笔记本', icon: '#i-note', mode: 'notebook' },
    memo: { label: '备忘录', icon: '#i-checklist', mode: 'memo' },
    diary: { label: '日记本', icon: '#i-calendar', mode: 'diary' },
    custom: { label: '自定义', icon: '#i-sliders', mode: 'notebook' }
  };
  function activeMode(note) {
    if (!note) return 'notebook';
    if (note.type === 'custom') return TYPES[note.mode] ? note.mode : 'notebook';
    return TYPES[note.type] ? note.type : 'notebook';
  }
  function emptyForms() {
    return { notebook: { html: '' }, memo: { items: [] }, diary: { entries: [] } };
  }
  function computePlain(forms) {
    var parts = [plainFromHtml(forms.notebook.html)];
    (forms.memo.items || []).forEach(function (item) { if (item.text) parts.push(item.text); });
    (forms.diary.entries || []).forEach(function (entry) { if (entry.text) parts.push(entry.text); });
    return parts.filter(Boolean).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  function imageCount(note) {
    var f = note.forms || emptyForms();
    return (String((f.notebook && f.notebook.html) || '').match(/<img\b/gi) || []).length +
      ((f.diary && f.diary.entries) || []).filter(function (e) { return !!e.image; }).length;
  }
  function notePlain(note) {
    if (typeof note.plain === 'string') return note.plain;
    if (note.forms) return computePlain(note.forms);
    return plainFromHtml(note.content || '');
  }
  function typeName(note) {
    var base = TYPES[note.type] ? TYPES[note.type].label : '笔记本';
    return note.type === 'custom' ? base + '（' + TYPES[activeMode(note)].label + '）' : base;
  }

  /* ---------------- 基础工具 ---------------- */
  function uid() {
    return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function escXml(s) {
    return String(s == null ? '' : s)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/[&<>"']/g, function (c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c];
      });
  }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function formatDate(ts, withTime) {
    var d = new Date(ts || Date.now());
    var s = d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
    return withTime ? s + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) : s;
  }
  function formatListDate(ts) {
    var d = new Date(ts || Date.now());
    var now = new Date();
    var today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    if (d.getTime() >= today) return pad(d.getHours()) + ':' + pad(d.getMinutes());
    if (d.getFullYear() === now.getFullYear()) return (d.getMonth() + 1) + '月' + d.getDate() + '日';
    return d.getFullYear() + '/' + (d.getMonth() + 1) + '/' + d.getDate();
  }
  function formatSize(bytes) {
    if (bytes < 1024) return bytes + ' B';
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
    return (bytes / 1024 / 1024).toFixed(1) + ' MB';
  }
  function showToast(msg, type) {
    clearTimeout(toastTimer);
    el.toast.textContent = msg;
    el.toast.className = 'toast show' + (type === 'error' ? ' error' : '');
    toastTimer = setTimeout(function () { el.toast.className = 'toast'; }, 2400);
  }
  function setStatus(text, saving) {
    el.saveStatus.textContent = text;
    el.saveStatus.className = saving ? 'saving' : '';
  }
  function confirmDialog(message, okText, title) {
    return new Promise(function (resolve) {
      confirmResolve = resolve;
      el.confirmMessage.textContent = message;
      el.confirmOk.textContent = okText || '确定';
      el.confirmTitle.textContent = title || '请确认';
      el.confirmModal.hidden = false;
      el.confirmOk.focus();
    });
  }
  function closeConfirm(value) {
    el.confirmModal.hidden = true;
    if (confirmResolve) { var r = confirmResolve; confirmResolve = null; r(!!value); }
  }
  function downloadBlob(blob, filename) {
    if (!window.URL || !window.URL.createObjectURL) { showToast('当前环境不支持文件下载', 'error'); return; }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1500);
  }
  function utf8Bytes(str) {
    var s = unescape(encodeURIComponent(String(str)));
    var out = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
    return out;
  }
  function parseTags(str) {
    var seen = {};
    return String(str || '').split(/[,，、\s]+/).map(function (t) { return t.trim(); })
      .filter(function (t) { if (t && !seen[t]) { seen[t] = 1; return true; } return false; }).slice(0, 12);
  }
  function findNote(id) {
    for (var i = 0; i < state.notes.length; i++) if (state.notes[i].id === id) return state.notes[i];
    return null;
  }
  function isTyping(node) {
    if (!node) return false;
    var tag = (node.tagName || '').toLowerCase();
    return tag === 'input' || tag === 'textarea' || node.isContentEditable === true;
  }

  /* ---------------- 内容清理 ---------------- */
  var ALLOWED = { P: 1, DIV: 1, BR: 1, B: 1, STRONG: 1, I: 1, EM: 1, U: 1, S: 1, H2: 1, H3: 1, BLOCKQUOTE: 1, UL: 1, OL: 1, LI: 1, IMG: 1, HR: 1, SPAN: 1, CODE: 1, PRE: 1 };
  function sanitizeHtml(html) {
    var doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    (function walk(node) {
      Array.prototype.slice.call(node.childNodes).forEach(function (child) {
        if (child.nodeType === 1) {
          var tag = child.tagName.toUpperCase();
          if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'IFRAME' || tag === 'OBJECT' || tag === 'EMBED' || tag === 'LINK' || tag === 'META') {
            child.remove(); return;
          }
          if (!ALLOWED[tag]) {
            while (child.firstChild) node.insertBefore(child.firstChild, child);
            child.remove(); return;
          }
          Array.prototype.slice.call(child.attributes).forEach(function (attr) {
            var name = attr.name.toLowerCase();
            var keep = tag === 'IMG' && (name === 'src' || name === 'alt');
            if (!keep) child.removeAttribute(attr.name);
            else if (name === 'src' && !/^(data:image\/|https?:\/\/)/i.test(attr.value)) child.removeAttribute(attr.name);
          });
          walk(child);
        } else if (child.nodeType !== 3) {
          child.remove();
        }
      });
    })(doc.body);
    return doc.body.innerHTML;
  }
  function plainFromHtml(html) {
    var div = document.createElement('div');
    div.innerHTML = sanitizeHtml(html);
    Array.prototype.slice.call(div.querySelectorAll('br')).forEach(function (br) { br.replaceWith('\n'); });
    Array.prototype.slice.call(div.querySelectorAll('p,div,li,h2,h3,blockquote,pre,hr')).forEach(function (b) {
      b.insertAdjacentText('afterend', '\n');
    });
    return (div.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
  }

  /* ---------------- 本机存储（IndexedDB 优先，localStorage 降级） ---------------- */
  function initStorage() {
    return new Promise(function (resolve) {
      if (!window.indexedDB) { state.localMode = true; return resolve(); }
      var req;
      try { req = indexedDB.open(DB_NAME, 1); }
      catch (e) { state.localMode = true; return resolve(); }
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: 'id' });
      };
      req.onsuccess = function () { state.db = req.result; resolve(); };
      req.onerror = function () { state.localMode = true; resolve(); };
      req.onblocked = function () { state.localMode = true; resolve(); };
    });
  }
  function loadNotes() {
    if (state.localMode || !state.db) {
      try {
        var raw = localStorage.getItem(LS_KEY);
        var arr = raw ? JSON.parse(raw) : [];
        return Promise.resolve(Array.isArray(arr) ? arr : []);
      } catch (e) { return Promise.resolve([]); }
    }
    return new Promise(function (resolve) {
      try {
        var tx = state.db.transaction(STORE, 'readonly');
        var req = tx.objectStore(STORE).getAll();
        req.onsuccess = function () { resolve(req.result || []); };
        req.onerror = function () { resolve([]); };
      } catch (e) { resolve([]); }
    });
  }
  function saveNoteToStore(note) {
    if (state.localMode || !state.db) {
      try {
        var arr = [];
        var raw = localStorage.getItem(LS_KEY);
        if (raw) { var parsed = JSON.parse(raw); if (Array.isArray(parsed)) arr = parsed; }
        var idx = -1;
        for (var i = 0; i < arr.length; i++) if (arr[i].id === note.id) { idx = i; break; }
        if (idx >= 0) arr[idx] = note; else arr.unshift(note);
        localStorage.setItem(LS_KEY, JSON.stringify(arr));
        return Promise.resolve();
      } catch (e) {
        return Promise.reject(e);
      }
    }
    return new Promise(function (resolve, reject) {
      try {
        var tx = state.db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).put(note);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('写入失败')); };
      } catch (e) { reject(e); }
    });
  }
  function removeNoteFromStore(id) {
    if (state.localMode || !state.db) {
      try {
        var raw = localStorage.getItem(LS_KEY);
        var arr = raw ? JSON.parse(raw) : [];
        localStorage.setItem(LS_KEY, JSON.stringify((Array.isArray(arr) ? arr : []).filter(function (n) { return n.id !== id; })));
        return Promise.resolve();
      } catch (e) { return Promise.reject(e); }
    }
    return new Promise(function (resolve, reject) {
      try {
        var tx = state.db.transaction(STORE, 'readwrite');
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('删除失败')); };
      } catch (e) { reject(e); }
    });
  }
  function persistAll() {
    if (state.localMode || !state.db) {
      try { localStorage.setItem(LS_KEY, JSON.stringify(state.notes)); return Promise.resolve(); }
      catch (e) { return Promise.reject(e); }
    }
    return new Promise(function (resolve, reject) {
      try {
        var tx = state.db.transaction(STORE, 'readwrite');
        var os = tx.objectStore(STORE);
        os.clear();
        state.notes.forEach(function (n) { os.put(n); });
        tx.oncomplete = function () { resolve(); };
        tx.onerror = function () { reject(tx.error || new Error('写入失败')); };
      } catch (e) { reject(e); }
    });
  }
  function handleStorageError(err) {
    var quota = err && (err.name === 'QuotaExceededError' || err.code === 22);
    showToast(quota ? '本机空间不足，请删除部分图片或先导出备份' : '保存失败：' + (err && err.message || '未知错误'), 'error');
  }

  /* ---------------- 笔记操作 ---------------- */
  function normalizeNote(n) {
    if (!n || typeof n !== 'object' || !n.id) return null;
    var type = TYPES[n.type] ? n.type : 'notebook';
    var src = n.forms && typeof n.forms === 'object' ? n.forms : {};
    var nb = src.notebook && typeof src.notebook === 'object' ? src.notebook.html : '';
    if (typeof nb !== 'string') nb = typeof n.content === 'string' ? n.content : '';
    var memo = src.memo && Array.isArray(src.memo.items) ? src.memo.items : [];
    var diary = src.diary && Array.isArray(src.diary.entries) ? src.diary.entries : [];
    var validImage = function (v) { return typeof v === 'string' && /^(data:image\/|https?:\/\/)/i.test(v); };
    var forms = {
      notebook: { html: sanitizeHtml(nb) },
      memo: { items: memo.filter(function (i) { return i && typeof i === 'object'; }).map(function (i) {
        return { id: String(i.id || uid()), text: String(i.text || '').slice(0, 2000), done: !!i.done };
      }) },
      diary: { entries: diary.filter(function (e) { return e && typeof e === 'object'; }).map(function (e) {
        return { id: String(e.id || uid()), image: validImage(e.image) ? e.image : '', text: String(e.text || '').slice(0, 5000), layout: e.layout === 'right' ? 'right' : 'left' };
      }) }
    };
    return {
      id: String(n.id),
      title: String(n.title || '').slice(0, 200),
      tags: Array.isArray(n.tags) ? n.tags.map(String).slice(0, 12) : [],
      type: type,
      mode: type === 'custom' && TYPES[n.mode] ? n.mode : TYPES[type].mode,
      forms: forms,
      plain: computePlain(forms),
      createdAt: Number(n.createdAt) || Date.now(),
      updatedAt: Number(n.updatedAt) || Date.now(),
      pinned: !!n.pinned
    };
  }
  function collectActive() {
    var note = findNote(state.activeId);
    if (!note) return null;
    note.title = el.title.value.trim().slice(0, 200);
    note.tags = parseTags(el.tags.value);
    var mode = activeMode(note);
    if (mode === 'notebook') {
      var html = sanitizeHtml(el.body.innerHTML);
      note.forms.notebook.html = html === '<br>' ? '' : html;
    } else if (mode === 'memo') {
      var items = [];
      Array.prototype.slice.call(el.memoList.querySelectorAll('.memo-row')).forEach(function (row) {
        var input = row.querySelector('.memo-text');
        var box = row.querySelector('.memo-check');
        items.push({ id: row.getAttribute('data-id') || uid(), text: input ? input.value.slice(0, 2000) : '', done: !!(box && box.checked) });
      });
      note.forms.memo.items = items;
    } else {
      var entries = [];
      Array.prototype.slice.call(el.diaryList.querySelectorAll('.diary-entry')).forEach(function (block) {
        var area = block.querySelector('.diary-text');
        var img = block.querySelector('.diary-image img');
        entries.push({
          id: block.getAttribute('data-id') || uid(),
          image: img ? img.getAttribute('src') : '',
          text: area ? area.value.slice(0, 5000) : '',
          layout: block.classList.contains('layout-right') ? 'right' : 'left'
        });
      });
      note.forms.diary.entries = entries;
    }
    note.plain = computePlain(note.forms);
    note.updatedAt = Date.now();
    return note;
  }
  function flushSave(silent) {
    clearTimeout(saveTimer);
    if (!state.dirty || !state.activeId) return Promise.resolve();
    state.dirty = false;
    var note = collectActive();
    if (!note) return Promise.resolve();
    setStatus('保存中…', true);
    return saveNoteToStore(note).then(function () {
      setStatus('已自动保存');
      renderList(); renderTags(); updateStorageHint(); updateMeta();
      if (!silent) showToast('已保存到本机');
    }).catch(function (err) { handleStorageError(err); setStatus('保存失败'); });
  }
  function scheduleSave() {
    state.dirty = true;
    setStatus('正在输入…', true);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(function () { flushSave(true); }, 600);
  }
  function updateMeta() {
    var n = findNote(state.activeId);
    if (!n) return;
    el.editorMeta.textContent = '创建于 ' + formatDate(n.createdAt) + ' · 更新于 ' + formatDate(n.updatedAt, true);
  }
  function updateWordCount() {
    var n = findNote(state.activeId);
    var mode = activeMode(n);
    var text = mode === 'notebook' ? plainFromHtml(el.body.innerHTML)
      : mode === 'memo' ? (n ? n.forms.memo.items.map(function (i) { return i.text; }).join('\n') : '')
      : (n ? n.forms.diary.entries.map(function (e) { return e.text; }).join('\n') : '');
    el.wordCount.textContent = text.replace(/\s/g, '').length + ' 字';
  }
  function renderMemo(note) {
    el.memoList.innerHTML = note.forms.memo.items.map(function (item) {
      return '<div class="memo-row' + (item.done ? ' done' : '') + '" data-id="' + esc(item.id) + '">' +
        '<input class="memo-check" type="checkbox" ' + (item.done ? 'checked' : '') + ' aria-label="标记完成">' +
        '<input class="memo-text" type="text" value="' + esc(item.text) + '" placeholder="写一条要点…" maxlength="2000">' +
        '<button class="memo-del" type="button" aria-label="删除要点"><svg class="icon"><use href="#i-x"/></svg></button></div>';
    }).join('');
  }
  function renderDiary(note) {
    el.diaryList.innerHTML = note.forms.diary.entries.map(function (entry, i) {
      var media = entry.image ? '<img src="' + esc(entry.image) + '" alt="日记图片 ' + (i + 1) + '">' : '<svg class="icon"><use href="#i-image"/></svg>';
      return '<div class="diary-entry ' + (entry.layout === 'right' ? 'layout-right' : '') + '" data-id="' + esc(entry.id) + '">' +
        '<div class="diary-media">' +
        '<button class="diary-image' + (entry.image ? ' has-image' : '') + '" type="button" data-role="image" aria-label="插入图片">' + media + '</button>' +
        '<button class="diary-flip" type="button" data-role="flip"><svg class="icon"><use href="#i-swap"/></svg>' +
        (entry.layout === 'right' ? '文左图右' : '图左文右') + '</button>' +
        '</div><div class="diary-content">' +
        '<textarea class="diary-text" placeholder="这一天……" maxlength="5000">' + esc(entry.text) + '</textarea>' +
        '<button class="diary-del" type="button" data-role="delete" aria-label="删除段落"><svg class="icon"><use href="#i-trash"/></svg></button>' +
        '</div></div>';
    }).join('');
  }
  function loadIntoEditor() {
    var n = findNote(state.activeId);
    if (!n) return;
    state.imageTarget = null;
    var mode = activeMode(n);
    el.editor.hidden = false;
    el.editorEmpty.hidden = true;
    el.title.value = n.title;
    el.tags.value = n.tags.join(', ');
    el.body.innerHTML = n.forms.notebook.html || '';
    renderMemo(n); renderDiary(n);
    el.customFormBar.hidden = n.type !== 'custom';
    Array.prototype.slice.call(el.customFormBar.querySelectorAll('[data-mode]')).forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mode') === mode);
    });
    el.formNotebook.hidden = mode !== 'notebook';
    el.formMemo.hidden = mode !== 'memo';
    el.formDiary.hidden = mode !== 'diary';
    el.typeLabel.textContent = TYPES[n.type].label;
    el.typeIcon.querySelector('use').setAttribute('href', TYPES[n.type].icon);
    el.pinBtn.classList.toggle('is-active', !!n.pinned);
    state.dirty = false;
    setStatus('已自动保存');
    updateMeta(); updateWordCount();
  }
  function createNote(type) {
    var chosen = TYPES[type] ? type : 'notebook';
    flushSave(true).then(function () {
      var now = Date.now();
      var note = {
        id: uid(), title: '', tags: [], type: chosen, mode: TYPES[chosen].mode,
        forms: emptyForms(), plain: '', createdAt: now, updatedAt: now, pinned: false
      };
      state.notes.unshift(note);
      state.activeId = note.id;
      state.query = ''; state.tag = null;
      el.searchInput.value = '';
      saveNoteToStore(note).then(function () { updateStorageHint(); }).catch(handleStorageError);
      loadIntoEditor(); renderAll();
      document.body.classList.add('mobile-editing');
      el.title.focus();
    });
  }
  function openTypeModal(action) {
    state.typeAction = action || 'new';
    el.typeModal.hidden = false;
    el.typeOptions.querySelector('button').focus();
  }
  function closeTypeModal() { el.typeModal.hidden = true; }
  function chooseType(type) {
    closeTypeModal();
    if (!TYPES[type]) return;
    if (state.typeAction === 'switch') {
      flushSave(true).then(function () {
        var note = findNote(state.activeId);
        if (!note) return;
        var previousMode = activeMode(note);
        note.type = type;
        note.mode = type === 'custom' ? previousMode : TYPES[type].mode;
        saveNoteToStore(note).then(function () {
          loadIntoEditor(); renderList(); showToast('已切换为' + TYPES[type].label);
        }).catch(handleStorageError);
      });
    } else {
      createNote(type);
    }
  }
  function changeMode(mode) {
    if (!TYPES[mode]) return;
    flushSave(true).then(function () {
      var note = findNote(state.activeId);
      if (!note || note.type !== 'custom') return;
      note.mode = mode;
      saveNoteToStore(note).then(function () { loadIntoEditor(); showToast('编辑形式已切换'); }).catch(handleStorageError);
    });
  }
  function selectNote(id) {
    if (!findNote(id)) return;
    if (id === state.activeId) { document.body.classList.add('mobile-editing'); return; }
    flushSave(true).then(function () {
      state.activeId = id;
      loadIntoEditor(); renderList();
      document.body.classList.add('mobile-editing');
      el.body.scrollTop = 0;
      var scroller = document.querySelector('.editor-scroll');
      if (scroller) scroller.scrollTop = 0;
    });
  }
  function backToList() {
    flushSave(true).then(function () { document.body.classList.remove('mobile-editing'); });
  }
  function deleteNote() {
    var n = findNote(state.activeId);
    if (!n) return;
    confirmDialog('确定删除「' + (n.title || '无标题笔记') + '」吗？删除后无法恢复。', '删除', '删除笔记').then(function (ok) {
      if (!ok) return;
      removeNoteFromStore(n.id).then(function () {
        state.notes = state.notes.filter(function (x) { return x.id !== n.id; });
        state.activeId = null; state.dirty = false;
        el.editor.hidden = true; el.editorEmpty.hidden = false;
        document.body.classList.remove('mobile-editing');
        renderAll(); updateStorageHint(); showToast('笔记已删除');
      }).catch(handleStorageError);
    });
  }
  function togglePin() {
    var n = findNote(state.activeId);
    if (!n) return;
    n.pinned = !n.pinned;
    el.pinBtn.classList.toggle('is-active', n.pinned);
    saveNoteToStore(n).then(function () { renderList(); showToast(n.pinned ? '已置顶' : '已取消置顶'); }).catch(handleStorageError);
  }

  /* ---------------- 列表渲染 ---------------- */
  function updateStorageHint() {
    var bytes = 0;
    state.notes.forEach(function (n) { bytes += JSON.stringify(n).length * 2; });
    el.storageHint.textContent = state.notes.length ? '本机占用约 ' + formatSize(bytes) : '所有数据仅存储在本机';
  }
  function renderTags() {
    var counts = {};
    state.notes.forEach(function (n) { (n.tags || []).forEach(function (t) { counts[t] = (counts[t] || 0) + 1; }); });
    var keys = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a] || a.localeCompare(b, 'zh-CN'); });
    var html = '<button class="tag-chip' + (state.tag === null ? ' active' : '') + '" type="button" data-tag="">全部</button>';
    keys.slice(0, 20).forEach(function (t) {
      html += '<button class="tag-chip' + (state.tag === t ? ' active' : '') + '" type="button" data-tag="' + esc(t) + '">' + esc(t) + ' ' + counts[t] + '</button>';
    });
    el.tagFilters.innerHTML = html;
  }
  function filteredNotes() {
    var q = state.query.trim().toLowerCase();
    var list = state.notes.filter(function (n) {
      if (state.tag && (n.tags || []).indexOf(state.tag) < 0) return false;
      if (!q) return true;
      return (n.title + ' ' + n.plain + ' ' + (n.tags || []).join(' ')).toLowerCase().indexOf(q) >= 0;
    });
    list.sort(function (a, b) {
      if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1;
      if (state.sort === 'created') return b.createdAt - a.createdAt;
      if (state.sort === 'title') return (a.title || '无标题').localeCompare(b.title || '无标题', 'zh-CN');
      return b.updatedAt - a.updatedAt;
    });
    return list;
  }
  function renderList() {
    var list = filteredNotes();
    el.noteCount.textContent = state.notes.length + ' 条笔记' + (list.length !== state.notes.length ? ' · 筛选出 ' + list.length + ' 条' : '');
    if (!list.length) {
      el.noteList.innerHTML = '<div class="list-empty"><svg class="icon"><use href="#i-note"/></svg><br>' +
        (state.notes.length ? '没有匹配的笔记<br>试试其它关键词或标签' : '还没有笔记<br>点击下方「新建笔记」开始记录') + '</div>';
      return;
    }
    el.noteList.innerHTML = list.map(function (n) {
      var tags = (n.tags || []).slice(0, 3).map(function (t) { return '<span class="item-tag">' + esc(t) + '</span>'; }).join('');
      var snippet = n.plain ? n.plain.replace(/\s+/g, ' ').slice(0, 90) : '空白笔记';
      var active = n.id === state.activeId;
      return '<button class="note-item' + (active ? ' active' : '') + '" type="button" role="option" aria-selected="' + active + '" data-id="' + esc(n.id) + '">' +
        (n.pinned ? '<span class="pin-dot"></span>' : '') +
        '<div class="note-item-top"><span class="item-type">' + esc(TYPES[n.type] ? TYPES[n.type].label : '笔记本') + '</span><h3>' + esc(n.title || '无标题笔记') + '</h3><time>' + esc(formatListDate(n.updatedAt)) + '</time></div>' +
        '<p>' + esc(snippet) + '</p>' +
        (tags ? '<div class="item-tags">' + tags + '</div>' : '') + '</button>';
    }).join('');
  }
  function renderAll() { renderTags(); renderList(); updateStorageHint(); }

  /* ---------------- 编辑区：选区、格式、图片 ---------------- */
  function rangeInBody() {
    var sel = window.getSelection && window.getSelection();
    if (sel && sel.rangeCount) {
      var r = sel.getRangeAt(0);
      if (el.body.contains(r.commonAncestorContainer)) return r;
    }
    return null;
  }
  function rememberSelection() { var r = rangeInBody(); if (r) savedRange = r.cloneRange(); }
  function restoreSelection() {
    var r = savedRange || rangeInBody();
    if (r && window.getSelection) {
      var sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(r);
    }
    savedRange = null;
  }
  function insertPlainText(text) {
    var r = rangeInBody();
    if (!r) {
      r = document.createRange();
      r.selectNodeContents(el.body); r.collapse(false);
    }
    r.deleteContents();
    var lines = String(text).split(/\r?\n/);
    var frag = document.createDocumentFragment();
    lines.forEach(function (line, i) {
      if (i) frag.appendChild(document.createElement('br'));
      if (line) frag.appendChild(document.createTextNode(line));
    });
    var last = frag.lastChild;
    r.insertNode(frag);
    if (last) { r.setStartAfter(last); r.collapse(true); }
    var sel = window.getSelection && window.getSelection();
    if (sel) { sel.removeAllRanges(); sel.addRange(r); }
    updateWordCount(); scheduleSave();
  }
  function fileToImageUrl(file) {
    return new Promise(function (resolve, reject) {
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('读取图片失败')); };
      reader.onload = function () {
        var img = new Image();
        img.onerror = function () { reject(new Error('图片解码失败')); };
        img.onload = function () {
          var max = 1600;
          var w = img.naturalWidth || img.width, h = img.naturalHeight || img.height;
          var scale = Math.min(1, max / Math.max(w, h));
          var canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(w * scale));
          canvas.height = Math.max(1, Math.round(h * scale));
          var ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', 0.82));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }
  function insertImages(files) {
    var list = Array.prototype.slice.call(files || []).filter(function (f) { return /^image\//.test(f.type || ''); });
    if (!list.length) return;
    rememberSelection();
    Promise.all(list.map(fileToImageUrl)).then(function (urls) {
      restoreSelection();
      var r = rangeInBody();
      if (!r) { r = document.createRange(); r.selectNodeContents(el.body); r.collapse(false); }
      urls.forEach(function (url) {
        var img = document.createElement('img');
        img.src = url; img.alt = '图片';
        r.deleteContents(); r.insertNode(img);
        r.setStartAfter(img); r.collapse(true);
      });
      var sel = window.getSelection && window.getSelection();
      if (sel) { sel.removeAllRanges(); sel.addRange(r); }
      el.body.focus();
      updateWordCount(); scheduleSave();
      showToast('已插入 ' + urls.length + ' 张图片');
    }).catch(function (err) { showToast(err.message || '图片插入失败', 'error'); });
  }
  function hasFiles(e) {
    var dt = e.dataTransfer;
    return !!(dt && dt.types && Array.prototype.indexOf.call(dt.types, 'Files') >= 0);
  }

  /* ---------------- Excel（.xlsx）导出：纯前端 ZIP + SpreadsheetML ---------------- */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var i = 0; i < 256; i++) {
      var c = i;
      for (var j = 0; j < 8; j++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }
  function colName(n) {
    var s = '';
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
    return s;
  }
  function zipStore(files) {
    var locals = [], centrals = [], offset = 0;
    files.forEach(function (f) {
      var name = utf8Bytes(f.name);
      var data = f.data;
      var crc = crc32(data);
      var local = new Uint8Array(30 + name.length);
      var lv = new DataView(local.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true);
      lv.setUint16(8, 0, true);
      lv.setUint16(10, 0, true); lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, name.length, true);
      lv.setUint16(28, 0, true);
      local.set(name, 30);
      locals.push(local, data);

      var central = new Uint8Array(46 + name.length);
      var cv = new DataView(central.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true); cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
      cv.setUint16(28, name.length, true);
      cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true); cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      central.set(name, 46);
      centrals.push(central);
      offset += local.length + data.length;
    });
    var centralSize = centrals.reduce(function (s, a) { return s + a.length; }, 0);
    var eocd = new Uint8Array(22);
    var ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true); ev.setUint32(16, offset, true);
    return new Blob(locals.concat(centrals, [eocd]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }
  function cell(ref, value, numeric) {
    if (numeric) return '<c r="' + ref + '"><v>' + (Number(value) || 0) + '</v></c>';
    var text = escXml(String(value == null ? '' : value)).slice(0, 32000);
    return '<c r="' + ref + '" t="inlineStr" s="0"><is><t xml:space="preserve">' + text + '</t></is></c>';
  }
  function buildXlsxBlob(notes) {
    var list = (notes || state.notes).slice().sort(function (a, b) { return b.updatedAt - a.updatedAt; });
    var headers = ['标题', '本型', '标签', '创建时间', '更新时间', '正文', '字数', '图片数'];
    var rows = [headers];
    list.forEach(function (n) {
      var plain = notePlain(n);
      rows.push([
        n.title || '无标题笔记',
        typeName(n),
        (n.tags || []).join('、'),
        formatDate(n.createdAt, true),
        formatDate(n.updatedAt, true),
        plain.slice(0, 32000),
        plain.replace(/\s/g, '').length,
        imageCount(n)
      ]);
    });
    var widths = [30, 16, 20, 19, 19, 80, 9, 9];
    var colsXml = '<cols>' + widths.map(function (w, i) {
      return '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + w + '" customWidth="1"/>';
    }).join('') + '</cols>';
    var sheetData = rows.map(function (row, ri) {
      var cells = row.map(function (v, ci) { return cell(colName(ci + 1) + (ri + 1), v, ri > 0 && ci >= 6); }).join('');
      return '<row r="' + (ri + 1) + '">' + cells + '</row>';
    }).join('');
    var sheetXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<dimension ref="A1:H' + rows.length + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
      colsXml + '<sheetData>' + sheetData + '</sheetData>' +
      '<autoFilter ref="A1:H' + rows.length + '"/></worksheet>';
    var contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '</Types>';
    var rels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '</Relationships>';
    var workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheets><sheet name="笔记" sheetId="1" r:id="rId1"/></sheets></workbook>';
    var workbookRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '</Relationships>';
    var styles = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>' +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs>' +
      '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
      '</styleSheet>';
    return zipStore([
      { name: '[Content_Types].xml', data: utf8Bytes(contentTypes) },
      { name: '_rels/.rels', data: utf8Bytes(rels) },
      { name: 'xl/workbook.xml', data: utf8Bytes(workbook) },
      { name: 'xl/_rels/workbook.xml.rels', data: utf8Bytes(workbookRels) },
      { name: 'xl/styles.xml', data: utf8Bytes(styles) },
      { name: 'xl/worksheets/sheet1.xml', data: utf8Bytes(sheetXml) }
    ]);
  }
  function exportXlsx() {
    if (!state.notes.length) { showToast('还没有笔记可导出', 'error'); return; }
    try {
      downloadBlob(buildXlsxBlob(), '随记本-' + formatDate(Date.now()) + '.xlsx');
      showToast('已导出 Excel 表格');
    } catch (e) { showToast('Excel 导出失败：' + e.message, 'error'); }
  }

  /* ---------------- HTML 导出 / JSON 备份 ---------------- */
  function exportedContent(note) {
    var mode = activeMode(note);
    var forms = note.forms || emptyForms();
    if (mode === 'notebook') return sanitizeHtml(forms.notebook.html || note.content || '');
    if (mode === 'memo') {
      return '<ul class="memo">' + (forms.memo.items || []).map(function (item) {
        return '<li' + (item.done ? ' class="done"' : '') + '>' + esc(item.text) + '</li>';
      }).join('') + '</ul>';
    }
    return '<div class="diary">' + (forms.diary.entries || []).map(function (entry) {
      var img = entry.image ? '<img src="' + esc(entry.image) + '" alt="日记图片">' : '';
      var text = '<p>' + esc(entry.text).replace(/\n/g, '<br>') + '</p>';
      return '<div class="row' + (entry.layout === 'right' ? ' right' : '') + '">' +
        (entry.layout === 'right' ? text + img : img + text) + '</div>';
    }).join('') + '</div>';
  }
  function buildHtml(notes) {
    var body = notes.map(function (n) {
      var meta = [typeName(n), n.pinned ? '已置顶' : '', formatDate(n.createdAt, true) + ' 创建', formatDate(n.updatedAt, true) + ' 更新'].filter(Boolean).join(' · ');
      var tags = (n.tags || []).map(function (t) { return '<span class="tag">' + esc(t) + '</span>'; }).join('');
      return '<article class="note"><h2>' + esc(n.title || '无标题笔记') + '</h2>' +
        '<p class="meta">' + esc(meta) + '</p>' +
        (tags ? '<p class="tags">' + tags + '</p>' : '') +
        '<div class="content">' + exportedContent(n) + '</div></article>';
    }).join('');
    return '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8">' +
      '<meta name="viewport" content="width=device-width, initial-scale=1">' +
      '<title>随记本导出 · ' + formatDate(Date.now()) + '</title><style>' +
      ':root{color-scheme:light}*{box-sizing:border-box}body{margin:0;background:#f7f8f6;color:#26302a;font:15px/1.85 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}' +
      '.wrap{max-width:860px;margin:0 auto;padding:40px 20px 80px}header{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:28px;padding-bottom:18px;border-bottom:1px solid #dfe4dd}' +
      'h1{font-size:22px;margin:0}h2{font-size:19px;margin:0 0 6px}.hint{color:#7d887f;font-size:12px;margin:4px 0 0}' +
      'button{border:1px solid #55765a;background:#55765a;color:#fff;border-radius:8px;padding:8px 14px;font-size:13px;cursor:pointer}' +
      '.note{background:#fff;border:1px solid #e3e7e0;border-radius:12px;padding:22px 26px;margin-bottom:18px;page-break-inside:avoid;box-shadow:0 1px 2px rgba(28,40,31,.05)}' +
      '.meta{color:#8b958d;font-size:12px;margin:0 0 8px}.tags{margin:0 0 12px}.tag{display:inline-block;background:#e7efe7;color:#55765a;border-radius:5px;padding:2px 8px;font-size:11px;margin-right:6px}' +
      '.content{line-height:1.9;overflow-wrap:anywhere}.content img{max-width:100%;height:auto;border-radius:8px;margin:12px 0}.content blockquote{margin:1em 0;padding-left:14px;border-left:3px solid #55765a;color:#5f6b63}' +
      '.memo{list-style:none;padding:0;margin:0}.memo li{position:relative;padding:5px 0 5px 26px;border-bottom:1px solid #f0f2ee}.memo li:before{content:"";position:absolute;left:2px;top:11px;width:13px;height:13px;border:1.5px solid #9aa89b;border-radius:3px}.memo li.done{color:#8b958d;text-decoration:line-through}.memo li.done:before{background:#55765a;border-color:#55765a}' +
      '.diary .row{display:flex;gap:16px;align-items:flex-start;margin:14px 0;page-break-inside:avoid}.diary .row.right{flex-direction:row-reverse}.diary .row>img{width:42%;max-width:320px;flex:none;object-fit:cover;margin:0}.diary .row>p{flex:1;margin:0}' +
      '@media(max-width:600px){.wrap{padding:24px 14px 60px}.note{padding:18px}.diary .row{flex-direction:column}.diary .row.right{flex-direction:column-reverse}.diary .row>img{width:100%;max-width:none}}' +
      '@media print{body{background:#fff}button{display:none}.note{border:0;box-shadow:none;padding:0 0 20px;border-bottom:1px solid #ddd;border-radius:0}}' +
      '</style></head><body><div class="wrap"><header><div><h1>随记本</h1><p class="hint">' + notes.length + ' 条笔记 · 导出于 ' + formatDate(Date.now(), true) + '</p></div>' +
      '<button type="button" onclick="window.print()">打印 / 存为 PDF</button></header>' + body + '</div></body></html>';
  }
  function exportHtml(onlyActive) {
    var notes;
    if (onlyActive) {
      var n = findNote(state.activeId);
      if (!n) { showToast('请先选择一条笔记', 'error'); return; }
      notes = [n];
    } else {
      if (!state.notes.length) { showToast('还没有笔记可导出', 'error'); return; }
      notes = state.notes.slice();
    }
    downloadBlob(new Blob([buildHtml(notes)], { type: 'text/html;charset=utf-8' }),
      (onlyActive ? '笔记-' + (notes[0].title || '无标题') : '随记本全部笔记') + '-' + formatDate(Date.now()) + '.html');
    showToast('已导出 HTML 文件');
  }
  function exportBackup() {
    if (!state.notes.length) { showToast('还没有笔记可备份', 'error'); return; }
    var data = { app: 'suijiben', version: 1, exportedAt: new Date().toISOString(), notes: state.notes };
    downloadBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }),
      '随记本备份-' + formatDate(Date.now()) + '.json');
    showToast('已导出备份文件');
  }
  function restoreBackup(file) {
    var reader = new FileReader();
    reader.onerror = function () { showToast('读取备份失败', 'error'); };
    reader.onload = function () {
      var data;
      try { data = JSON.parse(reader.result); } catch (e) { showToast('不是有效的 JSON 备份文件', 'error'); return; }
      var raw = Array.isArray(data) ? data : (data && data.notes);
      if (!Array.isArray(raw)) { showToast('备份文件格式不正确', 'error'); return; }
      var notes = raw.map(normalizeNote).filter(Boolean);
      confirmDialog('将用备份中的 ' + notes.length + ' 条笔记替换当前所有笔记，确定继续？建议先导出一份备份。', '恢复', '恢复备份').then(function (ok) {
        if (!ok) return;
        state.notes = notes;
        state.activeId = null; state.dirty = false;
        el.editor.hidden = true; el.editorEmpty.hidden = false;
        document.body.classList.remove('mobile-editing');
        persistAll().then(function () { renderAll(); showToast('已恢复 ' + notes.length + ' 条笔记'); }).catch(handleStorageError);
      });
    };
    reader.readAsText(file);
  }

  /* ---------------- 主题与事件 ---------------- */
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    var use = el.themeBtn.querySelector('use');
    if (use) use.setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'dark' ? '#171b18' : '#f7f8f6');
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* 忽略隐私模式 */ }
  }
  function closeMenu() {
    el.exportMenu.hidden = true;
    el.exportBtn.setAttribute('aria-expanded', 'false');
  }
  function handleExportAction(action) {
    if (action === 'export-xlsx') flushSave(true).then(exportXlsx);
    else if (action === 'export-html-all') flushSave(true).then(function () { exportHtml(false); });
    else if (action === 'export-html-one') flushSave(true).then(function () { exportHtml(true); });
    else if (action === 'backup') flushSave(true).then(exportBackup);
    else if (action === 'restore') el.restoreInput.click();
  }
  function bindEvents() {
    el.themeBtn.addEventListener('click', function () {
      applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });
    el.exportBtn.addEventListener('click', function (e) {
      e.stopPropagation();
      var open = el.exportMenu.hidden;
      el.exportMenu.hidden = !open;
      el.exportBtn.setAttribute('aria-expanded', String(open));
    });
    el.exportMenu.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-action]');
      if (!btn) return;
      closeMenu(); handleExportAction(btn.getAttribute('data-action'));
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('.dropdown-wrap')) closeMenu();
    });
    el.searchInput.addEventListener('input', function () { state.query = el.searchInput.value; renderList(); });
    el.sortBtn.addEventListener('click', function () {
      var modes = [['updated', '最近更新'], ['created', '最早创建'], ['title', '标题排序']];
      var i = modes.findIndex(function (m) { return m[0] === state.sort; });
      var next = modes[(i + 1) % modes.length];
      state.sort = next[0]; el.sortLabel.textContent = next[1]; renderList();
    });
    el.tagFilters.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-tag]');
      if (!btn) return;
      var tag = btn.getAttribute('data-tag');
      state.tag = tag ? tag : null;
      renderTags(); renderList();
    });
    el.noteList.addEventListener('click', function (e) {
      var btn = e.target.closest('.note-item');
      if (btn) selectNote(btn.getAttribute('data-id'));
    });
    el.newNoteBtn.addEventListener('click', function () { openTypeModal('new'); });
    el.emptyNewBtn.addEventListener('click', function () { openTypeModal('new'); });
    el.typeBtn.addEventListener('click', function () { openTypeModal('switch'); });
    el.typeOptions.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-type]');
      if (btn) chooseType(btn.getAttribute('data-type'));
    });
    el.typeCancelBtn.addEventListener('click', closeTypeModal);
    el.typeModal.addEventListener('click', function (e) { if (e.target === el.typeModal) closeTypeModal(); });
    el.customFormBar.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-mode]');
      if (btn) changeMode(btn.getAttribute('data-mode'));
    });
    el.backBtn.addEventListener('click', backToList);
    el.deleteBtn.addEventListener('click', deleteNote);
    el.pinBtn.addEventListener('click', togglePin);

    [el.title, el.tags, el.body].forEach(function (node) {
      node.addEventListener('input', function () {
        if (node === el.body) updateWordCount();
        scheduleSave();
      });
      node.addEventListener('blur', function () { if (state.dirty) flushSave(true); });
    });
    el.tags.addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); el.tags.blur(); } });

    el.memoAddBtn.addEventListener('click', function () {
      flushSave(true).then(function () {
        var n = findNote(state.activeId);
        if (!n) return;
        n.forms.memo.items.push({ id: uid(), text: '', done: false });
        renderMemo(n); scheduleSave();
        var rows = el.memoList.querySelectorAll('.memo-text');
        if (rows.length) rows[rows.length - 1].focus();
      });
    });
    el.memoList.addEventListener('input', function (e) {
      if (!e.target.classList.contains('memo-text')) return;
      var row = e.target.closest('.memo-row');
      var n = findNote(state.activeId);
      if (!row || !n) return;
      var item = n.forms.memo.items.filter(function (i) { return i.id === row.getAttribute('data-id'); })[0];
      if (!item) return;
      item.text = e.target.value.slice(0, 2000);
      updateWordCount(); scheduleSave();
    });
    el.memoList.addEventListener('change', function (e) {
      if (!e.target.classList.contains('memo-check')) return;
      var row = e.target.closest('.memo-row');
      var n = findNote(state.activeId);
      if (!row || !n) return;
      var item = n.forms.memo.items.filter(function (i) { return i.id === row.getAttribute('data-id'); })[0];
      if (!item) return;
      item.done = e.target.checked;
      row.classList.toggle('done', item.done);
      scheduleSave();
    });
    el.memoList.addEventListener('click', function (e) {
      if (!e.target.closest('.memo-del')) return;
      var row = e.target.closest('.memo-row');
      var n = findNote(state.activeId);
      if (!row || !n) return;
      n.forms.memo.items = n.forms.memo.items.filter(function (i) { return i.id !== row.getAttribute('data-id'); });
      renderMemo(n); updateWordCount(); scheduleSave();
    });

    el.diaryAddBtn.addEventListener('click', function () {
      flushSave(true).then(function () {
        var n = findNote(state.activeId);
        if (!n) return;
        n.forms.diary.entries.push({ id: uid(), image: '', text: '', layout: 'left' });
        renderDiary(n); scheduleSave();
        var areas = el.diaryList.querySelectorAll('.diary-text');
        if (areas.length) areas[areas.length - 1].focus();
      });
    });
    el.diaryList.addEventListener('input', function (e) {
      if (!e.target.classList.contains('diary-text')) return;
      var block = e.target.closest('.diary-entry');
      var n = findNote(state.activeId);
      if (!block || !n) return;
      var entry = n.forms.diary.entries.filter(function (x) { return x.id === block.getAttribute('data-id'); })[0];
      if (!entry) return;
      entry.text = e.target.value.slice(0, 5000);
      updateWordCount(); scheduleSave();
    });
    el.diaryList.addEventListener('click', function (e) {
      var btn = e.target.closest('[data-role]');
      if (!btn) return;
      var block = btn.closest('.diary-entry');
      var n = findNote(state.activeId);
      if (!block || !n) return;
      var id = block.getAttribute('data-id');
      var role = btn.getAttribute('data-role');
      if (role === 'image') {
        state.imageTarget = id;
        el.imageInput.click();
      } else if (role === 'flip') {
        var entry = n.forms.diary.entries.filter(function (x) { return x.id === id; })[0];
        if (!entry) return;
        entry.layout = entry.layout === 'right' ? 'left' : 'right';
        renderDiary(n); scheduleSave();
      } else if (role === 'delete') {
        n.forms.diary.entries = n.forms.diary.entries.filter(function (x) { return x.id !== id; });
        renderDiary(n); updateWordCount(); scheduleSave();
      }
    });

    el.toolbar.addEventListener('mousedown', function (e) {
      if (e.target.closest('button')) { e.preventDefault(); rememberSelection(); }
    });
    el.toolbar.addEventListener('click', function (e) {
      var btn = e.target.closest('button[data-cmd]');
      if (!btn) return;
      var cmd = btn.getAttribute('data-cmd');
      if (cmd === 'image') { state.imageTarget = null; rememberSelection(); el.imageInput.click(); return; }
      el.body.focus();
      restoreSelection();
      if (typeof document.execCommand !== 'function') return;
      if (cmd === 'formatBlock') document.execCommand('formatBlock', false, btn.getAttribute('data-value'));
      else document.execCommand(cmd, false, null);
      scheduleSave(); updateWordCount();
    });
    el.body.addEventListener('paste', function (e) {
      var items = e.clipboardData && e.clipboardData.items;
      if (items) {
        var images = [];
        for (var i = 0; i < items.length; i++) {
          if (String(items[i].type).indexOf('image/') === 0) {
            var f = items[i].getAsFile && items[i].getAsFile();
            if (f) images.push(f);
          }
        }
        if (images.length) { e.preventDefault(); insertImages(images); return; }
      }
      var text = (e.clipboardData && e.clipboardData.getData('text/plain')) || '';
      if (text) { e.preventDefault(); insertPlainText(text); }
    });
    el.body.addEventListener('dragover', function (e) { if (hasFiles(e)) e.preventDefault(); });
    el.body.addEventListener('drop', function (e) {
      if (hasFiles(e)) { e.preventDefault(); insertImages(e.dataTransfer.files); }
    });
    el.imageInput.addEventListener('change', function () {
      var files = el.imageInput.files;
      el.imageInput.value = '';
      if (!files || !files.length) return;
      if (state.imageTarget) {
        var target = state.imageTarget;
        state.imageTarget = null;
        var note = findNote(state.activeId);
        var entry = note && note.forms.diary.entries.filter(function (x) { return x.id === target; })[0];
        if (!entry) return;
        fileToImageUrl(files[0]).then(function (url) {
          entry.image = url;
          renderDiary(note); scheduleSave(); showToast('已插入图片');
        }).catch(function (err) { showToast(err.message || '图片插入失败', 'error'); });
      } else {
        insertImages(files);
      }
    });
    el.restoreInput.addEventListener('change', function () {
      if (el.restoreInput.files && el.restoreInput.files[0]) restoreBackup(el.restoreInput.files[0]);
      el.restoreInput.value = '';
    });

    el.confirmOk.addEventListener('click', function () { closeConfirm(true); });
    el.confirmCancel.addEventListener('click', function () { closeConfirm(false); });
    el.confirmModal.addEventListener('click', function (e) { if (e.target === el.confirmModal) closeConfirm(false); });

    document.addEventListener('keydown', function (e) {
      var mod = e.ctrlKey || e.metaKey;
      var key = String(e.key || '').toLowerCase();
      if (mod && key === 's') { e.preventDefault(); flushSave(false); }
      else if (mod && key === 'k') { e.preventDefault(); el.searchInput.focus(); el.searchInput.select(); }
      else if (e.key === '/' && !isTyping(e.target)) { e.preventDefault(); el.searchInput.focus(); }
      else if (e.key === 'Escape') {
        if (!el.typeModal.hidden) closeTypeModal();
        else if (!el.confirmModal.hidden) closeConfirm(false);
        else if (!el.exportMenu.hidden) closeMenu();
        else if (document.body.classList.contains('mobile-editing')) backToList();
      }
    });
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden' && state.dirty) flushSave(true);
    });
    window.addEventListener('beforeunload', function () {
      if (state.dirty) { var n = collectActive(); if (n) saveNoteToStore(n); state.dirty = false; }
    });
  }

  /* ---------------- 启动 ---------------- */
  function init() {
    var savedTheme = null;
    try { savedTheme = localStorage.getItem(THEME_KEY); } catch (e) { /* 忽略 */ }
    var prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(savedTheme || (prefersDark ? 'dark' : 'light'));
    bindEvents();
    initStorage().then(function () {
      return loadNotes();
    }).then(function (notes) {
      var loaded = (notes || []).map(normalizeNote).filter(Boolean);
      var seen = {};
      loaded.forEach(function (n) { seen[n.id] = 1; });
      state.notes.forEach(function (n) { if (!seen[n.id]) loaded.push(n); });
      state.notes = loaded;
      if (!state.notes.length) { el.editor.hidden = true; el.editorEmpty.hidden = false; }
      state.ready = true;
      renderAll();
    }).catch(function () { state.ready = true; showToast('读取本机笔记失败', 'error'); });
  }

  /* 供自动化测试与调试使用 */
  window.__notesApp = {
    state: state,
    createNote: createNote,
    selectNote: selectNote,
    flushSave: flushSave,
    deleteNote: deleteNote,
    buildXlsxBlob: buildXlsxBlob,
    buildHtml: buildHtml,
    sanitizeHtml: sanitizeHtml,
    plainFromHtml: plainFromHtml,
    parseTags: parseTags,
    zipStore: zipStore,
    crc32: crc32,
    chooseType: chooseType,
    changeMode: changeMode,
    openTypeModal: openTypeModal,
    closeTypeModal: closeTypeModal,
    renderMemo: renderMemo,
    renderDiary: renderDiary,
    getAll: function () { return state.notes.slice(); },
    closeConfirm: closeConfirm
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
