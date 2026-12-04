import { supabase } from './supabase/client.js';
import {
  getEligibleDivisions,
  isNationalTourEvent,
  getParticipantAge,
  registrationDivisions,
  registrationRegions
} from './registration-rules.js?v=registration-rules-20261205-1';
import { isMissingEventRegistrationSchema } from './registration-schema.js?v=registration-schema-20261205-1';

const form = document.querySelector('#registration-form');
const status = document.querySelector('#registration-status');
const eventSelect = document.querySelector('#registration-event');
const divisionSelect = document.querySelector('#registration-division');
const regionSelect = form.elements.participant_region;
const registrationTotal = document.querySelector('#registration-total');
const membershipStatus = document.querySelector('#registration-membership-status');
const birthDateInput = document.querySelector('#participant-birth-date');
const ageStatus = document.querySelector('#registration-age');
const waiverField = document.querySelector('#minor-waiver-field');
const authPanel = document.querySelector('#registration-auth');
const verificationPanel = document.querySelector('#registration-verify');
const setupPanel = document.querySelector('#registration-setup');
const completedPanel = document.querySelector('#registration-complete');
const requestedEventSlug = new URLSearchParams(window.location.search).get('event');
const timeZone = 'Asia/Manila';
const imageBucket = 'event-registration-documents';
const maxFileSize = 5 * 1024 * 1024;
const todayInManila = () => new Intl.DateTimeFormat('en-CA', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit'
}).format(new Date());
const allowedTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['application/pdf', 'pdf']
]);

let currentUser = null;
let events = [];
let registeredDivisions = new Map();
let activeEvent = null;
let activeAthlete = null;
let registrationBackendReady = true;
let activeMembershipValid = false;
let membershipCheckVersion = 0;

const registrationSetupMessage = 'Online registration is not active yet because the Supabase event registration and membership migrations are missing.';

const showStatus = (message, kind = 'info') => {
  status.textContent = message;
  status.className = `event-data-status${kind === 'info' ? '' : ` ${kind}`}`;
  status.hidden = !message;
};

const registrationState = event => {
  if (!event.registration_opens_at || !event.registration_closes_at) return 'unavailable';
  const now = Date.now();
  if (now < new Date(event.registration_opens_at).getTime()) return 'not-open';
  if (now >= new Date(event.registration_closes_at).getTime()) return 'closed';
  return 'open';
};

const formatFee = value => new Intl.NumberFormat('en-PH', {
  style: 'currency',
  currency: 'PHP'
}).format(Number(value));

const getAge = value => getParticipantAge(value, todayInManila());

const setDivisionOptions = age => {
  divisionSelect.replaceChildren(new Option(
    age === null ? 'Enter date of birth first' : 'Select one division',
    ''
  ));
  divisionSelect.disabled = age === null;
  waiverField.hidden = age === null || age > 18;
  waiverField.querySelector('input').required = age !== null && age <= 18;
  if (age === null) {
    ageStatus.textContent = 'Age divisions will appear after you enter your date of birth.';
    return;
  }

  const availableDivisions = new Set(getEligibleDivisions(age));

  registrationDivisions.forEach(([value, label]) => {
    if (availableDivisions.has(value)) divisionSelect.add(new Option(label, value));
  });
  ageStatus.textContent = age <= 18
    ? `Age ${age}: Junior and Open Longboard divisions only. Open Shortboard is not available to junior surfers.`
    : age >= 40
      ? `Age ${age}: Open divisions and Masters are available.`
      : `Age ${age}: Open divisions are available.`;
};

const getEventOptionLabel = event => {
  if (!registrationBackendReady) return `${event.name} — registration setup pending`;
  if (registeredDivisions.has(event.id)) return `${event.name} — one division already registered`;
  const state = registrationState(event);
  if (state === 'not-open') return `${event.name} — registration not yet open`;
  if (state === 'closed') return `${event.name} — registration closed`;
  if (state === 'unavailable') return `${event.name} — registration dates pending`;
  if (event.entry_fee == null) return `${event.name} — fee not set`;
  return `${event.name} — ${formatFee(event.entry_fee)}`;
};

