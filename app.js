
const SUPABASE_URL = 'https://bknkgctmpgiuxvahbbzs.supabase.co';
const SUPABASE_KEY = 'sb_publishable_rZEaUwMU4CCl7kUPdUlvuw_cuX2n9hB';
const supabaseClient = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = s => document.querySelector(s);
const messagesEl = $('#messages');
const welcome = $('#welcome');
const promptEl = $('#prompt');

const ORBITA_DRAFT_PREFIX = '#orbita-prompt=';
let pendingOrbitaDraft = '';
if (window.location.hash.startsWith(ORBITA_DRAFT_PREFIX)) {
  try {
    pendingOrbitaDraft = decodeURIComponent(window.location.hash.slice(ORBITA_DRAFT_PREFIX.length)).trim().slice(0, 4000);
  } catch {
    pendingOrbitaDraft = '';
  }
  window.history.replaceState(null, '', window.location.pathname + window.location.search);
}
const sendBtn = $('#sendBtn');
const fileInput = $('#fileInput');
const attachBtn = $('#attachBtn');
const attachmentsPreview = $('#attachmentsPreview');
const imageModeBtn = $('#imageModeBtn');
 
const STORE_KEY = 'lorenzo-ai-chats-v1';
const PINNED_STORE_KEY = 'lorenzo-ai-pinned-v1';
const MAX_FILE_SIZE = 10 * 1024 * 1024;
const MAX_TOTAL_SIZE = 20 * 1024 * 1024;
const MAX_FILES = 5;
const LOCAL_MAX_FILE_SIZE = 2 * 1024 * 1024;
const LOCAL_MAX_TOTAL_SIZE = 3 * 1024 * 1024;
const LOCAL_MAX_FILES = 4;
const BUCKET = 'lorenzo-attachments';

const ALLOWED_TYPES = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'image/heic', 'image/heif', 'application/pdf'
]);

let chats = [];
let activeId = null;
let busy = false;
let activeRequestController = null;
let editingMessageRef = null;
let toastTimer;
let currentUser = null;
let authReady = false;
let selectedAttachments = [];
let imageMode = false;
let historyQuery = '';
let showingPinned = false;
let showingArchived = false;
let speechRecognition = null;
let voiceIsListening = false;

function id() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function current() {
  return chats.find(c => c.id === activeId);
}

/* Gestisce la schermata iniziale sia con hidden sia con display inline,
   così resta nascosta anche se una regola CSS o una cache è obsoleta. */
function setWelcomeVisible(visible) {
  if (!welcome) return;
  welcome.hidden = !visible;
  welcome.style.display = visible ? '' : 'none';
}

function showToast(msg) {
  const t = $('#toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 3500);
}

function loadLocalChats() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
    return Array.isArray(saved)
      ? saved.filter(c => c && c.id && Array.isArray(c.messages))
      : [];
  } catch {
    return [];
  }
}

function saveLocalChats() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(chats));
  } catch {
    showToast('Impossibile salvare le chat su questo dispositivo.');
  }
}

function pinnedStorageKey() {
  return PINNED_STORE_KEY + ':' + (currentUser?.id || 'guest');
}

function archivedStorageKey() {
  return 'lorenzo-ai-archived-v1:' + (currentUser?.id || 'guest');
}

