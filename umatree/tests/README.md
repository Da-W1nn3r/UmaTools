# UmaTree roster tests

Headless tests for the `#/roster` view (`../roster.js`). The app itself has zero
dependencies; `jsdom` is test-only.

    npm i          # once
    npm test       # logic + render suites

- `roster_logic.test.js` — unit grouping, probabilities, the Level-3 query
  language (parse/eval/errors), criteria→query compile, anchor isolation
  (no DB.veterans pollution). Runs `parse.js`/`scoring.js`/`roster.js` in a vm.
- `roster_render.test.js` — full jsdom render of the route: L1/L2/L3 UI,
  filters, preset coverage, detail modal contributor chips, anchor pair
  columns, Next-run tray, and Dashboard regression (old roster code removed).
- `_fixture.js` — shared 3-veteran fixture (veteran + own parent + borrowed parent).