const renderEvents = () => {
  eventSelect.replaceChildren(new Option('Select one event', ''));
  events.forEach(event => {
    const option = new Option(getEventOptionLabel(event), event.id);
    option.disabled = !registrationBackendReady
      || registrationState(event) !== 'open'
      || registeredDivisions.has(event.id)
      || event.entry_fee == null;
    option.dataset.slug = event.slug;
    eventSelect.add(option);
  });

  if (requestedEventSlug) {
    const selected = events.find(event => event.slug === requestedEventSlug);
    if (selected) eventSelect.value = selected.id;
  }
  updateSelectedEvent();
};

const updateSelectedEvent = async () => {
  const selectedEventId = eventSelect.value;
  const version = ++membershipCheckVersion;
  activeEvent = events.find(event => event.id === selectedEventId) || null;
  const submitButton = form.querySelector('[type="submit"]');
  activeMembershipValid = false;
  if (!registrationBackendReady) {
    submitButton.disabled = true;
    showStatus(registrationSetupMessage, 'error');
    registrationTotal.textContent = 'Unavailable';
    membershipStatus.textContent = '';
    return;
  }
  if (!activeEvent) {
    submitButton.disabled = true;
    registrationTotal.textContent = 'Select an event';
    membershipStatus.textContent = 'Membership is required only for National Tour events.';
    showStatus('');
    return;
  }
  registrationTotal.textContent = activeEvent.entry_fee == null
    ? 'Fee not set'
    : formatFee(activeEvent.entry_fee);
  if (registeredDivisions.has(activeEvent.id)) {
    submitButton.disabled = true;
    membershipStatus.textContent = '';
    showStatus('Only one division may be entered per event. MSB and JSB shortboard divisions cannot be entered together.', 'error');
  } else if (registrationState(activeEvent) !== 'open') {
    submitButton.disabled = true;
    membershipStatus.textContent = '';
    showStatus(`Registration for this event is ${registrationState(activeEvent).replace('-', ' ')}.`, 'error');
  } else if (activeEvent.entry_fee == null) {
    submitButton.disabled = true;
    membershipStatus.textContent = '';
    showStatus('The event registration fee has not been set. Please contact UPSA.', 'error');
  } else if (!currentUser || !activeAthlete) {
    submitButton.disabled = true;
    membershipStatus.textContent = isNationalTourEvent(activeEvent)
      ? 'Sign in and verify your athlete profile to check National Tour membership.'
      : 'Membership is required only for National Tour events.';
    showStatus('');
  } else if (!isNationalTourEvent(activeEvent)) {
    activeMembershipValid = true;
    submitButton.disabled = false;
    membershipStatus.textContent = 'Membership is not required for this event.';
    showStatus('');
  } else {
    submitButton.disabled = true;
    membershipStatus.textContent = 'Checking your UPSA membership…';
    showStatus('Checking National Tour membership…');
    try {
      const { data, error } = await supabase.rpc('get_my_event_membership_status', {
        target_event_id: activeEvent.id
      });
      if (version !== membershipCheckVersion || eventSelect.value !== selectedEventId) return;
      if (error) throw new Error(error.message);
      if (data?.status !== 'Active') {
        membershipStatus.textContent = 'No active membership for this National Tour event.';
        showStatus('An active Annual or event-specific One-Time Membership is required to register for a National Tour event.', 'error');
        return;
      }

      activeMembershipValid = true;
      membershipStatus.textContent = data.membership_type === 'Annual'
        ? `Active Annual Membership through ${data.valid_until}.`
        : 'Active One-Time Membership for this event.';
      submitButton.disabled = false;
      showStatus('');
    } catch (error) {
      if (version !== membershipCheckVersion || eventSelect.value !== selectedEventId) return;
      membershipStatus.textContent = 'Membership could not be verified.';
      showStatus(`Could not check membership: ${error instanceof Error ? error.message : String(error)}`, 'error');
    }
  }
};