function loadArchivedChatIds() {
  try {
    const value = JSON.parse(localStorage.getItem(archivedStorageKey()) || '[]');
    return new Set(Array.isArray(value) ? value.filter(id => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function saveArchivedChatIds(ids) {
  try {
    localStorage.setItem(archivedStorageKey(), JSON.stringify([...ids]));
    return true;
  } catch {
    showToast('Non riesco a salvare le chat archiviate su questo dispositivo.');
    return false;
  }
}

function toggleChatArchive(chatId) {
  const archived = loadArchivedChatIds();
  const isArchived = archived.has(chatId);
  if (isArchived) archived.delete(chatId);
  else archived.add(chatId);
  if (saveArchivedChatIds(archived)) {
    renderHistory();
    showToast(isArchived ? 'Conversazione ripristinata.' : 'Conversazione archiviata su questo dispositivo.');
  }
}

function loadPinnedChatIds() {
  try {
    const value = JSON.parse(localStorage.getItem(pinnedStorageKey()) || '[]');
    return new Set(Array.isArray(value) ? value.filter(id => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function savePinnedChatIds(ids) {
  try {
    localStorage.setItem(pinnedStorageKey(), JSON.stringify([...ids]));
    return true;
  } catch {
    showToast('Non riesco a salvare i preferiti su questo dispositivo.');
    return false;
  }
}

function historyOrderStorageKey() {
  return 'lorenzo-ai-history-order-v1:' + (currentUser?.id || 'guest');
}

function loadHistoryOrder() {
  try {
    const value = JSON.parse(localStorage.getItem(historyOrderStorageKey()) || '[]');
    return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function saveHistoryOrder(ids) {
  try {
    localStorage.setItem(historyOrderStorageKey(), JSON.stringify(ids));
    return true;
  } catch {
    showToast('Non riesco a salvare la disposizione delle chat su questo dispositivo.');
    return false;
  }
}

function defaultHistoryOrder() {
  const pinned = loadPinnedChatIds();
  return chats.slice().reverse()
    .sort((a, b) => Number(pinned.has(b.id)) - Number(pinned.has(a.id)))
    .map(chat => chat.id);
}

function moveChatInHistory(chatId, direction) {
  const ids = loadHistoryOrder();
  const base = ids.length ? ids.filter(id => chats.some(chat => chat.id === id)) : defaultHistoryOrder();
  for (const chat of chats) if (!base.includes(chat.id)) base.push(chat.id);
  const index = base.indexOf(chatId);
  const nextIndex = index + direction;
  if (index < 0 || nextIndex < 0 || nextIndex >= base.length) {
    showToast(direction < 0 ? 'La chat è già in cima.' : 'La chat è già in fondo.');
    return;
  }
  [base[index], base[nextIndex]] = [base[nextIndex], base[index]];
  if (saveHistoryOrder(base)) {
    renderHistory();
    showToast(direction < 0 ? 'Chat spostata più in alto.' : 'Chat spostata più in basso.');
  }
}

let historyMenuChatId = null;
let historyPressTimer = null;
let suppressHistoryClickUntil = 0;

function ensureHistoryContextMenu() {
  let menu = $('#historyContextMenu');
  if (menu) return menu;
  menu = document.createElement('div');
  menu.id = 'historyContextMenu';
  menu.className = 'history-context-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.innerHTML = [
    '<button type="button" role="menuitem" data-history-action="top"><span class="history-menu-icon">↑</span><span>Sposta in cima</span></button>',
    '<button type="button" role="menuitem" data-history-action="up"><span class="history-menu-icon">↑</span><span>Sposta più in alto</span></button>',
    '<button type="button" role="menuitem" data-history-action="down"><span class="history-menu-icon">↓</span><span>Sposta più in basso</span></button>',
    '<div class="history-menu-divider"></div>',
    '<button type="button" role="menuitem" data-history-action="pin"><span class="history-menu-icon">☆</span><span>Preferita</span></button>',
    '<button type="button" role="menuitem" data-history-action="archive"><span class="history-menu-icon">▣</span><span>Archivia</span></button>',
    '<button type="button" role="menuitem" data-history-action="rename"><span class="history-menu-icon">✎</span><span>Rinomina</span></button>',
    '<button type="button" role="menuitem" data-history-action="share"><span class="history-menu-icon">↗</span><span>Condividi chat</span></button>',
    '<button type="button" role="menuitem" data-history-action="export"><span class="history-menu-icon">↓</span><span>Esporta chat</span></button>',
    '<div class="history-menu-divider"></div>',
    '<button type="button" role="menuitem" data-history-action="delete" class="danger"><span class="history-menu-icon">×</span><span>Elimina chat</span></button>'
  ].join('');
  document.body.append(menu);
  menu.addEventListener('click', event => {
    const button = event.target.closest('[data-history-action]');
    if (!button || !historyMenuChatId) return;
    const chatId = historyMenuChatId;
    const action = button.dataset.historyAction;
    closeHistoryContextMenu();
    if (action === 'top') {
      const ids = loadHistoryOrder();
      const base = ids.length ? ids.filter(id => chats.some(chat => chat.id === id)) : defaultHistoryOrder();
      for (const chat of chats) if (!base.includes(chat.id)) base.push(chat.id);
      const index = base.indexOf(chatId);
      if (index > 0) {
        base.splice(index, 1);
        base.unshift(chatId);
        if (saveHistoryOrder(base)) renderHistory();
      } else showToast('La chat è già in cima.');
    } else if (action === 'up') moveChatInHistory(chatId, -1);
    else if (action === 'down') moveChatInHistory(chatId, 1);
    else if (action === 'pin') {
      const pinned = loadPinnedChatIds();
      if (pinned.has(chatId)) pinned.delete(chatId);
      else pinned.add(chatId);
      if (savePinnedChatIds(pinned)) renderHistory();
    } else if (action === 'archive') toggleChatArchive(chatId);
    else if (action === 'rename') void renameChat(chatId);
    else if (action === 'share') void shareChat(chatId);
    else if (action === 'export') exportChat(chatId);
    else if (action === 'delete') void deleteChat(chatId);
  });
  return menu;
}

function openHistoryContextMenu(chatId, x, y) {
  const chat = chats.find(item => item.id === chatId);
  if (!chat) return;
  const menu = ensureHistoryContextMenu();
  historyMenuChatId = chatId;
  const pinned = loadPinnedChatIds().has(chatId);
  const pinButton = menu.querySelector('[data-history-action="pin"] span:last-child');
  if (pinButton) pinButton.textContent = pinned ? 'Rimuovi dai preferiti' : 'Aggiungi ai preferiti';
  const archiveButton = menu.querySelector('[data-history-action="archive"] span:last-child');
  if (archiveButton) archiveButton.textContent = loadArchivedChatIds().has(chatId) ? 'Ripristina chat' : 'Archivia chat';
  menu.hidden = false;
  const width = menu.offsetWidth || 235;
  const height = menu.offsetHeight || 350;
  const left = Math.max(10, Math.min(x, window.innerWidth - width - 10));
  const top = Math.max(10, Math.min(y, window.innerHeight - height - 10));
  menu.style.left = left + 'px';
  menu.style.top = top + 'px';
}

function closeHistoryContextMenu() {
  const menu = $('#historyContextMenu');
  if (menu) menu.hidden = true;
  historyMenuChatId = null;
}

function renderHistory() {
  const history = $('#history');
  if (!history) return;
  closeHistoryContextMenu();
  history.replaceChildren();

  const pinned = loadPinnedChatIds();
  const archived = loadArchivedChatIds();
  const query = historyQuery.trim();
  const order = loadHistoryOrder();
  const visibleChats = chats
    .filter(chat => (!showingPinned || pinned.has(chat.id)) &&
      (showingArchived ? archived.has(chat.id) : !archived.has(chat.id)) &&
      LorenzoChatFeatures.matchesChat(chat, query))
    .slice()
    .sort((a, b) => {
      const aIndex = order.indexOf(a.id);
      const bIndex = order.indexOf(b.id);
      if (order.length && (aIndex !== -1 || bIndex !== -1)) {
        const aRank = aIndex === -1 ? Number.MAX_SAFE_INTEGER : aIndex;
        const bRank = bIndex === -1 ? Number.MAX_SAFE_INTEGER : bIndex;
        if (aRank !== bRank) return aRank - bRank;
      } else {
        const aPinned = Number(pinned.has(a.id));
        const bPinned = Number(pinned.has(b.id));
        if (aPinned !== bPinned) return bPinned - aPinned;
        return chats.indexOf(b) - chats.indexOf(a);
      }
      return 0;
    });

  for (const chat of visibleChats) {
    const row = document.createElement('div');
    row.className = 'history-row';
    row.dataset.chatId = chat.id;

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'history-item' + (chat.id === activeId ? ' active' : '');
    open.textContent = chat.title || 'Nuova conversazione';
    open.classList.toggle('pinned', pinned.has(chat.id));
    open.title = 'Apri: ' + (chat.title || 'Nuova conversazione') + ' · Tieni premuto per le opzioni';
    open.setAttribute('aria-haspopup', 'menu');
    open.setAttribute('aria-label', (chat.title || 'Nuova conversazione') + '. Tieni premuto per le opzioni.');
    open.onclick = event => {
      if (Date.now() < suppressHistoryClickUntil) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      openChat(chat.id);
    };

    const startHold = event => {
      if (event.button !== undefined && event.button !== 0) return;
      if (event.target.closest('button') && event.target !== open) return;
      clearTimeout(historyPressTimer);
      const pointX = event.clientX || (event.touches?.[0]?.clientX) || Math.round(window.innerWidth / 2);
      const pointY = event.clientY || (event.touches?.[0]?.clientY) || Math.round(window.innerHeight / 2);
      historyPressTimer = setTimeout(() => {
        suppressHistoryClickUntil = Date.now() + 900;
        openHistoryContextMenu(chat.id, pointX, pointY);
      }, 520);
    };
    const stopHold = () => clearTimeout(historyPressTimer);
    open.addEventListener('pointerdown', startHold);
    open.addEventListener('pointerup', stopHold);
    open.addEventListener('pointerleave', stopHold);
    open.addEventListener('pointercancel', stopHold);
    open.addEventListener('contextmenu', event => {
      event.preventDefault();
      suppressHistoryClickUntil = Date.now() + 900;
      openHistoryContextMenu(chat.id, event.clientX, event.clientY);
    });

    row.append(open);
    history.append(row);
  }

  const empty = $('#historyEmpty');
  if (empty) {
    empty.hidden = visibleChats.length > 0;
    empty.textContent = chats.length === 0
      ? 'Le tue conversazioni appariranno qui.'
      : showingArchived && archived.size === 0
        ? 'Non hai ancora conversazioni archiviate.'
        : showingPinned && pinned.size === 0
          ? 'Non hai ancora conversazioni preferite.'
          : query
          ? 'Nessuna conversazione corrisponde alla ricerca.'
          : 'Nessuna conversazione da mostrare.';
  }
}

document.addEventListener('pointerdown', event => {
  const menu = $('#historyContextMenu');
  if (menu && !menu.hidden && !menu.contains(event.target)) closeHistoryContextMenu();
});
document.addEventListener('keydown', event => {
  if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    if (window.matchMedia('(max-width: 760px)').matches) openSidebar();
    $('#historySearch')?.focus();
    return;
  }
  if (event.key === 'Escape') {
    if (editingMessageRef) cancelEditingMessage();
    closeHistoryContextMenu();
    closeProfileMenu();
    if (window.matchMedia('(max-width: 760px)').matches) closeSidebar();
  }
});
window.addEventListener('resize', closeHistoryContextMenu);
window.addEventListener('scroll', closeHistoryContextMenu, true);

async function renameChat(chatId) {
  const chat = chats.find(item => item.id === chatId);
  if (!chat || busy) return;
  const updatedTitle = window.prompt('Nuovo titolo (massimo 60 caratteri):', chat.title || '');
  if (updatedTitle === null) return;
  const title = updatedTitle.trim().slice(0, 60);
  if (!title) {
    showToast('Il titolo non può essere vuoto.');
    return;
  }
  if (title === chat.title) return;

  if (currentUser && chat.dbId) {
    const { error } = await supabaseClient.from('chats').update({ title })
      .eq('id', chat.dbId)
      .eq('user_id', currentUser.id);
    if (error) {
      console.error('Errore rinomina chat:', error);
      showToast('Non sono riuscito a rinominare la conversazione.');
      return;
    }
  }

  chat.title = title;
  if (!currentUser) saveLocalChats();
  renderHistory();
  showToast('Conversazione rinominata.');
}

async function shareChat(chatId) {
  const chat = chats.find(item => item.id === chatId);
  if (!chat) return;
  const title = chat.title || 'Conversazione Lorenzo AI';
  const text = LorenzoChatFeatures.toMarkdown(chat);
  try {
    if (typeof navigator.share === 'function') {
      await navigator.share({ title, text });
      showToast('Condivisione completata.');
      return;
    }
    await copyText(text);
    showToast('Testo della conversazione copiato: puoi condividerlo dove preferisci.');
  } catch (error) {
    if (error?.name === 'AbortError') return;
    showToast('Non sono riuscito a condividere la conversazione.');
  }
}

function exportChat(chatId) {
  const chat = chats.find(item => item.id === chatId);
  if (!chat) {
    showToast('Conversazione non trovata.');
    return;
  }
  try {
    const markdown = LorenzoChatFeatures.toMarkdown(chat);
    const blob = new Blob([markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = LorenzoChatFeatures.safeFilename(chat.title) + '.md';
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('Esportazione avviata. Il file contiene il testo e i nomi degli allegati.');
  } catch (error) {
    console.error('Errore esportazione chat:', error);
    showToast('Non sono riuscito a esportare la conversazione.');
  }
}
async function deleteChat(chatId) {
  const chat = chats.find(item => item.id === chatId);
  if (!chat || busy) return;
  const title = chat.title || 'questa conversazione';
  if (!window.confirm('Eliminare "' + title + '"? Questa azione non può essere annullata.')) return;

  let storageCleanupFailed = false;
  if (currentUser && chat.dbId) {
    const imagePaths = chat.messages
      .map(message => message?.imagePath)
      .filter(path => typeof path === 'string' && path.startsWith(currentUser.id + '/'));

    if (imagePaths.length) {
      const { error: storageError } = await supabaseClient.storage.from(BUCKET).remove(imagePaths);
      if (storageError) {
        storageCleanupFailed = true;
        console.error('Pulizia immagini della chat non riuscita:', storageError);
      }
    }

    const { error } = await supabaseClient.from('chats').delete()
      .eq('id', chat.dbId)
      .eq('user_id', currentUser.id);
    if (error) {
      console.error('Errore eliminazione chat:', error);
      showToast('Non sono riuscito a eliminare la conversazione.');
      return;
    }
  }

  chats = chats.filter(item => item.id !== chatId);
  const pinnedIds = loadPinnedChatIds();
  pinnedIds.delete(chatId);
  savePinnedChatIds(pinnedIds);
  const archivedIds = loadArchivedChatIds();
  archivedIds.delete(chatId);
  saveArchivedChatIds(archivedIds);
  if (!currentUser) saveLocalChats();

  if (activeId === chatId) {
    if (chats.length) openChat(chats[chats.length - 1].id);
    else newChat();
  } else {
    renderHistory();
  }
  showToast(storageCleanupFailed
    ? 'Chat eliminata, ma alcune immagini potrebbero restare nello spazio file.'
    : 'Conversazione eliminata.');
}
function resetImageMode() {
  imageMode = false;
  if (imageModeBtn) {
    imageModeBtn.setAttribute('aria-pressed', 'false');
    imageModeBtn.classList.remove('active');
    imageModeBtn.style.borderColor = '';
  }
  promptEl.placeholder = 'Scrivi a Lorenzo AI…';
}

function clearSelectedAttachments() {
  selectedAttachments = [];
  renderAttachmentsPreview();
  if (fileInput) fileInput.value = '';
  resizeInput();
}

function newChat() {
  closeSidebar();
  closeProfileMenu();
  activeId = null;
  messagesEl.replaceChildren();
  setWelcomeVisible(true);
  promptEl.value = '';
  cancelEditingMessage();
  resetImageMode();
  clearSelectedAttachments();
  renderHistory();
  resizeInput();
  promptEl.focus();
  $('#sidebar')?.classList.remove('open');
}

function openChat(chatId) {
  const c = chats.find(x => x.id === chatId);
  if (!c) return;

  activeId = chatId;
  messagesEl.replaceChildren();
  c.messages.forEach((m, index) => {
    const bubble = addMessage(m.role, m.content, false, m.attachmentNames);
    if (String(m.content || '').trim()) {
      addMessageActions(bubble, c.id, index);
    }
    if (m.role === 'assistant' && typeof m.imagePath === 'string') {
      void renderSavedGeneratedImage(bubble, m.imagePath, m.content);
    }
  });

  welcome.hidden = c.messages.length > 0;
  resetImageMode();
  clearSelectedAttachments();
  renderHistory();
  closeSidebar();
  closeProfileMenu();
  scrollBottom();
}

function renderMarkdown(el, text, renderMath = true) {
  if (!window.marked || !window.DOMPurify) {
    el.textContent = text;
    return;
  }

  el.innerHTML = window.DOMPurify.sanitize(
    window.marked.parse(text, { gfm: true, breaks: true }),
    { USE_PROFILES: { html: true } }
  );

  // Renderizza formule matematiche con fallback se KaTeX non è disponibile.
  if (renderMath && typeof window.renderMathInElement === 'function') {
    try {
      window.renderMathInElement(el, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '\\[', right: '\\]', display: true },
          { left: '\\(', right: '\\)', display: false },
          { left: '$', right: '$', display: false }
        ],
        throwOnError: false,
        ignoredTags: ['script', 'noscript', 'style', 'textarea', 'pre', 'code']
      });
    } catch (error) {
      console.warn('Impossibile renderizzare una formula:', error);
    }
  }

  el.querySelectorAll('a[href]').forEach(link => {
    try {
      const url = new URL(link.href, window.location.origin);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      } else {
        link.removeAttribute('href');
      }
    } catch {
      link.removeAttribute('href');
    }
  });
}

/* Messaggi senza avatar o iniziali. */
function addMessage(role, content, scroll = true, attachmentNames = []) {
  const wrap = document.createElement('div');
  wrap.className = 'message ' + role;

  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  if (role === 'assistant') renderMarkdown(bubble, content || '');
  else bubble.textContent = content || '';

  if (Array.isArray(attachmentNames) && attachmentNames.length) {
    const list = document.createElement('div');
    list.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-top:8px';

    attachmentNames.forEach(name => {
      const chip = document.createElement('div');
      chip.textContent = name;
      chip.style.cssText =
        'font-size:12px;padding:6px 9px;border-radius:10px;' +
        'background:rgba(127,127,127,.15);overflow-wrap:anywhere';
      list.append(chip);
    });

    bubble.append(list);
  }

  wrap.append(bubble);
  messagesEl.append(wrap);
  if (scroll) scrollBottom();
  return bubble;
}

function canRegenerateResponse(chatId, messageIndex) {
  const chat = chats.find(item => item.id === chatId);
  if (!chat || messageIndex !== chat.messages.length - 1) return false;

  const response = chat.messages[messageIndex];
  const request = chat.messages[messageIndex - 1];

  if (!response || response.role !== 'assistant' || !request || request.role !== 'user') {
    return false;
  }

  if (Array.isArray(request.attachmentNames) && request.attachmentNames.length) {
    return false;
  }

  if (String(request.content || '').startsWith('Crea un’immagine:') ||
      String(response.content || '').startsWith('Immagine generata per:')) {
    return false;
  }

  return true;
}

function clearStaleRegenerateActions() {
  messagesEl.querySelectorAll('[data-message-action="regenerate"]').forEach(button => button.remove());
}

function canEditUserMessage(chatId, messageIndex) {
  const chat = chats.find(item => item.id === chatId);
  const message = chat?.messages?.[messageIndex];
  const response = chat?.messages?.[messageIndex + 1];
  return Boolean(chat && messageIndex === chat.messages.length - 2 &&
    message?.role === 'user' && response?.role === 'assistant' &&
    String(message.content || '').trim() &&
    !(Array.isArray(message.attachmentNames) && message.attachmentNames.length) &&
    !String(message.content || '').startsWith('Crea un’immagine:'));
}

function setEditingMessage(chatId, messageIndex) {
  const chat = chats.find(item => item.id === chatId);
  const message = chat?.messages?.[messageIndex];
  if (!canEditUserMessage(chatId, messageIndex) || !message) return;
  editingMessageRef = { chatId, messageIndex };
  promptEl.value = message.content || '';
  const bar = $('#editMessageBar');
  if (bar) bar.hidden = false;
  resizeInput();
  promptEl.focus();
  promptEl.setSelectionRange(promptEl.value.length, promptEl.value.length);
  showToast('Modifica il messaggio e invialo per aggiornare la risposta.');
}

function cancelEditingMessage() {
  editingMessageRef = null;
  const bar = $('#editMessageBar');
  if (bar) bar.hidden = true;
  if (promptEl) promptEl.value = '';
  resizeInput();
}

function addMessageActions(bubble, chatId, messageIndex) {
  const wrap = bubble?.closest('.message');
  const chat = chats.find(item => item.id === chatId);
  const message = chat?.messages?.[messageIndex];

  if (!wrap || wrap.querySelector('.message-actions') || !message) return;

  const actions = document.createElement('div');
  actions.className = 'message-actions';

  if (message.role === 'user') {
    if (!canEditUserMessage(chatId, messageIndex)) return;
    const editButton = document.createElement('button');
    editButton.type = 'button';
    editButton.className = 'message-action-btn';
    editButton.dataset.messageAction = 'edit';
    editButton.setAttribute('aria-label', 'Modifica messaggio');
    editButton.title = 'Modifica messaggio';
    editButton.innerHTML = '<span aria-hidden="true">✎</span><span>Modifica</span>';
    editButton.addEventListener('click', () => setEditingMessage(chatId, messageIndex));
    actions.append(editButton);
    wrap.append(actions);
    return;
  }
  if (message.role !== 'assistant') return;

  const copyButton = document.createElement('button');
  copyButton.type = 'button';
  copyButton.className = 'message-action-btn';
  copyButton.setAttribute('aria-label', 'Copia risposta');
  copyButton.title = 'Copia risposta';
  copyButton.innerHTML = '<span aria-hidden="true">⧉</span><span>Copia</span>';
  copyButton.addEventListener('click', async () => {
    try {
      await copyText(message.content || '');
      copyButton.classList.add('copied');
      copyButton.innerHTML = '<span aria-hidden="true">✓</span><span>Copiato</span>';
      showToast('Risposta copiata.');
      setTimeout(() => {
        if (!copyButton.isConnected) return;
        copyButton.classList.remove('copied');
        copyButton.innerHTML = '<span aria-hidden="true">⧉</span><span>Copia</span>';
      }, 1600);
    } catch {
      showToast('Non riesco a copiare il testo. Selezionalo e copia manualmente.');
    }
  });
  actions.append(copyButton);

  const feedbackGroup = document.createElement('span');
  feedbackGroup.className = 'message-feedback';
  [['up', 'Utile', 'Pollice in su'], ['down', 'Non utile', 'Pollice in giù']].forEach(([value, label, aria]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'message-action-btn feedback-btn' + (message.feedback === value ? ' selected' : '');
    button.dataset.feedback = value;
    button.setAttribute('aria-label', aria);
    button.title = aria;
    button.setAttribute('aria-pressed', String(message.feedback === value));
    button.innerHTML = value === 'up'
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10v10H4V10h3Zm0 0 5-7c2 0 3 2 2 4l-1 3h5a2 2 0 0 1 2 2l-2 6a2 2 0 0 1-2 2H7"/></svg><span>Utile</span>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 14V4H4v10h3Zm0 0 5 7c2 0 3-2 2-4l-1-3h5a2 2 0 0 0 2-2l-2-6a2 2 0 0 0-2-2H7"/></svg><span>Non utile</span>';
    button.addEventListener('click', async () => {
      message.feedback = message.feedback === value ? null : value;
      feedbackGroup.querySelectorAll('[data-feedback]').forEach(item => {
        const selected = item.dataset.feedback === message.feedback;
        item.classList.toggle('selected', selected);
        item.setAttribute('aria-pressed', String(selected));
      });
      await saveChat(chat);
      showToast(message.feedback ? 'Feedback salvato.' : 'Feedback rimosso.');
    });
    feedbackGroup.append(button);
  });
  actions.append(feedbackGroup);

  if (canContinueResponse(chatId, messageIndex)) {
    const continueButton = document.createElement('button');
    continueButton.type = 'button';
    continueButton.className = 'message-action-btn';
    continueButton.dataset.messageAction = 'continue';
    continueButton.setAttribute('aria-label', 'Continua risposta');
    continueButton.title = 'Continua risposta';
    continueButton.innerHTML = '<span aria-hidden="true">↳</span><span>Continua</span>';
    continueButton.addEventListener('click', () => continueResponse(chatId, messageIndex));
    actions.append(continueButton);
  }

  if (canRegenerateResponse(chatId, messageIndex)) {
    const regenerateButton = document.createElement('button');
    regenerateButton.type = 'button';
    regenerateButton.className = 'message-action-btn';
    regenerateButton.setAttribute('aria-label', 'Rigenera risposta');
    regenerateButton.dataset.messageAction = 'regenerate';
    regenerateButton.title = 'Rigenera risposta';
    regenerateButton.innerHTML = '<span aria-hidden="true">↻</span><span>Rigenera</span>';
    regenerateButton.addEventListener('click', () => regenerateResponse(chatId, messageIndex));
    actions.append(regenerateButton);
  }

  wrap.append(actions);
}

async function copyText(text) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    await navigator.clipboard.writeText(String(text || ''));
    return;
  }

  const field = document.createElement('textarea');
  field.value = String(text || '');
  field.setAttribute('readonly', '');
  field.style.position = 'fixed';
  field.style.opacity = '0';
  field.style.pointerEvents = 'none';
  document.body.append(field);
  field.select();
  const copied = document.execCommand('copy');
  field.remove();
  if (!copied) throw new Error('Copia non riuscita.');
}

async function readStreamingReply(response, onUpdate, signal = null) {
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || 'Errore del servizio AI.');
  }

  const contentType = String(response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/event-stream')) {
    const data = await response.json().catch(() => ({}));
    if (data.error) throw new Error(data.error);
    const fallback = String(data.reply || '').trim();
    if (!fallback) throw new Error('Non è arrivata una risposta.');
    onUpdate?.(fallback);
    return fallback;
  }

  if (!response.body || typeof response.body.getReader !== 'function') {
    throw new Error('Questo browser non supporta la risposta in tempo reale.');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  let streamError = '';

  const processEvent = eventText => {
    const dataText = eventText
      .split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trimStart())
      .join('\n');

    if (!dataText || dataText === '[DONE]') return;

    let payload;
    try {
      payload = JSON.parse(dataText);
    } catch {
      return;
    }

    if (payload.error) {
      streamError = String(payload.error);
      return;
    }

    if (typeof payload.text === 'string' && payload.text) {
      answer += payload.text;
      onUpdate?.(answer);
    }
  };

  const consumeEvents = final => {
    let match;
    while ((match = /\r?\n\r?\n/.exec(buffer))) {
      const eventText = buffer.slice(0, match.index);
      buffer = buffer.slice(match.index + match[0].length);
      processEvent(eventText);
    }
    if (final && buffer.trim()) {
      processEvent(buffer);
      buffer = '';
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      consumeEvents(false);
      if (streamError) {
        try { await reader.cancel(); } catch {}
        break;
      }
    }
    buffer += decoder.decode();
    consumeEvents(true);
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') {
      try { await reader.cancel(); } catch {}
      return answer.trim();
    }
    throw error;
  } finally {
    try { reader.releaseLock(); } catch {}
  }

  if (streamError && !answer.trim()) throw new Error(streamError);
  if (streamError && answer.trim()) answer += '\n\n' + streamError;
  if (!answer.trim()) throw new Error('Gemini non ha restituito una risposta testuale.');
  return answer.trim();
}

function scrollBottom() {
  const a = $('#chatArea');
  if (a) requestAnimationFrame(() => { a.scrollTop = a.scrollHeight; });
}

function resizeInput() {
  if (!promptEl || !sendBtn) return;

  const stopButton = $('#stopBtn');
  if (stopButton) {
    stopButton.hidden = !activeRequestController;
    stopButton.disabled = !activeRequestController || activeRequestController.signal.aborted;
  }
  sendBtn.hidden = Boolean(activeRequestController);

  // Misura l'altezza effettiva consentita dal CSS (più bassa sui telefoni)
  // ed evita che la textarea continui a crescere oltre il limite.
  promptEl.style.height = 'auto';
  const computedMaxHeight = Number.parseFloat(getComputedStyle(promptEl).maxHeight);
  const maxHeight = Number.isFinite(computedMaxHeight) && computedMaxHeight > 0
    ? computedMaxHeight
    : 180;
  const contentHeight = promptEl.scrollHeight;
  promptEl.style.height = Math.min(contentHeight, maxHeight) + 'px';
  promptEl.style.overflowY = contentHeight > maxHeight + 1 ? 'auto' : 'hidden';

  const hasContent = Boolean(promptEl.value.trim()) || selectedAttachments.length > 0;
  sendBtn.disabled = busy || !hasContent || !authReady;
  promptEl.disabled = busy || !authReady;

  if (attachBtn) attachBtn.disabled = busy || !authReady;
  if (imageModeBtn) imageModeBtn.disabled = busy || !authReady;
}

function renderAssistantText(el, text, animate = false) {
  renderMarkdown(el, text);

  // Anima i blocchi già formattati: evita di mostrare Markdown o formule a metà.
  if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    Array.from(el.children).forEach((node, index) => {
      node.classList.add('response-reveal');
      node.style.animationDelay = Math.min(index * 55, 275) + 'ms';
    });
  }
}

