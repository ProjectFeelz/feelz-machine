// src/components/WrappedRail.js
//
// Everyone's Wrapped for the year, as a row of story bubbles on Home. Your
// own comes first. Tapping one plays it, then carries on to the next person's,
// the way stories do. Shown from December until the end of February.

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

export default function WrappedRail({ userId }) {
  const navigate = useNavigate();
  const [items, setItems] = useState([]);
  const year = wrappedYear();

  useEffect(() => {
    if (!year) return;
    let off = false;
    supabase.rpc('wrapped_feed', { p_year: year, p_limit: 30 }).then(({ data }) => { if (!off && Array.isArray(data)) setItems(data); }, () => {});
    return () => { off = true; };
  }, [year, userId]);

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
