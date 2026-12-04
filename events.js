import { supabase } from './supabase/client.js';
import { isMissingEventRegistrationSchema } from './registration-schema.js';

const isDetailPage = Boolean(document.querySelector('#event-detail'));
const statusElement = document.querySelector(isDetailPage ? '#event-detail-status' : '#event-data-status');
const eventGrid = document.querySelector('#event-card-grid');
const eventDetail = document.querySelector('#event-detail');
const eventUnavailable = document.querySelector('#event-detail-unavailable');
const params = new URLSearchParams(window.location.search);
const requestedSlug = params.get('slug');
const timeZone = 'Asia/Manila';
let currentUser = null;
let linkedAthlete = null;
let registeredEventIds = new Set();
let activeEvent = null;
let eventRegistrationAvailable = true;

const registrationSetupMessage = 'Event listings are available, but online registration is not set up in the database yet.';

const formatDate = value => {
  if (!value) return 'To be announced';
  const date = new Date(`${value}T00:00:00+08:00`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-PH', {
      timeZone,
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    }).format(date);
};

const formatDateTime = value => {
  if (!value) return 'Not announced';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not announced'
    : new Intl.DateTimeFormat('en-PH', {
      timeZone,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short'
    }).format(date);
};

const getRegistrationState = event => {
  if (!event.registration_opens_at || !event.registration_closes_at) return 'unavailable';
  const now = Date.now();
  const opensAt = new Date(event.registration_opens_at).getTime();
  const closesAt = new Date(event.registration_closes_at).getTime();
  if (now < opensAt) return 'not-open';
  if (now >= closesAt) return 'closed';
  return 'open';
};

const getEventUrl = event => {
  const url = new URL('event.html', document.baseURI);
  url.searchParams.set('slug', event.slug);
  return url.href;
};

const getRegistrationUrl = event => {
  const url = new URL('registration.html', document.baseURI);
  url.searchParams.set('event', event.slug);
  return url.href;
};

const showStatus = (message, kind = 'info') => {
  if (!statusElement) return;
  statusElement.textContent = message;
  statusElement.className = `event-data-status ${kind}`;
  statusElement.hidden = !message;
};

const showRegistrationMessage = (message, kind = 'info') => {
  const target = document.querySelector('#event-registration-status');
  if (!target) {
    showStatus(message, kind);
    return;
  }
  target.textContent = message;
  target.className = `event-registration-status ${kind}`;
};

const eventIsUpcoming = event => {
  const todayInManila = new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());
  return !event.start_date
    || event.start_date >= todayInManila
    || Boolean(event.end_date && event.end_date >= todayInManila);
};

const createEventCard = event => {
  const card = document.createElement('article');
  card.className = 'event-listing';
  card.dataset.title = event.name;
  card.dataset.location = event.location || '';
  card.dataset.type = event.category || 'Uncategorized';
  card.dataset.start = event.start_date || '';
  card.dataset.end = event.end_date || '';

  const imageLink = document.createElement('a');
  imageLink.className = 'event-card-image';
  imageLink.href = getEventUrl(event);
  const image = document.createElement('img');
  image.src = event.featured_image_path || '';
  image.alt = event.featured_image_path ? `${event.name} event banner` : '';
  image.loading = 'lazy';
  if (!event.featured_image_path) image.hidden = true;
  imageLink.append(image);

  if (event.start_date) {
    const date = new Date(`${event.start_date}T00:00:00+08:00`);
    const badge = document.createElement('span');
    badge.className = 'event-date-badge';
    const day = document.createElement('b');
    day.textContent = new Intl.DateTimeFormat('en-PH', { timeZone, day: '2-digit' }).format(date);
    const month = document.createElement('small');
    month.textContent = new Intl.DateTimeFormat('en-PH', { timeZone, month: 'short' }).format(date).toUpperCase();
    badge.append(day, month);
    imageLink.append(badge);
  }

  const content = document.createElement('div');
  content.className = 'event-card-content';
  const heading = document.createElement('h3');
  const titleLink = document.createElement('a');
  titleLink.href = getEventUrl(event);
  titleLink.textContent = event.name;
  heading.append(titleLink);

  const dateText = document.createElement('p');
  dateText.className = 'event-card-date';
  dateText.textContent = event.start_date
    ? `${formatDate(event.start_date)}${event.end_date && event.end_date !== event.start_date ? ` – ${formatDate(event.end_date)}` : ''}`
    : 'Date to be announced';
  const location = document.createElement('p');
  location.className = 'event-card-location';
  location.textContent = event.location || 'Location to be announced';
  content.append(heading, dateText, location);

  if (event.category) {
    const category = document.createElement('span');
    category.className = 'event-category';
    category.textContent = event.category;
    content.append(category);
  }

  const state = getRegistrationState(event);
  const registration = document.createElement('div');
  registration.className = 'event-card-registration';
  if (registeredEventIds.has(event.id)) {
    const registered = document.createElement('span');
    registered.className = 'event-registered-label';
    registered.textContent = 'Registered';
    registration.append(registered);
  } else {
    const button = document.createElement('button');
    button.className = 'event-register-button';
    button.type = 'button';
    button.dataset.eventRegister = event.id;
    button.textContent = !eventRegistrationAvailable
      ? 'Registration setup pending'
      : state === 'not-open'
      ? 'Registration not yet open'
      : state === 'closed'
        ? 'Registration closed'
        : state === 'unavailable'
          ? 'Registration dates pending'
          : 'Register';
    button.disabled = !eventRegistrationAvailable || state !== 'open' || Boolean(currentUser && !linkedAthlete);
    if (eventRegistrationAvailable && currentUser && !linkedAthlete && state === 'open') {
      button.textContent = 'Verify athlete profile';
    }
    registration.append(button);
  }
  content.append(registration);
  if (currentUser && !linkedAthlete && state === 'open') {
    const verifyLink = document.createElement('a');
    verifyLink.className = 'event-verification-link';
    verifyLink.href = 'dashboards/athlete.html#account';
    verifyLink.textContent = 'Open your dashboard to verify your athlete profile ↗';
    content.append(verifyLink);
  }
  card.append(imageLink, content);
  return card;
};