const getAuthenticationReturnUrl = () => {
  const url = new URL(window.location.href);
  url.search = '';
  if (activeEvent) url.searchParams.set('event', activeEvent.slug);
  else if (requestedEventSlug) url.searchParams.set('event', requestedEventSlug);
  return url.href;
};

const loadSignedInState = async () => {
  if (!supabase) throw new Error('Registration is not configured. Please contact UPSA.');
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) throw new Error(`Could not check your sign-in: ${sessionError.message}`);
  currentUser = sessionData.session?.user || null;
  if (!currentUser) return;

  const { data: link, error: linkError } = await supabase
    .from('member_athlete_profile_links')
    .select('source_athlete_id, athlete_profile_key')
    .eq('member_user_id', currentUser.id)
    .maybeSingle();
  if (linkError) throw new Error(`Could not check athlete verification: ${linkError.message}`);
  activeAthlete = link;

  const { data: registrations, error: registrationsError } = await supabase
    .from('event_registrations')
    .select('event_id, division')
    .eq('member_user_id', currentUser.id)
    .eq('status', 'registered');
  if (registrationsError && isMissingEventRegistrationSchema(registrationsError)) {
    registrationBackendReady = false;
    return;
  }
  if (registrationsError) throw new Error(`Could not load your event registrations: ${registrationsError.message}`);
  registeredDivisions = new Map(registrations.map(registration => [
    registration.event_id,
    registration.division
  ]));
};

const loadEvents = async () => {
  const { data, error } = await supabase
    .from('events')
    .select('id, name, slug, category, location, start_date, end_date, entry_fee, registration_opens_at, registration_closes_at')
    .eq('publication_status', 'published')
    .order('start_date', { ascending: true, nullsFirst: false });
  if (error && isMissingEventRegistrationSchema(error)) {
    registrationBackendReady = false;
    events = [];
    renderEvents();
    return;
  }
  if (error) throw new Error(`Could not load events: ${error.message}`);
  events = data || [];
  renderEvents();
};

const getFileExtension = file => allowedTypes.get(file.type) || null;

const validateFile = (file, label) => {
  if (!file) throw new Error(`Choose a ${label} file.`);
  if (!getFileExtension(file)) throw new Error(`${label} must be a JPG, PNG, or PDF.`);
  if (file.size > maxFileSize) throw new Error(`${label} must be 5 MB or smaller.`);
};

const uploadDocument = async (eventId, kind, file) => {
  validateFile(file, kind === 'age-proof' ? 'valid ID or birth certificate' : 'signed minor waiver');
  const extension = getFileExtension(file);
  const fileName = `${kind}-${crypto.randomUUID().replace(/-/g, '')}.${extension}`;
  const path = `${currentUser.id}/${eventId}/${fileName}`;
  const { error } = await supabase.storage.from(imageBucket).upload(path, file, {
    contentType: file.type,
    upsert: false
  });
  if (error) throw new Error(`Could not upload ${kind === 'age-proof' ? 'age proof' : 'minor waiver'}: ${error.message}`);
  return path;
};

