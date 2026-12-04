import { supabase } from './supabase/client.js';
import { initializePasswordVisibilityToggles } from './password-visibility.js';

const siteRoot = new URL('./', import.meta.url);
let dialog = document.querySelector('#home-signin-dialog');
const openButton = document.querySelector('.home-signin-trigger');
const header = document.querySelector('.site-header');

if (!dialog) {
  dialog = document.createElement('dialog');
  dialog.className = 'home-signin-dialog';
  dialog.id = 'home-signin-dialog';
  dialog.setAttribute('aria-labelledby', 'home-signin-title');
  dialog.innerHTML = `
    <button class="home-signin-close" type="button" aria-label="Close sign-in window">×</button>
    <form class="member-form" id="home-signin-form">
      <p class="home-signin-kicker">Welcome back</p>
      <h2 id="home-signin-title">Sign in to UPSA</h2>
      <label for="home-signin-email">Email</label>
      <input id="home-signin-email" name="email" type="email" autocomplete="email" required>
      <label for="home-signin-password">Password</label>
      <div class="member-password-field">
        <input id="home-signin-password" name="password" type="password" autocomplete="current-password" required>
        <button class="member-password-toggle" type="button" aria-controls="home-signin-password" aria-label="Show password" aria-pressed="false" data-password-visibility-toggle>Show</button>
      </div>
      <p class="home-signin-notice" id="home-signin-notice" role="status" aria-live="polite" hidden></p>
      <button type="submit">Sign in <span>↗</span></button>
      <p class="home-signin-links">New to UPSA? <a href="${new URL('membership/signup.html', siteRoot).href}">Create an account</a><br><a href="${new URL('membership/signin.html', siteRoot).href}">Forgot your password?</a></p>
    </form>`;
  document.body.append(dialog);
}

initializePasswordVisibilityToggles(dialog);

const accountMenu = document.createElement('div');
accountMenu.className = 'site-account-menu';
accountMenu.hidden = true;
accountMenu.innerHTML = `
  <button class="site-account-trigger" type="button" aria-label="Open account menu" aria-haspopup="true" aria-expanded="false" aria-controls="site-account-popover">
    <span class="site-account-avatar">
      <span class="site-account-avatar-initial" aria-hidden="true">U</span>
      <img class="site-account-avatar-image" alt="" hidden>
      <span class="site-account-status-dot" aria-hidden="true"></span>
    </span>
    <span class="site-account-name"><small>Signed in as</small><b data-site-account-short-name></b></span>
  </button>
  <div class="site-account-popover" id="site-account-popover" role="group" aria-label="Account options" hidden>
    <p class="site-account-popover-name">Signed in as <b data-site-account-name></b></p>
    <a class="site-account-dashboard-link" href="${new URL('dashboards/athlete.html', siteRoot).href}">Athlete dashboard <span aria-hidden="true">↗</span></a>
    <button class="site-account-signout" type="button">Log out</button>
    <p class="site-account-status" role="status" aria-live="polite" hidden></p>
  </div>`;
const menuButton = header?.querySelector('.menu-button');
if (header && openButton) header.insertBefore(accountMenu, menuButton);

const accountTrigger = accountMenu.querySelector('.site-account-trigger');
const accountPopover = accountMenu.querySelector('.site-account-popover');
const accountNameNodes = accountMenu.querySelectorAll('[data-site-account-name]');
const accountShortNameNode = accountMenu.querySelector('[data-site-account-short-name]');
const avatarInitial = accountMenu.querySelector('.site-account-avatar-initial');
const avatarImage = accountMenu.querySelector('.site-account-avatar-image');
const accountStatus = accountMenu.querySelector('.site-account-status');
const dashboardLink = accountMenu.querySelector('.site-account-dashboard-link');
let profileRequestId = 0;
let authStateReceived = false;

const setAccountStatus = message => {
  accountStatus.textContent = message;
  accountStatus.hidden = !message;
};

const closeAccountPopover = () => {
  accountPopover.hidden = true;
  accountTrigger.setAttribute('aria-expanded', 'false');
};

const setAccountDisplay = (displayName, photoUrl = '') => {
  const safeName = typeof displayName === 'string' ? displayName.trim() || 'UPSA member' : 'UPSA member';
  accountNameNodes.forEach(node => {
    node.textContent = safeName;
  });
  accountShortNameNode.textContent = safeName.split(/\s+/)[0];
  accountTrigger.setAttribute('aria-label', `Open account menu for ${safeName}`);
  avatarInitial.textContent = safeName.charAt(0).toUpperCase();
  avatarImage.hidden = true;
  avatarInitial.hidden = false;

  if (!photoUrl) return;
  try {
    const parsedPhotoUrl = new URL(photoUrl);
    if (parsedPhotoUrl.protocol !== 'https:') throw new Error('Profile photo URL must use HTTPS.');
    avatarImage.src = parsedPhotoUrl.href;
    avatarImage.hidden = false;
    avatarInitial.hidden = true;
  } catch (error) {
    console.error('Could not use the signed-in member profile photo.', error);
    setAccountStatus('Your profile photo could not be loaded.');
  }
};

