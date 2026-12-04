export const registrationDivisions = Object.freeze([
  ['mens_open_shortboard', "Men's Open Shortboard"],
  ['womens_open_shortboard', "Women's Open Shortboard"],
  ['mens_open_longboard', "Men's Open Longboard"],
  ['womens_open_longboard', "Women's Open Longboard"],
  ['junior_boys', 'Junior Boys'],
  ['junior_girls', 'Junior Girls'],
  ['masters', 'Masters (40+)']
]);

export const registrationRegions = Object.freeze([
  'National Capital Region',
  'Cordillera Administrative Region',
  'Ilocos Region',
  'Cagayan Valley',
  'Central Luzon',
  'CALABARZON',
  'MIMAROPA',
  'Bicol Region',
  'Western Visayas',
  'Negros Island Region',
  'Central Visayas',
  'Eastern Visayas',
  'Zamboanga Peninsula',
  'Northern Mindanao',
  'Davao Region',
  'SOCCSKSARGEN',
  'Caraga',
  'Bangsamoro Autonomous Region in Muslim Mindanao'
]);

export const isNationalTourEvent = event =>
  /national(?:\s+surfing)?\s+tour/i.test(`${event?.category || ''} ${event?.name || ''}`);

export const getParticipantAge = (birthDate, today) => {
  if (!birthDate || !today) return null;
  const [birthYear, birthMonth, birthDay] = birthDate.split('-').map(Number);
  const [currentYear, currentMonth, currentDay] = today.split('-').map(Number);
  if (![birthYear, birthMonth, birthDay, currentYear, currentMonth, currentDay].every(Number.isInteger)) return null;
  const parsedBirthDate = new Date(Date.UTC(birthYear, birthMonth - 1, birthDay));
  if (
    birthMonth < 1
    || birthMonth > 12
    || parsedBirthDate.getUTCFullYear() !== birthYear
    || parsedBirthDate.getUTCMonth() !== birthMonth - 1
    || parsedBirthDate.getUTCDate() !== birthDay
  ) return null;
  let age = currentYear - birthYear;
  if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) age -= 1;
  return age >= 0 ? age : null;
};

export const getEligibleDivisions = age => {
  if (!Number.isInteger(age) || age < 0) return [];
  if (age <= 18) {
    return ['junior_boys', 'junior_girls', 'mens_open_longboard', 'womens_open_longboard'];
  }
  if (age < 40) {
    return ['mens_open_shortboard', 'womens_open_shortboard', 'mens_open_longboard', 'womens_open_longboard'];
  }
  return [
    'mens_open_shortboard',
    'womens_open_shortboard',
    'mens_open_longboard',
    'womens_open_longboard',
    'masters'
  ];
};

export const isEligibleDivision = (age, division) =>
  getEligibleDivisions(age).includes(division);
