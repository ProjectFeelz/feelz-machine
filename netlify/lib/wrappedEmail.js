// netlify/lib/wrappedEmail.js
//
// The Feelz Machine Wrapped email: three headline numbers and one button
// that opens the person's Wrapped as a story. A plain table layout, so it
// reads the same in Gmail, Outlook and phone mail apps.

const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n = v => Number(v || 0).toLocaleString('en-ZA');

function tile(label, value) {
  return `<td width="33%" valign="top" style="padding:6px;"><div style="background:#1a2109;border:1px solid #33420f;border-radius:14px;padding:14px 10px;text-align:center;min-height:62px;">
    <div style="font:700 10px Arial,sans-serif;letter-spacing:1.5px;text-transform:uppercase;color:#a3c23a;">${esc(label)}</div>
    <div style="font:800 17px Arial,sans-serif;color:#ffffff;margin-top:6px;line-height:1.25;">${esc(value)}</div></div></td>`;
}

function buildWrappedEmail(r, siteUrl, unsubscribeUrl) {
  const p = r.payload || {}, a = r.artist_payload, year = p.year || (a && a.year) || new Date().getFullYear();
  const first = String(r.name || '').split(' ')[0] || 'there';
  const link = `${siteUrl}/wrapped/${r.code}?utm_source=email&utm_campaign=wrapped${year}`;
  const hide = `${siteUrl}/wrapped/${r.code}?hide=1`;
  const listener = (p.plays || 0) > 0;
  const ta = (p.top_artists || [])[0], tt = (p.top_tracks || [])[0];
  const tiles = listener
    ? tile('Minutes', n(p.minutes)) + tile('Top artist', ta ? ta.name : '-') + tile('Top song', tt ? tt.title : '-')
    : tile('Plays', n(a.plays)) + tile('Listeners', n(a.listeners)) + tile('Countries', n(a.countries));
  const artistLine = listener && a
    ? `<p style="margin:18px 0 0;font:400 15px/1.6 Arial,sans-serif;color:#d4d4d8;">And your music: <b style="color:#fff;">${n(a.plays)} plays</b> from ${n(a.listeners)} listeners${a.countries ? ` in ${n(a.countries)} ${a.countries === 1 ? 'country' : 'countries'}` : ''}.</p>`
    : '';
  const subject = listener ? `${first}, your ${year} on Feelz Machine is here` : `${first}, here is how ${year} sounded for your music`;
  const html = `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#050505;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#050505;"><tr><td align="center" style="padding:24px 12px;">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" border="0" style="width:560px;max-width:100%;background:#0b0d07;border:1px solid #1f2610;border-radius:22px;overflow:hidden;">
<tr><td style="padding:34px 28px 10px;background:radial-gradient(120% 90% at 20% 0%,#3b4d12 0%,#0b0d07 70%);">
  <div style="font:700 11px Arial,sans-serif;letter-spacing:2.5px;text-transform:uppercase;color:#a3c23a;">Feelz Machine Wrapped</div>
  <div style="font:900 56px/1 Arial,sans-serif;color:#ffffff;margin-top:10px;">${year}</div>
  <p style="margin:14px 0 0;font:700 20px/1.35 Arial,sans-serif;color:#ffffff;">${listener ? `${esc(first)}, this is the year you heard.` : `${esc(first)}, this is the year your music was heard.`}</p>
</td></tr>
<tr><td style="padding:16px 22px 0;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${tiles}</tr></table>${artistLine ? `<div style="padding:0 6px;">${artistLine}</div>` : ''}</td></tr>
<tr><td align="center" style="padding:28px 28px 10px;">
  <a href="${link}" style="display:inline-block;background:#8AA82C;color:#0b0b0f;text-decoration:none;font:800 17px Arial,sans-serif;padding:16px 34px;border-radius:999px;">Watch your Wrapped</a>
  <p style="margin:14px 0 0;font:400 13px/1.5 Arial,sans-serif;color:#9ca3af;">It plays like a story, with your top song underneath.</p>
</td></tr>
<tr><td style="padding:22px 28px 30px;">
  <p style="margin:0;font:400 12px/1.6 Arial,sans-serif;color:#71717a;">Your Wrapped also shows in Stories on Feelz Machine, where other listeners can find it. <a href="${hide}" style="color:#a3c23a;">Keep it to yourself</a>.</p>
  <p style="margin:10px 0 0;font:400 12px/1.6 Arial,sans-serif;color:#71717a;"><a href="${unsubscribeUrl}" style="color:#71717a;">Unsubscribe or change what you receive</a></p>
</td></tr>
</table></td></tr></table></body></html>`;
  const text = `Feelz Machine Wrapped ${year}\n\n${listener ? `${n(p.minutes)} minutes. Top artist: ${ta ? ta.name : '-'}. Top song: ${tt ? tt.title : '-'}.` : `${n(a.plays)} plays from ${n(a.listeners)} listeners.`}\n\nWatch your Wrapped: ${link}\n\nKeep it to yourself: ${hide}\nUnsubscribe: ${unsubscribeUrl}`;
  return { subject, html, text, link };
}

module.exports = { buildWrappedEmail };
