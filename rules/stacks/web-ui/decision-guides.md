# Web UI: decision guides

> The principle is fixed; the method is chosen per project. The prepare step asks, and the
> project's choice is written into its own rules.

- **Themes:** one theme for a product with one look (a game, a brand site); light, dark and
  system for an app people use for hours. A switchable theme follows the pre-paint rule in
  `design-system.md`.
- **White-label colour,** when tenants bring their own: tenants control only the primary colour
  and the logo; the hue is kept and only lightness moves until text reaches 4.5:1; the text colour
  on primary is measured; chroma is lowered rather than clipped; it is applied through a scoped
  stylesheet, never an inline style.
