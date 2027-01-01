"""Keep people's names off the site. It shows institutions, never people.

ClinicalTrials.gov lets a person be a trial's sponsor or collaborator, and lets a study
site go by a doctor's name. Those names stop here, before anything is saved:

    sponsor        a person reads "An investigator at <institution>"
    collaborator   a person is left out
    study site     the doctor's name is cut out. What is left shows if it says what the
                   place is; a practice with no other name reads "A doctor's office", and
                   a site that was nothing but a name has none

A hospital, clinic, center or institute named after someone keeps its name.
"""

from __future__ import annotations

import functools
import hashlib
import re
import sys
import unicodedata

INVESTIGATOR_AT = "An investigator at "  # then the institution
DOCTORS_OFFICE = "A doctor's office"  # web/src/format.ts has it too

# --- sponsors and collaborators ----------------------------------------------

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


def is_them(place: str | None, person: str | None) -> bool:
    """Whether a workplace or a site is only that person's name again."""
    return bool(place and person and not _is_organization(place) and _words(place) & _words(person))


def lead_sponsor(module: dict) -> tuple[dict | None, str | None]:
    """The sponsor of record, and the name that was taken out of it when that is a person's.
    A person is shown by where they work."""
    lead = module.get("leadSponsor")
    if not lead:
        return None, None
    name, kind = (lead.get("name") or "").strip() or None, lead.get("class")
    party = module.get("responsibleParty") or {}
    if not name or _is_organization(name) or not (kind == "INDIV" or party.get("type") == "SPONSOR_INVESTIGATOR"):
        return {"name": name, "class": kind}, None
    where = (party.get("investigatorAffiliation") or "").strip()
    known = where and not is_them(where, name)
    return {"name": f"{INVESTIGATOR_AT}{where}" if known else "An individual", "class": kind}, name


def split_collaborators(module: dict) -> tuple[list[str], int]:
    """The organizations among a trial's collaborators, and how many names were left out
    because they could be a person's. The registry marks those "UNKNOWN", as it does any
    organization it has not met before."""
    kept, left_out = [], 0
    for entry in module.get("collaborators") or []:
        name = (entry.get("name") or "").strip()
        if not name:
            continue
        unsure = entry.get("class") in (None, "INDIV", "UNKNOWN") or _TITLE.search(name)
        if unsure and not _is_organization(name) and _could_be_a_person(name):
            left_out += 1
        else:
            kept.append(name)
    return kept, left_out


# --- study sites --------------------------------------------------------------
# The patterns below read a name in plain Latin letters (see `_plain`). They cover the
# languages that doctors' practices in this registry are listed in.

# A place with a name of its own, even one that honors a person: "Hospital Dr. Example".
_INSTITUTION = re.compile(
    r"hosp|hopital|osped|spital|krankenhaus|korhaz|hastane|nemocni|sanator|\beah\b|\b[dgmsu]+(?:hat|bal)\b|\brsup|\bciph\b"
    r"|clini|klini|cent(?:er|re|ro|rul|ru|rum|ar)s?\b|\bctr\b|zentrum|\bmc\b|medical complex|przychodni|poradni|osrodek"
    r"|universi|academ|institut|school|facult|colleg|campus|yerleske|foundation|fundac|stiftung|division|depart"
    r"|\bzks\b|\bwss\b|zoz\b|\bim\.|\be?ad\b|i\.n\.d\.n|egeszsegugyi|lekarna|pharmac|bldg",
    re.IGNORECASE,
)
# The kind of place it is. The last part finds practices called "Examplemed", but not Ahmed or Mohammed.
_KIND = re.compile(
    r"research|forschung|badan|scien|trials?\b|stud(?:y|i)|group|medic|medizin|surg|therap|leczeni|olog(?:y|i(?!st))"
    r"|[ck]ardi|diabet|endo[ck]rin|metabol|nutri|nephrol|pediatr|internal\b|\w(?<!h)(?<!ha)(?<!ham)-?med\b",
    re.IGNORECASE,
)
# A doctor's practice, in any of a dozen languages.
_PRACTICE = re.compile(
    r"praxis|praktijk|praktyk|\bprac|\bprak\.|ologist\b|\boffice?\b|\brooms\b|\bprivate\b|lekarsk|gabinet|cabinet|\bcab\b"
    r"|\bcmi\b|ordina[tc]|consultorio|consulta privada|rendeles|ambula|hausae?rzt"
    r"|\b(?:aip|aisp|asomc|asomh|ipso?mc|ipmc|oci?pso?m|ocsomc)\w*",
    re.IGNORECASE,
)
_COMPANY = re.compile(
    r"(?<![\w.])(?:p\.?\s?a|p\.?\s?c|ps|pllc|plc|llc|inc|incorporated|ltd|corp|corporation|eood|ood|s\.?r\.?l|s\.?r\.?o"
    r"|s\.?a\.?s|gmbh|gbr|partg|kft|apmc|spolka|sp\.\s?j|assoc\w*)\b|mdpa\b",
    re.IGNORECASE,
)
_COMPANY_NAME = re.compile(r"\w{3,}.*\s(?:GmbH|Inc|LLC|Ltd|SRL|Kft|AG|Polska)\b", re.IGNORECASE)
# Words that say nothing about a place on their own: "Medicine Professional Corporation".
_FILLER = re.compile(
    r"(?:\W|\b(?:an?|the|and|of|for|medical|medicine|internal|professional|corporation|corp|inc|llc|office|private"
    r"|practice|individual|cabinet|consultorio|research|associates|group|ambulatorium)\b)*",
    re.IGNORECASE,
)

