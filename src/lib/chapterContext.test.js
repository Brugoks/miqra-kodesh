import { describe, expect, it, vi } from 'vitest';
import { loadChapterContext } from './chapterContext.js';

describe('whole-chapter context', () => {
  it('loads both adjacent chapters in reading order', async () => {
    const fetchPassage = vi.fn(async (id) => id === 'JHN.2'
      ? '[2:24] An earlier verse. [2:25] Last verse of John 2.'
      : '[1] First verse of John 4. [2] A later verse.');
    await expect(loadChapterContext(['JHN.3'], fetchPassage)).resolves.toEqual({
      before: [
        { ref: 'John 2:24', text: 'An earlier verse.' },
        { ref: 'John 2:25', text: 'Last verse of John 2.' },
      ],
      after: [
        { ref: 'John 4:1', text: 'First verse of John 4.' },
        { ref: 'John 4:2', text: 'A later verse.' },
      ],
    });
    expect(fetchPassage.mock.calls).toEqual([['JHN.2', 2], ['JHN.4', 4]]);
  });

  it.each([['JHN.3.16'], ['JHN.3.16-JHN.3.18'], ['JHN.99'], ['JHN.3', 'JHN.4']].map((ids) => [ids]))(
    'does not request extra context for %j',
    async (ids) => {
      const fetchPassage = vi.fn();
      await expect(loadChapterContext(ids, fetchPassage)).resolves.toEqual({});
      expect(fetchPassage).not.toHaveBeenCalled();
    },
  );

  it('rolls into the next canonical book without wrapping the ends of the Bible', async () => {
    const fetchPassage = vi.fn(async () => '[1] Start.');
    const contexts = await Promise.all([
      loadChapterContext(['GEN.1'], fetchPassage),
      loadChapterContext(['GEN.50'], fetchPassage),
      loadChapterContext(['REV.22'], fetchPassage),
    ]);
    expect(contexts[0]).toEqual({ after: [{ ref: 'Genesis 2:1', text: 'Start.' }] });
    expect(contexts[1].after).toEqual([{ ref: 'Exodus 1:1', text: 'Start.' }]);
    expect(contexts[2]).toEqual({ before: [{ ref: 'Revelation 21:1', text: 'Start.' }] });
  });

  it('omits a failed or unusable neighbor without dropping the other one', async () => {
    const fetchPassage = vi.fn(async (id) => {
      if (id === 'JHN.2') throw new Error('Unavailable');
      return '[1] The first verse.';
    });
    await expect(loadChapterContext(['JHN.3'], fetchPassage)).resolves.toEqual({
      after: [{ ref: 'John 4:1', text: 'The first verse.' }],
    });
    await expect(loadChapterContext(['JHN.3'], async () => 'No numbered verses.')).resolves.toEqual({});
  });
});
