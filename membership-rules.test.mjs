import assert from 'node:assert/strict';
import test from 'node:test';
import { countMembershipStatuses, getMembershipStatus } from './membership-rules.js';
import { registrationRegions } from './registration-rules.js';

const approvedAnnual = {
  applicant_email: 'surfer@example.com',
  membership_plan: 'Annual Membership',
  submitted_at: '2026-02-01T00:00:00.000Z',
  review_status: 'approved',
  payment_status: 'confirmed'
};

test('annual membership is active only through December 31 of its application year', () => {
  assert.deepEqual(
    getMembershipStatus(approvedAnnual, null, new Date('2026-12-31T15:59:59.000Z')),
    { type: 'Annual', validUntil: '2026-12-31' }
  );
  assert.deepEqual(
    getMembershipStatus(approvedAnnual, null, new Date('2027-01-01T00:00:00.000Z')),
    { type: 'None', validUntil: null }
  );
});

test('One-Time Membership is active only for its assigned event when approved and paid', () => {
  const application = {
    ...approvedAnnual,
    membership_plan: 'One-Time Membership',
    one_time_event_id: 'event-1'
  };
  assert.equal(getMembershipStatus(application, 'event-1').type, 'One-Time');
  assert.equal(getMembershipStatus(application, 'event-2').type, 'None');
  assert.equal(getMembershipStatus({ ...application, payment_status: 'pending' }, 'event-1').type, 'None');
});

test('membership counts are per applicant and prioritize Annual over One-Time', () => {
  const oneTime = {
    ...approvedAnnual,
    membership_plan: 'One Time',
    one_time_event_id: 'event-1'
  };
  assert.deepEqual(countMembershipStatuses([
    approvedAnnual,
    { ...oneTime, applicant_email: 'SURFER@example.com' },
    { ...approvedAnnual, applicant_email: 'other@example.com', review_status: 'pending' }
  ], new Date('2026-06-01T00:00:00.000Z')), {
    annual: 1,
    oneTime: 0,
    none: 1
  });
});

test('registration region options are unique and include all 18 Philippine regions', () => {
  assert.equal(registrationRegions.length, 18);
  assert.equal(new Set(registrationRegions).size, registrationRegions.length);
});
