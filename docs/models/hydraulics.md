# Hydraulics (hyd-1.0)

The reservoir's hydraulics in TypeScript (`packages/hydrology/src`), which is authoritative, with a Python port
(`models/koyna_model/hydraulics.py`) held equal by a golden fixture (`data/reference/hydraulics_golden.json`).

| Piece | What | Status |
|---|---|---|
| Spillway rating | Discharge over the gated spillway by level and opening | **derived, design-based, unvalidated**: there are no public gate-opening records |
| Outlet capacity | Dam-foot outlet discharge by level | derived |
| Powerhouse draw | Western powerhouse draw from generation (~1.43 MU per MCM) | needs the CEA daily report ingest ([issue #22](https://github.com/manasis2125/Koyna-RIPS/issues/22)) |
| Level-pool routing | Modified Puls routing of inflow through the reservoir | used by the forecast's what-if scenarios; back-test deferred |

Out-of-range or non-finite input raises an error; nothing is clamped. Every output is **derived** and never shown as
measured. Gates are never drawn opening on the site, because no gate records exist.
