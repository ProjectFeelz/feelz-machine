// src/components/WrappedRail.js
//
// Everyone's Wrapped for the year, as a row of story bubbles on Home. Your
// own comes first. Tapping one plays it, then carries on to the next person's,
// the way stories do. Shown from December until the end of February.
//
// WrappedPill is the "Your 2026" button for screens without the rail: the phone
// top bar (every page) and the For You feed on desktop. It only shows for
// people who have a Wrapped, in the same season.

import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { supabase } from '../supabaseClient';

function wrappedYear(now = new Date()) {
  const m = now.getMonth();
  if (m === 11) return now.getFullYear();
  if (m <= 1) return now.getFullYear() - 1;
  return null;
}

// One fetch per signed-in person, shared by the rail and the pill
const feedCache = { key: null, promise: null };
function loadFeed(year, userId) {
  const key = year + ':' + (userId || 'anon');
  if (feedCache.key !== key) {
    feedCache.key = key;
    feedCache.promise = supabase.rpc('wrapped_feed', { p_year: year, p_limit: 30 })
      .then(({ data }) => (Array.isArray(data) ? data : []), () => []);
  }
  return feedCache.promise;
}

function useWrappedFeed(userId) {
  const [items, setItems] = useState([]);
  const year = wrappedYear();
  useEffect(() => {
    if (!year) return;
    let off = false;
    loadFeed(year, userId).then(d => { if (!off) setItems(d); });
    return () => { off = true; };
  }, [year, userId]);
  return { items, year };
}

export function WrappedPill({ userId, className = '' }) {
  const navigate = useNavigate();
  const { items, year } = useWrappedFeed(userId);
  const mine = items.find(x => x.mine);
  if (!year || !userId || !mine) return null;
  const queue = items.map(x => x.code);
  return (
    <button onClick={() => navigate('/wrapped/' + mine.code, { state: { queue } })}
      aria-label={'Your ' + year + ' Wrapped'}
      className={`pointer-events-auto flex items-center gap-2 pl-1 pr-3 h-9 rounded-full bg-black/55 border border-white/10 active:scale-95 transition ${className}`}
      style={{ backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)' }}>
      <span className="p-[2px] rounded-full bg-gradient-to-tr from-[#8AA82C] via-[#14b8a6] to-[#3b82f6]">
        <span className="block w-7 h-7 rounded-full overflow-hidden bg-[#111] border border-black">
          {mine.avatar
            ? <img src={mine.avatar} alt="" className="w-full h-full object-cover" />
            : <span className="w-full h-full flex items-center justify-center"><Sparkles className="w-3.5 h-3.5 text-[#a3c23a]" /></span>}
        </span>
      </span>
      <span className="text-xs font-bold text-white whitespace-nowrap">Your {year}</span>
    </button>
  );
}

export default function WrappedRail({ userId }) {
  const navigate = useNavigate();
  const { items, year } = useWrappedFeed(userId);

  if (!year || !items.length) return null;
  const queue = items.map(x => x.code);
  const mine = items.find(x => x.mine);

  return (
    <div className="mb-5">
      <div className="flex items-center space-x-2 mb-3 px-6">
        <Sparkles className="w-3.5 h-3.5 text-[#a3c23a]" />
        <span className="section-label">Wrapped {year}</span>
        {!mine && userId && <span className="text-[10px] text-white/30">Listen to more and yours shows here next year</span>}
      </div>
      <div className="flex space-x-4 overflow-x-auto px-6 pb-1 scrollbar-hide" style={{ WebkitOverflowScrolling: 'touch' }}>
        {items.map(x => (
          <button key={x.code} onClick={() => navigate('/wrapped/' + x.code, { state: { queue } })}
            className="flex-shrink-0 w-[72px] flex flex-col items-center gap-1.5 active:scale-95 transition">
            <span className={`p-[3px] rounded-full ${x.mine ? 'bg-gradient-to-tr from-[#8AA82C] via-[#14b8a6] to-[#3b82f6]' : 'bg-gradient-to-tr from-[#8AA82C]/70 to-[#7c3aed]/70'}`}>
              <span className="block w-[62px] h-[62px] rounded-full overflow-hidden bg-[#111] border-2 border-black">
                {x.avatar
                  ? <img src={x.avatar} alt="" className="w-full h-full object-cover" loading="lazy" />
                  : <span className="w-full h-full flex items-center justify-center text-xl font-black text-white/80">{(x.name || '?').slice(0, 1).toUpperCase()}</span>}
              </span>
            </span>
            <span className="text-[11px] text-white/70 truncate w-full text-center">{x.mine ? 'Your ' + year : (x.name || '').split(' ')[0]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
