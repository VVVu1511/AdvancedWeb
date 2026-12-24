// Adds the pages that asked for a place in the menu (GET /nav.json, from each
// page's <meta name="atp-nav" content="30:My places">) after the links the
// page already has. Without it the page still works with its own links.
const nav = document.querySelector('.site-nav');

if (nav) {
  try {
    const { pages } = await (await fetch('/nav.json')).json();
    const present = new Set([...nav.querySelectorAll('a')].map((link) => link.getAttribute('href')));
    for (const { href, label } of pages) {
      if (present.has(href)) continue;
      const link = document.createElement('a');
      link.href = href;
      link.textContent = label;
      if (location.pathname === href) link.setAttribute('aria-current', 'page');
      nav.append(link);
    }
  } catch { /* the page's own links stay */ }
}
