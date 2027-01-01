import copy
import json

import pytest

from pipeline.normalize import content_hash, normalize_study


def test_normalizes_core_fields(raw_study):
    r = normalize_study(raw_study)
    assert r["nct_id"] == "NCT90000099"
    assert r["brief_title"] == "A Study of Exampleglutide in Adults With Obesity"  # trimmed
    assert r["overall_status"] == "RECRUITING"
    assert r["phases"] == ["PHASE2", "PHASE3"]
    assert r["enrollment"] == {"count": 600, "type": "ESTIMATED"}
    assert r["start_date"] == {"date": "2025-09-01", "type": "ACTUAL"}
    assert r["completion_date"] == {"date": "2027-12", "type": None}  # older records omit the type
    assert r["first_posted"] == "2025-08-15"
    assert r["has_results"] is False and r["results_first_posted"] is None
    assert r["lead_sponsor"] == {"name": "Hoffmann-La Roche", "class": "INDUSTRY"}
    assert r["collaborators"] == ["Example University"]  # blank names dropped
    assert r["conditions"] == ["Obesity", "Overweight"]
    assert r["design"]["masking"] == "QUADRUPLE"
    assert r["primary_outcomes"] == [{"measure": "Percent change in body weight", "time_frame": "Baseline to week 52"}]
    assert r["eligibility"]["minimum_age"] == "18 Years" and r["eligibility"]["healthy_volunteers"] is False
    assert r["interventions"][0] == {"type": "DRUG", "name": "Exampleglutide", "other_names": ["EX-123"]}


def test_no_personal_data_survives(raw_study):
    """Hard rule: no personal data. Contact names, phones, e-mails and investigator
    names in the raw record must not reach the normalized record."""
    blob = json.dumps(normalize_study(raw_study))
    for needle in ("Jane Example", "Sam Coordinator", "555-01", "@example.com", "Study Desk"):
        assert needle not in blob
    for key in ("contacts", "phone", "email", "centralContacts", "overallOfficials", "responsibleParty"):
        assert f'"{key}"' not in blob


def with_sponsor(raw_study, **module) -> dict:
    raw = copy.deepcopy(raw_study)
    raw["protocolSection"]["sponsorCollaboratorsModule"] = module
    return normalize_study(raw)


@pytest.mark.parametrize(
    ("name", "kind", "party", "shown"),
    [
        # The registry has two ways to say that the sponsor is a person.
        ("Jane Example, MD, PhD", "OTHER", ("SPONSOR_INVESTIGATOR", "Example Hospital"), "An investigator at Example Hospital"),
        ("Example, Jane, M.D.", "INDIV", ("PRINCIPAL_INVESTIGATOR", "Site 21"), "An investigator at Site 21"),
        # A job title after the name does not make it an organization, nor does a workplace that shares a word with it.
        ("Jane Example, Director, Example University", "INDUSTRY", ("SPONSOR_INVESTIGATOR", "Example University"), "An investigator at Example University"),
        # No institution to show: none given, or the name again in its place.
        ("Example, Jane, M.D.", "INDIV", None, "An individual"),
        ("Jane Example", "OTHER", ("SPONSOR_INVESTIGATOR", " "), "An individual"),
        ("Example, Jane, M.D.", "INDIV", ("PRINCIPAL_INVESTIGATOR", "Jane Example, M.D."), "An individual"),
        # An organization keeps its name, whatever the registry calls it.
        ("Example University Trial Center", "OTHER", ("SPONSOR_INVESTIGATOR", "Example Hospital"), "Example University Trial Center"),
        ("Example Innovation Fund", "INDIV", None, "Example Innovation Fund"),
        ("Example Foods, Inc.", "INDUSTRY", ("SPONSOR_INVESTIGATOR", "Example Hospital"), "Example Foods, Inc."),
        ("Jane Example Wellness", "INDUSTRY", ("SPONSOR", None), "Jane Example Wellness"),
    ],
)
def test_a_person_who_sponsors_a_trial_is_shown_by_where_they_work(raw_study, name, kind, party, shown):
    module = {"leadSponsor": {"name": name, "class": kind}}
    if party:
        module["responsibleParty"] = {"type": party[0], "investigatorAffiliation": party[1]}
    assert with_sponsor(raw_study, **module)["lead_sponsor"] == {"name": shown, "class": kind}


