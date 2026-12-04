import { supabase } from './supabase/admin-client.js?v=20261125-8';
import { loadDashboardContent } from './dashboard-data.js';
import { syncDashboardContent } from './dashboard-sync.js';
import { getMembershipStatus, countMembershipStatuses } from './membership-rules.js?v=membership-rules-20261205-1';
import { sanitizeRichContent } from './cms-rich-content.js?v=cms-rich-content-20261205-1';
import { cmsPublicPages } from './cms-public-pages.js?v=cms-public-pages-20261205-1';

const siteRoot = new URL('./', import.meta.url);
const dashboard = document.querySelector('#admin-dashboard');
const notice = document.querySelector('#admin-notice');
const applicationBody = document.querySelector('#admin-applications-body');
const claimsList = document.querySelector('#admin-claim-list');
const generatedAthleteIdsList = document.querySelector('#admin-generated-athlete-ids');
const applicationFilter = document.querySelector('#application-status-filter');
const applicationSearch = document.querySelector('#application-search');
const dashboardDataStatus = document.querySelector('#admin-dashboard-data-status');
const dashboardDataSyncButton = document.querySelector('#admin-sync-dashboard-data');
const dashboardDataRefreshButton = document.querySelector('#admin-refresh-dashboard-data');
const refreshAllButton = document.querySelector('#admin-refresh-all');
const adminNavItems = [...document.querySelectorAll('[data-admin-view]')];
const adminPanels = [...document.querySelectorAll('[data-admin-panel]')];
const homeUrl = new URL('../index.html', window.location.href);
const eventForm = document.querySelector('#admin-event-form');
const eventList = document.querySelector('#admin-event-list');
const eventStatus = document.querySelector('#admin-events-status');
const registrationSelect = document.querySelector('#admin-registration-event');
const registrationBody = document.querySelector('#admin-registration-body');
const registrationEmpty = document.querySelector('#admin-registration-empty');
const exportRegistrationsButton = document.querySelector('#admin-export-registrations');
const contentStatus = document.querySelector('#admin-content-status');
const pageContentForm = document.querySelector('#admin-page-content-form');
const pageContentSelect = document.querySelector('#admin-content-page');
const pageContentEditor = document.querySelector('#admin-page-editor');
const articleForm = document.querySelector('#admin-article-form');
const articleList = document.querySelector('#admin-article-list');
let applications = [];
let athleteClaims = [];
let memberProfiles = new Map();
let managedEvents = [];
let currentRegistrations = [];
let newsArticles = [];
let currentAdminUser = null;

const getErrorMessage = error => {
  if (error instanceof Error) return error.message;
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return String(error);
};

const showNotice = (message, kind = 'info') => {
  notice.textContent = message;
  notice.className = `member-account-notice ${kind}`;
  notice.hidden = false;
};

const setAdminView = view => {
  adminNavItems.forEach(item => {
    const active = item.dataset.adminView === view;
    item.classList.toggle('active', active);
    if (active) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  adminPanels.forEach(panel => {
    const active = panel.dataset.adminPanel === view;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  });
};

const signOutToHome = async button => {
  button.disabled = true;
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    window.location.replace(homeUrl.href);
  } catch (error) {
    showNotice(`Could not sign out: ${getErrorMessage(error)}`, 'error');
    button.disabled = false;
  }
};

const createOption = (value, label, selectedValue) => {
  const option = document.createElement('option');
  option.value = value;
  option.textContent = label;
  option.selected = value === selectedValue;
  return option;
};

const createCell = text => {
  const cell = document.createElement('td');
  cell.textContent = text || '—';
  return cell;
};

const formatDate = value => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleString();
};

const addAnswerDetails = answers => {
  const details = document.createElement('details');
  details.className = 'admin-answer-details';
  const summary = document.createElement('summary');
  summary.textContent = 'View responses';
  const list = document.createElement('dl');
  const entries = Object.entries(answers || {});

  if (!entries.length) {
    const empty = document.createElement('p');
    empty.textContent = 'No response fields were included.';
    details.append(summary, empty);
    return details;
  }

  entries.forEach(([key, value]) => {
    const term = document.createElement('dt');
    term.textContent = key;
    const description = document.createElement('dd');
    description.textContent = typeof value === 'string' ? value : JSON.stringify(value);
    list.append(term, description);
  });
  details.append(summary, list);
  return details;
};

