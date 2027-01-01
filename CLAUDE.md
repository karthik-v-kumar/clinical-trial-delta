# Clinical Trial Delta

Before changing UI, read @DESIGN.md and use its tokens, notation and rules.
README.md explains the pipeline, the data files and how to run everything.

- American spelling everywhere: screens, docs, comments and commits. Names and
  titles quoted from the registry stay as the registry has them ("University
  Medical Centre Ljubljana"), so a spelling check will flag a few.
- The site reads only its own `/data/*` files. `npm run check` in `web/` fails on
  any other request, and there are no AI calls when a page is viewed.
- Every pipeline output passes an allowlist in `pipeline/writers.py`. A new field
  is invisible until it is added there in the same change.
- `web/scripts/derive.mjs` only regroups committed data for the drawings. New
  facts belong in the pipeline, not there.
- Show institutions, never the names, phone numbers or emails of investigators and
  doctors. A sponsor who is a person reads "An investigator at <institution>", and a
  study site that goes by a doctor's name reads "A doctor's office" or only shows its
  city. `pipeline/people.py` does that before anything is saved, and says how to hide
  one more name. The registry's own prose (summaries, criteria, reasons for
  stopping) stays as written, and a few trials name a doctor there. Never write
  those names in code, tests, docs or commits.
- A judge score that did not run is shown as "not run", never as a number.
- Python stays compatible with 3.11 (no nested quotes of the same kind in
  f-strings).
- Before pushing: `python -m pytest -q` and `ruff check .`, then `npm run check`
  and `npm run build` in `web/`.
