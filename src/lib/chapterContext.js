import { BOOK_CHAPTERS, passageIdToDisplay, splitContentVerses, stepChapter } from './scripture.js';

function contextSources(passageIds) {
  if (passageIds.length !== 1) return [];
  const match = /^([A-Z0-9]+)\.([1-9]\d*)$/.exec(passageIds[0]);
  if (!match) return [];
  const [, code, chapterText] = match;
  const chapter = Number(chapterText);
  if (!(chapter <= BOOK_CHAPTERS[code])) return [];

  return [['before', -1], ['after', 1]].flatMap(([edge, direction]) => {
    const neighbor = stepChapter(code, chapter, direction);
    return neighbor ? [{ edge, ...neighbor }] : [];
  });
}

// Keep optional context separate from the requested passage and use the
// translation's own verse numbering rather than assuming English versification.
// Load each neighboring chapter once so expanding either side is instant.
export async function loadChapterContext(passageIds, fetchPassage) {
  const results = await Promise.all(contextSources(passageIds).map(async ({ edge, code, chapter }) => {
    const chapterId = `${code}.${chapter}`;
    try {
      const content = await fetchPassage(chapterId, chapter);
      const verses = splitContentVerses(content, chapter)
        .filter((verse) => verse.chapter === chapter && verse.verse != null && verse.text);
      return verses.length ? [edge, verses.map((verse) => ({
        ref: passageIdToDisplay(`${chapterId}.${verse.verse}`),
        text: verse.text,
      }))] : null;
    } catch {
      return null;
    }
  }));
  return Object.fromEntries(results.filter(Boolean));
}
