import { supabase } from './supabase/client.js';
import { sanitizeRichContent } from './cms-rich-content.js?v=cms-rich-content-20261205-1';

const logCmsError = (action, error) => {
  console.error(`Could not ${action} CMS content.`, error);
};

const getSafeImageUrl = value => {
  if (!value) return null;
  try {
    const url = new URL(value, window.location.href);
    return url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
};

const loadPageEditorialContent = async () => {
  const main = document.querySelector('main');
  if (!supabase || !main) return;
  const pagePath = window.location.pathname;
  const { data, error } = await supabase
    .from('site_page_content')
    .select('content_html')
    .eq('page_path', pagePath)
    .maybeSingle();
  if (error) {
    logCmsError('load page', error);
    return;
  }
  if (!data?.content_html?.trim() || document.querySelector('#site-page-editorial')) return;

  const section = document.createElement('section');
  section.id = 'site-page-editorial';
  section.className = 'site-page-editorial';
  section.setAttribute('aria-label', 'UPSA page content');
  section.innerHTML = sanitizeRichContent(data.content_html);
  main.append(section);
};

const createArticleCard = article => {
  const card = document.createElement('article');
  card.className = 'news-post-card cms-news-post-card';
  card.dataset.cmsSearch = `${article.title} ${article.summary || ''} ${article.category || ''} ${article.author_name || 'UPSA'}`.toLowerCase();
  card.dataset.cmsCategories = (article.category || '')
    .split('·')
    .map(category => category.trim())
    .filter(Boolean)
    .join('|');
  const href = new URL(`news.html?story=${encodeURIComponent(article.slug)}`, window.location.href);
  const imageUrl = getSafeImageUrl(article.featured_image_path);
  if (imageUrl) {
    const imageLink = document.createElement('a');
    imageLink.className = 'news-post-image-link';
    imageLink.href = href.href;
    imageLink.setAttribute('aria-label', `Open ${article.title}`);
    const image = document.createElement('img');
    image.className = 'news-post-image';
    image.src = imageUrl;
    image.alt = article.title;
    image.loading = 'lazy';
    image.decoding = 'async';
    imageLink.append(image);
    card.append(imageLink);
  }

  const content = document.createElement('div');
  content.className = 'news-post-content';
  const category = document.createElement('span');
  category.className = 'news-post-category';
  category.textContent = article.category || 'UPSA News';
  const heading = document.createElement('h3');
  const title = document.createElement('a');
  title.href = href.href;
  title.textContent = article.title;
  heading.append(title);
  const summary = document.createElement('p');
  summary.textContent = article.summary || '';
  const meta = document.createElement('div');
  meta.className = 'news-post-meta';
  const date = document.createElement('time');
  date.dateTime = article.published_at || '';
  date.textContent = article.published_at
    ? new Date(article.published_at).toLocaleDateString('en-PH', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })
    : '';
  const author = document.createElement('span');
  author.textContent = `By ${article.author_name || 'UPSA'}`;
  meta.append(date, author);
  const readMore = document.createElement('a');
  readMore.className = 'news-post-read';
  readMore.href = href.href;
  readMore.textContent = 'Read more';
  content.append(category, heading, summary, meta, readMore);
  card.append(content);
  return card;
};

