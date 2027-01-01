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
- Show institutions, never investigator names, phone numbers or emails. A sponsor
  who is a person reads "An investigator at <institution>"; `pipeline/normalize.py`
  does that before anything is saved.
- A judge score that did not run is shown as "not run", never as a number.
- Python stays compatible with 3.11 (no nested quotes of the same kind in
  f-strings).
- Before pushing: `python -m pytest -q` and `ruff check .`, then `npm run check`
  and `npm run build` in `web/`.
