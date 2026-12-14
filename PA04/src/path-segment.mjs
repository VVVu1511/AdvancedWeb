// A path segment with a malformed escape (such as "%E0%A4%A") names nothing:
// the route answers 404, not a server error.
export function decodeSegment(segment) {
  try { return decodeURIComponent(segment); } catch { return null; }
}
