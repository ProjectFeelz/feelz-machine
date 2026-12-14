import React from 'react';
import { Helmet } from 'react-helmet-async';

import useGoBack from '../hooks/useGoBack';
import { ArrowLeft } from 'lucide-react';

const COMPANY      = 'Feelz Machine';
const CONTACT      = 'legal@projectfeelz.com';
const LAST_UPDATED = 'December 2026';
const BASE_URL     = 'https://www.feelzmachine.com';

function Section({ title, children }) {
  return (
    <section className="mb-8">
      <h2 className="text-base font-bold text-white mb-3 pb-2 border-b border-white/[0.06]">{title}</h2>
      <div className="space-y-3 text-sm text-white/55 leading-relaxed">{children}</div>
    </section>
  );
}

export default function SchoolSessionsTermsPage() {
  // Back that works on a cold deep link. navigate(-1) does nothing when
  // this page IS the first history entry, which is every shared link and
  // every tapped push notification. See src/hooks/useGoBack.js.
  const goBack = useGoBack('/hub');
  const pageUrl = `${BASE_URL}/sessions/terms`;

  return (
    <div className="min-h-screen bg-black text-white">
      <Helmet>
        <title>Sessions, Terms and Conditions · Feelz Machine</title>
        <meta name="description" content="Official terms and conditions for the Feelz Machine Sessions cover competition." />
        <link rel="canonical" href={pageUrl} />
        <meta property="og:title" content="Sessions, Terms and Conditions" />
        <meta property="og:url" content={pageUrl} />
      </Helmet>

      <div className="sticky top-0 z-10 bg-black/95 backdrop-blur-xl border-b border-white/[0.05] px-4 py-4 flex items-center space-x-3">
        <button onClick={() => goBack()} className="p-1.5 hover:bg-white/[0.06] rounded-lg transition">
          <ArrowLeft className="w-5 h-5 text-white/40" />
        </button>
        <h1 className="text-base font-bold text-white">Sessions, Terms and Conditions</h1>
      </div>

      <div className="max-w-2xl mx-auto px-5 pt-8 pb-24">
        <p className="text-xs text-white/30 mb-8">Last updated: {LAST_UPDATED}</p>

        <Section title="1. What This Is">
          <p>Sessions is a cover competition run by {COMPANY} in South Africa. Entrants pick a song from a shortlist and submit their own vocal cover performance, solo or as a group, through the {COMPANY} platform.</p>
          <p>Entering Sessions means you agree to these Terms, in addition to the standard {COMPANY} Terms of Use.</p>
        </Section>

        <Section title="2. Who Can Enter">
          <p>Open to anyone in South Africa, subject to any regional restriction active for the current season. You do not have to be a student, and you do not have to name a school. Entrants at a school may say which one they are representing; it is optional and it does not affect the prize or the VIP card. {COMPANY} may verify eligibility and remove entries that don't meet these requirements at any time.</p>
          <p>Entrants under 18 must have a parent or guardian's consent, provided directly at the point of entry. Entries from minors without recorded guardian consent will not be considered.</p>
        </Section>

        <Section title="3. How to Enter">
          <p>Choose a song from the current season's shortlist and record your own vocal performance over it. You may enter solo or as a group. Only entries submitted through the {COMPANY} upload flow, with the Sessions toggle enabled, are counted.</p>
          <p>One entry per person per season. Group entries must list every member at the time of submission, and members can't be added after entries close.</p>
        </Section>

        <Section title="4. Judging & Voting">
          <p>Sessions is decided in three stages.</p>
          <p><strong>People's Choice.</strong> Anyone with a {COMPANY} account can vote while voting is open. The 20 entries with the most votes when voting closes go through to the live final.</p>
          <p><strong>The top 10, live.</strong> In the first round of the live final, the judging panel and the live audience vote together, and each counts for half. An act's score is 50 times its share of the judges' votes plus 50 times its share of the audience's votes. The 10 acts with the highest scores become the finalists. Ties go to the act placed higher on People's Choice.</p>
          <p><strong>The winner and runners-up.</strong> In the final round, the judging panel alone chooses the winner, the runner-up and the second runner-up. The audience can still vote in the final round to name a crowd favourite, but those votes do not decide any prize. The judges' decision is final.</p>
          <p>Each account gets its votes once; using more than one account to vote, or any other attempt to manipulate a vote, can lead to the votes being removed and the entry disqualified.</p>
        </Section>

        <Section title="5. Prizes">
          <p>The winner receives R10,000 in total: R5,000 in cash and R5,000 in studio equipment. A group entry splits the prize evenly between the members listed at submission. {COMPANY} selects the equipment and may substitute items of equivalent value where something is unavailable. {COMPANY} may adjust the prize amount or structure for future seasons; the current season's terms are those in effect when you enter.</p>
          {/* THE RECORDING PRIZE AND ITS SPLIT, STATED BEFORE ANYONE ENTERS.
              Epsilon's 15% is for the season instrumental, not for playing on
              the winner's record, and a share like that is only fair if it is
              on the table before somebody submits. Revealed after a win, it is
              the one thing they would tell people about. */}
          <p>The winner also receives one song recorded professionally in Steve C-SA's studio, at no cost to them. The winner picks the song. Steve C-SA features on the hook and produces the recording, and it is released on {COMPANY}.</p>
          <p>That recording is released as a collaboration, and the split is set now, before anyone enters, so nothing is sprung on the winner later: <strong className="text-white/70">65% to the winner</strong>, <strong className="text-white/70">20% to Steve C-SA</strong> for the feature, the production and the studio, and <strong className="text-white/70">15% to Epsilon</strong>, who made the Season 1 instrumental that Sessions is built on. The split covers money the recording earns and runs for three years from release, after which the full 100% returns to the winner. The winner keeps all of the songwriting, and {COMPANY} waives its usual platform fee on that recording. The winner signs a short agreement setting all of this out before the session.</p>
          <p>The VIP card, a seat in a judging round, is a separate prize open to anyone with a {COMPANY} account, awarded on how many people they bring to the platform. You do not have to enter a cover to earn one. The number of cards available each season and the thresholds are shown on the Sessions page and may change between seasons.</p>
          <p>The winner and the runner-up each receive 6 months of {COMPANY} Premium, and the second runner-up receives 3 months of {COMPANY} Premium.</p>
          <p>The winner is asked to upload their own songs to {COMPANY} at feelzmachine.com, so new listeners who find them through Sessions have music to play. The song recorded as part of the prize is released on {COMPANY} as a {COMPANY} upload.</p>
          <p><strong>When prizes arrive.</strong> The winner is announced live on the day of the final, but prizes are not handed over on the day. The cash prize and the studio equipment are delivered 3 to 5 days after the final: the equipment is delivered in person, and the cash is paid by bank transfer, which can take a little longer to clear depending on the bank. Premium for the winner and the runners-up is switched on within the same period.</p>
          <p>Prizes are paid at {COMPANY}'s reasonable discretion regarding timing and method, and may require the winner (or a guardian, for minors) to provide payment details and identity confirmation before payout. Prizes have no cash-equivalent alternative unless {COMPANY} offers one.</p>
        </Section>

        <Section title="6. Your Entry & Ownership">
          <p>You keep ownership of your own performance. By entering, you grant {COMPANY} a non-exclusive, royalty-free license to host, display, and promote your entry on the {COMPANY} platform and its associated social channels, for as long as reasonably needed to run and promote the competition.</p>
          <p>You're responsible for making sure your entry doesn't infringe anyone else's rights. Entries are covers submitted specifically for this non-commercial competition context, which does not transfer any rights in the original song itself, which remain with its rightful owners.</p>
        </Section>

        <Section title="7. Conduct & Disqualification">
          <p>{COMPANY} may disqualify any entry, at any stage, for: providing false information (including about age, school, or identity), plagiarism or misrepresenting someone else's performance as your own, offensive or harmful content, or any attempt to manipulate voting.</p>
        </Section>

        <Section title="8. Changes to the Competition">
          <p>{COMPANY} may change the shortlist, timeline, prize details, or any other aspect of Sessions before entries close, and may cancel or postpone a season if necessary. Where reasonably possible, we'll communicate material changes on the Sessions page.</p>
        </Section>

        <Section title="9. Disclaimers & Limitation of Liability">
          <p>Sessions is provided "as is." {COMPANY} doesn't guarantee the competition will run on any particular schedule, or that any given entry will be reviewed, featured, or responded to individually.</p>
          <p>To the maximum extent permitted by applicable law, {COMPANY} isn't liable for indirect, incidental, or consequential damages arising from your participation in Sessions.</p>
        </Section>

        <Section title="10. Governing Law">
          <p>These Terms are governed by the laws of South Africa. Disputes will be resolved through good faith negotiation where possible. Nothing in these Terms affects your statutory rights under applicable consumer protection legislation.</p>
        </Section>

        <Section title="11. Contact">
          <p>Questions about Sessions or these Terms can be sent to <strong className="text-white/70">{CONTACT}</strong>.</p>
        </Section>
      </div>
    </div>
  );
}