function setThinkingState(el, label) {
  if (!el) return;
  el.replaceChildren();

  const state = document.createElement('span');
  state.className = 'thinking-state';

  const message = document.createElement('span');
  message.textContent = label;

  const dots = document.createElement('span');
  dots.className = 'thinking-dots';
  dots.setAttribute('aria-hidden', 'true');

  for (let i = 0; i < 3; i += 1) {
    dots.append(document.createElement('span'));
  }

  state.append(message, dots);
  el.append(state);
}

function closeProfileMenu() {
  const menu = $('#profileMenu');
  const button = $('#accountBtn');
  if (menu) menu.hidden = true;
  button?.setAttribute('aria-expanded', 'false');
}

function toggleProfileMenu() {
  const menu = $('#profileMenu');
  const button = $('#accountBtn');
  if (!menu || !button) return;
  const willOpen = menu.hidden;
  menu.hidden = !willOpen;
  button.setAttribute('aria-expanded', String(willOpen));
}

function setupAccountButton() {
  const profile = $('.profile');
  if (!profile) return;

  profile.id = 'accountBtn';
  profile.type = 'button';
  profile.setAttribute('aria-haspopup', 'menu');
  profile.setAttribute('aria-expanded', 'false');
  profile.onclick = toggleProfileMenu;

  $('#profileSettingsBtn')?.addEventListener('click', () => {
    closeProfileMenu();
    $('#settingsBtn')?.click();
  });
  $('#profileAuthBtn')?.addEventListener('click', async () => {
    closeProfileMenu();
    if (!currentUser) {
      window.location.href = '/login.html';
      return;
    }
    const { error } = await supabaseClient.auth.signOut();
    if (error) showToast(error.message);
    else showToast('Disconnessione completata.');
  });

  updateAccountButton();
}

