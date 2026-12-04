import { supabase } from '../supabase/client.js';

const quickActions = [
  { label: 'Membership help', message: 'How do I become a UPSA member?' },
  { label: 'Official rankings', message: 'Show me the latest official rankings.' },
  { label: 'Upcoming events', message: 'What upcoming UPSA events are listed?' },
  { label: 'Find an athlete', message: 'Help me find an athlete in the rankings.' }
];

const cssLink = document.createElement('link');
cssLink.rel = 'stylesheet';
cssLink.href = new URL('./chat.css?v=20261205-1', import.meta.url).href;
cssLink.addEventListener('error', () => {
  console.error('Could not load the UPSA Assistant styles.');
}, { once: true });
document.head.append(cssLink);

if (!document.querySelector('.upsa-ai-assistant')) {
  const root = document.createElement('div');
  root.className = 'upsa-ai-assistant';

  const launcher = document.createElement('button');
  launcher.className = 'upsa-ai-launcher';
  launcher.type = 'button';
  launcher.setAttribute('aria-expanded', 'false');
  launcher.setAttribute('aria-controls', 'upsa-ai-panel');
  launcher.setAttribute('aria-label', 'Open UPSA Assistant');
  launcher.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="M5 5.75A2.75 2.75 0 0 1 7.75 3h8.5A2.75 2.75 0 0 1 19 5.75v6.5A2.75 2.75 0 0 1 16.25 15H11l-4.25 3v-3.1A2.75 2.75 0 0 1 5 12.25z"/><path d="M8 8h8M8 11h5"/></svg><span>Ask UPSA</span>';

  const panel = document.createElement('section');
  panel.className = 'upsa-ai-panel';
  panel.id = 'upsa-ai-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'false');
  panel.setAttribute('aria-labelledby', 'upsa-ai-title');
  panel.hidden = true;

  const header = document.createElement('header');
  header.className = 'upsa-ai-header';
  const heading = document.createElement('div');
  heading.className = 'upsa-ai-heading';
  const eyebrow = document.createElement('span');
  eyebrow.textContent = 'UPSA SUPPORT';
  const title = document.createElement('h2');
  title.id = 'upsa-ai-title';
  title.textContent = 'UPSA Assistant';
  heading.append(eyebrow, title);

  const closeButton = document.createElement('button');
  closeButton.className = 'upsa-ai-close';
  closeButton.type = 'button';
  closeButton.setAttribute('aria-label', 'Close UPSA Assistant');
  closeButton.textContent = '×';
  header.append(heading, closeButton);

  const messages = document.createElement('div');
  messages.className = 'upsa-ai-messages';
  messages.setAttribute('role', 'log');
  messages.setAttribute('aria-live', 'polite');
  messages.setAttribute('aria-relevant', 'additions');

  const welcome = document.createElement('div');
  welcome.className = 'upsa-ai-message upsa-ai-message-assistant';
  const welcomeText = document.createElement('p');
  welcomeText.textContent = 'Hi! I can help you explore UPSA rankings, athletes, events, news, and membership information.';
  welcome.append(welcomeText);
  messages.append(welcome);

  const actions = document.createElement('div');
  actions.className = 'upsa-ai-actions';
  actions.setAttribute('aria-label', 'Suggested questions');
  for (const action of quickActions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = action.label;
    button.addEventListener('click', () => sendMessage(action.message));
    actions.append(button);
  }

  const form = document.createElement('form');
  form.className = 'upsa-ai-form';
  const inputLabel = document.createElement('label');
  inputLabel.className = 'upsa-ai-visually-hidden';
  inputLabel.htmlFor = 'upsa-ai-input';
  inputLabel.textContent = 'Ask a question about UPSA';
  const input = document.createElement('textarea');
  input.id = 'upsa-ai-input';
  input.name = 'message';
  input.rows = 1;
  input.maxLength = 1200;
  input.placeholder = 'Ask about UPSA...';
  input.required = true;
  const sendButton = document.createElement('button');
  sendButton.className = 'upsa-ai-send';
  sendButton.type = 'submit';
  sendButton.setAttribute('aria-label', 'Send message');
  sendButton.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m4 11 15-7-5 16-3.5-6.5z"/><path d="m10.5 13.5 4-4"/></svg>';
  form.append(inputLabel, input, sendButton);

  const disclaimer = document.createElement('p');
  disclaimer.className = 'upsa-ai-disclaimer';
  disclaimer.textContent = 'Messages are sent to OpenAI for processing; UPSA does not save this chat. AI answers can be mistaken. Never share passwords or payment credentials.';

  panel.append(header, messages, actions, form, disclaimer);
  root.append(launcher, panel);
  document.body.append(root);

  const conversation = [];
  let busy = false;

  const togglePanel = open => {
    panel.hidden = !open;
    launcher.setAttribute('aria-expanded', String(open));
    if (open) input.focus();
    else launcher.focus();
  };

  const isSafeHref = href => {
    if (typeof href !== 'string') return null;
    try {
      const url = new URL(href, window.location.origin);
      if (url.origin === window.location.origin && (url.protocol === 'https:' || url.protocol === 'http:')) {
        return url.href;
      }
      if (url.href === 'mailto:hello@upsa.ph' || url.href === 'tel:+639182770818') return url.href;
    } catch (error) {
      console.error('The assistant returned an invalid link.', error);
    }
    return null;
  };

  const appendLinks = (container, entries, className) => {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const list = document.createElement('div');
    list.className = className;
    for (const entry of entries) {
      if (!entry || typeof entry.title !== 'string') continue;
      const safeHref = isSafeHref(entry.href);
      if (!safeHref) continue;
      const link = document.createElement('a');
      link.href = safeHref;
      link.textContent = entry.title;
      if (/^https?:/.test(safeHref) && new URL(safeHref).origin !== window.location.origin) {
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
      }
      if (entry.detail && typeof entry.detail === 'string') {
        const detail = document.createElement('span');
        detail.textContent = entry.detail;
        link.append(detail);
      }
      if (entry.imageUrl && typeof entry.imageUrl === 'string') {
        const imageUrl = isSafeHref(entry.imageUrl);
        if (imageUrl && /^https:/.test(imageUrl)) {
          const image = document.createElement('img');
          image.src = imageUrl;
          image.alt = '';
          image.loading = 'lazy';
          image.referrerPolicy = 'no-referrer';
          link.prepend(image);
        }
      }
      list.append(link);
    }
    if (list.childElementCount) container.append(list);
  };

  const appendMessage = (role, text, extras = {}) => {
    const message = document.createElement('article');
    message.className = `upsa-ai-message upsa-ai-message-${role}`;
    const paragraph = document.createElement('p');
    paragraph.textContent = text;
    message.append(paragraph);
    if (role === 'assistant') {
      appendLinks(message, extras.cards, 'upsa-ai-cards');
      appendLinks(message, extras.sources, 'upsa-ai-sources');
    }
    messages.append(message);
    messages.scrollTop = messages.scrollHeight;
  };

  const showTyping = () => {
    const typing = document.createElement('div');
    typing.className = 'upsa-ai-typing';
    typing.setAttribute('aria-label', 'UPSA Assistant is responding');
    typing.innerHTML = '<span></span><span></span><span></span>';
    messages.append(typing);
    messages.scrollTop = messages.scrollHeight;
    return typing;
  };

  const getEndpoint = () => {
    const config = window.UPSA_SUPABASE_CONFIG;
    if (!config?.url || !config?.anonKey) throw new Error('UPSA Assistant is not connected yet. Please use the official UPSA pages for now.');
    return {
      url: new URL('/functions/v1/upsa-ai-chat', config.url).href,
      anonKey: config.anonKey
    };
  };

  async function sendMessage(rawMessage) {
    if (busy) return;
    const message = String(rawMessage || input.value).trim();
    if (!message) return;
    busy = true;
    input.value = '';
    input.style.height = '';
    actions.hidden = true;
    appendMessage('user', message);
    conversation.push({ role: 'user', content: message });
    const typing = showTyping();
    sendButton.disabled = true;
    input.disabled = true;

    try {
      const endpoint = getEndpoint();
      let accessToken = '';
      if (supabase) {
        const { data, error } = await supabase.auth.getSession();
        if (error) throw new Error('Your sign-in could not be verified. Please sign in again, then retry.');
        accessToken = data.session?.access_token || '';
      }
      const response = await fetch(endpoint.url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: endpoint.anonKey,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {})
        },
        signal: AbortSignal.timeout(30000),
        body: JSON.stringify({
          message,
          history: conversation.slice(0, -1).slice(-8),
          pagePath: window.location.pathname
        })
      });
      let result;
      try {
        result = await response.json();
      } catch {
        throw new Error('The assistant service returned an unreadable response. Please try again.');
      }
      if (!response.ok) {
        throw new Error(typeof result.error === 'string'
          ? result.error
          : 'The assistant could not complete that request. Please try again.');
      }
      if (typeof result.answer !== 'string' || !result.answer.trim()) {
        throw new Error('The assistant returned no answer. Please try again.');
      }
      conversation.push({ role: 'assistant', content: result.answer });
      if (conversation.length > 12) conversation.splice(0, conversation.length - 12);
      appendMessage('assistant', result.answer, {
        cards: result.cards,
        sources: result.sources
      });
    } catch (error) {
      const errorText = error instanceof Error
        ? error.message
        : 'The assistant could not complete that request. Please try again.';
      appendMessage('assistant', errorText, {
        sources: [{ title: 'Visit the UPSA website', href: '/' }]
      });
    } finally {
      typing.remove();
      busy = false;
      sendButton.disabled = false;
      input.disabled = false;
      if (panel.hidden) launcher.focus();
      else input.focus();
    }
  }

  launcher.addEventListener('click', () => togglePanel(panel.hidden));
  closeButton.addEventListener('click', () => togglePanel(false));
  form.addEventListener('submit', event => {
    event.preventDefault();
    sendMessage();
  });
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      form.requestSubmit();
    }
  });
  input.addEventListener('input', () => {
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 120)}px`;
  });
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !panel.hidden) togglePanel(false);
  });
}
