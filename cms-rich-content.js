const allowedTags = new Set([
  'A', 'B', 'BLOCKQUOTE', 'BR', 'EM', 'H2', 'H3', 'H4', 'HR', 'I', 'IMG',
  'LI', 'OL', 'P', 'STRONG', 'U', 'UL'
]);
const discardTags = new Set(['IFRAME', 'OBJECT', 'SCRIPT', 'STYLE', 'SVG', 'TEMPLATE']);

const safeUrl = (value, { images = false } = {}) => {
  if (!value) return null;
  let url;
  try {
    url = new URL(value, window.location.href);
  } catch {
    return null;
  }
  if (url.protocol === 'https:' || (!images && ['http:', 'mailto:'].includes(url.protocol))) {
    return url.href;
  }
  if (!images && value.startsWith('#')) return value;
  return null;
};

export const sanitizeRichContent = html => {
  const parser = new DOMParser();
  const source = parser.parseFromString(String(html || ''), 'text/html');
  const output = document.createDocumentFragment();

  const copyNode = (node, parent) => {
    if (node.nodeType === Node.TEXT_NODE) {
      parent.append(document.createTextNode(node.textContent || ''));
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const sourceElement = node;
    if (discardTags.has(sourceElement.tagName)) return;
    if (!allowedTags.has(sourceElement.tagName)) {
      sourceElement.childNodes.forEach(child => copyNode(child, parent));
      return;
    }

    const element = document.createElement(sourceElement.tagName.toLowerCase());
    if (sourceElement.tagName === 'A') {
      const href = safeUrl(sourceElement.getAttribute('href'));
      if (href) {
        element.setAttribute('href', href);
        const linkUrl = new URL(href, window.location.href);
        if (linkUrl.origin !== window.location.origin && ['http:', 'https:'].includes(linkUrl.protocol)) {
          element.setAttribute('target', '_blank');
          element.setAttribute('rel', 'noopener noreferrer');
        }
      }
    } else if (sourceElement.tagName === 'IMG') {
      const src = safeUrl(sourceElement.getAttribute('src'), { images: true });
      if (!src) return;
      element.setAttribute('src', src);
      element.setAttribute('alt', (sourceElement.getAttribute('alt') || '').slice(0, 300));
      element.setAttribute('loading', 'lazy');
      element.setAttribute('decoding', 'async');
    }
    sourceElement.childNodes.forEach(child => copyNode(child, element));
    parent.append(element);
  };

  source.body.childNodes.forEach(child => copyNode(child, output));
  const container = document.createElement('div');
  container.append(output);
  return container.innerHTML;
};