const submitRegistration = async () => {
  const values = new FormData(form);
  const age = getAge(values.get('participant_birth_date'));
  if (age === null) throw new Error('Enter a valid date of birth.');
  if (age <= 18 && !values.get('minor_waiver').size) {
    throw new Error('A signed minor waiver is required for participants aged 18 and under.');
  }
  if (!activeEvent || !activeAthlete) throw new Error('A verified athlete profile and event are required.');
  if (isNationalTourEvent(activeEvent) && !activeMembershipValid) {
    throw new Error('An active Annual or event-specific One-Time Membership is required for National Tour events.');
  }

  const ageProof = values.get('age_proof');
  const waiver = values.get('minor_waiver');
  const uploadedPaths = [];
  try {
    showStatus('Uploading registration documents…');
    const ageProofPath = await uploadDocument(activeEvent.id, 'age-proof', ageProof);
    uploadedPaths.push(ageProofPath);

    let waiverPath = null;
    if (age <= 18) {
      waiverPath = await uploadDocument(activeEvent.id, 'minor-waiver', waiver);
      uploadedPaths.push(waiverPath);
    }

    showStatus('Submitting your registration…');
    const { error } = await supabase.rpc('register_for_event', {
      target_event_id: activeEvent.id,
      target_participant_name: String(values.get('participant_name')).trim(),
      target_participant_address: String(values.get('participant_address')).trim(),
      target_participant_region: values.get('participant_region'),
      target_participant_home_break: String(values.get('participant_home_break') || '').trim(),
      target_participant_birth_date: values.get('participant_birth_date'),
      target_participant_gender: values.get('participant_gender'),
      target_participant_contact_number: String(values.get('participant_contact_number')).trim(),
      target_participant_email: String(values.get('participant_email')).trim(),
      target_participant_shirt_size: values.get('participant_shirt_size'),
      target_division: values.get('division'),
      target_age_proof_path: ageProofPath,
      target_minor_waiver_path: waiverPath,
      target_accepted_terms: values.get('accepted_terms') === 'on'
    });
    if (error) throw new Error(error.message);

    registeredDivisions.set(activeEvent.id, values.get('division'));
    document.querySelector('#registration-complete-title').textContent = 'Registration received.';
    document.querySelector('#registration-complete-message').textContent =
      `${activeEvent.name} — ${registrationDivisions.find(([value]) => value === values.get('division'))?.[1] || values.get('division')}. Total: ${formatFee(activeEvent.entry_fee)}. UPSA has recorded one surfer for this account and event.`;
    form.hidden = true;
    completedPanel.hidden = false;
    showStatus('Your registration has been submitted successfully.', 'success');
    renderEvents();
  } catch (error) {
    if (uploadedPaths.length) {
      const { error: cleanupError } = await supabase.storage.from(imageBucket).remove(uploadedPaths);
      if (cleanupError) {
        throw new Error(`${error instanceof Error ? error.message : String(error)} Uploaded files could not be removed automatically; contact UPSA support.`);
      }
    }
    throw error;
  }
};

birthDateInput.max = todayInManila();
regionSelect.replaceChildren(
  new Option('Select your region', ''),
  ...registrationRegions.map(region => new Option(region, region))
);
birthDateInput.addEventListener('change', () => {
  const age = getAge(birthDateInput.value);
  setDivisionOptions(age);
  if (age === null && birthDateInput.value) showStatus('Enter a valid date of birth that is not in the future.', 'error');
  else showStatus('');
});
eventSelect.addEventListener('change', () => {
  updateSelectedEvent();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!form.reportValidity()) return;
  const submitButton = form.querySelector('[type="submit"]');
  submitButton.disabled = true;
  try {
    await submitRegistration();
  } catch (error) {
    showStatus(`Could not submit registration: ${error instanceof Error ? error.message : String(error)}`, 'error');
    submitButton.disabled = false;
  }
});

const initialize = async () => {
  try {
    if (!supabase) throw new Error('Registration is not configured. Please contact UPSA.');
    await loadSignedInState();
    await loadEvents();
    if (!registrationBackendReady) {
      setupPanel.hidden = false;
      showStatus(registrationSetupMessage, 'error');
      return;
    }
    if (!currentUser) {
      const returnUrl = getAuthenticationReturnUrl();
      const query = `?return_to=${encodeURIComponent(returnUrl)}`;
      document.querySelector('#registration-signin').href = `membership/signin.html${query}`;
      document.querySelector('#registration-signup').href = `membership/signup.html${query}`;
      authPanel.hidden = false;
      showStatus('Sign in to continue. You will return here after authentication.');
      return;
    }

    if (!activeAthlete) {
      verificationPanel.hidden = false;
      showStatus('Verify your athlete profile before registering.', 'error');
      return;
    }

    form.elements.participant_email.value = currentUser.email || '';
    form.hidden = false;
    if (!events.some(item => registrationState(item) === 'open' && !registeredEventIds.has(item.id))) {
      showStatus('There are no events currently open for registration.', 'error');
      form.querySelector('[type="submit"]').disabled = true;
    } else {
      showStatus('');
    }
  } catch (error) {
    showStatus(error instanceof Error ? error.message : String(error), 'error');
  }
};

initialize();
