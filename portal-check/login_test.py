"""Login test only. Signs in to both accounts, then signs out.

The logs of a public repository are public, so this prints only
account number and OK/FAILED. Never print page content or errors.
"""
import os
import sys

from playwright.sync_api import sync_playwright

URL = "https://panel.agico.com.pk"


def describe(page, response):
    """Show what loaded. Only call this BEFORE anything is typed."""
    print("HTTP status:", response.status if response else "none")
    print("Title:", page.title())
    print("Inputs:", page.locator("input").count())
    print("Page text:", page.locator("body").inner_text()[:600])


def test_account(browser, number):
    user = os.environ.get(f"AGICO_USER_{number}")
    password = os.environ.get(f"AGICO_PASS_{number}")
    if not user or not password:
        print(f"Account {number}: FAILED (secret missing)")
        return False

    context = browser.new_context()
    step = "open page"
    try:
        page = context.new_page()
        response = page.goto(URL, timeout=60000)
        step = "find form"
        password_box = page.locator("input[type=password]").first
        try:
            password_box.wait_for(timeout=60000)
        except Exception:
            describe(page, response)
            raise
        step = "fill form"
        user_box = page.locator(
            "input:not([type=password]):not([type=hidden])"
            ":not([type=checkbox]):not([type=radio])"
        ).first
        user_box.fill(user)
        password_box.fill(password)
        step = "sign in"
        page.get_by_role("button", name="Sign in").first.click()
        sign_out = page.get_by_role("button", name="Sign out")
        sign_out.wait_for(timeout=60000)
        sign_out.click()
        print(f"Account {number}: OK")
        return True
    except Exception as error:
        # Only the error type: the message can contain typed values.
        print(f"Account {number}: FAILED at '{step}' ({type(error).__name__})")
        return False
    finally:
        context.close()


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        results = [test_account(browser, n) for n in (1, 2)]
        browser.close()
    sys.exit(0 if all(results) else 1)


if __name__ == "__main__":
    main()