def test_a_sponsor_listed_as_the_trial_site_is_an_unnamed_site(raw_study):
    raw = copy.deepcopy(raw_study)
    raw["protocolSection"]["sponsorCollaboratorsModule"] = {
        "leadSponsor": {"name": "Jane Example, MD", "class": "OTHER"},
        "responsibleParty": {"type": "SPONSOR_INVESTIGATOR", "investigatorAffiliation": "Sample Institute"},
    }
    places = ["Example Jane Q.", "Example Hospital", "Sample Clinic", None]
    raw["protocolSection"]["contactsLocationsModule"]["locations"] = [{"facility": f, "city": "Lyon"} for f in places]
    facilities = {s["facility"] for s in normalize_study(raw)["sites"]}
    assert facilities == {None, "Example Hospital", "Sample Clinic"}


def test_people_are_not_listed_as_collaborators(raw_study):
    organizations = [
        ("Example University", "OTHER"),
        ("Kenney & Ross", "OTHER"),
        ("Example Foods, Inc.", "UNKNOWN"),
        ("Example Health, Exampleland", "UNKNOWN"),
        ("Dr Example Teaching Hospital, Exampleville", "UNKNOWN"),
        ("Barry Callebaut", "UNKNOWN"),  # listed in KNOWN_ORGANIZATIONS
        ("EU grant", "UNKNOWN"),
    ]
    people = [
        ("Jane Example", "UNKNOWN"),
        ("Jane Q. Example", "INDIV"),
        ("Example, Jane", "UNKNOWN"),
        ("Jane van der Example", "UNKNOWN"),
        ("Željka Šimić-Example", "UNKNOWN"),
        ("Jane Example, Ph.D.", "OTHER"),
        ("Jane Example, Senior Pharmacist, Example Hospital", "UNKNOWN"),
        ("Example scale, with permission from Dr Jane Example", "UNKNOWN"),
    ]
    listed = [{"name": name, "class": kind} for pair in zip(people, organizations + organizations[:1], strict=True) for name, kind in pair]
    assert with_sponsor(raw_study, collaborators=listed)["collaborators"] == [name for name, _ in organizations + organizations[:1]]


def test_sites_are_sorted_and_minimal(raw_study):
    sites = normalize_study(raw_study)["sites"]
    assert [s["country"] for s in sites] == ["France", "United States"]
    assert sites[1] == {
        "facility": "Example Hospital",
        "city": "Seattle",
        "state": "Washington",
        "country": "United States",
        "status": "RECRUITING",
        "lat": 47.60621,
        "lon": -122.33207,
    }


def test_deterministic_regardless_of_site_order(raw_study):
    shuffled = copy.deepcopy(raw_study)
    shuffled["protocolSection"]["contactsLocationsModule"]["locations"].reverse()
    assert normalize_study(raw_study) == normalize_study(shuffled)


def test_tolerates_sparse_records():
    r = normalize_study({"protocolSection": {"identificationModule": {"nctId": "NCT00000001"}}})
    assert r["nct_id"] == "NCT00000001"
    assert r["enrollment"] is None and r["sites"] == [] and r["phases"] == [] and r["lead_sponsor"] is None


def test_content_hash_ignores_bookkeeping_only(raw_study):
    base = normalize_study(raw_study)
    bumped = dict(base, last_update_posted="2030-01-01")
    edited = dict(base, overall_status="COMPLETED")
    assert content_hash(base) == content_hash(bumped)
    assert content_hash(base) != content_hash(edited)
