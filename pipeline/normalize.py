"""Raw ClinicalTrials.gov API v2 study -> normalized trial record.

The normalized record is what gets snapshotted and diffed, so it must be
deterministic: same registry content in, byte-identical record out.
"""

from __future__ import annotations

import hashlib
import json
import re

SCHEMA_VERSION = 1

# Fields excluded from the content hash because they change without the trial
# itself changing in any way we track.
HASH_EXCLUDED_FIELDS = ("last_update_posted",)


def _text(value) -> str | None:
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value or None


def _date(struct: dict | None) -> dict | None:
    if not struct or not struct.get("date"):
        return None
    return {"date": struct["date"], "type": struct.get("type")}


def _str_list(values) -> list[str]:
    return [v.strip() for v in (values or []) if isinstance(v, str) and v.strip()]


# --- people ------------------------------------------------------------------
# The site shows institutions, never people. The registry lets a person be a trial's
# sponsor or collaborator, and some of them name themselves as the place where it runs.
# Those names stop here, before anything is saved.

INVESTIGATOR_AT = "An investigator at "  # then the institution

_ORGANIZATION_WORD = re.compile(
    r"universi|hospital|hôpital|klini|clinic|pharma|health|institut"  # also inside a longer word
    r"|\b(?:univ|academ|agenc|alliance|as+ocia|board|bureau|cent(?:er|re|ro|rum)s?\b|colleg|company\b|consorti|corporat"
    r"|council|depart|develop|diabet|diagnos|facult|federat|fondation|fondazione|foods?\b|foundation|fund\b|fundaci"
    r"|government|group|laborat|labs?\b|medical|medicine|ministr|municipal|national|network|nutrition|program|region"
    r"|research|scien|servic|societ|société|sociedad|stichting|stiftung|system|tech\b|technolog|therap|trust\b|union)",
    re.IGNORECASE,
)
_COMPANY_FORM = re.compile(r"\s(?:Inc|Ltd|Limited|LLC|Corp|[Pp]lc|GmbH|AG|AB|AS|A/S|BV|NV|SE|SA|S\.p\.A|K\.K)\.?$")
_TITLE = re.compile(r"\b(?:Dr|Prof)\b|,\s*(?:M\.?D|Ph\.?D|D\.?O|DMSc|M\.?Sc|MBBS|R\.?N)\b")
_NAME_SHAPE = re.compile(r"[^\W\d_][\w.'’-]*(?: [^\W\d_][\w.'’-]*){1,3}")
_PARTICLES = frozenset("al bin da de del den der di du el la le ten ter van von".split())

# Organizations with a name that could be a person's. Each run logs the trials where a
# collaborator was left out; if one turns out to be an organization, add it here.
KNOWN_ORGANIZATIONS = frozenset(
    {
        "Barry Callebaut",
        "Betri Stuðul",
        "Bioventure Hub",
        "Brandon Biocatalyst",
        "CHU Grenoble Alpes",
        "Endokrinologikum Hamburg",
        "Landstinget Kronoberg, Sweden",
        "Merck Shering-Plough JV Study",
        "PT. Schering-Plough. Tbk Indonesia",
        "St. Anne",
        "Stellar Biotics",
        "Sygesikringen Danmark",
        "Voedingsadvies Broer",
    }
)


def _is_organization(name: str) -> bool:
    """Whether a name is clearly an organization's. Only what comes before a comma counts,
    or "Example Foods, Inc.": "Jane Doe, Example Hospital" is a person who works at one."""
    head, _, rest = name.partition(",")
    return name in KNOWN_ORGANIZATIONS or bool(
        _ORGANIZATION_WORD.search(head) or _COMPANY_FORM.search(head) or _COMPANY_FORM.fullmatch(rest)
    )


def _could_be_a_person(name: str) -> bool:
    """Whether a name has a title, or the two to four capitalized words of a person's name."""
    return bool(_TITLE.search(name)) or any(
        _NAME_SHAPE.fullmatch(part) and all(word[0].isupper() or word in _PARTICLES for word in part.split())
        for part in (name.partition(",")[0].strip(), name.replace(",", ""))
    )


def _words(text: str) -> set[str]:
    return set(re.findall(r"\w{3,}", text.casefold()))


def _is_them(place: str | None, person: str | None) -> bool:
    """Whether a workplace or a site is only that person's name again."""
    return bool(place and person and not _is_organization(place) and _words(place) & _words(person))


def _lead_sponsor(module: dict) -> tuple[dict | None, str | None]:
    """The sponsor of record, and the name that was taken out of it when that is a person's.
    A person is shown by where they work."""
    lead = module.get("leadSponsor")
    if not lead:
        return None, None
    name, kind = _text(lead.get("name")), lead.get("class")
    party = module.get("responsibleParty") or {}
    if not name or _is_organization(name) or not (kind == "INDIV" or party.get("type") == "SPONSOR_INVESTIGATOR"):
        return {"name": name, "class": kind}, None
    where = _text(party.get("investigatorAffiliation"))
    known = where and not _is_them(where, name)
    return {"name": f"{INVESTIGATOR_AT}{where}" if known else "An individual", "class": kind}, name


