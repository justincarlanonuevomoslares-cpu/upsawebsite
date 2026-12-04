import { supabase } from './supabase/client.js';
import { countries, getCountryFlag, getCountryName } from './countries.js';
import {
  getDashboardRankingRows,
  getDashboardRankingSeasons,
  loadDashboardContent
} from './dashboard-data.js';
import { isMissingEventRegistrationSchema } from './registration-schema.js';

const siteRoot = new URL('./', import.meta.url);
const notice = document.querySelector('#account-notice');
const setupPanel = document.querySelector('#backend-setup');
const authPanel = document.querySelector('#auth-panel');
const membershipArea = document.querySelector('#membership-area');
const membershipAvailabilityNotice = document.querySelector('#membership-availability-notice');
const membershipBannerLink = document.querySelector('#membership-banner-link');
const membershipGuestActions = document.querySelector('#membership-guest-actions');
const membershipMemberActions = document.querySelector('#membership-member-actions');
const editor = document.querySelector('#profile-editor');
const loadErrorPanel = document.querySelector('#profile-load-error');
const profileForm = document.querySelector('#profile-form');
const adminDashboardLink = document.querySelector('#admin-dashboard-link');
const reelForm = document.querySelector('#reel-form');
const athleteClaimForm = document.querySelector('#athlete-claim-form');
const athleteLinkStatus = document.querySelector('#athlete-link-status');
const athleteIdentityChoice = document.querySelector('#athlete-identity-choice');
const newAthleteOption = document.querySelector('#new-athlete-option');
const createNewAthleteButton = document.querySelector('#create-new-athlete-id');
const reelList = document.querySelector('#reel-list');
const reelEmpty = document.querySelector('#reel-empty');
const nationalitySelect = profileForm.elements.nationality;
const nationalityFlagPreview = document.querySelector('#nationality-flag-preview');
const imageBucket = 'member-profile-images';
const maxImageSize = 5 * 1024 * 1024;
const imageExtensions = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp'
};
const photoControls = {
  profile: {
    file: profileForm.elements.profile_photo_file,
    preview: document.querySelector('#profile-photo-preview'),
    status: document.querySelector('#profile-photo-status'),
    remove: profileForm.elements.remove_profile_photo
  },
  cover: {
    file: profileForm.elements.cover_photo_file,
    preview: document.querySelector('#cover-photo-preview'),
    status: document.querySelector('#cover-photo-status'),
    remove: profileForm.elements.remove_cover_photo
  }
};
const previewObjectUrls = new Map();
let currentUser = null;
let linkedAthleteProfile = null;
let currentProfile = null;
let dashboardEvents = [];
let attendingEvents = [];
let registeredEventIds = new Set();
let registrationSetupAvailable = true;
let verifiedHomebreaks = new Map();

const dashboardNavItems = [...document.querySelectorAll('[data-dashboard-view]')];
const dashboardPanels = [...document.querySelectorAll('[data-dashboard-panel]')];
const accountNavItem = dashboardNavItems.find(item => item.dataset.dashboardView === 'account');
const dashboardAccountSubnav = document.querySelector('#dashboard-account-subnav');
const dashboardAccountTabItems = [...document.querySelectorAll('[data-dashboard-account-tab]')];
const accountTabButtons = [...document.querySelectorAll('[data-account-tab]')];
const accountTabPanels = [...document.querySelectorAll('[data-account-panel]')];
const notificationPreferencesForm = document.querySelector('#notification-preferences-form');
const passwordUpdateForm = document.querySelector('#password-update-form');
const searchToggle = document.querySelector('#dashboard-search-toggle');
const searchPopover = document.querySelector('#dashboard-search-popover');
const searchForm = document.querySelector('#dashboard-search-popover');
const searchInput = document.querySelector('#dashboard-search-input');
const searchStatus = document.querySelector('#dashboard-search-status');
const notificationsToggle = document.querySelector('#dashboard-notifications-toggle');
const notificationsPopover = document.querySelector('#dashboard-notifications-popover');
const avatarToggle = document.querySelector('#dashboard-avatar');
const accountPopover = document.querySelector('#dashboard-account-popover');
const dashboardPopovers = [searchPopover, notificationsPopover, accountPopover];

const closeDashboardPopovers = () => {
  dashboardPopovers.forEach(popover => {
    popover.hidden = true;
  });
  [searchToggle, notificationsToggle, avatarToggle].forEach(toggle => {
    toggle.setAttribute('aria-expanded', 'false');
  });
};

const toggleDashboardPopover = (toggle, popover) => {
  const shouldOpen = popover.hidden;
  closeDashboardPopovers();
  if (!shouldOpen) return;
  popover.hidden = false;
  toggle.setAttribute('aria-expanded', 'true');
  if (popover === searchPopover) searchInput.focus();
  if (popover === notificationsPopover) loadNotifications();
};

const redirectToSignIn = () => {
  window.location.href = new URL('membership/signin.html', siteRoot).href;
};

const filterDashboardResults = query => {
  const normalizedQuery = query.toLowerCase();
  const eventCards = [...document.querySelectorAll('.dashboard-event-card')];
  const rankingRows = [...document.querySelectorAll('.dashboard-ranking-table tbody tr')];
  const eventMatches = eventCards.filter(card => card.textContent.toLowerCase().includes(normalizedQuery));
  const rankingMatches = rankingRows.filter(row => row.textContent.toLowerCase().includes(normalizedQuery));
  const uniqueEventMatches = new Set(eventMatches.map(card =>
    card.querySelector('h3')?.textContent.trim() || card.textContent.trim()
  ));
  const uniqueRankingMatches = new Set(rankingMatches.map(row => row.textContent.trim()));

  eventCards.forEach(card => {
    card.hidden = !eventMatches.includes(card);
  });
  rankingRows.forEach(row => {
    row.hidden = !rankingMatches.includes(row);
  });

  if (!normalizedQuery) {
    eventCards.forEach(card => {
      card.hidden = false;
    });
    rankingRows.forEach(row => {
      row.hidden = false;
    });
    setDashboardView('dashboard');
    searchStatus.textContent = 'Enter a name, event, or ranking to search.';
    return;
  }

  const resultCount = uniqueEventMatches.size + uniqueRankingMatches.size;
  setDashboardView(uniqueEventMatches.size && uniqueRankingMatches.size
    ? 'dashboard'
    : uniqueEventMatches.size
      ? 'events'
      : 'rankings');
  searchStatus.textContent = resultCount
    ? `${resultCount} matching ${uniqueEventMatches.size && uniqueRankingMatches.size ? 'events and ranking entries' : uniqueEventMatches.size ? 'events' : 'ranking entries'}.`
    : `No events or ranking entries matched “${query}”.`;
};

searchToggle.addEventListener('click', () => {
  if (!currentUser) {
    redirectToSignIn();
    return;
  }
  toggleDashboardPopover(searchToggle, searchPopover);
});

searchForm.addEventListener('submit', event => {
  event.preventDefault();
  filterDashboardResults(searchInput.value.trim());
});

notificationsToggle.addEventListener('click', () => {
  if (!currentUser) {
    redirectToSignIn();
    return;
  }
  toggleDashboardPopover(notificationsToggle, notificationsPopover);
});

avatarToggle.addEventListener('click', () => {
  if (!currentUser) {
    redirectToSignIn();
    return;
  }
  toggleDashboardPopover(avatarToggle, accountPopover);
});

document.querySelector('#dashboard-open-account').addEventListener('click', () => {
  closeDashboardPopovers();
  setDashboardView('account');
  document.querySelector('#profile-username').focus();
});