function updateAccountButton() {
  const btn = $('#accountBtn');
  if (!btn) return;

  const email = currentUser?.email || '';
  const initials = email.split('@')[0].split(/[._\s-]+/)
    .filter(Boolean).slice(0, 2).map(part => part[0].toUpperCase()).join('') || 'L';
  btn.textContent = currentUser ? initials : 'Accedi';
  btn.title = currentUser ? (email || 'Apri menu account') : 'Accedi o crea un account';
  btn.setAttribute('aria-label', currentUser ? 'Menu account' : 'Accedi o crea un account');

  const avatar = $('#profileMenuAvatar');
  const name = $('#profileMenuName');
  const menuEmail = $('#profileMenuEmail');
  const authAction = $('#profileAuthBtn');
  if (avatar) avatar.textContent = initials;
  if (name) name.textContent = currentUser ? 'Account Lorenzo AI' : 'Benvenuto';
  if (menuEmail) menuEmail.textContent = email || 'Non hai effettuato l’accesso';
  if (authAction) {
    const label = authAction.querySelector('span');
    if (label) label.textContent = currentUser ? 'Esci dall’account' : 'Accedi o crea un account';
    authAction.setAttribute('aria-label', currentUser ? 'Esci dall’account' : 'Accedi o crea un account');
  }
  closeProfileMenu();
}

async function saveChat(chat) {
  if (!chat) return;
  if (!currentUser) {
    saveLocalChats();
    return;
  }

  // Salva soltanto testo e nomi, mai oggetti File o dati binari.
  const safeMessages = chat.messages.map(m => ({
    role: m.role,
    content: m.content || '',
    ...(Array.isArray(m.attachmentNames)
      ? { attachmentNames: m.attachmentNames }
      : {}),
    ...(typeof m.imagePath === 'string'
      ? { imagePath: m.imagePath }
      : {}),
    ...(m.feedback === 'up' || m.feedback === 'down'
      ? { feedback: m.feedback }
      : {})
  }));

  const record = {
    user_id: currentUser.id,
    title: chat.title,
    messages: safeMessages,
    updated_at: new Date().toISOString()
  };

  let result;

  if (chat.dbId) {
    result = await supabaseClient.from('chats').update(record)
      .eq('id', chat.dbId)
      .eq('user_id', currentUser.id)
      .select('id').single();
  } else {
    result = await supabaseClient.from('chats').insert(record)
      .select('id').single();

    if (!result.error && result.data) {
      chat.dbId = result.data.id;
      chat.id = result.data.id;
      activeId = result.data.id;
    }
  }

  if (result.error) {
    console.error(result.error);
    showToast('Errore nel salvataggio della chat.');
  }
}

async function loadCloudChats() {
  const { data, error } = await supabaseClient.from('chats')
    .select('id,title,messages,created_at,updated_at')
    .eq('user_id', currentUser.id)
    .order('updated_at', { ascending: false });

  if (error) {
    console.error(error);
    showToast('Errore nel caricamento delle chat.');
    return;
  }

  chats = (data || []).map(row => ({
    id: row.id,
    dbId: row.id,
    title: row.title || 'Nuova conversazione',
    messages: Array.isArray(row.messages) ? row.messages : []
  }));

  renderHistory();
  if (chats.length) openChat(chats[0].id);
  else newChat();
}

function applyOrbitaDraft() {
  if (!pendingOrbitaDraft) return;
  promptEl.value = pendingOrbitaDraft;
  pendingOrbitaDraft = '';
  resizeInput();
  promptEl.focus();
  showToast('Bozza da Orbita Studio: controllala prima di inviarla.');
}

async function handleAuthChange(session) {
  const nextUser = session?.user || null;
  const previousId = currentUser?.id || null;
  const nextId = nextUser?.id || null;

  currentUser = nextUser;
  authReady = true;
  updateAccountButton();

  if (previousId === nextId) {
    resizeInput();
    applyOrbitaDraft();
    return;
  }

  chats = [];
  activeId = null;
  messagesEl.replaceChildren();
  setWelcomeVisible(true);

  if (currentUser) {
    $('#connectionStatus').textContent = 'Account connesso';
    await loadCloudChats();
  } else {
    chats = loadLocalChats();
    $('#connectionStatus').textContent = 'Chat salvate su questo dispositivo';
    renderHistory();
    if (chats.length) openChat(chats[0].id);
    else newChat();
  }

  resizeInput();
  applyOrbitaDraft();
}

function readFileAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();

    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      if (comma < 0) {
        reject(new Error('Impossibile leggere il file.'));
        return;
      }
      resolve(result.slice(comma + 1));
    };

    reader.onerror = () => reject(new Error('Errore durante la lettura del file.'));
    reader.readAsDataURL(file);
  });
}

