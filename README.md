## Feelz Machine
Independent music streaming and artist distribution platform. Upload, stream, and sell your music directly to fans — no middleman.
Live at feelzmachine.com

## Read this before you open the project

**An unsaved editor tab can undo work that is already live.**

This has happened. On 17 December a file written to disk was replaced,
seconds later, by a version from six days earlier. It took three fixes with
it that were already deployed and working. Nobody typed anything. Git was
not involved: the reflog holds nothing but commits.

Here is what happens. An editor holds the file in memory. If that copy has
unsaved changes it is kept when the editor closes and restored when it
opens, so a tab can sit unsaved for days. When the file is then changed by
anything outside the editor, the stale copy still believes it is the real
file, and the next save writes it back over the top. Nothing warns you, and
the change looks like it simply never happened.

VS Code calls this Hot Exit. Its forks behave the same way, and so do
several other editors.

Three things keep you safe:

1. Save as you type, so no copy is ever stale. In VS Code and anything
   built on it, that is `files.autoSave` set to `afterDelay` with
   `files.autoSaveDelay` at 1000. Put it in `.vscode/settings.json` at the
   root of this repo and it applies to everyone who opens the project.
2. Turn Hot Exit off in your own settings, which is the part a repo cannot
   set for you:

   ```
   "files.hotExit": "off"
   ```

   Unsaved work is then dropped when the editor closes instead of being
   kept and brought back later.
3. Close your tabs before you run git.

If a change goes missing, check the file size on disk before you redo the
work. A file that got smaller is the clue.

## Features
## For Artists

Upload and publish tracks and albums
Artist profile pages with custom themes (colours, fonts, background)
Thought of the Day — 24-hour ephemeral posts on your profile
Collaboration credits and automatic revenue splits via PayPal
Pay What You Want and fixed-price track downloads
Pre-order support with release date scheduling
Analytics dashboard — streams, downloads, likes, followers
Community posts and feed
Chat rooms (Pro/Premium)
Lyrics publishing (Pro/Premium)
Track versioning

## For Listeners

Stream music from independent artists
Follow artists and get notified of new releases
Like, save, and add tracks to playlists
Download purchased tracks
Community feed and chat rooms
Library — liked songs, downloads, playlists, following

## Platform

Google OAuth and email/password authentication
PayPal payment processing for purchases and artist payouts
Artist tier system — Free, Pro, Premium
Admin panel — moderation, analytics, boost manager, broadcast
Stream fraud detection
PWA — installable on Android and iOS
Real-time notifications and chat via Supabase


## Tech Stack

Frontend — React 18, Tailwind CSS, React Router v6
Backend — Supabase (PostgreSQL, Storage, Realtime, Auth)
Payments — PayPal REST API via Netlify Functions
Hosting — Netlify (frontend + serverless functions)
Email — Resend
Auth — Supabase Auth, Google OAuth, Apple Sign In (iOS)

## Project Structure
src/
  components/       Shared UI components
  contexts/         Auth, Player, Tier, Notifications contexts
  hooks/            Custom hooks
  pages/            Page components (Home, Browse, Feed, Hub, Profile, etc.)
  utils/            Helper functions
  netlify/
  functions/        Serverless functions (PayPal, delete-account, etc.)
  public/
  splash/           iOS PWA splash screens
  screenshots/      PWA manifest screenshots

## Contact
legal@projectfeelz.com
projectfeelz.com

