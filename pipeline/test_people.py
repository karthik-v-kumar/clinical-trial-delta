from pathlib import Path

import pytest

from pipeline import people
from pipeline.people import DOCTORS_OFFICE, site_name


@pytest.mark.parametrize(
    ("listed", "shown"),
    [
        # Nothing but a doctor's name.
        ("Jane Example, MD", None),
        ("Dr. med. Jane Éxample", None),
        ("Example, Jane", None),
        ("Jane Q. Example", None),
        ("Example Jane MUDr. ( Site 0123)", None),
        # A practice with no other name.
        ("Jane Example, M.D., P.A.", DOCTORS_OFFICE),
        ("Jane and John Example MDs Medical Corporation", DOCTORS_OFFICE),
        ("Office of Jane Example", DOCTORS_OFFICE),
        ("Gemeinschaftspraxis Dres. Example/Sample", DOCTORS_OFFICE),
        ("MUDr. Jane Example, s.r.o.", DOCTORS_OFFICE),
        ("Prywatny Gabinet Lekarski Jane Example", DOCTORS_OFFICE),
        ("CAB Example", DOCTORS_OFFICE),
        # What is left says what the place is.
        ("Jane Example, MD - Sample Research", "Sample Research"),
        ("Jane Example, MD, PA dba The Center for Diabetes", "The Center for Diabetes"),
        ("Klinik für Kardiologie (Dr. Example)", "Klinik für Kardiologie"),
        ("Prof. Example, Sample GmbH", "Sample GmbH"),
        # A place named after someone, and other names that only look like a doctor's.
        ("Hospital Dr. Example", "Hospital Dr. Example"),
        ("Dr. Jane Example Clinic", "Dr. Jane Example Clinic"),
        ("University of Lyon, Research Group Prof. Example", "University of Lyon, Research Group Prof. Example"),
        ("Example Family Practice", "Example Family Practice"),
        ("Praxis Kardiologie Lyon", "Praxis Kardiologie Lyon"),
        ("Dr. Consulta", "Dr. Consulta"),  # listed in KNOWN_PLACES
        ("Jane Example", "Jane Example"),  # no rule can tell: see the test below
        (None, None),
    ],
)
def test_a_doctors_name_is_taken_out_of_a_sites_name(listed, shown):
    assert site_name(listed, "Lyon") == shown
    assert site_name(shown, "Lyon") == shown  # a stored name goes through the rule again


def test_the_site_knows_a_doctors_office_by_the_same_words():
    source = Path(__file__).parents[1] / "web" / "src" / "format.ts"
    assert f'DOCTORS_OFFICE = "{DOCTORS_OFFICE}"' in source.read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("listed", "shown"),
    [
        ("Jane Example", None),
        ("JANE ÉXAMPLE", None),
        ("SAMPLEMED Jane Example Sp. j.", "SAMPLEMED"),
        ("Jane Example Private Practice", DOCTORS_OFFICE),
        ("Jane Examples", "Jane Examples"),
    ],
)
def test_doctors_found_by_hand_are_stored_as_fingerprints(monkeypatch, listed, shown):
    monkeypatch.setattr(people, "_FOUND_BY_HAND", frozenset({people.fingerprint("Jane Example")}))
    assert site_name.__wrapped__(listed, "Lyon") == shown
