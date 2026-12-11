// src/utils/tiktokUrl.js
//
// What counts as a TikTok link somebody can actually watch.
//
// The December Sessions season ended with 6 of 49 entries carrying a link
// that resolved to nothing, and every one of them was avoidable at the moment
// it was typed:
//
//   iperson01                                   a username, not a link
//   None                                        the string, where a null belonged
//   tiktok.com/@alavator_avee                   a profile, not a post
//   https://www.tiktok.com/@bravo_808l          a profile, not a post
//   "Check out ... https://vm.tiktok.com/...    TikTok Lite's whole share blurb
//    Download TikTok Lite ... /tiktoklite"
//
// Those entrants were emailed to say their video was live on the Sessions
// page. It was not, and they had no way to know. A form that accepted any
// non-empty string is what made that possible.
//
// The last case is recoverable and the resolver now handles it. The first
// four are not: nothing can turn a profile link into one specific video. So
// they are refused at the point of entry instead, while the person is still
// looking at TikTok and can go and copy the right thing.
//
// NOTE: netlify/functions/tiktok-resolve.js holds the same rules in CommonJS,
// because a Netlify function cannot import this module. Change both together.

// A post link already carries the id.
const LONG  = /tiktok\.com\/(?:@[^/]+\/)?(?:video|photo)\/(\d{6,})/i;
// A share link hides it behind a redirect. Resolvable, so it is allowed.
const SHORT = /(?:vm|vt)\.tiktok\.com\//i;

/**
 * Pull a usable TikTok URL out of whatever was pasted. Null when there is
 * not one in there.
 */
export function cleanTikTokUrl(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s || /^(none|null|undefined|n\/a|-)$/i.test(s)) return null;

  const found = (s.match(/https?:\/\/[^\s<>"')\]]+/gi) || [])
    .map(u => u.replace(/[.,;:!?)\]]+$/, ''));

  // A post link beats a share link beats anything else. TikTok Lite's blurb
  // carries tiktok.com/tiktoklite next to the real one, and taking the first
  // URL blindly turns a download advert into somebody's entry.
  const post = found.find(u => LONG.test(u));
  if (post) return post;
  const short = found.find(u => SHORT.test(u));
  if (short) return short;
  const anyTt = found.find(u => /tiktok\.com/i.test(u));
  if (anyTt) return anyTt;
  if (found.length) return null;

  // No scheme. A bare tiktok.com/... is fine; a bare username is not a link,
  // and guessing a profile from it lands on a page with no video on it.
  const bare = s.match(/(?:^|\s)((?:www\.)?(?:vm\.|vt\.)?tiktok\.com\/[^\s<>"')\]]+)/i);
  return bare ? `https://${bare[1].replace(/^www\./i, '')}` : null;
}

/**
 * Is this something the Sessions page will be able to play? True only for a
 * post link or a share link. A profile is not a video.
 */
export function isPlayableTikTok(raw) {
  const url = cleanTikTokUrl(raw);
  return !!url && (LONG.test(url) || SHORT.test(url));
}

/**
 * Why it was refused, in words an entrant can act on. Null when it is fine.
 *
 * Written to be read on a phone by somebody mid-entry, so each one says what
 * to do rather than what is wrong.
 */
export function tiktokUrlProblem(raw) {
  const s = String(raw == null ? '' : raw).trim();
  if (!s) return null;                       // empty is the required-field job
  if (isPlayableTikTok(s)) return null;

  const url = cleanTikTokUrl(s);
  if (url && /tiktok\.com\/@[^/]+\/?$/i.test(url)) {
    return 'That is a link to your profile, not to the video. Open the video itself, tap Share, then Copy link.';
  }
  if (!url && !/tiktok\.com/i.test(s)) {
    return 'That does not look like a TikTok link. Open your video, tap Share, then Copy link and paste it here.';
  }
  return 'We cannot read that link. Open your video on TikTok, tap Share, then Copy link and paste the whole thing.';
}