_NAME = r"[A-Z][\w.'-]*"
_LETTERS = r"(?:M\s?\.?\s?D(?:\.?'?[Ss]|PA)?|Md|D\.\s?O|DO|Ph\.?\s?D|MBBS)(?![A-Za-z])"
# Dr. Example · MUDr. Jane Example · Jane Example, MD · Jane and John Example MD
_DOCTOR = re.compile(
    r"(?<![A-Za-z])(?:[Dd]r[as]?|DRS?|Dres|D-r|[Pp]rof(?:essor)?|Doctor|Doktor|MU[Dd][Rr]|[Ll]ek)(?![A-Za-z])\.?"
    r"(?:\s*(?:[Mm]ed|hab|n|h\.?c)\b\.?)*\s*[\"']?(?=[A-Z])(?!SMO\b)"
    rf"|{_NAME}(?:\s+(?:(?:and|&|y|und|van|de|del|la)\s+)?{_NAME})+"
    rf"(?:(?:,\s*|\s+)(?:{_LETTERS}|MUDr\.?$)|,\s*(?:Do|CM|M\.S)(?![A-Za-z]))"
)
# A practice and then whose it is, without a title: "Praxis Jane Example", "CAB Example"
_PRACTICE_OF = re.compile(
    rf"(?:\bCAB|(?i:private\s+(?:practice|office)))[\s,:(-]+(?P<one>{_NAME})"
    r"|(?i:praxis|praktijk|(?:\bgabinet\w*|praktyka|lekarsk\w+)(?:\s+\w+(?:sk|czn)[a-z]{1,2})*|\bcmi|ordination|ordinace"
    rf"|\boffice of)[\s,:(-]+(?:van\s+)?(?P<two>{_NAME}(?:\s+|\s*[/&,]\s*)(?:&\s*)?{_NAME})"
)
# Nothing but a name: "Example, Jane" or "Jane Q. Example"
_ONLY_A_NAME = re.compile(
    r"[A-Z][a-z'-]+(?:-[A-Z][a-z]+)?, (?:Jr\., )?[A-Z][a-z]+(?:-[A-Z][a-z]+)?\.?(?: [A-Z]\.?)*"
    r"|[A-Z][a-z]+(?:-[A-Z][a-z]+)? (?:[A-Z]\.? ){1,2}[A-Z][a-z'-]+"
)
# What divides a site's name into parts. A comma before a doctor's letters does not.
_SEPARATOR = re.compile(
    r"-+\s+(?!und\b)|-(?=(?:Dr|Prof)\b)|(?<=[a-z]{5})\.\s+(?=Dr\b)|[/;|_()@]+|\s(?i:dba)\s"
    rf"|,\s+(?!{_LETTERS}|(?:Do|CM|M\.S)(?![A-Za-z]))"
)
_LOOSE_ENDS = re.compile(r"[\s,&('-]*(.*?)[\s,&('-]*")
_SITE_NUMBER = re.compile(r"\(?\s*(?:investigator )?site(?: (?:number|no\.?))?:?\s*\d+\s*\)?$", re.IGNORECASE)

