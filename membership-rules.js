const manilaYear = value => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return Number(new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Manila',
    year: 'numeric'
  }).format(date));
};

const normalizedPlan = plan => String(plan || '').toLowerCase().replace(/[^a-z]/g, '');

export const getMembershipStatus = (application, eventId = null, today = new Date()) => {
  if (
    application?.review_status !== 'approved'
    || application?.payment_status !== 'confirmed'
  ) return { type: 'None', validUntil: null };

  const plan = normalizedPlan(application.membership_plan);
  if (plan.includes('annual')) {
    const applicationYear = manilaYear(application.submitted_at);
    const currentYear = manilaYear(today);
    if (applicationYear && currentYear && applicationYear === currentYear) {
      return { type: 'Annual', validUntil: `${applicationYear}-12-31` };
    }
  }
  if (plan.includes('onetime') && eventId && application.one_time_event_id === eventId) {
    return { type: 'One-Time', validUntil: null };
  }
  return { type: 'None', validUntil: null };
};

export const countMembershipStatuses = (applications, today = new Date()) => {
  const byEmail = new Map();
  applications.forEach(application => {
    const email = String(application.applicant_email || '').trim().toLowerCase();
    if (!email) return;
    const current = byEmail.get(email) || { annual: false, oneTime: false };
    const annual = getMembershipStatus(application, null, today).type === 'Annual';
    const oneTime = getMembershipStatus(
      application,
      application.one_time_event_id,
      today
    ).type === 'One-Time';
    current.annual = current.annual || annual;
    current.oneTime = current.oneTime || oneTime;
    byEmail.set(email, current);
  });

  const counts = { annual: 0, oneTime: 0, none: 0 };
  byEmail.forEach(status => {
    if (status.annual) counts.annual += 1;
    else if (status.oneTime) counts.oneTime += 1;
    else counts.none += 1;
  });
  return counts;
};
