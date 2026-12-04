import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getDashboardRankingRows,
  getDashboardRankingSeasons
} from './dashboard-data.js';

test('dashboard rankings include every workbook year and any additional synced season', () => {
  const workbookSeasons = [
    { year: 2022, title: '2022 Workbook', categories: [{ title: '2022 Longboard' }] },
    { year: 2026, title: '2026 Workbook', categories: [{ title: '2026 Shortboard' }] }
  ];
  const seasons = getDashboardRankingSeasons(
    workbookSeasons,
    { year: 2027, title: '2027 Synced' },
    [{ title: '2027 Shortboard' }]
  );

  assert.deepEqual(seasons.map(season => season.year), [2027, 2026, 2022]);
  assert.equal(seasons[1].title, '2026 Workbook');
  assert.equal(seasons[1].categories[0].title, '2026 Shortboard');
  assert.equal(seasons[0].categories[0].title, '2027 Shortboard');

  const duplicateYear = getDashboardRankingSeasons(
    workbookSeasons,
    { year: 2026, title: '2026 Supabase' }
  );
  assert.deepEqual(duplicateYear.map(season => season.year), [2026, 2022]);
  assert.equal(duplicateYear[0].title, '2026 Workbook');
});

test('a synced season is used when no local workbook seasons are available', () => {
  const season = { year: 2026, title: '2026 Synced' };
  const categories = [{ title: 'Shortboard' }];

  assert.deepEqual(
    getDashboardRankingSeasons([], season, categories),
    [{ ...season, categories }]
  );
});

test('rankings tab can render all ranked rows while home view can keep its top five', () => {
  const category = {
    headers: ['Overall Rank', 'Name'],
    rows: [
      ['6', 'Sixth'],
      ['2', 'Second'],
      ['1', 'First'],
      ['5', 'Fifth'],
      ['4', 'Fourth'],
      ['3', 'Third']
    ]
  };

  assert.deepEqual(
    getDashboardRankingRows(category).map(row => row[1]),
    ['First', 'Second', 'Third', 'Fourth', 'Fifth']
  );
  assert.deepEqual(
    getDashboardRankingRows(category, null).map(row => row[1]),
    ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth']
  );
});
