(() => {
  const dataUrl = '/admin/emoji-data.json?v=18.0';
  const initializedPickers = new WeakSet();
  const pickerStates = new WeakMap();
  let emojiData = null;
  let emojiDataPromise = null;

  function stateFor(picker) {
    if (!pickerStates.has(picker)) {
      pickerStates.set(picker, { category: '', query: '', range: { start: 0, end: 0 } });
    }
    return pickerStates.get(picker);
  }

  function rememberCaret(picker) {
    const textarea = document.getElementById('whatsapp-inbox-text');
    if (textarea) {
      stateFor(picker).range = { start: textarea.selectionStart, end: textarea.selectionEnd };
    }
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function initializePicker(picker) {
    if (initializedPickers.has(picker)) return;
    initializedPickers.add(picker);

    const toolbar = createElement('div', 'inbox-emoji-picker-toolbar');
    const searchLabel = createElement('label', 'inbox-emoji-search');
    const search = createElement('input');
    search.type = 'search';
    search.placeholder = 'Search emojis';
    search.autocomplete = 'off';
    search.setAttribute('aria-label', 'Search emojis');
    search.dataset.inboxEmojiSearch = '';
    searchLabel.append(search);

    const close = createElement('button', 'inbox-emoji-close', '×');
    close.type = 'button';
    close.dataset.inboxEmojiClose = '';
    close.setAttribute('aria-label', 'Close emoji picker');
    toolbar.append(searchLabel, close);

    const categories = createElement('div', 'inbox-emoji-categories');
    categories.dataset.inboxEmojiCategories = '';
    categories.setAttribute('role', 'tablist');
    categories.setAttribute('aria-label', 'Emoji categories');

    const heading = createElement('h3', 'inbox-emoji-heading');
    heading.dataset.inboxEmojiHeading = '';
    const grid = createElement('div', 'inbox-emoji-grid');
    grid.dataset.inboxEmojiGrid = '';
    grid.setAttribute('role', 'group');
    const status = createElement('p', 'inbox-emoji-status', 'Loading emojis…');
    status.dataset.inboxEmojiStatus = '';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    picker.replaceChildren(toolbar, categories, heading, grid, status);
    picker.setAttribute('role', 'dialog');
    picker.setAttribute('aria-label', 'Emoji picker');
  }

  function renderResults(picker) {
    if (!emojiData) return;
    const state = stateFor(picker);
    const category = emojiData.categories.find((item) => item.slug === state.category)
      || emojiData.categories[0];
    state.category = category.slug;
    const query = state.query.trim().toLocaleLowerCase();
    const emojis = query
      ? emojiData.categories.flatMap((item) => item.emojis)
        .filter((item) => item.name.toLocaleLowerCase().includes(query)
          || item.subgroup.replace(/-/g, ' ').includes(query)
          || item.emoji === query)
      : category.emojis;
    const heading = picker.querySelector('[data-inbox-emoji-heading]');
    const grid = picker.querySelector('[data-inbox-emoji-grid]');
    const status = picker.querySelector('[data-inbox-emoji-status]');
    if (!heading || !grid || !status) return;

    heading.textContent = query ? 'Search results' : category.name;
    grid.setAttribute('aria-label', query ? 'Emoji search results' : category.name);
    const fragment = document.createDocumentFragment();
    if (emojis.length) {
      emojis.forEach((item, index) => {
        const button = createElement('button', '', item.emoji);
        button.type = 'button';
        button.dataset.inboxEmoji = item.emoji;
        button.setAttribute('aria-label', item.name);
        button.title = item.name;
        button.tabIndex = index === 0 ? 0 : -1;
        fragment.append(button);
      });
    } else {
      fragment.append(createElement('p', 'inbox-emoji-empty', 'No matching emojis.'));
    }
    grid.replaceChildren(fragment);
    status.textContent = query
      ? `${emojis.length} ${emojis.length === 1 ? 'match' : 'matches'}`
      : `${emojis.length} emojis`;
  }

  function renderCategories(picker) {
    if (!emojiData) return;
    const state = stateFor(picker);
    const tablist = picker.querySelector('[data-inbox-emoji-categories]');
    if (!tablist) return;

    const fragment = document.createDocumentFragment();
    emojiData.categories.forEach((category) => {
      const button = createElement('button');
      button.type = 'button';
      button.dataset.inboxEmojiCategory = category.slug;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-label', category.name);
      button.title = category.name;
      const icon = createElement('span', '', category.emojis[0].emoji);
      icon.setAttribute('aria-hidden', 'true');
      const label = createElement('span', '', category.name.split(/[ &]/)[0]);
      button.append(icon, label);
      fragment.append(button);
    });
    tablist.replaceChildren(fragment);
    tablist.querySelectorAll('[data-inbox-emoji-category]').forEach((button) => {
      const selected = button.dataset.inboxEmojiCategory === state.category;
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    });
    renderResults(picker);
  }

  async function loadData(picker) {
    const status = picker.querySelector('[data-inbox-emoji-status]');
    if (status) status.textContent = 'Loading emojis…';
    if (!emojiDataPromise) {
      emojiDataPromise = fetch(dataUrl)
        .then(async (response) => {
          if (!response.ok) throw new Error(`Emoji data request failed (${response.status}).`);
          const data = await response.json();
          const valid = Array.isArray(data?.categories)
            && data.categories.length === 9
            && data.categories.every((category) => typeof category.name === 'string'
              && typeof category.slug === 'string'
              && Array.isArray(category.emojis)
              && category.emojis.every((item) => typeof item.emoji === 'string'
                && typeof item.name === 'string' && typeof item.subgroup === 'string'));
          const count = valid ? data.categories.reduce((total, category) => total + category.emojis.length, 0) : 0;
          if (!valid || !data.unicodeVersion || count !== data.emojiCount || count < 3900) {
            throw new Error('The emoji data file is incomplete or has an unsupported format.');
          }
          return data;
        })
        .then((data) => {
          emojiData = data;
          return data;
        })
        .catch((error) => {
          emojiDataPromise = null;
          throw error;
        });
    }

    try {
      const data = await emojiDataPromise;
      if (!picker.isConnected) return;
      const state = stateFor(picker);
      if (!data.categories.some((category) => category.slug === state.category)) {
        state.category = data.categories[0].slug;
      }
      renderCategories(picker);
    } catch (error) {
      if (status && picker.isConnected) status.textContent = 'Could not load emojis. Close and reopen to retry.';
      console.error('Could not load the WhatsApp emoji picker.', error);
    }
  }

  function observePickers(root) {
    if (root instanceof Element && root.matches('[data-inbox-emoji-picker]')) initializePicker(root);
    if (root.querySelectorAll) {
      root.querySelectorAll('[data-inbox-emoji-picker]').forEach(initializePicker);
    }
  }

  function insertEmoji(button, event) {
    const picker = button.closest('[data-inbox-emoji-picker]');
    const textarea = document.getElementById('whatsapp-inbox-text');
    if (!picker || !textarea || textarea.disabled) return;

    event.preventDefault();
    event.stopImmediatePropagation();
    const state = stateFor(picker);
    const start = Math.min(state.range.start, textarea.value.length);
    const end = Math.min(Math.max(state.range.end, start), textarea.value.length);
    textarea.focus({ preventScroll: true });
    textarea.setRangeText(button.dataset.inboxEmoji, start, end, 'end');
    const caret = start + button.dataset.inboxEmoji.length;
    state.range = { start: caret, end: caret };
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }

  document.addEventListener('focusout', (event) => {
    if (event.target.id === 'whatsapp-inbox-text') {
      const picker = document.querySelector('[data-inbox-emoji-picker]');
      if (picker) rememberCaret(picker);
    }
  }, true);

  document.addEventListener('input', (event) => {
    const picker = event.target.closest('[data-inbox-emoji-picker]');
    if (event.target.matches('[data-inbox-emoji-search]') && picker) {
      stateFor(picker).query = event.target.value;
      renderResults(picker);
    } else if (event.target.id === 'whatsapp-inbox-text') {
      const activePicker = document.querySelector('[data-inbox-emoji-picker]');
      if (activePicker) rememberCaret(activePicker);
    }
  }, true);

  document.addEventListener('pointerdown', (event) => {
    if (!(event.target instanceof Element)) return;
    const picker = event.target.closest('[data-inbox-emoji-picker]')
      || document.querySelector('[data-inbox-emoji-picker]');
    if (picker && (event.target.closest('[data-inbox-emoji-toggle]') || event.target.closest('[data-inbox-emoji]'))) {
      rememberCaret(picker);
    }
    if (event.target.closest('[data-inbox-emoji]')) event.preventDefault();
  }, true);

  document.addEventListener('click', (event) => {
    if (!(event.target instanceof Element)) return;
    const target = event.target;
    const picker = target.closest('[data-inbox-emoji-picker]')
      || document.querySelector('[data-inbox-emoji-picker]');

    if (target.closest('[data-inbox-emoji-toggle]')) {
      if (picker && target.closest('[data-inbox-emoji-toggle]').getAttribute('aria-expanded') !== 'true') {
        void loadData(picker);
      }
      return;
    }

    const close = target.closest('[data-inbox-emoji-close]');
    if (close && picker) {
      event.preventDefault();
      event.stopImmediatePropagation();
      picker.hidden = true;
      document.querySelector('[data-inbox-emoji-toggle]')?.setAttribute('aria-expanded', 'false');
      document.querySelector('[data-inbox-emoji-toggle]')?.focus();
      return;
    }

    const categoryTab = target.closest('[data-inbox-emoji-category]');
    if (categoryTab && picker) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const state = stateFor(picker);
      state.category = categoryTab.dataset.inboxEmojiCategory;
      state.query = '';
      const search = picker.querySelector('[data-inbox-emoji-search]');
      if (search) search.value = '';
      renderCategories(picker);
      [...picker.querySelectorAll('[data-inbox-emoji-category]')]
        .find((button) => button.dataset.inboxEmojiCategory === state.category)
        ?.focus();
      return;
    }

    const emojiButton = target.closest('[data-inbox-emoji]');
    if (emojiButton) insertEmoji(emojiButton, event);
  }, true);

  document.addEventListener('keydown', (event) => {
    if (!(event.target instanceof Element)) return;
    const picker = event.target.closest('[data-inbox-emoji-picker]');
    if (!picker || picker.hidden) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      picker.hidden = true;
      document.querySelector('[data-inbox-emoji-toggle]')?.setAttribute('aria-expanded', 'false');
      document.querySelector('[data-inbox-emoji-toggle]')?.focus();
      return;
    }

    const categoryTab = event.target.closest('[data-inbox-emoji-category]');
    if (categoryTab && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const tabs = [...picker.querySelectorAll('[data-inbox-emoji-category]')];
      const index = tabs.indexOf(categoryTab);
      const direction = ['ArrowLeft', 'ArrowUp'].includes(event.key) ? -1 : 1;
      const next = tabs[(index + direction + tabs.length) % tabs.length];
      event.preventDefault();
      next.click();
      return;
    }

    const emojiButton = event.target.closest('[data-inbox-emoji]');
    if (emojiButton && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) {
      const emojis = [...picker.querySelectorAll('[data-inbox-emoji]')];
      const index = emojis.indexOf(emojiButton);
      const columns = 8;
      const nextIndex = event.key === 'Home' ? 0
        : event.key === 'End' ? emojis.length - 1
          : event.key === 'ArrowLeft' ? Math.max(0, index - 1)
            : event.key === 'ArrowRight' ? Math.min(emojis.length - 1, index + 1)
              : event.key === 'ArrowUp' ? Math.max(0, index - columns)
                : Math.min(emojis.length - 1, index + columns);
      if (emojis[nextIndex]) {
        event.preventDefault();
        emojis[nextIndex].focus();
      }
    }
  }, true);

  const observer = new MutationObserver((records) => {
    records.forEach((record) => record.addedNodes.forEach(observePickers));
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  observePickers(document);
})();
