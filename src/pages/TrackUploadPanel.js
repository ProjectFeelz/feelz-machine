import { coverUrl } from '../utils/coverUrl';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { localInputToInstant, instantToLocalInput, describeLocalRelease } from '../utils/releaseTime';
import { entriesAreOpen } from '../utils/schoolPhase';
import { supabase } from '../supabaseClient';
import { step } from '../utils/track';
import { useAuth } from '../contexts/AuthContext';
import {
  Upload, Trash2, Loader, Plus, Save, Music,
  Edit, Search, X, Zap, Disc, AlertCircle, Youtube, HelpCircle, GripVertical,
} from 'lucide-react';
import CollaboratorSearch from '../components/CollaboratorSearch';
import SchoolSessionsEntry, { schoolSessionsFormValid, schoolSessionsMissing, SCHOOL_SESSIONS_BLANK_FORM } from '../components/SchoolSessionsEntry';
import useSchoolSessions from '../hooks/useSchoolSessions';
import LyricsThemePicker from '../components/LyricsThemePicker';
import TierGate from '../components/TierGate';
import { useTier } from '../contexts/useTier';
import { useAudioConverter } from '../hooks/useAudioConverter';
import UploadHelpPanel from '../components/UploadHelpPanel';
import DragList from '../components/DragList';
import { notifyCollabRequest } from '../components/notificationTriggers';
import RetailSubmitGate from '../components/legal/RetailSubmitGate';
import InstagramRequestSheet from '../components/InstagramRequestSheet';
import FeelzRunLevelSection from '../components/FeelzRunLevelSection';
import UploadDoneCard from '../components/UploadDoneCard';

// ─── Constants ────────────────────────────────────────────────────────────────

const GENRES = [
  'Hip Hop','Trap','Drill','Boom Bap','Lo-Fi','R&B','Neo Soul','Pop',
  'Electronic','House','Deep House','Tech House','Techno','Dubstep',
  'Drum & Bass','Ambient','Downtempo','Future Bass','Jersey Club',
  'Jazz','Funk','Soul','Rock','Metal','Indie','Alternative',
  'Afrobeat','Amapiano','Reggae','Dancehall','Latin','Reggaeton',
  'Country','EDM','Trance','Hardstyle','UK Garage','Grime',
  'Experimental','Vaporwave','Synthwave','Other',
];

const MOODS = [
  'Dark','Happy','Sad','Aggressive','Chill','Energetic','Melancholic',
  'Uplifting','Mysterious','Peaceful','Intense','Dreamy','Romantic',
  'Angry','Hopeful','Nostalgic','Epic','Smooth','Bouncy','Atmospheric',
  'Moody','Vibey','Hard','Soft','Ethereal','Groovy','Other',
];

const VERSION_TYPES = [
  { value: 'original',     label: 'Original Mix' },
  { value: 'radio_edit',   label: 'Radio Edit' },
  { value: 'acoustic',     label: 'Acoustic' },
  { value: 'live',         label: 'Live Performance' },
  { value: 'remix',        label: 'Remix' },
  { value: 'instrumental', label: 'Instrumental' },
  { value: 'acapella',     label: 'Acapella' },
  { value: 'extended',     label: 'Extended Version' },
  { value: 'clean',        label: 'Clean Version' },
];

const ALBUM_TYPES = ['ep', 'album', 'mixtape', 'live', 'compilation'];

// How many tracks a release has to have to be called what it is called.
// The database enforces the same floors (migration 169) and quietly turns a
// three track "album" into an EP, so this is here to say so up front rather
// than let someone find out after they publish.
const MIN_TRACKS = { ep: 2, album: 6, mixtape: 6, live: 6, compilation: 6 };
const minTracksFor = (type) => MIN_TRACKS[type] || 1;

const BEAT_KEYS = [
  'C','C#/Db','D','D#/Eb','E','F','F#/Gb','G','G#/Ab','A','A#/Bb','B',
];
const BEAT_SCALES = ['Major','Minor','Harmonic Minor','Melodic Minor'];

// Standard beat licences, beat makers only set the price, terms are fixed
const BEAT_LICENCES = [
  {
    id: 'free',
    label: 'Free Download',
    badge: 'FREE',
    color: 'text-green-400',
    bg: 'bg-green-500/10',
    border: 'border-green-500/20',
    price: 0,
    terms: [
      'Non-commercial use only',
      'Must credit producer in title (Prod. by [name])',
      'No monetisation on streaming platforms',
      'No broadcast or sync rights',
      '1 free download per user',
    ],
  },
  {
    id: 'basic',
    label: 'Basic Lease',
    badge: 'LEASE',
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    terms: [
      'MP3 file only',
      'Up to 50,000 streams across all platforms',
      'Up to 2,500 paid sales / downloads',
      'Must credit producer (Prod. by [name])',
      'Non-exclusive, beat may be sold to others',
      'No broadcast or sync rights',
      'Licence period: 2 years',
    ],
  },
  {
    id: 'premium',
    label: 'Premium Lease',
    badge: 'PREMIUM',
    color: 'text-purple-400',
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/20',
    terms: [
      'MP3 + WAV files',
      'Unlimited streams',
      'Up to 25,000 paid sales / downloads',
      'Must credit producer (Prod. by [name])',
      'Non-exclusive, beat may be sold to others',
      'Radio & podcast broadcast rights included',
      'No sync / TV / film rights',
      'Licence period: 5 years',
    ],
  },
  {
    id: 'unlimited',
    label: 'Unlimited Lease',
    badge: 'UNLIMITED',
    color: 'text-yellow-400',
    bg: 'bg-yellow-500/10',
    border: 'border-yellow-500/20',
    terms: [
      'MP3 + WAV + Stems (if provided)',
      'Unlimited streams & sales',
      'Must credit producer (Prod. by [name])',
      'Non-exclusive, beat may be sold to others',
      'Radio, podcast & sync rights included',
      'Licence period: Lifetime',
    ],
  },
  {
    id: 'exclusive',
    label: 'Exclusive Rights',
    badge: 'EXCLUSIVE',
    color: 'text-red-400',
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    terms: [
      'MP3 + WAV + Stems (if provided)',
      'Full ownership transfer of the recording',
      'Unlimited streams, sales & distribution',
      'Beat removed from sale after purchase',
      'No producer credit required (negotiable)',
      'All broadcast, sync & film rights included',
      'Licence period: Lifetime / Perpetual',
    ],
  },
];

/**
 * The minimum to store for a pay-what-you-want track.
 *
 * With the toggle on, the MINIMUM is the price: the purchase sheet reads
 * minimum_price and lets the buyer pay that or more. So a minimum of zero on a
 * track the artist priced at R20 means anybody can take it for nothing, which
 * is not what "pay what you want" is meant to do and is not what the artist
 * chose.
 *
 * An unset minimum therefore falls back to the price they actually typed. That
 * is the Bandcamp shape: name your price, starting at mine. An artist who
 * genuinely wants a free-or-more track sets the price itself to zero.
 */
function pwywMinimum(form) {
  if (!form || !form.pay_what_you_want) return null;
  const typed = parseFloat(form.minimum_price);
  if (Number.isFinite(typed) && typed > 0) return typed;
  const price = parseFloat(form.download_price);
  return Number.isFinite(price) && price > 0 ? price : null;
}

const BLANK_TRACK = {
  title: '', genre: '', genre_secondary: '', mood: '', lyrics: '',
  is_explicit: false, is_downloadable: true, is_published: true,
  is_premium: false, download_price: '0', featured: false,
  // PAY WHAT YOU WANT IS ON BY DEFAULT, and the minimum carries the price.
  //
  // Bandcamp publishes the numbers behind this: fans choose to pay above the
  // minimum about 40% of the time, and doing so lifts the average amount paid
  // by nearly half. It is a larger effect on an artist's earnings than any
  // price any of us would pick, and it costs the artist nothing, because the
  // minimum is still the floor.
  //
  // An artist who wants one fixed price turns the toggle off, which is one tap
  // and visible right there. The default is the one that earns them more.
  //
  // The MINIMUM stays at zero, deliberately. Defaulting it to R20 would make
  // every new upload cost money, and an artist who meant to give a track away
  // would be charging for it without having chosen to. Zero with the toggle on
  // is "name your price, including nothing", which is strictly better than a
  // plain free download: the fan who wants to pay is able to.
  // OFF BY DEFAULT, AND THAT IS A REVERSAL.
  //
  // The reasoning above is still sound for an artist who CHOOSES
  // pay-what-you-want. It was not sound as a default, because the toggle is
  // only rendered once a download price is above zero, so an artist who never
  // sets a price never sees it and never chooses anything. By 17 December that
  // had quietly switched it on for 145 published tracks whose artists had made
  // no decision at all, 109 of them on the free tier, which cannot sell.
  //
  // A setting nobody can see is not a default, it is a surprise. The artist
  // turns this on when they set a price, which is the moment it means
  // something.
  pay_what_you_want: false, minimum_price: '0',
  is_preorder: false, release_date: null, preorder_early_access: false,
  track_number: '1', audio_file: null, cover_file: null, has_versions: false,
  youtube_url: '', ai_content: 'human',
  // Beat-specific fields
  is_beat: false, bpm: '', beat_key: '', beat_scale: 'Minor',
  beat_licence: 'basic',
  // PODCAST EPISODES.
  //
  // Same shape as is_beat: a kind marked on the row, not a separate table and
  // not a separate upload flow. An episode is still a track, it still plays in
  // the same player, it still has a page and a share link.
  //
  // What the flag buys is the one thing that matters: episodes stay out of the
  // places where music is DISCOVERED. See the comment on the toggle below for
  // where that line is drawn and why it is drawn there rather than everywhere.
  is_podcast: false, episode_number: '', isrc: '',
};

/**
 * The account whose uploads are podcast episodes by default.
 *
 * The Feelz Machine artist publishes the show, and the person who uploads it
 * is doing that and nothing else. The toggle below defaults to off for every
 * artist, which is right for a music platform and wrong for this one account:
 * two episodes went up unflagged because a switch that defaults to off, on a
 * form used once a week, is a switch that gets missed. They then entered the
 * music feed for every listener, because both the recommender and the For You
 * filter read that flag and it said these were songs.
 *
 * The database refuses a non-podcast track on this artist now, so nothing can
 * go wrong silently any more. This is the half that stops anyone meeting that
 * refusal in the first place: the toggle is already on when the form opens,
 * and it can still be turned off if the account ever posts something that
 * genuinely is music.
 *
 * Matched on slug rather than id so it reads as what it is.
 */
const PODCAST_ACCOUNT_SLUG = 'feelz-machine';

// Titles compared with the competition shortlist. Case, punctuation and the
// "(Cover)" everybody adds are noise; the words are the signal.
const titleKey = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const BLANK_RELEASE = {
  release_type: 'single',
  album_title: '',
  album_description: '',
  album_cover_file: null,
  album_release_date: '',
  album_price: '0',
  album_is_published: true,
};

// Supabase errors carry code, details and hint alongside message, and only
// message was being shown. A failed upload therefore said something vague
// while the useful part went nowhere, which is how "it glitched" ends up
// being the only available bug report.
function describeError(err) {
  if (!err) return 'Unknown error';
  const parts = [err.message || String(err)];
  if (err.code)    parts.push(`code ${err.code}`);
  if (err.details) parts.push(err.details);
  if (err.hint)    parts.push(err.hint);
  return parts.join(' · ');
}

function slugify(text) {
  const base = text.toString().toLowerCase().trim()
    .replace(/\s+/g, '-').replace(/[^\w\-]+/g, '').replace(/\-\-+/g, '-');
  return `${base}-${Date.now().toString(36)}`;
}

