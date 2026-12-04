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
// translation's own final verse number rather than assuming English versification.
export async function loadChapterContext(passageIds, fetchPassage) {
  const results = await Promise.all(contextSources(passageIds).map(async ({ edge, code, chapter }) => {
    const chapterId = `${code}.${chapter}`;
    try {
      const content = await fetchPassage(edge === 'before' ? chapterId : `${chapterId}.1`, chapter);
      const verses = splitContentVerses(content, chapter)
        .filter((verse) => verse.chapter === chapter && verse.verse != null && verse.text);
      const verse = edge === 'before' ? verses.at(-1) : verses.find((entry) => entry.verse === 1);
      return verse ? [edge, { ref: passageIdToDisplay(`${chapterId}.${verse.verse}`), text: verse.text }] : null;
    } catch {
      return null;
    }
  }));
  return Object.fromEntries(results.filter(Boolean));
}
