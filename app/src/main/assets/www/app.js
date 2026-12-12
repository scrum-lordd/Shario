// WiShare file sharing client
let currentUser = { userId: '', username: 'User', isAdmin: false, hasAllFilesAccess: false };
let currentMode = 'shared'; // 'shared' | 'device'
let currentFolderId = 'root';
let currentDevicePath = '';
let currentFiles = [];
let currentFolders = [];
let allFiles = []; // for search filtering
let allFolders = [];
let isListView = false;
let isSelectionMode = false;
let selectedKeys = new Set();

function getItemKey(item) {
  return currentMode === 'device' ? item.path : item.id;
}

function getViewUrl(f) {
  if (currentMode === 'device' || (f && f.path !== undefined && !f.id)) {
    return '/api/admin/fs/view?path=' + encodeURIComponent(f.path);
  }
  return '/api/view/' + encodeURIComponent(f.id);
}

function getDownloadUrl(f) {
  if (currentMode === 'device' || (f && f.path !== undefined && !f.id)) {
    return '/api/admin/fs/download?path=' + encodeURIComponent(f.path);
  }
  return '/api/download/' + encodeURIComponent(f.id);
}

function updateAdminToolbar() {
  const canWriteHere = currentUser.isAdmin && (currentMode === 'device' || (currentFolderId && currentFolderId !== 'root'));
  document.getElementById('btnUploadFiles')?.classList.toggle('hidden', !canWriteHere);
  document.getElementById('btnNewFolder')?.classList.toggle('hidden', !canWriteHere);
  document.getElementById('btnDeleteSelected')?.classList.toggle('hidden', !currentUser.isAdmin);
}

function updateSelectionBar() {
  const bar = document.getElementById('selectionBar');
  const countEl = document.getElementById('selectionCountText');
  const btnSel = document.getElementById('btnSelectMode');
  if (!bar) return;
  if (isSelectionMode) {
    bar.classList.remove('hidden');
    countEl.textContent = selectedKeys.size + ' selected';
    if (btnSel) btnSel.querySelector('span').textContent = 'Done';
  } else {
    bar.classList.add('hidden');
    if (btnSel) btnSel.querySelector('span').textContent = 'Select';
  }
}

// Helpers
function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
}

function formatDate(ts) {
  if (!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function getFileIcon(name, mime) {
  const n = (name || '').toLowerCase();
  const m = (mime || '').toLowerCase();

  if (m.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp|svg|bmp)$/.test(n)) return '🖼️';
  if (m.startsWith('video/') || /\.(mp4|mkv|webm|avi|mov)$/.test(n)) return '🎬';
  if (m.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac|flac)$/.test(n)) return '🎵';
  if (m.includes('pdf') || n.endsWith('.pdf')) return '📕';
  if (/\.(zip|tar|gz|rar|7z)$/.test(n)) return '📦';
  if (/\.(txt|md|log)$/.test(n)) return '📝';
  if (/\.(json|js|html|css|java|py|cpp|c|xml|sh)$/.test(n)) return '📄';
  if (/\.(doc|docx)$/.test(n)) return '📘';
  if (/\.(xls|xlsx|csv)$/.test(n)) return '📊';
  if (/\.(ppt|pptx)$/.test(n)) return '📙';
  return '📄';
}

