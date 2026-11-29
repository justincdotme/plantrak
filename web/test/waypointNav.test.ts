import { describe, expect, it } from 'vitest';

import { nextActiveIndex } from '../src/ui/WaypointRow';

describe('nextActiveIndex', () => {
  const cases: Array<[string, number, number, number, number]> = [
    ['first arrow down opens at the top', -1, 1, 3, 0],
    ['first arrow up opens at the bottom', -1, -1, 3, 2],
    ['arrow down steps forward', 0, 1, 3, 1],
    ['arrow up steps back', 2, -1, 3, 1],
    ['arrow down wraps past the last option', 2, 1, 3, 0],
    ['arrow up wraps past the first option', 0, -1, 3, 2],
    ['a single option stays put', 0, 1, 1, 0],
    ['an empty list has nothing to activate', -1, 1, 0, -1],
    ['an emptied list drops a stale active index', 4, 1, 0, -1],
  ];

  it.each(cases)('%s', (_name, current, delta, count, expected) => {
    expect(nextActiveIndex(current, delta, count)).toBe(expected);
  });
});
