"""Check claim status in both portal accounts and save it to Supabase.

The portal is only read: sign in, search, sign out. No names or claim
numbers are printed; public repository logs are public. Claim records are not changed; results go to agico_portal_status.
"""
import json
import os
import re
import sys
import time
from collections import Counter
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from urllib.request import Request, urlopen

from playwright.sync_api import sync_playwright

URL = "https://panel.agico.com.pk"
SUPABASE = "https://sdsynzsflubdxnelgthh.supabase.co"
# Publishable key: public by design. Access is controlled by CHECK_KEY.
API_KEY = "sb_publishable_F5kuTbAAFbn6hbCGBrv7LQ_yhKicdkX"
LISTS = (("completed", "#/completed-bills"), ("pending", "#/pending-bills"))
BATCH = 20


class Failed(Exception):
    pass


# What is being done now, so a failed run says where it stopped. Fixed words only.
STEP = ["start"]


def step(text):
    STEP[0] = text
    print(text, flush=True)


def sign_in(browser, number):
    context = browser.new_context(viewport={"width": 412, "height": 915})
    page = context.new_page()
    page.set_default_timeout(45000)
    step(f"Account {number}: opening portal")
    # "commit" is the first answer from the server; the form is waited for separately.
    response = page.goto(URL, timeout=60000, wait_until="commit")
    print(f"  portal answered, HTTP {response.status if response else 'none'}")
    step(f"Account {number}: waiting for the sign-in form")
    password_box = page.locator("input[type=password]").first
    password_box.wait_for(timeout=90000)
    step(f"Account {number}: signing in")
    page.locator(
        "input:not([type=password]):not([type=hidden])"
        ":not([type=checkbox]):not([type=radio])"
    ).first.fill(os.environ[f"AGICO_USER_{number}"])
    password_box.fill(os.environ[f"AGICO_PASS_{number}"])
    page.get_by_role("button", name="Sign in").first.click()
    page.get_by_role("button", name="Sign out").wait_for()
    return context, page


def field(text, label):
    match = re.search(
        r"^[ \t]*" + label + r"[ \t]*\n\s*([^\n]+)", text, re.I | re.M
    )
    return match.group(1).strip() if match else None


def database(function, **arguments):
    request = Request(
        f"{SUPABASE}/rest/v1/rpc/{function}",
        data=json.dumps({"p_key": os.environ["CHECK_KEY"], **arguments}).encode(),
        headers={"apikey": API_KEY, "Content-Type": "application/json"},
    )
    with urlopen(request, timeout=60) as response:
        return json.load(response)


def settle(page):
    """Wait for the page to go quiet, but carry on if it keeps calling the server."""
    try:
        page.wait_for_load_state("networkidle", timeout=15000)
    except Exception:
        print("  page still busy, continuing")
    page.wait_for_timeout(3000)


def date_filters(query):
    """Date values the portal added to the search by itself. Nothing else is shown."""
    return [v[:10] for _, v in query if re.match(r"\d{4}-\d{2}-\d{2}|\d{2}/\d{2}/\d{4}", v)]


def capture_search(page, route, claim, where):
    """Search once on screen and keep the request the portal made."""
    step(f"{where}: opening list")
    page.evaluate("h => { location.hash = h }", route)
    page.wait_for_url("**" + route + "*")
    settle(page)
    step(f"{where}: typing in the search box")
    label = "//*[normalize-space(text())='Claim reference']"
    page.locator(
        f"xpath=({label}/descendant::input | {label}/following::input)[1]"
    ).first.fill(claim)

    def matches(response):
        url = urlsplit(response.url)
        return url.path.endswith("/api/claims") and claim in [
            v for _, v in parse_qsl(url.query)
        ]

    step(f"{where}: waiting for the search result")
    with page.expect_response(matches) as waiting:
        page.get_by_role("button", name="Apply filters").click()
    request = waiting.value.request
    parts = urlsplit(request.url)
    query = parse_qsl(parts.query, keep_blank_values=True)
    keys = [k for k, v in query if v == claim]
    if "policy" in keys:
        raise Failed("number went into the policy box")
    print(f"{where}: ready, date filter {date_filters(query) or 'none'}")
    headers = {k: v for k, v in request.headers.items() if not k.startswith(":")}
    return parts, query, keys[0], headers