document.querySelector('#dashboard-signout').addEventListener('click', async () => {
  closeDashboardPopovers();
  await signOutToHome();
});

document.addEventListener('click', event => {
  if (!event.target.closest('.athlete-dashboard-actions')) closeDashboardPopovers();
});

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && dashboardPopovers.some(popover => !popover.hidden)) {
    closeDashboardPopovers();
  }
});

const setDashboardView = view => {
  dashboardNavItems.forEach(item => {
    item.classList.toggle('active', item.dataset.dashboardView === view);
  });
  dashboardPanels.forEach(panel => {
    panel.classList.toggle('active', panel.dataset.dashboardPanel === view);
  });
  const accountViewActive = view === 'account';
  dashboardAccountSubnav.hidden = !accountViewActive;
  accountNavItem.setAttribute('aria-expanded', String(accountViewActive));
};

const setAccountTab = tab => {
  accountTabButtons.forEach(button => {
    const active = button.dataset.accountTab === tab;
    button.classList.toggle('active', active);
    button.setAttribute('aria-selected', String(active));
    button.tabIndex = active ? 0 : -1;
  });
  accountTabPanels.forEach(panel => {
    const active = panel.dataset.accountPanel === tab;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  });
  dashboardAccountTabItems.forEach(item => {
    item.classList.toggle('active', item.dataset.dashboardAccountTab === tab);
  });
};

accountTabButtons.forEach((button, index) => {
  button.addEventListener('click', () => setAccountTab(button.dataset.accountTab));
  button.addEventListener('keydown', event => {
    const keyDirection = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!keyDirection) return;
    event.preventDefault();
    const nextIndex = (index + keyDirection + accountTabButtons.length) % accountTabButtons.length;
    accountTabButtons[nextIndex].focus();
    setAccountTab(accountTabButtons[nextIndex].dataset.accountTab);
  });
});

dashboardNavItems.forEach(item => {
  item.addEventListener('click', () => {
    setDashboardView(item.dataset.dashboardView);
    if (item.dataset.dashboardView === 'account') setAccountTab('account');
  });
});

dashboardAccountTabItems.forEach(item => {
  item.addEventListener('click', () => {
    setDashboardView('account');
    setAccountTab(item.dataset.dashboardAccountTab);
  });
});

document.querySelectorAll('[data-open-dashboard-view]').forEach(link => {
  link.addEventListener('click', event => {
    event.preventDefault();
    setDashboardView(link.dataset.openDashboardView);
  });
});

countries.forEach(({ code, name }) => {
  const option = document.createElement('option');
  option.value = code;
  option.textContent = `${getCountryFlag(code)} ${name}`;
  nationalitySelect.append(option);
});

const updateNationalityFlagPreview = code => {
  const name = getCountryName(code);
  nationalityFlagPreview.textContent = name
    ? `${getCountryFlag(code)} ${name}`
    : 'Choose a country to preview its flag.';
};

const setPhotoPreview = (kind, url, objectUrl = false) => {
  const control = photoControls[kind];
  const previousObjectUrl = previewObjectUrls.get(kind);
  if (previousObjectUrl) URL.revokeObjectURL(previousObjectUrl);
  previewObjectUrls.delete(kind);

  if (!url) {
    control.preview.removeAttribute('src');
    control.preview.hidden = true;
    return;
  }

  control.preview.src = url;
  control.preview.alt = `${kind === 'profile' ? 'Profile' : 'Cover'} photo preview`;
  control.preview.hidden = false;
  if (objectUrl) previewObjectUrls.set(kind, url);
};

nationalitySelect.addEventListener('change', () => {
  updateNationalityFlagPreview(nationalitySelect.value);
});

Object.entries(photoControls).forEach(([kind, control]) => {
  control.file.addEventListener('change', () => {
    const file = control.file.files[0];
    if (!file) return;
    control.remove.checked = false;
    control.status.textContent = file.name;
    setPhotoPreview(kind, URL.createObjectURL(file), true);
  });

  control.remove.addEventListener('change', () => {
    if (control.remove.checked) {
      control.file.value = '';
      setPhotoPreview(kind, '');
      control.status.textContent = 'This photo will be removed when you save.';
      return;
    }

    const urlField = kind === 'profile' ? 'profile_photo_url' : 'cover_photo_url';
    setPhotoPreview(kind, currentProfile?.[urlField] || '');
    control.status.textContent = currentProfile?.[urlField]
      ? 'Current photo. Choose a file to replace it.'
      : 'JPG, PNG, or WebP; maximum 5 MB.';
  });

  control.preview.addEventListener('error', () => {
    control.preview.hidden = true;
    control.status.textContent = 'The image preview could not be loaded.';
  });
});

const setMembershipAccess = hasAccountSession => {
  if (membershipArea) membershipArea.hidden = !hasAccountSession;
  if (membershipAvailabilityNotice) membershipAvailabilityNotice.hidden = false;
  if (membershipBannerLink) {
    membershipBannerLink.href = hasAccountSession ? '#membership-plans' : 'signup.html';
    membershipBannerLink.textContent = hasAccountSession ? 'Explore membership ↘' : 'Join UPSA ↗';
  }
  if (membershipGuestActions) membershipGuestActions.hidden = hasAccountSession;
  if (membershipMemberActions) membershipMemberActions.hidden = !hasAccountSession;
  if (hasAccountSession) {
    window.dispatchEvent(new Event('upsa:membership-access-granted'));
  }
};

const showNotice = (message, kind = 'info') => {
  notice.textContent = message;
  notice.className = `member-account-notice ${kind}`;
  notice.hidden = false;
};

const signOutToHome = async () => {
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    window.location.replace(new URL('index.html', siteRoot).href);
  } catch (error) {
    showNotice(`Could not sign out: ${error instanceof Error ? error.message : String(error)}`, 'error');
  }
};

const createDashboardEmptyState = message => {
  const empty = document.createElement('p');
  empty.className = 'dashboard-data-empty';
  empty.textContent = message;
  return empty;
};

const safeExternalUrl = value => {
  if (!value) return '';
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : '';
  } catch {
    return '';
  }
};

const formatDashboardDate = value => {
  if (!value) return 'Date to be announced';
  const date = new Date(`${value}T00:00:00+08:00`);
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString('en-PH', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    });
};

const formatDashboardDateTime = value => {
  if (!value) return 'Not announced';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not announced'
    : date.toLocaleString('en-PH', {
      timeZone: 'Asia/Manila',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit'
    });
};

const eventRegistrationState = event => {
  if (!event.registration_opens_at || !event.registration_closes_at) return 'unavailable';
  const now = Date.now();
  if (now < new Date(event.registration_opens_at).getTime()) return 'not-open';
  if (now >= new Date(event.registration_closes_at).getTime()) return 'closed';
  return 'open';
};

const eventDetailsHref = event => {
  const url = new URL('event.html', siteRoot);
  url.searchParams.set('slug', event.slug);
  return url.href;
};

