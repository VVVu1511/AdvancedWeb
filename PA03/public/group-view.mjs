// Pure helpers for the group page (GET/POST /groups, invites, own cap).

const TOKEN = /^[A-Za-z0-9-]{8,64}$/;

// The token sits in the fragment: the browser never sends it to the server,
// so it stays out of request logs, and the pages send no referrer.
export const inviteUrl = (origin, token) => `${origin}/groups.html#join=${encodeURIComponent(token)}`;

export function inviteTokenFrom(hash) {
  const token = new URLSearchParams(String(hash ?? '').replace(/^#/, '')).get('join');
  return token && TOKEN.test(token) ? token : null;
}

// '1.000.000', '1,000,000' or '1000000' → 1000000; anything else → null.
export function parseVnd(text) {
  const trimmed = String(text ?? '').trim();
  if (!/^\d{1,3}([.,\s]\d{3})*$|^\d+$/.test(trimmed)) return null;
  const amount = Number(trimmed.replace(/[.,\s]/g, ''));
  return Number.isSafeInteger(amount) ? amount : null;
}

export function capSummary(group) {
  const caps = group.members.map((member) => member.spendingCapVnd).filter((cap) => Number.isInteger(cap));
  const capsVnd = caps.reduce((sum, cap) => sum + cap, 0);
  return { members: group.members.length, capsSet: caps.length, capsVnd, overTotal: capsVnd > group.totalCapVnd };
}
