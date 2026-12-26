// icon-color: brown; icon-glyph: pen-nib;
/**
 * Pureline for Scriptable — self-contained launcher + native storage bridge.
 *
 * The editor HTML/CSS/JS is embedded below as a single string, so the script
 * runs fully offline inside a Scriptable WebView.
 *
 * Page -> native: the page navigates a hidden iframe to
 *   pureline://action?type=open|save|saveAs|ready|new
 * and shouldAllowRequest cancels the navigation and handles the action.
 *
 * Native -> page: evaluateJavaScript drives window.__pureline:
 *   pull(), pushBegin(name, length), pushChunk(offset, text), pushEnd()
 *   plus nativeOpenCanceled/nativeSaveCanceled/nativeLoadEmpty/nativeSaved/
 *   nativeError.
 *
 * Documents live as plain .txt files in the Scriptable iCloud documents
 * directory when iCloud is available, otherwise in local documents. Autosave
 * writes directly to the active file; the last file name is remembered in a
 * small local state file so the next launch restores it. A New document
 * (type=new) clears the active file and remembered name.
 */

(async function () {
  'use strict';

  var PURELINE_HTML = /*__PURELINE_HTML__*/;
  var APP_VERSION = '__PURELINE_VERSION__';
  var REPO = 'HC-NC/pureline';
  var RELEASE_API = 'https://api.github.com/repos/' + REPO + '/releases/latest';
  var UPDATE_ASSET = 'Pureline.scriptable.js';
  var HOST_MARKER = '<script>window.__purelineHost = "scriptable"; window.__purelineVersion = '
    + JSON.stringify(APP_VERSION).replace(/</g, '\\u003c') + ';<\/script>';
  var CHUNK_SIZE = 64 * 1024;
  var STATE_FILE = 'pureline-state.json';
  var CONFIG_FILE = 'pureline-config.json';
  var DRAFT_FILE = 'pureline-draft.txt';
  var MAX_RECENT = 8;

  var localFm = FileManager.local();
  var cloudFm = null;
  var activePath = null;
  var activeName = null;
  var loaded = false;
  var queue = [];
  var chain = Promise.resolve();
  var wv = null;

  // --- file system helpers -------------------------------------------------

  function docManager() {
    if (!cloudFm) {
      try {
        var candidate = FileManager.iCloud();
        candidate.documentsDirectory();
        cloudFm = candidate;
      } catch (err) {
        cloudFm = localFm;
      }
    }
    return cloudFm;
  }

  function stateDir() {
    try {
      if (typeof localFm.libraryDirectory === 'function') return localFm.libraryDirectory();
    } catch (err) {
      /* fall through */
    }
    return localFm.documentsDirectory();
  }

  function stateFilePath() {
    return localFm.joinPath(stateDir(), STATE_FILE);
  }

  function configFilePath() {
    return localFm.joinPath(stateDir(), CONFIG_FILE);
  }

  function readConfigRaw() {
    try {
      var path = configFilePath();
      if (!localFm.fileExists(path)) return null;
      var raw = localFm.readString(path);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? raw : null;
    } catch (err) {
      return null;
    }
  }

  function scriptString(value) {
    return JSON.stringify(String(value == null ? '' : value))
      .replace(/</g, '\\u003c')
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  function emptyState() {
    return { fileName: null, recent: [], draft: null };
  }

  function normalizeRecentEntries(raw) {
    var out = [];
    if (!Array.isArray(raw)) return out;
    for (var i = 0; i < raw.length && out.length < MAX_RECENT; i += 1) {
      var entry = raw[i];
      if (!entry || typeof entry.path !== 'string' || !entry.path) continue;
      var name = typeof entry.name === 'string' && entry.name
        ? entry.name
        : localFm.fileName(entry.path, true);
      out.push({
        path: entry.path,
        name: name || 'untitled.txt',
        openedAt: Number(entry.openedAt) || 0,
      });
    }
    return out;
  }

  function readState() {
    try {
      var path = stateFilePath();
      if (!localFm.fileExists(path)) return emptyState();
      var raw = localFm.readString(path);
      if (!raw) return emptyState();
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return emptyState();
      var fileName = typeof parsed.fileName === 'string' && parsed.fileName.trim()
        ? parsed.fileName.trim()
        : null;
      var draft = null;
      if (parsed.draft && typeof parsed.draft === 'object') {
        var draftName = typeof parsed.draft.name === 'string' && parsed.draft.name.trim()
          ? parsed.draft.name.trim()
          : null;
        draft = {
          name: draftName,
          updatedAt: Number(parsed.draft.updatedAt) || 0,
        };
      }
      return {
        fileName: fileName,
        recent: normalizeRecentEntries(parsed.recent),
        draft: draft,
      };
    } catch (err) {
      return emptyState();
    }
  }

  function writeStateObject(state) {
    try {
      var dir = stateDir();
      if (!localFm.fileExists(dir) && typeof localFm.createDirectory === 'function') {
        localFm.createDirectory(dir, true);
      }
      localFm.writeString(stateFilePath(), JSON.stringify({
        version: 2,
        fileName: state.fileName || null,
        recent: state.recent || [],
        draft: state.draft || null,
      }));
    } catch (err) {
      /* state is a convenience; saving still succeeds without it */
    }
  }

  function updateState(patch) {
    var state = readState();
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'fileName')) {
      state.fileName = patch.fileName || null;
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'recent')) {
      state.recent = normalizeRecentEntries(patch.recent);
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'draft')) {
      state.draft = patch.draft || null;
    }
    writeStateObject(state);
    return state;
  }

  function touchRecent(filePath, fileName) {
    if (!filePath || !fileName) return;
    var state = readState();
    var next = [{ path: filePath, name: fileName, openedAt: Date.now() }];
    for (var i = 0; i < state.recent.length; i += 1) {
      var entry = state.recent[i];
      if (entry.path === filePath) continue;
      next.push(entry);
    }
    state.recent = next.slice(0, MAX_RECENT);
    writeStateObject(state);
  }

  function draftFilePath() {
    return localFm.joinPath(stateDir(), DRAFT_FILE);
  }

  function removeDraftFile() {
    try {
      var path = draftFilePath();
      if (localFm.fileExists(path)) localFm.remove(path);
    } catch (err) {
      /* best-effort */
    }
  }

  function sanitizeFileName(input, maxLength) {
    var text = String(input == null ? '' : input);
    text = text.replace(/\.txt$/i, '');
    text = text.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim();
    if (maxLength && text.length > maxLength) text = text.slice(0, maxLength).trim();
    if (!text) text = 'untitled';
    return text + '.txt';
  }

  function suggestFileName(content) {
    var lines = String(content == null ? '' : content).split('\n');
    var first = '';
    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i].trim();
      if (line) {
        first = line;
        break;
      }
    }
    return sanitizeFileName(first, 32);
  }

  function uniqueTarget(fm, fileName) {
    var dir = fm.documentsDirectory();
    var candidate = sanitizeFileName(fileName, 80);
    var path = fm.joinPath(dir, candidate);
    if (!fm.fileExists(path)) return { path: path, name: candidate };
    var stem = candidate.replace(/\.txt$/i, '');
    for (var i = 2; i < 10000; i += 1) {
      var next = stem + ' (' + i + ').txt';
      var nextPath = fm.joinPath(dir, next);
      if (!fm.fileExists(nextPath)) return { path: nextPath, name: next };
    }
    var fallback = stem + ' ' + Date.now() + '.txt';
    return { path: fm.joinPath(dir, fallback), name: fallback };
  }

  function readIncomingCapture() {
    try {
      if (typeof args === 'undefined' || !args) return null;
      var params = args.queryParameters && typeof args.queryParameters === 'object'
        ? args.queryParameters
        : {};
      var parts = [];
      if (Array.isArray(args.plainTexts)) {
        for (var i = 0; i < args.plainTexts.length; i += 1) {
          if (typeof args.plainTexts[i] === 'string' && args.plainTexts[i]) {
            parts.push(args.plainTexts[i]);
          }
        }
      }
      if (parts.length === 0 && typeof params.text === 'string' && params.text) {
        parts.push(params.text);
      }
      var text = parts.join('\n');
      if (!text) return null;
      var mode = params.mode === 'new' || params.mode === 'append' ? params.mode : null;
      var name = typeof params.name === 'string' && params.name ? params.name : null;
      return { text: text, name: name, mode: mode };
    } catch (err) {
      return null;
    }
  }

  var pendingCapture = readIncomingCapture();

  function isInside(path, dir) {
    var text = String(path);
    var root = String(dir);
    var prefix = root.charAt(root.length - 1) === '/' ? root : root + '/';
    return text.indexOf(prefix) === 0;
  }

  function isCancel(err) {
    if (!err) return false;
    var text = String(err.message || err);
    return /cancel|dismiss|abort/i.test(text) || err.code === 20 || err.name === 'AbortError';
  }

  // --- page bridge ---------------------------------------------------------

  function jsString(value) {
    return JSON.stringify(String(value == null ? '' : value))
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
  }

  async function safeEval(code) {
    try {
      return await wv.evaluateJavaScript(code, false);
    } catch (err) {
      return null;
    }
  }

  async function pullDocument() {
    var value = await wv.evaluateJavaScript('window.__pureline.pull()', false);
    return value == null ? '' : String(value);
  }

  async function pullDocumentNullable() {
    try {
      var value = await wv.evaluateJavaScript('window.__pureline.pull()', false);
      return value == null ? null : String(value);
    } catch (err) {
      return null;
    }
  }

  async function pushDocument(name, content) {
    var fileName = String(name || 'untitled.txt');
    var text = String(content == null ? '' : content);
    await wv.evaluateJavaScript(
      'window.__pureline.pushBegin(' + JSON.stringify(fileName) + ', ' + text.length + ')',
      false
    );
    var offset = 0;
    while (offset < text.length) {
      var end = Math.min(text.length, offset + CHUNK_SIZE);
      if (end < text.length) {
        var code = text.charCodeAt(end - 1);
        if (code >= 0xd800 && code <= 0xdbff) end += 1; // keep surrogate pairs whole
      }
      var chunk = text.slice(offset, end);
      await wv.evaluateJavaScript(
        'window.__pureline.pushChunk(' + offset + ', ' + jsString(chunk) + ')',
        false
      );
      offset = end;
    }
    await wv.evaluateJavaScript('window.__pureline.pushEnd()', false);
  }

  async function pushError(operation, err) {
    var message = err && err.message ? String(err.message) : String(err || 'Unknown error');
    await safeEval(
      'window.__pureline.nativeError(' + jsString(operation) + ', ' + jsString(message) + ')'
    );
  }

  async function readPath(filePath) {
    var fm = docManager();
    if (!fm.fileExists(filePath)) return null;
    try {
      if (typeof fm.isFileStoredIniCloud === 'function' && fm.isFileStoredIniCloud(filePath)) {
        if (
          typeof fm.isFileDownloaded === 'function'
          && !fm.isFileDownloaded(filePath)
          && typeof fm.downloadFileFromiCloud === 'function'
        ) {
          await fm.downloadFileFromiCloud(filePath);
        }
      }
      var content = fm.readString(filePath);
      if (content == null) return null;
      return String(content);
    } catch (err) {
      return null;
    }
  }

  async function readManaged(fileName) {
    var fm = docManager();
    var path = fm.joinPath(fm.documentsDirectory(), fileName);
    var content = await readPath(path);
    if (content == null) return null;
    return { path: path, content: content };
  }

  // --- actions -------------------------------------------------------------

  async function handleReady() {
    var state = readState();
    var doc = state.fileName ? await readManaged(state.fileName) : null;
    if (doc) {
      activePath = doc.path;
      activeName = state.fileName;
      touchRecent(activePath, activeName);
      await pushDocument(activeName, doc.content);
      return;
    }
    activePath = null;
    activeName = null;
    await safeEval('window.__pureline.nativeLoadEmpty()');
  }

  async function deliverCapture() {
    if (!pendingCapture) return;
    var capture = pendingCapture;
    pendingCapture = null;
    await safeEval(
      'window.__pureline.nativeCapture('
      + jsString(capture.text) + ', '
      + jsString(capture.name || '') + ', '
      + jsString(capture.mode || '') + ')'
    );
  }

  async function handleOpen() {
    var paths;
    try {
      paths = await DocumentPicker.open(['public.plain-text']);
    } catch (err) {
      if (isCancel(err)) {
        await safeEval('window.__pureline.nativeOpenCanceled()');
        return;
      }
      throw err;
    }
    if (!paths || paths.length === 0) {
      await safeEval('window.__pureline.nativeOpenCanceled()');
      return;
    }

    var picked = String(paths[0]);
    var fm = docManager();
    if (typeof fm.downloadFileFromiCloud === 'function') {
      try {
        await fm.downloadFileFromiCloud(picked);
      } catch (downloadErr) {
        /* local files do not need downloading */
      }
    }
    var content = fm.readString(picked);
    if (content == null) throw new Error('The selected file could not be read.');
    content = String(content);

    var docsDir = fm.documentsDirectory();
    var pickedName = fm.fileName(picked, true);
    if (!/\.txt$/i.test(pickedName)) {
      pickedName = pickedName.replace(/\.[^.]+$/, '') + '.txt';
    }

    var nextPath;
    var nextName;
    if (isInside(picked, docsDir)) {
      nextPath = picked;
      nextName = fm.fileName(picked, true);
    } else {
      var target = uniqueTarget(fm, pickedName);
      fm.writeString(target.path, content);
      nextPath = target.path;
      nextName = target.name;
    }

    await pushDocument(nextName, content);
    activePath = nextPath;
    activeName = nextName;
    updateState({ fileName: activeName });
    touchRecent(activePath, activeName);
  }

  async function handleNew() {
    activePath = null;
    activeName = null;
    updateState({ fileName: null });
  }

  async function handleRecentList() {
    var state = readState();
    var fm = docManager();
    var list = [];
    for (var i = 0; i < state.recent.length; i += 1) {
      var entry = state.recent[i];
      var unavailable = true;
      try {
        unavailable = !fm.fileExists(entry.path);
      } catch (err) {
        unavailable = true;
      }
      list.push({
        id: entry.path,
        name: entry.name,
        openedAt: entry.openedAt,
        unavailable: unavailable,
      });
    }
    await safeEval('window.__pureline.nativeRecentList(' + jsString(JSON.stringify(list)) + ')');
  }

  async function handleRecentOpen(id) {
    var state = readState();
    var entry = null;
    for (var i = 0; i < state.recent.length; i += 1) {
      if (state.recent[i].path === id) {
        entry = state.recent[i];
        break;
      }
    }
    if (!entry) {
      await safeEval('window.__pureline.nativeOpenCanceled()');
      return;
    }
    var content = await readPath(entry.path);
    if (content == null) {
      await safeEval('window.__pureline.nativeOpenCanceled()');
      return;
    }
    await pushDocument(entry.name, content);
    activePath = entry.path;
    activeName = entry.name;
    updateState({ fileName: activeName });
    touchRecent(activePath, activeName);
  }

  async function handleRecentRemove(id) {
    var state = readState();
    var kept = [];
    for (var i = 0; i < state.recent.length; i += 1) {
      if (state.recent[i].path !== id) kept.push(state.recent[i]);
    }
    updateState({ recent: kept });
    await safeEval('window.__pureline.nativeRecentRemoved()');
  }

  async function handleDraftSave(nameParam) {
    var content = await pullDocumentNullable();
    if (content === null) {
      await safeEval('window.__pureline.nativeDraftSaved()');
      return;
    }
    if (!content) {
      removeDraftFile();
      updateState({ draft: null });
    } else {
      try {
        var dir = stateDir();
        if (!localFm.fileExists(dir) && typeof localFm.createDirectory === 'function') {
          localFm.createDirectory(dir, true);
        }
        localFm.writeString(draftFilePath(), content);
        var state = readState();
        var draftName = nameParam !== null && nameParam !== undefined
          ? (nameParam ? nameParam : null)
          : (activeName || state.fileName || null);
        updateState({ draft: { name: draftName, updatedAt: Date.now() } });
      } catch (err) {
        /* best-effort recovery draft */
      }
    }
    await safeEval('window.__pureline.nativeDraftSaved()');
  }

  async function handleDraftRead() {
    var state = readState();
    var draft = state.draft;
    var path = draftFilePath();
    if (!draft || !localFm.fileExists(path)) {
      await safeEval('window.__pureline.nativeDraftEmpty()');
      return;
    }
    var content = localFm.readString(path);
    if (content == null || content.length === 0) {
      removeDraftFile();
      updateState({ draft: null });
      await safeEval('window.__pureline.nativeDraftEmpty()');
      return;
    }
    await safeEval(
      'window.__pureline.nativeDraftMeta(' + jsString(draft.name || '') + ', ' + Number(draft.updatedAt || 0) + ')'
    );
    await pushDocument(draft.name || 'untitled.txt', String(content));
  }

  async function handleDraftClear() {
    removeDraftFile();
    updateState({ draft: null });
    await safeEval('window.__pureline.nativeDraftCleared()');
  }

  async function handleConfigSave() {
    var json = await safeEval('window.__pureline.takeConfig()');
    if (json != null) {
      var raw = String(json);
      var valid = false;
      try {
        var parsed = JSON.parse(raw);
        valid = Boolean(parsed && typeof parsed === 'object');
      } catch (err) {
        valid = false;
      }
      if (valid) {
        try {
          var dir = stateDir();
          if (!localFm.fileExists(dir) && typeof localFm.createDirectory === 'function') {
            localFm.createDirectory(dir, true);
          }
          localFm.writeString(configFilePath(), raw);
        } catch (err) {
          /* config persistence is best-effort */
        }
      }
    }
    await safeEval('window.__pureline.nativeConfigSaved()');
  }

  // --- self-update ---------------------------------------------------------

  function versionParts(value) {
    return String(value || '').replace(/^v/i, '').split(/[^0-9]+/).filter(Boolean).map(Number);
  }

  function compareVersions(a, b) {
    var pa = versionParts(a);
    var pb = versionParts(b);
    var length = Math.max(pa.length, pb.length);
    for (var i = 0; i < length; i += 1) {
      var x = pa[i] || 0;
      var y = pb[i] || 0;
      if (x > y) return 1;
      if (x < y) return -1;
    }
    return 0;
  }

  async function showAlert(title, message, actions, cancel) {
    var alert = new Alert();
    alert.title = title;
    alert.message = message;
    for (var i = 0; i < actions.length; i += 1) alert.addAction(actions[i]);
    if (cancel) alert.addCancelAction(cancel);
    return alert.present();
  }

  async function handleUpdate() {
    try {
      var releaseReq = new Request(RELEASE_API);
      releaseReq.timeoutInterval = 4;
      releaseReq.headers = { Accept: 'application/vnd.github+json' };
      var release = await releaseReq.loadJSON();
      var tag = release && release.tag_name ? String(release.tag_name) : '';
      if (!tag) throw new Error('No release information was found.');
      var current = 'v' + String(APP_VERSION).replace(/^v/i, '');
      if (compareVersions(tag, APP_VERSION) <= 0) {
        await showAlert('pureline', 'You are up to date (' + current + ').', ['OK']);
        return;
      }
      var assets = release && Array.isArray(release.assets) ? release.assets : [];
      var assetUrl = null;
      for (var i = 0; i < assets.length; i += 1) {
        if (assets[i] && assets[i].name === UPDATE_ASSET) {
          assetUrl = String(assets[i].browser_download_url || '');
          break;
        }
      }
      if (!assetUrl) throw new Error('Release ' + tag + ' has no ' + UPDATE_ASSET + ' asset.');
      var choice = await showAlert(
        'Update available',
        'pureline ' + tag + ' is available (you have ' + current + '). Install it now?',
        ['Install'],
        'Later'
      );
      if (choice === -1) return;
      var fileReq = new Request(assetUrl);
      fileReq.timeoutInterval = 15;
      var text = await fileReq.loadString();
      if (
        !text
        || text.indexOf('// icon-color: brown; icon-glyph: pen-nib;') !== 0
        || text.indexOf('var APP_VERSION = ') === -1
        || text.indexOf('PURELINE_HTML') === -1
      ) {
        throw new Error('The downloaded update failed verification.');
      }
      localFm.writeString(module.filename, text);
      await showAlert('Updated', 'pureline ' + tag + ' was installed. Reopen the script to use it.', ['OK']);
    } catch (err) {
      var message = err && err.message ? String(err.message) : 'Could not check for updates.';
      await showAlert('Update check failed', message, ['OK']);
    }
  }

  async function promptSaveName(defaultName) {
    var alert = new Alert();
    alert.title = 'Save As';
    alert.addTextField('File name', defaultName || 'untitled.txt');
    alert.addAction('Save');
    alert.addCancelAction('Cancel');
    var choice = await alert.present();
    if (choice === -1) return null;
    return sanitizeFileName(alert.textFieldValue(0), 80);
  }

  async function handleSave(action) {
    var content = await pullDocument();
    var fm = docManager();
    var nextPath = activePath;
    var nextName = activeName;

    if (action === 'saveAs' || !nextPath) {
      var chosen = await promptSaveName(activeName || suggestFileName(content));
      if (!chosen) {
        await safeEval('window.__pureline.nativeSaveCanceled()');
        return;
      }
      if (activePath && activeName && chosen === activeName) {
        nextPath = activePath;
        nextName = activeName;
      } else {
        var target = uniqueTarget(fm, chosen);
        nextPath = target.path;
        nextName = target.name;
      }
    }

    fm.writeString(nextPath, content);
    activePath = nextPath;
    activeName = nextName;
    updateState({ fileName: activeName });
    touchRecent(activePath, activeName);
    await safeEval('window.__pureline.nativeSaved(' + jsString(activeName) + ', ' + Date.now() + ')');
  }

  function actionParam(url, key) {
    var match = new RegExp('[?&]' + key + '=([^&#]*)').exec(String(url || ''));
    if (!match) return null;
    try {
      return decodeURIComponent(match[1]);
    } catch (err) {
      return match[1];
    }
  }

  function runAction(type, url) {
    chain = chain
      .then(function () {
        if (type === 'ready') return handleReady().then(deliverCapture);
        if (type === 'open') return handleOpen();
        if (type === 'new') return handleNew();
        if (type === 'save' || type === 'saveAs') return handleSave(type);
        if (type === 'recent-list') return handleRecentList();
        if (type === 'recent-open') return handleRecentOpen(actionParam(url, 'id') || '');
        if (type === 'recent-remove') return handleRecentRemove(actionParam(url, 'id') || '');
        if (type === 'draft-save') return handleDraftSave(actionParam(url, 'name'));
        if (type === 'draft-read') return handleDraftRead();
        if (type === 'draft-clear') return handleDraftClear();
        if (type === 'config-save') return handleConfigSave();
        if (type === 'update') return handleUpdate();
        return null;
      })
      .catch(function (err) {
        var operation = type === 'ready' ? 'load' : type === 'saveAs' ? 'save' : type;
        return pushError(operation, err);
      });
    return chain;
  }

  function flushQueue() {
    loaded = true;
    var pending = queue.slice();
    queue.length = 0;
    for (var i = 0; i < pending.length; i += 1) runAction(pending[i].type, pending[i].url);
  }

  function actionType(url) {
    var text = String(url || '');
    if (text.indexOf('pureline://action') !== 0) return '';
    var match = /[?&]type=([^&#]*)/.exec(text);
    if (!match) return '';
    try {
      return decodeURIComponent(match[1]);
    } catch (err) {
      return match[1];
    }
  }

  // --- boot ----------------------------------------------------------------

  var initialConfig = readConfigRaw();
  var configMarker = '<script>window.__purelineInitialConfig = '
    + (initialConfig == null ? 'null' : scriptString(initialConfig)) + ';<\/script>';
  var injected = HOST_MARKER + configMarker;
  var pageHtml = PURELINE_HTML;
  if (pageHtml.indexOf('<head>') !== -1) {
    pageHtml = pageHtml.replace('<head>', '<head>' + injected);
  } else {
    pageHtml = injected + pageHtml;
  }

  try {
    wv = new WebView();
    wv.shouldAllowRequest = function (request) {
      var url = request && request.url ? String(request.url) : '';
      if (url.indexOf('pureline://') !== 0) return true;
      var type = actionType(url);
      if (
        type === 'open' || type === 'save' || type === 'saveAs' || type === 'ready' || type === 'new'
        || type === 'recent-list' || type === 'recent-open' || type === 'recent-remove'
        || type === 'draft-save' || type === 'draft-read' || type === 'draft-clear'
        || type === 'config-save' || type === 'update'
      ) {
        if (loaded) runAction(type, url);
        else queue.push({ type: type, url: url });
      }
      return false;
    };

    // Start loading but never await it before presenting: a stalled WKWebView
    // cold start must not leave the user staring at a black screen.
    var loadPromise = wv.loadHTML(pageHtml);
    if (loadPromise && typeof loadPromise.catch === 'function') {
      loadPromise.catch(function () { /* the page bridge reports its own errors */ });
    }
    var presented = wv.present(true);
    flushQueue();
    await presented;
  } catch (err) {
    // Presentation failures are reported by Scriptable; the runtime must still
    // be completed so the next launch starts cleanly.
  } finally {
    wv = null;
    queue.length = 0;
    loaded = false;
    Script.complete();
  }
})();