const renderDashboardEvent = (event, attending = false) => {
  const card = document.createElement('article');
  card.className = 'dashboard-event-card';
  const image = document.createElement('div');
  image.className = 'dashboard-event-image';
  const imageUrl = safeExternalUrl(event.featured_image_path);
  if (imageUrl) {
    const photo = document.createElement('img');
    photo.src = imageUrl;
    photo.alt = '';
    photo.loading = 'lazy';
    image.append(photo);
  }
  const title = document.createElement('strong');
  title.textContent = event.name;
  image.append(title);
  const imageLink = document.createElement('a');
  imageLink.className = 'dashboard-event-image-link';
  imageLink.href = eventDetailsHref(event);
  imageLink.setAttribute('aria-label', `View ${event.name} details`);
  imageLink.append(image);

  const body = document.createElement('div');
  body.className = 'dashboard-event-card-body';
  const heading = document.createElement('h3');
  const titleLink = document.createElement('a');
  titleLink.href = eventDetailsHref(event);
  titleLink.textContent = event.name;
  heading.append(titleLink);
  const description = document.createElement('p');
  description.textContent = event.description || event.category || 'UPSA event';
  const details = document.createElement('dl');
  [
    ['Date', `${formatDashboardDate(event.start_date)}${event.end_date && event.end_date !== event.start_date ? ` – ${formatDashboardDate(event.end_date)}` : ''}`],
    ['Location', event.location || 'To be announced']
  ].forEach(([label, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    term.textContent = `${label}:`;
    const detail = document.createElement('dd');
    detail.textContent = value;
    row.append(term, detail);
    details.append(row);
  });
  if (!attending) {
    [
      ['Registration opens', formatDashboardDateTime(event.registration_opens_at)],
      ['Registration closes', formatDashboardDateTime(event.registration_closes_at)]
    ].forEach(([label, value]) => {
      const row = document.createElement('div');
      const term = document.createElement('dt');
      term.textContent = `${label}:`;
      const detail = document.createElement('dd');
      detail.textContent = value;
      row.append(term, detail);
      details.append(row);
    });
  }
  body.append(heading, description, details);

  if (attending) {
    const registered = document.createElement('span');
    registered.className = 'event-registered-label';
    registered.textContent = 'Registered';
    body.append(registered);
  } else {
    const registration = document.createElement('div');
    registration.className = 'dashboard-event-registration';
    const state = eventRegistrationState(event);
    const button = document.createElement('button');
    button.className = 'dashboard-event-register';
    button.type = 'button';
    button.textContent = state === 'not-open'
      ? 'Registration not yet open'
      : state === 'closed'
        ? 'Registration closed'
        : state === 'unavailable'
          ? 'Registration dates pending'
          : linkedAthleteProfile
            ? 'Register'
            : 'Verify athlete profile';
    button.disabled = state !== 'open' || !linkedAthleteProfile;
    if (state === 'open' && linkedAthleteProfile) {
      button.addEventListener('click', () => registerForDashboardEvent(event));
    }
    registration.append(button);
    if (state === 'open' && !linkedAthleteProfile) {
      const verifyLink = document.createElement('a');
      verifyLink.href = '#';
      verifyLink.textContent = 'Open Account to verify';
      verifyLink.addEventListener('click', clickEvent => {
        clickEvent.preventDefault();
        setDashboardView('account');
        setAccountTab('account');
        document.querySelector('#athlete-identity-choice')?.focus();
      });
      registration.append(verifyLink);
    }
    body.append(registration);
  }

  const detailsLink = document.createElement('a');
  detailsLink.className = 'dashboard-event-details';
  detailsLink.href = eventDetailsHref(event);
  detailsLink.textContent = 'Event details ↗';
  body.append(detailsLink);
  const externalUrl = safeExternalUrl(event.external_url);
  if (externalUrl) {
    const externalLink = document.createElement('a');
    externalLink.className = 'dashboard-event-external';
    externalLink.href = externalUrl;
    externalLink.target = '_blank';
    externalLink.rel = 'noopener noreferrer';
    externalLink.textContent = 'More information ↗';
    body.append(externalLink);
  }
  card.append(imageLink, body);
  return card;
};

const renderDashboardEvents = (container, events, emptyMessage, attending = false) => {
  container.replaceChildren(...(
    events.length ? events.map(event => renderDashboardEvent(event, attending)) : [createDashboardEmptyState(emptyMessage)]
  ));
};

const renderDashboardRankingTable = (container, category, emptyMessage, rowLimit = 5) => {
  if (!category) {
    container.replaceChildren(createDashboardEmptyState(emptyMessage));
    return;
  }
  const card = document.createElement('article');
  card.className = 'dashboard-ranking-card';
  const heading = document.createElement('h3');
  heading.textContent = category.title;
  const tableWrap = document.createElement('div');
  tableWrap.className = 'dashboard-ranking-table-wrap compact-ranking-wrap';
  const table = document.createElement('table');
  table.className = 'dashboard-ranking-table compact-ranking-table';
  const tableHead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const headers = category.headers || [];
  const indexFor = pattern => headers.findIndex(header => pattern.test(header));
  const rankIndex = indexFor(/^(?:overall\s+)?rank$/i);
  const idIndex = indexFor(/^(?:athlete|surfer)\s*id$/i);
  const nameIndex = indexFor(/^name$/i);
  const pointsIndex = indexFor(/^(?:total|overall)\s+points/i);
  const legIndexes = headers
    .map((header, index) => ({ header, index }))
    .filter(item => /^leg\s+\d+$/i.test(item.header));
  const columns = [
    { label: 'Rank', index: rankIndex },
    { label: 'Athlete ID', index: idIndex },
    { label: 'Athlete Name', index: nameIndex },
    { label: 'Homebreak', index: -1, type: 'homebreak' },
    { label: pointsIndex < 0 ? 'Total Points' : headers[pointsIndex], index: pointsIndex },
    ...legIndexes.map(item => ({ label: item.header, index: item.index }))
  ];
  columns.forEach(column => {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = column.label;
    headerRow.append(cell);
  });
  tableHead.append(headerRow);
  const tableBody = document.createElement('tbody');
  const rows = getDashboardRankingRows(category, rowLimit);
  rows.forEach(values => {
    const row = document.createElement('tr');
    columns.forEach(column => {
      const cell = document.createElement('td');
      if (column.type === 'homebreak') {
        const athleteId = idIndex < 0 ? '' : String(values[idIndex] || '').trim();
        cell.textContent = athleteId ? verifiedHomebreaks.get(athleteId) || '—' : '—';
      } else {
        const value = column.index < 0 ? '' : String(values[column.index] ?? '');
        if (column.index === nameIndex && value) {
          const athleteId = idIndex < 0 ? '' : String(values[idIndex] || '').trim();
          const knownProfile = athleteId && window.upsaAthleteData?.getProfiles()
            .find(profile => profile.athleteId === athleteId);
          if (knownProfile) {
            const link = document.createElement('a');
            link.href = window.upsaAthleteData.getProfileHref(knownProfile.key);
            link.textContent = value;
            cell.append(link);
          } else {
            cell.textContent = value;
          }
        } else {
          cell.textContent = value || '—';
        }
      }
      row.append(cell);
    });
    tableBody.append(row);
  });
  if (!rows.length) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = columns.length;
    cell.textContent = 'No ranking entries are available in this division.';
    row.append(cell);
    tableBody.append(row);
  }
  table.append(tableHead, tableBody);
  tableWrap.append(table);
  card.append(heading, tableWrap);
  container.replaceChildren(card);
};

const renderDashboardRankings = (container, selector, categories, emptyMessage, rowLimit = 5) => {
  const selectedTitle = selector.value;
  selector.replaceChildren();
  categories.forEach((category, index) => {
    selector.append(new Option(category.title.replace(/^\d{4}\s*/, ''), String(index)));
  });
  const selectedIndex = categories.findIndex(category =>
    category.title.replace(/^\d{4}\s*/, '') === selectedTitle
  );
  selector.value = String(selectedIndex >= 0 ? selectedIndex : 0);
  if (!categories.length) {
    selector.disabled = true;
    renderDashboardRankingTable(container, null, emptyMessage, rowLimit);
    return;
  }
  selector.disabled = false;
  const renderSelected = () => renderDashboardRankingTable(
    container,
    categories[Number(selector.value)],
    emptyMessage,
    rowLimit
  );
  selector.onchange = renderSelected;
  renderSelected();
};

