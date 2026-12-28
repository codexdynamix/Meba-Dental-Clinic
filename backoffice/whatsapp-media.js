(() => {
  const acceptedTypes = '.jpg,.jpeg,.png,.webp,.mp4,.3gp,.aac,.amr,.mp3,.m4a,.ogg,.txt,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx';
  const sizeLimits = {
    jpg: 5, jpeg: 5, png: 5, webp: 5,
    mp4: 16, '3gp': 16, aac: 16, amr: 16, mp3: 16, m4a: 16, ogg: 16,
    txt: 100, pdf: 100, doc: 100, docx: 100, xls: 100, xlsx: 100, ppt: 100, pptx: 100
  };
  let observer;
  let scheduled = false;
  let lastMessageSignature = '';
  let lastMessageList = null;
  let lastMessageArticles = [];

  function currentConversationId() {
    return document.querySelector('.inbox-conversation.active')?.dataset.inboxConversation || '';
  }

  function formatFileSize(bytes) {
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }

  function statusRegion(form) {
    return form.querySelector('[data-whatsapp-media-status]');
  }

  function showStatus(form, message, isError = false) {
    const status = statusRegion(form);
    if (!status) return;
    status.textContent = message;
    status.classList.toggle('is-error', isError);
    status.hidden = !message;
  }

  function attachmentMarkup(name, size) {
    const summary = document.createElement('div');
    summary.className = 'inbox-media-selection';
    summary.dataset.whatsappMediaSelection = '';
    const filename = document.createElement('span');
    filename.className = 'inbox-media-selection-name';
    filename.textContent = `${name} · ${formatFileSize(size)}`;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'inbox-media-remove';
    remove.dataset.whatsappMediaRemove = '';
    remove.setAttribute('aria-label', 'Remove attachment');
    remove.textContent = '×';
    summary.append(filename, remove);
    return summary;
  }

  function initializeComposer(form) {
    if (form.dataset.whatsappMediaReady === 'true') return;
    const row = form.querySelector('.inbox-compose-row');
    const textarea = form.querySelector('#whatsapp-inbox-text');
    if (!row || !textarea) return;

    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = acceptedTypes;
    picker.hidden = true;
    picker.dataset.whatsappMediaInput = '';
    picker.setAttribute('aria-label', 'Choose a photo, video, audio file, or document');
    picker.disabled = textarea.disabled;

    const attach = document.createElement('button');
    attach.type = 'button';
    attach.className = 'inbox-media-attach';
    attach.dataset.whatsappMediaAttach = '';
    attach.setAttribute('aria-label', 'Attach photo or media');
    attach.title = 'Attach photo or media';
    attach.disabled = textarea.disabled;
    attach.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m20.5 11.5-8.1 8.1a5.2 5.2 0 0 1-7.4-7.4l8.5-8.5a3.5 3.5 0 0 1 5 5l-8.5 8.5a1.8 1.8 0 0 1-2.6-2.6l7.8-7.8"/></svg>';
    row.insertBefore(attach, row.firstChild);
    row.append(picker);

    const selected = document.createElement('div');
    selected.className = 'inbox-media-selection';
    selected.dataset.whatsappMediaSelection = '';
    selected.hidden = true;
    const status = document.createElement('p');
    status.className = 'inbox-media-status';
    status.dataset.whatsappMediaStatus = '';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');
    status.hidden = true;
    form.insertBefore(selected, row);
    form.insertBefore(status, row);
    form.dataset.whatsappMediaReady = 'true';
  }

  function clearAttachment(form) {
    const picker = form.querySelector('[data-whatsapp-media-input]');
    const summary = form.querySelector('[data-whatsapp-media-selection]');
    if (picker) picker.value = '';
    if (summary) {
      summary.replaceChildren();
      summary.hidden = true;
    }
    showStatus(form, '');
  }

  function mediaUrl(messageId) {
    return `/api/whatsapp-media.php?mediaMessageId=${encodeURIComponent(messageId)}`;
  }

  function addInlineMedia(article, message) {
    if (!message.mediaAvailable) return;
    const type = String(message.type || '');
    if (!['image', 'sticker', 'video', 'audio', 'document'].includes(type)) return;
    if (article.querySelector('[data-whatsapp-media-message]')) return;

    const url = mediaUrl(message.id);
    const wrapper = document.createElement('div');
    wrapper.className = 'inbox-message-media';
    wrapper.dataset.whatsappMediaMessage = '';
    const filename = String(message.filename || '');
    const body = article.querySelector('.inbox-message-body');
    if (body && /^\[(image|audio|video|document|sticker) (received|attachment)\]$/i.test(body.textContent.trim())) {
      body.hidden = true;
    }

    if (type === 'image' || type === 'sticker') {
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      const image = document.createElement('img');
      image.src = url;
      image.alt = filename || (type === 'sticker' ? 'WhatsApp sticker' : 'WhatsApp photo');
      image.loading = 'lazy';
      image.decoding = 'async';
      image.addEventListener('error', () => {
        image.alt = 'This media is no longer available from WhatsApp.';
      }, { once: true });
      link.append(image);
      wrapper.append(link);
    } else if (type === 'video') {
      const video = document.createElement('video');
      video.controls = true;
      video.preload = 'metadata';
      video.setAttribute('aria-label', filename || 'WhatsApp video');
      video.src = url;
      video.addEventListener('error', () => {
        video.replaceWith(document.createTextNode('This media is no longer available from WhatsApp.'));
      }, { once: true });
      wrapper.append(video);
    } else if (type === 'audio') {
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'none';
      audio.setAttribute('aria-label', filename || 'WhatsApp audio');
      audio.src = url;
      audio.addEventListener('error', () => {
        audio.replaceWith(document.createTextNode('This media is no longer available from WhatsApp.'));
      }, { once: true });
      wrapper.append(audio);
    } else {
      const link = document.createElement('a');
      link.className = 'inbox-message-document';
      link.href = url;
      link.textContent = filename || 'Download document';
      wrapper.append(link);
    }

    const meta = article.querySelector('.inbox-message-meta');
    article.insertBefore(wrapper, meta || null);
  }

  async function loadThreadMedia(list, conversationId, signature) {
    try {
      const response = await fetch(`/api/whatsapp-media.php?conversationId=${encodeURIComponent(conversationId)}`, {
        credentials: 'same-origin',
        headers: { accept: 'application/json' }
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok || !Array.isArray(payload.messages)) {
        throw new Error(payload.error || 'Media details could not be loaded.');
      }
      if (currentConversationId() !== conversationId) return;
      const articles = [...list.querySelectorAll('.inbox-message')];
      if (articles.length !== payload.messages.length) {
        lastMessageSignature = '';
        scheduleEnhance();
        return;
      }
      payload.messages.forEach((message, index) => addInlineMedia(articles[index], message));
      list.querySelector('[data-whatsapp-media-load-error]')?.remove();
      lastMessageSignature = signature;
    } catch (error) {
      const notice = document.createElement('p');
      notice.className = 'inbox-media-load-error';
      notice.dataset.whatsappMediaLoadError = '';
      notice.setAttribute('role', 'alert');
      notice.textContent = 'Media previews could not be loaded. Refresh this conversation to try again.';
      list.querySelector('[data-whatsapp-media-load-error]')?.remove();
      list.prepend(notice);
      lastMessageSignature = signature;
    }
  }

  function enhanceMessages() {
    const list = document.querySelector('.inbox-message-list');
    const conversationId = currentConversationId();
    if (!list || !conversationId) {
      lastMessageSignature = '';
      lastMessageList = null;
      lastMessageArticles = [];
      return;
    }
    const articles = [...list.querySelectorAll('.inbox-message')];
    const tail = articles.length ? articles[articles.length - 1].textContent : '';
    const signature = `${conversationId}:${articles.length}:${tail}`;
    const nodesChanged = list !== lastMessageList
      || articles.length !== lastMessageArticles.length
      || articles.some((article, index) => article !== lastMessageArticles[index]);
    if (signature !== lastMessageSignature || nodesChanged) {
      lastMessageSignature = signature;
      lastMessageList = list;
      lastMessageArticles = articles;
      void loadThreadMedia(list, conversationId, signature);
    }
  }

  function scheduleEnhance() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      document.querySelectorAll('#whatsapp-inbox-reply').forEach(initializeComposer);
      enhanceMessages();
    });
  }

  async function submitAttachment(event, form) {
    const picker = form.querySelector('[data-whatsapp-media-input]');
    const file = picker?.files?.[0];
    if (!file) return false;
    event.preventDefault();
    event.stopImmediatePropagation();

    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    const limit = sizeLimits[extension];
    if (!limit) {
      showStatus(form, 'This file type is not supported.', true);
      return true;
    }
    if (file.size > limit * 1024 * 1024) {
      showStatus(form, `This file exceeds the ${limit} MB limit for its type.`, true);
      return true;
    }
    const caption = String(form.querySelector('#whatsapp-inbox-text')?.value || '').trim();
    if (caption.length > 1024) {
      showStatus(form, 'Attachment captions must be 1,024 characters or fewer.', true);
      return true;
    }
    if (['aac', 'amr', 'mp3', 'm4a', 'ogg'].includes(extension) && caption) {
      showStatus(form, 'WhatsApp audio attachments cannot include a caption. Clear the message text or choose another file.', true);
      return true;
    }
    const conversationId = currentConversationId();
    if (!conversationId) {
      showStatus(form, 'Choose a conversation before sending an attachment.', true);
      return true;
    }
    const submit = form.querySelector('[type="submit"]');
    const attach = form.querySelector('[data-whatsapp-media-attach]');
    if (submit) submit.disabled = true;
    if (attach) attach.disabled = true;
    if (picker) picker.disabled = true;
    showStatus(form, 'Sending attachment…');

    try {
      const upload = new FormData();
      upload.append('action', 'send_media');
      upload.append('conversationId', conversationId);
      upload.append('caption', caption);
      upload.append('media', file, file.name);
      const headers = { accept: 'application/json' };
      const csrf = document.querySelector('meta[name="csrf-token"]')?.content;
      if (csrf) headers['X-CSRF-Token'] = csrf;
      const response = await fetch('/api/whatsapp-media.php', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: upload
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        throw new Error(payload.error || 'The attachment could not be sent.');
      }
      const textarea = form.querySelector('#whatsapp-inbox-text');
      if (textarea) textarea.value = '';
      clearAttachment(form);
      if (typeof window.loadWhatsAppInbox === 'function') {
        await window.loadWhatsAppInbox(Number(conversationId), true);
      } else {
        document.querySelector('[data-inbox-refresh]')?.click();
      }
    } catch (error) {
      showStatus(form, error.message || 'The attachment could not be sent.', true);
    } finally {
      if (submit?.isConnected) submit.disabled = false;
      if (attach?.isConnected) attach.disabled = false;
      if (picker?.isConnected) picker.disabled = false;
    }
    return true;
  }

  document.addEventListener('click', (event) => {
    const attach = event.target.closest('[data-whatsapp-media-attach]');
    if (attach) {
      event.preventDefault();
      event.stopPropagation();
      const picker = attach.closest('form')?.querySelector('[data-whatsapp-media-input]');
      picker?.click();
      return;
    }
    const remove = event.target.closest('[data-whatsapp-media-remove]');
    if (remove) {
      event.preventDefault();
      event.stopPropagation();
      clearAttachment(remove.closest('form'));
    }
  }, true);

  document.addEventListener('change', (event) => {
    const picker = event.target.closest('[data-whatsapp-media-input]');
    if (!picker) return;
    const form = picker.closest('form');
    const file = picker.files?.[0];
    const summary = form?.querySelector('[data-whatsapp-media-selection]');
    if (!form || !summary) return;
    if (!file) {
      clearAttachment(form);
      return;
    }
    const extension = file.name.split('.').pop()?.toLowerCase() || '';
    const limit = sizeLimits[extension];
    if (!limit || file.size < 1 || file.size > limit * 1024 * 1024) {
      clearAttachment(form);
      showStatus(form, !limit
        ? 'This file type is not supported.'
        : `Choose a non-empty file no larger than ${limit} MB.`, true);
      return;
    }
    summary.replaceWith(attachmentMarkup(file.name, file.size));
    showStatus(form, '');
  });

  document.addEventListener('submit', (event) => {
    const form = event.target.closest('#whatsapp-inbox-reply');
    if (!form?.querySelector('[data-whatsapp-media-input]')?.files?.length) return;
    void submitAttachment(event, form);
  }, true);

  observer = new MutationObserver(scheduleEnhance);
  observer.observe(document.documentElement, { childList: true, subtree: true });
  scheduleEnhance();
})();
