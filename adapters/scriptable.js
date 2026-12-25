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
  var HOST_MARKER = '<script>window.__purelineHost = "scriptable";<\/script>';
  var CHUNK_SIZE = 64 * 1024;
  var STATE_FILE = 'pureline-state.json';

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

  function readState() {
    try {
      var path = stateFilePath();
      if (!localFm.fileExists(path)) return { fileName: null };
      var raw = localFm.readString(path);
      if (!raw) return { fileName: null };
      var parsed = JSON.parse(raw);
      var fileName = parsed && typeof parsed.fileName === 'string' && parsed.fileName.trim()
        ? parsed.fileName.trim()
        : null;
      return { fileName: fileName };
    } catch (err) {
      return { fileName: null };
    }
  }

  function writeState(fileName) {
    try {
      var dir = stateDir();
      if (!localFm.fileExists(dir) && typeof localFm.createDirectory === 'function') {
        localFm.createDirectory(dir, true);
      }
      localFm.writeString(stateFilePath(), JSON.stringify({ fileName: fileName || null }));
    } catch (err) {
      /* state is a convenience; saving still succeeds without it */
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

  async function readManaged(fileName) {
    var fm = docManager();
    var path = fm.joinPath(fm.documentsDirectory(), fileName);
    if (!fm.fileExists(path)) return null;
    try {
      if (typeof fm.isFileStoredIniCloud === 'function' && fm.isFileStoredIniCloud(path)) {
        if (
          typeof fm.isFileDownloaded === 'function'
          && !fm.isFileDownloaded(path)
          && typeof fm.downloadFileFromiCloud === 'function'
        ) {
          await fm.downloadFileFromiCloud(path);
        }
      }
      var content = fm.readString(path);
      if (content == null) return null;
      return { path: path, content: String(content) };
    } catch (err) {
      return null;
    }
  }

  // --- actions -------------------------------------------------------------

  async function handleReady() {
    var state = readState();
    var doc = state.fileName ? await readManaged(state.fileName) : null;
    if (doc) {
      activePath = doc.path;
      activeName = state.fileName;
      await pushDocument(activeName, doc.content);
      return;
    }
    activePath = null;
    activeName = null;
    await safeEval('window.__pureline.nativeLoadEmpty()');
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
    writeState(activeName);
  }

  async function handleNew() {
    activePath = null;
    activeName = null;
    writeState(null);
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
    writeState(activeName);
    await safeEval('window.__pureline.nativeSaved(' + jsString(activeName) + ', ' + Date.now() + ')');
  }

  function runAction(type) {
    chain = chain
      .then(function () {
        if (type === 'ready') return handleReady();
        if (type === 'open') return handleOpen();
        if (type === 'new') return handleNew();
        if (type === 'save' || type === 'saveAs') return handleSave(type);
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
    for (var i = 0; i < pending.length; i += 1) runAction(pending[i]);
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

  var pageHtml = PURELINE_HTML;
  if (pageHtml.indexOf('<head>') !== -1) {
    pageHtml = pageHtml.replace('<head>', '<head>' + HOST_MARKER);
  } else {
    pageHtml = HOST_MARKER + pageHtml;
  }

  wv = new WebView();
  wv.shouldAllowRequest = function (request) {
    var url = request && request.url ? String(request.url) : '';
    if (url.indexOf('pureline://') !== 0) return true;
    var type = actionType(url);
    if (type === 'open' || type === 'save' || type === 'saveAs' || type === 'ready' || type === 'new') {
      if (loaded) runAction(type);
      else queue.push(type);
    }
    return false;
  };

  await wv.loadHTML(pageHtml);
  var presented = wv.present(true);
  flushQueue();
  await presented;
})();