const renderDashboardSeasonRankings = (
  container,
  seasonSelector,
  divisionSelector,
  seasons,
  emptyMessage,
  titleElement
) => {
  const selectedYear = seasonSelector.value;
  seasonSelector.replaceChildren();
  seasons.forEach(season => {
    seasonSelector.append(new Option(String(season.year), String(season.year)));
  });

  if (!seasons.length) {
    seasonSelector.disabled = true;
    titleElement.textContent = 'Official rankings';
    renderDashboardRankings(container, divisionSelector, [], emptyMessage, null);
    return;
  }

  seasonSelector.disabled = false;
  const initialSeason = seasons.find(season => String(season.year) === selectedYear) || seasons[0];
  seasonSelector.value = String(initialSeason.year);
  const renderSelectedSeason = () => {
    const season = seasons.find(item => String(item.year) === seasonSelector.value) || seasons[0];
    titleElement.textContent = season.title || `${season.year} rankings`;
    renderDashboardRankings(container, divisionSelector, season.categories || [], emptyMessage, null);
  };
  seasonSelector.onchange = renderSelectedSeason;
  renderSelectedSeason();
};

const loadAttendingEvents = async () => {
  const { data: registrations, error: registrationError } = await supabase
    .from('event_registrations')
    .select('event_id, status')
    .eq('member_user_id', currentUser.id)
    .eq('status', 'registered');
  if (registrationError) {
    if (isMissingEventRegistrationSchema(registrationError)) {
      registrationSetupAvailable = false;
      registeredEventIds = new Set();
      return [];
    }
    throw new Error(`Could not load your event registrations: ${registrationError.message}`);
  }
  registeredEventIds = new Set(registrations.map(registration => registration.event_id));
  if (!registeredEventIds.size) return [];

  let { data: events, error: eventsError } = await supabase
    .from('events')
    .select('id, name, slug, description, location, start_date, end_date, category, featured_image_path, external_url, registration_opens_at, registration_closes_at')
    .in('id', [...registeredEventIds]);
  if (eventsError && isMissingEventRegistrationSchema(eventsError)) {
    registrationSetupAvailable = false;
    const fallback = await supabase
      .from('events')
      .select('id, name, slug, description, location, start_date, end_date, category, featured_image_path, external_url')
      .in('id', [...registeredEventIds]);
    events = fallback.data;
    eventsError = fallback.error;
  }
  if (eventsError) throw new Error(`Could not load your registered events: ${eventsError.message}`);
  return events || [];
};

const loadVerifiedHomebreaks = async () => {
  if (!currentUser) return new Map();
  const { data: link, error: linkError } = await supabase
    .from('member_athlete_profile_links')
    .select('source_athlete_id')
    .eq('member_user_id', currentUser.id)
    .maybeSingle();
  if (linkError) throw new Error(`Could not load your verified athlete profile link: ${linkError.message}`);
  if (!link) return new Map();

  const { data: profile, error: profileError } = await supabase
    .from('member_profiles')
    .select('user_id, home_break')
    .eq('user_id', currentUser.id)
    .maybeSingle();
  if (profileError) throw new Error(`Could not load your homebreak: ${profileError.message}`);
  return new Map([[link.source_athlete_id, profile?.home_break || '']]);
};

const registerForDashboardEvent = event => {
  if (!linkedAthleteProfile) {
    showNotice('Complete UPSA athlete profile verification before registering.', 'error');
    return;
  }
  const url = new URL('registration.html', siteRoot);
  url.searchParams.set('event', event.slug);
  window.location.assign(url.href);
};

const renderDashboardContent = async () => {
  const homeAttending = document.querySelector('#dashboard-home-attending-events');
  const homeUpcoming = document.querySelector('#dashboard-home-upcoming-events');
  const allAttending = document.querySelector('#dashboard-attending-events');
  const allUpcoming = document.querySelector('#dashboard-upcoming-events');
  const homeRankings = document.querySelector('#dashboard-home-rankings');
  const allRankings = document.querySelector('#dashboard-all-rankings');
  const homeSeason = document.querySelector('#dashboard-home-season');
  const homeSource = document.querySelector('#dashboard-home-ranking-source');
  const allSource = document.querySelector('#dashboard-all-ranking-source');
  const rankingTitle = document.querySelector('#dashboard-rankings-title');
  const allSeasonSelector = document.querySelector('#dashboard-all-season');
  const allDivisionSelector = document.querySelector('#dashboard-all-division');
  let content = { season: null, categories: [], events: [], eventRegistrationSchemaAvailable: true };
  let dashboardError = '';
  let registrationError = '';
  let identityError = '';

  try {
    await window.upsaAthleteDataReady;
  } catch (error) {
    identityError = error instanceof Error ? error.message : String(error);
  }

  try {
    content = await loadDashboardContent(supabase);
    registrationSetupAvailable = content.eventRegistrationSchemaAvailable !== false
      && registrationSetupAvailable;
  } catch (error) {
    dashboardError = error instanceof Error ? error.message : String(error);
  }

  try {
    attendingEvents = currentUser ? await loadAttendingEvents() : [];
  } catch (error) {
    attendingEvents = [];
    registeredEventIds = new Set();
    registrationError = error instanceof Error ? error.message : String(error);
  }
  try {
    verifiedHomebreaks = await loadVerifiedHomebreaks();
  } catch (error) {
    verifiedHomebreaks = new Map();
    registrationError = registrationError || (error instanceof Error ? error.message : String(error));
  }

  let localRankings = [];
  let localRankingsError = '';
  try {
    const seasons = await window.upsaRankingsReady;
    localRankings = Array.isArray(seasons) ? seasons : [];
  } catch (error) {
    localRankingsError = error instanceof Error ? error.message : String(error);
  }
  const localRankingCount = localRankings.length;
  const rankingSeasons = getDashboardRankingSeasons(
    localRankings,
    content.season,
    content.categories
  );
  const useLocalRankings = localRankings.length > 0;
  const season = rankingSeasons[0] || null;
  const categories = season?.categories || [];
  dashboardEvents = dashboardError ? [] : content.events;
  const upcomingEvents = dashboardEvents.filter(event => !registeredEventIds.has(event.id));
  const eventMessage = dashboardError
    ? 'Published events could not be loaded. Please try again later.'
    : registrationSetupAvailable
      ? 'No published upcoming events are available yet.'
      : 'Upcoming events are listed, but online registration is not active yet.';
  const attendingMessage = registrationError
    ? 'Your registrations could not be loaded. Check that the event registration migration has been applied.'
    : registrationSetupAvailable
      ? 'You have not registered for an event yet. Browse upcoming events to find your next competition.'
      : 'Your event registrations will appear here after the site administrator completes the Supabase registration setup.';
  renderDashboardEvents(homeAttending, attendingEvents.slice(0, 3), attendingMessage, true);
  renderDashboardEvents(allAttending, attendingEvents, attendingMessage, true);
  renderDashboardEvents(homeUpcoming, upcomingEvents.slice(0, 3), eventMessage);
  renderDashboardEvents(allUpcoming, upcomingEvents, eventMessage);
  document.querySelector('#dashboard-upcoming-event-count').textContent = String(
    dashboardError ? 0 : upcomingEvents.length
  );

  const seasonTitle = season?.title || 'Official rankings';
  homeSeason.textContent = seasonTitle;
  rankingTitle.textContent = seasonTitle;
  const sourceMessage = useLocalRankings
    ? `Excel workbook rankings loaded for ${localRankings.map(item => item.year).join(', ')}${rankingSeasons.length > localRankingCount ? '; additional synced seasons are included.' : '.'}`
    : season
      ? 'Rankings loaded from Supabase.'
      : 'Official rankings have not been synced yet.';
  homeSource.textContent = sourceMessage;
  allSource.textContent = sourceMessage;
  const rankingMessage = rankingSeasons.length
    ? ''
    : dashboardError || localRankingsError
      ? 'Rankings could not be loaded from Supabase or the local site source.'
      : 'Official rankings have not been synced yet.';
  renderDashboardRankings(
    homeRankings,
    document.querySelector('#dashboard-home-division'),
    categories,
    rankingMessage
  );
  renderDashboardSeasonRankings(
    allRankings,
    allSeasonSelector,
    allDivisionSelector,
    rankingSeasons,
    rankingMessage,
    rankingTitle
  );

  return dashboardError || registrationError || identityError
    ? ` Dashboard data could not be fully loaded: ${dashboardError || registrationError || identityError}`
    : '';
};

