Promise.all([
  window.upsaRankingsReady,
  window.upsaAthleteDataReady || Promise.resolve()
]).then(() => {
const rankingPage = document.querySelector('[data-ranking-year]');

const leaderGrid = document.querySelector('#ranking-leader-grid');
if (leaderGrid) {
  const loadPublicAthletePhotos = async athleteIds => {
    if (!window.UPSA_SUPABASE_CONFIG?.url || !window.UPSA_SUPABASE_CONFIG?.anonKey) {
      throw new Error('Public athlete photo lookup is not configured.');
    }
    const { supabase } = await import('./supabase/client.js');
    if (!supabase) throw new Error('Public athlete photo lookup is not configured.');
    const { data, error } = await supabase
      .from('member_athlete_profile_links')
      .select('source_athlete_id, member_profiles!inner(profile_photo_url, is_public)')
      .eq('member_profiles.is_public', true)
      .in('source_athlete_id', athleteIds)
      .limit(1000);
    if (error) throw new Error(error.message);
    return new Map((data || [])
      .filter(link => link.member_profiles?.profile_photo_url)
      .map(link => [link.source_athlete_id, link.member_profiles.profile_photo_url]));
  };
  const showProfilePhoto = (container, avatar, photoUrl) => {
    const image = document.createElement('img');
    image.className = 'ranking-leader-avatar';
    image.src = photoUrl;
    image.alt = '';
    image.loading = 'lazy';
    image.decoding = 'async';
    image.hidden = true;
    image.addEventListener('load', () => {
      image.hidden = false;
      avatar.hidden = true;
    }, { once: true });
    image.addEventListener('error', () => image.remove(), { once: true });
    container.prepend(image);
  };
  const photoTargets = [];
  const latestSeason = window.upsaRankings.reduce((latest, season) =>
    season.year > latest.year ? season : latest
  );
  const seasonLabel = document.querySelector('#ranking-leader-season');
  seasonLabel.textContent = `${latestSeason.year} season standings`;

  const divisions = [
    { pattern: /^mens?\s+open\s+shortboard$/i, title: "Men's Open Shortboard" },
    { pattern: /^womens?\s+open\s+shortboard$/i, title: "Women's Open Shortboard" }
  ];
  const parsePoints = value => {
    const points = Number(String(value).replace(/,/g, '').trim());
    return Number.isFinite(points) ? points : Number.NEGATIVE_INFINITY;
  };
  const formatPoints = value => {
    const points = parsePoints(value);
    return Number.isFinite(points)
      ? new Intl.NumberFormat('en-PH', { maximumFractionDigits: 0 }).format(points)
      : String(value).trim();
  };

  divisions.forEach(division => {
    const category = latestSeason.categories.find(item =>
      division.pattern.test(item.title.replace(/^\d{4}\s*/, '').replace(/\s+/g, ' ').trim())
    );
    if (!category) throw new Error(`The ${latestSeason.year} rankings are missing ${division.title}.`);

    const rankIndex = category.headers.findIndex(header => /^(?:overall\s+)?rank$/i.test(header));
    const nameIndex = category.headers.findIndex(header => /^name$/i.test(header));
    const pointsIndex = category.headers.findIndex(header => /^(?:total|overall)\s+points/i.test(header));
    const athleteIdIndex = category.headers.findIndex(header => /^(?:athlete|surfer)\s*id$/i.test(header));
    if (rankIndex < 0 || nameIndex < 0 || pointsIndex < 0) {
      throw new Error(`The ${category.title} rankings are missing rank, name, or total-points data.`);
    }

    const entries = category.rows
      .filter(row => String(row[nameIndex] ?? '').trim())
      .map(row => {
        const profileKey = window.upsaAthleteData?.getProfileKeyForRankingRow(row);
        const profile = profileKey ? window.upsaAthleteData.getProfile(profileKey) : null;
        return {
          rank: String(row[rankIndex] ?? '').trim(),
          rankValue: Number(row[rankIndex]),
          name: String(row[nameIndex]).trim(),
          points: row[pointsIndex],
          athleteId: athleteIdIndex < 0 ? '' : String(row[athleteIdIndex] ?? '').trim(),
          profilePhoto: profile?.profilePhoto || null
        };
      })
      .sort((first, second) => {
        const firstRank = Number.isFinite(first.rankValue) ? first.rankValue : Number.POSITIVE_INFINITY;
        const secondRank = Number.isFinite(second.rankValue) ? second.rankValue : Number.POSITIVE_INFINITY;
        return firstRank - secondRank || parsePoints(second.points) - parsePoints(first.points);
      })
      .slice(0, 5);
    if (!entries.length) throw new Error(`The ${category.title} rankings contain no surfers.`);

    const card = document.createElement('article');
    card.className = 'ranking-leader-card';
    const heading = document.createElement('h3');
    heading.textContent = division.title;
    const tableWrap = document.createElement('div');
    tableWrap.className = 'ranking-leader-table-wrap';
    const table = document.createElement('table');
    table.className = 'ranking-leader-table';
    const thead = document.createElement('thead');
    const headingRow = document.createElement('tr');
    ['Rank', 'Surfer', 'Total points'].forEach(label => {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      headingRow.append(cell);
    });
    thead.append(headingRow);
    const tbody = document.createElement('tbody');
    entries.forEach(entry => {
      const row = document.createElement('tr');
      const rankCell = document.createElement('th');
      rankCell.scope = 'row';
      rankCell.textContent = entry.rank || '—';
      const nameCell = document.createElement('td');
      nameCell.className = 'ranking-leader-athlete-cell';
      const athlete = document.createElement('div');
      athlete.className = 'ranking-leader-athlete';
      const initials = entry.name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map(part => part.charAt(0))
        .join('')
        .toLocaleUpperCase();
      const avatar = document.createElement('span');
      avatar.className = 'ranking-leader-avatar-fallback';
      avatar.setAttribute('aria-hidden', 'true');
      avatar.textContent = initials;
      athlete.append(avatar);
      if (entry.profilePhoto) showProfilePhoto(athlete, avatar, entry.profilePhoto);
      else if (entry.athleteId) photoTargets.push({ athleteId: entry.athleteId, athlete, avatar });
      const name = document.createElement('span');
      name.textContent = entry.name;
      athlete.append(name);
      nameCell.append(athlete);
      const pointsCell = document.createElement('td');
      pointsCell.className = 'ranking-leader-points';
      pointsCell.textContent = formatPoints(entry.points);
      row.append(rankCell, nameCell, pointsCell);
      tbody.append(row);
    });
    table.append(thead, tbody);
    tableWrap.append(table);
    card.append(heading, tableWrap);
    leaderGrid.append(card);
  });

  const athleteIds = [...new Set(photoTargets.map(target => target.athleteId))];
  if (athleteIds.length) {
    loadPublicAthletePhotos(athleteIds)
      .then(photos => {
        photoTargets.forEach(target => {
          const photoUrl = photos.get(target.athleteId);
          if (photoUrl) showProfilePhoto(target.athlete, target.avatar, photoUrl);
        });
      })
      .catch(error => {
        console.error('Public athlete photos could not be loaded.', error);
        const status = document.createElement('p');
        status.className = 'ranking-leader-photo-status';
        status.setAttribute('role', 'status');
        status.textContent = 'Athlete photos could not be loaded; initials are shown instead.';
        leaderGrid.after(status);
      });
  }
}

if (rankingPage) {
  const year = Number(rankingPage.dataset.rankingYear);
  const ranking = window.upsaRankings.find(entry => entry.year === year);
  const categories = document.querySelector('#ranking-categories');
  const categoryTabs = document.querySelector('#ranking-category-tabs');
  const yearSelect = document.querySelector('#ranking-year-select');
  const rules = document.querySelector('#ranking-rules');

  if (!ranking) {
    throw new Error(`No UPSA rankings data found for ${year}.`);
  }

  document.title = `${year} Rankings | United Philippine Surfing Association`;
  document.querySelector('#ranking-title').textContent = `${year} Rankings`;
  document.querySelector('#ranking-intro').textContent = `Official ${year} Pilipinas Surfing National Tour standings by division and event leg.`;

  yearSelect.value = `${year}-tour.html`;
  yearSelect.addEventListener('change', () => {
    window.location.href = yearSelect.value;
  });

  const reminders = ranking.notices.filter(notice => notice !== 'Points and Ranking Rules');
  if (reminders.length) {
    const reminderPanel = document.querySelector('#ranking-reminders');
    if (year === 2026 && reminders[0].includes('Membership is REQUIRED')) {
      reminderPanel.classList.add('ranking-reminders-expanded');
      const notice = reminders[0].replace(/^REMINDERS:\s*/, '');
      const membershipIndex = notice.indexOf('Membership is REQUIRED');
      const reminderLines = notice.slice(0, membershipIndex).split(/\r?\n/).map(line => line.trim()).filter(Boolean);
      const membershipCopy = notice.slice(membershipIndex + 'Membership is REQUIRED'.length).trim();

      const heading = document.createElement('h2');
      heading.id = 'ranking-reminders-title';
      heading.textContent = '2026 Tour Reminders';
      reminderPanel.append(heading);

      const bestResults = document.createElement('div');
      bestResults.className = 'ranking-best-results';
      const resultsHeading = document.createElement('h3');
      resultsHeading.textContent = reminderLines.shift() || 'Top Four Best Results';
      bestResults.append(resultsHeading);
      const resultsCopy = document.createElement('p');
      resultsCopy.textContent = reminderLines.join(' ');
      bestResults.append(resultsCopy);
      reminderPanel.append(bestResults);

      const membershipCallout = document.createElement('aside');
      membershipCallout.className = 'ranking-membership-callout';
      membershipCallout.setAttribute('aria-labelledby', 'ranking-membership-title');

      const calloutCopy = document.createElement('div');
      calloutCopy.className = 'ranking-membership-copy';
      const eyebrow = document.createElement('span');
      eyebrow.textContent = 'Athlete membership';
      const calloutHeading = document.createElement('h3');
      calloutHeading.id = 'ranking-membership-title';
      calloutHeading.textContent = 'Membership is required';
      const paragraph = document.createElement('p');
      paragraph.textContent = membershipCopy;
      calloutCopy.append(eyebrow, calloutHeading, paragraph);

      const registerLink = document.createElement('a');
      registerLink.className = 'ranking-register-link';
      registerLink.href = '../membership/membership.html#membership-flow';
      registerLink.append('Register or renew ', document.createElement('span'));
      registerLink.lastElementChild.textContent = '↗';

      membershipCallout.append(calloutCopy, registerLink);
      reminderPanel.append(membershipCallout);
    } else {
      const heading = document.createElement('h2');
      heading.id = 'ranking-reminders-title';
      heading.textContent = 'Reminders';
      reminderPanel.append(heading);
      reminders.forEach(text => {
        const paragraph = document.createElement('p');
        paragraph.textContent = text.replace(/^REMINDERS:\s*/, '');
        reminderPanel.append(paragraph);
      });
    }
    reminderPanel.hidden = false;
  }

  const categoryFilter = document.createElement('div');
  categoryFilter.id = categoryTabs.id;
  categoryFilter.className = 'ranking-category-filter';
  categoryFilter.setAttribute('role', 'group');
  categoryFilter.setAttribute('aria-label', 'Filter rankings by category');
  categoryTabs.replaceWith(categoryFilter);

  const categoryLabel = document.createElement('label');
  categoryLabel.className = 'ranking-division-filter';
  const categoryLabelText = document.createElement('span');
  categoryLabelText.textContent = 'Show category';
  const categorySelect = document.createElement('select');
  categorySelect.setAttribute('aria-label', 'Show ranking category');
  const allCategoriesOption = document.createElement('option');
  allCategoriesOption.value = 'all';
  allCategoriesOption.textContent = 'All categories';
  categorySelect.append(allCategoriesOption);
  ranking.categories.forEach((category, index) => {
    const option = document.createElement('option');
    option.value = String(index);
    option.textContent = category.title.replace(/^\d{4}\s*/, '');
    categorySelect.append(option);
  });
  categoryLabel.append(categoryLabelText, categorySelect);
  categoryFilter.append(categoryLabel);

  const globalSearch = document.createElement('section');
  globalSearch.className = 'ranking-global-search ranking-filter-panel';
  globalSearch.setAttribute('aria-labelledby', 'ranking-global-search-title');
  const globalSearchTitle = document.createElement('h2');
  globalSearchTitle.id = 'ranking-global-search-title';
  globalSearchTitle.textContent = 'Search and filter rankings';
  const globalSearchLabel = document.createElement('label');
  globalSearchLabel.htmlFor = 'ranking-global-search-input';
  globalSearchLabel.textContent = 'Find an athlete by name, Athlete ID, or homebreak across 2022–2026';
  const globalSearchInput = document.createElement('input');
  globalSearchInput.id = 'ranking-global-search-input';
  globalSearchInput.type = 'search';
  globalSearchInput.autocomplete = 'off';
  globalSearchInput.placeholder = 'Athlete name, ID, or homebreak';
  const searchControls = document.createElement('div');
  searchControls.className = 'ranking-search-controls';
  const globalSearchField = document.createElement('div');
  globalSearchField.className = 'ranking-global-search-field';
  globalSearchField.append(globalSearchLabel, globalSearchInput);
  searchControls.append(globalSearchField, categoryFilter);
  const globalSearchStatus = document.createElement('p');
  globalSearchStatus.className = 'ranking-global-search-status';
  globalSearchStatus.setAttribute('role', 'status');
  globalSearchStatus.setAttribute('aria-live', 'polite');
  const globalResultsTable = document.createElement('table');
  globalResultsTable.className = 'ranking-table ranking-global-results';
  globalResultsTable.hidden = true;
  const globalResultsHead = document.createElement('thead');
  const globalResultsHeadRow = document.createElement('tr');
  ['Year', 'Division', 'Rank', 'Athlete', 'Athlete ID', 'Homebreak'].forEach(label => {
    const cell = document.createElement('th');
    cell.scope = 'col';
    cell.textContent = label;
    globalResultsHeadRow.append(cell);
  });
  globalResultsHead.append(globalResultsHeadRow);
  const globalResultsBody = document.createElement('tbody');
  globalResultsTable.append(globalResultsHead, globalResultsBody);
  const globalPagination = document.createElement('div');
  globalPagination.className = 'ranking-pagination';
  const globalPrevious = document.createElement('button');
  globalPrevious.type = 'button';
  globalPrevious.textContent = 'Previous';
  const globalPageNumber = document.createElement('span');
  const globalNext = document.createElement('button');
  globalNext.type = 'button';
  globalNext.textContent = 'Next';
  globalPagination.append(globalPrevious, globalPageNumber, globalNext);
  globalPagination.hidden = true;
  globalSearch.append(
    globalSearchTitle,
    searchControls,
    globalSearchStatus,
    globalResultsTable,
    globalPagination
  );
  categories.before(globalSearch);

  let publicHomebreaksPromise;
  const loadPublicHomebreaks = async () => {
    if (!window.UPSA_SUPABASE_CONFIG?.url || !window.UPSA_SUPABASE_CONFIG?.anonKey) {
      throw new Error('Public athlete homebreak lookup is not configured.');
    }
    const { supabase } = await import('./supabase/client.js');
    if (!supabase) throw new Error('Public athlete homebreak lookup is not configured.');
    const { data, error } = await supabase
      .from('member_athlete_profile_links')
      .select('source_athlete_id, member_profiles!inner(home_break, is_public)')
      .eq('member_profiles.is_public', true)
      .limit(1000);
    if (error) throw new Error(error.message);
    return new Map((data || [])
      .filter(link => link.member_profiles?.home_break)
      .map(link => [link.source_athlete_id, link.member_profiles.home_break]));
  };
  const getPublicHomebreaks = () => {
    if (!publicHomebreaksPromise) publicHomebreaksPromise = loadPublicHomebreaks();
    return publicHomebreaksPromise;
  };

  let globalMatches = [];
  let globalPage = 1;
  let globalSearchRequest = 0;
  let homebreakLookupError = '';
  const categoryArticles = [];
  const updateCategoryVisibility = () => {
    const searchActive = globalSearchInput.value.trim().length > 0;
    categoryArticles.forEach((article, index) => {
      article.hidden = searchActive
        || (categorySelect.value !== 'all' && categorySelect.value !== String(index));
    });
  };
  const globalPageSize = 50;
  const renderGlobalResults = () => {
    const pageCount = Math.max(1, Math.ceil(globalMatches.length / globalPageSize));
    globalPage = Math.min(globalPage, pageCount);
    const start = (globalPage - 1) * globalPageSize;
    const visibleMatches = globalMatches.slice(start, start + globalPageSize);
    globalResultsBody.replaceChildren();
    visibleMatches.forEach(match => {
      const row = document.createElement('tr');
      const yearCell = document.createElement('td');
      const seasonLink = document.createElement('a');
      seasonLink.href = `${match.year}-tour.html#ranking-category-${match.categoryIndex}`;
      seasonLink.textContent = String(match.year);
      yearCell.append(seasonLink);
      row.append(yearCell);

      const divisionCell = document.createElement('td');
      const divisionLink = document.createElement('a');
      divisionLink.href = `${match.year}-tour.html#ranking-category-${match.categoryIndex}`;
      divisionLink.textContent = match.division;
      divisionCell.append(divisionLink);
      row.append(divisionCell);

      [match.rank].forEach(value => row.append(Object.assign(document.createElement('td'), { textContent: value || '—' })));
      const athleteCell = document.createElement('td');
      if (match.profileKey && window.upsaAthleteData) {
        const athleteLink = document.createElement('a');
        athleteLink.href = window.upsaAthleteData.getProfileHref(match.profileKey);
        athleteLink.textContent = match.name || 'Unknown athlete';
        athleteCell.append(athleteLink);
      } else {
        athleteCell.textContent = match.name || 'Unknown athlete';
      }
      row.append(athleteCell);
      row.append(Object.assign(document.createElement('td'), { textContent: match.athleteId || '—' }));
      row.append(Object.assign(document.createElement('td'), { textContent: match.homebreak || '—' }));
      globalResultsBody.append(row);
    });

    globalResultsTable.hidden = globalMatches.length === 0;
    globalPagination.hidden = globalMatches.length <= globalPageSize;
    globalPrevious.disabled = globalPage === 1;
    globalNext.disabled = globalPage === pageCount;
    globalPageNumber.textContent = `Page ${globalPage} of ${pageCount}`;
    if (globalMatches.length) {
      globalSearchStatus.textContent = `Showing ${start + 1}–${start + visibleMatches.length} of ${globalMatches.length} matching ranking records.${homebreakLookupError ? ` ${homebreakLookupError}` : ''}`;
    } else {
      globalSearchStatus.textContent = `No ranking records match that search.${homebreakLookupError ? ` ${homebreakLookupError}` : ''}`;
    }
    updateCategoryVisibility();
  };
  globalSearchInput.addEventListener('input', async () => {
    const query = globalSearchInput.value.trim().toLocaleLowerCase();
    const request = ++globalSearchRequest;
    globalPage = 1;
    globalMatches = [];
    updateCategoryVisibility();
    if (query && window.location.hash) {
      window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
    }
    if (!query) {
      globalResultsTable.hidden = true;
      globalPagination.hidden = true;
      globalResultsBody.replaceChildren();
      globalSearchStatus.textContent = 'Search every available tour season and division.';
      return;
    }

    globalResultsTable.hidden = true;
    globalPagination.hidden = true;
    globalResultsBody.replaceChildren();
    globalSearchStatus.textContent = 'Searching all tour seasons and public athlete homebreaks…';
    let publicHomebreaks = new Map();
    homebreakLookupError = '';
    try {
      publicHomebreaks = await getPublicHomebreaks();
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      homebreakLookupError = `Public homebreak lookup unavailable: ${message}`;
    }
    if (request !== globalSearchRequest || query !== globalSearchInput.value.trim().toLocaleLowerCase()) return;

    window.upsaRankings.forEach(season => {
      season.categories.forEach((category, categoryIndex) => {
        const nameIndex = category.headers.findIndex(header => /^name$/i.test(header));
        const rankIndex = category.headers.findIndex(header => /^(?:overall\s+)?rank$/i.test(header));
        const idIndex = category.headers.findIndex(header => /^(?:athlete|surfer)\s*id$/i.test(header));
        const homebreakIndex = category.headers.findIndex(header => /^(?:home\s*break|homebreak|hometown)$/i.test(header));
        category.rows.forEach(values => {
          const profileKey = window.upsaAthleteData?.getProfileKeyForRankingRow(values) || null;
          const profile = profileKey ? window.upsaAthleteData.getProfile(profileKey) : null;
          const homebreak = (homebreakIndex >= 0 ? values[homebreakIndex] : '')
            || profile?.homebreak
            || profile?.hometown
            || (idIndex >= 0 ? publicHomebreaks.get(values[idIndex]) : '')
            || '';
          const searchable = [
            season.year,
            category.title,
            ...values,
            profile?.name,
            profile?.athleteId,
            profile?.hometown,
            profile?.surfClub,
            homebreak
          ].join(' ').toLocaleLowerCase();
          if (!searchable.includes(query)) return;
          globalMatches.push({
            year: season.year,
            categoryIndex,
            division: category.title.replace(/^\d{4}\s*/, ''),
            rank: rankIndex >= 0 ? values[rankIndex] : '',
            name: nameIndex >= 0 ? values[nameIndex] : '',
            athleteId: idIndex >= 0 ? values[idIndex] : profile?.athleteId || '',
            homebreak,
            profileKey
          });
        });
      });
    });
    renderGlobalResults();
  });
  categorySelect.addEventListener('change', () => {
    globalSearchInput.value = '';
    globalSearchRequest += 1;
    globalMatches = [];
    globalResultsBody.replaceChildren();
    globalResultsTable.hidden = true;
    globalPagination.hidden = true;
    globalSearchStatus.textContent = 'Search every available tour season and division.';
    updateCategoryVisibility();
    const categoryHash = categorySelect.value === 'all'
      ? ''
      : `#ranking-category-${categorySelect.value}`;
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}${categoryHash}`);
  });
  globalPrevious.addEventListener('click', () => {
    globalPage -= 1;
    renderGlobalResults();
  });
  globalNext.addEventListener('click', () => {
    globalPage += 1;
    renderGlobalResults();
  });

  ranking.categories.forEach((category, index) => {
    const panelId = `ranking-category-${index}`;
    const article = document.createElement('article');
    article.className = 'ranking-category';
    article.id = panelId;
    categoryArticles.push(article);

    const heading = document.createElement('h2');
    heading.textContent = category.title;

    const controls = document.createElement('div');
    controls.className = 'ranking-table-controls';

    const lengthLabel = document.createElement('label');
    lengthLabel.className = 'ranking-page-length';
    lengthLabel.append('Show ');
    const lengthSelect = document.createElement('select');
    [10, 25, 50, 100].forEach(size => {
      const option = document.createElement('option');
      option.value = String(size);
      option.textContent = String(size);
      lengthSelect.append(option);
    });
    lengthLabel.append(lengthSelect, ' entries');

    const searchLabel = document.createElement('label');
    searchLabel.className = 'ranking-search';
    searchLabel.append('Search ');
    const searchInput = document.createElement('input');
    searchInput.type = 'search';
    searchInput.setAttribute('aria-label', `Search ${category.title}`);
    searchLabel.append(searchInput);
    controls.append(lengthLabel, searchLabel);

    const scroller = document.createElement('div');
    scroller.className = 'ranking-table-scroll';
    scroller.tabIndex = 0;
    scroller.setAttribute('role', 'region');
    scroller.setAttribute('aria-label', `${category.title} table; scroll horizontally to see all columns`);

    const table = document.createElement('table');
    table.className = 'ranking-table';
    const thead = document.createElement('thead');
    const headerRow = document.createElement('tr');
    const nameColumnIndex = category.headers.findIndex(label => /^name$/i.test(label));
    category.headers.forEach(label => {
      const cell = document.createElement('th');
      cell.scope = 'col';
      cell.textContent = label;
      headerRow.append(cell);
    });
    thead.append(headerRow);
    table.append(thead);

    const tbody = document.createElement('tbody');
    table.append(tbody);
    scroller.append(table);

    const pageStatus = document.createElement('p');
    pageStatus.className = 'ranking-page-status';
    pageStatus.setAttribute('aria-live', 'polite');
    const pagination = document.createElement('div');
    pagination.className = 'ranking-pagination';
    const previous = document.createElement('button');
    previous.type = 'button';
    previous.textContent = 'Previous';
    const pageNumber = document.createElement('span');
    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = 'Next';
    pagination.append(previous, pageNumber, next);

    let currentPage = 1;
    const renderRows = () => {
      const searchTerm = searchInput.value.trim().toLocaleLowerCase();
      const matchingRows = category.rows.filter(values =>
        values.join(' ').toLocaleLowerCase().includes(searchTerm)
      );
      const pageSize = Number(lengthSelect.value);
      const pageCount = Math.max(1, Math.ceil(matchingRows.length / pageSize));
      currentPage = Math.min(currentPage, pageCount);
      const firstIndex = (currentPage - 1) * pageSize;
      const visibleRows = matchingRows.slice(firstIndex, firstIndex + pageSize);

      tbody.replaceChildren();
      visibleRows.forEach(values => {
        const row = document.createElement('tr');
        values.forEach((value, index) => {
          const cell = document.createElement(index === 0 ? 'th' : 'td');
          if (index === 0) cell.scope = 'row';
          const profileKey = index === nameColumnIndex && window.upsaAthleteData
            ? window.upsaAthleteData.getProfileKeyForRankingRow(values)
            : null;
          if (profileKey) {
            const link = document.createElement('a');
            link.className = 'ranking-athlete-link';
            link.href = window.upsaAthleteData.getProfileHref(profileKey);
            link.textContent = value;
            cell.append(link);
          } else {
            cell.textContent = value;
          }
          row.append(cell);
        });
        tbody.append(row);
      });

      if (!visibleRows.length) {
        const row = document.createElement('tr');
        const cell = document.createElement('td');
        cell.colSpan = category.headers.length;
        cell.textContent = 'No matching rankings.';
        row.append(cell);
        tbody.append(row);
      }

      pageStatus.textContent = matchingRows.length
        ? `Showing ${firstIndex + 1} to ${firstIndex + visibleRows.length} of ${matchingRows.length} entries`
        : 'Showing 0 to 0 of 0 entries';
      pageNumber.textContent = `Page ${currentPage} of ${pageCount}`;
      previous.disabled = currentPage === 1;
      next.disabled = currentPage === pageCount;
    };

    lengthSelect.addEventListener('change', () => {
      currentPage = 1;
      renderRows();
    });
    searchInput.addEventListener('input', () => {
      currentPage = 1;
      renderRows();
    });
    previous.addEventListener('click', () => {
      currentPage -= 1;
      renderRows();
    });
    next.addEventListener('click', () => {
      currentPage += 1;
      renderRows();
    });

    renderRows();
    article.append(heading, controls, scroller, pageStatus, pagination);
    categories.append(article);
  });

  const applyCategoryHash = () => {
    const categoryHash = window.location.hash.match(/^#ranking-category-(\d+)$/);
    if (!categoryHash || Number(categoryHash[1]) >= ranking.categories.length) {
      updateCategoryVisibility();
      return;
    }

    const categoryIndex = Number(categoryHash[1]);
    categorySelect.value = String(categoryIndex);
    globalSearchInput.value = '';
    globalSearchRequest += 1;
    globalMatches = [];
    globalResultsBody.replaceChildren();
    globalResultsTable.hidden = true;
    globalPagination.hidden = true;
    globalSearchStatus.textContent = 'Search every available tour season and division.';
    updateCategoryVisibility();
    requestAnimationFrame(() => {
      categoryArticles[categoryIndex].scrollIntoView({ block: 'start' });
    });
  };
  window.addEventListener('hashchange', applyCategoryHash);
  applyCategoryHash();

  const rulesHeading = document.createElement('h2');
  rulesHeading.id = 'ranking-rules-title';
  rulesHeading.textContent = 'Points and Ranking Rules';
  rules.append(rulesHeading);

  const appendText = (tagName, text) => {
    const element = document.createElement(tagName);
    element.textContent = text;
    rules.append(element);
    return element;
  };

  appendText('p', 'As the official National Sports Association (NSA) for surfing in the Philippines, the United Philippine Surfing Association (UPSA) is responsible for the selection of the Philippine National Surfing Team, across all divisions, categories and age brackets.');
  appendText('p', 'Only the top four (4) athletes in both Men’s and Women’s Open Shortboard and Longboard divisions shall be considered for the Philippine Surfing National Team’s selection criteria.');
  appendText('h3', 'Selection Criteria of the UPSA Rule Book');
  appendText('p', 'Selection is based on:');

  const selectionList = document.createElement('ul');
  [
    'UPSA-sanctioned National Events',
    'International-sanctioned Events, such as WSL where the qualification level exceeds the parallel level of the UPSA National Events.',
    'WSL Challenger Series (CS)',
    'WSL Championship Tour (Shortboard)',
    'WSL World Longboard Tour (Longboard)'
  ].forEach(text => {
    const item = document.createElement('li');
    item.textContent = text;
    selectionList.append(item);
  });
  rules.append(selectionList);

  appendText('h3', 'Rankings and Seedings Selection');
  appendText('p', 'UPSA reserves the right to provide positions for the top 16 seeded surfers based on tournament rankings (Section III. Article 1.6 of the UPSA Rule Book).');
  appendText('p', 'Final results for the UPSA National Tour will be calculated of the four (4) best results of the year. In the event there are four (4) or less events, all events will be counted (Section V. Article 1 of the UPSA Rule Book).');
  appendText('p', 'In the event of an equal ranking tie break while the National Tour is on-going, the selection for the first seeded equal rank for the next event will be based on the following technicalities:');

  const tieBreakList = document.createElement('ul');
  [
    'The first seeded will be the athlete that reached the highest round in the previous event.',
    'If athletes with equal ranks reached the same round in the previous event, then the selection for the first seeded is the athlete that reached the highest total heat score from the previous event.'
  ].forEach(text => {
    const item = document.createElement('li');
    item.textContent = text;
    tieBreakList.append(item);
  });
  rules.append(tieBreakList);

  const inquiry = appendText('p', 'For any inquiries regarding the rankings, please contact UPSA on Facebook and Instagram, or send an email to hello@upsa.ph with the following email subject:');
  const subject = appendText('p', 'Email Subject: Rankings Inquiry – Full Name of Athlete – Division');
  const facebook = document.createElement('a');
  facebook.href = 'https://www.facebook.com/officialupsa.ph';
  facebook.textContent = 'Facebook';
  facebook.target = '_blank';
  facebook.rel = 'noopener noreferrer';
  const instagram = document.createElement('a');
  instagram.href = 'https://www.instagram.com/upsa.ph';
  instagram.textContent = 'Instagram';
  instagram.target = '_blank';
  instagram.rel = 'noopener noreferrer';
  const email = document.createElement('a');
  email.href = 'mailto:hello@upsa.ph';
  email.textContent = 'hello@upsa.ph';
  inquiry.replaceChildren('For any inquiries regarding the rankings, please contact us on ', facebook, ' and ', instagram, ', or send us an email at ', email, ' with the following email subject:');
  subject.classList.add('ranking-email-subject');
}
}).catch(error => {
  console.error('Could not render rankings.', error);
  const errorTarget = document.querySelector('#ranking-categories, #ranking-leader-grid');
  if (errorTarget) {
    const message = document.createElement('p');
    message.setAttribute('role', 'alert');
    message.textContent = `Rankings could not be displayed: ${error.message}`;
    errorTarget.append(message);
  }
});
