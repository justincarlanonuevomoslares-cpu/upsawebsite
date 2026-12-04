import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getEligibleDivisions,
  getParticipantAge,
  isNationalTourEvent,
  isEligibleDivision
} from './registration-rules.js';
import { isMissingEventRegistrationSchema } from './registration-schema.js';

test('age calculation handles birthdays and rejects future dates', () => {
  assert.equal(getParticipantAge('2008-12-04', '2026-12-03'), 17);
  assert.equal(getParticipantAge('2008-12-03', '2026-12-03'), 18);
  assert.equal(getParticipantAge('2008-02-31', '2026-12-03'), null);
  assert.equal(getParticipantAge('2027-01-01', '2026-12-03'), null);
});

test('junior entries cannot select Open Shortboard or Masters', () => {
  const juniorDivisions = getEligibleDivisions(18);
  assert.equal(isEligibleDivision(18, 'junior_boys'), true);
  assert.equal(isEligibleDivision(18, 'junior_girls'), true);
  assert.equal(isEligibleDivision(18, 'mens_open_longboard'), true);
  assert.equal(isEligibleDivision(18, 'womens_open_longboard'), true);
  assert.equal(isEligibleDivision(18, 'mens_open_shortboard'), false);
  assert.equal(isEligibleDivision(18, 'womens_open_shortboard'), false);
  assert.equal(juniorDivisions.includes('masters'), false);
});

test('adult and Masters divisions follow age boundaries', () => {
  assert.equal(isEligibleDivision(19, 'mens_open_shortboard'), true);
  assert.equal(isEligibleDivision(19, 'junior_boys'), false);
  assert.equal(isEligibleDivision(39, 'masters'), false);
  assert.equal(isEligibleDivision(40, 'masters'), true);
  assert.equal(isEligibleDivision(40, 'junior_girls'), false);
});

test('membership is required for National Tour variants only', () => {
  assert.equal(isNationalTourEvent({ category: 'National Tour' }), true);
  assert.equal(isNationalTourEvent({ name: '2026 National Surfing Tour' }), true);
  assert.equal(isNationalTourEvent({ category: 'Regional Championship' }), false);
});

test('missing registration schema is identified without hiding other database errors', () => {
  assert.equal(isMissingEventRegistrationSchema({
    code: 'PGRST205',
    message: "Could not find the table 'public.event_registrations' in the schema cache"
  }), true);
  assert.equal(isMissingEventRegistrationSchema({
    code: '42703',
    message: 'column events.entry_fee does not exist'
  }), true);
  assert.equal(isMissingEventRegistrationSchema({
    code: '42501',
    message: 'permission denied for table events'
  }), false);
});