function formatSize(bytes) {
  return bytes < 1024 * 1024
    ? Math.max(1, Math.round(bytes / 1024)) + ' KB'
    : (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function renderAttachmentsPreview() {
  if (!attachmentsPreview) return;

  attachmentsPreview.replaceChildren();
  attachmentsPreview.style.cssText =
    'display:flex;flex-wrap:wrap;gap:8px;margin-bottom:' +
    (selectedAttachments.length ? '10px' : '0');

  selectedAttachments.forEach((item, index) => {
    const card = document.createElement('div');
    card.style.cssText =
      'display:flex;align-items:center;gap:8px;max-width:100%;' +
      'padding:8px 10px;border:1px solid rgba(127,127,127,.35);' +
      'border-radius:12px;font-size:12px;overflow:hidden';

    const info = document.createElement('div');
    info.style.cssText = 'min-width:0;overflow:hidden';

    const name = document.createElement('div');
    name.textContent = (item.type.startsWith('image/') ? '▧ ' : '▤ ') + item.name;
    name.style.cssText =
      'max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap';

    const size = document.createElement('small');
    size.textContent = formatSize(item.size);
    size.style.cssText = 'display:block;opacity:.65;margin-top:3px';

    info.append(name, size);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = '×';
    remove.setAttribute('aria-label', 'Rimuovi ' + item.name);
    remove.title = 'Rimuovi allegato';
    remove.style.cssText =
      'border:0;background:transparent;color:inherit;cursor:pointer;' +
      'font-size:20px;padding:0 3px;flex-shrink:0';

    remove.onclick = () => {
      selectedAttachments.splice(index, 1);
      renderAttachmentsPreview();
      resizeInput();
    };

    card.append(info, remove);
    attachmentsPreview.append(card);
  });
}

/* Selezione degli allegati: Storage per gli utenti autenticati,
   Base64 con limiti ridotti per gli utenti senza account. */
async function handleFiles(fileList) {
  if (busy || !authReady) return;

  const files = Array.from(fileList || []);
  if (!files.length) return;

  const loggedIn = Boolean(currentUser);
  const maxFiles = loggedIn ? MAX_FILES : LOCAL_MAX_FILES;
  const maxFileSize = loggedIn ? MAX_FILE_SIZE : LOCAL_MAX_FILE_SIZE;
  const maxTotalSize = loggedIn ? MAX_TOTAL_SIZE : LOCAL_MAX_TOTAL_SIZE;

  let totalSize = selectedAttachments.reduce((sum, f) => sum + f.size, 0);

  for (const file of files) {
    if (selectedAttachments.length >= maxFiles) {
      showToast(`Puoi allegare al massimo ${maxFiles} file per messaggio.`);
      break;
    }

    const type = String(file.type || '').toLowerCase();

    if (!ALLOWED_TYPES.has(type)) {
      showToast('Formato non supportato. Usa JPG, PNG, WebP, HEIC, HEIF o PDF.');
      continue;
    }

    if (file.size > maxFileSize) {
      showToast(loggedIn
        ? 'Ogni file deve essere massimo 10 MB.'
        : 'Senza accesso, ogni file deve essere massimo 2 MB.');
      continue;
    }

    if (totalSize + file.size > maxTotalSize) {
      showToast(loggedIn
        ? 'Il totale degli allegati non può superare 20 MB.'
        : 'Senza accesso, il totale degli allegati non può superare 3 MB.');
      continue;
    }

    if (selectedAttachments.some(item => item.name === file.name && item.size === file.size)) {
      continue;
    }

    try {
      if (loggedIn) {
        selectedAttachments.push({
          name: file.name,
          size: file.size,
          type,
          file
        });
      } else {
        const data = await readFileAsBase64(file);
        selectedAttachments.push({ name: file.name, size: file.size, type, data });
      }

      totalSize += file.size;
    } catch (error) {
      showToast(error.message || 'Impossibile leggere il file.');
    }
  }

  renderAttachmentsPreview();
  resizeInput();
}

async function uploadAttachmentToStorage(file) {
  const { data, error: sessionError } = await supabaseClient.auth.getSession();

  if (sessionError || !data.session?.access_token || !currentUser) {
    throw new Error('Accedi nuovamente per caricare allegati grandi.');
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const path = `${currentUser.id}/${id()}-${safeName}`;

  const { error } = await supabaseClient.storage.from(BUCKET).upload(path, file, {
    contentType: file.type,
    upsert: false
  });

  if (error) {
    console.error('Errore upload Supabase:', error);
    throw new Error('Caricamento su Supabase non riuscito: ' + error.message);
  }

  return { name: file.name, size: file.size, mimeType: file.type, path };
}

async function saveGeneratedImage(imageData) {
  if (!currentUser || typeof imageData !== 'string' || !imageData.startsWith('data:image/')) {
    return null;
  }

  const response = await fetch(imageData);
  if (!response.ok) throw new Error('Impossibile preparare il file immagine.');
  const blob = await response.blob();
  const path = currentUser.id + '/generated-' + id() + '.jpg';

  const { error } = await supabaseClient.storage.from(BUCKET).upload(path, blob, {
    contentType: blob.type || 'image/jpeg',
    upsert: false
  });
  if (error) throw error;
  return path;
}

async function renderSavedGeneratedImage(bubble, path, promptText) {
  if (!bubble || !currentUser || !path.startsWith(currentUser.id + '/')) return;

  const { data, error } = await supabaseClient.storage.from(BUCKET).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) {
    showToast('Non riesco a caricare un’immagine salvata.');
    return;
  }

  const img = document.createElement('img');
  img.src = data.signedUrl;
  img.alt = String(promptText || 'Immagine generata da Lorenzo AI').slice(0, 500);
  img.loading = 'lazy';
  img.decoding = 'async';
  img.style.cssText = 'display:block;width:100%;max-width:512px;height:auto;border-radius:14px;margin-top:8px';
  bubble.append(img);

  const open = document.createElement('a');
  open.href = data.signedUrl;
  open.target = '_blank';
  open.rel = 'noopener noreferrer';
  open.textContent = 'Apri immagine';
  open.style.cssText = 'display:inline-block;margin-top:10px';
  bubble.append(open);
}

/* Visualizzazione dell'immagine generata. */
function addGeneratedImage(imageData, promptText) {
  const wrap = document.createElement('div');
  wrap.className = 'message assistant';

  const bubble = document.createElement('div');
  bubble.className = 'bubble';

  const caption = document.createElement('p');
  caption.textContent = 'Immagine generata';
  bubble.append(caption);

  const img = document.createElement('img');
  img.src = imageData;
  img.alt = promptText || 'Immagine generata da Lorenzo AI';
  img.loading = 'lazy';
  img.style.cssText =
    'display:block;width:100%;max-width:512px;height:auto;' +
    'border-radius:14px;margin-top:8px';
  bubble.append(img);

  const download = document.createElement('a');
  download.href = imageData;
  download.download = 'lorenzo-ai-immagine.' +
    (imageData.startsWith('data:image/jpeg') ? 'jpg' :
      imageData.startsWith('data:image/webp') ? 'webp' : 'png');
  download.textContent = 'Scarica immagine';
  download.style.cssText = 'display:inline-block;margin-top:10px';
  bubble.append(download);

  wrap.append(bubble);
  messagesEl.append(wrap);
  scrollBottom();
}

/* Generazione immagini: richiede sempre una sessione autenticata. */
async function generateImage(promptText) {
  if (busy || !authReady) return;

  if (!currentUser) {
    showToast('Accedi al tuo account per creare immagini.');
    window.location.href = '/login.html';
    return;
  }

  let c = current();
  if (!c) {
    c = {
      id: id(),
      title: ('Immagine: ' + promptText).slice(0, 42),
      messages: []
    };
    chats.push(c);
    activeId = c.id;
  }

  const userContent = 'Crea un’immagine: ' + promptText;
  clearStaleRegenerateActions();
  c.messages.push({ role: 'user', content: userContent });
  setWelcomeVisible(false);
  addMessage('user', userContent);
  renderHistory();
  promptEl.value = '';
  resetImageMode();
  busy = true;
  resizeInput();

  const status = addMessage('assistant', '');
  setThinkingState(status, 'Sto creando la tua immagine');
  let reply = '';

  try {
    const { data: sessionData, error: sessionError } =
      await supabaseClient.auth.getSession();

    const accessToken = sessionData?.session?.access_token;

    if (sessionError || !currentUser || !accessToken) {
      throw new Error('Accedi nuovamente per creare immagini.');
    }

    const response = await fetch('/api/generate-image', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`
      },
      body: JSON.stringify({ prompt: promptText })
    });

    let data;
    try {
      data = await response.json();
    } catch {
      throw new Error('Il server ha restituito una risposta non valida.');
    }

    if (!response.ok) {
      if (response.status === 401) {
        throw new Error('Sessione scaduta. Accedi nuovamente.');
      }
      throw new Error(data.error || 'Generazione non riuscita.');
    }

    if (
      typeof data.image !== 'string' ||
      !/^data:image\/(png|jpeg|webp);base64,/.test(data.image)
    ) {
      throw new Error('Il server non ha restituito un’immagine valida.');
    }

    status.remove();
    addGeneratedImage(data.image, promptText);
    try {
      generatedImagePath = await saveGeneratedImage(data.image);
    } catch (storageError) {
      console.error('Immagine generata ma non salvata in cronologia:', storageError);
      showToast('Immagine creata, ma non sarà disponibile nella cronologia.');
    }
    reply = 'Immagine generata per: ' + promptText;
    $('#connectionStatus').textContent = 'Generatore immagini collegato';
  } catch (error) {
    status.textContent =
      'Non sono riuscito a generare l’immagine: ' +
      (error.message || 'Errore sconosciuto.');
    reply = status.textContent;
  }

  const assistantMessage = { role: 'assistant', content: reply };
  if (generatedImagePath) assistantMessage.imagePath = generatedImagePath;
  c.messages.push(assistantMessage);
  await saveChat(c);
  if (currentUser) refreshImageUsage();
  busy = false;
  resizeInput();
  renderHistory();
  scrollBottom();
}

function canContinueResponse(chatId, messageIndex) {
  const chat = chats.find(item => item.id === chatId);
  const message = chat?.messages?.[messageIndex];
  const previous = chat?.messages?.[messageIndex - 1];
  return Boolean(chat && messageIndex === chat.messages.length - 1 &&
    message?.role === 'assistant' && String(message.content || '').trim() &&
    previous?.role === 'user' &&
    !String(message.content || '').startsWith('Immagine generata per:'));
}

async function continueResponse(chatId, messageIndex) {
  if (busy || !authReady) return;
  const chat = chats.find(item => item.id === chatId);
  if (!chat || !canContinueResponse(chatId, messageIndex)) return;

  const message = chat.messages[messageIndex];
  const assistantMessages = messagesEl.querySelectorAll('.message.assistant');
  const bubble = assistantMessages[assistantMessages.length - 1]?.querySelector('.bubble');
  if (!bubble) return;

  busy = true;
  resizeInput();
  const original = String(message.content || '');
  let addition = '';

  try {
    const apiMessages = chat.messages.slice(-40).map(item => ({
      role: item.role,
      content: item.content || ''
    }));
    apiMessages.push({
      role: 'user',
      content: 'Continua la risposta precedente dal punto in cui si è interrotta o approfondisci la parte finale. Non ripetere quanto hai già scritto.'
    });

    const headers = { 'Content-Type': 'application/json' };
    if (currentUser) {
      const { data, error } = await supabaseClient.auth.getSession();
      if (error || !data.session?.access_token) throw new Error('Sessione scaduta. Accedi nuovamente.');
      headers.Authorization = 'Bearer ' + data.session.access_token;
    }

    const controller = new AbortController();
    activeRequestController = controller;
    resizeInput();
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({ messages: apiMessages, stream: true }),
      signal: controller.signal
    });
    addition = await readStreamingReply(response, partial => {
      const area = $('#chatArea');
      const keepAtBottom = area && area.scrollHeight - area.scrollTop - area.clientHeight < 140;
      renderMarkdown(bubble, original + (partial ? '\n\n' + partial : ''), false);
      if (keepAtBottom) scrollBottom();
    }, controller.signal);
    activeRequestController = null;
    if (addition.trim()) {
      message.content = original + '\n\n' + addition.trim();
      renderMarkdown(bubble, message.content);
      await saveChat(chat);
    } else {
      renderMarkdown(bubble, original);
    }
  } catch (error) {
    activeRequestController = null;
    console.error('Errore continuazione risposta:', error);
    renderMarkdown(bubble, original);
    showToast(error?.name === 'AbortError'
      ? 'Continuazione interrotta.'
      : 'Non sono riuscito a continuare la risposta. ' + (error.message || 'Riprova.'));
  } finally {
    busy = false;
    resizeInput();
    renderHistory();
    scrollBottom();
  }
}

async function regenerateResponse(chatId, messageIndex) {
  if (busy || !authReady) return;

  const chat = chats.find(item => item.id === chatId);
  if (!chat || !canRegenerateResponse(chatId, messageIndex)) {
    showToast('Puoi rigenerare solo l’ultima risposta senza allegati.');
    return;
  }

  // Conserva la risposta precedente in memoria finché la nuova non è pronta:
  // un errore di rete o una quota esaurita non deve cancellare una risposta valida.
  const previousResponse = chat.messages[messageIndex];
  chat.messages.pop();
  if (activeId !== chatId) activeId = chatId;
  openChat(chatId);
  setWelcomeVisible(true);
  busy = true;
  resizeInput();

  const thinking = addMessage('assistant', '', false);
  setThinkingState(thinking, 'Sto preparando una nuova risposta');
  scrollBottom();

  let reply = '';
  try {
    const apiMessages = chat.messages.slice(-40).map(message => ({
      role: message.role,
      content: message.content || ''
    }));

    const headers = { 'Content-Type': 'application/json' };
    if (currentUser) {
      const { data, error } = await supabaseClient.auth.getSession();
      if (error || !data.session?.access_token) {
        throw new Error('Sessione scaduta. Accedi nuovamente.');
      }
      headers.Authorization = 'Bearer ' + data.session.access_token;
    }

    const requestController = new AbortController();
    activeRequestController = requestController;
    resizeInput();
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({ messages: apiMessages, stream: true }),
      signal: requestController.signal
    });

    reply = await readStreamingReply(response, partial => {
      const area = $('#chatArea');
      const keepAtBottom = area &&
        area.scrollHeight - area.scrollTop - area.clientHeight < 140;
      renderMarkdown(thinking, partial, false);
      if (keepAtBottom) scrollBottom();
    }, requestController.signal);
    activeRequestController = null;
    if (requestController.signal.aborted && !reply.trim()) {
      throw Object.assign(new Error('Generazione interrotta.'), { name: 'AbortError' });
    }
    $('#connectionStatus').textContent = 'AI collegata';
  } catch (error) {
    activeRequestController = null;
    console.error('Errore rigenerazione risposta:', error);
    chat.messages.push(previousResponse);
    thinking.closest('.message')?.remove();
    await saveChat(chat);
    openChat(chatId);
    showToast(error?.name === 'AbortError'
      ? 'Rigenerazione interrotta. Ho mantenuto la risposta precedente.'
      : 'Rigenerazione non riuscita: ho mantenuto la risposta precedente. ' +
        (error.message || 'Riprova tra poco.'));
    busy = false;
    resizeInput();
    renderHistory();
    scrollBottom();
    return;
  }

  renderAssistantText(thinking, reply, true);
  chat.messages.push({ role: 'assistant', content: reply });
  await saveChat(chat);
  addMessageActions(thinking, chat.id, chat.messages.length - 1);
  busy = false;
  resizeInput();
  renderHistory();
  scrollBottom();
}

async function sendMessage(text) {
  text = String(text || '').trim();

  if ((!text && selectedAttachments.length === 0) || busy || !authReady) return;

  if (imageMode) {
    if (!currentUser) {
      showToast('Accedi al tuo account per creare immagini.');
      window.location.href = '/login.html';
      return;
    }

    if (!text) {
      showToast('Scrivi una descrizione per l’immagine.');
      return;
    }
    if (selectedAttachments.length) {
      showToast('Rimuovi gli allegati prima di generare un’immagine.');
      return;
    }
    if (text.length > 2000) {
      showToast('La descrizione non può superare 2000 caratteri.');
      return;
    }
    await generateImage(text);
    return;
  }

  const attachments = selectedAttachments.slice();
  const loggedIn = Boolean(currentUser);
  let c = current();

  if (!c) {
    const titleSource = text || attachments[0]?.name || 'Allegato';
    c = {
      id: id(),
      title: titleSource.slice(0, 42) + (titleSource.length > 42 ? '…' : ''),
      messages: []
    };
    chats.push(c);
    activeId = c.id;
  }

  let userMessage;
  if (editingMessageRef) {
    const editRef = editingMessageRef;
    const targetChat = chats.find(item => item.id === editRef.chatId);
    if (!targetChat || targetChat.id !== c.id || !canEditUserMessage(editRef.chatId, editRef.messageIndex)) {
      cancelEditingMessage();
      showToast('Questo messaggio non è più modificabile.');
      return;
    }
    if (attachments.length) {
      showToast('Rimuovi gli allegati prima di modificare il messaggio.');
      return;
    }
    c.messages.splice(editRef.messageIndex + 1);
    userMessage = c.messages[editRef.messageIndex];
    userMessage.content = text;
    delete userMessage.feedback;
    editingMessageRef = null;
    const editBar = $('#editMessageBar');
    if (editBar) editBar.hidden = true;
  } else {
    userMessage = {
      role: 'user',
      content: text,
      attachmentNames: attachments.map(file => file.name)
    };
    c.messages.push(userMessage);
  }

  clearStaleRegenerateActions();
  setWelcomeVisible(false);
  const userBubble = addMessage(
    'user',
    text || (attachments.length ? 'Analizza gli allegati.' : ''),
    true,
    userMessage.attachmentNames
  );
  addMessageActions(userBubble, c.id, c.messages.indexOf(userMessage));

  renderHistory();
  promptEl.value = '';
  clearSelectedAttachments();
  busy = true;
  resizeInput();

  const thinking = addMessage('assistant', '', false);
  setThinkingState(thinking, attachments.length ? 'Sto caricando gli allegati' : 'Sto pensando');
  scrollBottom();

  let reply = '';

  try {
    let outgoingAttachments = [];
    let accessToken = null;

    if (loggedIn) {
      const { data, error } = await supabaseClient.auth.getSession();
      if (error || !data.session?.access_token) {
        throw new Error('Sessione scaduta. Accedi nuovamente.');
      }
      accessToken = data.session.access_token;
    }

    if (attachments.length && loggedIn) {
      for (const attachment of attachments) {
        if (attachment.file) {
          const uploaded = await uploadAttachmentToStorage(attachment.file);
          outgoingAttachments.push({
            name: uploaded.name,
            mimeType: uploaded.mimeType,
            path: uploaded.path
          });
        } else if (attachment.path) {
          outgoingAttachments.push({
            name: attachment.name,
            mimeType: attachment.type || attachment.mimeType,
            path: attachment.path
          });
        } else {
          throw new Error('Un allegato selezionato non è valido.');
        }
      }
    } else if (attachments.length) {
      outgoingAttachments = attachments.map(file => ({
        name: file.name,
        mimeType: file.type,
        data: file.data
      }));
    }

    const apiMessages = c.messages.slice(-40).map(message => {
      const outgoing = {
        role: message.role,
        content: message.content || ''
      };

      if (message === userMessage && outgoingAttachments.length) {
        outgoing.attachments = outgoingAttachments;
      }

      return outgoing;
    });

    setThinkingState(thinking, 'Sto pensando');

    const headers = { 'Content-Type': 'application/json' };
    if (accessToken) headers.Authorization = `Bearer ${accessToken}`;

    const requestController = new AbortController();
    activeRequestController = requestController;
    resizeInput();
    const res = await fetch('/api/chat', {
      method: 'POST',
      headers,
      body: JSON.stringify({ messages: apiMessages, stream: true }),
      signal: requestController.signal
    });

    reply = await readStreamingReply(res, partial => {
      const area = $('#chatArea');
      const keepAtBottom = area &&
        area.scrollHeight - area.scrollTop - area.clientHeight < 140;
      renderMarkdown(thinking, partial, false);
      if (keepAtBottom) scrollBottom();
    }, requestController.signal);
    activeRequestController = null;
    if (requestController.signal.aborted && !reply.trim()) {
      throw Object.assign(new Error('Generazione interrotta.'), { name: 'AbortError' });
    }
    $('#connectionStatus').textContent = 'AI collegata';
  } catch (error) {
    activeRequestController = null;
    console.error('Errore invio messaggio:', error);
    reply = error?.name === 'AbortError'
      ? ''
      : 'Non sono riuscito a completare la richiesta.\n\n' +
        (error.message || 'Controlla la connessione e riprova.');
  }

  if (reply.trim()) {
    renderAssistantText(thinking, reply, true);
    c.messages.push({ role: 'assistant', content: reply });
    addMessageActions(thinking, c.id, c.messages.length - 1);
    addMessageActions(userBubble, c.id, c.messages.length - 2);
  } else {
    thinking.closest('.message')?.remove();
  }
  await saveChat(c);
  busy = false;
  resizeInput();
  renderHistory();
  scrollBottom();
}

function closeSidebar() {
  $('#sidebar')?.classList.remove('open');
  const backdrop = $('#sidebarBackdrop');
  if (backdrop) backdrop.hidden = true;
  $('#menuBtn')?.setAttribute('aria-expanded', 'false');
  document.body.classList.remove('sidebar-open');
}

function openSidebar() {
  $('#sidebar')?.classList.add('open');
  const backdrop = $('#sidebarBackdrop');
  if (backdrop) backdrop.hidden = false;
  $('#menuBtn')?.setAttribute('aria-expanded', 'true');
  document.body.classList.add('sidebar-open');
}

function setDesktopSidebarCollapsed(collapsed) {
  if (window.matchMedia('(max-width: 760px)').matches) return;
  document.body.classList.toggle('sidebar-collapsed', collapsed);
  const button = $('#desktopSidebarBtn');
  button?.setAttribute('aria-expanded', String(!collapsed));
  button?.setAttribute('aria-label', collapsed ? 'Espandi barra laterale' : 'Comprimi barra laterale');
  if (button) button.title = collapsed ? 'Espandi barra laterale' : 'Comprimi barra laterale';
  try { localStorage.setItem('lorenzo-ai-sidebar-collapsed', collapsed ? '1' : '0'); } catch {}
}

function syncSidebarLayout() {
  const mobile = window.matchMedia('(max-width: 760px)').matches;
  const desktopButton = $('#desktopSidebarBtn');
  if (desktopButton) desktopButton.hidden = mobile;
  if (mobile) {
    document.body.classList.remove('sidebar-collapsed');
    closeSidebar();
  } else {
    closeSidebar();
    let collapsed = false;
    try { collapsed = localStorage.getItem('lorenzo-ai-sidebar-collapsed') === '1'; } catch {}
    setDesktopSidebarCollapsed(collapsed);
  }
}

$('#desktopSidebarBtn')?.addEventListener('click', () => {
  setDesktopSidebarCollapsed(!document.body.classList.contains('sidebar-collapsed'));
});
$('#menuBtn')?.addEventListener('click', openSidebar);
$('#closeSidebar')?.addEventListener('click', closeSidebar);
$('#sidebarBackdrop')?.addEventListener('click', closeSidebar);
window.matchMedia('(max-width: 760px)').addEventListener?.('change', syncSidebarLayout);
syncSidebarLayout();

$('#stopBtn')?.addEventListener('click', () => {
  if (!activeRequestController || activeRequestController.signal.aborted) return;
  activeRequestController.abort();
  const button = $('#stopBtn');
  if (button) {
    button.disabled = true;
    button.setAttribute('aria-label', 'Interruzione in corso');
    button.title = 'Interruzione in corso';
  }
  showToast('Interruzione della generazione…');
});

document.addEventListener('pointerdown', event => {
  const menu = $('#profileMenu');
  if (menu && !menu.hidden && !menu.contains(event.target) && !$('#accountBtn')?.contains(event.target)) {
    closeProfileMenu();
  }
});

/* Eventi del compositore. */
$('#chatForm').addEventListener('submit', event => {
  event.preventDefault();
  if (voiceIsListening) speechRecognition?.stop();
  sendMessage(promptEl.value);
});

promptEl.addEventListener('input', resizeInput);
promptEl.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!sendBtn.disabled) sendMessage(promptEl.value);
  }
});

attachBtn.onclick = () => {
  if (busy || !authReady) return;
  fileInput.click();
};

fileInput.addEventListener('change', async () => {
  await handleFiles(fileInput.files);
  fileInput.value = '';
});

if (imageModeBtn) {
  imageModeBtn.setAttribute('aria-pressed', 'false');
  imageModeBtn.onclick = () => {
    if (busy || !authReady) return;

    if (!currentUser) {
      showToast('Accedi al tuo account per creare immagini.');
      window.location.href = '/login.html';
      return;
    }

    if (!imageMode && selectedAttachments.length) {
      showToast('Invia o rimuovi gli allegati prima di creare un’immagine.');
      return;
    }

    imageMode = !imageMode;
    imageModeBtn.setAttribute('aria-pressed', String(imageMode));
    imageModeBtn.classList.toggle('active', imageMode);
    imageModeBtn.style.borderColor = imageMode ? 'var(--accent, #8b7cff)' : '';
    promptEl.placeholder = imageMode
      ? 'Descrivi l’immagine che vuoi creare…'
      : 'Scrivi a Lorenzo AI…';

    showToast(imageMode
      ? 'Modalità creazione immagini attivata.'
      : 'Modalità chat normale attivata.');

    resizeInput();
    promptEl.focus();
  };
}

$('#newChat').onclick = newChat;
$('#cancelEditMessage')?.addEventListener('click', cancelEditingMessage);

document.querySelectorAll('.suggestion').forEach(button => {
  button.addEventListener('click', () => sendMessage(button.dataset.prompt));
});

$('#historySearch')?.addEventListener('input', event => {
  historyQuery = event.target.value || '';
  renderHistory();
});

$('#clearHistorySearch')?.addEventListener('click', () => {
  historyQuery = '';
  const search = $('#historySearch');
  if (search) {
    search.value = '';
    search.focus();
  }
  renderHistory();
});

$('#pinnedFilterBtn')?.addEventListener('click', event => {
  showingPinned = !showingPinned;
  if (showingPinned) showingArchived = false;
  event.currentTarget.setAttribute('aria-pressed', String(showingPinned));
  event.currentTarget.classList.toggle('active', showingPinned);
  event.currentTarget.textContent = showingPinned ? 'Tutte' : 'Preferite';
  const archivedButton = $('#archivedFilterBtn');
  if (archivedButton) {
    archivedButton.setAttribute('aria-pressed', String(showingArchived));
    archivedButton.classList.toggle('active', showingArchived);
    archivedButton.textContent = showingArchived ? 'Attive' : 'Archiviate';
  }
  renderHistory();
});

$('#archivedFilterBtn')?.addEventListener('click', event => {
  showingArchived = !showingArchived;
  if (showingArchived) showingPinned = false;
  event.currentTarget.setAttribute('aria-pressed', String(showingArchived));
  event.currentTarget.classList.toggle('active', showingArchived);
  event.currentTarget.textContent = showingArchived ? 'Attive' : 'Archiviate';
  const pinnedButton = $('#pinnedFilterBtn');
  if (pinnedButton) {
    pinnedButton.setAttribute('aria-pressed', String(showingPinned));
    pinnedButton.classList.toggle('active', showingPinned);
    pinnedButton.textContent = showingPinned ? 'Tutte' : 'Preferite';
  }
  renderHistory();
});

document.querySelectorAll('.prompt-template').forEach(button => {
  button.addEventListener('click', () => {
    promptEl.value = button.dataset.prompt || '';
    resizeInput();
    promptEl.focus();
    button.closest('details')?.removeAttribute('open');
  });
});

function setVoiceButtonState(listening) {
  voiceIsListening = listening;
  const button = $('#voiceInputBtn');
  if (!button) return;
  button.classList.toggle('active', listening);
  button.setAttribute('aria-pressed', String(listening));
  button.title = listening ? 'Interrompi dettatura' : 'Dettatura vocale';
  button.setAttribute('aria-label', button.title);
  button.innerHTML = listening ? '<span aria-hidden="true">■</span><span>Stop</span>' : '<svg viewBox="0 0 24 24" aria-hidden="true" class="tool-icon"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11v1a7 7 0 0 0 14 0v-1M12 19v3M8 22h8"/></svg><span>Voce</span>';
}

function startVoiceInput() {
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    showToast('La dettatura vocale non è supportata da questo browser.');
    return;
  }
  if (voiceIsListening) {
    speechRecognition?.stop();
    return;
  }

  try {
    speechRecognition = new Recognition();
    speechRecognition.lang = 'it-IT';
    speechRecognition.continuous = false;
    speechRecognition.interimResults = false;
    speechRecognition.maxAlternatives = 1;
    speechRecognition.onresult = event => {
      const transcript = Array.from(event.results || [])
        .filter(result => result.isFinal)
        .map(result => result[0]?.transcript || '')
        .join(' ')
        .trim();
      if (!transcript) return;
      promptEl.value = LorenzoChatFeatures.appendTranscript(
        promptEl.value,
        transcript,
        Number(promptEl.maxLength) || 12000
      );
      resizeInput();
      promptEl.focus();
    };
    speechRecognition.onerror = event => {
      const messages = {
        'not-allowed': 'Consenti l’accesso al microfono nelle impostazioni del browser.',
        'service-not-allowed': 'Il browser non consente la dettatura vocale.',
        'no-speech': 'Non ho rilevato parole. Riprova.',
        'audio-capture': 'Non trovo un microfono disponibile.'
      };
      if (event.error !== 'aborted') showToast(messages[event.error] || 'Dettatura non riuscita. Riprova.');
    };
    speechRecognition.onend = () => {
      setVoiceButtonState(false);
      speechRecognition = null;
    };
    speechRecognition.start();
    setVoiceButtonState(true);
  } catch (error) {
    setVoiceButtonState(false);
    speechRecognition = null;
    showToast('Non riesco ad avviare la dettatura. Riprova.');
  }
}

$('#voiceInputBtn')?.addEventListener('click', startVoiceInput);


async function refreshImageUsage() {
  const count = $('#imageUsageCount');
  const fill = $('#imageUsageFill');
  const meter = $('#imageUsageMeter');
  const reset = $('#imageUsageReset');
  const detail = $('#imageUsageDetail');
  const refresh = $('#refreshUsageBtn');
  if (!count || !fill || !meter || !reset || !detail) return;

  if (!currentUser) {
    count.textContent = '—';
    fill.style.width = '0%';
    meter.setAttribute('aria-valuenow', '0');
    detail.textContent = 'Accedi al tuo account per visualizzare il limite giornaliero.';
    reset.textContent = 'Il limite è collegato al tuo account.';
    return;
  }

  if (refresh) refresh.disabled = true;
  detail.textContent = 'Caricamento utilizzo…';

  try {
    const { data: sessionData, error: sessionError } =
      await supabaseClient.auth.getSession();
    const accessToken = sessionData?.session?.access_token;
    if (sessionError || !accessToken) {
      throw new Error('Sessione scaduta. Accedi nuovamente.');
    }

    const response = await fetch('/api/image-quota', {
      headers: { Authorization: 'Bearer ' + accessToken }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Limite non disponibile.');

    const limit = Math.max(1, Number(data.limit) || 5);
    const used = Math.max(0, Math.min(limit, Number(data.used) || 0));
    const remaining = Math.max(0, Math.min(limit, Number(data.remaining)));

    count.textContent = remaining + ' di ' + limit;
    fill.style.width = (used / limit * 100) + '%';
    meter.setAttribute('aria-valuenow', String(used));
    meter.setAttribute('aria-valuemax', String(limit));
    detail.textContent = used + ' ' + (used === 1 ? 'immagine generata' : 'immagini generate') +
      ' oggi (UTC).';
    if (data.resetsAt) {
      const time = new Date(data.resetsAt);
      reset.textContent = 'Si azzera alle ' + time.toLocaleTimeString('it-IT', {
        hour: '2-digit', minute: '2-digit'
      }) + ' ora locale.';
    } else {
      reset.textContent = 'Il limite si azzera ogni giorno.';
    }
  } catch (error) {
    count.textContent = '—';
    fill.style.width = '0%';
    meter.setAttribute('aria-valuenow', '0');
    detail.textContent = error.message || 'Impossibile caricare l’utilizzo.';
    reset.textContent = 'Riprova con il pulsante Aggiorna.';
  } finally {
    if (refresh) refresh.disabled = false;
  }
}

async function refreshChatUsage() {
  const count = $('#chatUsageCount');
  const fill = $('#chatUsageFill');
  const meter = $('#chatUsageMeter');
  const reset = $('#chatUsageReset');
  const detail = $('#chatUsageDetail');
  const refresh = $('#refreshChatUsageBtn');
  if (!count || !fill || !meter || !reset || !detail) return;

  if (refresh) refresh.disabled = true;
  detail.textContent = 'Caricamento utilizzo…';
  try {
    const headers = {};
    if (currentUser) {
      const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
      const accessToken = sessionData?.session?.access_token;
      if (sessionError || !accessToken) throw new Error('Sessione scaduta. Accedi nuovamente.');
      headers.Authorization = 'Bearer ' + accessToken;
    }
    const response = await fetch('/api/chat-quota', { headers });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Limite chat non disponibile.');

    const limit = Math.max(1, Number(data.limit) || (currentUser ? 40 : 5));
    const used = Math.max(0, Math.min(limit, Number(data.used) || 0));
    const remaining = Math.max(0, Math.min(limit, Number(data.remaining) || 0));
    count.textContent = remaining + ' di ' + limit;
    fill.style.width = (used / limit * 100) + '%';
    meter.setAttribute('aria-valuenow', String(used));
    meter.setAttribute('aria-valuemax', String(limit));
    detail.textContent = data.guest
      ? used + ' di ' + limit + ' richieste gratuite usate oggi senza account.'
      : used + ' ' + (used === 1 ? 'richiesta usata' : 'richieste usate') + ' oggi (UTC).';
    if (data.guest) {
      reset.textContent = 'Accedi per avere 40 richieste al giorno e salvare la memoria personale.';
    } else if (data.resetsAt) {
      reset.textContent = 'Si azzera alle ' + new Date(data.resetsAt).toLocaleTimeString('it-IT', {
        hour: '2-digit', minute: '2-digit'
      }) + ' ora locale.';
    } else {
      reset.textContent = 'Il limite si azzera ogni giorno.';
    }
  } catch (error) {
    count.textContent = '—';
    fill.style.width = '0%';
    meter.setAttribute('aria-valuenow', '0');
    detail.textContent = error.message || 'Impossibile caricare il limite chat.';
    reset.textContent = 'Il contatore non è disponibile al momento. Riprova più tardi.';
  } finally {
    if (refresh) refresh.disabled = false;
  }
}
async function deleteAccount() {
  if (!currentUser || busy) return;
  const accepted = window.confirm(
    'Vuoi eliminare definitivamente il tuo account Lorenzo AI? Verranno rimossi le conversazioni cloud e i file associati. Questa azione non può essere annullata.'
  );
  if (!accepted) return;

  const button = $('#deleteAccountBtn');
  if (button) button.disabled = true;

  try {
    const { data, error } = await supabaseClient.auth.getSession();
    const accessToken = data?.session?.access_token;
    if (error || !accessToken) throw new Error('Sessione scaduta. Accedi nuovamente.');

    const response = await fetch('/api/delete-account', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + accessToken }
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || 'Eliminazione account non riuscita.');

    try {
      localStorage.removeItem(STORE_KEY);
      localStorage.removeItem(pinnedStorageKey());
    } catch {}
    chats = [];
    activeId = null;
    await supabaseClient.auth.signOut();
    window.location.replace('/login.html?accountDeleted=1');
  } catch (error) {
    showToast(error.message || 'Non sono riuscito a eliminare l’account.');
  } finally {
    if (button) button.disabled = false;
  }
}

function exportAllChats() {
  const payload = {
    format: 'lorenzo-ai-export-v1',
    exportedAt: new Date().toISOString(),
    conversations: chats.map(chat => ({
      title: chat.title || 'Nuova conversazione',
      messages: (chat.messages || []).map(message => ({
        role: message.role,
        content: message.content || '',
        ...(Array.isArray(message.attachmentNames) ? { attachmentNames: message.attachmentNames } : {}),
        ...(typeof message.imagePath === 'string' ? { imagePath: message.imagePath } : {}),
        ...(message.feedback === 'up' || message.feedback === 'down' ? { feedback: message.feedback } : {})
      }))
    }))
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'lorenzo-ai-conversazioni.json';
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast('Esportazione delle conversazioni avviata.');
}

$('#exportAllChatsBtn')?.addEventListener('click', exportAllChats);

$('#deleteAccountBtn')?.addEventListener('click', deleteAccount);
$('#refreshChatUsageBtn')?.addEventListener('click', refreshChatUsage);

$('#settingsBtn').onclick = async () => {
  const { data, error } = await supabaseClient.auth.getSession();
  if (error) showToast('Impossibile controllare la sessione.');

  const session = data?.session;
  $('#settingsStatus').textContent = session
    ? 'Account connesso: ' + (session.user.email || 'account attivo')
    : 'Le chat senza account sono salvate solo su questo dispositivo.';
  $('#settingsTag').textContent = session ? 'Connessa' : 'Locale';
  const accountStatus = $('#settingsAccountStatus');
  if (accountStatus) accountStatus.textContent = session
    ? (session.user.email || 'Account connesso')
    : 'Accedi per sincronizzare chat e gestire il tuo account.';
  $('#settingsDialog').showModal();
  $('#deleteAccountBtn').hidden = !session;
  $('#deleteAccountBtn').disabled = false;
  const signIn = $('#settingsSignInBtn');
  if (signIn) signIn.hidden = Boolean(session);
  if (typeof window.openSettingsPage === 'function') window.openSettingsPage('home');
};

$('#refreshUsageBtn')?.addEventListener('click', refreshImageUsage);

function applyTheme(mode, persist = true) {
  const validMode = ['dark', 'light', 'auto'].includes(mode) ? mode : 'dark';
  const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches === true;
  const effectiveLight = validMode === 'light' || (validMode === 'auto' && prefersLight);
  document.body.dataset.theme = validMode;
  document.body.classList.toggle('light', effectiveLight);
  if (persist) {
    try { localStorage.setItem('lorenzo-ai-theme', validMode); } catch {}
  }

  const labels = {
    dark: ['Tema scuro attivo', 'Passa al tema chiaro'],
    light: ['Tema chiaro attivo', 'Usa tema automatico'],
    auto: ['Tema automatico attivo', 'Passa al tema scuro']
  };
  const [statusText, actionText] = labels[validMode];
  const themeStatus = $('#settingsThemeStatus');
  const themeAction = $('#settingsThemeAction');
  if (themeStatus) themeStatus.textContent = statusText;
  if (themeAction) themeAction.textContent = actionText;
}

function toggleTheme() {
  let currentTheme = 'dark';
  try { currentTheme = localStorage.getItem('lorenzo-ai-theme') || 'dark'; } catch {}
  const nextTheme = currentTheme === 'dark' ? 'light' : currentTheme === 'light' ? 'auto' : 'dark';
  applyTheme(nextTheme);
}

window.toggleTheme = toggleTheme;
window.applyLorenzoTheme = applyTheme;

let savedTheme = 'dark';
try { savedTheme = localStorage.getItem('lorenzo-ai-theme') || 'dark'; } catch {}
applyTheme(savedTheme, false);
const systemThemeQuery = window.matchMedia?.('(prefers-color-scheme: light)');
systemThemeQuery?.addEventListener?.('change', () => {
  if (document.body.dataset.theme === 'auto') applyTheme('auto', false);
});

setupAccountButton();

supabaseClient.auth.onAuthStateChange((_event, session) => {
  setTimeout(() => handleAuthChange(session), 0);
});

supabaseClient.auth.getSession().then(({ data, error }) => {
  if (error) showToast('Errore di autenticazione.');
  if (!authReady) handleAuthChange(data?.session || null);
});
