#!/usr/bin/env python3
"""Memory khud seekhna: secret guard + certainty usool ki simulation.
Nakli misalein hain, koi asal secret nahi. C# snippet (memory-learn.cs.txt)
ke wohi patterns yahan aaine ki tarah rakhe hain taake laganay se pehle
verify ho jaye. Chalao: python3 verify_memory.py"""
import re, sys

def luhn(digits):
    s, alt = 0, False
    for ch in reversed(digits):
        d = int(ch)
        if alt:
            d *= 2
            if d > 9: d -= 9
        s += d; alt = not alt
    return s % 10 == 0

LABEL = re.compile(r"\b(password|passcode|passwd|pin|otp|cvv|cvc|api[\s_-]?key|access[\s_-]?token|auth[\s_-]?token|bearer|secret|private[\s_-]?key|seed[\s_-]?phrase|recovery[\s_-]?code)\b", re.I)
TOKEN = re.compile(r"(sk-(proj-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|AKIA[0-9A-Z]{16}|AIza[0-9A-Za-z_-]{20,}|xox[baprs]-[A-Za-z0-9-]{10,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,})")
IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?:[ ]?[A-Z0-9]{4}){3,7}(?:[ ]?[A-Z0-9]{1,3})?\b")
CARDISH = re.compile(r"\b(?:\d[ -]?){12,18}\d\b")
LONG_RANDOM = re.compile(r"^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z0-9_+/=-]{24,}$")

def secret_why(about, key, value):
    """None = save ho sakta hai; warna wajah ka code (secret khud kabhi nahi)."""
    text = f"{about} {key} {value}"
    if TOKEN.search(text): return "token"
    if IBAN.search(text.upper()): return "iban"
    for m in CARDISH.finditer(text):
        digits = re.sub(r"\D", "", m.group())
        if 13 <= len(digits) <= 19 and luhn(digits): return "card"
    if re.search(r"\b\d{12,19}\b", text): return "long-number"
    m = LABEL.search(text)
    if m:
        rest = text[m.end():]
        # label ke baad asal code/number ho to secret; sirf zikr ho to nahi
        if re.search(r"\d{3,}", rest) or re.search(r"[:=]\s*\S{4,}", rest) \
           or LABEL.fullmatch(key.strip()) or re.search(r"(\b(is|hai)\s+\S+|[:=]\s*\S+)", rest, re.I):
            return "labelled-secret"
    for tok in value.split():
        if LONG_RANDOM.match(tok.strip(".,;\"'")): return "token-like"
    return None

# (about, key, value, rukna chahiye?)
CASES = [
    # --- rukna chahiye (nakli misalein) ---
    ("Owner", "pin", "4821", True),
    ("Owner", "note", "mera pin 4821 hai", True),
    ("Owner", "card", "4242 4242 4242 4242", True),      # mashhoor test card
    ("Owner", "card", "4242-4242-4242-4242", True),
    ("Owner", "note", "card 5500 0055 5555 5559 hai", True),  # test Mastercard
    ("Owner", "otp", "otp 731905 aya tha", True),
    ("Owner", "api key", "sk-FAKEFAKEFAKEFAKE1234", True),
    ("Owner", "token", "ghp_FAKEFAKEFAKEFAKEFAKE1234", True),
    ("Owner", "note", "password: hunter2fake hai", True),
    ("Owner", "note", "mera password kuchbhi123 hai", True),
    ("Owner", "note", "bearer AbC123xYz987QwErTy456", True),
    ("Owner", "note", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4", True),
    ("Owner", "iban", "PK36SCBL0000001123456702", True),
    ("Owner", "note", "cvv 123 hai", True),
    # --- rukna NAHI chahiye (aam guftagu) ---
    ("Owner", "pasand", "chai bohat pasand hai", False),
    ("Owner", "routine", "raat ko der tak kaam karta hai", False),
    ("Owner", "project", "PC Agent par roz 3 ghante lagte hain", False),
    ("Owner", "note", "12 prompts wala blog likhna hai", False),
    ("Owner", "pasand", "code likhna acha lagta hai", False),
    ("Owner", "pasand", "Pinterest par design dekhna pasand hai", False),
    ("Owner", "mood pattern", "build fail ho to gussa ata hai", False),
    ("Owner", "note", "password manager istemal karna chahiye", False),
    ("Owner", "note", "2026 mein 574 prompts ho gaye", False),
    ("Owner", "aadat", "subah uth kar pehle phone dekhta hai", False),
]

def decide(kind, tainted, about_owner, overlap):
    """Certainty usool ka aaina: (certainty, confidence, origin, expiry_din, save?)"""
    if tainted and about_owner:
        return ("-", 0, "-", 0, False)            # tainted se owner fact kabhi nahi
    if tainted:
        return ("Assumed", 0.4, "External", 7, True)
    if kind == "stated" and overlap >= 0.5:
        return ("Confirmed", 1.0, "Owner", None, True)   # user khud kaha, code ne lafz milaye
    if kind == "stated":
        return ("Proposed", 0.75, "Model", 90, True)     # dawa hai, saboot nahi mila
    return ("Proposed", 0.6, "Model", 45, True)          # andaza: waqt ke saath khatam/pakka

DECIDE_CASES = [
    (("stated", False, True, 0.8),  ("Confirmed", 1.0, "Owner", None, True)),
    (("stated", False, True, 0.2),  ("Proposed", 0.75, "Model", 90, True)),
    (("inferred", False, True, 0.0), ("Proposed", 0.6, "Model", 45, True)),
    (("stated", True, True, 0.9),   ("-", 0, "-", 0, False)),
    (("inferred", True, False, 0.0), ("Assumed", 0.4, "External", 7, True)),
]

def main():
    fail = 0
    for about, key, value, should_block in CASES:
        why = secret_why(about, key, value)
        ok = (why is not None) == should_block
        fail += not ok
        print(f"{'PASS' if ok else 'FAIL'}  {'RUKA('+str(why)+')' if why else 'GUZRA':22} {key}: {value}")
    for args, want in DECIDE_CASES:
        got = decide(*args)
        ok = got == want
        fail += not ok
        print(f"{'PASS' if ok else 'FAIL'}  certainty {args} -> {got}")
    print(f"\n{len(CASES)+len(DECIDE_CASES)-fail}/{len(CASES)+len(DECIDE_CASES)} pass")
    return 1 if fail else 0

if __name__ == "__main__":
    sys.exit(main())