# Places with a name that reads like a doctor's.
KNOWN_PLACES = frozenset({"Celerion, Phoenix", "Dr Heart Pty Ltd", "Dr. Consulta", "Praxis Pesquisa Medica"})

# Doctors whose names no rule can tell from a place's ("Jane Example"), found by reading the list
# of sites. They are stored as fingerprints, so that this file does not publish the names it hides.
# To hide one more: run `python -m pipeline.people "Jane Example"`, add the result here, then run
# `python -m pipeline.run rebuild`.
_FOUND_BY_HAND = frozenset(
    """
    022061653a 02f81eb0cc 0512743cb8 05f7fda7e4 079bed9b55 08ce2ec1a9 08fe6e6951 094fb22ae7 0c4e4e6ffe 0d394f3bc8
    0e16542251 0e5d47c703 0f7a18ef76 0f8f555223 1389d6b250 13be0744ce 149bdb50bb 1545bf1998 17673c88da 1790ea3b29
    1a8ead3439 1bcbfc4b3d 1d3f710cc8 1f00f2fa0e 206c4f364a 218499162f 224acd6954 22730dd3d4 23242cadd4 2468804144
    27f9d28360 281e021806 293815bd85 2ad6ea024e 2bfe2baa3d 2c2d3b1f84 2c3304a81e 2d2e5cf880 2ffd51e39e 3434180f05
    34d4d405ed 375f1d5f3c 3b457e7b43 3bb0cc7670 3c3e3e5963 3cdf6a15b7 3f0532c025 3f4facccfb 425fa4e577 42a025c0ba
    42cc6a7aa6 42cd236b5e 44fb58b8ec 45f9ceca73 4744cc2080 4a128ad892 4ba9d5181c 4db8a956a2 4dcae772f6 4f8ef6999d
    4fbfc9eb43 5012ac7b8c 50c1b2afe6 52bf191e8a 53b71da395 54bf12f84e 5716033c39 574d198a33 582d38d8ed 585f8c0412
    5861c5a83d 586c0ba768 587cbef1bd 5a2179dd62 5a21ab0755 5b1396c77b 5d3e35b811 5e9cebda47 5f751f01c2 605fadddfd
    639401dd6d 651045812a 688f570211 69bdbe46b7 6ab0b1f0df 6c988ac7be 6e9de710ef 729c5f7cc7 75710f13e7 76338cf471
    788503f60c 798873c89f 7a77a4a072 7c346271d2 7c42aa3e90 7d64b99de7 7f6906954f 83d0e6d4b2 83e384bf12 84f223cf37
    8660a3866e 8bfa7c79a3 8c34e62466 907b794acc 9246949731 95adf610a2 97845a401a 986df64692 9ac0a0b1fe 9bab24e12f
    9da52bc3f1 9ec6110c0e 9fa10409f9 9fc43efcea 9ff2a39770 a1ad6370f0 a1fd3a0fca a31f1621ae a3fd650820 a566d56cc0
    a68f96a27f a7a1f160f8 a895e4ec53 aa1e735ae2 ab0435d184 ac880461bd ae8c1669e0 af774d95f3 b1c672cebf b1c7a74c51
    b3b296d04f b3f4256942 b4b9f62c78 b8f72b4bc2 b920883d39 bbcd3a4a8a be2337abfe be57320717 be5d35f0d4 c355b976c4
    c4f77712c0 c50870bc8e c9d4436d47 caef50d663 ccb862b1d9 ccdddf265e cf1148237d cf3ab39f6a cf3bdb960c d1106da7b6
    d239331ef4 d3e9d8367c d406c590ce d45b3b262c d52e2bdd41 d5845c01f0 d6cf553435 d91ec35aa7 dbc09e93e0 dbcfe5a5b7
    dc1135dea7 dc775a4edf dcd348af79 dcf361d35d dd1b0f43a9 ddb61e8ee9 de3a3458b1 de75ede7d1 df80b7bb65 e028dec206
    e147204e1e e3d2d347d7 e7ba752cd3 e97ab0f39e e9cb70e95b e9deb55072 ed3ee6da9d ee1acdaa1c ee482e2d06 ee5cc65b3c
    ee93ba4903 f04ee486fe f1b49f2e3f f2677f7b43 f27c7489f0 f4c18fb006 f7e0f814e9 f860b22557 f947cabdb9 fb65281622
    fcb3490533 fd2c52c5eb fd34e8749d ff13cf8bd2
    """.split()
)
_LONGEST = 5  # words in a name found by hand