function isImage(name, mime) {
  const n = (name || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  return m.startsWith('image/') || /\.(png|jpg|jpeg|gif|webp|svg|bmp)$/.test(n);
}

function isVideo(name, mime) {
  const n = (name || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  return m.startsWith('video/') || /\.(mp4|webm|mkv|mov)$/.test(n);
}

function isAudio(name, mime) {
  const n = (name || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  return m.startsWith('audio/') || /\.(mp3|wav|ogg|m4a|aac)$/.test(n);
}

function isPdf(name, mime) {
  const n = (name || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  return m.includes('pdf') || n.endsWith('.pdf');
}

function isText(name, mime) {
  const n = (name || '').toLowerCase();
  const m = (mime || '').toLowerCase();
  return m.startsWith('text/') || /\.(txt|json|js|html|css|java|py|xml|md|sh|csv)$/.test(n);
}

// API Fetch wrapper
async function api(path, opts = {}) {
  const res = await fetch(path, opts);
  if (res.status === 401) {
    window.location.href = '/login';
    throw new Error('unauth');
  }
  if (res.status === 403) {
    try { await fetch('/api/request-access', { method: 'POST' }); } catch (ignore) {}
    showApprovalNotice(true);
    throw new Error('forbidden');
  }
  if (!res.ok) {
    throw new Error(await res.text());
  }
  return res;
}

function showApprovalNotice(show) {
  const el = document.getElementById('approvalNotice');
  if (show) {
    el.classList.remove('hidden');
    document.getElementById('foldersSection').classList.add('hidden');
    document.getElementById('filesSection').classList.add('hidden');
    document.getElementById('emptyState').classList.add('hidden');
  } else {
    el.classList.add('hidden');
  }
}

// Navigation / Route parsing
function parseRoute() {
  setSidebarOpen(false);
  const hash = window.location.hash || '#/folders/root';

  // File preview route: #/file/{id}/view
  const fileMatch = hash.match(/^#\/file\/([^/]+)\/view$/);
  if (fileMatch) {
    const fileId = fileMatch[1];
    openFilePreviewById(fileId);
    return;
  }

  // Device Storage route: #/device or #/device/{encodedPath}
  if (hash === '#/device' || hash.startsWith('#/device/')) {
    const rawPath = hash.length > 9 ? decodeURIComponent(hash.slice(9)) : '';
    closePreviewModal(false);
    document.getElementById('navMyDrive')?.classList.remove('active');
    document.getElementById('navDeviceStorage')?.classList.add('active');
    loadDeviceFolder(rawPath);
    return;
  }

  document.getElementById('navMyDrive')?.classList.add('active');
  document.getElementById('navDeviceStorage')?.classList.remove('active');

  // Folder route: #/folders/{id} or #/drive/my-drive
  const folderMatch = hash.match(/^#\/folders\/([^/]+)$/);
  if (folderMatch) {
    const folderId = folderMatch[1];
    closePreviewModal(false);
    loadFolder(folderId);
    return;
  }

  if (hash === '#/drive/my-drive' || hash === '' || hash === '#') {
    closePreviewModal(false);
    loadFolder('root');
    return;
  }

  // Fallback
  loadFolder('root');
}

// Load folder contents (Shared SAF)
async function loadFolder(folderId) {
  currentMode = 'shared';
  currentFolderId = folderId;
  selectedKeys.clear();
  updateSelectionBar();
  updateAdminToolbar();
  const q = (folderId && folderId !== 'root') ? '?folder=' + encodeURIComponent(folderId) : '';

  try {
    const res = await api('/api/files' + q);
    const data = await res.json();
    showApprovalNotice(false);

    // Update breadcrumbs
    renderBreadcrumbs(data.breadcrumbs || [{ id: 'root', name: 'My Files' }]);

    // Separate folders and files
    const items = data.files || [];
    currentFolders = items.filter(i => i.isFolder);
    currentFiles = items.filter(i => !i.isFolder);
    allFolders = [...currentFolders];
    allFiles = [...currentFiles];

    renderContent();
  } catch (e) {
    console.error('Error loading folder:', e);
  }
}

// Load Device Storage folder (Admin only)
async function loadDeviceFolder(path) {
  currentMode = 'device';
  currentDevicePath = path || '';
  selectedKeys.clear();
  updateSelectionBar();
  updateAdminToolbar();

  try {
    const res = await fetch('/api/admin/fs/list?path=' + encodeURIComponent(currentDevicePath));
    if (res.status === 401) {
      window.location.href = '/login';
      return;
    }
    if (res.status === 403) {
      let msg = 'Grant Full File System Access in WiShare Settings on the host device to browse all storage.';
      try {
        const errJson = await res.json();
        if (errJson && errJson.message) msg = errJson.message;
      } catch (ignore) {}
      renderBreadcrumbs([{ path: '', name: 'Device Storage' }]);
      currentFolders = [];
      currentFiles = [];
      allFolders = [];
      allFiles = [];
      renderContent();
      document.getElementById('emptyTitle').textContent = 'Device Storage Access Required';
      document.getElementById('emptyDesc').textContent = msg;
      return;
    }
    if (!res.ok) throw new Error(await res.text());
    const data = await res.json();
    showApprovalNotice(false);
    document.getElementById('emptyTitle').textContent = 'This folder is empty';
    document.getElementById('emptyDesc').textContent = 'No files or folders found here.';

    renderBreadcrumbs(data.breadcrumbs || [{ path: '', name: 'Device Storage' }]);
    const items = data.files || [];
    currentFolders = items.filter(i => i.isFolder);
    currentFiles = items.filter(i => !i.isFolder);
    allFolders = [...currentFolders];
    allFiles = [...currentFiles];
    renderContent();
  } catch (e) {
    console.error('Error loading device folder:', e);
  }
}

// Render breadcrumbs
function renderBreadcrumbs(crumbs) {
  const container = document.getElementById('breadcrumbsContainer');
  container.innerHTML = '';

  crumbs.forEach((c, idx) => {
    const isLast = idx === crumbs.length - 1;
    const a = document.createElement('a');
    a.className = 'bc-chip' + (isLast ? ' active' : '');
    if (currentMode === 'device') {
      a.textContent = c.name || 'Device Storage';
      a.href = '#/device/' + encodeURIComponent(c.path || '');
    } else {
      a.textContent = c.id === 'root' && c.name === 'My Drive' ? 'My Files' : c.name;
      a.href = '#/folders/' + (c.id === 'root' ? 'root' : c.id);
    }
    container.appendChild(a);

    if (!isLast) {
      const sep = document.createElement('span');
      sep.className = 'bc-separator';
      sep.innerHTML = '›';
      container.appendChild(sep);
    }
  });
}

// Render content (Folders & Files)
function renderContent() {
  const foldersSection = document.getElementById('foldersSection');
  const filesSection = document.getElementById('filesSection');
  const emptyState = document.getElementById('emptyState');
  const foldersGrid = document.getElementById('foldersGrid');
  const filesGrid = document.getElementById('filesGrid');
  const filesTableBody = document.getElementById('filesTableBody');

  foldersGrid.innerHTML = '';
  filesGrid.innerHTML = '';
  filesTableBody.innerHTML = '';

  const hasFolders = currentFolders.length > 0;
  const hasFiles = currentFiles.length > 0;

  if (!hasFolders && !hasFiles) {
    foldersSection.classList.add('hidden');
    filesSection.classList.add('hidden');
    emptyState.classList.remove('hidden');
    return;
  }

  emptyState.classList.add('hidden');

  // Render Folders
  if (hasFolders) {
    foldersSection.classList.remove('hidden');
    currentFolders.forEach(folder => {
      const key = getItemKey(folder);
      const card = document.createElement('div');
      card.className = 'folder-card';
      card.title = folder.name;
      const canEdit = currentUser.isAdmin && (currentMode === 'device' || currentFolderId !== 'root');
      card.innerHTML = `
        ${isSelectionMode ? `<input type="checkbox" class="item-select-cb" ${selectedKeys.has(key) ? 'checked' : ''} />` : ''}
        <svg class="folder-card-icon" viewBox="0 0 24 24">
          <path d="M10 4H4c-1.1 0-1.99.9-1.99 2L2 18c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/>
        </svg>
        <span class="folder-card-name">${escapeHtml(folder.name)}</span>
        ${canEdit ? `
          <div class="admin-card-actions">
            <button class="btn-icon-mini btn-rename" title="Rename">✏️</button>
            <button class="btn-icon-mini danger btn-delete" title="Delete">🗑️</button>
          </div>
        ` : ''}
      `;
      if (isSelectionMode) {
        const cb = card.querySelector('.item-select-cb');
        cb.onclick = (e) => {
          e.stopPropagation();
          if (cb.checked) selectedKeys.add(key); else selectedKeys.delete(key);
          updateSelectionBar();
        };
      }
      if (canEdit) {
        card.querySelector('.btn-rename').onclick = (e) => { e.stopPropagation(); promptRenameItem(folder); };
        card.querySelector('.btn-delete').onclick = (e) => { e.stopPropagation(); confirmDeleteItem(folder); };
      }
      card.onclick = () => {
        if (isSelectionMode) {
          if (selectedKeys.has(key)) selectedKeys.delete(key); else selectedKeys.add(key);
          renderContent();
          updateSelectionBar();
          return;
        }
        if (currentMode === 'device') {
          window.location.hash = '#/device/' + encodeURIComponent(folder.path);
        } else {
          window.location.hash = '#/folders/' + folder.id;
        }
      };
      foldersGrid.appendChild(card);
    });
  } else {
    foldersSection.classList.add('hidden');
  }

  // Render Files
  if (hasFiles) {
    filesSection.classList.remove('hidden');
    const canEdit = currentUser.isAdmin && (currentMode === 'device' || currentFolderId !== 'root');

    if (isListView) {
      document.getElementById('filesGrid').classList.add('hidden');
      document.getElementById('filesTableWrap').classList.remove('hidden');

      currentFiles.forEach(f => {
        const key = getItemKey(f);
        const tr = document.createElement('tr');
        const icon = getFileIcon(f.name, f.mime);
        tr.innerHTML = `
          <td>
            <div class="td-file-name">
              ${isSelectionMode ? `<input type="checkbox" class="item-select-cb-inline" ${selectedKeys.has(key) ? 'checked' : ''} />` : ''}
              <span>${icon}</span>
              <span title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
            </div>
          </td>
          <td>${formatBytes(f.size)}</td>
          <td>${escapeHtml((f.mime || 'File').split('/')[1] || 'File')}</td>
          <td>${formatDate(f.updatedAt)}</td>
          <td>
            <div class="table-actions">
              <button class="btn-row-action btn-preview" title="Open preview">Open</button>
              <button class="btn-row-action btn-download-row" title="Download with Browser">Download</button>
              ${canEdit ? `<button class="btn-icon-mini btn-rename" title="Rename">✏️</button><button class="btn-icon-mini danger btn-delete" title="Delete">🗑️</button>` : ''}
            </div>
          </td>
        `;
        if (isSelectionMode) {
          const cb = tr.querySelector('.item-select-cb-inline');
          cb.onclick = (e) => {
            e.stopPropagation();
            if (cb.checked) selectedKeys.add(key); else selectedKeys.delete(key);
            updateSelectionBar();
          };
        }
        tr.querySelector('.btn-preview').onclick = (e) => {
          e.stopPropagation();
          openFilePreview(f);
        };
        tr.querySelector('.btn-download-row').onclick = (e) => {
          e.stopPropagation();
          downloadFileNative(f);
        };
        if (canEdit) {
          tr.querySelector('.btn-rename').onclick = (e) => { e.stopPropagation(); promptRenameItem(f); };
          tr.querySelector('.btn-delete').onclick = (e) => { e.stopPropagation(); confirmDeleteItem(f); };
        }
        tr.onclick = () => {
          if (isSelectionMode) {
            if (selectedKeys.has(key)) selectedKeys.delete(key); else selectedKeys.add(key);
            renderContent();
            updateSelectionBar();
            return;
          }
          openFilePreview(f);
        };
        filesTableBody.appendChild(tr);
      });

    } else {
      document.getElementById('filesGrid').classList.remove('hidden');
      document.getElementById('filesTableWrap').classList.add('hidden');

      currentFiles.forEach(f => {
        const key = getItemKey(f);
        const card = document.createElement('div');
        card.className = 'file-card';
        card.title = f.name;

        const icon = getFileIcon(f.name, f.mime);
        const viewUrl = getViewUrl(f);
        const imgThumb = isImage(f.name, f.mime)
          ? `<img class="file-thumb-img" src="${viewUrl}" alt="${escapeHtml(f.name)}" loading="lazy"/>`
          : `<span class="file-icon-large">${icon}</span>`;

        card.innerHTML = `
          ${isSelectionMode ? `<input type="checkbox" class="item-select-cb" ${selectedKeys.has(key) ? 'checked' : ''} />` : ''}
          <div class="file-card-preview">
            ${imgThumb}
          </div>
          <div class="file-card-info">
            <div class="file-card-header">
              <span class="file-type-badge">${icon}</span>
              <span class="file-card-name">${escapeHtml(f.name)}</span>
            </div>
            <div class="file-card-footer">
              <span class="file-card-size">${formatBytes(f.size)}</span>
              ${canEdit ? `
                <div class="admin-card-actions">
                  <button class="btn-icon-mini btn-rename" title="Rename">✏️</button>
                  <button class="btn-icon-mini danger btn-delete" title="Delete">🗑️</button>
                </div>
              ` : ''}
              <button class="file-card-download-btn btn-card-dl" title="Download with Browser" onclick="event.stopPropagation()">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor">
                  <path d="M19.35 10.04C18.67 6.59 15.64 4 12 4 9.11 4 6.6 5.64 5.35 8.04 2.34 8.36 0 10.91 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z"/>
                </svg>
              </button>
            </div>
          </div>
        `;

        if (isSelectionMode) {
          const cb = card.querySelector('.item-select-cb');
          cb.onclick = (e) => {
            e.stopPropagation();
            if (cb.checked) selectedKeys.add(key); else selectedKeys.delete(key);
            updateSelectionBar();
          };
        }
        if (canEdit) {
          card.querySelector('.btn-rename').onclick = (e) => { e.stopPropagation(); promptRenameItem(f); };
          card.querySelector('.btn-delete').onclick = (e) => { e.stopPropagation(); confirmDeleteItem(f); };
        }
        card.querySelector('.btn-card-dl').onclick = (e) => {
          e.stopPropagation();
          downloadFileNative(f);
        };
        card.onclick = () => {
          if (isSelectionMode) {
            if (selectedKeys.has(key)) selectedKeys.delete(key); else selectedKeys.add(key);
            renderContent();
            updateSelectionBar();
            return;
          }
          openFilePreview(f);
        };
        filesGrid.appendChild(card);
      });
    }
  } else {
    filesSection.classList.add('hidden');
  }
}

// WiShare file preview
let activePreviewFile = null;

function openFilePreview(f) {
  if (currentMode === 'shared' && f.id) {
    window.location.hash = '#/file/' + f.id + '/view';
  }
  showPreviewModalWithFile(f);
}

async function openFilePreviewById(fileId) {
  let f = currentFiles.find(item => item.id === fileId);
  if (!f) {
    try {
      const res = await api('/api/files/' + fileId + '/meta');
      f = await res.json();
    } catch (e) {
      console.error(e);
      return;
    }
  }
  showPreviewModalWithFile(f);
}

function showPreviewModalWithFile(f) {
  activePreviewFile = f;
  const modal = document.getElementById('previewModal');
  const body = document.getElementById('modalPreviewBody');
  const icon = document.getElementById('modalFileIcon');
  const name = document.getElementById('modalFileName');
  const size = document.getElementById('modalFileSize');
  const downloadBtn = document.getElementById('modalDownloadBtn');

  icon.textContent = getFileIcon(f.name, f.mime);
  name.textContent = f.name;
  size.textContent = formatBytes(f.size);
  downloadBtn.href = getDownloadUrl(f);
  downloadBtn.setAttribute('download', f.name);
  downloadBtn.onclick = null;

  body.innerHTML = '';
  const viewUrl = getViewUrl(f);
  const fullStreamUrl = window.location.origin + viewUrl;

  if (isImage(f.name, f.mime)) {
    const img = document.createElement('img');
    img.className = 'preview-img';
    img.src = viewUrl;
    img.alt = f.name;
    body.appendChild(img);
  } else if (isVideo(f.name, f.mime)) {
    const container = document.createElement('div');
    container.className = 'preview-video-container';
    container.innerHTML = `
      <video id="activeVideoPlayer" class="preview-video" controls autoplay playsinline preload="metadata">
        <source src="${viewUrl}" type="video/webm">
        <source src="${viewUrl}" type="video/mp4">
        <source src="${viewUrl}" type="video/x-matroska">
        Your browser does not support HTML5 video playback.
      </video>
      <div id="videoFallbackCard" class="video-fallback-card hidden">
        <div class="video-fallback-title">⚠️ Browser Codec Notice</div>
        <p class="video-fallback-desc">Your browser cannot decode this stream (e.g. MKV with AC3/DTS/HEVC). Stream it directly in VLC — no downloading needed:</p>
        <div class="video-stream-url-box">
          <input type="text" readonly id="videoStreamUrlInput" placeholder="Generating stream link…" class="stream-url-input" />
          <button id="btnCopyStreamUrl" class="btn-copy-url">Copy</button>
        </div>
        <div class="video-fallback-btns">
          <button id="btnOpenVLC" class="btn-video-action">📺 Open in VLC…</button>
          <a id="btnDirectStreamLink" href="${viewUrl}" target="_blank" class="btn-video-action secondary">↗ Stream Tab</a>
          <button class="btn-video-action secondary btn-chunk-dl-trigger">⬇ Download</button>
        </div>
      </div>
      <div class="preview-bottom-actions">
        <button id="btnToggleExternalPlayer" class="btn-preview-action">📺 Open in VLC / External Player</button>
        <a href="${viewUrl}" target="_blank" rel="noopener noreferrer" class="btn-preview-action">↗ Direct Stream</a>
        <button class="btn-preview-action btn-chunk-dl-trigger">⬇ Resumable Download</button>
      </div>
    `;

    const video = container.querySelector('#activeVideoPlayer');
    const fallbackCard = container.querySelector('#videoFallbackCard');
    const copyBtn = container.querySelector('#btnCopyStreamUrl');
    const copyInput = container.querySelector('#videoStreamUrlInput');
    const toggleBtn = container.querySelector('#btnToggleExternalPlayer');
    const vlcBtn = container.querySelector('#btnOpenVLC');
    const directLink = container.querySelector('#btnDirectStreamLink');

    let tokenUrl = null;
    let tokenFetching = false;

    async function fetchStreamToken() {
      if (tokenUrl) return tokenUrl;
      if (tokenFetching) {
        // wait until done
        await new Promise(resolve => {
          const check = setInterval(() => { if (tokenUrl) { clearInterval(check); resolve(); } }, 100);
        });
        return tokenUrl;
      }
      tokenFetching = true;
      try {
        const res = await fetch('/api/stream-token/' + f.id, { method: 'POST' });
        if (!res.ok) throw new Error('Token request failed: ' + res.status);
        const data = await res.json();
        tokenUrl = window.location.origin + data.url;
      } catch (err) {
        console.warn('Stream token failed, token-less URL used — VLC may fail if auth required', err);
        tokenUrl = null; // mark failure
      }
      tokenFetching = false;
      return tokenUrl;
    }

    function updateFallbackUI(url) {
      if (!url) {
        copyInput.value = 'Failed to generate stream token. Restart preview and try again.';
        vlcBtn.textContent = '❌ Token error — retry';
        return;
      }
      copyInput.value = url;
      directLink.href = url;
      vlcBtn.textContent = '📺 Open in VLC';
    }

    // Intercept VLC button — fetch token FIRST, then launch
    vlcBtn.addEventListener('click', async () => {
      vlcBtn.textContent = '⏳ Generating link…';
      vlcBtn.disabled = true;
      const url = await fetchStreamToken();
      vlcBtn.disabled = false;
      if (!url) {
        updateFallbackUI(null);
        return;
      }
      updateFallbackUI(url);
      // Launch VLC via protocol handler
      window.location.href = 'vlc://' + url;
    });

    video.onerror = async () => {
      fallbackCard.classList.remove('hidden');
      // Pre-fetch token in background so it's ready when user clicks VLC
      fetchStreamToken().then(url => { if (url) updateFallbackUI(url); });
    };

    toggleBtn?.addEventListener('click', () => {
      fallbackCard.classList.toggle('hidden');
      // Pre-fetch token in background when panel opens
      if (!fallbackCard.classList.contains('hidden') && !tokenUrl) {
        fetchStreamToken().then(url => { if (url) updateFallbackUI(url); });
      }
    });

    copyBtn?.addEventListener('click', async () => {
      const url = await fetchStreamToken();
      if (!url) { copyInput.value = 'Token error — close and reopen preview.'; return; }
      updateFallbackUI(url);
      try {
        await navigator.clipboard.writeText(url);
        copyBtn.textContent = '✓ Copied!';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 2000);
      } catch (_) {
        copyInput.select();
        document.execCommand('copy');
      }
    });

    container.querySelectorAll('.btn-chunk-dl-trigger').forEach(btn => {
      btn.onclick = () => downloadFileNative(f);
    });

    body.appendChild(container);


  } else if (isAudio(f.name, f.mime)) {
    const wrap = document.createElement('div');
    wrap.className = 'preview-audio-wrap';
    wrap.innerHTML = `
      <div class="preview-audio-icon">🎵</div>
      <h3>${escapeHtml(f.name)}</h3>
      <audio controls autoplay src="${viewUrl}"></audio>
      <div class="preview-bottom-actions" style="margin-top:16px;">
        <button class="btn-preview-action btn-chunk-dl-trigger" style="color:var(--drive-text); background:#f0f4f9;">
          ⬇ Download
        </button>
      </div>
    `;
    wrap.querySelector('.btn-chunk-dl-trigger').onclick = () => downloadFileNative(f);
    body.appendChild(wrap);
  } else if (isPdf(f.name, f.mime)) {
    const container = document.createElement('div');
    container.className = 'pdf-preview-container';
    container.innerHTML = `
      <iframe src="${viewUrl}#view=FitH" class="preview-pdf-frame" title="PDF Preview"></iframe>
      <div class="preview-bottom-actions">
        <a href="${viewUrl}" target="_blank" rel="noopener noreferrer" class="btn-preview-action">
          ↗ Open in New Window
        </a>
        <button class="btn-preview-action btn-chunk-dl-trigger">
          ⬇ Download
        </button>
      </div>
    `;
    container.querySelector('.btn-chunk-dl-trigger').onclick = () => downloadFileNative(f);
    body.appendChild(container);
  } else if (isText(f.name, f.mime)) {
    const pre = document.createElement('pre');
    pre.className = 'preview-text-box';
    pre.textContent = 'Loading text preview...';
    body.appendChild(pre);
    fetch(viewUrl)
      .then(r => r.text())
      .then(t => { pre.textContent = t; })
      .catch(() => { pre.textContent = 'Failed to load text preview.'; });
  } else {
    const box = document.createElement('div');
    box.className = 'preview-generic-box';
    box.innerHTML = `
      <div class="generic-icon">${getFileIcon(f.name, f.mime)}</div>
      <div class="generic-title">${escapeHtml(f.name)}</div>
      <div class="generic-desc">${formatBytes(f.size)} • No preview available</div>
      <button class="modal-btn-download btn-chunk-dl-trigger" style="margin-top:12px; border:none; cursor:pointer;">Download</button>
    `;
    box.querySelector('.btn-chunk-dl-trigger').onclick = () => downloadFileNative(f);
    body.appendChild(box);
  }

  modal.classList.remove('hidden');
}

function closePreviewModal(updateHash = true) {
  const modal = document.getElementById('previewModal');
  const body = document.getElementById('modalPreviewBody');
  const media = body.querySelectorAll('video, audio');
  media.forEach(m => m.pause());

  modal.classList.add('hidden');
  body.innerHTML = '';
  activePreviewFile = null;

  if (updateHash) {
    if (currentMode === 'device') {
      window.location.hash = '#/device/' + encodeURIComponent(currentDevicePath || '');
    } else {
      window.location.hash = '#/folders/' + (currentFolderId || 'root');
    }
  }
}

// Direct Native Browser Download Handover
function downloadFileNative(f) {
  if (!f) return;
  const url = typeof f === 'object' ? getDownloadUrl(f) : ('/api/download/' + encodeURIComponent(f));
  const name = typeof f === 'object' ? f.name : '';
  const a = document.createElement('a');
  a.href = url;
  if (name) {
    a.setAttribute('download', name);
  }
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

function startChunkDownload(f) {
  downloadFileNative(f);
}

async function runDownloadLoop() {
  if (activeDownload.isLoopRunning) return;
  activeDownload.isLoopRunning = true;

  try {
    while (activeDownload.state === 'DOWNLOADING' && activeDownload.downloadedBytes < activeDownload.fileSize) {
      const start = activeDownload.downloadedBytes;
      const end = Math.min(start + CHUNK_SIZE - 1, activeDownload.fileSize - 1);

      activeDownload.abortController = new AbortController();

      let res;
      try {
        res = await fetch('/api/download/' + activeDownload.fileId, {
          headers: {
            'Range': `bytes=${start}-${end}`
          },
          signal: activeDownload.abortController.signal
        });
      } catch (err) {
        if (activeDownload.state === 'PAUSED' || activeDownload.state === 'STOPPED') {
          break;
        }
        console.error('Fetch chunk error:', err);
        await new Promise(r => setTimeout(r, 1000));
        continue;
      }

      if (activeDownload.state !== 'DOWNLOADING') break;

      if (!res.ok && res.status !== 206) {
        console.error('Chunk response not ok:', res.status);
        break;
      }

      const chunkBlob = await res.blob();
      if (activeDownload.state !== 'DOWNLOADING') break;

      activeDownload.chunks.push(chunkBlob);
      activeDownload.downloadedBytes += chunkBlob.size;

      const now = performance.now();
      const elapsed = (now - activeDownload.lastTime) / 1000;
      if (elapsed >= 0.5) {
        const bytesDiff = activeDownload.downloadedBytes - activeDownload.lastBytes;
        activeDownload.speed = bytesDiff / elapsed;
        activeDownload.lastTime = now;
        activeDownload.lastBytes = activeDownload.downloadedBytes;
      }

      updateDrawerUI();
    }

    if (activeDownload.state === 'DOWNLOADING' && activeDownload.downloadedBytes >= activeDownload.fileSize) {
      completeChunkDownload();
    }
  } catch (err) {
    console.error('Download loop error:', err);
  } finally {
    activeDownload.isLoopRunning = false;
  }
}

function completeChunkDownload() {
  activeDownload.state = 'COMPLETED';
  activeDownload.speed = 0;
  updateDrawerUI();

  try {
    const finalBlob = new Blob(activeDownload.chunks, { type: activeDownload.mime || 'application/octet-stream' });
    const blobUrl = URL.createObjectURL(finalBlob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = activeDownload.fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(blobUrl), 30000);
  } catch (err) {
    console.error('Blob assemble error:', err);
    window.location.href = '/api/download/' + activeDownload.fileId;
  }
}

function pauseChunkDownload() {
  if (activeDownload.state !== 'DOWNLOADING') return;
  activeDownload.state = 'PAUSED';
  if (activeDownload.abortController) {
    activeDownload.abortController.abort();
  }
  activeDownload.speed = 0;
  updateDrawerUI();
}

function resumeChunkDownload() {
  if (activeDownload.state !== 'PAUSED') return;
  activeDownload.state = 'DOWNLOADING';
  activeDownload.lastTime = performance.now();
  activeDownload.lastBytes = activeDownload.downloadedBytes;
  updateDrawerUI();
  runDownloadLoop();
}

function restartChunkDownload() {
  if (activeDownload.abortController) {
    activeDownload.abortController.abort();
  }
  activeDownload.downloadedBytes = 0;
  activeDownload.chunks = [];
  activeDownload.state = 'DOWNLOADING';
  activeDownload.lastTime = performance.now();
  activeDownload.lastBytes = 0;
  activeDownload.speed = 0;
  updateDrawerUI();
  runDownloadLoop();
}

function stopChunkDownload() {
  activeDownload.state = 'STOPPED';
  if (activeDownload.abortController) {
    activeDownload.abortController.abort();
  }
  activeDownload.downloadedBytes = 0;
  activeDownload.chunks = [];
  activeDownload.speed = 0;
  updateDrawerUI();
}

function showDownloadDrawer(show) {
  const drawer = document.getElementById('downloadDrawer');
  if (drawer) {
    drawer.classList.toggle('hidden', !show);
  }
}

function updateDrawerUI() {
  const nameEl = document.getElementById('drawerFileName');
  const barEl = document.getElementById('downloadProgressBar');
  const statsEl = document.getElementById('downloadStatsText');
  const speedEl = document.getElementById('downloadSpeedText');
  const pauseBtn = document.getElementById('btnPauseResumeDownload');
  const pauseIcon = document.getElementById('pauseResumeIcon');
  const pauseLabel = document.getElementById('pauseResumeLabel');

  if (nameEl) nameEl.textContent = activeDownload.fileName || 'Download';

  const total = activeDownload.fileSize || 1;
  const current = activeDownload.downloadedBytes;
  const pct = Math.min(100, Math.max(0, (current / total) * 100));

  if (barEl) barEl.style.width = pct.toFixed(1) + '%';

  if (activeDownload.state === 'COMPLETED') {
    if (statsEl) statsEl.textContent = `Completed (${formatBytes(activeDownload.fileSize)})`;
    if (speedEl) speedEl.textContent = '100%';
    if (pauseIcon) pauseIcon.textContent = '✓';
    if (pauseLabel) pauseLabel.textContent = 'Done';
    if (pauseBtn) pauseBtn.disabled = true;
  } else if (activeDownload.state === 'PAUSED') {
    if (statsEl) statsEl.textContent = `${formatBytes(current)} / ${formatBytes(total)} (${pct.toFixed(0)}%) - Paused`;
    if (speedEl) speedEl.textContent = 'Paused';
    if (pauseIcon) pauseIcon.textContent = '▶';
    if (pauseLabel) pauseLabel.textContent = 'Resume';
    if (pauseBtn) pauseBtn.disabled = false;
  } else if (activeDownload.state === 'STOPPED') {
    if (statsEl) statsEl.textContent = 'Download stopped';
    if (speedEl) speedEl.textContent = '0 B/s';
    if (pauseIcon) pauseIcon.textContent = '▶';
    if (pauseLabel) pauseLabel.textContent = 'Resume';
    if (pauseBtn) pauseBtn.disabled = true;
  } else if (activeDownload.state === 'DOWNLOADING') {
    if (statsEl) statsEl.textContent = `${formatBytes(current)} / ${formatBytes(total)} (${pct.toFixed(1)}%)`;
    if (speedEl) speedEl.textContent = formatBytes(activeDownload.speed) + '/s';
    if (pauseIcon) pauseIcon.textContent = '⏸';
    if (pauseLabel) pauseLabel.textContent = 'Pause';
    if (pauseBtn) pauseBtn.disabled = false;
  }
}

// Search filtering
function handleSearch(term) {
  term = (term || '').trim().toLowerCase();
  const clearBtn = document.getElementById('btnClearSearch');

  if (!term) {
    clearBtn.classList.add('hidden');
    currentFolders = [...allFolders];
    currentFiles = [...allFiles];
  } else {
    clearBtn.classList.remove('hidden');
    currentFolders = allFolders.filter(f => f.name.toLowerCase().includes(term));
    currentFiles = allFiles.filter(f => f.name.toLowerCase().includes(term));
  }
  renderContent();
}

function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

// Event Listeners
window.addEventListener('hashchange', parseRoute);

document.getElementById('btnCloseModal')?.addEventListener('click', () => closePreviewModal(true));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closePreviewModal(true);
  }
});

document.getElementById('btnPauseResumeDownload')?.addEventListener('click', () => {
  if (activeDownload.state === 'DOWNLOADING') {
    pauseChunkDownload();
  } else if (activeDownload.state === 'PAUSED') {
    resumeChunkDownload();
  }
});

document.getElementById('btnRestartDownload')?.addEventListener('click', () => {
  restartChunkDownload();
});

document.getElementById('btnCancelDownload')?.addEventListener('click', () => {
  stopChunkDownload();
});

document.getElementById('btnCloseDrawer')?.addEventListener('click', () => {
  showDownloadDrawer(false);
});

// View Toggle
document.getElementById('btnViewToggle')?.addEventListener('click', () => {
  isListView = !isListView;
  document.getElementById('iconGridView').classList.toggle('hidden', isListView);
  document.getElementById('iconListView').classList.toggle('hidden', !isListView);
  renderContent();
});

// Refresh button
document.getElementById('btnRefresh')?.addEventListener('click', () => {
  if (currentMode === 'device') {
    loadDeviceFolder(currentDevicePath || '');
  } else {
    loadFolder(currentFolderId || 'root');
  }
});

// Search input
const searchInput = document.getElementById('searchInput');
searchInput?.addEventListener('input', (e) => {
  handleSearch(e.target.value);
});
document.getElementById('btnClearSearch')?.addEventListener('click', () => {
  searchInput.value = '';
  handleSearch('');
  searchInput.focus();
});

// Home Logo button
document.getElementById('btnLogoHome')?.addEventListener('click', () => {
  window.location.hash = '#/folders/root';
});

// Logout
document.getElementById('btnLogout')?.addEventListener('click', async () => {
  try { await fetch('/api/logout', { method: 'POST' }); } catch (ignore) {}
  window.location.href = '/login';
});

// Mobile Sidebar Toggle and Backdrop Handlers
function setSidebarOpen(open) {
  const sidebar = document.getElementById('driveSidebar');
  const backdrop = document.getElementById('sidebarBackdrop');
  if (sidebar) sidebar.classList.toggle('open', open);
  if (backdrop) backdrop.classList.toggle('active', open);
}

document.getElementById('btnToggleSidebar')?.addEventListener('click', () => {
  const sidebar = document.getElementById('driveSidebar');
  const isOpen = sidebar && sidebar.classList.contains('open');
  setSidebarOpen(!isOpen);
});

document.getElementById('btnCloseSidebar')?.addEventListener('click', () => {
  setSidebarOpen(false);
});

document.getElementById('sidebarBackdrop')?.addEventListener('click', () => {
  setSidebarOpen(false);
});

document.getElementById('navMyDrive')?.addEventListener('click', () => setSidebarOpen(false));
document.getElementById('navDeviceStorage')?.addEventListener('click', () => setSidebarOpen(false));

// ===== Admin & Multi-File Operations =====

async function uploadMultipleFiles(fileList) {
  const files = Array.from(fileList || []);
  if (files.length === 0) return;

  const canWrite = currentUser.isAdmin && (currentMode === 'device' || (currentFolderId && currentFolderId !== 'root'));
  if (!canWrite) {
    alert('Please open a folder (or Device Storage) as Admin to upload files.');
    return;
  }

  const drawer = document.getElementById('uploadDrawer');
  const titleEl = document.getElementById('uploadDrawerTitle');
  const barEl = document.getElementById('uploadProgressBar');
  const statsEl = document.getElementById('uploadStatsText');
  const pctEl = document.getElementById('uploadPercentText');

  drawer?.classList.remove('hidden');

  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    titleEl.textContent = 'Uploading: ' + file.name;
    statsEl.textContent = `File ${i + 1} of ${files.length}`;
    pctEl.textContent = '0%';
    barEl.style.width = '0%';

    const url = currentMode === 'device'
      ? `/api/admin/fs/upload?path=${encodeURIComponent(currentDevicePath || '')}&filename=${encodeURIComponent(file.name)}`
      : `/api/upload/${encodeURIComponent(currentFolderId)}?filename=${encodeURIComponent(file.name)}`;

    await new Promise((resolve) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', url, true);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && e.total > 0) {
          const pct = Math.round((e.loaded / e.total) * 100);
          barEl.style.width = pct + '%';
          pctEl.textContent = pct + '%';
        }
      };
      xhr.onload = () => {
        if (xhr.status === 401) window.location.href = '/login';
        barEl.style.width = '100%';
        pctEl.textContent = '100%';
        resolve();
      };
      xhr.onerror = () => resolve();
      xhr.send(file);
    });
  }

  titleEl.textContent = `Uploaded ${files.length} file(s)`;
  setTimeout(() => drawer?.classList.add('hidden'), 2000);
  if (currentMode === 'device') {
    loadDeviceFolder(currentDevicePath || '');
  } else {
    loadFolder(currentFolderId || 'root');
  }
}

