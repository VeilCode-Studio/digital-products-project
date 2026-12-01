// Small web copies of the three supplied Google Flow clips (originals are retained). These are cached
// for a year (see next.config.ts), so a changed clip or poster needs a new file name.
export const HERO_CLIPS = [0, 1, 2].map((i) => ({
  src: `/videos/hero/clip-${i}.mp4`,
  poster: `/videos/hero/poster-${i}.webp`,
}));