_LATIN = str.maketrans("łŁøØıđĐß’–—", "lLoOidDs'--")


def _plain(text: str) -> str:
    """The text in plain Latin letters, character for character, so that positions still match."""
    return "".join(unicodedata.normalize("NFKD", c)[0] for c in text.translate(_LATIN))


def fingerprint(name: str) -> str:
    return hashlib.sha256(re.sub(r"[^a-z]", "", _plain(name).casefold()).encode()).hexdigest()[:10]


def _blank_found_by_hand(text: str) -> str:
    """The text with a bar over every name in the list. Its length stays the same."""
    words = [m.span() for m in re.finditer(r"[A-Za-z]+", text)]
    for i, (start, _) in enumerate(words):
        for _, end in reversed(words[i : i + _LONGEST]):
            if fingerprint(text[start:end]) in _FOUND_BY_HAND:
                text = text[:start] + "|" * (end - start) + text[end:]
    return text


def _parts(text: str) -> list[tuple[int, int]]:
    """Where each part of a site's name starts and ends."""
    parts, start = [], 0
    for cut in [*(m.span() for m in _SEPARATOR.finditer(text)), (len(text), len(text))]:
        parts.append(_LOOSE_ENDS.fullmatch(text, start, cut[0]).span(1))
        start = cut[1]
    return [(a, b) for a, b in parts if a < b]


def _names_a_doctor(part: str, city: str) -> bool:
    if _INSTITUTION.search(part):
        return False
    return any(not _KIND.search(m[0]) for m in _DOCTOR.finditer(part)) or any(
        _could_be_a_name(m["one"] or m["two"], city) for m in _PRACTICE_OF.finditer(part)
    )


def _could_be_a_name(words: str, city: str) -> bool:
    """Whether these words are neither a kind of place nor the town it is in."""
    of_a_place = any(p.search(words) for p in (_INSTITUTION, _KIND, _PRACTICE, _COMPANY))
    return not of_a_place and not _words(words) & _words(city)


def _says_what_it_is(part: str) -> bool:
    """Whether a part of a site's name can stand without the doctor's."""
    if _INSTITUTION.search(part):
        return True
    a_name = re.match(r"\W*[A-Z]", part) and not _FILLER.fullmatch(part)
    return bool(a_name and (_KIND.search(part) or _COMPANY_NAME.search(part)))


@functools.cache
def site_name(facility: str | None, city: str | None = None) -> str | None:
    """A study site's name without any doctor's. Running it again changes nothing."""
    if not facility or facility in KNOWN_PLACES:
        return facility
    city = _plain(city or "")
    whole = _SITE_NUMBER.sub("", _plain(facility)).rstrip()
    text = _blank_found_by_hand(whole)
    parts = _parts(text)
    honors = any(_INSTITUTION.search(text[a:b]) for a, b in parts)

    def is_a_doctor(part: str) -> bool:
        # Beside an institution, "Research Group Prof. Example" is one of its groups.
        a_group = honors and _KIND.search(part) and not _PRACTICE.search(part)
        return _names_a_doctor(part, city) and not a_group

    rest = [(a, b) for a, b in parts if not is_a_doctor(text[a:b])]
    alone = _ONLY_A_NAME.fullmatch(text)
    if (
        text == whole
        and len(rest) == len(parts)
        and not (alone and _could_be_a_name(alone[0], city))
        and not _names_a_doctor(text, city)
    ):
        return facility
    shown = ", ".join(facility[a:b] for a, b in rest if _says_what_it_is(text[a:b]))
    if shown:
        return shown if shown.count('"') % 2 == 0 else shown.replace('"', "")
    return DOCTORS_OFFICE if any(p.search(whole) for p in (_PRACTICE, _COMPANY, _KIND)) else None


if __name__ == "__main__":
    print(fingerprint(" ".join(sys.argv[1:])))
