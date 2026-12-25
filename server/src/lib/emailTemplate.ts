// The look of every email: plain tables and inline styles, because mail apps ignore almost everything else.
export interface EmailContent { heading: string; body: string; button?: { label: string; url: string } | null; note?: string }

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const FONT = "font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

export function renderEmail(c: EmailContent, site: { name: string; url: string; support?: string }) {
  const paragraphs = c.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const text = [c.heading, ...paragraphs, c.button && `${c.button.label}: ${c.button.url}`, c.note, `${site.name}\n${site.url}`].filter(Boolean).join('\n\n');
  const button = c.button ? `
          <table role="presentation" cellpadding="0" cellspacing="0" style="margin:28px 0"><tr><td bgcolor="#c93c2b" style="border-radius:10px"><a href="${esc(c.button.url)}" style="display:inline-block;padding:14px 30px;${FONT};font-size:17px;font-weight:700;color:#ffffff;text-decoration:none">${esc(c.button.label)}</a></td></tr></table>
          <p style="margin:0 0 6px;font-size:14px;color:#5b6876">If the button does not work, copy this address into your browser:</p>
          <p style="margin:0;font-size:14px;line-height:1.5;word-break:break-all"><a href="${esc(c.button.url)}" style="color:#22638c">${esc(c.button.url)}</a></p>` : '';
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(c.heading)}</title></head>
<body style="margin:0;padding:0;background:#eef3f7">
  <div style="display:none;max-height:0;overflow:hidden">${esc(paragraphs[0] ?? '')}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#eef3f7"><tr><td align="center" style="padding:32px 14px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;${FONT};color:#1c2836">
      <tr><td bgcolor="#24364a" style="padding:22px 32px;border-radius:16px 16px 0 0">
        <table role="presentation" cellpadding="0" cellspacing="0"><tr>
          <td width="36" height="36" align="center" bgcolor="#c93c2b" style="border-radius:9px;${FONT};font-size:21px;font-weight:800;color:#ffffff">${esc(site.name.slice(0, 1).toUpperCase())}</td>
          <td style="padding-left:12px;${FONT};font-size:22px;font-weight:700;color:#ffffff">${esc(site.name)}</td>
        </tr></table>
      </td></tr>
      <tr><td bgcolor="#ffffff" style="padding:34px 32px;border-radius:0 0 16px 16px">
          <h1 style="margin:0 0 16px;font-size:26px;line-height:1.25;color:#24364a">${esc(c.heading)}</h1>
          ${paragraphs.map((p) => `<p style="margin:0 0 14px;font-size:16px;line-height:1.6">${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n          ')}${button}
          ${c.note ? `<p style="margin:26px 0 0;padding-top:18px;border-top:1px solid #e2e8ee;font-size:14px;line-height:1.6;color:#5b6876">${esc(c.note)}</p>` : ''}
      </td></tr>
      <tr><td align="center" style="padding:20px 32px;font-size:13px;line-height:1.6;color:#5b6876">Sent by <a href="${esc(site.url)}" style="color:#5b6876">${esc(site.name)}</a>${site.support ? `<br>Need help? <a href="mailto:${esc(site.support)}" style="color:#5b6876">${esc(site.support)}</a>` : ''}</td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { text, html };
}