class Account:
    def __init__(self, browser, number, probe):
        self.browser, self.number, self.probe = browser, number, probe
        self.context = None
        self.open()

    def open(self):
        """Sign in and prepare both searches. One more try if the portal is slow."""
        for attempt in (1, 2):
            if self.context:
                self.context.close()
                self.context = None
            try:
                self.context, page = sign_in(self.browser, self.number)
                self.searches = {
                    n: capture_search(page, r, self.probe, f"Account {self.number} {n}")
                    for n, r in LISTS
                }
                return
            except Exception as error:
                print(f"Failed at '{STEP[0]}' ({type(error).__name__}), try {attempt} of 2")
                if attempt == 2:
                    raise
                time.sleep(20)

    def search(self, name, claim):
        for attempt in range(3):
            parts, query, key, headers = self.searches[name]
            changed = [(k, claim if k == key else v) for k, v in query]
            url = urlunsplit(parts._replace(query=urlencode(changed)))
            response = self.context.request.get(url, headers=headers, timeout=45000)
            if response.ok:
                return [
                    item for item in response.json()["items"]
                    if str(item.get("reference", "")).startswith(claim)
                ]
            if response.status == 429:
                time.sleep(30)
            else:
                self.open()
        raise Failed(f"search returned {response.status}")


def amount(value):
    text = re.sub(r"[^0-9.\-]", "", str(value if value is not None else ""))
    try:
        return float(text)
    except ValueError:
        return None


def text_or_none(value):
    return None if value in (None, "") else str(value)


def lookup(accounts, claim):
    for account in accounts:
        for name, _ in LISTS:
            items = account.search(name, claim)
            if not items:
                continue
            item = max(items, key=lambda i: amount(i.get("revision")) or 0)
            status = item.get("status") or item.get("billStatusLabel")
            return {
                "claim_no": claim,
                "portal_account": account.number,
                "portal_list": name,
                "portal_status": "Pending bill" if name == "pending" else str(status),
                "status_raw": text_or_none(item.get("status")),
                "bill_status_raw": text_or_none(item.get("billStatus")),
                "approved_amount": amount(item.get("approvedAmount")),
                "bill_amount": amount(item.get("billAmount")),
                "paid_amount": amount(item.get("paidAmount")),
                "cheque_no": text_or_none(item.get("chequeNo")),
                "bunch_no": text_or_none(item.get("bunchNo")),
            }
    return {"claim_no": claim, "portal_status": "Not found"}


def requested():
    """CLAIMS, or what was typed in the run form. The run form is read from the event file."""
    wanted = os.environ.get("CLAIMS", "").strip()
    path = os.environ.get("GITHUB_EVENT_PATH")
    if not wanted and path:
        with open(path, encoding="utf-8") as event:
            wanted = str((json.load(event).get("inputs") or {}).get("claims") or "").strip()
    return wanted or "open"


def main():
    wanted = requested()
    if wanted.lower() == "open":
        claims = database("agico_checker_open_claims")
        if not claims:
            print("No open claims to check")
            return
    elif wanted.lower() == "all":
        claims = database("agico_checker_claims")
    else:
        claims = [c.strip().upper() for c in wanted.split(",")]
    claims = [c for c in claims if re.fullmatch(r"[0-9A-Z]{8,20}", c)]
    if not claims:
        sys.exit("No valid claim numbers")
    print(f"Claims to check: {len(claims)}")

    totals, batch, errors, saved, in_a_row = Counter(), [], 0, 0, 0
    with sync_playwright() as p:
        browser = p.chromium.launch()
        # Both accounts must work, or 'Not found' could not be trusted.
        accounts = [Account(browser, n, claims[0]) for n in (1, 2)]
        for index, claim in enumerate(claims, 1):
            try:
                row = lookup(accounts, claim)
                batch.append(row)
                totals[row["portal_status"]] += 1
                in_a_row = 0
            except Exception as error:
                errors += 1
                in_a_row += 1
                print(f"Claim #{index}: not checked ({type(error).__name__})")
                if in_a_row >= 10:
                    print("Stopping: 10 errors in a row")
                    break
            if batch and (len(batch) >= BATCH or index == len(claims)):
                saved += database("agico_checker_save", p_rows=batch)
                batch = []
                print(f"Checked {index} of {len(claims)}, saved {saved}")
            time.sleep(0.5)
        if batch:
            saved += database("agico_checker_save", p_rows=batch)
        browser.close()

    print(f"Saved: {saved}. Errors: {errors}")
    for status, count in totals.most_common():
        print(f"  {status}: {count}")
    sys.exit(1 if errors else 0)


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        # Only the error type: see the note at the top.
        sys.exit(f"Stopped: {type(error).__name__}")
