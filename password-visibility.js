export const initializePasswordVisibilityToggles = root => {
  root.querySelectorAll('[data-password-visibility-toggle]').forEach(button => {
    const field = button.closest('.member-password-field');
    const input = field?.querySelector('input');
    if (!input) return;

    button.addEventListener('click', () => {
      const showPassword = input.type === 'password';
      input.type = showPassword ? 'text' : 'password';
      button.textContent = showPassword ? 'Hide' : 'Show';
      button.setAttribute('aria-label', `${showPassword ? 'Hide' : 'Show'} password`);
      button.setAttribute('aria-pressed', String(showPassword));
    });
  });
};
