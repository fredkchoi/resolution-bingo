/** Two resolutions are the same one when they use the same words; capitals and extra spaces don't count. */
export const sameKey = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/** Is this the name, give or take capitals, spaces and the curly quotes a phone types? */
export const sameName = (a: string, b: string) => {
  const plain = (s: string) => sameKey(s.normalize("NFKC").replace(/[\u2018\u2019\u02BC]/g, "'").replace(/[\u201C\u201D]/g, '"'));
  return plain(a) === plain(b);
};