const saveApplicationReview = async (
  application,
  reviewStatus,
  paymentStatus,
  notes,
  oneTimeEventId,
  button
) => {
  button.disabled = true;
  try {
    const { error } = await supabase.rpc('admin_update_membership_application_details', {
      target_application_id: application.id,
      new_review_status: reviewStatus,
      new_payment_status: paymentStatus,
      new_review_notes: notes,
      new_one_time_event_id: oneTimeEventId || null
    });
    if (error) throw new Error(error.message);
    showNotice('Membership application review saved.', 'success');
  } catch (error) {
    showNotice(`Could not save this application: ${getErrorMessage(error)}`, 'error');
    button.disabled = false;
    return;
  }
  try {
    await loadAdminData();
  } catch (error) {
    showNotice(`Application saved, but the list could not be refreshed: ${getErrorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
};

const renderApplication = application => {
  const row = document.createElement('tr');
  row.append(createCell(formatDate(application.submitted_at)));

  const applicantCell = document.createElement('td');
  const applicantName = document.createElement('strong');
  applicantName.textContent = application.applicant_name || 'Name not supplied';
  const applicantEmail = document.createElement('small');
  applicantEmail.textContent = application.applicant_email || 'Email not supplied';
  const applicantPhone = document.createElement('small');
  applicantPhone.textContent = application.applicant_phone || '';
  applicantCell.append(applicantName, applicantEmail);
  if (application.applicant_phone) applicantCell.append(applicantPhone);
  row.append(applicantCell);

  const applicationCell = document.createElement('td');
  const applicationDescription = [
    application.application_type,
    application.membership_plan,
    application.athlete_id ? `Athlete ID ${application.athlete_id}` : ''
  ].filter(Boolean);
  const description = document.createElement('span');
  description.textContent = applicationDescription.join(' · ') || application.source_form_key;
  const source = document.createElement('small');
  source.textContent = application.source_form_key;
  applicationCell.append(description, source);
  row.append(applicationCell);

  const statusCell = document.createElement('td');
  const membershipStatus = getMembershipStatus(
    application,
    application.one_time_event_id
  );
  const membershipLabel = document.createElement('strong');
  membershipLabel.textContent = membershipStatus.type === 'Annual'
    ? `Active Annual through ${membershipStatus.validUntil}`
    : membershipStatus.type === 'One-Time'
      ? 'Active One-Time for selected event'
      : 'No active membership';
  const membershipEvent = document.createElement('select');
  membershipEvent.setAttribute('aria-label', `One-Time Membership event for ${application.applicant_name || 'application'}`);
  membershipEvent.append(createOption('', 'Select covered event', application.one_time_event_id || ''));
  managedEvents
    .filter(event => event.publication_status !== 'archived')
    .forEach(event => membershipEvent.append(
      createOption(event.id, event.name, application.one_time_event_id || '')
    ));
  const isOneTime = String(application.membership_plan || '').toLowerCase().replace(/[^a-z]/g, '').includes('onetime');
  membershipEvent.hidden = !isOneTime;
  statusCell.append(membershipLabel);
  const reviewSelect = document.createElement('select');
  reviewSelect.setAttribute('aria-label', `Review status for ${application.applicant_name || 'application'}`);
  [
    ['pending', 'Pending'],
    ['under_review', 'Under review'],
    ['approved', 'Approved'],
    ['rejected', 'Rejected']
  ].forEach(([value, label]) => reviewSelect.append(createOption(value, label, application.review_status)));

  const paymentSelect = document.createElement('select');
  paymentSelect.setAttribute('aria-label', `Payment status for ${application.applicant_name || 'application'}`);
  [
    ['unverified', 'Unverified'],
    ['pending', 'Pending'],
    ['confirmed', 'Confirmed'],
    ['rejected', 'Not confirmed'],
    ['not_required', 'Not required']
  ].forEach(([value, label]) => paymentSelect.append(createOption(value, label, application.payment_status)));
  statusCell.append(reviewSelect, paymentSelect, membershipEvent);
  row.append(statusCell);

  const answersCell = document.createElement('td');
  answersCell.append(addAnswerDetails(application.answers));
  row.append(answersCell);

  const actionCell = document.createElement('td');
  const notes = document.createElement('textarea');
  notes.rows = 2;
  notes.maxLength = 1000;
  notes.placeholder = 'Internal review note';
  notes.value = application.review_notes || '';
  notes.setAttribute('aria-label', `Review notes for ${application.applicant_name || 'application'}`);
  const saveButton = document.createElement('button');
  saveButton.className = 'admin-save-button';
  saveButton.type = 'button';
  saveButton.textContent = 'Save';
  saveButton.addEventListener('click', () => saveApplicationReview(
    application,
    reviewSelect.value,
    paymentSelect.value,
    notes.value.trim(),
    membershipEvent.value,
    saveButton
  ));
  actionCell.append(notes, saveButton);
  row.append(actionCell);
  return row;
};

const renderApplications = () => {
  const selectedStatus = applicationFilter.value;
  const search = applicationSearch.value.trim().toLowerCase();
  const filtered = applications.filter(application => {
    if (selectedStatus !== 'all' && application.review_status !== selectedStatus) return false;
    if (!search) return true;
    const searchable = [
      application.applicant_name,
      application.applicant_email,
      application.applicant_phone,
      application.application_type,
      application.membership_plan,
      application.athlete_id,
      application.source_form_key,
      JSON.stringify(application.answers)
    ].join(' ').toLowerCase();
    return searchable.includes(search);
  });

  applicationBody.replaceChildren(...filtered.map(renderApplication));
  const emptyMessage = document.querySelector('#admin-applications-empty');
  emptyMessage.hidden = filtered.length > 0;
  emptyMessage.textContent = applications.length
    ? 'No applications match the selected filters.'
    : 'No membership applications have synced yet.';
  document.querySelector('#admin-application-count').textContent = String(applications.length);
  document.querySelector('#admin-pending-count').textContent = String(
    applications.filter(application => application.review_status === 'pending').length
  );
  document.querySelector('#admin-payment-count').textContent = String(
    applications.filter(application => application.payment_status === 'unverified').length
  );
  const membershipCounts = countMembershipStatuses(applications);
  document.querySelector('#admin-active-annual-count').textContent = String(membershipCounts.annual);
  document.querySelector('#admin-active-one-time-count').textContent = String(membershipCounts.oneTime);
  document.querySelector('#admin-inactive-membership-count').textContent = String(membershipCounts.none);
};

const reviewAthleteClaim = async (claim, decision, notes, button) => {
  button.disabled = true;
  try {
    const { error } = await supabase.rpc('admin_review_member_athlete_claim', {
      target_claim_id: claim.id,
      decision,
      reviewer_notes: notes
    });
    if (error) throw new Error(error.message);
    showNotice(`Athlete ID request ${decision}.`, 'success');
  } catch (error) {
    showNotice(`Could not review this Athlete ID request: ${getErrorMessage(error)}`, 'error');
    button.disabled = false;
    return;
  }
  try {
    await loadAdminData();
  } catch (error) {
    showNotice(`Claim review saved, but the lists could not be refreshed: ${getErrorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
};

const renderClaim = claim => {
  const card = document.createElement('article');
  card.className = 'admin-claim-card';
  const profile = memberProfiles.get(claim.claimant_user_id);
  const heading = document.createElement('div');
  const memberName = document.createElement('strong');
  memberName.textContent = profile?.display_name || 'Member account';
  const username = document.createElement('small');
  username.textContent = profile?.username ? `@${profile.username}` : claim.claimant_user_id;
  heading.append(memberName, username);

  const details = document.createElement('p');
  details.textContent = `Athlete ID ${claim.source_athlete_id} · Submitted ${formatDate(claim.created_at)}`;
  const evidence = document.createElement('p');
  evidence.className = 'admin-claim-evidence';
  evidence.textContent = claim.evidence || 'No evidence was provided.';

  const lookup = new URL('athlete-profile.html', siteRoot);
  lookup.searchParams.set('athlete', `id:${claim.source_athlete_id}`);
  const lookupLink = document.createElement('a');
  lookupLink.href = lookup.href;
  lookupLink.target = '_blank';
  lookupLink.rel = 'noopener noreferrer';
  lookupLink.textContent = 'Check official profile ↗';

  const status = document.createElement('span');
  status.className = `admin-status-pill ${claim.status}`;
  status.textContent = claim.status.replace('_', ' ');
  card.append(heading, details, evidence, lookupLink, status);

  if (claim.status === 'pending') {
    const notes = document.createElement('textarea');
    notes.rows = 2;
    notes.maxLength = 1000;
    notes.placeholder = 'Review note (optional)';
    notes.setAttribute('aria-label', `Review notes for Athlete ID ${claim.source_athlete_id}`);
    const actions = document.createElement('div');
    actions.className = 'admin-claim-actions';
    const approveButton = document.createElement('button');
    approveButton.className = 'admin-save-button';
    approveButton.type = 'button';
    approveButton.textContent = 'Approve';
    approveButton.addEventListener('click', () =>
      reviewAthleteClaim(claim, 'approved', notes.value.trim(), approveButton)
    );
    const rejectButton = document.createElement('button');
    rejectButton.className = 'admin-reject-button';
    rejectButton.type = 'button';
    rejectButton.textContent = 'Reject';
    rejectButton.addEventListener('click', () =>
      reviewAthleteClaim(claim, 'rejected', notes.value.trim(), rejectButton)
    );
    actions.append(approveButton, rejectButton);
    card.append(notes, actions);
  } else if (claim.review_notes) {
    const reviewNotes = document.createElement('p');
    reviewNotes.className = 'admin-review-note';
    reviewNotes.textContent = `Review note: ${claim.review_notes}`;
    card.append(reviewNotes);
  }
  return card;
};

const renderGeneratedAthleteId = link => {
  const card = document.createElement('article');
  card.className = 'admin-generated-athlete-id';
  const profile = memberProfiles.get(link.member_user_id);
  const athleteId = document.createElement('strong');
  athleteId.textContent = link.source_athlete_id;
  const memberName = document.createElement('span');
  memberName.textContent = profile?.display_name || 'Member account';
  const issuedDate = document.createElement('small');
  issuedDate.textContent = `Issued ${formatDate(link.created_at)}`;
  card.append(athleteId, memberName, issuedDate);
  return card;
};

const renderAdminDashboardContent = async () => {
  const seasonLabel = document.querySelector('#admin-dashboard-season');
  const rankingCount = document.querySelector('#admin-dashboard-ranking-count');
  const eventCount = document.querySelector('#admin-dashboard-event-count');
  const rankingPreview = document.querySelector('#admin-dashboard-ranking-preview');
  const eventPreview = document.querySelector('#admin-dashboard-event-preview');

  try {
    const content = await loadDashboardContent(supabase);
    const totalRankingRows = content.categories.reduce((total, category) => total + category.rows.length, 0);
    seasonLabel.textContent = content.season?.title || 'Not synced';
    rankingCount.textContent = String(totalRankingRows);
    eventCount.textContent = String(content.events.length);
    rankingPreview.replaceChildren();
    if (!content.categories.length) {
      rankingPreview.append(createAdminDataMessage('No public rankings are available yet. Apply the dashboard sync migration, then sync website data.'));
    } else {
      content.categories.forEach(category => {
        const card = document.createElement('article');
        card.className = 'admin-dashboard-data-item';
        const heading = document.createElement('strong');
        heading.textContent = category.title;
        const list = document.createElement('ol');
        const rankIndex = category.headers.findIndex(header => header.toLowerCase() === 'rank');
        const nameIndex = category.headers.findIndex(header => header.toLowerCase() === 'name');
        const pointsIndex = category.headers.findIndex(header => header.toLowerCase().startsWith('total points'));
        category.rows.slice(0, 5).forEach((row, index) => {
          const item = document.createElement('li');
          const rank = row[rankIndex] || String(index + 1);
          const name = row[nameIndex] || 'Unknown athlete';
          const points = pointsIndex >= 0 && row[pointsIndex] ? ` · ${row[pointsIndex]} pts` : '';
          item.textContent = `${rank}. ${name}${points}`;
          list.append(item);
        });
        card.append(heading, list);
        rankingPreview.append(card);
      });
    }

    eventPreview.replaceChildren();
    if (!content.events.length) {
      eventPreview.append(createAdminDataMessage('No published upcoming events are available.'));
    } else {
      content.events.slice(0, 8).forEach(event => {
        const card = document.createElement('article');
        card.className = 'admin-dashboard-data-item';
        const heading = document.createElement('strong');
        heading.textContent = event.name;
        const details = document.createElement('p');
        details.textContent = [
          event.start_date || 'Date to be announced',
          event.location
        ].filter(Boolean).join(' · ');
        card.append(heading, details);
        eventPreview.append(card);
      });
    }
    dashboardDataStatus.textContent = totalRankingRows || content.events.length
      ? `Loaded ${totalRankingRows} ranking entries and ${content.events.length} published upcoming events.`
      : 'No dashboard data has synced yet. Apply the dashboard sync migration, then select “Sync website data”.';
    return true;
  } catch (error) {
    seasonLabel.textContent = 'Unavailable';
    rankingCount.textContent = '—';
    eventCount.textContent = '—';
    rankingPreview.replaceChildren(createAdminDataMessage('Ranking data could not be loaded.'));
    eventPreview.replaceChildren(createAdminDataMessage('Event data could not be loaded.'));
    dashboardDataStatus.textContent = `Dashboard data could not be loaded: ${getErrorMessage(error)}`;
    return false;
  }
};

const createAdminDataMessage = message => {
  const paragraph = document.createElement('p');
  paragraph.className = 'admin-dashboard-data-empty';
  paragraph.textContent = message;
  return paragraph;
};

const setEventStatus = (message, kind = 'info') => {
  eventStatus.textContent = message;
  eventStatus.className = `member-account-notice ${kind}`;
};

const dateTimeForInput = value => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
};

const dateTimeFromInput = value => value ? new Date(`${value}:00+08:00`).toISOString() : null;

const safeHttpsUrl = (value, label) => {
  if (!value) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error(`${label} must be a valid https:// URL.`);
  }
  if (url.protocol !== 'https:') throw new Error(`${label} must use https://.`);
  return url.href;
};

const clearAdminEventForm = () => {
  eventForm.reset();
  eventForm.elements.id.value = '';
  eventForm.elements.publication_status.value = 'draft';
  document.querySelector('#admin-event-save').textContent = 'Save event';
};

const populateAdminEventForm = event => {
  eventForm.elements.id.value = event.id;
  eventForm.elements.name.value = event.name;
  eventForm.elements.slug.value = event.slug;
  eventForm.elements.location.value = event.location || '';
  eventForm.elements.category.value = event.category || '';
  eventForm.elements.entry_fee.value = event.entry_fee ?? '';
  eventForm.elements.start_date.value = event.start_date || '';
  eventForm.elements.end_date.value = event.end_date || '';
  eventForm.elements.registration_opens_at.value = dateTimeForInput(event.registration_opens_at);
  eventForm.elements.registration_closes_at.value = dateTimeForInput(event.registration_closes_at);
  eventForm.elements.featured_image_path.value = event.featured_image_path || '';
  eventForm.elements.external_url.value = event.external_url || '';
  eventForm.elements.publication_status.value = event.publication_status;
  eventForm.elements.description.value = event.description || '';
  document.querySelector('#admin-event-save').textContent = 'Update event';
  eventForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

const renderManagedEvent = event => {
  const card = document.createElement('article');
  card.className = 'admin-event-item';
  const details = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = event.name;
  const meta = document.createElement('p');
  meta.textContent = [
    event.publication_status,
    event.category || 'Uncategorized',
    event.start_date || 'Date not set',
    event.entry_fee == null ? 'Entry fee not set' : `Entry fee ${new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' }).format(Number(event.entry_fee))}`,
    event.registration_opens_at ? `Registration opens ${dateTimeForInput(event.registration_opens_at).replace('T', ' ')}` : 'Registration dates not set'
  ].join(' · ');
  details.append(title, meta);

  const actions = document.createElement('div');
  actions.className = 'admin-event-actions';
  if (event.publication_status === 'published') {
    const publicLink = document.createElement('a');
    publicLink.href = new URL(`../event.html?slug=${encodeURIComponent(event.slug)}`, window.location.href).href;
    publicLink.target = '_blank';
    publicLink.rel = 'noopener noreferrer';
    publicLink.textContent = 'View';
    actions.append(publicLink);
  }
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.className = 'member-secondary-button';
  edit.textContent = 'Edit';
  edit.addEventListener('click', () => populateAdminEventForm(event));
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.className = 'admin-reject-button';
  remove.textContent = 'Delete';
  remove.addEventListener('click', async () => {
    if (!window.confirm(`Permanently delete "${event.name}" and its registrations?`)) return;
    remove.disabled = true;
    try {
      const { error } = await supabase.from('events').delete().eq('id', event.id);
      if (error) throw new Error(error.message);
      if (registrationSelect.value === event.id) {
        registrationSelect.value = '';
        currentRegistrations = [];
        renderRegistrations();
      }
      try {
        await loadAdminEvents();
        setEventStatus('Event and its registrations deleted.', 'success');
      } catch (error) {
        setEventStatus(`Event deleted, but the event list could not be refreshed: ${getErrorMessage(error)}`, 'error');
      }
    } catch (error) {
      setEventStatus(`Could not delete the event: ${getErrorMessage(error)}`, 'error');
    } finally {
      remove.disabled = false;
    }
  });
  actions.append(edit, remove);
  card.append(details, actions);
  return card;
};

const renderRegistrationStats = () => {
  const activeRegistrations = currentRegistrations.filter(
    registration => registration.status === 'registered'
  );
  const regions = new Set(activeRegistrations
    .map(registration => registration.participant_region)
    .filter(region => region && region !== 'Unspecified'));
  document.querySelector('#admin-registration-athlete-count').textContent = String(
    new Set(activeRegistrations.map(registration => registration.source_athlete_id)).size
  );
  document.querySelector('#admin-registration-region-count').textContent = String(regions.size);
  document.querySelector('#admin-registration-paid-count').textContent = String(
    activeRegistrations.filter(registration => registration.payment_status === 'paid').length
  );
  document.querySelector('#admin-registration-unpaid-count').textContent = String(
    activeRegistrations.filter(registration => registration.payment_status !== 'paid').length
  );
};

const saveRegistrationPayment = async (registration, paymentStatus, button, memberNames) => {
  button.disabled = true;
  try {
    const { error } = await supabase.rpc('admin_update_event_registration_payment', {
      target_registration_id: registration.id,
      new_payment_status: paymentStatus
    });
    if (error) throw new Error(error.message);
    registration.payment_status = paymentStatus;
    renderRegistrations(memberNames);
    setEventStatus('Registration payment status updated.', 'success');
  } catch (error) {
    setEventStatus(`Could not update payment status: ${getErrorMessage(error)}`, 'error');
    button.disabled = false;
  }
};

const renderRegistrations = memberNames => {
  registrationBody.replaceChildren();
  currentRegistrations.forEach(registration => {
    const row = document.createElement('tr');
    row.append(createCell(formatDate(registration.registered_at)));
    row.append(createCell(registration.source_athlete_id));

    const participantCell = document.createElement('td');
    const participantDetails = document.createElement('details');
    const participantSummary = document.createElement('summary');
    participantSummary.textContent = `${registration.participant_name} · ${registration.division.replace(/_/g, ' ')}`;
    participantDetails.append(participantSummary);
    const participantInfo = document.createElement('p');
    participantInfo.textContent = [
      `Address: ${registration.participant_address}`,
      `Region: ${registration.participant_region || 'Not recorded'}`,
      `Home break: ${registration.participant_home_break || '—'}`,
      `Date of birth: ${registration.participant_birth_date}`,
      `Gender: ${registration.participant_gender}`,
      `Contact: ${registration.participant_contact_number}`,
      `Email: ${registration.participant_email}`,
      `Shirt size: ${registration.participant_shirt_size}`
    ].join('\n');
    participantDetails.append(participantInfo);

    const documents = document.createElement('div');
    documents.className = 'admin-registration-documents';
    [
      ['Age proof', registration.age_proof_path],
      ['Minor waiver', registration.minor_waiver_path]
    ].filter(([, path]) => path).forEach(([label, path]) => {
      const linkButton = document.createElement('button');
      linkButton.type = 'button';
      linkButton.className = 'member-secondary-button';
      linkButton.textContent = `View ${label}`;
      linkButton.addEventListener('click', async () => {
        linkButton.disabled = true;
        try {
          const { data, error } = await supabase.storage
            .from('event-registration-documents')
            .createSignedUrl(path, 60);
          if (error) throw new Error(error.message);
          window.open(data.signedUrl, '_blank', 'noopener,noreferrer');
        } catch (error) {
          setEventStatus(`Could not open ${label.toLowerCase()}: ${getErrorMessage(error)}`, 'error');
        } finally {
          linkButton.disabled = false;
        }
      });
      documents.append(linkButton);
    });
    participantDetails.append(documents);
    participantCell.append(participantDetails);
    row.append(participantCell);
    row.append(createCell(registration.participant_region || 'Not recorded'));
    row.append(createCell(new Intl.NumberFormat('en-PH', {
      style: 'currency',
      currency: 'PHP'
    }).format(Number(registration.entry_fee_amount || 0))));

    const profileCell = document.createElement('td');
    const profileLink = document.createElement('a');
    profileLink.href = new URL(`../athlete-profile.html?athlete=${encodeURIComponent(registration.athlete_profile_key)}`, window.location.href).href;
    profileLink.target = '_blank';
    profileLink.rel = 'noopener noreferrer';
    profileLink.textContent = 'View profile';
    profileCell.append(profileLink);
    row.append(profileCell);

    const memberUserId = document.createElement('td');
    memberUserId.textContent = memberNames?.get(registration.member_user_id) || registration.member_user_id;
    row.append(memberUserId);

    const paymentCell = document.createElement('td');
    const registrationStatus = document.createElement('span');
    registrationStatus.textContent = registration.status;
    const paymentSelect = document.createElement('select');
    paymentSelect.setAttribute('aria-label', `Payment status for ${registration.participant_name}`);
    [
      ['unpaid', 'Unpaid'],
      ['paid', 'Paid']
    ].forEach(([value, label]) => paymentSelect.append(
      createOption(value, label, registration.payment_status || 'unpaid')
    ));
    const paymentButton = document.createElement('button');
    paymentButton.type = 'button';
    paymentButton.className = 'admin-save-button';
    paymentButton.textContent = 'Save payment';
    paymentButton.addEventListener('click', () =>
      saveRegistrationPayment(registration, paymentSelect.value, paymentButton, memberNames)
    );
    paymentCell.append(registrationStatus, paymentSelect, paymentButton);
    row.append(paymentCell);
    registrationBody.append(row);
  });
  renderRegistrationStats();
  registrationEmpty.hidden = currentRegistrations.length > 0;
  registrationEmpty.textContent = currentRegistrations.length
    ? ''
    : 'No registrations have been recorded for this event.';
  exportRegistrationsButton.disabled = currentRegistrations.length === 0;
};

const loadAdminRegistrations = async eventId => {
  if (!eventId) {
    currentRegistrations = [];
    renderRegistrations();
    return;
  }
  const { data, error } = await supabase
    .from('event_registrations')
    .select('id, member_user_id, source_athlete_id, athlete_profile_key, participant_name, participant_address, participant_region, participant_home_break, participant_birth_date, participant_gender, participant_contact_number, participant_email, participant_shirt_size, division, age_proof_path, minor_waiver_path, entry_fee_amount, payment_status, registered_at, status')
    .eq('event_id', eventId)
    .order('registered_at', { ascending: false });
  if (error) throw new Error(`Could not load event registrations: ${error.message}`);
  currentRegistrations = data || [];
  const userIds = [...new Set(currentRegistrations.map(registration => registration.member_user_id))];
  const memberNames = new Map();
  if (userIds.length) {
    const { data: profiles, error: profilesError } = await supabase
      .from('member_profiles')
      .select('user_id, display_name')
      .in('user_id', userIds);
    if (profilesError) throw new Error(`Could not load registered member names: ${profilesError.message}`);
    profiles.forEach(profile => memberNames.set(profile.user_id, profile.display_name));
  }
  renderRegistrations(memberNames);
};

const loadAdminEvents = async () => {
  const selectedEventId = registrationSelect.value;
  const { data, error } = await supabase
    .from('events')
    .select('id, name, slug, description, location, start_date, end_date, category, entry_fee, featured_image_path, external_url, publication_status, registration_opens_at, registration_closes_at, source_type')
    .order('updated_at', { ascending: false });
  if (error) throw new Error(`Could not load events. Apply migrations 008 and 009 if this is a new database: ${error.message}`);
  managedEvents = data || [];
  eventList.replaceChildren(...managedEvents.map(renderManagedEvent));
  registrationSelect.replaceChildren(new Option('Select an event', ''));
  managedEvents.forEach(event => registrationSelect.append(new Option(event.name, event.id)));
  if (managedEvents.some(event => event.id === selectedEventId)) {
    registrationSelect.value = selectedEventId;
    await loadAdminRegistrations(selectedEventId);
  } else {
    currentRegistrations = [];
    renderRegistrations();
  }
  renderApplications();
  setEventStatus(`${managedEvents.length} events loaded.`, 'success');
};

const saveAdminEvent = async event => {
  event.preventDefault();
  const button = document.querySelector('#admin-event-save');
  const values = eventForm.elements;
  const slug = values.slug.value.trim();
  const entryFee = Number(values.entry_fee.value);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    setEventStatus('Use a lowercase event slug with words separated by hyphens.', 'error');
    return;
  }
  if (values.registration_opens_at.value && !values.registration_closes_at.value
      || values.registration_closes_at.value && !values.registration_opens_at.value) {
    setEventStatus('Set both registration opening and closing times, or leave both empty.', 'error');
    return;
  }
  if (values.registration_opens_at.value
      && new Date(`${values.registration_opens_at.value}:00+08:00`)
        >= new Date(`${values.registration_closes_at.value}:00+08:00`)) {
    setEventStatus('Registration must close after it opens.', 'error');
    return;
  }
  if (values.start_date.value && values.end_date.value && values.end_date.value < values.start_date.value) {
    setEventStatus('The event end date must be on or after its start date.', 'error');
    return;
  }
  if (!values.entry_fee.value || !Number.isFinite(entryFee) || entryFee < 0) {
    setEventStatus('Enter a non-negative entry fee in PHP for this event.', 'error');
    return;
  }

  let featuredImage;
  let externalUrl;
  try {
    featuredImage = safeHttpsUrl(values.featured_image_path.value.trim(), 'Banner image');
    externalUrl = safeHttpsUrl(values.external_url.value.trim(), 'External information link');
  } catch (error) {
    setEventStatus(getErrorMessage(error), 'error');
    return;
  }

  const record = {
    name: values.name.value.trim(),
    slug,
    description: values.description.value.trim(),
    location: values.location.value.trim(),
    start_date: values.start_date.value || null,
    end_date: values.end_date.value || null,
    category: values.category.value.trim(),
    entry_fee: entryFee,
    featured_image_path: featuredImage,
    external_url: externalUrl,
    publication_status: values.publication_status.value,
    registration_opens_at: dateTimeFromInput(values.registration_opens_at.value),
    registration_closes_at: dateTimeFromInput(values.registration_closes_at.value),
    timezone: 'Asia/Manila',
    source_type: 'admin'
  };
  button.disabled = true;
  try {
    const existingId = values.id.value;
    const result = existingId
      ? await supabase.from('events').update(record).eq('id', existingId).select('id').single()
      : await supabase.from('events').insert(record).select('id').single();
    if (result.error) throw new Error(result.error.message);
    clearAdminEventForm();
    setEventStatus(existingId ? 'Event updated.' : 'Event created.', 'success');
    try {
      await loadAdminEvents();
    } catch (error) {
      setEventStatus(`Event saved, but the event list could not be refreshed: ${getErrorMessage(error)}`, 'error');
    }
  } catch (error) {
    setEventStatus(`Could not save event: ${getErrorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
};

const exportAdminRegistrations = () => {
  const event = managedEvents.find(item => item.id === registrationSelect.value);
  if (!event || !currentRegistrations.length) return;
  const rows = [
    ['Event', 'Athlete ID', 'Athlete profile key', 'Member user ID', 'Participant name', 'Address', 'Region', 'Home break', 'Date of birth', 'Gender', 'Contact number', 'Email', 'Shirt size', 'Division', 'Entry fee (PHP)', 'Payment status', 'Registered at', 'Status'],
    ...currentRegistrations.map(registration => [
      event.name,
      registration.source_athlete_id,
      registration.athlete_profile_key,
      registration.member_user_id,
      registration.participant_name,
      registration.participant_address,
      registration.participant_region,
      registration.participant_home_break,
      registration.participant_birth_date,
      registration.participant_gender,
      registration.participant_contact_number,
      registration.participant_email,
      registration.participant_shirt_size,
      registration.division,
      registration.entry_fee_amount,
      registration.payment_status,
      registration.registered_at,
      registration.status
    ])
  ];
  const csv = rows.map(row => row.map(value => {
    const safeValue = String(value ?? '').replace(/^[=+\-@]/, "'$&");
    return `"${safeValue.replace(/"/g, '""')}"`;
  }).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${event.slug}-registrations.csv`;
  link.click();
  URL.revokeObjectURL(url);
};

const setContentStatus = (message, kind = 'info') => {
  contentStatus.textContent = message;
  contentStatus.className = `member-account-notice ${kind}`;
};

const loadPageContent = async () => {
  const pagePath = pageContentSelect.value;
  if (!pagePath) {
    pageContentEditor.replaceChildren();
    return;
  }
  const { data, error } = await supabase
    .from('site_page_content')
    .select('content_html')
    .eq('page_path', pagePath)
    .maybeSingle();
  if (error) throw new Error(`Could not load page content: ${error.message}`);
  pageContentEditor.innerHTML = sanitizeRichContent(data?.content_html || '');
};

const renderCmsArticle = article => {
  const item = document.createElement('article');
  item.className = 'admin-article-item';
  const details = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = article.title;
  const meta = document.createElement('small');
  meta.textContent = `${article.publication_status} · ${article.category || 'Uncategorized'} · ${article.slug}`;
  details.append(title, meta);
  const edit = document.createElement('button');
  edit.type = 'button';
  edit.textContent = 'Edit';
  edit.addEventListener('click', () => {
    articleForm.elements.id.value = article.id;
    articleForm.elements.title.value = article.title || '';
    articleForm.elements.slug.value = article.slug || '';
    articleForm.elements.category.value = article.category || '';
    articleForm.elements.summary.value = article.summary || '';
    articleForm.elements.featured_image_path.value = article.featured_image_path || '';
    document.querySelector('#admin-article-editor').innerHTML = sanitizeRichContent(article.content || '');
    document.querySelector('#admin-article-form button[type="submit"]').textContent = 'Update and publish';
    articleForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  const preview = document.createElement('a');
  preview.href = new URL(`news.html?story=${encodeURIComponent(article.slug)}`, siteRoot).href;
  preview.target = '_blank';
  preview.rel = 'noopener noreferrer';
  preview.textContent = 'Preview';
  item.append(details, edit, preview);
  return item;
};

const loadCmsArticles = async () => {
  const { data, error } = await supabase
    .from('news_articles')
    .select('id, title, slug, summary, content, featured_image_path, category, author_name, published_at, publication_status, updated_at')
    .order('updated_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(`Could not load blog articles: ${error.message}`);
  newsArticles = data || [];
  articleList.replaceChildren(...newsArticles.map(renderCmsArticle));
};

const loadAdminContent = async () => {
  contentStatus.textContent = 'Loading page content and articles…';
  if (!pageContentSelect.options.length) {
    cmsPublicPages.forEach(([path, label]) => {
      pageContentSelect.append(createOption(path, `${label} (${path})`, cmsPublicPages[0][0]));
    });
  }
  await Promise.all([loadPageContent(), loadCmsArticles()]);
  setContentStatus(`${newsArticles.length} blog articles loaded. Page content publishes immediately.`, 'success');
};

const uploadCmsImage = async file => {
  if (!file) throw new Error('Choose an image to upload.');
  const extensions = new Map([
    ['image/jpeg', 'jpg'],
    ['image/png', 'png'],
    ['image/webp', 'webp']
  ]);
  const extension = extensions.get(file.type);
  if (!extension) throw new Error('Images must be JPG, PNG, or WebP.');
  if (file.size > 8 * 1024 * 1024) throw new Error('Images must be 8 MB or smaller.');
  const path = `${currentAdminUser.id}/${crypto.randomUUID()}.${extension}`;
  const { error } = await supabase.storage.from('site-content-images').upload(path, file, {
    contentType: file.type,
    upsert: false
  });
  if (error) throw new Error(`Could not upload image: ${error.message}`);
  const { data } = supabase.storage.from('site-content-images').getPublicUrl(path);
  if (!data?.publicUrl) throw new Error('The image uploaded, but its public URL could not be created.');
  return data.publicUrl;
};

const uploadEditorImage = async (input, editor, coverInput = null) => {
  const file = input.files?.[0];
  if (!file) return;
  input.disabled = true;
  try {
    const url = await uploadCmsImage(file);
    if (coverInput) {
      coverInput.value = url;
    } else {
      editor.focus();
      document.execCommand('insertImage', false, url);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    }
    setContentStatus('Image uploaded.', 'success');
  } catch (error) {
    setContentStatus(getErrorMessage(error), 'error');
  } finally {
    input.value = '';
    input.disabled = false;
  }
};

const savePageContent = async event => {
  event.preventDefault();
  const pagePath = pageContentSelect.value;
  if (!pagePath) {
    setContentStatus('Select a public page first.', 'error');
    return;
  }
  const content = sanitizeRichContent(pageContentEditor.innerHTML);
  const button = pageContentForm.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    if (!content.trim()) {
      const { error } = await supabase.from('site_page_content').delete().eq('page_path', pagePath);
      if (error) throw new Error(error.message);
      pageContentEditor.replaceChildren();
      setContentStatus('Page content block cleared.', 'success');
    } else {
      const { error } = await supabase.from('site_page_content').upsert({
        page_path: pagePath,
        content_html: content,
        updated_by: currentAdminUser.id
      }, { onConflict: 'page_path' });
      if (error) throw new Error(error.message);
      pageContentEditor.innerHTML = content;
      setContentStatus('Page content published immediately.', 'success');
    }
  } catch (error) {
    setContentStatus(`Could not publish page content: ${getErrorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
};