const getErrorMessage = error => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return String(error);
};

const normalizeInstagramUrl = value => {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error('Enter a valid public Instagram Reel, post, or video URL.');
  }

  if (
    url.protocol !== 'https:'
    || !['instagram.com', 'www.instagram.com'].includes(url.hostname.toLowerCase())
  ) {
    throw new Error('Use an https://www.instagram.com/ link.');
  }

  const match = url.pathname.match(/^\/(reel|p|tv)\/([A-Za-z0-9_-]+)\/?$/);
  if (!match) {
    throw new Error('Use a direct public Instagram Reel, post, or video link.');
  }

  return {
    url: `https://www.instagram.com/${match[1]}/${match[2]}/`,
    shortcode: match[2]
  };
};

const uploadMemberImage = async (kind, file) => {
  const extension = imageExtensions[file.type];
  if (!extension) {
    throw new Error('Choose a JPG, PNG, or WebP image.');
  }
  if (file.size > maxImageSize) {
    throw new Error('Each image must be 5 MB or smaller.');
  }

  const randomPart = Array.from(crypto.getRandomValues(new Uint32Array(4)))
    .map(value => value.toString(16).padStart(8, '0'))
    .join('');
  const path = `${currentUser.id}/${kind}-${randomPart}.${extension}`;
  const storage = supabase.storage.from(imageBucket);
  const { error } = await storage.upload(path, file, {
    cacheControl: '3600',
    contentType: file.type,
    upsert: false
  });
  if (error) throw new Error(`Could not upload the ${kind} photo: ${error.message}`);

  const { data } = storage.getPublicUrl(path);
  return { path, url: data.publicUrl };
};

const updatePublicProfileLink = username => {
  const profileUrl = linkedAthleteProfile
    ? new URL('athlete-profile.html', siteRoot)
    : new URL('member-profile.html', siteRoot);
  if (linkedAthleteProfile) {
    profileUrl.searchParams.set('athlete', linkedAthleteProfile.athlete_profile_key);
  } else {
    profileUrl.searchParams.set('username', username);
  }
  const publicProfileLink = document.querySelector('#public-profile-link');
  publicProfileLink.href = profileUrl.href;
  publicProfileLink.textContent = linkedAthleteProfile ? 'View athlete profile ↗' : 'View public profile ↗';
};

const setFormValues = profile => {
  currentProfile = profile;
  const displayName = String(profile.display_name || 'John').trim();
  const firstName = displayName.split(/\s+/)[0] || 'John';
  const welcomeName = document.querySelector('#dashboard-welcome-name');
  const avatar = document.querySelector('#dashboard-avatar');
  if (welcomeName) {
    const celebration = document.createElement('span');
    celebration.setAttribute('aria-hidden', 'true');
    celebration.textContent = '🎉';
    welcomeName.replaceChildren(document.createTextNode(`Hey ${firstName}! `), celebration);
  }
  if (avatar) avatar.textContent = firstName.charAt(0).toUpperCase();
  profileForm.elements.username.value = profile.username;
  profileForm.elements.display_name.value = profile.display_name;
  profileForm.elements.full_name.value = profile.full_name || profile.display_name || '';
  profileForm.elements.organization.value = profile.organization || '';
  profileForm.elements.phone.value = profile.phone || '';
  profileForm.elements.address.value = profile.address || '';
  profileForm.elements.philippine_region.value = profile.philippine_region || '';
  document.querySelector('#profile-account-email').value = currentUser?.email || '';
  nationalitySelect.value = profile.nationality || '';
  updateNationalityFlagPreview(nationalitySelect.value);
  profileForm.elements.bio.value = profile.bio;
  profileForm.elements.home_break.value = profile.home_break;
  profileForm.elements.surf_club.value = profile.surf_club;
  profileForm.elements.instagram_handle.value = profile.instagram_handle;
  profileForm.elements.website_url.value = profile.website_url;
  profileForm.elements.theme.value = profile.theme;
  profileForm.elements.is_public.checked = profile.is_public;
  document.querySelector('#notify-events').checked = profile.notify_events !== false;
  document.querySelector('#notify-rankings').checked = profile.notify_rankings !== false;
  Object.entries(photoControls).forEach(([kind, control]) => {
    const urlField = kind === 'profile' ? 'profile_photo_url' : 'cover_photo_url';
    control.file.value = '';
    control.remove.checked = false;
    control.remove.closest('label').hidden = !profile[urlField];
    setPhotoPreview(kind, profile[urlField] || '');
    control.status.textContent = profile[urlField]
      ? 'Current photo. Choose a file to replace it.'
      : 'JPG, PNG, or WebP; maximum 5 MB.';
  });
  updatePublicProfileLink(profile.username);
};

const renderAthleteLink = (link, claim) => {
  athleteLinkStatus.replaceChildren();
  linkedAthleteProfile = link;
  updatePublicProfileLink(profileForm.elements.username.value);
  const canChooseIdentity = !link && claim?.status !== 'pending' && claim?.status !== 'approved';
  athleteIdentityChoice.hidden = !canChooseIdentity;
  athleteIdentityChoice.disabled = !canChooseIdentity;
  athleteClaimForm.hidden = !canChooseIdentity || athleteIdentityChoice.value !== 'existing';
  newAthleteOption.hidden = !canChooseIdentity || athleteIdentityChoice.value !== 'new';

  if (link) {
    if (link.identity_type === 'new') {
      athleteLinkStatus.textContent = `Your new UPSA Athlete ID is ${link.source_athlete_id}. Use this ID for future official ranking and results submissions. Rankings and results will appear after UPSA adds this ID to the official data.`;
      return;
    }
    athleteLinkStatus.append(document.createTextNode('Your account is connected to the verified UPSA athlete profile. '));
    const profileUrl = new URL('athlete-profile.html', siteRoot);
    profileUrl.searchParams.set('athlete', link.athlete_profile_key);
    const profileLink = document.createElement('a');
    profileLink.href = profileUrl.href;
    profileLink.textContent = 'View athlete profile ↗';
    athleteLinkStatus.append(profileLink);
    return;
  }

  if (claim?.status === 'pending') {
    athleteLinkStatus.textContent = `Your request for Athlete ID ${claim.source_athlete_id} is awaiting UPSA review.`;
    return;
  }
  if (claim?.status === 'approved') {
    athleteLinkStatus.textContent = 'Your claim was approved. The athlete profile link is being finalized.';
    return;
  }
  if (claim?.status === 'rejected') {
    athleteLinkStatus.textContent = claim.review_notes
      ? `Your previous request was not approved: ${claim.review_notes}`
      : 'Your previous request was not approved. Review the details and submit a new request if needed.';
    return;
  }
  athleteLinkStatus.textContent = 'Your account is not connected to an official athlete profile yet.';
};