avatarImage.addEventListener('error', () => {
  avatarImage.hidden = true;
  avatarInitial.hidden = false;
  setAccountStatus('Your profile photo could not be loaded.');
});

const renderAccount = async user => {
  const requestId = ++profileRequestId;
  closeAccountPopover();
  if (!user) {
    accountMenu.hidden = true;
    openButton.hidden = false;
    setAccountStatus('');
    return;
  }

  openButton.hidden = true;
  accountMenu.hidden = false;
  setAccountStatus('');
  const fallbackName = [
    user.user_metadata?.display_name,
    user.user_metadata?.full_name,
    user.email
  ].find(value => typeof value === 'string' && value.trim())?.trim() || 'UPSA member';
  setAccountDisplay(fallbackName);

  const { data: isAdmin, error: roleError } = await supabase.rpc('is_admin');
  if (requestId !== profileRequestId) return;
  if (roleError) {
    console.error('Could not check the signed-in member role for the site dashboard link.', roleError);
    setAccountStatus('Your account is signed in, but dashboard access could not be checked.');
  } else {
    const dashboard = isAdmin === true ? 'dashboards/admin.html' : 'dashboards/athlete.html';
    dashboardLink.href = new URL(dashboard, siteRoot).href;
    dashboardLink.innerHTML = `${isAdmin === true ? 'Admin dashboard' : 'Athlete dashboard'} <span aria-hidden="true">↗</span>`;
  }

  const { data: profile, error } = await supabase
    .from('member_profiles')
    .select('display_name, profile_photo_url')
    .eq('user_id', user.id)
    .maybeSingle();
  if (requestId !== profileRequestId) return;
  if (error) {
    console.error('Could not load the signed-in member profile for the site header.', error);
    setAccountStatus('Your profile details could not be loaded.');
    return;
  }
  if (profile) {
    setAccountDisplay(profile.display_name || fallbackName, profile.profile_photo_url || '');
  }
};

const closeButton = dialog.querySelector('.home-signin-close');
const form = document.querySelector('#home-signin-form');
const notice = document.querySelector('#home-signin-notice');

accountTrigger.addEventListener('click', () => {
  const shouldOpen = accountPopover.hidden;
  closeAccountPopover();
  if (!shouldOpen) return;
  accountPopover.hidden = false;
  accountTrigger.setAttribute('aria-expanded', 'true');
});

accountMenu.querySelector('.site-account-signout').addEventListener('click', async event => {
  const signOutButton = event.currentTarget;
  signOutButton.disabled = true;
  setAccountStatus('');
  try {
    const { error } = await supabase.auth.signOut();
    if (error) throw new Error(error.message);
    closeAccountPopover();
  } catch (error) {
    console.error('Could not sign out from the site header.', error);
    setAccountStatus(`Could not log out: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    signOutButton.disabled = false;
  }
});

document.addEventListener('click', event => {
  if (!accountMenu.contains(event.target)) closeAccountPopover();
});

document.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || accountPopover.hidden) return;
  closeAccountPopover();
  accountTrigger.focus();
});

if (supabase) {
  supabase.auth.onAuthStateChange((_event, session) => {
    authStateReceived = true;
    window.setTimeout(() => {
      renderAccount(session?.user || null).catch(error => {
        console.error('Could not update the site account menu.', error);
        setAccountStatus('Your account details could not be loaded.');
      });
    }, 0);
  });

  supabase.auth.getSession().then(({ data, error }) => {
    if (error) throw new Error(error.message);
    if (authStateReceived) return;
    return renderAccount(data.session?.user || null);
  }).catch(error => {
    console.error('Could not check the site sign-in status.', error);
  });
}

const showNotice = message => {
  notice.textContent = message;
  notice.hidden = false;
};

openButton.addEventListener('click', () => {
  notice.hidden = true;
  dialog.showModal();
  form.elements.email.focus();
});

closeButton.addEventListener('click', () => dialog.close());

dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (!supabase) {
    showNotice('Sign-in is unavailable because the Supabase backend is not configured.');
    return;
  }

  const submitButton = form.querySelector('button[type="submit"]');
  submitButton.disabled = true;
  notice.hidden = true;

  try {
    const { error: signInError } = await supabase.auth.signInWithPassword({
      email: form.elements.email.value.trim(),
      password: form.elements.password.value
    });
    if (signInError) {
      showNotice(`Could not sign in: ${signInError.message}`);
      return;
    }

    dialog.close();
  } catch (error) {
    showNotice(`Could not complete sign-in: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    submitButton.disabled = false;
  }
});