def split_collaborators(module: dict) -> tuple[list[str], int]:
    """The organizations among a trial's collaborators, and how many names were left out
    because they could be a person's. The registry marks those "UNKNOWN", as it does any
    organization it has not met before."""
    kept, left_out = [], 0
    for entry in module.get("collaborators") or []:
        name = _text(entry.get("name"))
        if not name:
            continue
        unsure = entry.get("class") in (None, "INDIV", "UNKNOWN") or _TITLE.search(name)
        if unsure and not _is_organization(name) and _could_be_a_person(name):
            left_out += 1
        else:
            kept.append(name)
    return kept, left_out


def _site(loc: dict, sponsor_person: str | None) -> dict:
    geo = loc.get("geoPoint") or {}
    facility = _text(loc.get("facility"))
    return {
        "facility": None if _is_them(facility, sponsor_person) else facility,
        "city": _text(loc.get("city")),
        "state": _text(loc.get("state")),
        "country": _text(loc.get("country")),
        "status": loc.get("status"),
        "lat": geo.get("lat"),
        "lon": geo.get("lon"),
    }


def _site_sort_key(site: dict) -> tuple:
    return tuple((site.get(k) or "").casefold() for k in ("country", "state", "city", "facility")) + (
        site.get("status") or "",
    )


def normalize_study(raw: dict) -> dict:
    ps = raw.get("protocolSection") or {}
    ident = ps.get("identificationModule") or {}
    status = ps.get("statusModule") or {}
    sponsor = ps.get("sponsorCollaboratorsModule") or {}
    design = ps.get("designModule") or {}
    design_info = design.get("designInfo") or {}
    masking = design_info.get("maskingInfo") or {}
    enrollment = design.get("enrollmentInfo") or {}
    arms = ps.get("armsInterventionsModule") or {}
    eligibility = ps.get("eligibilityModule") or {}
    locations = (ps.get("contactsLocationsModule") or {}).get("locations") or []

    nct_id = ident.get("nctId")
    if not nct_id:
        raise ValueError("study record has no NCT number")
    lead_sponsor, sponsor_person = _lead_sponsor(sponsor)

    return {
        "nct_id": nct_id,
        "brief_title": _text(ident.get("briefTitle")),
        "official_title": _text(ident.get("officialTitle")),
        "acronym": _text(ident.get("acronym")),
        "overall_status": status.get("overallStatus"),
        "last_known_status": status.get("lastKnownStatus"),
        "why_stopped": _text(status.get("whyStopped")),
        "study_type": design.get("studyType"),
        "phases": list(design.get("phases") or []),
        "design": {
            "allocation": design_info.get("allocation"),
            "intervention_model": design_info.get("interventionModel"),
            "primary_purpose": design_info.get("primaryPurpose"),
            "masking": masking.get("masking"),
            "who_masked": list(masking.get("whoMasked") or []),
        },
        "enrollment": (
            {"count": enrollment.get("count"), "type": enrollment.get("type")}
            if enrollment.get("count") is not None
            else None
        ),
        "start_date": _date(status.get("startDateStruct")),
        "primary_completion_date": _date(status.get("primaryCompletionDateStruct")),
        "completion_date": _date(status.get("completionDateStruct")),
        "first_posted": (status.get("studyFirstPostDateStruct") or {}).get("date"),
        "last_update_posted": (status.get("lastUpdatePostDateStruct") or {}).get("date"),
        "results_first_posted": (status.get("resultsFirstPostDateStruct") or {}).get("date"),
        "has_results": bool(raw.get("hasResults", False)),
        "lead_sponsor": lead_sponsor,
        "collaborators": split_collaborators(sponsor)[0],
        "conditions": _str_list((ps.get("conditionsModule") or {}).get("conditions")),
        "interventions": [
            {
                "type": iv.get("type"),
                "name": _text(iv.get("name")),
                "other_names": _str_list(iv.get("otherNames")),
            }
            for iv in arms.get("interventions") or []
        ],
        "arm_groups": [
            {
                "label": _text(ag.get("label")),
                "type": ag.get("type"),
                "intervention_names": _str_list(ag.get("interventionNames")),
            }
            for ag in arms.get("armGroups") or []
        ],
        "primary_outcomes": [
            {"measure": _text(o.get("measure")), "time_frame": _text(o.get("timeFrame"))}
            for o in (ps.get("outcomesModule") or {}).get("primaryOutcomes") or []
        ],
        "brief_summary": _text((ps.get("descriptionModule") or {}).get("briefSummary")),
        "eligibility": {
            "criteria": _text(eligibility.get("eligibilityCriteria")),
            "sex": eligibility.get("sex"),
            "minimum_age": eligibility.get("minimumAge"),
            "maximum_age": eligibility.get("maximumAge"),
            "healthy_volunteers": eligibility.get("healthyVolunteers"),
            "std_ages": list(eligibility.get("stdAges") or []),
        },
        "sites": sorted((_site(loc, sponsor_person) for loc in locations), key=_site_sort_key),
    }


def content_hash(record: dict) -> str:
    """Stable fingerprint of a normalized record, for "did this trial change?".

    Later milestones key cached AI summaries on this, so an LLM is only called
    for records whose hash moved.
    """
    payload = {k: v for k, v in record.items() if k not in HASH_EXCLUDED_FIELDS}
    blob = json.dumps(payload, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()[:16]
