/**
 * AdminGrowth.js
 * Merges: AdminBroadcast + AdminAffiliates + the payout blast
 * Route: /admin/growth
 */
import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import AdminBroadcast from './AdminBroadcast';
import AdminAffiliates from './AdminAffiliates';
import PayoutBlastPanel from '../components/admin/PayoutBlastPanel';
import { useAuth } from '../contexts/AuthContext';
import { ArrowLeft, TrendingUp } from 'lucide-react';

function Tab({ active, onClick, children }) {
  return (
    <button onClick={onClick}
      className={`px-4 py-2 text-xs font-semibold rounded-lg transition whitespace-nowrap ${
        active ? 'bg-white text-black' : 'text-white/40 hover:text-white/60'
      }`}>
      {children}
    </button>
  );
}

export default function AdminGrowth() {
  const navigate = useNavigate();
  const { isAdmin } = useAuth();
  // Honour ?tab= the way AdminContent already does, so the admin nav can link
  // straight to Affiliates instead of landing on Broadcasts and making you
  // click again.
  //
  // The value is checked against the tabs that exist rather than trusted.
  // It arrives from the URL, anybody can type anything into it, and an
  // unrecognised value would otherwise set `tab` to a string no panel matches
  // and render a page with nothing on it.
  const [searchParams] = useSearchParams();
  const TABS = ['broadcast', 'affiliates', 'payouts'];
  const asked = searchParams.get('tab');
  const initialTab = TABS.includes(asked) ? asked : 'broadcast';

  const [tab, setTab] = useState(initialTab);
  // Track which tabs have been mounted (lazy mount — avoids all useEffects firing at once)
  const [mounted, setMounted] = useState({ [initialTab]: true });

  const switchTab = (t) => {
    setTab(t);
    setMounted(prev => ({ ...prev, [t]: true }));
  };

  useEffect(() => { if (!isAdmin) navigate('/hub'); }, [isAdmin, navigate]);
  if (!isAdmin) return null;

  return (
    <div className="min-h-screen pb-24">
      <div className="sticky top-0 z-20 bg-black/95 backdrop-blur-xl px-4 pt-14 md:pt-4 pb-3 border-b border-white/[0.04]">
        <div className="flex items-center space-x-3 mb-3">
          <button onClick={() => navigate('/admin')} className="w-8 h-8 flex items-center justify-center rounded-full bg-white/[0.06]">
            <ArrowLeft className="w-4 h-4 text-white" />
          </button>
          <TrendingUp className="w-5 h-5 text-green-400" />
          <h1 className="text-base font-bold text-white">Growth</h1>
        </div>
        <div className="flex space-x-1 p-1 bg-white/[0.03] rounded-xl border border-white/[0.06]">
          <Tab active={tab === 'broadcast'}  onClick={() => switchTab('broadcast')}>Broadcasts</Tab>
          <Tab active={tab === 'affiliates'} onClick={() => switchTab('affiliates')}>Affiliates</Tab>
          <Tab active={tab === 'payouts'}    onClick={() => switchTab('payouts')}>Payouts</Tab>
        </div>
      </div>

      <div className={tab === 'broadcast'  ? '' : 'hidden'}>{mounted.broadcast  && <AdminBroadcast  embedded />}</div>
      <div className={tab === 'affiliates' ? '' : 'hidden'}>{mounted.affiliates && <AdminAffiliates embedded />}</div>
      {/* Lazy like the other two, so opening Growth does not mount it. */}
      <div className={tab === 'payouts'    ? '' : 'hidden'}>{mounted.payouts    && <PayoutBlastPanel />}</div>
    </div>
  );
}