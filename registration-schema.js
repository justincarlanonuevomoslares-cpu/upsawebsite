export const isMissingEventRegistrationSchema = error => {
  const message = error?.message || String(error);
  return error?.code === 'PGRST204'
    || error?.code === 'PGRST205'
    || (/event_registrations|registration_opens_at|registration_closes_at/i.test(message)
      && /schema cache|does not exist|not found/i.test(message));
};