async function downloadSelectedAsZip() {
  if (selectedKeys.size === 0) {
    alert('Select one or more files first.');
    return;
  }
  const keys = Array.from(selectedKeys);
  if (keys.length === 1) {
    const singleFile = currentFiles.find(f => getItemKey(f) === keys[0]);
    if (singleFile) {
      downloadFileNative(singleFile);
      return;
    }
  }

  const endpoint = currentMode === 'device' ? '/api/admin/fs/download-zip' : '/api/download-zip';
  const payload = currentMode === 'device' ? { paths: keys } : { ids: keys };

  try {
    const btn = document.getElementById('btnDownloadSelected');
    if (btn) { btn.disabled = true; btn.textContent = 'Preparing ZIP...'; }
    const res = await api(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = currentMode === 'device' ? 'WiShare-device-files.zip' : 'WiShare-files.zip';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  } catch (e) {
    alert('Download failed: ' + e.message);
  } finally {
    const btn = document.getElementById('btnDownloadSelected');
    if (btn) { btn.disabled = false; btn.textContent = 'Download ZIP'; }
  }
}

async function promptCreateFolder() {
  const name = prompt('Enter new folder name:');
  if (!name || !name.trim()) return;
  try {
    if (currentMode === 'device') {
      await api('/api/admin/fs/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: currentDevicePath || '', name: name.trim() })
      });
      loadDeviceFolder(currentDevicePath || '');
    } else {
      await api('/api/folders/' + encodeURIComponent(currentFolderId) + '/mkdir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() })
      });
      loadFolder(currentFolderId);
    }
  } catch (e) {
    alert('Failed to create folder: ' + e.message);
  }
}