const renderReels = reels => {
  reelList.replaceChildren();
  reels.forEach(reel => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.href = reel.reel_url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = reel.reel_url;

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove Instagram video ${reel.shortcode}`);
    remove.addEventListener('click', async () => {
      remove.disabled = true;
      const { error } = await supabase
        .from('member_instagram_reels')
        .delete()
        .eq('id', reel.id)
        .eq('owner_id', currentUser.id);
      if (error) {
        remove.disabled = false;
        showNotice(`Could not remove Reel: ${error.message}`, 'error');
        return;
      }
      item.remove();
      reelEmpty.hidden = reelList.children.length > 0;
      showNotice('Instagram link removed.', 'success');
    });

    item.append(link, remove);
    reelList.append(item);
  });
  reelEmpty.hidden = reels.length > 0;
};

const getNotificationHref = notification => {
  if (notification.related_url) {
    try {
      const path = notification.related_url.replace(/^\/+/, '');
      const url = new URL(path, siteRoot);
      if (url.origin === siteRoot.origin) return url.href;
    } catch {
      return '';
    }
  }
  if (notification.notification_type.startsWith('event_') || notification.notification_type === 'registration_confirmed') {
    return new URL('events.html', siteRoot).href;
  }
  if (notification.athlete_profile_key) {
    const url = new URL('athlete-profile.html', siteRoot);
    url.searchParams.set('athlete', notification.athlete_profile_key);
    return url.href;
  }
  return new URL('rankings/rankings.html', siteRoot).href;
};

const markNotificationRead = async notificationId => {
  const { error } = await supabase
    .from('member_notifications')
    .update({ is_read: true })
    .eq('id', notificationId)
    .eq('recipient_user_id', currentUser.id);
  if (error) throw new Error(`Could not update notification status: ${error.message}`);
};

const createNotificationItem = notification => {
  const item = document.createElement('li');
  item.className = notification.is_read ? 'is-read' : 'is-unread';
  const link = document.createElement('a');
  link.href = getNotificationHref(notification);
  const title = document.createElement('strong');
  title.textContent = notification.title;
  const message = document.createElement('span');
  message.textContent = notification.message;
  const date = document.createElement('small');
  date.textContent = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short'
  }).format(new Date(notification.created_at));
  link.append(title, message, date);
  item.append(link);

  if (!notification.is_read) {
    const markRead = document.createElement('button');
    markRead.type = 'button';
    markRead.textContent = 'Mark read';
    markRead.setAttribute('aria-label', `Mark ${notification.title} as read`);
    markRead.addEventListener('click', async () => {
      markRead.disabled = true;
      try {
        await markNotificationRead(notification.id);
        await loadNotifications();
      } catch (error) {
        showNotice(getErrorMessage(error), 'error');
        markRead.disabled = false;
      }
    });
    item.append(markRead);
  }

  if (!notification.is_read && link.href) {
    link.addEventListener('click', async event => {
      event.preventDefault();
      try {
        await markNotificationRead(notification.id);
      } catch (error) {
        showNotice(getErrorMessage(error), 'error');
        return;
      }
      window.location.assign(link.href);
    });
  }
  return item;
};

const renderNotifications = notifications => {
  const notificationList = document.querySelector('#dashboard-notification-list');
  const notificationEmpty = document.querySelector('#dashboard-notification-empty');
  const quickUpdates = document.querySelector('#dashboard-quick-updates');
  const unreadCount = notifications.filter(notification => !notification.is_read).length;
  notificationsToggle.dataset.hasNotifications = String(unreadCount > 0);
  notificationsToggle.setAttribute(
    'aria-label',
    unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'
  );
  notificationList.replaceChildren(...notifications.map(createNotificationItem));
  notificationEmpty.hidden = notifications.length > 0;
  notificationEmpty.textContent = notifications.length ? '' : 'You’re all caught up.';

  if (quickUpdates) {
    if (!notifications.length) {
      quickUpdates.replaceChildren(createDashboardEmptyState('No new updates yet.'));
    } else {
      quickUpdates.replaceChildren(...notifications.slice(0, 5).map(notification => {
        const item = document.createElement('article');
        item.className = `dashboard-update-item${notification.is_read ? '' : ' unread'}`;
        const link = document.createElement('a');
        link.href = getNotificationHref(notification);
        const heading = document.createElement('h3');
        heading.textContent = notification.title;
        const message = document.createElement('p');
        message.textContent = notification.message;
        link.append(heading, message);
        if (!notification.is_read) {
          link.addEventListener('click', async event => {
            event.preventDefault();
            try {
              await markNotificationRead(notification.id);
            } catch (error) {
              showNotice(getErrorMessage(error), 'error');
              return;
            }
            window.location.assign(link.href);
          });
        }
        item.append(link);
        return item;
      }));
    }
  }
};

const loadNotifications = async () => {
  if (!currentUser || !supabase) return;
  const { data, error } = await supabase
    .from('member_notifications')
    .select('id, title, message, notification_type, event_id, athlete_profile_key, season_year, division_label, previous_rank, new_rank, related_url, is_read, created_at')
    .eq('recipient_user_id', currentUser.id)
    .order('created_at', { ascending: false })
    .limit(40);
  if (error) {
    renderNotifications([]);
    const message = `Notifications could not be loaded: ${error.message}`;
    document.querySelector('#dashboard-notification-empty').textContent = message;
    document.querySelector('#dashboard-quick-updates')
      .replaceChildren(createDashboardEmptyState(message));
    return;
  }
  renderNotifications(data || []);
};

document.querySelector('#dashboard-mark-all-read').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    const { error } = await supabase
      .from('member_notifications')
      .update({ is_read: true })
      .eq('recipient_user_id', currentUser.id)
      .eq('is_read', false);
    if (error) throw new Error(`Could not mark notifications as read: ${error.message}`);
    await loadNotifications();
  } catch (error) {
    showNotice(getErrorMessage(error), 'error');
  } finally {
    button.disabled = false;
  }
});

const loadAccount = async user => {
  currentUser = user;
  setMembershipAccess(true);
  loadErrorPanel.hidden = true;
  editor.hidden = false;
  authPanel.hidden = true;
  document.querySelector('#dashboard-account-email').textContent = user.email || '';
  searchInput.value = '';
  filterDashboardResults('');
  showNotice('Loading your profile…');

  const [
    { data: profile, error: profileError },
    { data: reels, error: reelsError },
    { data: claims, error: claimsError },
    { data: athleteLinks, error: athleteLinkError },
    { data: isAdmin, error: adminRoleError }
  ] =
    await Promise.all([
      supabase.from('member_profiles').select('*').eq('user_id', user.id).single(),
      supabase.from('member_instagram_reels').select('*').eq('owner_id', user.id).order('created_at'),
      supabase
        .from('member_athlete_profile_claims')
        .select('source_athlete_id, status, review_notes, created_at')
        .eq('claimant_user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(1),
      supabase.from('member_athlete_profile_links')
        .select('source_athlete_id, athlete_profile_key, identity_type')
        .eq('member_user_id', user.id)
        .maybeSingle(),
      supabase.rpc('is_admin')
    ]);

  if (profileError) throw new Error(`Could not load your profile: ${profileError.message}`);
  if (reelsError) throw new Error(`Could not load your Instagram links: ${reelsError.message}`);
  if (claimsError) throw new Error(`Could not load your athlete profile request: ${claimsError.message}`);
  if (athleteLinkError) throw new Error(`Could not load your athlete profile connection: ${athleteLinkError.message}`);
  setFormValues(profile);
  renderAthleteLink(athleteLinks, claims[0] || null);
  renderReels(reels);
  if (adminDashboardLink) adminDashboardLink.hidden = Boolean(adminRoleError) || isAdmin !== true;
  const dashboardDataError = await renderDashboardContent();
  await loadNotifications();
  const passwordRecovery = new URLSearchParams(window.location.search).get('password_recovery') === '1';
  if (passwordRecovery) {
    setDashboardView('account');
    setAccountTab('security');
    showNotice('Choose a new password below to complete password recovery.', 'info');
    document.querySelector('#account-new-password').focus();
    return;
  }
  const requestedAccountTab = window.location.hash.slice(1);
  if (['account', 'security', 'notifications'].includes(requestedAccountTab)) {
    setDashboardView('account');
    setAccountTab(requestedAccountTab);
  }
  showNotice(
    `Signed in as ${user.email}.${adminRoleError
      ? ` Admin access could not be checked: ${adminRoleError.message}`
      : ''}${dashboardDataError}`,
    adminRoleError || dashboardDataError ? 'error' : 'success'
  );
};

const showSignedOut = () => {
  currentUser = null;
  linkedAthleteProfile = null;
  registeredEventIds = new Set();
  attendingEvents = [];
  dashboardEvents = [];
  closeDashboardPopovers();
  document.querySelector('#dashboard-account-email').textContent = '';
  if (adminDashboardLink) adminDashboardLink.hidden = true;
  setMembershipAccess(false);
  loadErrorPanel.hidden = true;
  editor.hidden = true;
  authPanel.hidden = false;
  dashboardPanels.forEach(panel => panel.classList.remove('active'));
  dashboardNavItems.forEach(item => item.classList.remove('active'));
};

const showProfileLoadError = error => {
  editor.hidden = true;
  authPanel.hidden = true;
  loadErrorPanel.hidden = false;
  showNotice(error.message, 'error');
};

if (!supabase) {
  setupPanel.hidden = false;
  authPanel.hidden = false;
  showNotice('Member accounts are unavailable until Supabase is configured.', 'error');
} else {
  profileForm.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    const username = form.elements.username.value.trim();
    const displayName = form.elements.display_name.value.trim();
    const handle = form.elements.instagram_handle.value.trim().replace(/^@/, '');
    const nationality = nationalitySelect.value;
    const secureLinks = [['Website', form.elements.website_url.value.trim()]];
    const selectedPhotos = Object.entries(photoControls)
      .map(([kind, control]) => ({ kind, file: control.file.files[0] }));
    if (!/^[a-z0-9][a-z0-9-]{2,23}$/.test(username)) {
      showNotice('Your profile address must be 3–24 lowercase letters, numbers, or hyphens.', 'error');
      return;
    }
    if (nationality && !countries.some(country => country.code === nationality)) {
      showNotice('Choose a nationality from the country list.', 'error');
      return;
    }
    if (handle && !/^[A-Za-z0-9._]{1,30}$/.test(handle)) {
      showNotice('Enter a valid Instagram username without the @ sign.', 'error');
      return;
    }
    for (const [label, value] of secureLinks) {
      if (!value) continue;
      try {
        const url = new URL(value);
        if (url.protocol !== 'https:') throw new Error();
      } catch {
        showNotice(`${label} must be a valid https:// address.`, 'error');
        return;
      }
    }
    for (const { kind, file } of selectedPhotos) {
      if (!file) continue;
      if (!imageExtensions[file.type]) {
        showNotice('Choose JPG, PNG, or WebP images only.', 'error');
        return;
      }
      if (file.size > maxImageSize) {
        showNotice('Each uploaded image must be 5 MB or smaller.', 'error');
        return;
      }
    }

    button.disabled = true;
    showNotice('Uploading photos and saving your profile…');
    const newlyUploadedPaths = [];
    const oldPathsToRemove = [];
    let profileSaved = false;
    try {
      const uploads = {};
      for (const { kind, file } of selectedPhotos) {
        if (!file) continue;
        uploads[kind] = await uploadMemberImage(kind, file);
        newlyUploadedPaths.push(uploads[kind].path);
      }

      const getPhotoValues = kind => {
        const urlField = kind === 'profile' ? 'profile_photo_url' : 'cover_photo_url';
        const pathField = kind === 'profile' ? 'profile_photo_path' : 'cover_photo_path';
        const removeField = kind === 'profile' ? 'remove_profile_photo' : 'remove_cover_photo';
        const upload = uploads[kind];
        const removeCurrent = form.elements[removeField].checked && !upload;
        const previousPath = currentProfile[pathField] || '';

        if (upload || removeCurrent) {
          if (previousPath) oldPathsToRemove.push(previousPath);
          return {
            [urlField]: upload?.url || '',
            [pathField]: upload?.path || ''
          };
        }

        return {
          [urlField]: currentProfile[urlField] || '',
          [pathField]: previousPath
        };
      };

      const { data, error } = await supabase
        .from('member_profiles')
        .update({
          username,
          display_name: displayName,
          full_name: form.elements.full_name.value.trim(),
          organization: form.elements.organization.value.trim(),
          phone: form.elements.phone.value.trim(),
          address: form.elements.address.value.trim(),
          philippine_region: form.elements.philippine_region.value,
          nationality,
          bio: form.elements.bio.value.trim(),
          home_break: form.elements.home_break.value.trim(),
          surf_club: form.elements.surf_club.value.trim(),
          instagram_handle: handle,
          website_url: form.elements.website_url.value.trim(),
          ...getPhotoValues('profile'),
          ...getPhotoValues('cover'),
          theme: form.elements.theme.value,
          is_public: form.elements.is_public.checked
        })
        .eq('user_id', currentUser.id)
        .select('*')
        .single();
      if (error) throw new Error(error.message);

      profileSaved = true;
      setFormValues(data);
    } catch (error) {
      let cleanupMessage = '';
      if (!profileSaved && newlyUploadedPaths.length) {
        try {
          const { error: cleanupError } = await supabase.storage
            .from(imageBucket)
            .remove(newlyUploadedPaths);
          if (cleanupError) cleanupMessage = ` Uploaded image cleanup also failed: ${getErrorMessage(cleanupError)}`;
        } catch (cleanupError) {
          cleanupMessage = ` Uploaded image cleanup also failed: ${getErrorMessage(cleanupError)}`;
        }
      }
      showNotice(`Could not save your profile: ${getErrorMessage(error)}${cleanupMessage}`, 'error');
      return;
    } finally {
      button.disabled = false;
    }

    const oldPaths = [...new Set(oldPathsToRemove)];
    if (oldPaths.length) {
      try {
        const { error } = await supabase.storage.from(imageBucket).remove(oldPaths);
        if (error) throw new Error(error.message);
      } catch (error) {
        showNotice(`Profile saved, but an old uploaded image could not be removed: ${getErrorMessage(error)}`, 'error');
        return;
      }
    }
    showNotice('Profile saved.', 'success');
  });

  passwordUpdateForm.addEventListener('submit', async event => {
    event.preventDefault();
    const newPassword = passwordUpdateForm.elements.password.value;
    if (newPassword !== passwordUpdateForm.elements.password_confirmation.value) {
      showNotice('The new passwords do not match.', 'error');
      return;
    }
    const button = passwordUpdateForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw new Error(error.message);
      passwordUpdateForm.reset();
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete('password_recovery');
      cleanUrl.hash = 'security';
      window.history.replaceState({}, '', cleanUrl);
      showNotice('Password updated successfully.', 'success');
    } catch (error) {
      showNotice(`Could not update your password: ${getErrorMessage(error)}`, 'error');
    } finally {
      button.disabled = false;
    }
  });

  document.querySelector('#account-password-reset').addEventListener('click', async event => {
    const button = event.currentTarget;
    if (!currentUser?.email) {
      showNotice('Your signed-in account does not have an email address.', 'error');
      return;
    }
    const recoveryUrl = new URL('dashboards/athlete.html', siteRoot);
    recoveryUrl.searchParams.set('password_recovery', '1');
    recoveryUrl.hash = 'security';
    button.disabled = true;
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(currentUser.email, {
        redirectTo: recoveryUrl.href
      });
      if (error) throw new Error(error.message);
      showNotice('If your account can receive recovery messages, a password reset link is on its way.', 'success');
    } catch (error) {
      showNotice(`Could not send a password reset email: ${getErrorMessage(error)}`, 'error');
    } finally {
      button.disabled = false;
    }
  });

  notificationPreferencesForm.addEventListener('submit', async event => {
    event.preventDefault();
    const button = notificationPreferencesForm.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const { data, error } = await supabase
        .from('member_profiles')
        .update({
          notify_events: notificationPreferencesForm.elements.notify_events.checked,
          notify_rankings: notificationPreferencesForm.elements.notify_rankings.checked
        })
        .eq('user_id', currentUser.id)
        .select('*')
        .single();
      if (error) throw new Error(error.message);
      currentProfile = data;
      showNotice('Notification preferences saved.', 'success');
    } catch (error) {
      showNotice(`Could not save notification preferences: ${getErrorMessage(error)}`, 'error');
    } finally {
      button.disabled = false;
    }
  });

  const accountDeleteDialog = document.querySelector('#account-delete-dialog');
  const deleteConfirmation = document.querySelector('#account-delete-confirmation');
  const deleteConfirmButton = document.querySelector('#account-delete-confirm');
  document.querySelector('#account-delete-open').addEventListener('click', () => {
    deleteConfirmation.value = '';
    deleteConfirmButton.disabled = true;
    accountDeleteDialog.showModal();
  });
  deleteConfirmation.addEventListener('input', () => {
    deleteConfirmButton.disabled = deleteConfirmation.value !== 'DELETE';
  });
  deleteConfirmButton.addEventListener('click', async () => {
    if (deleteConfirmation.value !== 'DELETE') return;
    deleteConfirmButton.disabled = true;
    showNotice('Deleting your account and member-owned data…');
    try {
      const { data, error } = await supabase.functions.invoke('delete-member-account', {
        method: 'POST'
      });
      if (error) throw new Error(error.message);
      if (data?.status !== 'deleted') {
        throw new Error(data?.error || 'The account deletion service returned an unexpected response.');
      }
      accountDeleteDialog.close();
      window.location.replace(new URL('index.html', siteRoot).href);
    } catch (error) {
      showNotice(`Could not delete your account: ${getErrorMessage(error)}`, 'error');
      deleteConfirmButton.disabled = deleteConfirmation.value !== 'DELETE';
    }
  });

  athleteIdentityChoice.addEventListener('change', () => {
    athleteClaimForm.hidden = athleteIdentityChoice.value !== 'existing';
    newAthleteOption.hidden = athleteIdentityChoice.value !== 'new';
  });

  createNewAthleteButton.addEventListener('click', async () => {
    createNewAthleteButton.disabled = true;
    showNotice('Creating your new UPSA Athlete ID…');
    try {
      const { data: athleteId, error } = await supabase.rpc('create_my_new_athlete_id');
      if (error) throw new Error(error.message);
      if (typeof athleteId !== 'string' || !athleteId) {
        throw new Error('The server did not return a valid Athlete ID.');
      }
      renderAthleteLink({
        source_athlete_id: athleteId,
        athlete_profile_key: `id:${athleteId}`,
        identity_type: 'new'
      }, null);
      showNotice(`Your new UPSA Athlete ID is ${athleteId}. Save it for future rankings and results.`, 'success');
    } catch (error) {
      showNotice(`Could not create your Athlete ID: ${getErrorMessage(error)}`, 'error');
    } finally {
      createNewAthleteButton.disabled = false;
    }
  });

  athleteClaimForm.addEventListener('submit', async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const sourceAthleteId = form.elements.source_athlete_id.value.trim();
    if (!/^[A-Za-z0-9._-]{1,80}$/.test(sourceAthleteId)) {
      showNotice('Enter the Athlete ID exactly as it appears in the UPSA rankings.', 'error');
      return;
    }

    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    showNotice('Submitting your athlete profile request…');
    const { data, error } = await supabase
      .from('member_athlete_profile_claims')
      .insert({
        claimant_user_id: currentUser.id,
        source_athlete_id: sourceAthleteId,
        evidence: form.elements.evidence.value.trim()
      })
      .select('source_athlete_id, status, review_notes, created_at')
      .single();
    button.disabled = false;
    if (error) {
      showNotice(
        error.code === '23505'
          ? 'You already have a pending athlete profile request.'
          : `Could not submit your request: ${error.message}`,
        'error'
      );
      return;
    }
    renderAthleteLink(null, data);
    form.reset();
    showNotice('Request submitted. UPSA will verify your Athlete ID before linking your account.', 'success');
  });

  reelForm.addEventListener('submit', async event => {
    event.preventDefault();
    let reel;
    try {
      reel = normalizeInstagramUrl(reelForm.elements.reel_url.value);
    } catch (error) {
      showNotice(error.message, 'error');
      return;
    }
    const button = reelForm.querySelector('button[type="submit"]');
    button.disabled = true;
    const { data, error } = await supabase
      .from('member_instagram_reels')
      .insert({
        owner_id: currentUser.id,
        reel_url: reel.url,
        shortcode: reel.shortcode
      })
      .select('*')
      .single();
    button.disabled = false;
    if (error) {
      showNotice(
        error.code === '23505'
          ? 'That Instagram video is already on your profile.'
          : `Could not add that Instagram video: ${error.message}`,
        'error'
      );
      return;
    }
    const existing = await supabase
      .from('member_instagram_reels')
      .select('*')
      .eq('owner_id', currentUser.id)
      .order('created_at');
    if (existing.error) {
      showNotice(`Reel added, but the list could not be refreshed: ${existing.error.message}`, 'error');
      renderReels([data]);
    } else {
      renderReels(existing.data);
      showNotice('Instagram video added to your profile.', 'success');
    }
    reelForm.reset();
  });

  document.querySelector('#signout-button').addEventListener('click', async () => {
    await signOutToHome();
  });

  document.querySelector('#profile-load-signout').addEventListener('click', async () => {
    await signOutToHome();
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    setTimeout(() => {
      if (!session) {
        showSignedOut();
        return;
      }
      loadAccount(session.user).catch(showProfileLoadError);
    }, 0);
  });
}
