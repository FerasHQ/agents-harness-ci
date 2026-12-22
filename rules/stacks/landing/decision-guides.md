# Landing pages: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **The engine:** Astro, static, for a content or marketing site; Next.js when the landing belongs
  to an app; never a page that search engines or link previews must read rendered only in the
  browser.
- **Where leads go:** the project's backend when it has one (a table under its access rules);
  for a static site without one, a spreadsheet through a script endpoint (it answers 200 even on
  failure, so success is read from the body; it is reached with a simple `text/plain` POST; it has
  quotas), or a form service.