const renderEvents = events => {
  if (!eventGrid) return;
  const visibleEvents = events.filter(eventIsUpcoming);
  eventGrid.replaceChildren(...visibleEvents.map(createEventCard));
  const form = document.querySelector('#event-search-form');
  if (form) form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
};

const renderEventDetail = event => {
  activeEvent = event;
  eventDetail.hidden = false;
  eventUnavailable.hidden = true;
  document.title = `${event.name} | UPSA Events`;
  document.querySelector('#event-detail-name').textContent = event.name;
  document.querySelector('#event-detail-category').textContent = event.category || 'UPSA event';
  document.querySelector('#event-detail-location').textContent = event.location || 'Location to be announced';
  document.querySelector('#event-detail-description').textContent = event.description || 'Event details will be shared by UPSA.';

  const image = document.querySelector('#event-detail-image');
  if (event.featured_image_path) {
    image.src = event.featured_image_path;
    image.alt = `${event.name} banner`;
    image.hidden = false;
  } else {
    image.hidden = true;
  }
  const facts = document.querySelector('#event-detail-facts');
  facts.replaceChildren();
  [
    ['Competition dates', `${formatDate(event.start_date)}${event.end_date && event.end_date !== event.start_date ? ` – ${formatDate(event.end_date)}` : ''}`],
    ['Registration opens', formatDateTime(event.registration_opens_at)],
    ['Registration closes', formatDateTime(event.registration_closes_at)]
  ].forEach(([label, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    term.textContent = label;
    const detail = document.createElement('dd');
    detail.textContent = value;
    row.append(term, detail);
    facts.append(row);
  });

  const externalLink = document.querySelector('#event-detail-external');
  const externalUrl = (() => {
    try {
      const url = new URL(event.external_url);
      return url.protocol === 'https:' ? url.href : '';
    } catch {
      return '';
    }
  })();
  if (externalUrl) {
    externalLink.href = externalUrl;
    externalLink.hidden = false;
  } else {
    externalLink.hidden = true;
  }
  updateRegistrationButton();
};

const updateRegistrationButton = () => {
  if (!activeEvent || !isDetailPage) return;
  const button = document.querySelector('#event-detail-register');
  const verificationLink = document.querySelector('#event-verification-link');
  const state = getRegistrationState(activeEvent);
  verificationLink.hidden = !(currentUser && !linkedAthlete && state === 'open');
  if (!eventRegistrationAvailable) {
    button.textContent = 'Registration setup pending';
    button.disabled = true;
    showRegistrationMessage(registrationSetupMessage, 'error');
  } else if (registeredEventIds.has(activeEvent.id)) {
    button.textContent = 'Registered';
    button.disabled = true;
    showRegistrationMessage('Your registration for this event is confirmed.', 'success');
  } else if (state === 'not-open') {
    button.textContent = 'Registration not yet open';
    button.disabled = true;
    showRegistrationMessage(`Registration opens ${formatDateTime(activeEvent.registration_opens_at)}.`);
  } else if (state === 'closed') {
    button.textContent = 'Registration closed';
    button.disabled = true;
    showRegistrationMessage('The registration period for this event has ended.');
  } else if (state === 'unavailable') {
    button.textContent = 'Registration dates pending';
    button.disabled = true;
    showRegistrationMessage('UPSA has not announced the registration period for this event.');
  } else if (currentUser && !linkedAthlete) {
    button.textContent = 'Athlete verification required';
    button.disabled = true;
    showRegistrationMessage('Complete UPSA athlete profile verification before registering. Open your dashboard account section to request verification.', 'error');
  } else {
    button.textContent = 'Register';
    button.disabled = false;
    showRegistrationMessage('Registration is open.');
  }
};

const loadSignedInState = async () => {
  if (!supabase) return;
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Could not check your sign-in: ${sessionError.message}`);
  currentUser = sessionData.session?.user || null;
  linkedAthlete = null;
  registeredEventIds = new Set();
  if (!currentUser) return;

  const { data: link, error: linkError } = await supabase
    .from('member_athlete_profile_links')
    .select('source_athlete_id, athlete_profile_key')
    .eq('member_user_id', currentUser.id)
    .maybeSingle();
  if (linkError) throw new Error(`Could not check athlete verification: ${linkError.message}`);
  linkedAthlete = link;

  const { data: registrations, error: registrationsError } = await supabase
    .from('event_registrations')
    .select('event_id, status')
    .eq('member_user_id', currentUser.id)
    .eq('status', 'registered');
  if (registrationsError && isMissingEventRegistrationSchema(registrationsError)) {
    eventRegistrationAvailable = false;
    return;
  }
  if (registrationsError) throw new Error(`Could not load your event registrations: ${registrationsError.message}`);
  registeredEventIds = new Set(registrations.map(registration => registration.event_id));
};

document.querySelector('#event-card-grid')?.addEventListener('click', event => {
  const button = event.target.closest('[data-event-register]');
  if (!button) return;
  event.preventDefault();
  const selected = button.dataset.eventRegister;
  const eventRecord = window.upsaEvents?.find(item => item.id === selected);
  if (!eventRecord) return;
  window.location.assign(getRegistrationUrl(eventRecord));
});

document.querySelector('#event-detail-register')?.addEventListener('click', () => {
  if (activeEvent) window.location.assign(getRegistrationUrl(activeEvent));
});

const loadPublishedEvents = async () => {
  if (!supabase) {
    if (statusElement && !isDetailPage) {
      showStatus('Live event data is not configured. The existing published event listings are shown as a fallback.', 'error');
    }
    if (isDetailPage) {
      eventUnavailable.hidden = false;
      document.querySelector('#event-detail-unavailable-message').textContent =
        'Live event data is not configured. Please browse the events page or try again later.';
      statusElement.hidden = true;
    }
    return;
  }

  let { data, error } = await supabase
    .from('events')
    .select('id, name, slug, description, location, start_date, end_date, category, featured_image_path, external_url, publication_status, registration_opens_at, registration_closes_at')
    .eq('publication_status', 'published')
    .order('start_date', { ascending: true, nullsFirst: false });
  if (error && isMissingEventRegistrationSchema(error)) {
    eventRegistrationAvailable = false;
    const fallback = await supabase
      .from('events')
      .select('id, name, slug, description, location, start_date, end_date, category, featured_image_path, external_url, publication_status')
      .eq('publication_status', 'published')
      .order('start_date', { ascending: true, nullsFirst: false });
    data = fallback.data;
    error = fallback.error;
  }
  if (error) throw new Error(`Could not load published events: ${error.message}`);
  window.upsaEvents = data || [];

  if (isDetailPage) {
    const event = window.upsaEvents.find(item => item.slug === requestedSlug);
    if (!event) {
      eventUnavailable.hidden = false;
      statusElement.hidden = true;
      return;
    }
    renderEventDetail(event);
    if (eventRegistrationAvailable) statusElement.hidden = true;
    else showStatus(registrationSetupMessage);
    return;
  }

  renderEvents(window.upsaEvents);
  showStatus(eventRegistrationAvailable
    ? `${window.upsaEvents.length} published events loaded.`
    : registrationSetupMessage,
  eventRegistrationAvailable ? 'success' : 'info');
};

const initialize = async () => {
  try {
    await loadSignedInState();
    await loadPublishedEvents();
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), 'error');
    if (isDetailPage) {
      eventDetail.hidden = true;
      eventUnavailable.hidden = false;
      document.querySelector('#event-detail-unavailable-message').textContent =
        error instanceof Error ? error.message : String(error);
    }
  }
};

if (supabase) {
  supabase.auth.onAuthStateChange((_event, session) => {
    currentUser = session?.user || null;
    loadSignedInState()
      .then(() => loadPublishedEvents())
      .catch(error => showStatus(error instanceof Error ? error.message : String(error), 'error'));
  });
}

initialize();