async function promptRenameItem(item) {
  const newName = prompt('Rename "' + item.name + '" to:', item.name);
  if (!newName || !newName.trim() || newName.trim() === item.name) return;
  try {
    if (currentMode === 'device') {
      await api('/api/admin/fs/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: item.path, name: newName.trim() })
      });
      loadDeviceFolder(currentDevicePath || '');
    } else {
      await api('/api/files/' + encodeURIComponent(item.id) + '/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newName.trim() })
      });
      loadFolder(currentFolderId);
    }
  } catch (e) {
    alert('Rename failed: ' + e.message);
  }
}

async function confirmDeleteItem(item) {
  if (!confirm('Delete "' + item.name + '"? This cannot be undone.')) return;
  try {
    if (currentMode === 'device') {
      await api('/api/admin/fs/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: item.path })
      });
      loadDeviceFolder(currentDevicePath || '');
    } else {
      await api('/api/files/' + encodeURIComponent(item.id) + '/delete', { method: 'POST' });
      loadFolder(currentFolderId);
    }
  } catch (e) {
    alert('Delete failed: ' + e.message);
  }
}

async function deleteSelectedItems() {
  if (selectedKeys.size === 0) return;
  if (!confirm('Delete ' + selectedKeys.size + ' selected item(s)? This cannot be undone.')) return;
  const keys = Array.from(selectedKeys);
  try {
    if (currentMode === 'device') {
      await api('/api/admin/fs/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths: keys })
      });
      isSelectionMode = false;
      selectedKeys.clear();
      loadDeviceFolder(currentDevicePath || '');
    } else {
      for (const id of keys) {
        await api('/api/files/' + encodeURIComponent(id) + '/delete', { method: 'POST' });
      }
      isSelectionMode = false;
      selectedKeys.clear();
      loadFolder(currentFolderId);
    }
  } catch (e) {
    alert('Delete failed: ' + e.message);
  }
}