const clearCmsArticleForm = () => {
  articleForm.reset();
  articleForm.elements.id.value = '';
  document.querySelector('#admin-article-editor').replaceChildren();
  document.querySelector('#admin-article-form button[type="submit"]').textContent = 'Publish article';
};

const saveCmsArticle = async event => {
  event.preventDefault();
  const values = articleForm.elements;
  const slug = values.slug.value.trim();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    setContentStatus('Use a lowercase article slug with words separated by hyphens.', 'error');
    return;
  }
  const content = sanitizeRichContent(document.querySelector('#admin-article-editor').innerHTML);
  if (!content.trim()) {
    setContentStatus('Add article content before publishing.', 'error');
    return;
  }
  let coverImage;
  try {
    coverImage = safeHttpsUrl(values.featured_image_path.value.trim(), 'Cover image');
  } catch (error) {
    setContentStatus(getErrorMessage(error), 'error');
    return;
  }

  const existingArticle = newsArticles.find(article => article.id === values.id.value);
  const record = {
    title: values.title.value.trim(),
    slug,
    summary: values.summary.value.trim(),
    content,
    featured_image_path: coverImage,
    category: values.category.value.trim(),
    author_profile_id: currentAdminUser.id,
    author_name: 'UPSA',
    published_at: existingArticle?.published_at || new Date().toISOString(),
    publication_status: 'published',
    external_source_url: existingArticle?.external_source_url || null
  };
  const button = articleForm.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    const result = values.id.value
      ? await supabase.from('news_articles').update(record).eq('id', values.id.value)
      : await supabase.from('news_articles').insert(record);
    if (result.error) throw new Error(result.error.message);
    clearCmsArticleForm();
    await loadCmsArticles();
    setContentStatus('Article published immediately.', 'success');
  } catch (error) {
    setContentStatus(`Could not publish article: ${getErrorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
};

const loadAdminData = async () => {
  showNotice('Loading administration records…');
  const [applicationsResult, claimsResult, generatedIdsResult] = await Promise.all([
    supabase
      .from('membership_applications')
      .select('id, external_submission_id, source_form_key, submitted_at, applicant_name, applicant_email, applicant_phone, application_type, membership_plan, athlete_id, review_status, payment_status, review_notes, one_time_event_id, answers')
      .order('submitted_at', { ascending: false })
      .limit(500),
    supabase
      .from('member_athlete_profile_claims')
      .select('id, claimant_user_id, source_athlete_id, evidence, status, review_notes, created_at')
      .order('created_at', { ascending: false })
      .limit(500),
    supabase
      .from('member_athlete_profile_links')
      .select('member_user_id, source_athlete_id, created_at')
      .eq('identity_type', 'new')
      .order('created_at', { ascending: false })
  ]);
  if (applicationsResult.error) throw new Error(applicationsResult.error.message);
  if (claimsResult.error) throw new Error(claimsResult.error.message);
  if (generatedIdsResult.error) throw new Error(generatedIdsResult.error.message);

  applications = applicationsResult.data || [];
  athleteClaims = claimsResult.data || [];
  const generatedAthleteIds = generatedIdsResult.data || [];
  const userIds = [...new Set([
    ...athleteClaims.map(claim => claim.claimant_user_id),
    ...generatedAthleteIds.map(link => link.member_user_id)
  ])];
  memberProfiles = new Map();
  if (userIds.length) {
    const userIdGroups = [];
    for (let index = 0; index < userIds.length; index += 50) {
      userIdGroups.push(userIds.slice(index, index + 50));
    }
    const profileResults = await Promise.all(userIdGroups.map(userIdGroup =>
      supabase
        .from('member_profiles')
        .select('user_id, username, display_name')
        .in('user_id', userIdGroup)
    ));
    profileResults.forEach(({ data, error }) => {
      if (error) throw new Error(error.message);
      (data || []).forEach(profile => memberProfiles.set(profile.user_id, profile));
    });
  }

  renderApplications();
  claimsList.replaceChildren(...athleteClaims.map(renderClaim));
  document.querySelector('#admin-claims-empty').hidden = athleteClaims.length > 0;
  generatedAthleteIdsList.replaceChildren(...generatedAthleteIds.map(renderGeneratedAthleteId));
  document.querySelector('#admin-generated-athlete-ids-empty').hidden = generatedAthleteIds.length > 0;
  document.querySelector('#admin-claim-count').textContent = String(
    athleteClaims.filter(claim => claim.status === 'pending').length
  );
  await renderAdminDashboardContent();
  showNotice(
    `Loaded ${applications.length} applications, ${athleteClaims.length} Athlete ID requests, and ${generatedAthleteIds.length} new Athlete IDs.`,
    'success'
  );
};

const syncWebsiteData = async trigger => {
  dashboardDataSyncButton.disabled = true;
  dashboardDataStatus.textContent = 'Preparing website rankings and events…';
  showNotice(trigger === 'automatic'
    ? 'Automatically syncing website rankings and events…'
    : 'Preparing website rankings and events…');

  try {
    const seasons = await window.upsaRankingsReady;
    if (!Array.isArray(seasons)) throw new Error('The local rankings source could not be loaded.');
    const results = await syncDashboardContent(supabase, seasons, message => {
      dashboardDataStatus.textContent = message;
      showNotice(message);
    });
    const previewLoaded = await renderAdminDashboardContent();
    const rankingRows = results.reduce(
      (total, result) => total + Number(result?.ranking_entries_synced || 0),
      0
    );
    const eventRows = results.reduce(
      (total, result) => total + Number(result?.events_synced || 0),
      0
    );
    dashboardDataStatus.textContent = previewLoaded
      ? `Sync complete: ${rankingRows} ranking entries and ${eventRows} event listings processed.`
      : `Sync RPCs completed (${rankingRows} ranking entries and ${eventRows} events), but the dashboard preview could not be refreshed.`;
    showNotice(
      previewLoaded
        ? `${trigger === 'automatic' ? 'Website data synced automatically' : 'Public dashboard data synced successfully'}: ${rankingRows} ranking entries and ${eventRows} events.`
        : 'Dashboard data synced, but the admin preview could not be refreshed.',
      previewLoaded ? 'success' : 'error'
    );
    return previewLoaded;
  } catch (error) {
    const message = getErrorMessage(error);
    dashboardDataStatus.textContent = `Dashboard sync failed: ${message} Check that the dashboard sync migration ran in this website’s Supabase project and that this account has the admin role.`;
    showNotice(`Could not sync public dashboard data: ${message}`, 'error');
    return false;
  } finally {
    dashboardDataSyncButton.disabled = false;
  }
};

const showAdminDashboard = async user => {
  showNotice('Checking administrator access…');
  const { data: isAdmin, error } = await supabase.rpc('is_admin');
  if (error) throw new Error(`Could not verify administrator access: ${error.message}`);
  if (isAdmin !== true) {
    window.location.replace(homeUrl.href);
    return;
  }

  dashboard.hidden = false;
  document.body.classList.add('admin-authenticated');
  setAdminView('overview');
  currentAdminUser = user;
  document.querySelector('#admin-current-user').textContent = user.email || 'Signed in administrator';
  let recordLoadError = '';
  try {
    await loadAdminData();
  } catch (error) {
    recordLoadError = getErrorMessage(error);
  }
  const syncSucceeded = await syncWebsiteData('automatic');
  try {
    await loadAdminEvents();
  } catch (error) {
    setEventStatus(getErrorMessage(error), 'error');
  }
  try {
    await loadAdminContent();
  } catch (error) {
    setContentStatus(`Could not load content tools: ${getErrorMessage(error)}`, 'error');
  }
  if (recordLoadError) {
    const syncStatus = syncSucceeded
      ? 'Website data sync completed.'
      : dashboardDataStatus.textContent;
    showNotice(`Could not load administration records: ${recordLoadError}. ${syncStatus}`, 'error');
  }
};

const refreshAdminData = async button => {
  button.disabled = true;
  try {
    await loadAdminData();
    try {
      await loadAdminEvents();
    } catch (error) {
      setEventStatus(getErrorMessage(error), 'error');
    }
  } catch (error) {
    showNotice(`Could not refresh administration data: ${getErrorMessage(error)}`, 'error');
  } finally {
    button.disabled = false;
  }
};

if (!supabase) {
  window.location.replace(homeUrl.href);
} else {
  adminNavItems.forEach(item => {
    item.addEventListener('click', () => {
      setAdminView(item.dataset.adminView);
      if (item.dataset.adminView === 'events') {
        loadAdminEvents().catch(error => setEventStatus(getErrorMessage(error), 'error'));
      }
      if (item.dataset.adminView === 'content') {
        loadAdminContent().catch(error => setContentStatus(getErrorMessage(error), 'error'));
      }
    });
  });

  document.querySelector('#admin-signout').addEventListener('click', event => {
    signOutToHome(event.currentTarget);
  });

  dashboardDataRefreshButton.addEventListener('click', async () => {
    dashboardDataRefreshButton.disabled = true;
    const loaded = await renderAdminDashboardContent();
    if (!loaded) showNotice(`Could not refresh dashboard previews: ${dashboardDataStatus.textContent}`, 'error');
    else showNotice('Dashboard previews refreshed.', 'success');
    dashboardDataRefreshButton.disabled = false;
  });

  refreshAllButton.addEventListener('click', () => refreshAdminData(refreshAllButton));

  dashboardDataSyncButton.addEventListener('click', () => syncWebsiteData('manual'));
  eventForm.addEventListener('submit', saveAdminEvent);
  document.querySelector('#admin-event-clear').addEventListener('click', clearAdminEventForm);
  document.querySelector('#admin-refresh-events').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await loadAdminEvents();
    } catch (error) {
      setEventStatus(getErrorMessage(error), 'error');
    } finally {
      button.disabled = false;
    }
  });
  registrationSelect.addEventListener('change', () => {
    loadAdminRegistrations(registrationSelect.value)
      .catch(error => setEventStatus(getErrorMessage(error), 'error'));
  });
  exportRegistrationsButton.addEventListener('click', exportAdminRegistrations);
  pageContentSelect.addEventListener('change', () => {
    loadPageContent().catch(error => setContentStatus(getErrorMessage(error), 'error'));
  });
  pageContentForm.addEventListener('submit', savePageContent);
  document.querySelector('#admin-page-content-clear').addEventListener('click', () => {
    pageContentEditor.replaceChildren();
    savePageContent(new Event('submit', { cancelable: true }));
  });
  articleForm.addEventListener('submit', saveCmsArticle);
  document.querySelector('#admin-article-clear').addEventListener('click', clearCmsArticleForm);
  document.querySelector('#admin-refresh-content').addEventListener('click', async event => {
    const button = event.currentTarget;
    button.disabled = true;
    try {
      await loadAdminContent();
    } catch (error) {
      setContentStatus(`Could not refresh content: ${getErrorMessage(error)}`, 'error');
    } finally {
      button.disabled = false;
    }
  });
  document.querySelectorAll('[data-editor-command]').forEach(button => {
    button.addEventListener('click', () => {
      const editor = document.querySelector(`#${button.dataset.editorTarget}`);
      editor.focus();
      const value = button.dataset.editorCommand === 'createLink'
        ? window.prompt('Enter an HTTPS or mailto link URL:')
        : button.dataset.editorValue || null;
      if (button.dataset.editorCommand === 'createLink' && !value) return;
      document.execCommand(
        button.dataset.editorCommand,
        false,
        value
      );
    });
  });
  document.querySelector('#admin-page-image').addEventListener('change', event => {
    uploadEditorImage(event.currentTarget, pageContentEditor);
  });
  document.querySelector('#admin-article-image').addEventListener('change', event => {
    uploadEditorImage(event.currentTarget, document.querySelector('#admin-article-editor'));
  });
  document.querySelector('#admin-article-cover-upload').addEventListener('change', event => {
    uploadEditorImage(
      event.currentTarget,
      document.querySelector('#admin-article-editor'),
      document.querySelector('#admin-article-cover')
    );
  });

  document.querySelector('#admin-refresh').addEventListener('click', async () => {
    await refreshAdminData(document.querySelector('#admin-refresh'));
  });
  applicationFilter.addEventListener('change', renderApplications);
  applicationSearch.addEventListener('input', renderApplications);

  supabase.auth.getSession().then(({ data, error }) => {
    if (error) {
      showNotice(`Could not restore your sign-in: ${error.message}`, 'error');
      return;
    }
    if (!data.session?.user) {
      window.location.replace(homeUrl.href);
      return;
    }
    showAdminDashboard(data.session.user).catch(error => {
      showNotice(`Could not load the admin dashboard: ${getErrorMessage(error)}`, 'error');
    });
  }).catch(error => {
    showNotice(`Could not restore your sign-in: ${getErrorMessage(error)}`, 'error');
  });
}