const renderArticleStory = article => {
  const story = document.querySelector('#news-story');
  if (!story) return;
  document.body.classList.add('news-story-body');
  document.querySelector('.news-hero')?.setAttribute('hidden', '');
  const listing = document.querySelector('#news-listing');
  if (listing) listing.hidden = true;
  story.hidden = false;
  document.querySelector('#story-category').textContent = article.category || 'UPSA News';
  document.querySelector('#story-title').textContent = article.title;
  document.querySelector('#story-summary').textContent = article.summary || '';
  document.title = `${article.title} | UPSA`;

  const meta = document.querySelector('#story-meta');
  meta.replaceChildren();
  const date = document.createElement('time');
  date.dateTime = article.published_at || '';
  date.textContent = article.published_at
    ? new Date(article.published_at).toLocaleDateString('en-PH', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    })
    : '';
  const author = document.createElement('span');
  author.textContent = `By ${article.author_name || 'UPSA'}`;
  meta.append(date, author);

  story.querySelectorAll('.cms-article-body').forEach(element => element.remove());
  const body = document.createElement('div');
  body.className = 'news-story-article cms-article-body';
  body.innerHTML = sanitizeRichContent(article.content || '');
  meta.after(body);

  const originalNote = document.querySelector('.news-original-note');
  if (originalNote) originalNote.hidden = true;
  const source = document.querySelector('#story-source');
  const sourceUrl = getSafeImageUrl(article.external_source_url);
  if (source && sourceUrl) {
    source.href = sourceUrl;
    source.hidden = false;
  } else if (source) {
    source.hidden = true;
  }

  const cover = document.querySelector('.news-story-cover');
  const imageUrl = getSafeImageUrl(article.featured_image_path);
  if (cover) {
    cover.querySelectorAll('.cms-article-cover').forEach(image => image.remove());
    if (imageUrl) {
      const image = document.createElement('img');
      image.className = 'cms-article-cover';
      image.src = imageUrl;
      image.alt = article.title;
      image.fetchPriority = 'high';
      cover.prepend(image);
    }
  }
  const back = document.querySelector('#story-back');
  const more = document.querySelector('#story-more');
  if (back) back.href = new URL('news.html', window.location.href).href;
  if (more) more.href = new URL('news.html', window.location.href).href;
};

const loadPublishedArticles = async () => {
  const grid = document.querySelector('#news-grid');
  const storySlug = new URLSearchParams(window.location.search).get('story');
  if (!supabase || (!grid && !storySlug)) return;
  const { data, error } = await supabase
    .from('news_articles')
    .select('title, slug, summary, content, featured_image_path, category, author_name, published_at, external_source_url')
    .eq('publication_status', 'published')
    .order('published_at', { ascending: false })
    .limit(200);
  if (error) {
    logCmsError('load published articles', error);
    return;
  }
  const articles = data || [];
  const story = articles.find(article => article.slug === storySlug);
  if (story) renderArticleStory(story);

  const page = document.body.dataset.newsPage || new URLSearchParams(window.location.search).get('page') || '1';
  if (grid && page === '1') {
    const cmsCards = articles.map(createArticleCard);
    const renderCmsCards = () => {
      const searchTerm = document.querySelector('#news-search')?.value.trim().toLowerCase() || '';
      const categoryButton = [...(document.querySelector('#news-categories')?.querySelectorAll('button') || [])]
        .find(button => button.getAttribute('aria-pressed') === 'true');
      const selectedCategory = categoryButton?.textContent.trim();
      cmsCards.forEach(card => {
        const categories = card.dataset.cmsCategories.split('|').filter(Boolean);
        card.hidden = !card.dataset.cmsSearch.includes(searchTerm)
          || (selectedCategory && selectedCategory !== 'All stories' && !categories.includes(selectedCategory));
      });
      grid.append(...cmsCards);
      const visibleCount = grid.querySelectorAll('.news-post-card:not([hidden])').length;
      const resultCount = document.querySelector('#news-result-count');
      if (resultCount) resultCount.textContent = `${visibleCount} ${visibleCount === 1 ? 'story' : 'stories'}`;
      const noResults = document.querySelector('#news-no-results');
      if (noResults) noResults.hidden = visibleCount > 0;
    };
    document.querySelector('#news-search')?.addEventListener('input', renderCmsCards);
    document.querySelector('#news-categories')?.addEventListener('click', renderCmsCards);
    renderCmsCards();
  }
};

const initializeCmsContent = async () => {
  await Promise.all([loadPageEditorialContent(), loadPublishedArticles()]);
};

initializeCmsContent().catch(error => logCmsError('initialize', error));