// Wire Admin & Selection Controls
document.getElementById('btnUploadFiles')?.addEventListener('click', () => {
  document.getElementById('multiFileInput')?.click();
});
document.getElementById('multiFileInput')?.addEventListener('change', (e) => {
  if (e.target.files && e.target.files.length > 0) {
    uploadMultipleFiles(e.target.files);
    e.target.value = '';
  }
});
document.getElementById('btnCloseUploadDrawer')?.addEventListener('click', () => {
  document.getElementById('uploadDrawer')?.classList.add('hidden');
});
document.getElementById('btnNewFolder')?.addEventListener('click', promptCreateFolder);

document.getElementById('btnSelectMode')?.addEventListener('click', () => {
  isSelectionMode = !isSelectionMode;
  if (!isSelectionMode) selectedKeys.clear();
  updateSelectionBar();
  renderContent();
});
document.getElementById('btnClearSelection')?.addEventListener('click', () => {
  isSelectionMode = false;
  selectedKeys.clear();
  updateSelectionBar();
  renderContent();
});
document.getElementById('btnSelectAll')?.addEventListener('click', () => {
  currentFolders.forEach(f => selectedKeys.add(getItemKey(f)));
  currentFiles.forEach(f => selectedKeys.add(getItemKey(f)));
  updateSelectionBar();
  renderContent();
});
document.getElementById('btnDownloadSelected')?.addEventListener('click', downloadSelectedAsZip);
document.getElementById('btnDeleteSelected')?.addEventListener('click', deleteSelectedItems);

