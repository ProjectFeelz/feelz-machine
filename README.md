## Feelz Machine
Independent music streaming and artist distribution platform. Upload, stream, and sell your music directly to fans — no middleman.
Live at feelzmachine.com

## Read this before you open the project

**An unsaved editor tab can undo work that is already live.**

This has happened. On 17 December a file written to disk was replaced,
seconds later, by a version from six days earlier. It took three fixes with
it that were already deployed and working. Nobody typed anything. Git was
not involved: the reflog holds nothing but commits.

Here is what happens. VS Code keeps your unsaved tabs when you close it and
puts them back when you open it. A tab can sit there unsaved for days. When
a file is changed by anything outside the editor, that stale tab still
believes it holds the real file, and the next save writes it back over the
top. Nothing warns you, and the change looks like it simply never happened.

Two things keep you safe:

1. `.vscode/settings.json` in this repo sets `"files.autoSave": "afterDelay"`
   with a one second delay, so every file saves a second after you stop
   typing. A tab that is never unsaved has nothing stale to write. It is
   committed on purpose. Please do not turn it off.
2. Turn off Hot Exit in your own settings, which is the part a repo cannot
   set for you:

   ```
   "files.hotExit": "off"
   ```

   Unsaved work is then dropped when you close the editor instead of being
   kept and resurrected later.

If you are about to run git, close your editor tabs first. If a change you
made goes missing, check the file size on disk before you redo the work.
A file that got smaller is the clue.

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

