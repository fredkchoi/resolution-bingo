/** Two resolutions are the same one when they use the same words; capitals and extra spaces don't count. */
export const sameKey = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();