// Drag & Drop multi-file upload
const contentScroll = document.getElementById('contentScroll');
contentScroll?.addEventListener('dragover', (e) => {
  if (!currentUser.isAdmin) return;
  if (currentMode !== 'device' && (!currentFolderId || currentFolderId === 'root')) return;
  e.preventDefault();
  contentScroll.classList.add('drag-over');
});
contentScroll?.addEventListener('dragleave', () => {
  contentScroll.classList.remove('drag-over');
});
contentScroll?.addEventListener('drop', (e) => {
  contentScroll.classList.remove('drag-over');
  if (!currentUser.isAdmin) return;
  if (currentMode !== 'device' && (!currentFolderId || currentFolderId === 'root')) return;
  e.preventDefault();
  if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
    uploadMultipleFiles(e.dataTransfer.files);
  }
});

// Load user profile and start
(async () => {
  try {
    const res = await api('/api/me');
    const u = await res.json();
    currentUser = u;
    const uname = u.username || u.userId || 'User';
    document.getElementById('userName').textContent = uname;
    document.getElementById('avatarInitial').textContent = uname.charAt(0).toUpperCase();
    if (u.isAdmin) {
      document.getElementById('adminRoleBadge')?.classList.remove('hidden');
      document.getElementById('navDeviceStorage')?.classList.remove('hidden');
    }
    updateAdminToolbar();
  } catch (ignore) {}

  parseRoute();
})();
