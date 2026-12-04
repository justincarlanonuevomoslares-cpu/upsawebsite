import { isMissingEventRegistrationSchema } from './registration-schema.js';

const pageSize = 1000;

const todayInManila = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Manila',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date());
  const date = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${date.year}-${date.month}-${date.day}`;
};

const requireData = (result, description) => {
  if (result.error) throw new Error(`Could not load ${description}: ${result.error.message}`);
  return result.data || [];
};

export const getDashboardRankingSeasons = (workbookSeasons, syncedSeason, syncedCategories = []) => {
  const seasons = Array.isArray(workbookSeasons) ? [...workbookSeasons] : [];
  if (syncedSeason && !seasons.some(season => Number(season.year) === Number(syncedSeason.year))) {
    seasons.push({ ...syncedSeason, categories: syncedCategories });
  }
  return seasons.sort((first, second) => Number(second.year) - Number(first.year));
};

export const getDashboardRankingRows = (category, rowLimit = 5) => {
  if (!category) return [];
  const rankIndex = (category.headers || []).findIndex(header => /^(?:overall\s+)?rank$/i.test(header));
  const sortedRows = [...(category.rows || [])].sort((first, second) => {
    const readRank = values => {
      const value = String(values[rankIndex] ?? '').trim();
      return value ? Number(value.replace(/[^\d.-]/g, '')) : Number.POSITIVE_INFINITY;
    };
    return readRank(first) - readRank(second);
  });
  return rowLimit === null ? sortedRows : sortedRows.slice(0, rowLimit);
};

const loadRankingRecords = async (supabase, seasonId) => {
  const records = [];
  for (let from = 0; ; from += pageSize) {
    const result = await supabase
      .from('ranking_source_records')
      .select('division_id, source_category_index, source_row_index, source_headers, source_row')
      .eq('season_id', seasonId)
      .order('source_category_index', { ascending: true })
      .order('source_row_index', { ascending: true })
      .range(from, from + pageSize - 1);
    const page = requireData(result, 'ranking records');
    records.push(...page);
    if (page.length < pageSize) return records;
  }
};

export const loadDashboardContent = async supabase => {
  const [{ data: seasons, error: seasonsError }, initialEventsResult] = await Promise.all([
    supabase
      .from('seasons')
      .select('id, year, title')
      .eq('is_public', true)
      .order('year', { ascending: false })
      .limit(1),
    supabase
      .from('events')
      .select('id, name, slug, description, location, start_date, end_date, category, featured_image_path, external_url, registration_opens_at, registration_closes_at')
      .eq('publication_status', 'published')
      .order('start_date', { ascending: true, nullsFirst: false })
      .limit(pageSize)
  ]);
  if (seasonsError) throw new Error(`Could not load ranking seasons: ${seasonsError.message}`);
  let { data: events, error: eventsError } = initialEventsResult;
  let eventRegistrationSchemaAvailable = true;
  if (eventsError && isMissingEventRegistrationSchema(eventsError)) {
    eventRegistrationSchemaAvailable = false;
    const fallback = await supabase
      .from('events')
      .select('id, name, slug, description, location, start_date, end_date, category, featured_image_path, external_url')
      .eq('publication_status', 'published')
      .order('start_date', { ascending: true, nullsFirst: false })
      .limit(pageSize);
    events = fallback.data;
    eventsError = fallback.error;
  }
  if (eventsError) throw new Error(`Could not load published events: ${eventsError.message}`);

  const currentDate = todayInManila();
  const upcomingEvents = (events || []).filter(event =>
    (!event.start_date || event.start_date >= currentDate)
    || Boolean(event.end_date && event.end_date >= currentDate)
  );
  const season = seasons?.[0] || null;
  if (!season) {
    return {
      season: null,
      categories: [],
      events: upcomingEvents,
      eventRegistrationSchemaAvailable
    };
  }

  const divisionsResult = await supabase
    .from('divisions')
    .select('id, display_name, sort_order')
    .eq('season_id', season.id)
    .order('sort_order', { ascending: true });
  const divisions = requireData(divisionsResult, 'ranking divisions');
  const records = await loadRankingRecords(supabase, season.id);
  const categoryById = new Map(divisions.map(division => [
    division.id,
    { title: division.display_name, headers: [], rows: [] }
  ]));

  records.forEach(record => {
    const category = categoryById.get(record.division_id);
    if (!category) return;
    if (!category.headers.length) category.headers = record.source_headers || [];
    category.rows.push(record.source_row || []);
  });

  return {
    season,
    categories: divisions
      .map(division => categoryById.get(division.id))
      .filter(category => category && category.rows.length),
    events: upcomingEvents,
    eventRegistrationSchemaAvailable
  };
};