// THE ARTIST'S NAME IS NOT PART OF THE SONG TITLE.
//
// Files arrive named the way a laptop saves them, "Angony on fleek_Don't divide"
// or "N_XIETY_-_Ride_4_U", and that name lands on the cover card with the
// artist's name printed again underneath it. This takes the artist's own name
// off the front or the end of the title when it is joined by a separator
// (_ - : | ~) or wrapped in brackets at the end, and turns underscores into
// spaces. A title that is only the name, or that starts with the name as part
// of a phrase with no separator, is left alone.
function escapeRegExp(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
export function cleanTrackTitle(title, artistName) {
  if (!title) return title;
  let t = String(title);
  const name = String(artistName || '').trim();
  if (name) {
    const flexible = name.split(/[\s_]+/).filter(Boolean).map(escapeRegExp).join('[\\s_]+');
    const sep = '[\\s_]*[-–—_:|~]+[\\s_]*';
    const lead = new RegExp(`^\\s*${flexible}${sep}`, 'i');
    const tail = new RegExp(`${sep}(?:by[\\s_]+)?${flexible}\\s*$`, 'i');
    const tailBracket = new RegExp(`[\\s_]*[(\\[](?:by[\\s_]+)?${flexible}[)\\]]\\s*$`, 'i');
    const next = t.replace(lead, '').replace(tail, '').replace(tailBracket, '');
    if (next.replace(/[\s_\-–—:|~]/g, '').length > 0) t = next;
  }
  t = t.replace(/_+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  t = t.replace(/^[-–—:|~\s]+|[-–—:|~\s]+$/g, '').trim();
  return t || String(title).trim();
}

function normaliseTitleCase(str) {
  if (!str) return str;
  const letters = str.replace(/[^a-zA-Z]/g, '');
  if (letters.length === 0) return str;
  if (letters !== letters.toUpperCase()) return str;
  return str
    .toLowerCase()
    .replace(/(?:^|\s|\(|-)[a-z]/g, c => c.toUpperCase());
}

// ─── Small reusable components ────────────────────────────────────────────────

function Toggle({ value, onChange }) {
  return (
    <div
      className={`w-8 h-5 rounded-full transition-colors flex items-center px-0.5 cursor-pointer ${value ? 'bg-white' : 'bg-white/10'}`}
      onClick={onChange}>
      <div className={`w-4 h-4 rounded-full transition-transform ${value ? 'translate-x-3 bg-black' : 'translate-x-0 bg-white/30'}`} />
    </div>
  );
}

function ConversionBanner({ progress }) {
  return (
    <div className="rounded-lg p-3 bg-purple-500/10 border border-purple-500/20 space-y-2">
      <div className="flex items-center space-x-2">
        <Zap className="w-3.5 h-3.5 text-purple-400 flex-shrink-0" />
        <p className="text-xs text-purple-400 font-medium">Converting WAV to MP3 (320kbps)… {progress}%</p>
      </div>
      <div className="w-full h-1.5 bg-white/10 rounded-full overflow-hidden">
        <div className="h-full bg-purple-400 rounded-full transition-all duration-300" style={{ width: `${progress}%` }} />
      </div>
    </div>
  );
}

/**
 * Canonical form of an ISRC, or null.
 *
 * An ISRC identifies one recording. The artist owns theirs and gets it from
 * their national agency; the platform stores what they give it and never
 * invents one, because a made-up code collides with somebody else's real
 * recording and corrupts their royalty reporting.
 *
 * People type it both ways, ZA-A2B-25-00001 and ZAA2B2500001, and those are
 * the same code. Stripping the separators and upper-casing means the database
 * holds one value for one recording. Anything that is not the right shape is
 * returned as-is so the database constraint refuses it and the artist sees an
 * error, rather than being silently mangled into something valid-looking.
 */
function normaliseIsrc(value) {
  const raw = String(value || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (!raw) return null;
  return raw;
}

function FieldLabel({ children }) {
  return <label className="block text-xs text-white/40 mb-1.5">{children}</label>;
}

function FInput({ className = '', ...props }) {
  return (
    <input {...props}
      className={`w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none focus:bg-white/[0.1] transition ${className}`} />
  );
}

function FSelect({ children, className = '', ...props }) {
  return (
    <select {...props}
      className={`w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none ${className}`}>
      {children}
    </select>
  );
}

// ─── YouTube URL field ────────────────────────────────────────────────────────

function YoutubeField({ value, onChange }) {
  const [uploading, setUploading] = React.useState(false);
  const [uploadError, setUploadError] = React.useState('');
  const fileRef = React.useRef(null);
  const isUploaded = !!(value && value.includes('supabase') && !value.includes('youtube'));

  const handleVideoFile = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.type !== 'video/mp4') { setUploadError('MP4 only. Convert your video first.'); return; }
    if (file.size > 500 * 1024 * 1024) { setUploadError('Max 500MB'); return; }
    setUploading(true); setUploadError('');
    try {
      const path = Date.now() + '-' + Math.random().toString(36).slice(2) + '.mp4';
      const { error: upErr } = await supabase.storage.from('track-videos').upload(path, file, { contentType: 'video/mp4', cacheControl: '31536000' });
      if (upErr) throw upErr;
      const { data: { publicUrl } } = supabase.storage.from('track-videos').getPublicUrl(path);
      onChange(publicUrl);
    } catch (err) { setUploadError(err.message || 'Upload failed'); }
    setUploading(false);
  };

  return (
    <div>
      <FieldLabel>
        <span className="flex items-center space-x-1.5">
          <Upload className="w-3 h-3 text-purple-400" />
          <span>Music Video <span className="text-white/20">(optional · MP4 · plays in For You feed)</span></span>
        </span>
      </FieldLabel>
      {isUploaded ? (
        <div className="flex items-center space-x-3 p-3 bg-white/[0.04] rounded-xl border border-white/[0.08]">
          <video src={value} className="w-16 h-10 object-cover rounded-lg bg-black" muted />
          <div className="flex-1 min-w-0">
            <p className="text-xs text-white/70">Video uploaded ✓</p>
            <p className="text-[10px] text-white/30">Shows in For You feed</p>
          </div>
          <button type="button" onClick={() => onChange('')} className="text-white/30 hover:text-white/60 text-xs transition">Remove</button>
        </div>
      ) : (
        <button type="button" onClick={() => !uploading && fileRef.current?.click()}
          className="w-full flex items-center space-x-3 px-3 py-3 bg-white/[0.04] rounded-xl border border-dashed border-white/[0.12] hover:bg-white/[0.07] transition text-left">
          {uploading
            ? <Loader className="w-4 h-4 text-purple-400 animate-spin flex-shrink-0" />
            : <Upload className="w-4 h-4 text-white/30 flex-shrink-0" />}
          <div>
            <p className="text-xs text-white/50">{uploading ? 'Uploading…' : 'Upload music video'}</p>
            <p className="text-[10px] text-white/20 mt-0.5">MP4 only · Max 500MB · Vertical recommended · Convert before uploading</p>
          </div>
        </button>
      )}
      <input ref={fileRef} type="file" accept="video/mp4" onChange={handleVideoFile} className="hidden" />
      {uploadError && <p className="text-[10px] text-red-400 mt-1">{uploadError}</p>}
    </div>
  );
}



// ─── Beat Licence Selector ────────────────────────────────────────────────────
// beatPrices: { free: '', basic: '29', premium: '59', ... }
// beatEnabled: { free: true, basic: true, premium: false, ... }
function BeatLicenceSelector({ beatEnabled, beatPrices, allowedLicences, onChange }) {
  const [expanded, setExpanded] = React.useState(null);

  const toggle = (id) => {
    if (!allowedLicences?.includes(id)) return;
    onChange({ ...beatEnabled, [id]: !beatEnabled[id] }, beatPrices);
  };

  const setPrice = (id, val) => {
    onChange(beatEnabled, { ...beatPrices, [id]: val });
  };

  return (
    <div>
      <FieldLabel>
        <span className="flex items-center space-x-1.5">
          <Disc className="w-3 h-3 text-yellow-400" />
          <span>Beat Licences <span className="text-white/20">(enable tiers & set prices, buyers choose)</span></span>
        </span>
      </FieldLabel>
      <p className="text-[10px] text-white/25 mb-2">Enable any combination. Buyers pick which licence to purchase.</p>
      <div className="space-y-2">
        {BEAT_LICENCES.map(lic => {
          const isLocked   = allowedLicences && !allowedLicences.includes(lic.id);
          const isEnabled  = !!beatEnabled[lic.id];
          const isFree     = lic.id === 'free';
          return (
            <div key={lic.id}
              className={`rounded-xl border transition overflow-hidden ${isLocked ? 'opacity-40 cursor-not-allowed' : ''} ${isEnabled && !isLocked ? lic.border + ' ' + lic.bg : 'border-white/[0.06] bg-white/[0.02]'}`}>
              <div className="flex items-center space-x-3 p-3 cursor-pointer"
                onClick={() => toggle(lic.id)}>
                {/* Checkbox */}
                <div className={`w-4 h-4 rounded border-2 flex items-center justify-center flex-shrink-0 transition ${isEnabled && !isLocked ? 'border-white bg-white' : 'border-white/20'}`}>
                  {isEnabled && !isLocked && <span className="text-black text-[10px] font-black">✓</span>}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center space-x-2">
                    <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${lic.bg} ${lic.color}`}>{lic.badge}</span>
                    <span className="text-sm font-semibold text-white">{lic.label}</span>
                  </div>
                </div>
                {/* Price input, shown when enabled and not free */}
                {isEnabled && !isLocked && !isFree && (
                  <div className="flex items-center space-x-1.5 flex-shrink-0" onClick={e => e.stopPropagation()}>
                    <span className="text-xs text-white/40">$</span>
                    <input type="number" min="0" step="1"
                      value={beatPrices[lic.id] || ''}
                      onChange={e => setPrice(lic.id, e.target.value)}
                      className="w-20 px-2 py-1 bg-white/[0.08] rounded-lg text-white text-sm outline-none border border-white/[0.12] focus:border-white/30 text-right"
                      placeholder="0" />
                  </div>
                )}
                {isFree && isEnabled && <span className={`text-sm font-bold flex-shrink-0 ${lic.color}`}>Free</span>}
                {isLocked
                  ? <span className="text-[10px] text-white/30 flex-shrink-0 ml-1">🔒 Pro+</span>
                  : <button type="button"
                      onClick={e => { e.stopPropagation(); setExpanded(expanded === lic.id ? null : lic.id); }}
                      className="text-[10px] text-white/25 hover:text-white/50 transition flex-shrink-0 ml-1">
                      {expanded === lic.id ? '▲' : '▼'}
                    </button>}
              </div>
              {expanded === lic.id && (
                <div className="px-3 pb-3 space-y-1 border-t border-white/[0.04] pt-2">
                  {lic.terms.map((t, i) => (
                    <p key={i} className="text-[11px] text-white/40 flex items-start space-x-1.5">
                      <span className={`${lic.color} mt-0.5 flex-shrink-0`}>·</span>
                      <span>{t}</span>
                    </p>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BeatMetaFields({ trackForm, setTrackForm }) {
  return (
    <div className="grid grid-cols-3 gap-3">
      <div>
        <FieldLabel>BPM *</FieldLabel>
        <FInput type="number" min="40" max="300" placeholder="e.g. 140"
          value={trackForm.bpm || ''}
          onChange={e => setTrackForm({ ...trackForm, bpm: e.target.value })} />
      </div>
      <div>
        <FieldLabel>Key</FieldLabel>
        <FSelect value={trackForm.beat_key || ''}
          onChange={e => setTrackForm({ ...trackForm, beat_key: e.target.value })}>
          <option value="">Key…</option>
          {BEAT_KEYS.map(k => <option key={k} value={k}>{k}</option>)}
        </FSelect>
      </div>
      <div>
        <FieldLabel>Scale</FieldLabel>
        <FSelect value={trackForm.beat_scale || 'Minor'}
          onChange={e => setTrackForm({ ...trackForm, beat_scale: e.target.value })}>
          {BEAT_SCALES.map(s => <option key={s} value={s}>{s}</option>)}
        </FSelect>
      </div>
    </div>
  );
}


// ─── Stems / Beat Kits uploader ───────────────────────────────────────────────
function StemsUploader({ stems, setStems, uploadFile, showMessage }) {
  const [uploading, setUploading] = React.useState(false);
  const fileRef = React.useRef(null);
  const ACCEPTED = '.zip,.rar,.wav,.mp3,.flac,.aiff,.stem.mp4';

  const handleFiles = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    for (const file of files) {
      if (file.size > 500 * 1024 * 1024) { showMessage('error', `${file.name} is over 500MB`); continue; }
      setUploading(true);
      try {
        const url = await uploadFile(file, 'stems/');
        setStems(prev => [...prev, { name: file.name, url, size: file.size }]);
      } catch (err) { showMessage('error', `Failed to upload ${file.name}: ${err.message}`); }
      setUploading(false);
    }
    e.target.value = '';
  };

  return (
    <div>
      <FieldLabel>
        <span className="flex items-center space-x-1.5">
          <Disc className="w-3 h-3 text-blue-400" />
          <span>Stems / Beat Kit <span className="text-white/20">(optional, zip, wav, flac, aiff)</span></span>
        </span>
      </FieldLabel>
      {stems.length > 0 && (
        <div className="space-y-1.5 mb-2">
          {stems.map((s, i) => (
            <div key={i} className="flex items-center space-x-3 px-3 py-2 bg-white/[0.04] rounded-xl border border-white/[0.06]">
              <Disc className="w-3.5 h-3.5 text-blue-400/60 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-xs text-white/70 truncate">{s.name}</p>
                <p className="text-[10px] text-white/30">{(s.size / (1024 * 1024)).toFixed(1)}MB</p>
              </div>
              <button type="button" onClick={() => setStems(prev => prev.filter((_, idx) => idx !== i))}
                className="text-white/20 hover:text-red-400/60 text-xs transition flex-shrink-0">Remove</button>
            </div>
          ))}
        </div>
      )}
      <button type="button" onClick={() => !uploading && fileRef.current?.click()}
        className="w-full flex items-center space-x-3 px-3 py-3 bg-white/[0.04] rounded-xl border border-dashed border-white/[0.08] hover:bg-white/[0.07] transition text-left">
        {uploading
          ? <Loader className="w-4 h-4 text-blue-400 animate-spin flex-shrink-0" />
          : <Plus className="w-4 h-4 text-white/30 flex-shrink-0" />}
        <div>
          <p className="text-xs text-white/50">{uploading ? 'Uploading…' : 'Upload stems or beat kit'}</p>
          <p className="text-[10px] text-white/20 mt-0.5">ZIP, WAV, FLAC, AIFF · Max 500MB · Listeners can download after purchase</p>
        </div>
      </button>
      <input ref={fileRef} type="file" accept={ACCEPTED} multiple onChange={handleFiles} className="hidden" />
    </div>
  );
}


// ─── LRC Lyrics Sync Editor ───────────────────────────────────────────────────
// Two modes:
//   "paste", plain textarea, artist pastes raw lyrics
//   "sync" , plays the audio file, artist taps a button at the start of each
//             line to stamp [mm:ss.xx] timestamps → outputs LRC format
//
// The result is saved to trackForm.lyrics as either plain text or LRC.

function LyricsEditor({ lyrics, onChange, audioFile, audioUrl, trackId }) {
  const [mode, setMode]           = React.useState('paste');
  // "Write them for me": the machine listens to the song and puts a draft with
  // timings in the box. Only on a song that already exists, because the audio
  // has to be in storage for anything to listen to it.
  const [draft, setDraft]         = React.useState({ busy: false, error: '', heard: null, coverage: null, gap: null, source: null });
  // Pressing the button on a song whose words the artist typed themselves would
  // replace them, with no undo. Ten of Steve's own songs are in that state.
  // Ask once before doing it, and only when there is something to lose.
  const [confirmOverwrite, setConfirmOverwrite] = React.useState(false);
  // How long the machine has been listening. There is no real progress to
  // report: Deepgram answers once, at the end, and says nothing in between.
  // So the bar is drawn from elapsed time against how long this song should
  // take, and it is honest about that rather than inventing percentages.
  const [waited, setWaited] = React.useState(0);
  const [rawText, setRawText]     = React.useState(lyrics || '');
  const [lines, setLines]         = React.useState([]);
  const [stamped, setStamped]     = React.useState([]);
  const [playing, setPlaying]     = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [ready, setReady]         = React.useState(false);
  const audioRef                  = React.useRef(null);
  const tapBtn                    = React.useRef(null);

  // When switching to sync mode, parse rawText into lines
  const enterSyncMode = () => {
    const parsed = rawText.split('\n').map(l => l.trim()).filter(Boolean);
    if (parsed.length === 0) return;
    setLines(parsed);
    setStamped(parsed.map(() => null)); // null = not yet stamped
    setMode('sync');
    setCurrentTime(0);
    setPlaying(false);
  };

  const exitSyncMode = () => {
    setMode('paste');
    setPlaying(false);
    if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; }
  };

  // Build audio src from file or existing url
  const audioSrc = React.useMemo(() => {
    if (audioFile) return URL.createObjectURL(audioFile);
    if (audioUrl) return audioUrl;
    return null;
  }, [audioFile, audioUrl]);

  // Sync time display
  React.useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onTime = () => setCurrentTime(el.currentTime);
    const onEnded = () => setPlaying(false);
    el.addEventListener('timeupdate', onTime);
    el.addEventListener('ended', onEnded);
    return () => { el.removeEventListener('timeupdate', onTime); el.removeEventListener('ended', onEnded); };
  }, [mode]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) { el.pause(); setPlaying(false); }
    else { el.play(); setPlaying(true); }
  };

  // Stamp current time for next unstamped line
  const stampNext = () => {
    const el = audioRef.current;
    if (!el) return;
    const t = el.currentTime;
    setStamped(prev => {
      const next = [...prev];
      const idx = next.findIndex(s => s === null);
      if (idx >= 0) next[idx] = t;
      return next;
    });
    // Focus back on the tap button immediately
    tapBtn.current?.focus();
  };

  // Keyboard shortcut: Space = stamp (when in sync mode)
  React.useEffect(() => {
    if (mode !== 'sync') return;
    const onKey = (e) => {
      if (e.code === 'Space' && e.target === tapBtn.current) {
        e.preventDefault();
        stampNext();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [mode, stamped]);

  // Build LRC output and propagate to parent
  React.useEffect(() => {
    if (mode !== 'sync') return;
    const allStamped = stamped.every(s => s !== null);
    if (!allStamped) return;
    const lrc = lines.map((line, i) => {
      const t = stamped[i];
      const mm = String(Math.floor(t / 60)).padStart(2, '0');
      const ss = String((t % 60).toFixed(2)).padStart(5, '0');
      return `[${mm}:${ss}]${line}`;
    }).join('\n');
    onChange(lrc);
    setRawText(lrc);
  }, [stamped, lines, mode]);

  // Format seconds as mm:ss
  const fmt = (t) => {
    const mm = String(Math.floor(t / 60)).padStart(2, '0');
    const ss = String(Math.floor(t % 60)).padStart(2, '0');
    return `${mm}:${ss}`;
  };

  const nextUnstampedIdx = stamped.findIndex(s => s === null);
  const allDone = stamped.length > 0 && stamped.every(s => s !== null);

  // ── Paste mode ──────────────────────────────────────────────────────────────
  // Handle .lrc file import
  const handleLrcImport = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target.result;
      setRawText(text);
      onChange(text);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  // THE WARNING HAS TO SURVIVE CLOSING THE PAGE. It used to live only in this
  // component's state, so it appeared in the session where you pressed the button
  // and nowhere else: come back tomorrow to finish editing and you would see a
  // third of a song with nothing telling you so. The measurements are on the row,
  // so read them when the editor opens.
  React.useEffect(() => {
    let gone = false;
    if (!trackId) return;
    (async () => {
      const { data } = await supabase.from('tracks')
        .select('lyrics_status, lyrics_confidence, lyrics_coverage, lyrics_gap, lyrics_source')
        .eq('id', trackId).maybeSingle();
      if (gone || !data || data.lyrics_status !== 'done') return;
      if (!String(data.lyrics_source || '').startsWith('machine')) return;   // their own words need no warning
      setDraft(d => (d.busy ? d : { busy: false, error: '', heard: data.lyrics_confidence, coverage: data.lyrics_coverage, gap: data.lyrics_gap, source: data.lyrics_source }));
    })();
    return () => { gone = true; };
  }, [trackId]);

  // Ask the database first: it is the thing that decides whether this artist may,
  // and it answers with a sentence worth showing. Then the background function
  // does the listening, which takes longer than a page wants to wait, so the
  // song's own row is watched until the draft lands.
  const writeThemForMe = async () => {
    if (!trackId || draft.busy) return;
    // A machine draft can be replaced freely. Words the artist typed cannot.
    const theirs = String(rawText || '').trim() && !String(draft.source || '').startsWith('machine');
    if (theirs && !confirmOverwrite) { setConfirmOverwrite(true); return; }
    setConfirmOverwrite(false);
    setDraft({ busy: true, error: '', heard: null, coverage: null, gap: null, source: null });
    try {
      const { error: gateError } = await supabase.rpc('request_lyrics_draft', { p_track_id: trackId });
      if (gateError) { setDraft({ busy: false, error: gateError.message, heard: null, coverage: null, gap: null, source: null }); return; }

      const { data: { session } } = await supabase.auth.getSession();
      fetch('/.netlify/functions/transcribe-lyrics-background', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (session?.access_token || '') },
        body: JSON.stringify({ track_id: trackId }),
      }).catch(() => {});

      // it answers 202 at once and finishes in its own time, so watch the row
      const started = Date.now();
      setWaited(0);
      const clock = setInterval(() => setWaited(Math.round((Date.now() - started) / 1000)), 500);
      const stop = () => clearInterval(clock);
      const tick = async () => {
        if (Date.now() - started > 5 * 60 * 1000) {
          stop();
          setDraft({ busy: false, error: 'That took longer than it should have. Try again.', heard: null, coverage: null, gap: null, source: null });
          return;
        }
        const { data } = await supabase.from('tracks')
          .select('lyrics, lyrics_status, lyrics_confidence, lyrics_coverage, lyrics_gap, lyrics_source').eq('id', trackId).maybeSingle();
        if (data?.lyrics_status === 'done') {
          stop();
          setRawText(data.lyrics || '');
          onChange(data.lyrics || '');
          setDraft({ busy: false, error: '', heard: data.lyrics_confidence, coverage: data.lyrics_coverage, gap: data.lyrics_gap, source: data.lyrics_source });
          return;
        }
        if (data?.lyrics_status === 'failed') {
          stop();
          setDraft({ busy: false, error: 'The machine could not hear this one. The words are still yours to paste.', heard: null, coverage: null, gap: null, source: null });
          return;
        }
        setTimeout(tick, 4000);
      };
      setTimeout(tick, 4000);
    } catch (e) {
      setDraft({ busy: false, error: e.message || 'Something went wrong.', heard: null, coverage: null, gap: null });
    }
  };

  if (mode === 'paste') {
    return (
      <div>
        {/* The "Create synced lyrics in 5 min · Open Studio" banner was here.
            It sent people to lyrics.feelzmachine.com, a different site, in a
            new tab, in the middle of filling in a form. Whatever they did
            there had to be carried back by hand, and the banner never said
            so. Transcription belongs inside this editor; until it is, no
            banner is better than a door out of the app. */}
        <div className="flex items-center justify-between mb-1.5">
          <FieldLabel>Lyrics (optional)</FieldLabel>
          <div className="flex items-center space-x-2">
            {/* .lrc file import */}
            <label className="flex items-center space-x-1 text-[10px] text-white/40 hover:text-purple-400 transition font-medium cursor-pointer">
              <input type="file" accept=".lrc,.txt" onChange={handleLrcImport} className="hidden" />
              <Upload className="w-3 h-3" />
              <span>Import .lrc</span>
            </label>
            {trackId && (
              <button type="button" onClick={writeThemForMe} disabled={draft.busy}
                aria-label={confirmOverwrite ? 'Replace your lyrics with a machine draft' : 'Write the lyrics for me'}
                className={`flex items-center space-x-1 text-[10px] transition font-medium disabled:opacity-50 ${confirmOverwrite ? 'text-amber-300 hover:text-amber-200' : 'text-purple-400 hover:text-purple-300'}`}>
                {draft.busy ? <Loader className="w-3 h-3 animate-spin" /> : <Zap className="w-3 h-3" />}
                <span>{draft.busy ? 'Listening…' : confirmOverwrite ? 'Replace what I wrote?' : 'Write them for me'}</span>
              </button>
            )}
            {confirmOverwrite && !draft.busy && (
              <button type="button" onClick={() => setConfirmOverwrite(false)}
                className="text-[10px] text-white/40 hover:text-white/70 transition font-medium">
                Keep mine
              </button>
            )}
            {(audioFile || audioUrl) && rawText.trim() && (
              <button type="button" onClick={enterSyncMode}
                className="flex items-center space-x-1 text-[10px] text-purple-400 hover:text-purple-300 transition font-medium">
                <Zap className="w-3 h-3" />
                <span>Sync to audio →</span>
              </button>
            )}
          </div>
        </div>
        <textarea rows={4} value={rawText}
          onChange={e => { setRawText(e.target.value); onChange(e.target.value); }}
          placeholder={trackId
            ? "Paste lyrics here, one line per row…\n\nOr press Write them for me and the machine will listen to your song and put a first draft here, timed. Fix what it got wrong."
            : "Paste lyrics here, one line per row…\n\nOnce the song is saved you can have the machine write a first draft for you."}
          className="w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none resize-none font-mono leading-relaxed" />
        {draft.error && (
          <p className="text-[10px] text-amber-400 mt-1 flex items-start space-x-1">
            <AlertCircle className="w-2.5 h-2.5 mt-0.5 shrink-0" /><span>{draft.error}</span>
          </p>
        )}
        {draft.busy && (() => {
          // Two passes: a quick one, then a slower, better one on songs the
          // quick pass could not hear through. So budget for the slow path and
          // let it finish early, rather than promising a time it then misses.
          // Hold at 95 until the row actually says done: a bar that sits on
          // 100 while nothing happens is worse than one that waits.
          const expected = 150;
          const pct = Math.min(95, Math.round((waited / expected) * 100));
          const mm = String(Math.floor(waited / 60)), ss = String(waited % 60).padStart(2, '0');
          return (
            <div className="mt-2" role="status" aria-live="polite"
                 aria-label={`Writing your lyrics, ${waited} seconds so far`}>
              <div className="h-1 w-full bg-white/[0.08] rounded-full overflow-hidden">
                <div className="h-full bg-purple-400 rounded-full transition-all duration-500 ease-out"
                     style={{ width: pct + '%' }} />
              </div>
              <p className="text-[10px] text-white/40 mt-1.5 flex items-center justify-between">
                <span>
                  {waited < 45
                    ? 'Listening to your song.'
                    : waited < 100
                      ? 'The music is busy, so it is listening again more carefully.'
                      : 'Still going. Long songs take the longest.'}
                  {' '}You can carry on filling this in meanwhile.
                </span>
                <span className="tabular-nums text-white/30 shrink-0 ml-2">{mm}:{ss}</span>
              </p>
            </div>
          );
        })()}
        {/* WHAT IS MISSING, NOT HOW SURE IT IS. This used to warn when confidence
            was low. GAS came back at 0.98 with half the song missing, so that
            warning would never have shown and the artist would have been handed
            half a song and told nothing. Confidence rates what was heard; it is
            silent about what was not. So the thing worth saying is how much of
            the song has words in it, and whether there is a hole in the middle. */}
        {draft.gap !== null && draft.gap >= 25 && (
          <p className="text-[10px] text-amber-400 mt-1 flex items-start space-x-1">
            <AlertCircle className="w-2.5 h-2.5 mt-0.5 shrink-0" />
            <span>There is a {Math.round(draft.gap)} second stretch with no words in it. If you sing there, the music was too loud to hear through and that part is missing.</span>
          </p>
        )}
        {draft.coverage !== null && draft.coverage < 0.45 && (draft.gap === null || draft.gap < 25) && (
          <p className="text-[10px] text-amber-400 mt-1 flex items-start space-x-1">
            <AlertCircle className="w-2.5 h-2.5 mt-0.5 shrink-0" />
            <span>Only about {Math.round(draft.coverage * 100)}% of this song came back with words. Read it against the track before you keep it.</span>
          </p>
        )}
        {draft.coverage !== null && draft.coverage >= 0.45 && (draft.gap === null || draft.gap < 25) && (
          <p className="text-[10px] text-white/40 mt-1">Draft written. Read it through and fix what it got wrong.</p>
        )}
        {rawText.includes('[0') && (
          <p className="text-[10px] text-purple-400 mt-1 flex items-center space-x-1">
            <Zap className="w-2.5 h-2.5" /><span>LRC timestamps detected, lyrics will sync to audio on every platform</span>
          </p>
        )}
      </div>
    );
  }

  // ── Sync mode ───────────────────────────────────────────────────────────────
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <FieldLabel>Lyrics Sync Editor</FieldLabel>
        <button type="button" onClick={exitSyncMode}
          className="text-[10px] text-white/30 hover:text-white/60 transition">← Back to edit</button>
      </div>

      {/* Instructions */}
      <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-xs text-purple-300 space-y-1">
        <p className="font-semibold">How to sync:</p>
        <p>1. Press Play, then tap <strong>Stamp line</strong> (or Space) at the exact moment each line starts.</p>
        <p>2. Work through all {lines.length} lines. You can redo from the start if you make a mistake.</p>
      </div>

      {/* Audio player */}
      {audioSrc && (
        <audio ref={audioRef} src={audioSrc} onCanPlay={() => setReady(true)} preload="metadata" />
      )}

      <div className="flex items-center space-x-3">
        <button type="button" onClick={togglePlay} disabled={!audioSrc}
          className="flex items-center space-x-2 px-4 py-2 bg-white text-black rounded-xl text-sm font-bold disabled:opacity-40 transition hover:bg-white/90">
          {playing ? <Loader className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          <span>{playing ? 'Playing…' : 'Play'}</span>
        </button>
        <span className="text-sm font-mono text-white/50">{fmt(currentTime)}</span>
        {playing && nextUnstampedIdx >= 0 && (
          <button ref={tapBtn} type="button" onClick={stampNext}
            className="flex-1 py-2.5 rounded-xl bg-purple-500 hover:bg-purple-400 active:scale-95 text-white text-sm font-bold transition focus:outline-none focus:ring-2 focus:ring-purple-400">
            ⏱ Stamp line {nextUnstampedIdx + 1} / {lines.length}
          </button>
        )}
        {allDone && (
          <div className="flex-1 py-2.5 rounded-xl bg-green-500/20 border border-green-500/30 text-green-400 text-sm font-bold text-center">
            ✓ All {lines.length} lines synced!
          </div>
        )}
      </div>

      {/* Redo button */}
      {stamped.some(s => s !== null) && !allDone && (
        <button type="button" onClick={() => { setStamped(lines.map(() => null)); setCurrentTime(0); if (audioRef.current) { audioRef.current.pause(); audioRef.current.currentTime = 0; } setPlaying(false); }}
          className="text-[10px] text-white/20 hover:text-white/50 transition">
          ↺ Start over
        </button>
      )}

      {/* Lines list */}
      <div className="space-y-1 max-h-48 overflow-y-auto rounded-xl bg-white/[0.03] p-3 border border-white/[0.06]">
        {lines.map((line, i) => (
          <div key={i} className={`flex items-center space-x-2 px-2 py-1 rounded-lg text-xs transition ${
            i === nextUnstampedIdx ? 'bg-purple-500/20 text-white' :
            stamped[i] !== null ? 'text-green-400/70' : 'text-white/25'
          }`}>
            <span className="font-mono w-12 flex-shrink-0 text-[10px]">
              {stamped[i] !== null ? `[${String(Math.floor(stamped[i]/60)).padStart(2,'0')}:${String((stamped[i]%60).toFixed(2)).padStart(5,'0')}]` : '[ -- ]'}
            </span>
            <span className="truncate">{line}</span>
            {i === nextUnstampedIdx && playing && (
              <span className="ml-auto text-purple-400 animate-pulse flex-shrink-0">← next</span>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Versions editor ──────────────────────────────────────────────────────────

function VersionsEditor({ versions, setVersions }) {
  const add    = () => setVersions([...versions, { version_name: '', version_type: 'remix', file: null }]);
  const remove = (i) => setVersions(versions.filter((_, idx) => idx !== i));
  const update = (i, field, val) => { const n = [...versions]; n[i][field] = val; setVersions(n); };

  if (!versions.length) return (
    <button type="button" onClick={add}
      className="flex items-center space-x-1 px-3 py-1.5 bg-white/[0.06] rounded-lg text-xs text-white/60 hover:bg-white/[0.1] transition">
      <Plus className="w-3 h-3" /><span>Add Version</span>
    </button>
  );
  return (
    <div className="space-y-2">
      {versions.map((ver, i) => (
        <div key={i} className="grid grid-cols-1 md:grid-cols-3 gap-2 p-3 bg-white/[0.03] rounded-lg">
          <input type="text" placeholder="Version name" value={ver.version_name}
            onChange={(e) => update(i, 'version_name', e.target.value)}
            className="px-3 py-2 bg-white/[0.06] rounded-lg text-white text-sm outline-none" />
          <select value={ver.version_type} onChange={(e) => update(i, 'version_type', e.target.value)}
            className="px-3 py-2 bg-white/[0.06] rounded-lg text-white text-sm outline-none">
            {VERSION_TYPES.map(v => <option key={v.value} value={v.value}>{v.label}</option>)}
          </select>
          <div className="flex items-center space-x-2">
            <input type="file" accept=".wav,.mp3,.flac,.m4a,.ogg,.aac"
              onChange={(e) => update(i, 'file', e.target.files[0])}
              className="flex-1 text-xs text-white/40 file:mr-2 file:py-1.5 file:px-2 file:rounded file:border-0 file:bg-white/[0.06] file:text-white/50 file:text-xs" />
            <button type="button" onClick={() => remove(i)}
              className="p-1.5 bg-red-500/10 rounded hover:bg-red-500/20 transition">
              <Trash2 className="w-3.5 h-3.5 text-red-400" />
            </button>
          </div>
        </div>
      ))}
      <button type="button" onClick={add}
        className="flex items-center space-x-1 px-3 py-1.5 bg-white/[0.06] rounded-lg text-xs text-white/60 hover:bg-white/[0.1] transition">
        <Plus className="w-3 h-3" /><span>Add Another Version</span>
      </button>
    </div>
  );
}

// ─── AddTrackToAlbum ──────────────────────────────────────────────────────────
// Full track upload form scoped to an existing album (used inside the Manage > Albums editor)

function AddTrackToAlbum({
  album,
  existingTrackCount,
  artist,
  // Needed for tracks.created_by. The album path is a separate component
  // from the single-track upload and does not call useAuth itself, so
  // without this prop every album track would record a null uploader while
  // single uploads recorded a real one.
  user,
  isPremium,
  canAddDownloadSale,
  downloadSalesRemaining,
  downloadSalesLimit,
  uploadFile,
  convertAndUploadAudio,
  saveCollaborations,
  converting,
  convProgress,
  convError,
  onTrackAdded,   // callback: receives newly-added track row
  onCancel,
}) {
  const [trackForm, setTrackForm]       = useState({
    ...BLANK_TRACK,
    track_number: String(existingTrackCount + 1),
    // Follows the album: a track added to a published album goes live with it,
    // a track added to a draft album stays a draft.
    is_published: album?.is_published !== false,
  });
  const [versionFiles, setVersionFiles] = useState([]);
  const [stemFiles, setStemFiles]       = useState([]);
  const [collaborators, setCollaborators] = useState([]);
  const [uploading, setUploading]       = useState(false);
  const [message, setMessage]           = useState({ type: '', text: '' });
  // The card shown once the track is up.
  const [done, setDone]                 = useState(null);

  const isWorking = uploading || converting;

  // ── ONE TAP, ONE TRACK ────────────────────────────────────────────────────
  //
  // A ref rather than the `uploading` state, because state is the thing that
  // was too slow. The submit button is disabled on `isWorking`, but nothing
  // set `uploading` until after the duplicate-title query below had come back,
  // and that is a round trip to Frankfurt. For the whole of it the button was
  // still live, so a second tap started a second upload, and because neither
  // had written anything yet both passed the duplicate check and both went on
  // to upload their own copy of the audio and insert their own row.
  //
  // That is not theoretical. One account produced five copies of the same
  // track 0.85 seconds apart, another three, another two, each with its own
  // file in storage.
  //
  // A ref is set synchronously, so the second call returns on the line below
  // before React has rendered anything.
  const submitInFlight = useRef(false);

  const showMessage = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitInFlight.current) return;
    submitInFlight.current = true;
    try {
      await submitTrack();
    } finally {
      submitInFlight.current = false;
    }
  };

  const submitTrack = async () => {
    // Also here, not only on blur: a title typed and submitted without leaving
    // the field has never been through the blur handler.
    {
      const cleaned = cleanTrackTitle(trackForm.title, artist?.artist_name);
      if (cleaned !== trackForm.title) { trackForm.title = cleaned; setTrackForm(f => ({ ...f, title: cleaned })); }
    }
    if (!trackForm.audio_file) { showMessage('error', 'Audio file is required'); return; }
    if (!trackForm.title.trim()) { showMessage('error', 'Track title is required'); return; }
    if (!trackForm.cover_file && !album?.cover_artwork_url) { showMessage('error', 'Add artwork, or give the album a cover first'); return; }

    // Duplicate title check within this album
    const normTitle = trackForm.title.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const { data: existingTitles } = await supabase
      .from('tracks').select('title').eq('artist_id', artist.id);
    if (existingTitles?.some(t => t.title.toLowerCase().replace(/[^a-z0-9]/g, '') === normTitle)) {
      showMessage('error', `You already have a track called "${trackForm.title.trim()}". Please use a unique title.`);
      return;
    }

    setUploading(true);
    try {
      const fileUrl = await convertAndUploadAudio(trackForm.audio_file, 'tracks/');
      let coverUrl = null;
      if (trackForm.cover_file) {
        showMessage('info', 'Uploading cover artwork…');
        coverUrl = await uploadFile(trackForm.cover_file, 'covers/');
      }
      // No artwork of its own: use the album cover.
      if (!coverUrl) coverUrl = album?.cover_artwork_url || null;
      // tracks has a check constraint, require_artwork_to_publish, refusing
      // any published row with no cover_artwork_url. Without this check the
      // insert fails with 23514 and the artist sees nothing useful.
      if (trackForm.is_published && !coverUrl) {
        setUploading(false);
        showMessage('error', 'This track needs cover artwork before it can be published. Add artwork, or untick Published to save it as a draft.');
        return;
      }

      showMessage('info', 'Saving track…');
      const { data, error } = await supabase.from('tracks').insert([{
        artist_id:         artist.id,
        album_id:          album.id,
        title:             trackForm.title.trim(),
        slug:              slugify(trackForm.title),
        genre:             trackForm.genre,
        // The blend. R&B with Afrobeats under it is two genres and picking
        // one of them loses half the answer, which costs the artist twice:
        // once in browse, where they appear under a label that is only
        // partly true, and once in the recommender, which matches on genre
        // and so only ever introduces them to half their audience.
        //
        // Null rather than '' when unset, and never the same as the primary:
        // a track tagged Afrobeats/Afrobeats would count double on a genre
        // match and quietly outrank honestly tagged tracks.
        genre_secondary:   (trackForm.genre_secondary && trackForm.genre_secondary !== trackForm.genre)
                             ? trackForm.genre_secondary
                             : null,
        mood:              trackForm.mood,
        lyrics:            trackForm.lyrics || null,
        lyrics_theme:      trackForm.lyrics_theme || null,
        file_url:          fileUrl,
        cover_artwork_url: coverUrl,
        track_number:      parseInt(trackForm.track_number) || (existingTrackCount + 1),
        is_explicit:       trackForm.is_explicit,
        is_downloadable:   trackForm.is_downloadable,
        is_published:      trackForm.is_published,
        is_premium:        trackForm.is_premium,
        download_price:    parseFloat(trackForm.download_price) || 0,
        featured:          trackForm.featured,
        has_versions:      trackForm.has_versions,
        pay_what_you_want: trackForm.pay_what_you_want || false,
        minimum_price:     pwywMinimum(trackForm),
        is_preorder:       trackForm.is_preorder || false,
        release_date:      trackForm.is_preorder ? localInputToInstant(trackForm.release_date) : null,
        // Forced back to false when the track is not a pre-order, so a flag
        // set and then cancelled cannot sit on the row waiting to surprise
        // somebody the next time pre-order is switched on.
        preorder_early_access: (trackForm.is_preorder && trackForm.preorder_early_access) || false,
        youtube_url:       trackForm.youtube_url?.trim() || null,
        ai_content:        trackForm.ai_content || 'human',
        is_beat:           trackForm.is_beat || false,
        is_podcast:        trackForm.is_podcast || false,
        // Who uploaded it. tracks recorded created_at and nothing about who,
        // so working out who published a given track meant looking at who
        // owns the artist and guessing from the timestamps.
        created_by:        user?.id || null,
        // Supplied by the artist, never generated here: an invented ISRC
        // collides with somebody else's real recording. Stored canonically,
        // upper case with the dashes stripped, so ZA-A2B-25-00001 and
        // ZAA2B2500001 are one value. Empty stays null rather than ''.
        isrc:              normaliseIsrc(trackForm.isrc),
        // Null, not 0, when it is not an episode or the field was left blank.
        // An episode with no number still publishes; it just sorts by date
        // with the rest of the unnumbered ones.
        episode_number:    trackForm.is_podcast && String(trackForm.episode_number).trim() !== ''
                             ? parseInt(trackForm.episode_number, 10) || null
                             : null,
        bpm:               trackForm.bpm ? parseInt(trackForm.bpm) : null,
        beat_key:          trackForm.beat_key || null,
        beat_scale:        trackForm.beat_scale || null,
        beat_licence:      trackForm.beat_licence ? JSON.stringify(trackForm.beat_licence) : null,
      }]).select();
      if (error) throw error;
      const trackId = data[0].id;

      if (stemFiles.length > 0) {
        showMessage('info', 'Saving stem files…');
        const stemInserts = stemFiles.map(s => ({
          track_id: trackId,
          file_name: s.name,
          file_url: s.url,
          file_size: s.size,
        }));
        try { await supabase.from('track_stems').insert(stemInserts); } catch {}
        setStemFiles([]);
      }

      if (trackForm.has_versions && versionFiles.length > 0) {
        for (const ver of versionFiles) {
          if (ver.file) {
            showMessage('info', `Uploading version: ${ver.version_name}…`);
            const verUrl = await convertAndUploadAudio(ver.file, 'versions/');
            await supabase.from('track_versions').insert([{
              track_id: trackId, version_name: ver.version_name,
              version_type: ver.version_type, file_url: verUrl,
            }]);
          }
        }
      }

      if (collaborators.length > 0) {
        showMessage('info', 'Sending collab requests…');
        await saveCollaborations(trackId, collaborators);
      }

      // No per-track notification for album tracks, album release sends its own
      showMessage('success', `"${trackForm.title}" added to album!`);
      setDone({
        kind: 'track', title: trackForm.title,
        cover: data[0].cover_artwork_url || album?.cover_artwork_url || null,
        published: !!data[0].is_published,
        href: data[0].slug ? `/track/${data[0].slug}` : null,
        trackId: data[0].id || null,
      });
      onTrackAdded(data[0]);

    } catch (err) {
      // Logged as well as shown: the artist gets a readable message, and the
      // console keeps the full object for whoever diagnoses it afterwards.
      console.error('[upload] failed:', err);
      showMessage('error', 'Upload failed: ' + describeError(err));
    }
    setUploading(false);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4 pt-2">
      <UploadDoneCard done={done} onClose={() => setDone(null)} />
      {/* Toast */}
      {message.text && (
        <div className={`p-3 rounded-lg text-sm flex items-start space-x-2 ${
          message.type === 'success' ? 'bg-green-500/10 border border-green-500/20 text-green-400'
          : message.type === 'info'  ? 'bg-blue-500/10 border border-blue-500/20 text-blue-400'
          : 'bg-red-500/10 border border-red-500/20 text-red-400'
        }`}>
          {message.type === 'error' && <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />}
          <span>{message.text}</span>
        </div>
      )}
      {converting && <ConversionBanner progress={convProgress} />}
      {convError && <div className="p-3 rounded-lg text-sm bg-red-500/10 border border-red-500/20 text-red-400">{convError}</div>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <FieldLabel>Track Title *</FieldLabel>
          <FInput type="text" required value={trackForm.title}
            onChange={(e) => setTrackForm({ ...trackForm, title: e.target.value })}
            onBlur={(e) => setTrackForm(prev => ({ ...prev, title: normaliseTitleCase(cleanTrackTitle(e.target.value, artist?.artist_name)) }))} />
        </div>
        <div>
          <FieldLabel>Track Number</FieldLabel>
          <FInput type="number" min="1" value={trackForm.track_number}
            onChange={(e) => setTrackForm({ ...trackForm, track_number: e.target.value })} />
        </div>
        <div>
          <FieldLabel>Genre</FieldLabel>
          <FSelect value={trackForm.genre}
            onChange={(e) => setTrackForm({ ...trackForm, genre: e.target.value })}>
            <option value="">Select genre…</option>
            {GENRES.map(g => <option key={g} value={g}>{g}</option>)}
          </FSelect>
        </div>
        <div>
          <FieldLabel>Second genre (optional)</FieldLabel>
          <FSelect value={trackForm.genre_secondary}
            onChange={(e) => setTrackForm({ ...trackForm, genre_secondary: e.target.value })}>
            <option value="">None</option>
            {GENRES.filter(g => g !== trackForm.genre)
                   .map(g => <option key={g} value={g}>{g}</option>)}
          </FSelect>
          <p className="text-[11px] text-white/35 mt-1.5 leading-relaxed">
            For a blend. R&amp;B built on Afrobeats drums is both, and tagging
            only one means half the people who would like it never see it.
          </p>
        </div>
        <div>
          <FieldLabel>Mood</FieldLabel>
          <FSelect value={trackForm.mood}
            onChange={(e) => setTrackForm({ ...trackForm, mood: e.target.value })}>
            <option value="">Select mood…</option>
            {MOODS.map(m => <option key={m} value={m}>{m}</option>)}
          </FSelect>
        </div>
        <TierGate feature="download_sales" inline>
          <div>
            <FieldLabel>
              Download Price (USD)
              {!isPremium && downloadSalesLimit > 0 && (
                <span className="ml-2 text-[10px] text-white/30 font-normal">
                  {downloadSalesRemaining > 0
                    ? `${downloadSalesRemaining} of ${downloadSalesLimit} remaining this month`
                    : 'Monthly limit reached'}
                </span>
              )}
            </FieldLabel>
            {canAddDownloadSale || parseFloat(trackForm.download_price) > 0 ? (
              <FInput type="number" min="0" step="0.01" value={trackForm.download_price}
                onChange={(e) => setTrackForm({ ...trackForm, download_price: e.target.value })} />
            ) : (
              <div className="px-3 py-2.5 bg-white/[0.03] rounded-lg border border-white/[0.06] text-xs text-white/30">
                Monthly limit reached (2/month on Pro), upgrade to Premium for unlimited
              </div>
            )}
          </div>
        </TierGate>
        {trackForm.is_downloadable && parseFloat(trackForm.download_price) > 0 && (
          <div className="md:col-span-2 space-y-2">
            <div className="flex items-center space-x-3">
              <Toggle value={trackForm.pay_what_you_want}
                onChange={() => setTrackForm({ ...trackForm, pay_what_you_want: !trackForm.pay_what_you_want })} />
              <span className="text-xs text-white/50">Pay What You Want</span>
            </div>
            {trackForm.pay_what_you_want && (
              <div>
                <FieldLabel>Minimum Price (0 = free)</FieldLabel>
                <FInput type="number" min="0" step="0.01" value={trackForm.minimum_price}
                  onChange={(e) => setTrackForm({ ...trackForm, minimum_price: e.target.value })} />
              </div>
            )}
          </div>
        )}
      </div>

      {!trackForm.is_beat && (
        <TierGate feature="lyrics" inline>
          <LyricsEditor
            lyrics={trackForm.lyrics}
            onChange={val => setTrackForm({ ...trackForm, lyrics: val })}
            audioFile={trackForm.audio_file}
            audioUrl={null}
          />
        </TierGate>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <FieldLabel>Audio File * (.mp3, .wav, .flac)</FieldLabel>
          <input type="file" accept=".wav,.mp3,.flac,.m4a,.ogg,.aac"
            onChange={(e) => {
              const f = e.target.files[0];
              if (f && f.size > 500 * 1024 * 1024) { showMessage('error', 'File too large! Max 500MB'); return; }
              setTrackForm(prev => ({ ...prev, audio_file: f }));
            }}
            className="w-full text-sm text-white/60 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white/[0.06] file:text-white/60 file:text-sm hover:file:bg-white/[0.1]" />
          {trackForm.audio_file && (
            <div className="mt-1 space-y-0.5">
              <p className="text-xs text-white/30">{trackForm.audio_file.name} ({(trackForm.audio_file.size / (1024 * 1024)).toFixed(1)}MB)</p>
              {trackForm.audio_file.name.toLowerCase().endsWith('.wav') && (
                <p className="text-xs text-purple-400/70 flex items-center space-x-1">
                  <Zap className="w-3 h-3" /><span>Will be converted to MP3 at 320kbps</span>
                </p>
              )}
            </div>
          )}
        </div>
        <div>
          <FieldLabel>{album?.cover_artwork_url ? 'Track Artwork (optional, uses the album cover)' : 'Cover Artwork (.jpg, .png)'}</FieldLabel>
          <input type="file" accept=".jpg,.jpeg,.png,.webp"
            onChange={(e) => setTrackForm(prev => ({ ...prev, cover_file: e.target.files[0] }))}
            className="w-full text-sm text-white/60 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white/[0.06] file:text-white/60 file:text-sm hover:file:bg-white/[0.1]" />
        </div>
      </div>

      <TierGate feature="video_backdrop" inline>
        <YoutubeField
          value={trackForm.youtube_url}
          onChange={(val) => setTrackForm({ ...trackForm, youtube_url: val })}
        />
      </TierGate>

      {/* ISRC. Optional, and it has to stay optional: plenty of independent
          artists do not have one, and refusing their upload over it would be
          absurd. For the ones who do, it is how a play on here is matched to
          the right recording when royalties are reported elsewhere, and how
          the same song is recognised across services.

          Deliberately not generated for anybody who leaves it blank. An
          invented code is somebody else's real recording, and the damage
          lands on them rather than on us. */}
      <div>
        <FieldLabel>ISRC (optional)</FieldLabel>
        <input
          type="text"
          value={trackForm.isrc}
          onChange={(e) => setTrackForm({ ...trackForm, isrc: e.target.value })}
          placeholder="ZA-A2B-25-00001"
          maxLength={20}
          spellCheck={false}
          autoCapitalize="characters"
          className="w-full px-3.5 py-2.5 bg-white/[0.03] border border-white/10 rounded-xl text-sm text-white placeholder-white/25 focus:outline-none focus:border-purple-400/40 font-mono tracking-wide"
        />
        <p className="text-[11px] text-white/35 mt-1.5 leading-relaxed">
          The code for this specific recording, from your distributor or your
          national ISRC agency. Dashes optional. Leave it blank if you do not
          have one.
        </p>
      </div>

      <div>
        <FieldLabel>AI Content Disclosure <span className="text-red-400">*</span></FieldLabel>
        <div className="flex flex-wrap gap-2">
          {[
            { key: 'human',       label: 'Fully Human-Made' },
            { key: 'ai_assisted', label: 'AI-Assisted' },
            { key: 'ai_generated', label: 'AI-Generated' },
          ].map(opt => (
            <button key={opt.key} type="button"
              onClick={() => setTrackForm({ ...trackForm, ai_content: opt.key })}
              className={`text-xs px-3 py-1.5 rounded-lg border transition ${trackForm.ai_content === opt.key ? 'bg-purple-500 text-white border-purple-500 font-semibold' : 'bg-white/[0.04] text-white/50 border-white/10'}`}>
              {opt.label}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-white/30 mt-1.5">Shown publicly on the track. Misrepresenting AI use may be corrected after manual review.</p>
      </div>

      {/* PODCAST EPISODE.
          Not a new upload flow and not a new table. An episode is a track: it
          plays in the same player, it has the same page, it shares the same
          way, and it sits on the artist's profile with everything else they
          have put out.
          What the toggle changes is narrow and deliberate. An episode is kept
          out of the places where somebody is looking for MUSIC: the For You
          feed, the home page rows, browse, and the recommendation engine. It
          is not hidden from the places where somebody is looking for YOU.
          That line is where it is because the alternative, filtering it out of
          all 132 places this app reads the tracks table, is how an episode
          ends up invisible on the artist's own page. */}
      <div>
        <button type="button"
          onClick={() => setTrackForm({ ...trackForm, is_podcast: !trackForm.is_podcast })}
          className={`w-full text-left px-3.5 py-3 rounded-xl border transition ${
            trackForm.is_podcast
              ? 'bg-purple-500/15 border-purple-400/40'
              : 'bg-white/[0.03] border-white/10 hover:bg-white/[0.05]'}`}>
          <div className="flex items-center gap-3">
            <span className={`w-9 h-5 rounded-full flex-shrink-0 relative transition ${trackForm.is_podcast ? 'bg-purple-500' : 'bg-white/15'}`}>
              <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all ${trackForm.is_podcast ? 'left-4.5' : 'left-0.5'}`} />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-white">This is a podcast episode</span>
              <span className="block text-[11px] text-white/40 mt-0.5">
                It stays off the music feeds, the home rows, browse and recommendations. It still
                lives on your profile, still plays, and can still be shared by link.
              </span>
            </span>
          </div>
        </button>

        {trackForm.is_podcast && (
          <div className="mt-2.5">
            <FieldLabel>Episode number</FieldLabel>
            <input
              type="number" min="1" inputMode="numeric"
              value={trackForm.episode_number}
              onChange={e => setTrackForm({ ...trackForm, episode_number: e.target.value })}
              placeholder="1"
              className="w-32 px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none focus:bg-white/[0.1] transition border border-white/[0.06] focus:border-white/20"
            />
            <p className="text-[11px] text-white/30 mt-1.5">
              What orders the episodes on your profile. Leave it blank and this one sits
              with the rest by date.
            </p>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-4">
        {[
          { key: 'is_published',    label: 'Published' },
          // 'featured' deliberately removed: featuring is editorial and is set
          // in admin. An artist should not be able to feature themselves on
          // the home page by toggling a switch on their own upload.
          { key: 'is_explicit',     label: 'Explicit' },
          { key: 'is_downloadable', label: 'Downloadable' },
          { key: 'has_versions',    label: 'Has Versions' },
        ].map(({ key, label, premiumOnly }) => (
          premiumOnly ? (
            <TierGate key={key} feature="download_sales" inline>
              <label className="flex items-center space-x-2 cursor-pointer">
                <Toggle value={trackForm[key]}
                  onChange={() => setTrackForm({ ...trackForm, [key]: !trackForm[key] })} />
                <span className="text-xs text-white/50">{label}</span>
              </label>
            </TierGate>
          ) : (
            <label key={key} className="flex items-center space-x-2 cursor-pointer">
              <Toggle value={trackForm[key]}
                onChange={() => setTrackForm({ ...trackForm, [key]: !trackForm[key] })} />
              <span className="text-xs text-white/50">{label}</span>
            </label>
          )
        ))}
        {/* 'Premium' removed alongside Featured, for the same reason: it is a
            placement decision rather than a property of the track. */}
        <TierGate feature="collaborations" inline>
          <label className="flex items-center space-x-2 cursor-pointer">
            <input type="checkbox"
              checked={trackForm.is_preorder || false}
              disabled={!isPremium}
              title={!isPremium ? 'Pre-order releases require Premium' : ''}
              onChange={() => isPremium && setTrackForm({ ...trackForm, is_preorder: !trackForm.is_preorder })}
              className="rounded border-white/20" />
            <span className="text-xs text-white/50">Pre-order</span>
          </label>
        </TierGate>
      </div>

      {trackForm.is_preorder && (
        <div className="space-y-3">
          <div>
            <FieldLabel>Release Date</FieldLabel>
            <FInput type="datetime-local"
              value={instantToLocalInput(trackForm.release_date)}
              onChange={(e) => setTrackForm({ ...trackForm, release_date: e.target.value })} />
            {/* The timezone is named rather than assumed. An artist releasing
                to a schedule somebody else set needs to see which clock this
                is, not trust that it was handled. */}
            {describeLocalRelease(trackForm.release_date) && (
              <p className="text-[11px] text-white/35 mt-1.5">
                Goes live {describeLocalRelease(trackForm.release_date)}
              </p>
            )}
          </div>

          {/* Off by default, and the warning is the point. The file has no DRM
              on it, so an early copy is out of your hands for good. Somebody
              turning this on should understand that before they do, not find
              out afterwards. */}
          <label className="flex items-start gap-2.5 cursor-pointer rounded-lg bg-white/[0.02] border border-white/[0.06] p-3">
            <input type="checkbox"
              checked={trackForm.preorder_early_access || false}
              onChange={() => setTrackForm({
                ...trackForm,
                preorder_early_access: !trackForm.preorder_early_access,
              })}
              className="rounded border-white/20 mt-0.5" />
            <span>
              <span className="text-xs text-white/70 font-medium">
                Let people who pre-order hear it now
              </span>
              <span className="block text-[11px] text-white/35 mt-0.5">
                {trackForm.preorder_early_access
                  ? 'Anyone who pre-orders can play and download it straight away. The file has no copy protection, so once it is out there you cannot take it back. Only turn this on if an early leak would not hurt the release.'
                  : 'Off: buyers get it on release day, like everyone else. Turn it on to make early access the reason to pre-order.'}
              </span>
            </span>
          </label>
        </div>
      )}

      {trackForm.has_versions && (
        <div className="bg-white/[0.02] rounded-lg p-4 border border-white/[0.06] space-y-3">
          <h4 className="text-sm font-medium text-white">Alternate Versions</h4>
          <VersionsEditor versions={versionFiles} setVersions={setVersionFiles} />
        </div>
      )}

      <TierGate feature="collaborations" inline>
        <CollaboratorSearch collaborators={collaborators}
          setCollaborators={setCollaborators} currentArtistId={artist.id} />
      </TierGate>

      <div className="flex space-x-2 pt-1">
        <button type="submit" disabled={isWorking}
          className="flex-1 py-3 bg-white text-black font-semibold rounded-lg hover:bg-white/90 disabled:opacity-50 transition flex items-center justify-center space-x-2">
          {isWorking ? <Loader className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
          <span>
            {converting ? `Converting… ${convProgress}%`
              : uploading ? 'Uploading…'
              : 'Add Track to Album'}
          </span>
        </button>
        <button type="button" onClick={onCancel}
          className="px-4 py-3 bg-white/[0.06] text-white/60 rounded-lg text-sm transition hover:bg-white/[0.1]">
          Cancel
        </button>
      </div>
    </form>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function TrackUploadPanel() {
  const navigate = useNavigate();
  const { artist, user, refreshProfile, isBeatmaker } = useAuth();
  const { isPremium, canAddDownloadSale, downloadSalesRemaining, downloadSalesLimit, beatLicences, maxBeats, canUploadStems, canUseBeatAnalytics, canUseExclusive } = useTier();

  // STEP ONE OF THE UPLOAD FUNNEL, FIRED WHERE ITS NAME SAYS.
  //
  // upload_opened used to be the first line of uploadTrack(), which only runs
  // when somebody presses SUBMIT. So the step called "opened" was the last
  // thing to happen, not the first, and the funnel's 100% was measured against
  // people who had already finished filling the form in.
  //
  // Everyone who opened this panel and walked away was invisible, and that is
  // the single group a drop-off funnel exists to find. Firing it on mount
  // costs one line and makes every percentage below it mean what it says.
  useEffect(() => { step('upload_opened'); }, []);

  useEffect(() => {
    if (user && !artist) {
      const t = setTimeout(() => refreshProfile(), 800);
      return () => clearTimeout(t);
    }
  }, [user, artist]); // eslint-disable-line react-hooks/exhaustive-deps

  const { convert, converting, progress: convProgress, error: convError } = useAudioConverter();

  const [activeTab, setActiveTab]               = useState('upload');
  const [showHelp, setShowHelp]                 = useState(false);
  const [albums, setAlbums]                     = useState([]);
  const [manageTab, setManageTab]               = useState('tracks');
  const [editingAlbumId, setEditingAlbumId]     = useState(null);
  const [editAlbumForm, setEditAlbumForm]       = useState({});
  const [tracks, setTracks]                     = useState([]);
  const [filteredTracks, setFilteredTracks]     = useState([]);
  const [searchTerm, setSearchTerm]             = useState('');
  const [loading, setLoading]                   = useState(false);
  const [uploading, setUploading]               = useState(false);
  const [message, setMessage]                   = useState({ type: '', text: '' });
  // The card shown once a track or a release is up.
  const [uploadDone, setUploadDone]             = useState(null);
  const closeUploadDone = React.useCallback(() => setUploadDone(null), []);
  const albumSlugRef = React.useRef(null);

  // Upload state
  const [release, setRelease]                   = useState({ ...BLANK_RELEASE, release_type: isBeatmaker ? 'beat' : 'single' });
  // Podcast account: the toggle starts on. See PODCAST_ACCOUNT_SLUG.
  const [trackForm, setTrackForm]               = useState(() => ({
    ...BLANK_TRACK,
    is_podcast: artist?.slug === PODCAST_ACCOUNT_SLUG,
  }));

  // FROM FM STUDIO.
  //
  // Publish in FM Studio bounces the song to a WAV and leaves it in this
  // browser's IndexedDB, then opens this page with ?from=studio. The audio
  // goes straight into the form so the artist only adds artwork and details,
  // and every plan limit applies exactly as it does to any other upload.
  // The record is deleted once read, so it is never picked up twice.
  useEffect(() => {
    if (!/[?&]from=studio\b/.test(window.location.search) || !window.indexedDB) return;
    const req = window.indexedDB.open('fm-studio-handoff', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('bounce');
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction('bounce', 'readwrite');
      const store = tx.objectStore('bounce');
      const get = store.get('latest');
      get.onsuccess = () => {
        const rec = get.result;
        if (!rec || !rec.blob) return;
        store.delete('latest');
        const file = new File([rec.blob], rec.name || 'FM Studio bounce.wav', { type: 'audio/wav' });
        setTrackForm(prev => ({ ...prev, audio_file: file, title: prev.title || rec.title || '' }));
        // Producers credited on the FM Studio project come with it and can't be taken off
        // here: their credit is kept by FM Studio. Roles and splits are still the artist's call.
        const credits = Array.isArray(rec.credits) ? rec.credits.filter(c => c && c.artist_id && c.artist_id !== artist?.id) : [];
        if (credits.length) {
          setCollaborators(prev => {
            const have = new Set(prev.map(c => c.artist_id));
            return prev.map(c => credits.some(k => k.artist_id === c.artist_id) ? { ...c, locked: true } : c)
              .concat(credits.filter(c => !have.has(c.artist_id)).map(c => ({ ...c, locked: true })));
          });
        }
        setMessage({ type: 'info', text: credits.length
          ? 'Your FM Studio bounce is ready, with the ' + credits.length + ' producer' + (credits.length > 1 ? 's' : '') + ' who made it with you. Add artwork and publish.'
          : 'Your FM Studio bounce is ready. Add artwork and publish.' });
      };
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [versionFiles, setVersionFiles]         = useState([]);
  const [stemFiles, setStemFiles]               = useState([]);
  const [beatEnabled, setBeatEnabled]           = useState({ free: true, basic: true }); // which tiers are on
  const [beatPrices, setBeatPrices]             = useState({}); // { licenceId: price }
  const [collaborators, setCollaborators]       = useState([]);
  const [schoolSessionsEnabled, setSchoolSessionsEnabled] = useState(false);
  // ENTERING IS A ROUTE, NOT A TOGGLE.
  //
  // The entry form used to sit at the bottom of every upload with a switch on
  // it, so entering was something you could do by accident and NOT entering
  // was something you could do by accident. Both happened. Six of December's
  // 49 entries were unusable and several ordinary uploads are sitting in the
  // catalogue wearing the competition song's title, and from the outside
  // there is no way to tell which were meant as entries.
  //
  // Now the form only exists if you arrived from the Sessions page, which is
  // the only place that adds sessions=1 (see utils/schoolPhase.js). That
  // makes the question answerable: a competition cover in the catalogue
  // without an entry row was not a mistake, it is just a cover, and anything
  // flagged as an entry was deliberate.
  //
  // Deliberately NOT persisted. A refresh sends somebody back to Sessions to
  // press Enter again, which is a small cost and keeps the rule absolute: one
  // route in, no other way to arm it.
  const [sessionsIntent, setSessionsIntent] = useState(false);

  // The form is the only thing that can switch this on, and the form only
  // renders with intent, so this should never fire. It is here because the
  // cost of being wrong is an entry row nobody meant to create, and the cost
  // of the guard is three lines.
  useEffect(() => {
    if (!sessionsIntent && schoolSessionsEnabled) setSchoolSessionsEnabled(false);
  }, [sessionsIntent, schoolSessionsEnabled]);
  const [schoolSessionsForm, setSchoolSessionsForm]       = useState(SCHOOL_SESSIONS_BLANK_FORM);
  const sessionsSectionRef = useRef(null);

  // THE OTHER HALF OF THE ENTRY PROBLEM.
  //
  // Arming the form from the Sessions link only helps people who came through
  // that link. Somebody who opens upload on their own, records the
  // competition song and never scrolls to the toggle still ends up with an
  // ordinary track wearing the competition's title. Three of those are in the
  // catalogue now and their artists believe they entered.
  //
  // So the form asks. It never decides: the toggle is still theirs to set,
  // and a 'no' is remembered for that title so it cannot nag.
  const sessionsGate = useSchoolSessions();
  const [shortlistKeys, setShortlistKeys] = useState([]);
  const [sessionsAsked, setSessionsAsked] = useState('');

  useEffect(() => {
    const compId = sessionsGate.config?.competition?.id;
    if (!sessionsGate.allowed || !compId) return;
    if (!entriesAreOpen(sessionsGate.config?.competition)) return;
    supabase.from('school_sessions_shortlist_songs')
      .select('title')
      .eq('competition_id', compId)
      .eq('is_active', true)
      .then(({ data }) => setShortlistKeys((data || []).map(r => titleKey(r.title)).filter(Boolean)));
  }, [sessionsGate.allowed, sessionsGate.config?.competition?.id]);

  // Deliberately narrow. An exact match once the noise is stripped, or one
  // title sitting inside the other so "Started From Zero (Cover)" counts.
  // Loose word overlap would ask everybody who used the word zero, and a
  // prompt that cries wolf is one people learn to dismiss.
  const looksLikeEntry = (() => {
    if (schoolSessionsEnabled || !shortlistKeys.length) return false;
    const k = titleKey(trackForm.title);
    if (k.length < 4 || sessionsAsked === k) return false;
    return shortlistKeys.some(s => s && (s === k || k.includes(s) || s.includes(k)));
  })();

  // ARRIVING FROM THE SESSIONS PAGE MEANING TO ENTER.
  //
  // The entry toggle sits near the bottom of a long form and starts off. So
  // somebody who pressed "Upload your entry" on the Sessions page lands here,
  // fills the form from the top, submits, and has uploaded an ordinary track.
  // Three of those are in the catalogue right now wearing the competition
  // song's title, and their artists believe they entered.
  //
  // The fix is to carry the intent rather than hope it is noticed. Only the
  // Sessions CTA adds sessions=1, so the toggle can never arm itself for a
  // normal upload: no param, no change, exactly as before.
  //
  // The param is stripped straight after reading. Otherwise it stays in the
  // address bar and a refresh, a back button or a shared link would silently
  // re-arm an entry on some later upload, which is the accident this is
  // supposed to prevent.
  useEffect(() => {
    let params;
    try { params = new URLSearchParams(window.location.search); } catch { return; }
    if (params.get('sessions') !== '1') return;
    params.delete('sessions');
    const qs = params.toString();
    try {
      window.history.replaceState({}, '',
        window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
    } catch { /* the arming below still matters */ }
    // Entering only takes live songs, same rule the toggle itself applies.
    setSessionsIntent(true);
    setSchoolSessionsEnabled(true);
    setTrackForm(f => ({ ...f, is_published: true }));
    // Put it in front of them. The form is long and the section they came for
    // is at the end of it.
    window.setTimeout(() => {
      try { sessionsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch {}
    }, 400);
  }, []);

  // ?manage=<track id> opens Manage Tracks with that song already unfolded.
  // The completion card after an upload uses it to hand the artist straight
  // to the Feelz Run section on the song they just put up, instead of asking
  // them to find it again in a list.
  //
  // Same housekeeping as the sessions param above: read it once, strip it, so
  // a refresh or a shared link does not keep reopening an edit row.
  useEffect(() => {
    let params;
    try { params = new URLSearchParams(window.location.search); } catch { return; }
    const wanted = params.get('manage');
    if (!wanted) return;
    params.delete('manage');
    const qs = params.toString();
    try {
      window.history.replaceState({}, '',
        window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash);
    } catch { /* the tab change below still matters */ }
    setActiveTab('manage');
    // 'manage=1' only opens the tab. An id also unfolds that one song, but
    // not here: setEditingId on its own would open the edit form with an
    // EMPTY editForm, and a save from that state wipes the track. The song
    // has to be loaded first, so we only remember what we are waiting for.
    if (wanted !== '1') setPendingManageId(wanted);
  }, []);

  const [albumCollaborators, setAlbumCollaborators] = useState([]);
  const [albumTrackQueue, setAlbumTrackQueue]   = useState([]);
  const [sessionAlbumId, setSessionAlbumId]     = useState(null);
  // The album's cover, so its tracks can inherit it rather than being
  // inserted with null and refused by require_artwork_to_publish.
  const albumCoverUrlRef = React.useRef(null);
  const [addingAnother, setAddingAnother]       = useState(false);

  // Edit state
  // pendingManageId: a song the address bar asked us to open, held until the
  // list has actually loaded it. See the ?manage= effect above.
  const [pendingManageId, setPendingManageId]   = useState(null);
  const [editingId, setEditingId]               = useState(null);
  const [editForm, setEditForm]                 = useState({});
  const [editCollaborators, setEditCollaborators] = useState([]);
  const [editCoverFile, setEditCoverFile]       = useState(null);
  const [editAudioFile, setEditAudioFile]       = useState(null);
  const [editAlbumCoverFile, setEditAlbumCoverFile] = useState(null);
  const [albumTracks, setAlbumTracks]           = useState([]);
  const [albumTracksLoading, setAlbumTracksLoading] = useState(false);

  // ── NEW: Add track to album (in manage panel) ──────────────────────────────
  const [showAddTrackToAlbum, setShowAddTrackToAlbum] = useState(false);

  const isAlbumRelease = ALBUM_TYPES.includes(release.release_type);
  const isBeat          = release.release_type === 'beat';
  const isWorking      = uploading || converting;

  useEffect(() => { if (artist) fetchAlbums(); }, [artist]);

  // The artist arrives after the first render, so the initial state above
  // cannot see it. This applies the default once it does, and only while the
  // form is still untouched: if the title has been typed, the person is
  // mid-upload and their choice of toggle is theirs, not ours to overwrite.
  useEffect(() => {
    if (artist?.slug !== PODCAST_ACCOUNT_SLUG) return;
    setTrackForm(prev => (prev.title || prev.is_podcast ? prev : { ...prev, is_podcast: true }));
  }, [artist?.slug]);
  useEffect(() => { if (activeTab === 'manage') fetchTracks(); }, [activeTab]);
  useEffect(() => {
    setFilteredTracks(searchTerm
      ? tracks.filter(t =>
          t.title?.toLowerCase().includes(searchTerm.toLowerCase()) ||
          t.genre?.toLowerCase().includes(searchTerm.toLowerCase()))
      : tracks);
  }, [searchTerm, tracks]);

  const showMessage = (type, text) => {
    setMessage({ type, text });
    setTimeout(() => setMessage({ type: '', text: '' }), 5000);
  };

  const fetchAlbums = async () => {
    const { data } = await supabase.from('albums').select('*')
      .eq('artist_id', artist.id).order('created_at', { ascending: false });
    setAlbums(data || []);
  };

  const fetchTracks = async () => {
    setLoading(true);
    const { data } = await supabase.from('tracks').select('*, albums(title)')
      .eq('artist_id', artist.id).order('created_at', { ascending: false });
    setTracks(data || []); setFilteredTracks(data || []);
    setLoading(false);
  };

  // Images go to the covers bucket, audio stays in feelz-samples.
  //
  // feelz-samples holds both, which is why making it private took every cover
  // on the platform down with it. The images are being moved out so it can be
  // made private, and this stops new ones landing back in it. The object path
  // is unchanged, only the bucket differs, which matches how the existing
  // images were copied across.
  //
  // Decided on the folder rather than the file type because the folder is what
  // the caller already states, and every caller passes one: covers/ and
  // album-covers/ are images, stems/ is audio.
  const bucketForFolder = (folder = '') =>
    /^(covers|album-covers|profile-images|banners|user-avatars|collection-covers|posts)\//.test(folder)
      ? 'covers'
      : 'feelz-samples';

  const uploadFile = async (file, folder = '', retries = 3) => {
    const bucket   = bucketForFolder(folder);
    const fileExt  = file.name.split('.').pop();
    const fileName = `${folder}${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
    for (let attempt = 1; attempt <= retries; attempt++) {
      // cacheControl: 1 year, safe because each upload gets a unique
      // timestamped filename and is never overwritten, so there's no
      // staleness risk. Without this, Supabase defaults to a 1-hour cache,
      // meaning every play of every track re-fetches the full file from
      // origin storage far more often than necessary.
      const { error } = await supabase.storage.from(bucket).upload(fileName, file, { cacheControl: '31536000' });
      if (!error) {
        const { data: { publicUrl } } = supabase.storage.from(bucket).getPublicUrl(fileName);
        return publicUrl;
      }
      const is503 = error?.statusCode === 503 || error?.message?.includes('503');
      if (attempt < retries && is503) { await new Promise(r => setTimeout(r, 1500 * attempt)); continue; }
      throw new Error(is503 ? 'Upload service temporarily unavailable.' : error.message);
    }
  };

  const convertAndUploadAudio = async (file, folder = 'tracks/') => {
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'wav') {
      showMessage('info', 'Converting WAV to MP3 (320kbps)…');
      const mp3 = await convert(file);
      if (!mp3) throw new Error('Audio conversion failed. Please try again.');
      showMessage('info', 'Uploading MP3…');
      return uploadFile(mp3, folder);
    }
    showMessage('info', 'Uploading audio…');
    return uploadFile(file, folder);
  };

  const saveCollaborations = async (trackId, collabArr) => {
    // IDEMPOTENT, BECAUSE IT IS NOT ONLY CALLED ONCE.
    //
    // This inserted a collaboration and fired a request and a notification
    // for every name in the list, every time it ran, with no idea whether
    // that person was already on the track. Called a second time on the same
    // track, it asked everybody again, including anyone who had already
    // accepted.
    //
    // One read, and anyone already there is skipped. The database would
    // refuse the duplicate anyway, through guard_collaboration_write and the
    // unique constraint, but a refused insert still leaves the request and
    // the notification to be sent by the lines below it, which is how a
    // collaborator ends up asked twice for a track they are already on.
    const { data: already } = await supabase
      .from('collaborations').select('artist_id').eq('track_id', trackId);
    const onTrack = new Set((already || []).map(r => r.artist_id));

    for (const collab of collabArr) {
      if (onTrack.has(collab.artist_id)) continue;
      try {
        const { data: cd, error } = await supabase.from('collaborations').insert([{
          track_id: trackId, artist_id: collab.artist_id, role: collab.role,
          split_percent: collab.split_percent, status: 'pending', invited_by: artist.id,
        }]).select().single();
        if (error) continue;
        const { data: cr } = await supabase.from('collab_requests').insert([{
          collaboration_id: cd.id, from_artist_id: artist.id,
          to_artist_id: collab.artist_id, track_id: trackId,
          message: collab.message || null, status: 'pending',
        }]).select('id').single();
        // Notify the invited artist
        await notifyCollabRequest({
          fromArtist: artist,
          toArtistId: collab.artist_id,
          trackTitle: trackForm.title || 'a track',
          trackId,
          requestId: cr?.id,
        });
      } catch {}
    }
  };

  const ensureAlbum = async () => {
    if (sessionAlbumId) return sessionAlbumId;
    if (!release.album_title.trim()) throw new Error('Album title is required');
    showMessage('info', 'Creating album…');
    let coverUrl = null;
    if (release.album_cover_file) coverUrl = await uploadFile(release.album_cover_file, 'album-covers/');
    const { data, error } = await supabase.from('albums').insert([{
      artist_id:         artist.id,
      title:             release.album_title.trim(),
      slug:              slugify(release.album_title),
      description:       release.album_description || null,
      cover_artwork_url: coverUrl,
      release_date:      release.album_release_date || null,
      release_type:      release.release_type,
      // Created hidden. The album and all its tracks go live together when the
      // artist presses Done, so fans never see half an album.
      is_published:      false,
      price:             parseFloat(release.album_price) || 0,
    }]).select().single();
    if (error) {
      console.error('[upload] album create failed:', error);
      // 23505 is the unique constraint on (artist_id, slug). slugify appends a
      // timestamp so this should not fire, but if it ever does the artist
      // needs to know it is a name clash and not a lost upload.
      if (error.code === '23505') {
        throw new Error('An album with that name already exists on your profile. Try a different title.');
      }
      throw error;
    }
    if (albumCollaborators.length > 0) {
      for (const collab of albumCollaborators) {
        try {
          const { data: cd } = await supabase.from('collaborations').insert([{
            album_id: data.id, artist_id: collab.artist_id, role: collab.role,
            split_percent: collab.split_percent, status: 'pending', invited_by: artist.id,
          }]).select().single();
          await supabase.from('collab_requests').insert([{
            collaboration_id: cd.id, from_artist_id: artist.id,
            to_artist_id: collab.artist_id, message: collab.message || null, status: 'pending',
          }]);
          // Notify the invited artist
          await notifyCollabRequest({
            fromArtist: artist,
            toArtistId: collab.artist_id,
            trackTitle: release.album_title || 'an album',
            trackId: null,
          });
        } catch {}
      }
    }
    // Every track on the album uses this artwork unless it has its own. This
    // ref was read but never set, which is why each track asked for artwork.
    albumCoverUrlRef.current = coverUrl;
    albumSlugRef.current = data.slug || null;
    setSessionAlbumId(data.id);
    await fetchAlbums();
    return data.id;
  };

  // The same latch as handleSubmit above, for the same reason. This handler is
  // the worse of the two: it awaits a beat count, a duplicate-title query and
  // an artwork query before it marks itself busy, so the window in which the
  // button is still live is three round trips wide.
  const uploadInFlight = useRef(false);

  const handleUpload = async (e) => {
    e.preventDefault();
    if (uploadInFlight.current) return;
    uploadInFlight.current = true;
    try {
      await uploadTrack();
    } finally {
      uploadInFlight.current = false;
    }
  };

  const uploadTrack = async () => {
    // The three steps of an upload, recorded as each one PASSES. The place
    // everybody stops then shows up as the gap between two numbers, with
    // nobody having to guess which rule is the annoying one.
    // upload_opened now fires on mount, where its name says it does. The two
    // steps below stay here: they are about passing a rule, not opening a form.
    // Also here, not only on blur: a title typed and submitted without leaving
    // the field has never been through the blur handler.
    {
      const cleaned = cleanTrackTitle(trackForm.title, artist?.artist_name);
      if (cleaned !== trackForm.title) { trackForm.title = cleaned; setTrackForm(f => ({ ...f, title: cleaned })); }
    }
    if (!trackForm.audio_file) { showMessage('error', 'Audio file is required'); return; }
    step('upload_file_chosen');
    if (!trackForm.title.trim()) { showMessage('error', 'Track title is required'); return; }
    if (!isAlbumRelease && !trackForm.cover_file) { showMessage('error', 'Cover artwork is required'); return; }
    step('upload_artwork_added');
    if (!artist) { showMessage('error', 'No artist profile found'); return; }

    // SESSIONS ONLY TAKES LIVE TRACKS.
    //
    // A draft is invisible to everybody but its owner. tracks only lets the
    // public read published rows, so a drafted entry drew an empty card with
    // no title on the Sessions page, and the judges panel could not play it
    // at all. Two entries were sitting in exactly that state.
    //
    // This has to be caught BEFORE the upload rather than after it, because
    // the entry is only ever written here. Refusing it afterwards would mean
    // telling somebody to upload the whole song a second time.
    if (schoolSessionsEnabled && (isAlbumRelease || !trackForm.is_published)) {
      showMessage('error', isAlbumRelease
        ? 'Sessions entries have to be a single, not an album track. Upload your cover on its own.'
        : 'Sessions only takes live songs. Switch Published on before you enter, so the judges and the public can hear it.');
      return;
    }

    // Beat upload limit check for free beatmakers
    if (isBeat && isFinite(maxBeats)) {
      const { count } = await supabase.from('tracks').select('*', { count: 'exact', head: true })
        .eq('artist_id', artist.id).eq('is_beat', true);
      if ((count || 0) >= maxBeats) {
        showMessage('error', `Free beatmakers can upload up to ${maxBeats} beats. Upgrade to Pro for 20 beats or Premium for unlimited.`);
        return;
      }
    }

    const normTitle = trackForm.title.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const { data: existingTitles } = await supabase
      .from('tracks').select('title').eq('artist_id', artist.id);
    if (existingTitles?.some(t => t.title.toLowerCase().replace(/[^a-z0-9]/g, '') === normTitle)) {
      showMessage('error', `You already have a track called "${trackForm.title.trim()}". Please use a unique title.`);
      return;
    }

    if (!isAlbumRelease && trackForm.cover_file) {
      const { data: existingTracks } = await supabase
        .from('tracks').select('cover_artwork_url')
        .eq('artist_id', artist.id).is('album_id', null)
        .not('cover_artwork_url', 'is', null);
      if (existingTracks?.length >= 2) {
        const urls = existingTracks.map(t => t.cover_artwork_url);
        const uniqueUrls = new Set(urls);
        if (uniqueUrls.size === 1 && urls.length >= 2) {
          showMessage('error', 'All your singles appear to use the same artwork. Please upload unique cover art for each track.');
          return;
        }
        const newName = trackForm.cover_file.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        const existingBasenames = urls.map(u => {
          try { return u.split('/').pop().split('?')[0].toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12); } catch { return ''; }
        });
        const matchCount = existingBasenames.filter(b => b && newName.startsWith(b.slice(0, 8))).length;
        if (matchCount >= 2) {
          showMessage('error', "This artwork looks like one you've used before. Please use unique cover art for each single.");
          return;
        }
      }
    }

    if (isAlbumRelease && !sessionAlbumId) {
      if (!release.album_cover_file) {
        showMessage('error', `Cover artwork is required for a ${release.release_type}. The home page must always display artwork.`);
        return;
      }
    }

    if (!schoolSessionsFormValid(schoolSessionsEnabled, schoolSessionsForm)) {
      // Name the one thing that is missing. A list of every field sent people
      // round the form over and over without finding it.
      const missing = schoolSessionsMissing(schoolSessionsEnabled, schoolSessionsForm) || 'check the Sessions entry details';
      step('sessions_entry_incomplete', null, { missing });
      showMessage('error', `Almost there. For your Sessions entry, ${missing}.`);
      return;
    }

    setUploading(true);
    try {
      let albumId = null;
      if (isAlbumRelease) albumId = await ensureAlbum();

      const fileUrl = await convertAndUploadAudio(trackForm.audio_file, 'tracks/');
      let coverUrl = null;
      if (trackForm.cover_file) {
        showMessage('info', 'Uploading cover artwork…');
        coverUrl = await uploadFile(trackForm.cover_file, 'covers/');
      }
      // Album tracks inherit the album's artwork, which is what a track on an
      // album should show anyway.
      if (!coverUrl && isAlbumRelease) {
        if (!albumCoverUrlRef.current && albumId) {
          const { data: a } = await supabase.from('albums').select('cover_artwork_url').eq('id', albumId).maybeSingle();
          albumCoverUrlRef.current = a?.cover_artwork_url || null;
        }
        coverUrl = albumCoverUrlRef.current || null;
      }

      // tracks has a check constraint, require_artwork_to_publish, that
      // refuses any published row with no cover_artwork_url. Only the first
      // album track was validated, so later tracks hit 23514 and the UI
      // showed nothing at all. Say it plainly instead.
      if (trackForm.is_published && !coverUrl) {
        setUploading(false);
        showMessage('error', 'This track needs cover artwork before it can be published. Add artwork, or untick Published to save it as a draft.');
        return;
      }

      showMessage('info', 'Saving track…');
      const { data, error } = await supabase.from('tracks').insert([{
        artist_id:         artist.id,
        album_id:          albumId,
        title:             trackForm.title.trim(),
        slug:              slugify(trackForm.title),
        genre:             trackForm.genre,
        // The blend. R&B with Afrobeats under it is two genres and picking
        // one of them loses half the answer, which costs the artist twice:
        // once in browse, where they appear under a label that is only
        // partly true, and once in the recommender, which matches on genre
        // and so only ever introduces them to half their audience.
        //
        // Null rather than '' when unset, and never the same as the primary:
        // a track tagged Afrobeats/Afrobeats would count double on a genre
        // match and quietly outrank honestly tagged tracks.
        genre_secondary:   (trackForm.genre_secondary && trackForm.genre_secondary !== trackForm.genre)
                             ? trackForm.genre_secondary
                             : null,
        mood:              trackForm.mood,
        lyrics:            trackForm.lyrics || null,
        lyrics_theme:      trackForm.lyrics_theme || null,
        file_url:          fileUrl,
        cover_artwork_url: coverUrl,
        track_number:      parseInt(trackForm.track_number) || (albumTrackQueue.length + 1),
        is_explicit:       trackForm.is_explicit,
        is_downloadable:   trackForm.is_downloadable,
        // Album tracks are saved as drafts while the artist adds the rest, and
        // all published together by finishAlbum().
        is_published:      isAlbumRelease ? false : trackForm.is_published,
        is_premium:        trackForm.is_premium,
        download_price:    parseFloat(trackForm.download_price) || 0,
        featured:          trackForm.featured,
        has_versions:      trackForm.has_versions,
        pay_what_you_want: trackForm.pay_what_you_want || false,
        minimum_price:     pwywMinimum(trackForm),
        is_preorder:       trackForm.is_preorder || false,
        release_date:      trackForm.is_preorder ? localInputToInstant(trackForm.release_date) : null,
        // Forced back to false when the track is not a pre-order, so a flag
        // set and then cancelled cannot sit on the row waiting to surprise
        // somebody the next time pre-order is switched on.
        preorder_early_access: (trackForm.is_preorder && trackForm.preorder_early_access) || false,
        youtube_url:       trackForm.youtube_url?.trim() || null,
        ai_content:        trackForm.ai_content || 'human',
        // THE BEAT FLAG, FINALLY WRITTEN FROM THE THING THE FORM ACTUALLY SETS.
        //
        // trackForm.is_beat is initialised false at the top of this file and is
        // never assigned anywhere, by anything. The whole upload form branches on
        // `isBeat`, which comes from release.release_type, and a beatmaker is
        // locked to release_type 'beat'. So the UI knew it was a beat the entire
        // time and then wrote false into the row.
        //
        // Every beat uploaded since 27 May 2026 was filed as an ordinary song:
        // 162 tracks, not one of them marked. The beat marketplace has had no new
        // stock for six months and nothing anywhere reported a problem, because
        // saving a song is not an error.
        is_beat:           isBeat,
        is_podcast:        trackForm.is_podcast || false,
        // Who uploaded it. tracks recorded created_at and nothing about who,
        // so working out who published a given track meant looking at who
        // owns the artist and guessing from the timestamps.
        created_by:        user?.id || null,
        // Supplied by the artist, never generated here: an invented ISRC
        // collides with somebody else's real recording. Stored canonically,
        // upper case with the dashes stripped, so ZA-A2B-25-00001 and
        // ZAA2B2500001 are one value. Empty stays null rather than ''.
        isrc:              normaliseIsrc(trackForm.isrc),
        // Null, not 0, when it is not an episode or the field was left blank.
        // An episode with no number still publishes; it just sorts by date
        // with the rest of the unnumbered ones.
        episode_number:    trackForm.is_podcast && String(trackForm.episode_number).trim() !== ''
                             ? parseInt(trackForm.episode_number, 10) || null
                             : null,
        bpm:               trackForm.bpm ? parseInt(trackForm.bpm) : null,
        beat_key:          trackForm.beat_key || null,
        beat_scale:        trackForm.beat_scale || null,
        beat_licence:      trackForm.beat_licence ? JSON.stringify(trackForm.beat_licence) : null,
      }]).select();
      if (error) throw error;
      const trackId = data[0].id;
      step('upload_published', trackId);
      let ssEntryError = null;

      if (trackForm.has_versions && versionFiles.length > 0) {
        for (const ver of versionFiles) {
          if (ver.file) {
            showMessage('info', `Uploading version: ${ver.version_name}…`);
            const verUrl = await convertAndUploadAudio(ver.file, 'versions/');
            await supabase.from('track_versions').insert([{
              track_id: trackId, version_name: ver.version_name,
              version_type: ver.version_type, file_url: verUrl,
            }]);
          }
        }
      }

      if (collaborators.length > 0) {
        showMessage('info', 'Sending collab requests…');
        await saveCollaborations(trackId, collaborators);
      }

      if (schoolSessionsEnabled) {
        step('sessions_entry_started', trackId);
        if (schoolSessionsForm.tiktokVideoUrl?.trim()) step('sessions_tiktok_added');
        showMessage('info', 'Registering Sessions entry…');
        try {
          const { data: ssConfig } = await supabase
            .from('school_sessions_config')
            // The competition row, not just its id. entriesAreOpen below
            // reads the dates off it, and with only the id selected it was
            // handed undefined every time. undefined means "no opening date
            // set, so there is nothing to be early for", which it waves
            // through, so the closing date was never enforced where the row
            // is actually written.
            .select('competition_id, competition:competitions!school_sessions_config_competition_id_fkey(id, entries_open_at, entries_close_at, voting_open_at, voting_close_at)')
            .eq('id', '00000000-0000-0000-0000-000000000001')
            .maybeSingle();

          if (ssConfig?.competition_id) {
            // The gate again, here, where the row is actually written.
            //
            // SchoolSessionsEntry hides the toggle outside the entry window,
            // but a hidden control is not a closed door: stale state, a second
            // tab left open since yesterday, or anybody willing to look at the
            // page source all reach this line. The check that matters is the
            // one next to the insert.
            if (!entriesAreOpen(ssConfig?.competition)) {
              throw new Error('Entries are not open yet. Your track is uploaded and saved, so you can enter it the moment they do.');
            }

            // The same live check again, against the row that was actually
            // written rather than the form that was filled in. The database
            // refuses a drafted entry too, so this is only here to say it in
            // plain words instead of showing a constraint error.
            if (!data[0]?.is_published) {
              throw new Error('Sessions only takes live songs. Your track is uploaded and saved as a draft, so no entry was made.');
            }

            // A code is optional now. It was never a preference: codes come
            // only from generate_verification_codes, an admin runs that per
            // school, and zero have ever been issued, so this block threw for
            // every single entrant and nobody could enter at all.
            //
            // A code that IS supplied is still redeemed and still recorded on
            // the entry, so a school handing them out keeps working and keeps
            // its one-use guarantee. A blank one just means no code.
            let redeemedCodeId = null;
            const typedCode = schoolSessionsForm.verificationCode.trim();
            if (typedCode) {
              const { data: codeId, error: codeErr } = await supabase.rpc('redeem_verification_code', {
                p_code: typedCode,
              });
              if (codeErr || !codeId) {
                throw new Error('That verification code is not valid, or it has already been used. You can clear the field and enter without one.');
              }
              redeemedCodeId = codeId;
            }

            const { data: entryRow, error: entryErr } = await supabase
              .from('school_sessions_entries')
              .insert({
                competition_id:    ssConfig.competition_id,
                track_id:          trackId,
                artist_id:         artist.id,
                verification_code_id: redeemedCodeId,
                // The entry form no longer asks which school anyone attends,
                // so these are always null now. The columns stay because the
                // first season's rows still carry real values.
                school_id:         null,
                school_name_freetext: null,
                entrant_full_name: schoolSessionsForm.entrantFullName.trim(),
                entrant_email:     schoolSessionsForm.entrantEmail.trim(),
                entrant_tiktok_handle: schoolSessionsForm.tiktokHandle.trim().replace(/^@/, ''),
                tiktok_video_url: schoolSessionsForm.tiktokVideoUrl.trim(),
                tiktok_tagged_confirmed: schoolSessionsForm.tiktokTaggedConfirmed,
                youtube_subscribed_confirmed: schoolSessionsForm.youtubeSubscribedConfirmed,
                entrant_is_minor:  schoolSessionsForm.isMinor,
                song_id:           schoolSessionsForm.songId || null,
                is_group:          schoolSessionsForm.isGroup,
              })
              .select('id').single();
            if (entryErr) {
              if (entryErr.message?.includes('idx_school_sessions_entries_one_per_email')) {
                throw new Error('This email has already been used for a Sessions entry.');
              }
              throw entryErr;
            }

            step('sessions_entered', entryRow?.id || null);

            if (schoolSessionsForm.isMinor && entryRow?.id) {
              await supabase.from('school_sessions_guardian_consents').insert({
                entry_id:         entryRow.id,
                guardian_name:    schoolSessionsForm.guardianName.trim(),
                guardian_contact: schoolSessionsForm.guardianContact.trim(),
                relationship:     schoolSessionsForm.guardianRelationship.trim() || null,
                consented:        true,
              });
              // The parent hears about it from us, not only from the entrant.
              // A guardian contact that is an email address gets a link to
              // confirm the entry. A phone number does not, and nothing fails.
              try {
                const { data: { session: gSession } } = await supabase.auth.getSession();
                await fetch('/.netlify/functions/sessions-guardian-email', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${gSession?.access_token || ''}`,
                  },
                  body: JSON.stringify({ entry_id: entryRow.id }),
                });
              } catch (gErr) {
                console.warn('Guardian consent email failed (non-fatal):', gErr?.message);
              }
            }

            if (schoolSessionsForm.isGroup && entryRow?.id && schoolSessionsForm.groupMembers.length > 0) {
              const memberRows = schoolSessionsForm.groupMembers
                .filter(m => m.trim())
                .map(m => ({ entry_id: entryRow.id, member_name: m.trim() }));
              if (memberRows.length > 0) {
                await supabase.from('school_sessions_entry_members').insert(memberRows);
              }
            }
          }
        } catch (ssErr) {
          console.error('Sessions entry save failed:', ssErr);
          ssEntryError = ssErr.message || 'unknown error';
        }
      }

      // A Sessions entry does not push every follower.
      //
      // It is a competition entry, not a release, which is the same reason it
      // is kept out of the feed and the browse pages. Fifteen entrants all
      // posting the same backing track would put fifteen "released a new
      // track!" pushes on the same phones in a fortnight, and the fastest way
      // to lose a notification permission is to spend it on that. The track is
      // still on their profile, still on /sessions, and the winner is
      // announced properly when there is one.
      if (trackForm.is_published && !isAlbumRelease && !schoolSessionsEnabled) {
        try {
          const { data: { session: authSession } } = await supabase.auth.getSession();
          fetch('/.netlify/functions/notify-new-track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              track_id:    trackId,
              track_title: trackForm.title,
              artist_id:   artist.id,
              artist_slug: artist.slug,
              token:       authSession?.access_token,
            }),
          });
        } catch {}
      }

      if (isAlbumRelease) {
        setAlbumTrackQueue(prev => [...prev, {
          id: trackId, title: trackForm.title,
          cover_artwork_url: coverUrl, _uploaded: true,
          _publish: trackForm.is_published,
        }]);
        showMessage('success', `"${trackForm.title}" added. Add the next one, or press Done when they are all in.`);
        setTrackForm({ ...BLANK_TRACK, track_number: String(albumTrackQueue.length + 2) });
        setVersionFiles([]); setCollaborators([]);
        setAddingAnother(false);
      } else {
        showMessage(
          ssEntryError ? 'error' : 'success',
          ssEntryError
            ? `Track uploaded, but the Sessions entry couldn't be saved: ${ssEntryError}. Please contact us to enter manually.`
            : 'Track uploaded successfully!'
        );
        if (!ssEntryError) {
          setUploadDone({
            kind: trackForm.is_beat ? 'beat' : 'track', title: trackForm.title,
            cover: data[0].cover_artwork_url || null,
            published: !!data[0].is_published,
            href: data[0].slug ? `/track/${data[0].slug}` : null,
            trackId: data[0].id || null,
          });
        }
        resetAll();
      }
      fetchTracks();
    } catch (err) {
      // Logged as well as shown: the artist gets a readable message, and the
      // console keeps the full object for whoever diagnoses it afterwards.
      console.error('[upload] failed:', err);
      showMessage('error', 'Upload failed: ' + describeError(err));
    }
    setUploading(false);
  };

  const resetAll = () => {
    setRelease(BLANK_RELEASE);
    setTrackForm(BLANK_TRACK);
    setVersionFiles([]); setCollaborators([]);
    setAlbumCollaborators([]); setAlbumTrackQueue([]);
    setSessionAlbumId(null); setAddingAnother(false);
    setSchoolSessionsEnabled(false); setSchoolSessionsForm(SCHOOL_SESSIONS_BLANK_FORM);
  };

  const [finishing, setFinishing] = useState(false);

  // Publishes the album and every track on it in one go, with the album
  // artwork on any track that has none. Until now each track had to be
  // undrafted and given artwork one by one.
  const finishAlbum = async () => {
    const minTracks = minTracksFor(release.release_type);
    if (albumTrackQueue.length < minTracks) {
      showMessage('error', `A ${release.release_type} requires at least ${minTracks} tracks. You've added ${albumTrackQueue.length} so far.`);
      return;
    }
    if (!sessionAlbumId) { resetAll(); return; }
    setFinishing(true);
    try {
      const cover = albumCoverUrlRef.current;
      const ids = albumTrackQueue.map(t => t.id);
      if (cover) {
        const { error: cErr } = await supabase.from('tracks')
          .update({ cover_artwork_url: cover }).in('id', ids).is('cover_artwork_url', null);
        if (cErr) throw cErr;
      }
      if (release.album_is_published) {
        const toPublish = albumTrackQueue.filter(t => t._publish !== false).map(t => t.id);
        if (toPublish.length) {
          const { error: pErr } = await supabase.from('tracks').update({ is_published: true }).in('id', toPublish);
          if (pErr) throw pErr;
        }
        const { error: aErr } = await supabase.from('albums').update({ is_published: true }).eq('id', sessionAlbumId);
        if (aErr) throw aErr;

        // One notice to followers for the release, not one per track.
        //
        // It sends the ALBUM now. This used to send the first track's id with
        // the album's title, so nineteen followers got "released a new track!
        // Hold Me Down" for a twelve track album and tapping it opened that
        // one song. The notice is the only thing most followers see of a
        // release, so it has to lead to the release.
        if (toPublish.length) {
          try {
            const { data: { session: authSession } } = await supabase.auth.getSession();
            fetch('/.netlify/functions/notify-new-track', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                album_id: sessionAlbumId,
                artist_id: artist.id, artist_slug: artist.slug, token: authSession?.access_token,
              }),
            });
          } catch {}
        }
        showMessage('success', `${release.release_type.toUpperCase()} published with ${albumTrackQueue.length} track${albumTrackQueue.length !== 1 ? 's' : ''}!`);
      } else {
        showMessage('success', `${release.release_type.toUpperCase()} saved as a draft. Publish it from Albums when you are ready.`);
      }
      setUploadDone({
        kind: release.release_type || 'album', title: release.album_title,
        cover: cover || null,
        published: !!release.album_is_published,
        count: albumTrackQueue.length,
        href: albumSlugRef.current && artist?.slug
          ? `/album/${artist.slug}/${albumSlugRef.current}`
          : `/album/${sessionAlbumId}`,
      });
      resetAll();
      fetchTracks(); fetchAlbums();
    } catch (err) {
      console.error('[upload] finishing album failed:', err);
      showMessage('error', 'Could not publish: ' + describeError(err));
    }
    setFinishing(false);
  };

  const startEdit = async (track) => {
    setEditingId(track.id);
    setEditCoverFile(null); setEditAudioFile(null);
    setEditForm({
      title: track.title, genre: track.genre || '', mood: track.mood || '',
      lyrics: track.lyrics || '', lyrics_theme: track.lyrics_theme || null,
      is_explicit: track.is_explicit,
      is_downloadable: track.is_downloadable, is_published: track.is_published,
      is_premium: track.is_premium, download_price: track.download_price || 0,
      featured: track.featured, pay_what_you_want: track.pay_what_you_want || false,
      minimum_price: track.minimum_price?.toString() || '0',
      album_id: track.album_id || '', track_number: track.track_number || 1,
      is_preorder: track.is_preorder || false, release_date: track.release_date || null,
      has_versions: track.has_versions || false, cover_artwork_url: track.cover_artwork_url || '',
      youtube_url: track.youtube_url || '',
    });
    // Read collaborations and artists separately rather than as a PostgREST
    // embed. `collaborations` joins two artists by nature, so if that table
    // carries more than one foreign key to `artists` the embed cannot be
    // resolved and answers HTTP 300, which here would silently open the edit
    // form with an empty collaborator list. Saving from that state would wipe
    // the track's splits. See the note at the top of TrackCredits.js.
    const { data: collabRows, error: collabErr } = await supabase
      .from('collaborations')
      // status comes back too, and it is the whole fix for the re-pending bug
      // in saveEdit below. Without it the form had no idea which of these a
      // collaborator had already accepted.
      // id as well, because saveEdit now updates these rows in place instead
      // of deleting and re-creating them. See the note there.
      .select('id, artist_id, role, split_percent, status')
      .eq('track_id', track.id);

    if (collabErr) {
      // Do not open the form with a false empty list, the next save would
      // delete splits that exist.
      console.error('[upload] could not read collaborations for track', track.id, ':',
        collabErr.code, collabErr.message);
      showMessage('error', 'Could not load this track\'s collaborators. Refresh before editing, or the splits could be lost.');
      setEditCollaborators([]);
      return;
    }

    const ids = [...new Set((collabRows || []).map(c => c.artist_id).filter(Boolean))];
    let nameById = new Map();
    if (ids.length > 0) {
      const { data: names, error: nameErr } = await supabase
        .from('artists').select('id, artist_name').in('id', ids);
      if (nameErr) console.error('[upload] collaborator name lookup failed:', nameErr.message);
      nameById = new Map((names || []).map(a => [a.id, a.artist_name]));
    }

    setEditCollaborators((collabRows || []).map(c => ({
      id: c.id,
      artist_id: c.artist_id, artist_name: nameById.get(c.artist_id),
      role: c.role, split_percent: c.split_percent,
      // Carried through the form untouched. saveEdit uses these three to tell
      // an unchanged collaborator from a new or re-negotiated one.
      status: c.status,
      _origRole: c.role,
      _origSplit: c.split_percent,
      // Needed to tell "this person had already accepted and is now being
      // asked again" from "this person was pending all along". Only the
      // first of those deserves a fresh notification.
      _origStatus: c.status,
    })));
  };

  // The song named by ?manage= opens as soon as the list carries it, through
  // startEdit so the form is filled rather than blank. One shot: the pending
  // id is cleared either way, so a song that is not there (deleted, or not
  // this artist's) quietly leaves them on the list instead of retrying.
  useEffect(() => {
    if (!pendingManageId || tracks.length === 0) return;
    const match = tracks.find(t => t.id === pendingManageId);
    setPendingManageId(null);
    if (match) startEdit(match);
  // startEdit is stable for this purpose and re-running on it would reopen
  // the row every render.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingManageId, tracks]);

  const saveEdit = async (id) => {
    if (!artist) {
      await refreshProfile();
      if (!artist) {
        showMessage('error', 'Artist profile not found. Please refresh and try again.');
        return;
      }
    }
    setUploading(true);
    let wasPublished = false;
    try {
      const { data: currentTrack } = await supabase.from('tracks').select('is_published').eq('id', id).maybeSingle();
      wasPublished = currentTrack?.is_published ?? false;
    } catch {}
    try {
      let coverUrl = editForm.cover_artwork_url || '';
      let audioUrl = null;
      if (editCoverFile) coverUrl = await uploadFile(editCoverFile, 'covers/');
      if (editAudioFile) audioUrl = await convertAndUploadAudio(editAudioFile, 'tracks/');
      {
        // ── AN EDIT TOUCHES ONLY WHAT CHANGED ──────────────────────────────
        //
        // This used to delete every collaboration on the track and re-insert
        // them. Two things were wrong with that, and the second one hid the
        // first.
        //
        // guard_collaboration_write, the BEFORE INSERT trigger on
        // collaborations, refuses any row inserted as anything other than
        // 'pending': "A collaboration starts as pending until the other
        // artist accepts it." That is correct and it should stay. But it
        // means the re-insert of an already-accepted collaborator was
        // REFUSED, while the delete above it had already succeeded. The
        // collaborator was removed from the track and never put back.
        //
        // That is a money bug. process-split-payout.js pays rows with
        // status = 'accepted', so a vanished row means the owner takes 100%
        // of every later sale and the collaborator is paid nothing.
        //
        // The other half: anyone whose row did survive came back as
        // 'pending', which fired a fresh request and notification at somebody
        // who had already said yes.
        //
        // So: no delete, no re-insert. The list is diffed against what is
        // already there.
        //
        //   unchanged        left completely alone, no write at all
        //   terms changed    UPDATE, and the trigger itself drops an accepted
        //                    row back to pending when the split moves, which
        //                    is the behaviour we want and did not have to
        //                    build
        //   removed          delete that one row
        //   newly added      insert as pending, then ask
        //
        // Working with the trigger instead of against it, which is also why
        // the status is no longer set by hand on insert.
        const existing = (editCollaborators || []).filter(c => c.id);
        const added    = (editCollaborators || []).filter(c => !c.id);
        const keptIds  = new Set(existing.map(c => c.id));

        // Gone from the form: delete just those.
        const { data: onTrack } = await supabase
          .from('collaborations').select('id').eq('track_id', id);
        const toRemove = (onTrack || []).map(r => r.id).filter(rid => !keptIds.has(rid));
        if (toRemove.length > 0) {
          const { error: delErr } = await supabase
            .from('collaborations').delete().in('id', toRemove);
          if (delErr) {
            console.error('[upload] could not remove collaborator(s):', delErr.code, delErr.message);
            showMessage('error', 'Could not remove a collaborator. Check the credits before this track sells.');
          }
        }

        // Still there: write only the ones whose terms actually moved.
        for (const collab of existing) {
          const termsChanged =
            Number(collab.split_percent) !== Number(collab._origSplit) ||
            collab.role !== collab._origRole;
          if (!termsChanged) continue;

          const { error: updErr } = await supabase
            .from('collaborations')
            .update({ role: collab.role, split_percent: collab.split_percent })
            .eq('id', collab.id);

          if (updErr) {
            console.error('[upload] collaboration update failed for', collab.artist_id, ':',
              updErr.code, updErr.message);
            showMessage('error', `Could not save the split for ${collab.artist_name || 'a collaborator'}. Check the credits before this track sells.`);
            continue;
          }

          // A changed split puts an accepted row back to pending, inside the
          // trigger. Read it back rather than assuming, and only ask again if
          // the database actually says we are asking again.
          const { data: after } = await supabase
            .from('collaborations').select('status').eq('id', collab.id).maybeSingle();

          if (after?.status === 'pending' && collab._origStatus === 'accepted') {
            const { data: cr } = await supabase.from('collab_requests').insert({
              collaboration_id: collab.id, from_artist_id: artist.id,
              to_artist_id: collab.artist_id, track_id: id,
              message: collab.message || null, status: 'pending',
            }).select('id').maybeSingle();
            await notifyCollabRequest({
              fromArtist: artist,
              toArtistId: collab.artist_id,
              trackTitle: editForm.title || 'a track',
              trackId: id,
              requestId: cr?.id,
            });
          }
        }

        // Genuinely new: these are the only inserts, and the only people who
        // get asked without having changed anything.
        for (const collab of added) {
          const { data: cd, error: insErr } = await supabase.from('collaborations').insert({
            track_id: id, artist_id: collab.artist_id, role: collab.role,
            split_percent: collab.split_percent, status: 'pending', invited_by: artist.id,
          }).select().maybeSingle();

          if (insErr) {
            console.error('[upload] collaboration insert failed for', collab.artist_id, ':',
              insErr.code, insErr.message);
            showMessage('error', `Could not add ${collab.artist_name || 'a collaborator'}. Check the credits before this track sells.`);
            continue;
          }
          if (!cd) continue;

          const { data: cr } = await supabase.from('collab_requests').insert({
            collaboration_id: cd.id, from_artist_id: artist.id,
            to_artist_id: collab.artist_id, track_id: id,
            message: collab.message || null, status: 'pending',
          }).select('id').maybeSingle();
          await notifyCollabRequest({
            fromArtist: artist,
            toArtistId: collab.artist_id,
            trackTitle: editForm.title || 'a track',
            trackId: id,
            requestId: cr?.id,
          });
        }
      }
      const { error } = await supabase.from('tracks').update({
        artist_id: artist.id,
        title: editForm.title, slug: slugify(editForm.title),
        genre: editForm.genre, mood: editForm.mood, lyrics: editForm.lyrics,
        lyrics_theme: editForm.lyrics_theme || null,
        is_explicit: editForm.is_explicit, is_downloadable: editForm.is_downloadable,
        is_published: editForm.is_published, is_premium: editForm.is_premium,
        download_price: parseFloat(editForm.download_price) || 0,
        featured: editForm.featured, pay_what_you_want: editForm.pay_what_you_want || false,
        minimum_price: pwywMinimum(editForm),
        album_id: editForm.album_id || null, track_number: parseInt(editForm.track_number) || 1,
        cover_artwork_url: coverUrl, ...(audioUrl && { file_url: audioUrl }),
        is_preorder: editForm.is_preorder || false,
        release_date: editForm.is_preorder && editForm.release_date ? editForm.release_date : null,
        has_versions: editForm.has_versions || false,
        youtube_url: editForm.youtube_url?.trim() || null,
        updated_at: new Date().toISOString(),
      }).eq('id', id);
      if (error) throw error;
      if (editForm.is_published && !wasPublished) {
        try {
          const { data: { session: authSession } } = await supabase.auth.getSession();
          fetch('/.netlify/functions/notify-new-track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              track_id:    id,
              track_title: editForm.title,
              artist_id:   artist.id,
              artist_slug: artist.slug,
              token:       authSession?.access_token,
            }),
          });
        } catch {}
      }
      showMessage('success', 'Track updated!');
      setEditingId(null); setEditCoverFile(null); setEditAudioFile(null);
      fetchTracks();
    } catch (err) {
      showMessage('error', 'Failed: ' + err.message);
    } finally { setUploading(false); }
  };

  // Saving an album now carries its changes to every track on it:
  //   new cover   -> tracks that had no artwork or the old album cover get the new one
  //   published   -> every track on the album is published (drafts included)
  //   unpublished -> every track on the album is hidden
  // Tracks with their own unique artwork keep it.
  const saveAlbum = async (albumId) => {
    try {
      const before = albums.find(a => a.id === albumId) || {};
      let coverUrl = editAlbumForm.cover_artwork_url || null;
      if (editAlbumCoverFile) {
        coverUrl = await uploadFile(editAlbumCoverFile, 'album-covers/');
      }
      const { error: aErr } = await supabase.from('albums').update({
        title:             editAlbumForm.title,
        description:       editAlbumForm.description || null,
        release_type:      editAlbumForm.release_type,
        release_date:      editAlbumForm.release_date || null,
        price:             parseFloat(editAlbumForm.price) || 0,
        is_published:      editAlbumForm.is_published,
        cover_artwork_url: coverUrl,
      }).eq('id', albumId);
      if (aErr) throw aErr;

      // THE OTHER WAY AN ALBUM GOES LIVE.
      //
      // finishAlbum is not the only path. An album saved as a draft and
      // published later from this tab reached followers through nothing at
      // all, which is the quietest possible way to release a record.
      //
      // Only on the false to true crossing, so re-saving a published album to
      // fix a typo does not tell everybody again. The function also refuses a
      // second notice for the same album, and a unique index refuses it after
      // that, so three things have to fail before anyone is told twice.
      if (before.is_published !== true && editAlbumForm.is_published === true) {
        try {
          const { data: { session: authSession } } = await supabase.auth.getSession();
          fetch('/.netlify/functions/notify-new-track', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              album_id: albumId,
              artist_id: artist.id, artist_slug: artist.slug, token: authSession?.access_token,
            }),
          });
        } catch {}
      }

      if (coverUrl) {
        // Tracks with no artwork always take the album cover.
        const { error: e1 } = await supabase.from('tracks')
          .update({ cover_artwork_url: coverUrl }).eq('album_id', albumId).is('cover_artwork_url', null);
        if (e1) throw e1;
        // Tracks still showing the OLD album cover follow it to the new one.
        if (before.cover_artwork_url && before.cover_artwork_url !== coverUrl) {
          const { error: e2 } = await supabase.from('tracks')
            .update({ cover_artwork_url: coverUrl }).eq('album_id', albumId).eq('cover_artwork_url', before.cover_artwork_url);
          if (e2) throw e2;
        }
      }

      // Published album: every track on it is published on save, which also
      // clears any tracks left as drafts. Hidden album: every track hidden, but
      // only when the album is being switched off, so nothing else changes.
      if (editAlbumForm.is_published || before.is_published) {
        if (editAlbumForm.is_published && !coverUrl) {
          const { count } = await supabase.from('tracks').select('id', { count: 'exact', head: true })
            .eq('album_id', albumId).is('cover_artwork_url', null);
          if (count) throw new Error('Add an album cover first, some tracks have no artwork.');
        }
        const { error: e3 } = await supabase.from('tracks')
          .update({ is_published: !!editAlbumForm.is_published }).eq('album_id', albumId);
        if (e3) throw e3;
      }

      setEditingAlbumId(null);
      setEditAlbumCoverFile(null);
      fetchAlbums();
      fetchTracks();
      if (editingAlbumId === albumId || albumTracks.length) reloadAlbumTracks(albumId);
      showMessage('success', editAlbumForm.is_published !== before.is_published
        ? (editAlbumForm.is_published ? 'Album and all its tracks are live' : 'Album and all its tracks are hidden')
        : 'Album updated');
    } catch (err) {
      console.error('[upload] album save failed:', err);
      showMessage('error', 'Failed to update album: ' + describeError(err));
    }
  };

  const deleteTrack = async (id, title) => {
    if (!window.confirm(`Delete "${title}"? This cannot be undone.`)) return;
    try {
      const { error } = await supabase.from('tracks').delete().eq('id', id);
      if (error) throw error;
      showMessage('success', 'Track deleted');
      fetchTracks();
    } catch (err) { showMessage('error', 'Failed: ' + err.message); }
  };

  const [retailPitchedIds, setRetailPitchedIds] = useState([]);

  // Pitching used to be a window.prompt for a note followed by a direct insert
  // into retail_pitches, no terms shown, nothing agreed, nothing recorded.
  // It now opens the agreement gate, and the gate is what submits: it calls
  // submit_retail_pitch(), which writes the pitch and the artist's acceptance
  // of both documents in a single transaction. There is deliberately no path
  // left from this file that creates a pitch on its own.
  const [retailGateTrack, setRetailGateTrack] = useState(null);

  const submitToRetail = (track) => {
    if (!artist?.id) return;
    setRetailGateTrack(track);
  };

  // Instagram (Meta music library) requests, migration 151. Keyed by track id.
  const [instagramStatus, setInstagramStatus] = useState({});
  const [instagramTrack, setInstagramTrack]   = useState(null);

  // What was already pitched to Retail or sent to Instagram, read back from the
  // database so the buttons are right after a reload, not only in this session.
  useEffect(() => {
    const ids = tracks.map(t => t.id);
    if (!artist?.id || ids.length === 0) return;
    let cancelled = false;
    (async () => {
      const [pitches, requests] = await Promise.all([
        supabase.from('retail_pitches').select('track_id').eq('artist_id', artist.id),
        supabase.from('distribution_requests').select('track_id, status').eq('artist_id', artist.id).eq('target', 'meta'),
      ]);
      if (cancelled) return;
      if (!pitches.error) setRetailPitchedIds((pitches.data || []).map(r => r.track_id));
      if (!requests.error) {
        setInstagramStatus(Object.fromEntries((requests.data || []).map(r => [r.track_id, r.status])));
      }
    })();
    return () => { cancelled = true; };
  }, [artist?.id, tracks]);

  const INSTAGRAM_LABEL = {
    submitted: 'Instagram: in review', approved: 'Instagram: approved', delivered: 'Instagram: sent',
    live: 'On Instagram', taken_down: 'Instagram: removed',
  };

  const deleteAlbum = async (album) => {
    const trackCount = albumTracks.length && editingAlbumId === album.id
      ? albumTracks.length
      : null;
    const warning = trackCount
      ? `Delete "${album.title}" and its ${trackCount} track${trackCount !== 1 ? 's' : ''}? This cannot be undone.`
      : `Delete "${album.title}"? Any tracks in this album will also be deleted. This cannot be undone.`;
    if (!window.confirm(warning)) return;
    try {
      // Delete all tracks in the album first
      await supabase.from('tracks').delete().eq('album_id', album.id);
      // Then delete the album itself
      const { error } = await supabase.from('albums').delete().eq('id', album.id);
      if (error) throw error;
      showMessage('success', `"${album.title}" deleted`);
      setEditingAlbumId(null);
      setAlbumTracks([]);
      fetchAlbums();
      fetchTracks(); // refresh track list too since we deleted its tracks
    } catch (err) { showMessage('error', 'Delete failed: ' + err.message); }
  };

  // Drag to reorder. The order on screen becomes track_number 1..n, written
  // in one go. The list is already in the new order locally, so a failed write
  // is the only thing worth saying anything about.
  const saveTrackOrder = async (ordered) => {
    const changed = ordered.filter((t, i) => (t.track_number || 0) !== i + 1);
    if (changed.length === 0) return;
    const { error } = await Promise.all(
      ordered.map((t, i) => supabase.from('tracks').update({ track_number: i + 1 }).eq('id', t.id))
    ).then(results => ({ error: results.find(r => r.error)?.error || null }));
    if (error) { showMessage('error', 'Could not save the new order: ' + error.message); return; }
    showMessage('success', 'Track order saved');
  };

  const reorderAlbumTracks = (ordered) => {
    setAlbumTracks(ordered.map((t, i) => ({ ...t, track_number: i + 1 })));
    saveTrackOrder(ordered);
    fetchTracks();
  };

  const reorderQueue = (ordered) => {
    setAlbumTrackQueue(ordered.map((t, i) => ({ ...t, track_number: i + 1 })));
    saveTrackOrder(ordered);
  };

  // Helper: reload tracks for an open album
  const reloadAlbumTracks = async (albumId) => {
    setAlbumTracksLoading(true);
    const { data } = await supabase.from('tracks')
      .select('*, albums(title)')
      .eq('album_id', albumId)
      .eq('artist_id', artist.id)
      .order('track_number', { ascending: true });
    setAlbumTracks(data || []);
    setAlbumTracksLoading(false);
  };

  if (!artist) return (
    <div className="text-center py-20">
      <Music className="w-12 h-12 mx-auto text-white/20 mb-4" />
      <p className="text-white/40">No artist profile found.</p>
    </div>
  );

  return (
    <div className="space-y-5">

      {showHelp && <UploadHelpPanel onClose={() => setShowHelp(false)} />}
      <UploadDoneCard done={uploadDone} onClose={closeUploadDone} />

      {message.text && (
        <div className={`p-3 rounded-lg text-sm flex items-start space-x-2 ${
          message.type === 'success' ? 'bg-green-500/10 border border-green-500/20 text-green-400'
          : message.type === 'info'  ? 'bg-blue-500/10 border border-blue-500/20 text-blue-400'
          : 'bg-red-500/10 border border-red-500/20 text-red-400'
        }`}>
          {message.type === 'error' && <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />}
          <span>{message.text}</span>
        </div>
      )}
      {converting && <ConversionBanner progress={convProgress} />}
      {convError   && <div className="p-3 rounded-lg text-sm bg-red-500/10 border border-red-500/20 text-red-400">{convError}</div>}

      {/* Beatmaker context banner */}
      {isBeatmaker && (
        <div className="flex items-center space-x-2 px-3 py-2 rounded-xl bg-yellow-500/10 border border-yellow-500/20">
          <span className="text-base">🎛️</span>
          <p className="text-xs text-yellow-400 font-medium">Beat Maker mode, beat upload selected by default</p>
        </div>
      )}

      {/* Tab bar */}
      <div className="flex items-center space-x-2">
        <div className="flex flex-1 space-x-1 bg-white/[0.03] rounded-lg p-1">
          {[
            { key: 'upload', label: 'Upload',       icon: Upload },
            { key: 'manage', label: 'Manage Tracks', icon: Edit },
          ].map(({ key, label, icon: Icon }) => (
            <button key={key} type="button" onClick={() => setActiveTab(key)}
              className={`flex-1 flex items-center justify-center space-x-2 py-2.5 rounded-md text-sm font-medium transition ${
                activeTab === key ? 'bg-white text-black' : 'text-white/50 hover:text-white/70'
              }`}>
              <Icon className="w-4 h-4" /><span>{label}</span>
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setShowHelp(true)}
          className="flex items-center space-x-1.5 px-3 py-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] transition text-white/40 hover:text-white/70 text-xs font-medium flex-shrink-0"
          title="Upload guide"
        >
          <HelpCircle className="w-4 h-4" />
          <span className="hidden sm:inline">How to upload</span>
        </button>
      </div>

      {/* ══════════════════ UPLOAD TAB ══════════════════ */}
      {activeTab === 'upload' && (
        <form onSubmit={handleUpload} className="space-y-5">

          {/* Step 1: Release type */}
          <div className="bg-white/[0.03] rounded-xl p-5 border border-white/[0.06] space-y-3">
            <h3 className="text-sm font-semibold text-white">{isBeatmaker ? "Upload a beat" : "What are you releasing?"}</h3>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
              {(isBeatmaker ? ['beat'] : ['single', 'ep', 'album', 'mixtape', 'live', 'compilation']).map(type => (
                <button key={type} type="button"
                  onClick={() => {
                    setRelease(prev => ({ ...prev, release_type: type }));
                    if (sessionAlbumId && type !== release.release_type) {
                      setSessionAlbumId(null); setAlbumTrackQueue([]);
                    }
                  }}
                  className={`py-2 rounded-lg text-xs font-medium transition capitalize ${
                    release.release_type === type ? 'bg-white text-black' : 'bg-white/[0.06] text-white/50 hover:bg-white/[0.1]'
                  }`}>
                  {type}
                </button>
              ))}
            </div>
            {/* Said up front. This requirement existed but was only shown
                after the first track had been uploaded, so the first anyone
                heard of it was being refused at the end. */}
            {ALBUM_TYPES.includes(release.release_type) && (
              <p className="text-xs text-white/40">
                An {release.release_type} needs at least {minTracksFor(release.release_type)} tracks, uploaded one at a time.
                {['album', 'mixtape', 'live', 'compilation'].includes(release.release_type)
                  ? ' Fewer than 6 and it is published as an EP.'
                  : ' Fewer than 2 and it is published as a single.'}
                Cover artwork is required, and each track will use the {release.release_type} artwork
                unless you give it its own.
              </p>
            )}
          </div>

          {/* Step 2: Album details */}
          {isAlbumRelease && !sessionAlbumId && (
            <div className="bg-white/[0.03] rounded-xl p-5 border border-white/[0.06] space-y-4">
              <div className="flex items-center space-x-2">
                <Disc className="w-4 h-4 text-white/40" />
                <h3 className="text-sm font-semibold text-white capitalize">{release.release_type} Details</h3>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FieldLabel>{release.release_type.charAt(0).toUpperCase() + release.release_type.slice(1)} Title *</FieldLabel>
                  <FInput type="text" required value={release.album_title}
                    placeholder={`Enter ${release.release_type} title…`}
                    onChange={(e) => setRelease({ ...release, album_title: e.target.value })}
                    onBlur={(e) => setRelease(prev => ({ ...prev, album_title: normaliseTitleCase(e.target.value) }))} />
                </div>
                <div>
                  <FieldLabel>Release Date</FieldLabel>
                  <FInput type="date" value={release.album_release_date}
                    onChange={(e) => setRelease({ ...release, album_release_date: e.target.value })} />
                </div>
                <div>
                  <FieldLabel>Price (USD, 0 = free)</FieldLabel>
                  <FInput type="number" min="0" step="0.01" value={release.album_price}
                    onChange={(e) => setRelease({ ...release, album_price: e.target.value })} />
                </div>
                <div>
                  <FieldLabel>
                    Cover Artwork <span className="text-red-400">*</span>
                    <span className="text-white/20 font-normal ml-1">(required, shown on home page)</span>
                  </FieldLabel>
                  <input type="file" accept=".jpg,.jpeg,.png,.webp"
                    onChange={(e) => setRelease(prev => ({ ...prev, album_cover_file: e.target.files[0] }))}
                    className={`w-full text-sm text-white/60 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white/[0.06] file:text-white/60 file:text-sm hover:file:bg-white/[0.1] rounded-lg transition ${
                      !release.album_cover_file ? 'ring-1 ring-red-500/40' : 'ring-1 ring-green-500/30'
                    }`} />
                  {!release.album_cover_file && (
                    <p className="text-[10px] text-red-400/70 mt-1.5 flex items-center space-x-1">
                      <AlertCircle className="w-3 h-3 flex-shrink-0" />
                      <span>Albums without artwork are hidden from the home page.</span>
                    </p>
                  )}
                </div>
              </div>
              <div>
                <FieldLabel>Description (optional)</FieldLabel>
                <textarea rows={2} value={release.album_description}
                  onChange={(e) => setRelease({ ...release, album_description: e.target.value })}
                  className="w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none resize-none" />
              </div>
              <label className="flex items-center space-x-2 cursor-pointer">
                <Toggle value={release.album_is_published}
                  onChange={() => setRelease({ ...release, album_is_published: !release.album_is_published })} />
                <span className="text-xs text-white/50">Published</span>
              </label>
              <TierGate feature="collaborations" inline>
                <div>
                  <FieldLabel>Album Collaborators</FieldLabel>
                  <CollaboratorSearch collaborators={albumCollaborators}
                    setCollaborators={setAlbumCollaborators} currentArtistId={artist.id} />
                </div>
              </TierGate>
            </div>
          )}

          {/* Album session summary */}
          {isAlbumRelease && sessionAlbumId && (
            <div className="bg-white/[0.03] rounded-xl p-4 border border-white/[0.06] space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-2">
                  <Disc className="w-4 h-4 text-white/40" />
                  <p className="text-sm font-medium text-white">{release.album_title}</p>
                  <span className="text-[10px] px-1.5 py-0.5 bg-green-500/10 text-green-400 rounded capitalize">{release.release_type}</span>
                </div>
                <span className="text-xs text-white/30">{albumTrackQueue.length} track{albumTrackQueue.length !== 1 ? 's' : ''}</span>
              </div>
              {albumTrackQueue.length > 1 && (
                <p className="text-[10px] text-white/25">Drag the handle to set the running order.</p>
              )}
              <DragList items={albumTrackQueue} getKey={t => t.id} onReorder={reorderQueue} className="space-y-2">
                {(t, { index, dragging, handleProps }) => (
                  <div className={`flex items-center space-x-3 p-2 rounded-lg border ${dragging ? 'bg-white/[0.08] border-white/20' : 'bg-white/[0.03] border-transparent'}`}>
                    <button type="button" {...handleProps} className="p-1 -m-1 text-white/25 hover:text-white/60 flex-shrink-0">
                      <GripVertical className="w-4 h-4" />
                    </button>
                    <span className="text-xs text-white/20 w-4 text-center">{index + 1}</span>
                    <div className="w-7 h-7 rounded-md overflow-hidden bg-white/10 flex-shrink-0">
                      {t.cover_artwork_url
                        ? <img src={coverUrl(t.cover_artwork_url, 400)} alt="" className="w-full h-full object-cover" />
                        : <div className="w-full h-full flex items-center justify-center"><Music className="w-3 h-3 text-white/20" /></div>}
                    </div>
                    <p className="text-sm text-white flex-1 truncate">{t.title}</p>
                    <span className="text-[10px] text-green-400">OK</span>
                  </div>
                )}
              </DragList>
            </div>
          )}

          {/* Add another / Done controls */}
          {isAlbumRelease && albumTrackQueue.length > 0 && !addingAnother ? (
            <div className="space-y-2">
              <button type="button" onClick={() => {
                setAddingAnother(true);
                setTrackForm({ ...BLANK_TRACK, track_number: String(albumTrackQueue.length + 1) });
              }}
                className="w-full py-3 bg-white/[0.06] text-white/70 font-medium rounded-lg hover:bg-white/[0.1] transition flex items-center justify-center space-x-2">
                <Plus className="w-4 h-4" /><span>Add Another Track</span>
              </button>
              {ALBUM_TYPES.includes(release.release_type) && albumTrackQueue.length < minTracksFor(release.release_type) && (
                <p className="text-xs text-yellow-400/70 text-center">
                  {release.release_type.toUpperCase()} requires at least {minTracksFor(release.release_type)} tracks, {minTracksFor(release.release_type) - albumTrackQueue.length} more needed
                </p>
              )}
              <button type="button" onClick={finishAlbum} disabled={finishing}
                className="w-full py-3 bg-white text-black font-semibold rounded-lg hover:bg-white/90 transition disabled:opacity-50">
                {finishing ? 'Publishing…' : release.album_is_published
                  ? `Done, publish ${release.release_type.toUpperCase()} and all ${albumTrackQueue.length} tracks`
                  : `Done, save ${release.release_type.toUpperCase()} as draft`}
              </button>
              <p className="text-[11px] text-white/30 text-center">
                Nothing goes live until you press Done. Tracks without their own artwork use the album cover.
              </p>
            </div>
          ) : (
            <div className="bg-white/[0.03] rounded-xl p-5 border border-white/[0.06] space-y-4">
              <h3 className="text-sm font-semibold text-white">
                {isAlbumRelease
                  ? albumTrackQueue.length === 0
                      ? `Track 1${minTracksFor(release.release_type) > 1 ? ` of ${minTracksFor(release.release_type)}` : ''}`
                      : `Track ${albumTrackQueue.length + 1}${minTracksFor(release.release_type) > albumTrackQueue.length ? ` of ${minTracksFor(release.release_type)}` : ''}`
                  : 'Track Details'}
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FieldLabel>Track Title *</FieldLabel>
                  <FInput type="text" required value={trackForm.title}
                    onChange={(e) => setTrackForm({ ...trackForm, title: e.target.value })}
                    onBlur={(e) => setTrackForm(prev => ({ ...prev, title: normaliseTitleCase(cleanTrackTitle(e.target.value, artist?.artist_name)) }))} />
                  {looksLikeEntry && (
                    <div className="mt-2 rounded-xl border border-lime-400/25 bg-lime-400/[0.06] px-3 py-2.5">
                      <p className="text-xs text-white/80">
                        This looks like the Sessions song. Are you entering the competition?
                      </p>
                      <p className="text-[11px] text-white/35 mt-0.5">
                        Entries are judged and can win. Upload it without entering and it
                        stays an ordinary track on your profile.
                      </p>
                      <div className="flex items-center gap-2 mt-2">
                        {/* This button used to arm the entry toggle here, which
                            is the thing that made entering possible from a
                            normal upload. Entering starts on the Sessions page
                            now, so this sends them there instead of pretending
                            the two routes are the same. */}
                        <button
                          type="button"
                          onClick={() => navigate('/sessions')}
                          className="px-3 py-1.5 rounded-lg text-xs font-bold bg-lime-400 text-black">
                          Enter on the Sessions page
                        </button>
                        <button
                          type="button"
                          onClick={() => setSessionsAsked(titleKey(trackForm.title))}
                          className="px-3 py-1.5 rounded-lg text-xs font-medium text-white/50 hover:text-white/80">
                          No, just uploading
                        </button>
                      </div>
                    </div>
                  )}
                </div>
                {!isAlbumRelease && !isBeat && (
                  <div>
                    <FieldLabel>Add to Existing Album (optional)</FieldLabel>
                    <FSelect value={trackForm.album_id || ''}
                      onChange={(e) => setTrackForm({ ...trackForm, album_id: e.target.value })}>
                      <option value="">No Album (Single)</option>
                      {albums.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}
                    </FSelect>
                  </div>
                )}
                <div>
                  <FieldLabel>Genre</FieldLabel>
                  <FSelect value={trackForm.genre}
                    onChange={(e) => setTrackForm({ ...trackForm, genre: e.target.value })}>
                    <option value="">Select genre…</option>
                    {GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                  </FSelect>
                </div>
                <div>
                  <FieldLabel>Mood</FieldLabel>
                  <FSelect value={trackForm.mood}
                    onChange={(e) => setTrackForm({ ...trackForm, mood: e.target.value })}>
                    <option value="">Select mood…</option>
                    {MOODS.map(m => <option key={m} value={m}>{m}</option>)}
                  </FSelect>
                </div>
                {isAlbumRelease && (
                  <div>
                    <FieldLabel>Track Number</FieldLabel>
                    <FInput type="number" min="1" value={trackForm.track_number}
                      onChange={(e) => setTrackForm({ ...trackForm, track_number: e.target.value })} />
                  </div>
                )}
                <TierGate feature="download_sales" inline>
                  <div>
                    <FieldLabel>
                      Download Price (USD)
                      {!isPremium && downloadSalesLimit > 0 && (
                        <span className="ml-2 text-[10px] text-white/30 font-normal">
                          {downloadSalesRemaining > 0
                            ? `${downloadSalesRemaining} of ${downloadSalesLimit} remaining this month`
                            : 'Monthly limit reached'}
                        </span>
                      )}
                    </FieldLabel>
                    {canAddDownloadSale || parseFloat(trackForm.download_price) > 0 ? (
                      <FInput type="number" min="0" step="0.01" value={trackForm.download_price}
                        onChange={(e) => setTrackForm({ ...trackForm, download_price: e.target.value })} />
                    ) : (
                      <div className="px-3 py-2.5 bg-white/[0.03] rounded-lg border border-white/[0.06] text-xs text-white/30">
                        Monthly limit reached (2/month on Pro), upgrade to Premium for unlimited
                      </div>
                    )}
                  </div>
                </TierGate>
                {trackForm.is_downloadable && parseFloat(trackForm.download_price) > 0 && (
                  <div className="md:col-span-2 space-y-2">
                    <div className="flex items-center space-x-3">
                      <Toggle value={trackForm.pay_what_you_want}
                        onChange={() => setTrackForm({ ...trackForm, pay_what_you_want: !trackForm.pay_what_you_want })} />
                      <span className="text-xs text-white/50">Pay What You Want</span>
                    </div>
                    {trackForm.pay_what_you_want && (
                      <div>
                        <FieldLabel>Minimum Price (0 = free)</FieldLabel>
                        <FInput type="number" min="0" step="0.01" value={trackForm.minimum_price}
                          onChange={(e) => setTrackForm({ ...trackForm, minimum_price: e.target.value })} />
                      </div>
                    )}
                  </div>
                )}
              </div>

              {!isBeat && (
              <TierGate feature="lyrics" inline>
                <div>
                  <FieldLabel>Lyrics (optional)</FieldLabel>
                  <textarea rows={3} value={trackForm.lyrics}
                    onChange={(e) => setTrackForm({ ...trackForm, lyrics: e.target.value })}
                    placeholder="Paste lyrics here. Timestamps are fine: [00:12.34], 00:12.34, or a range like [00:12.34 -> 00:18.00]. They are read and hidden, never shown."
                    className="w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none resize-none" />
                  {/* Only once there is something to colour. */}
                  {trackForm.lyrics?.trim() && (
                    <LyricsThemePicker
                      value={trackForm.lyrics_theme}
                      onChange={(k) => setTrackForm({ ...trackForm, lyrics_theme: k })}
                    />
                  )}
                </div>
              </TierGate>
              )}

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <FieldLabel>Audio File * (.mp3, .wav, .flac)</FieldLabel>
                  <input type="file" accept=".wav,.mp3,.flac,.m4a,.ogg,.aac"
                    onChange={(e) => {
                      const f = e.target.files[0];
                      if (f && f.size > 500 * 1024 * 1024) { showMessage('error', 'File too large! Max 500MB'); return; }
                      setTrackForm({ ...trackForm, audio_file: f });
                    }}
                    className="w-full text-sm text-white/60 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white/[0.06] file:text-white/60 file:text-sm hover:file:bg-white/[0.1]" />
                  {trackForm.audio_file && (
                    <div className="mt-1 space-y-0.5">
                      <p className="text-xs text-white/30">{trackForm.audio_file.name} ({(trackForm.audio_file.size / (1024 * 1024)).toFixed(1)}MB)</p>
                      {trackForm.audio_file.name.toLowerCase().endsWith('.wav') && (
                        <p className="text-xs text-purple-400/70 flex items-center space-x-1">
                          <Zap className="w-3 h-3" /><span>Will be converted to MP3 at 320kbps</span>
                        </p>
                      )}
                    </div>
                  )}
                </div>
                <div>
                  <FieldLabel>{isAlbumRelease ? 'Track Artwork (optional, uses the album cover)' : 'Cover Artwork (.jpg, .png)'}</FieldLabel>
                  <input type="file" accept=".jpg,.jpeg,.png,.webp"
                    onChange={(e) => setTrackForm(prev => ({ ...prev, cover_file: e.target.files[0] }))}
                    className="w-full text-sm text-white/60 file:mr-3 file:py-2 file:px-3 file:rounded-lg file:border-0 file:bg-white/[0.06] file:text-white/60 file:text-sm hover:file:bg-white/[0.1]" />
                </div>
              </div>

              {isBeat ? (
                /* ── Beat-specific fields ── */
                <div className="space-y-4">
                  <BeatMetaFields trackForm={trackForm} setTrackForm={setTrackForm} />
                  <BeatLicenceSelector
                    beatEnabled={beatEnabled}
                    beatPrices={beatPrices}
                    allowedLicences={beatLicences}
                    onChange={(enabled, prices) => {
                      setBeatEnabled(enabled);
                      setBeatPrices(prices);
                      // Store as JSON in beat_licence field for DB
                      const licenceData = JSON.stringify({ enabled, prices });
                      setTrackForm({ ...trackForm, beat_licence: licenceData, is_downloadable: true,
                        download_price: Math.min(...Object.entries(prices)
                          .filter(([id]) => enabled[id] && id !== 'free')
                          .map(([,p]) => parseFloat(p) || 0)
                          .filter(p => p > 0), Infinity) || 0,
                      });
                    }}
                  />
                  {canUploadStems ? (
                    <StemsUploader
                      stems={stemFiles}
                      setStems={setStemFiles}
                      uploadFile={uploadFile}
                      showMessage={showMessage}
                    />
                  ) : (
                    <button type="button" onClick={() => window.location.href = '/upgrade'}
                      className="w-full p-3 rounded-xl border border-white/[0.06] bg-white/[0.02] flex items-center space-x-3 hover:bg-white/[0.04] hover:border-purple-500/20 transition text-left group">
                      <span className="text-xl">🔒</span>
                      <div className="flex-1">
                        <p className="text-xs font-semibold text-white/50 group-hover:text-white/70 transition">Stem uploads, Pro & Premium</p>
                        <p className="text-[10px] text-white/25 mt-0.5 group-hover:text-purple-400/60 transition">Tap to upgrade →</p>
                      </div>
                    </button>
                  )}
                </div>
              ) : (
                !isAlbumRelease && (
                  <TierGate feature="video_backdrop" inline>
                    <YoutubeField
                      value={trackForm.youtube_url}
                      onChange={(val) => setTrackForm({ ...trackForm, youtube_url: val })}
                    />
                  </TierGate>
                )
              )}

              {!isBeat && (
              <div>
                <FieldLabel>AI Content Disclosure <span className="text-red-400">*</span></FieldLabel>
                <div className="flex flex-wrap gap-2">
                  {[
                    { key: 'human',        label: 'Fully Human-Made' },
                    { key: 'ai_assisted',  label: 'AI-Assisted' },
                    { key: 'ai_generated', label: 'AI-Generated' },
                  ].map(opt => (
                    <button key={opt.key} type="button"
                      onClick={() => setTrackForm({ ...trackForm, ai_content: opt.key })}
                      className={`text-xs px-3 py-1.5 rounded-lg border transition ${trackForm.ai_content === opt.key ? 'bg-purple-500 text-white border-purple-500 font-semibold' : 'bg-white/[0.04] text-white/50 border-white/10'}`}>
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-white/30 mt-1.5">Shown publicly on the track. Misrepresenting AI use may be corrected after manual review.</p>
              </div>
              )}

              {!isBeat && (
              <div className="flex flex-wrap gap-4">
                {[
                  { key: 'is_published',    label: 'Published' },
                  // Featured removed: editorial, set in admin.
                  { key: 'is_explicit',     label: 'Explicit' },
                  { key: 'is_downloadable', label: 'Downloadable' },
                  { key: 'has_versions',    label: 'Has Versions' },
                ].map(({ key, label, premiumOnly }) => (
                  premiumOnly ? (
                    <TierGate key={key} feature="download_sales" inline>
                      <label className="flex items-center space-x-2 cursor-pointer">
                        <Toggle value={trackForm[key]}
                          onChange={() => setTrackForm({ ...trackForm, [key]: !trackForm[key] })} />
                        <span className="text-xs text-white/50">{label}</span>
                      </label>
                    </TierGate>
                  ) : (
                    <label key={key} className={`flex items-center space-x-2 ${
                      key === 'is_published' && schoolSessionsEnabled ? 'cursor-default' : 'cursor-pointer'}`}>
                      <Toggle value={trackForm[key]}
                        onChange={() => {
                          // Held on while the Sessions toggle is on. Switching
                          // it off there is what produced drafted entries that
                          // nobody could see and that were never written, so
                          // the one setting an entry cannot have is off.
                          if (key === 'is_published' && schoolSessionsEnabled) return;
                          setTrackForm({ ...trackForm, [key]: !trackForm[key] });
                        }} />
                      <span className="text-xs text-white/50">
                        {label}{key === 'is_published' && schoolSessionsEnabled ? ' (needed to enter)' : ''}
                      </span>
                    </label>
                  )
                ))}
                <TierGate feature="download_sales" inline>
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <Toggle value={trackForm.is_premium}
                      onChange={() => setTrackForm({ ...trackForm, is_premium: !trackForm.is_premium })} />
                    <span className="text-xs text-white/50">Premium</span>
                  </label>
                </TierGate>
                <TierGate feature="collaborations" inline>
                  <label className="flex items-center space-x-2 cursor-pointer">
                    <input type="checkbox"
                      checked={trackForm.is_preorder || false}
                      disabled={!isPremium}
                      title={!isPremium ? 'Pre-order releases require Premium' : ''}
                      onChange={() => isPremium && setTrackForm({ ...trackForm, is_preorder: !trackForm.is_preorder })}
                      className="rounded border-white/20" />
                    <span className="text-xs text-white/50">Pre-order</span>
                  </label>
                </TierGate>
              </div>
              )}

              {trackForm.is_preorder && (
                <div>
                  <FieldLabel>Release Date</FieldLabel>
                  <FInput type="datetime-local"
                    value={trackForm.release_date ? trackForm.release_date.substring(0, 16) : ''}
                    onChange={(e) => setTrackForm({ ...trackForm, release_date: e.target.value })} />
                </div>
              )}

              {trackForm.has_versions && (
                <div className="bg-white/[0.02] rounded-lg p-4 border border-white/[0.06] space-y-3">
                  <h4 className="text-sm font-medium text-white">Alternate Versions</h4>
                  <VersionsEditor versions={versionFiles} setVersions={setVersionFiles} />
                </div>
              )}

              <TierGate feature="collaborations" inline>
                <CollaboratorSearch collaborators={collaborators}
                  setCollaborators={setCollaborators} currentArtistId={artist.id} />
              </TierGate>

              {/* No intent, no form. See sessionsIntent above. */}
              {sessionsIntent && (
              <div ref={sessionsSectionRef}>
              <SchoolSessionsEntry
                enabled={schoolSessionsEnabled}
                // Entering switches Published on.
                //
                // It used to be the other way round: you could fill in the
                // entire entry, parent's details and all, and be told at the
                // very end that Sessions only takes live songs, by which time
                // the entry had not been written and nothing you typed was
                // kept. People left with a drafted track they believed was
                // entered. A Sessions entry has to be live for the judges and
                // the public to hear it, so it is the only setting it can
                // have, and the form now just sets it.
                setEnabled={(next) => {
                  setSchoolSessionsEnabled(next);
                  if (next) setTrackForm(f => ({ ...f, is_published: true }));
                }}
                form={schoolSessionsForm} setForm={setSchoolSessionsForm} />
              </div>
              )}

              <button type="submit" disabled={isWorking}
                className="w-full py-3 bg-white text-black font-semibold rounded-lg hover:bg-white/90 disabled:opacity-50 transition flex items-center justify-center space-x-2">
                {isWorking ? <Loader className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>
                  {converting ? `Converting… ${convProgress}%`
                    : uploading ? 'Uploading…'
                    : isBeat ? 'Upload Beat'
                      : isAlbumRelease
                      ? albumTrackQueue.length === 0
                        ? `Save first track to the ${release.release_type.toUpperCase()}`
                        : 'Add Track'
                      : 'Upload Track'}
                </span>
              </button>

              {isAlbumRelease && (
                <p className="text-[11px] text-white/30 text-center">
                  Nothing goes live until you press Done. You can keep adding tracks.
                </p>
              )}

              {addingAnother && (
                <button type="button" onClick={() => setAddingAnother(false)}
                  className="w-full py-2 text-xs text-white/30 hover:text-white/50 transition">
                  Back to the album
                </button>
              )}
            </div>
          )}

          {isAlbumRelease && albumTrackQueue.length > 0 && (
            <button type="button"
              onClick={() => { if (window.confirm('Discard this session and start over?')) resetAll(); }}
              className="w-full py-2 text-xs text-white/20 hover:text-red-400/60 transition">
              Discard & start over
            </button>
          )}
        </form>
      )}

      {/* ══════════════════ MANAGE TAB ══════════════════ */}
      {activeTab === 'manage' && (
        <div className="space-y-4">
          {/* Manage sub-tabs */}
          <div className="flex space-x-1 bg-white/[0.03] rounded-lg p-1">
            {['tracks', 'albums'].map(t => (
              <button key={t} type="button" onClick={() => setManageTab(t)}
                className={`flex-1 py-2 rounded-md text-xs font-medium transition capitalize ${
                  manageTab === t ? 'bg-white text-black' : 'text-white/40 hover:text-white/70'
                }`}>{t}</button>
            ))}
          </div>

          {/* ── Albums sub-tab ── */}
          {manageTab === 'albums' ? (
            <div className="space-y-2">
              {albums.length === 0 ? (
                <div className="text-center py-12">
                  <Music className="w-10 h-10 mx-auto text-white/10 mb-3" />
                  <p className="text-white/30 text-sm">No albums yet</p>
                </div>
              ) : albums.map(album => (
                <div key={album.id} className="bg-white/[0.03] rounded-xl border border-white/[0.06] overflow-hidden">
                  {editingAlbumId !== album.id ? (
                    <div className="flex items-center space-x-3 p-3">
                      {album.cover_artwork_url
                        ? <img src={coverUrl(album.cover_artwork_url, 120)} alt="" className="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
                        : <div className="w-12 h-12 rounded-lg bg-white/[0.06] flex items-center justify-center flex-shrink-0"><Music className="w-5 h-5 text-white/20" /></div>}
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-white truncate">{album.title}</p>
                        <p className="text-xs text-white/40 capitalize">{album.release_type || 'album'}</p>
                        <div className="flex gap-1.5 mt-1">
                          {album.is_published
                            ? <span className="text-[10px] px-1.5 py-0.5 bg-green-500/10 text-green-400 rounded">Live</span>
                            : <span className="text-[10px] px-1.5 py-0.5 bg-white/[0.06] text-white/30 rounded">Draft</span>}
                          {album.price > 0 && <span className="text-[10px] px-1.5 py-0.5 bg-white/[0.06] text-white/30 rounded">${album.price}</span>}
                        </div>
                      </div>
                      <div className="flex items-center space-x-1">
                        <button type="button" onClick={async () => {
                          setEditingAlbumId(album.id);
                          setShowAddTrackToAlbum(false);
                          setEditAlbumCoverFile(null);
                          setEditAlbumForm({
                            title: album.title, description: album.description || '',
                            release_type: album.release_type || 'album',
                            release_date: album.release_date || '', price: album.price || 0,
                            is_published: album.is_published ?? true,
                            cover_artwork_url: album.cover_artwork_url || '',
                          });
                          setEditingId(null);
                          await reloadAlbumTracks(album.id);
                        }}
                          className="p-2 bg-white/[0.04] rounded-lg hover:bg-white/[0.08] transition"
                          aria-label={`Edit album ${album.title}`} title={`Edit album ${album.title}`}>
                          <Edit className="w-4 h-4 text-white/40" />
                        </button>
                        <button type="button"
                          onClick={() => deleteAlbum(album)}
                          className="p-2 bg-red-500/[0.06] rounded-lg hover:bg-red-500/[0.14] transition"
                          aria-label={`Delete album ${album.title}`} title={`Delete album ${album.title}`}>
                          <Trash2 className="w-4 h-4 text-red-400/60 hover:text-red-400" />
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 space-y-4">
                      {/* Album edit header */}
                      <div className="flex items-center justify-between">
                        <p className="text-sm font-semibold text-white">Editing: {album.title}</p>
                        <button type="button" onClick={() => { setEditingAlbumId(null); setAlbumTracks([]); setEditingId(null); setShowAddTrackToAlbum(false); }}
                          className="p-1.5 rounded-lg hover:bg-white/[0.06] transition">
                          <X className="w-4 h-4 text-white/30" />
                        </button>
                      </div>

                      {/* Cover artwork */}
                      <div>
                        <FieldLabel>Cover Artwork</FieldLabel>
                        <div className="flex items-center space-x-3">
                          {(editAlbumCoverFile ? URL.createObjectURL(editAlbumCoverFile) : editAlbumForm.cover_artwork_url) ? (
                            <img
                              src={coverUrl(editAlbumCoverFile ? URL.createObjectURL(editAlbumCoverFile) : editAlbumForm.cover_artwork_url, 120)}
                              alt=""
                              className="w-16 h-16 rounded-lg object-cover flex-shrink-0 border border-white/[0.08]"
                            />
                          ) : (
                            <div className="w-16 h-16 rounded-lg bg-white/[0.06] flex items-center justify-center flex-shrink-0 border border-white/[0.08]">
                              <Music className="w-6 h-6 text-white/20" />
                            </div>
                          )}
                          <label className="flex-1 cursor-pointer">
                            <div className="px-3 py-2 bg-white/[0.06] rounded-lg text-xs text-white/40 hover:bg-white/[0.1] transition text-center">
                              {editAlbumCoverFile ? editAlbumCoverFile.name : 'Change cover…'}
                            </div>
                            <input type="file" accept="image/*" className="hidden"
                              onChange={(e) => setEditAlbumCoverFile(e.target.files[0] || null)} />
                          </label>
                          {editAlbumCoverFile && (
                            <button type="button" onClick={() => setEditAlbumCoverFile(null)}
                              className="p-1.5 rounded-lg hover:bg-white/[0.06] transition flex-shrink-0">
                              <X className="w-3.5 h-3.5 text-white/30" />
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Album fields */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        <div>
                          <FieldLabel>Title</FieldLabel>
                          <FInput type="text" value={editAlbumForm.title}
                            onChange={(e) => setEditAlbumForm({ ...editAlbumForm, title: e.target.value })} />
                        </div>
                        <div>
                          <FieldLabel>Release Type</FieldLabel>
                          <FSelect value={editAlbumForm.release_type}
                            onChange={(e) => setEditAlbumForm({ ...editAlbumForm, release_type: e.target.value })}>
                            {['single','ep','album','mixtape','live','compilation'].map(t => (
                              <option key={t} value={t} className="capitalize">{t}</option>
                            ))}
                          </FSelect>
                        </div>
                        <div>
                          <FieldLabel>Release Date</FieldLabel>
                          <FInput type="date" value={editAlbumForm.release_date}
                            onChange={(e) => setEditAlbumForm({ ...editAlbumForm, release_date: e.target.value })} />
                        </div>
                        <div>
                          <FieldLabel>Price (USD)</FieldLabel>
                          <FInput type="number" min="0" step="0.01" value={editAlbumForm.price}
                            onChange={(e) => setEditAlbumForm({ ...editAlbumForm, price: e.target.value })} />
                        </div>
                      </div>
                      <div>
                        <FieldLabel>Description</FieldLabel>
                        <textarea rows={2} value={editAlbumForm.description}
                          onChange={(e) => setEditAlbumForm({ ...editAlbumForm, description: e.target.value })}
                          className="w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none resize-none" />
                      </div>
                      <label className="flex items-center space-x-2 cursor-pointer">
                        <input type="checkbox" checked={editAlbumForm.is_published}
                          onChange={(e) => setEditAlbumForm({ ...editAlbumForm, is_published: e.target.checked })}
                          className="rounded border-white/20" />
                        <span className="text-xs text-white/50">Published (applies to every track on it)</span>
                      </label>
                      <div className="flex space-x-2 pt-1">
                        <button type="button" onClick={() => saveAlbum(album.id)}
                          className="flex-1 py-2.5 rounded-xl bg-white text-black text-sm font-semibold hover:bg-white/90 transition">
                          Save Album
                        </button>
                        <button type="button" onClick={() => { setEditingAlbumId(null); setAlbumTracks([]); setEditingId(null); setShowAddTrackToAlbum(false); }}
                          className="px-4 py-2.5 rounded-xl bg-white/[0.06] text-white/50 text-sm hover:bg-white/[0.1] transition">
                          Cancel
                        </button>
                      </div>

                      {/* ── Tracks in this album ───────────────────────────────── */}
                      <div className="border-t border-white/[0.06] pt-4 space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold text-white/40 uppercase tracking-wide">
                            Tracks in this album
                          </p>
                          {/* Add track button */}
                          {!showAddTrackToAlbum && (
                            <button
                              type="button"
                              onClick={() => { setShowAddTrackToAlbum(true); setEditingId(null); }}
                              className="flex items-center space-x-1.5 px-3 py-1.5 bg-white/[0.06] hover:bg-white/[0.1] rounded-lg text-xs text-white/60 hover:text-white/80 transition"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Add Track</span>
                            </button>
                          )}
                        </div>

                        {/* ── Add Track to Album form ────────────────────────── */}
                        {showAddTrackToAlbum && (
                          <div className="bg-white/[0.02] rounded-xl border border-white/[0.08] p-4 space-y-1">
                            <div className="flex items-center justify-between mb-2">
                              <p className="text-xs font-semibold text-white/60 uppercase tracking-wide flex items-center space-x-1.5">
                                <Upload className="w-3.5 h-3.5" />
                                <span>New Track, Track {albumTracks.length + 1}</span>
                              </p>
                              <button type="button" onClick={() => setShowAddTrackToAlbum(false)}
                                className="p-1 rounded hover:bg-white/[0.06] transition">
                                <X className="w-3.5 h-3.5 text-white/30" />
                              </button>
                            </div>
                            <AddTrackToAlbum
                              album={album}
                              existingTrackCount={albumTracks.length}
                              artist={artist}
                              user={user}
                              isPremium={isPremium}
                              canAddDownloadSale={canAddDownloadSale}
                              downloadSalesRemaining={downloadSalesRemaining}
                              downloadSalesLimit={downloadSalesLimit}
                              uploadFile={uploadFile}
                              convertAndUploadAudio={convertAndUploadAudio}
                              saveCollaborations={saveCollaborations}
                              converting={converting}
                              convProgress={convProgress}
                              convError={convError}
                              onTrackAdded={async (newTrack) => {
                                setShowAddTrackToAlbum(false);
                                await reloadAlbumTracks(album.id);
                                fetchTracks();
                              }}
                              onCancel={() => setShowAddTrackToAlbum(false)}
                            />
                          </div>
                        )}

                        {/* Existing tracks list */}
                        {albumTracksLoading ? (
                          <div className="flex justify-center py-4">
                            <Loader className="w-5 h-5 animate-spin text-white/20" />
                          </div>
                        ) : albumTracks.length === 0 ? (
                          <p className="text-xs text-white/20 text-center py-4">No tracks in this album yet</p>
                        ) : (
                          <>
                          {albumTracks.length > 1 && (
                            <p className="text-[10px] text-white/25 pb-1">Drag the handle to change the running order. It saves as you drop.</p>
                          )}
                          <DragList items={albumTracks} getKey={t => t.id} onReorder={reorderAlbumTracks} className="space-y-2" disabled={!!editingId}>
                          {(track, { dragging, handleProps }) => (
                          <div className={`bg-white/[0.02] rounded-xl border overflow-hidden ${dragging ? 'border-white/25 bg-white/[0.06]' : 'border-white/[0.04]'}`}>
                            {editingId !== track.id ? (
                              <div className="flex items-center space-x-2.5 p-3">
                                <button type="button" {...handleProps}
                                  className="p-1 -ml-1 text-white/20 hover:text-white/60 flex-shrink-0">
                                  <GripVertical className="w-4 h-4" />
                                </button>
                                {track.cover_artwork_url
                                  ? <img src={coverUrl(track.cover_artwork_url, 120)} alt="" className="w-10 h-10 rounded-lg object-cover flex-shrink-0" />
                                  : <div className="w-10 h-10 rounded-lg bg-white/[0.06] flex items-center justify-center flex-shrink-0"><Music className="w-4 h-4 text-white/20" /></div>}
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center space-x-1.5">
                                    <span className="text-[10px] text-white/25">#{track.track_number || '--'}</span>
                                    <p className="text-sm font-medium text-white truncate">{track.title}</p>
                                  </div>
                                  <div className="flex gap-1.5 mt-0.5">
                                    {track.is_published
                                      ? <span className="text-[10px] px-1.5 py-0.5 bg-green-500/10 text-green-400 rounded">Live</span>
                                      : <span className="text-[10px] px-1.5 py-0.5 bg-white/[0.06] text-white/30 rounded">Draft</span>}
                                    {track.genre && <span className="text-[10px] text-white/20">{track.genre}</span>}
                                    <span className="text-[10px] text-white/20">{track.stream_count || 0} streams</span>
                                  </div>
                                </div>
                                <button type="button" onClick={() => { startEdit(track); setShowAddTrackToAlbum(false); }}
                                  aria-label={`Edit ${track.title}`} title={`Edit ${track.title}`}
                                  className="p-1.5 bg-white/[0.04] rounded-lg hover:bg-white/[0.08] transition flex-shrink-0">
                                  <Edit className="w-3.5 h-3.5 text-white/40" />
                                </button>
                              </div>
                            ) : (
                              <div className="p-4 space-y-4">
                                <div className="flex items-center justify-between">
                                  <p className="text-sm font-semibold text-white">Editing: {track.title}</p>
                                  <button type="button" onClick={() => setEditingId(null)}
                                    className="p-1.5 rounded-lg hover:bg-white/[0.06] transition">
                                    <X className="w-4 h-4 text-white/30" />
                                  </button>
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                  <div>
                                    <FieldLabel>Title</FieldLabel>
                                    <FInput type="text" value={editForm.title}
                                      onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} />
                                  </div>
                                  <div>
                                    <FieldLabel>Track Number</FieldLabel>
                                    <FInput type="number" min="1" value={editForm.track_number}
                                      onChange={(e) => setEditForm({ ...editForm, track_number: e.target.value })} />
                                  </div>
                                  <div>
                                    <FieldLabel>Genre</FieldLabel>
                                    <FSelect value={editForm.genre}
                                      onChange={(e) => setEditForm({ ...editForm, genre: e.target.value })}>
                                      <option value="">None</option>
                                      {GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                                    </FSelect>
                                  </div>
                                  <div>
                                    <FieldLabel>Mood</FieldLabel>
                                    <FSelect value={editForm.mood}
                                      onChange={(e) => setEditForm({ ...editForm, mood: e.target.value })}>
                                      <option value="">None</option>
                                      {MOODS.map(m => <option key={m} value={m}>{m}</option>)}
                                    </FSelect>
                                  </div>
                                  <div>
                                    <FieldLabel>Download Price (USD)</FieldLabel>
                                    <FInput type="number" min="0" step="0.01" value={editForm.download_price}
                                      onChange={(e) => setEditForm({ ...editForm, download_price: e.target.value })} />
                                  </div>
                                </div>

                                <div>
                                  <FieldLabel>Lyrics</FieldLabel>
                                  <textarea rows={3} value={editForm.lyrics}
                                    onChange={(e) => setEditForm({ ...editForm, lyrics: e.target.value })}
                                    placeholder="Timestamps are fine and are never shown to listeners."
                                    className="w-full px-3 py-2.5 bg-white/[0.06] rounded-lg text-white text-sm outline-none resize-none" />
                                  {editForm.lyrics?.trim() && (
                                    <LyricsThemePicker
                                      value={editForm.lyrics_theme}
                                      onChange={(k) => setEditForm({ ...editForm, lyrics_theme: k })}
                                    />
                                  )}
                                </div>

                                <div className="flex flex-wrap gap-3">
                                  {[
                                    { key: 'is_published',    label: 'Published' },
                                    // Featured and Premium removed: both are
                                    // placement decisions made in admin, and
                                    // leaving them here let an artist feature
                                    // themselves after upload by editing.
                                    { key: 'is_explicit',     label: 'Explicit' },
                                    { key: 'is_downloadable', label: 'Downloadable' },
                                  ].map(({ key, label }) => (
                                    <label key={key} className="flex items-center space-x-1.5 text-xs text-white/40 cursor-pointer">
                                      <input type="checkbox" checked={editForm[key] || false}
                                        onChange={(e) => setEditForm({ ...editForm, [key]: e.target.checked })}
                                        className="rounded border-white/20" />
                                      <span>{label}</span>
                                    </label>
                                  ))}
                                </div>

                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                  <div>
                                    <FieldLabel>Cover Artwork</FieldLabel>
                                    <div className="flex items-center gap-3">
                                      {(editCoverFile ? URL.createObjectURL(editCoverFile) : editForm.cover_artwork_url) && (
                                        <img src={coverUrl(editCoverFile ? URL.createObjectURL(editCoverFile) : editForm.cover_artwork_url, 120)}
                                          alt="cover" className="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
                                      )}
                                      <label className="cursor-pointer text-xs px-3 py-1.5 bg-white/[0.06] rounded-lg hover:bg-white/[0.1] text-white/60 transition">
                                        Replace
                                        <input type="file" accept="image/*" className="hidden"
                                          onChange={(e) => setEditCoverFile(e.target.files[0])} />
                                      </label>
                                    </div>
                                  </div>
                                  <div>
                                    <FieldLabel>Audio File</FieldLabel>
                                    <label className="cursor-pointer text-xs px-3 py-1.5 bg-white/[0.06] rounded-lg hover:bg-white/[0.1] text-white/60 transition inline-block">
                                      {editAudioFile ? editAudioFile.name : 'Replace audio…'}
                                      <input type="file" accept=".wav,.mp3,.flac,.m4a,.ogg,.aac" className="hidden"
                                        onChange={(e) => setEditAudioFile(e.target.files[0])} />
                                    </label>
                                  </div>
                                </div>

                                {/* Feelz Run: this song as a level in the game. Folded until opened. */}
                                <FeelzRunLevelSection track={track} />

                                <div className="flex space-x-2 pt-1">
                                  <button type="button" onClick={async () => {
                                    await saveEdit(track.id);
                                    await reloadAlbumTracks(album.id);
                                    setEditingId(null);
                                  }} disabled={isWorking}
                                    className="px-5 py-2.5 bg-white text-black rounded-lg text-sm font-semibold flex items-center space-x-1.5 disabled:opacity-50 transition">
                                    {isWorking ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                                    <span>{converting ? `Converting… ${convProgress}%` : 'Save Track'}</span>
                                  </button>
                                  <button type="button" onClick={() => setEditingId(null)}
                                    className="px-4 py-2.5 bg-white/[0.06] text-white/60 rounded-lg text-sm transition hover:bg-white/[0.1]">
                                    Cancel
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          )}
                          </DragList>
                          </>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>

          ) : (
            /* ── Tracks sub-tab ── */
            <div className="space-y-4">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-white/30" />
                <input type="text" value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Search by title or genre…"
                  className="w-full pl-10 pr-4 py-2.5 bg-white/[0.06] rounded-lg text-sm text-white placeholder-white/30 outline-none" />
              </div>

              {loading ? (
                <div className="flex justify-center py-12"><Loader className="w-6 h-6 animate-spin text-white/30" /></div>
              ) : filteredTracks.length === 0 ? (
                <div className="text-center py-12">
                  <Music className="w-10 h-10 mx-auto text-white/10 mb-3" />
                  <p className="text-white/30 text-sm">No tracks found</p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredTracks.map(track => (
                    <div key={track.id} className="bg-white/[0.03] rounded-xl border border-white/[0.06] overflow-hidden">
                      {editingId !== track.id ? (
                        // TITLES WERE RENDERING AS "T..".
                        // This was one flex row: a 48px cover, the title block,
                        // and a right hand group holding Submit for Retail, Put
                        // on Instagram, edit and delete, all whitespace-nowrap
                        // and flex-shrink-0. That group is about 260px that
                        // cannot shrink, so on a 360px phone the title had
                        // almost nothing left and every row read "T.." over
                        // "R..". The buttons now sit on their own line
                        // underneath on a phone and go back to the right hand
                        // side from `sm` up.
                        <div className="flex flex-col sm:flex-row sm:items-center gap-3 p-3">
                          <div className="flex items-center space-x-3 min-w-0">
                          {track.cover_artwork_url
                            ? <img src={coverUrl(track.cover_artwork_url, 120)} alt="" className="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
                            : <div className="w-12 h-12 rounded-lg bg-white/[0.06] flex items-center justify-center flex-shrink-0"><Music className="w-5 h-5 text-white/20" /></div>}
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-medium text-white truncate">{track.title}</p>
                            <p className="text-xs text-white/40 truncate">
                              {track.genre || 'No genre'} · {track.albums?.title || 'Single'}
                            </p>
                            <div className="flex items-center flex-wrap gap-1.5 mt-1">
                              {track.is_published
                                ? <span className="text-[10px] px-1.5 py-0.5 bg-green-500/10 text-green-400 rounded">Live</span>
                                : <span className="text-[10px] px-1.5 py-0.5 bg-white/[0.06] text-white/30 rounded">Draft</span>}
                              {track.featured   && <span className="text-[10px] px-1.5 py-0.5 bg-yellow-500/10 text-yellow-400 rounded">Featured</span>}
                              {track.is_explicit && <span className="text-[10px] px-1.5 py-0.5 bg-white/[0.06] text-white/30 rounded">E</span>}
                              {track.youtube_url && <span className="text-[10px] px-1.5 py-0.5 bg-red-500/10 text-red-400 rounded flex items-center space-x-0.5"><Youtube className="w-2.5 h-2.5" /><span>Video</span></span>}
                              <span className="text-[10px] text-white/20">{track.stream_count || 0} streams</span>
                            </div>
                          </div>
                          </div>
                          <div className="flex sm:flex-col sm:items-end space-y-0 sm:space-y-1 flex-shrink-0 sm:ml-auto">
                            <div className="flex items-center gap-1 flex-wrap">
                              {track.is_published && (
                                retailPitchedIds.includes(track.id) ? (
                                  <span className="text-[10px] px-2 py-1.5 bg-white/[0.04] text-white/30 rounded-lg">Pitched</span>
                                ) : (
                                  <button type="button" onClick={() => submitToRetail(track)}
                                    className="text-[10px] px-2 py-1.5 bg-purple-500/10 text-purple-300 rounded-lg hover:bg-purple-500/20 transition whitespace-nowrap">
                                    Submit for Retail
                                  </button>
                                )
                              )}
                              {track.is_published && !track.is_beat && (
                                INSTAGRAM_LABEL[instagramStatus[track.id]] ? (
                                  <span className="text-[10px] px-2 py-1.5 bg-white/[0.04] text-white/30 rounded-lg whitespace-nowrap">
                                    {INSTAGRAM_LABEL[instagramStatus[track.id]]}
                                  </span>
                                ) : (
                                  <button type="button" onClick={() => setInstagramTrack(track)}
                                    className="text-[10px] px-2 py-1.5 bg-pink-500/10 text-pink-300 rounded-lg hover:bg-pink-500/20 transition whitespace-nowrap">
                                    {instagramStatus[track.id] === 'rejected' ? 'Instagram: resend' : 'Put on Instagram'}
                                  </button>
                                )
                              )}
                              <button type="button" onClick={() => startEdit(track)}
                                aria-label={`Edit ${track.title}`} title={`Edit ${track.title}`}
                                className="p-2 bg-white/[0.04] rounded-lg hover:bg-white/[0.08] transition">
                                <Edit className="w-4 h-4 text-white/40" />
                              </button>
                              <button type="button" onClick={() => deleteTrack(track.id, track.title)}
                                aria-label={`Delete ${track.title}`} title={`Delete ${track.title}`}
                                className="p-2 bg-red-500/[0.06] rounded-lg hover:bg-red-500/[0.12] transition">
                                <Trash2 className="w-4 h-4 text-red-400/60" />
                              </button>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="p-4 space-y-4">
                          <div className="flex items-center justify-between">
                            <p className="text-sm font-semibold text-white">Editing: {track.title}</p>
                            <button type="button" onClick={() => setEditingId(null)}
                              className="p-1.5 rounded-lg hover:bg-white/[0.06] transition">
                              <X className="w-4 h-4 text-white/30" />
                            </button>
                          </div>

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                            <div>
                              <FieldLabel>Title</FieldLabel>
                              <FInput type="text" value={editForm.title}
                                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                                onBlur={(e) => setEditForm(prev => ({ ...prev, title: normaliseTitleCase(cleanTrackTitle(e.target.value, artist?.artist_name)) }))} />
                            </div>
                            <div>
                              <FieldLabel>Album</FieldLabel>
                              <FSelect value={editForm.album_id}
                                onChange={(e) => setEditForm({ ...editForm, album_id: e.target.value })}>
                                <option value="">No Album (Single)</option>
                                {albums.map(a => <option key={a.id} value={a.id}>{a.title}</option>)}
                              </FSelect>
                            </div>
                            <div>
                              <FieldLabel>Genre</FieldLabel>
                              <FSelect value={editForm.genre}
                                onChange={(e) => setEditForm({ ...editForm, genre: e.target.value })}>
                                <option value="">None</option>
                                {GENRES.map(g => <option key={g} value={g}>{g}</option>)}
                              </FSelect>
                            </div>
                            <div>
                              <FieldLabel>Mood</FieldLabel>
                              <FSelect value={editForm.mood}
                                onChange={(e) => setEditForm({ ...editForm, mood: e.target.value })}>
                                <option value="">None</option>
                                {MOODS.map(m => <option key={m} value={m}>{m}</option>)}
                              </FSelect>
                            </div>
                            <div>
                              <FieldLabel>Track Number</FieldLabel>
                              <FInput type="number" min="1" value={editForm.track_number}
                                onChange={(e) => setEditForm({ ...editForm, track_number: e.target.value })} />
                            </div>
                            <div>
                              <FieldLabel>
                                Download Price (USD)
                                {!isPremium && downloadSalesLimit > 0 && (
                                  <span className="ml-2 text-[10px] text-white/30 font-normal">
                                    {downloadSalesRemaining > 0
                                      ? `${downloadSalesRemaining}/${downloadSalesLimit} left`
                                      : 'Limit reached'}
                                  </span>
                                )}
                              </FieldLabel>
                              {canAddDownloadSale || parseFloat(editForm.download_price) > 0 ? (
                                <FInput type="number" min="0" step="0.01" value={editForm.download_price}
                                  onChange={(e) => setEditForm({ ...editForm, download_price: e.target.value })} />
                              ) : (
                                <div className="px-3 py-2.5 bg-white/[0.03] rounded-lg border border-white/[0.06] text-xs text-white/30">
                                  Monthly limit reached, upgrade to Premium for unlimited
                                </div>
                              )}
                            </div>
                            {parseFloat(editForm.download_price) > 0 && (
                              <div className="md:col-span-2 space-y-2">
                                <div className="flex items-center space-x-3">
                                  <Toggle value={editForm.pay_what_you_want}
                                    onChange={() => setEditForm({ ...editForm, pay_what_you_want: !editForm.pay_what_you_want })} />
                                  <span className="text-xs text-white/50">Pay What You Want</span>
                                </div>
                                {editForm.pay_what_you_want && (
                                  <div>
                                    <FieldLabel>Minimum Price</FieldLabel>
                                    <FInput type="number" min="0" step="0.01" value={editForm.minimum_price || '0'}
                                      onChange={(e) => setEditForm({ ...editForm, minimum_price: e.target.value })} />
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div>
                            <LyricsEditor
                              lyrics={editForm.lyrics}
                              onChange={val => setEditForm({ ...editForm, lyrics: val })}
                              audioFile={editAudioFile}
                              audioUrl={editForm.file_url || null}
                              trackId={track.id}
                            />
                          </div>

                          <TierGate feature="video_backdrop" inline>
                            <YoutubeField
                              value={editForm.youtube_url}
                              onChange={(val) => setEditForm({ ...editForm, youtube_url: val })}
                            />
                          </TierGate>

                          <div className="flex flex-wrap gap-3">
                            {[
                              { key: 'is_published',    label: 'Published' },
                              // Featured and Premium removed: editorial, admin only.
                              { key: 'is_explicit',     label: 'Explicit' },
                              { key: 'is_downloadable', label: 'Downloadable' },
                              { key: 'has_versions',    label: 'Has Versions' },
                              { key: 'is_preorder',     label: 'Pre-order', premiumOnly: true },
                            ].map(({ key, label, premiumOnly, disabled }) => (
                              <label key={key} className={`flex items-center space-x-1.5 text-xs cursor-pointer ${(premiumOnly && !isPremium) || disabled ? 'text-white/20 cursor-not-allowed' : 'text-white/40'}`}>
                                <input type="checkbox" checked={editForm[key] || false}
                                  disabled={(premiumOnly && !isPremium) || disabled}
                                  onChange={(e) => { if ((premiumOnly && !isPremium) || disabled) return; setEditForm({ ...editForm, [key]: e.target.checked }); }}
                                  className="rounded disabled:opacity-30 border-white/20" />
                                <span>{label}</span>
                              </label>
                            ))}
                          </div>

                          {editForm.is_preorder && (
                            <div>
                              <FieldLabel>Release Date</FieldLabel>
                              <FInput type="datetime-local"
                                value={editForm.release_date ? editForm.release_date.substring(0, 16) : ''}
                                onChange={(e) => setEditForm({ ...editForm, release_date: e.target.value })} />
                            </div>
                          )}

                          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                              <FieldLabel>Cover Artwork</FieldLabel>
                              <div className="flex items-center gap-3">
                                {(editCoverFile ? URL.createObjectURL(editCoverFile) : editForm.cover_artwork_url) && (
                                  <img
                                    src={coverUrl(editCoverFile ? URL.createObjectURL(editCoverFile) : editForm.cover_artwork_url, 120)}
                                    alt="cover" className="w-12 h-12 rounded-lg object-cover flex-shrink-0" />
                                )}
                                <label className="cursor-pointer text-xs px-3 py-1.5 bg-white/[0.06] rounded-lg hover:bg-white/[0.1] text-white/60 transition">
                                  Replace
                                  <input type="file" accept="image/*" className="hidden"
                                    onChange={(e) => setEditCoverFile(e.target.files[0])} />
                                </label>
                              </div>
                            </div>
                            <div>
                              <FieldLabel>Audio File</FieldLabel>
                              <label className="cursor-pointer text-xs px-3 py-1.5 bg-white/[0.06] rounded-lg hover:bg-white/[0.1] text-white/60 transition inline-block">
                                {editAudioFile ? editAudioFile.name : 'Replace audio…'}
                                <input type="file" accept=".wav,.mp3,.flac,.m4a,.ogg,.aac" className="hidden"
                                  onChange={(e) => setEditAudioFile(e.target.files[0])} />
                              </label>
                              {editAudioFile?.name?.toLowerCase().endsWith('.wav') && (
                                <p className="text-xs text-purple-400/70 mt-1 flex items-center space-x-1">
                                  <Zap className="w-3 h-3" /><span>Will convert to MP3 at 320kbps</span>
                                </p>
                              )}
                            </div>
                          </div>

                          <div>
                            <FieldLabel>Collaborators</FieldLabel>
                            <CollaboratorSearch collaborators={editCollaborators}
                              setCollaborators={setEditCollaborators} currentArtistId={artist.id} />
                          </div>

                          {/* Feelz Run: this song as a level in the game. Folded until opened. */}
                          <FeelzRunLevelSection track={track} />

                          <div className="flex space-x-2 pt-1">
                            <button type="button" onClick={() => saveEdit(track.id)} disabled={isWorking}
                              className="px-5 py-2.5 bg-white text-black rounded-lg text-sm font-semibold flex items-center space-x-1.5 disabled:opacity-50 transition">
                              {isWorking ? <Loader className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                              <span>{converting ? `Converting… ${convProgress}%` : 'Save Changes'}</span>
                            </button>
                            <button type="button" onClick={() => setEditingId(null)}
                              className="px-4 py-2.5 bg-white/[0.06] text-white/60 rounded-lg text-sm transition hover:bg-white/[0.1]">
                              Cancel
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {instagramTrack && (
        <InstagramRequestSheet
          track={instagramTrack}
          onClose={() => setInstagramTrack(null)}
          onSent={() => {
            setInstagramStatus(prev => ({ ...prev, [instagramTrack.id]: 'submitted' }));
            setInstagramTrack(null);
            showMessage('success', 'Sent for review. We will let you know once it is on Instagram.');
          }}
        />
      )}

      {retailGateTrack && (
        <RetailSubmitGate
          track={retailGateTrack}
          onClose={() => setRetailGateTrack(null)}
          onSubmitted={() => {
            setRetailPitchedIds(prev => [...prev, retailGateTrack.id]);
            setRetailGateTrack(null);
            showMessage('success', 'Submitted. You\'ll see the decision once it\'s reviewed.');
          }}
        />
      )}
    </div>
  );
}