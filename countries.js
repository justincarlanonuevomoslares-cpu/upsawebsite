const countryCodes = `
  AF AX AL DZ AS AD AO AI AQ AG AR AM AW AU AT AZ BS BH BD BB BY BE BZ BJ BM BT BO BA BW BV BR IO VG BN BG BF BI KH CM CA CV BQ KY CF TD CL CN CX CC CO KM CG CD CK CR CI HR CU CW CY CZ
  DK DJ DM DO EC EG SV GQ ER EE SZ FK FO FJ FI FR GF PF TF GA GM GE DE GH GI GR GL GD GP GU GT GG GN GW GY HT HM HN HK HU IS IN ID IR IQ IE IM IL IT JM JP JE JO KZ KE KI KW KG LA LV LB LS LR LY LI LT LU MO MG MW MY MV ML MT MH MQ MR MU YT MX FM MD MC MN ME MS MA MZ MM NA NR NP NL NC NZ NI NE NG NU NF KP MK MP NO OM PK PW PS PA PG PY PE PH PN PL PT PR QA RE RO RU RW WS SM ST SA SN RS SC SL SG SX SK SI SB SO ZA GS KR SS ES LK BL SH KN LC MF PM VC SD SR SJ SE CH SY TW TJ TZ TH TL TG TK TO TT TN TR TM TC TV UM VI UG UA AE GB US UY UZ VU VA VE VN WF EH YE ZM ZW XK
`;

const regionNames = typeof Intl.DisplayNames === 'function'
  ? new Intl.DisplayNames(['en'], { type: 'region' })
  : null;
const countryNameOverrides = { XK: 'Kosovo' };

export const countries = countryCodes
  .trim()
  .split(/\s+/)
  .map(code => ({ code, name: countryNameOverrides[code] || regionNames?.of(code) || code }))
  .sort((first, second) => first.name.localeCompare(second.name, 'en'));

const countryNames = new Map(countries.map(country => [country.code, country.name]));

export const getCountryName = code => countryNames.get(code) || '';

export const getCountryFlag = code => {
  if (!/^[A-Z]{2}$/.test(code)) return '';
  return String.fromCodePoint(...[...code].map(character => 127397 + character.charCodeAt(0)));
};

export const createCountryFlagImage = (code, alt = '') => {
  const normalizedCode = String(code || '').trim().toUpperCase();
  if (!countryNames.has(normalizedCode)) return null;

  const image = document.createElement('img');
  image.className = 'country-flag-image';
  image.src = `https://flagcdn.com/${normalizedCode.toLowerCase()}.svg`;
  image.alt = alt;
  image.width = 24;
  image.height = 16;
  image.referrerPolicy = 'no-referrer';
  image.decoding = 'async';
  return image;
};
