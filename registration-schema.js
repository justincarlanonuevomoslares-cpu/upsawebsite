export const isMissingEventRegistrationSchema = error => {
  const message = error?.message || String(error);
  return error?.code === 'PGRST204'
    || error?.code === 'PGRST202'
    || error?.code === 'PGRST205'
    || (/event_registrations|registration_opens_at|registration_closes_at|entry_fee|participant_region|payment_status/i.test(message)
      && /schema cache|does not exist|not found|could not find/i.test(message));
};
