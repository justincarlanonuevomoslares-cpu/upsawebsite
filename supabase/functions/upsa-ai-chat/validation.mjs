const allowedPagePaths = new Set([
  '/',
  '/index.html',
  '/about/about.html',
  '/rankings/rankings.html',
  '/athletes.html',
  '/events.html',
  '/news.html',
  '/membership/membership.html',
  '/contact.html'
]);

const isRecord = value =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const hasExactKeys = (value, keys) =>
  Object.keys(value).length === keys.length
  && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));

const boundedString = (value, minimum, maximum, field) => {
  if (typeof value !== 'string') throw new Error(`Invalid ${field}.`);
  const trimmed = value.trim();
  if (trimmed.length < minimum || trimmed.length > maximum) {
    throw new Error(`Invalid ${field}.`);
  }
  return trimmed;
};

const searchText = (value, field, allowEmpty = false) => {
  const text = boundedString(value, allowEmpty ? 0 : 2, 100, field);
  if (!/^[\p{L}\p{M}0-9 .’'()-]*$/u.test(text)) {
    throw new Error(`Invalid ${field}.`);
  }
  return text;
};

export const validateChatPayload = payload => {
  if (!isRecord(payload) || Object.keys(payload).some(key =>
    !['message', 'history', 'pagePath'].includes(key)
  )) {
    throw new Error('Invalid request body.');
  }

  const message = boundedString(payload.message, 1, 1200, 'message');
  const pagePath = typeof payload.pagePath === 'string' && allowedPagePaths.has(payload.pagePath)
    ? payload.pagePath
    : '/';
  const rawHistory = payload.history === undefined ? [] : payload.history;
  if (!Array.isArray(rawHistory) || rawHistory.length > 8) {
    throw new Error('Invalid conversation history.');
  }

  const history = rawHistory.map(item => {
    if (!isRecord(item) || !hasExactKeys(item, ['role', 'content'])) {
      throw new Error('Invalid conversation history.');
    }
    if (item.role !== 'user' && item.role !== 'assistant') {
      throw new Error('Invalid conversation history.');
    }
    return {
      role: item.role,
      content: boundedString(item.content, 1, 1200, 'conversation message')
    };
  });

  return { message, history, pagePath };
};

export const validateToolArguments = (name, rawArguments) => {
  let args = rawArguments;
  if (typeof rawArguments === 'string') {
    try {
      args = JSON.parse(rawArguments);
    } catch {
      throw new Error('Invalid tool arguments.');
    }
  }
  if (!isRecord(args)) throw new Error('Invalid tool arguments.');

  switch (name) {
    case 'search_athletes':
      if (!hasExactKeys(args, ['query'])) throw new Error('Invalid tool arguments.');
      return { query: searchText(args.query, 'athlete search') };
    case 'get_athlete_details':
      if (!hasExactKeys(args, ['source_athlete_id'])
        || typeof args.source_athlete_id !== 'string'
        || !/^[A-Za-z0-9._-]{1,80}$/.test(args.source_athlete_id)) {
        throw new Error('Invalid tool arguments.');
      }
      return { source_athlete_id: args.source_athlete_id };
    case 'get_rankings':
      if (!hasExactKeys(args, ['season_year', 'division', 'limit'])
        || !Number.isInteger(args.season_year)
        || args.season_year < 0
        || args.season_year > 2200
        || !Number.isInteger(args.limit)
        || args.limit < 1
        || args.limit > 10) {
        throw new Error('Invalid tool arguments.');
      }
      return {
        season_year: args.season_year,
        division: searchText(args.division, 'division', true),
        limit: args.limit
      };
    case 'get_events':
    case 'search_news':
      if (!hasExactKeys(args, ['query'])) throw new Error('Invalid tool arguments.');
      return { query: searchText(args.query, 'search query', true) };
    case 'get_membership_faq':
      if (!hasExactKeys(args, ['question'])) throw new Error('Invalid tool arguments.');
      return { question: boundedString(args.question, 1, 250, 'membership question') };
    case 'get_website_information':
      if (!hasExactKeys(args, ['topic'])
        || !['about', 'navigation', 'services'].includes(args.topic)) {
        throw new Error('Invalid tool arguments.');
      }
      return { topic: args.topic };
    case 'get_contact_information':
    case 'get_my_membership_status':
      if (!hasExactKeys(args, [])) throw new Error('Invalid tool arguments.');
      return {};
    default:
      throw new Error('Unsupported tool.');
  }
};
