//! The navigation lock. Pure code, no Tauri types, so it is unit-tested without a window.
//!
//! Rule: the window may only show `https://<SITE_HOST>/...` on the default port, with no user name or password in the address.
//! Everything else is handed to the default browser (only `http`, `https` and `mailto` are ever handed on).

use url::Url;

#[derive(Debug, PartialEq, Eq)]
pub enum Decision {
    /// Stay in the app window.
    Allow,
    /// Do not navigate; open this address in the default browser instead.
    OpenExternally,
    /// Do not navigate and do not open anything (for example `file:`, `javascript:`, `data:`).
    Block,
}

pub fn decide(url: &Url, site_host: &str) -> Decision {
    if is_site(url, site_host) {
        return Decision::Allow;
    }
    match url.scheme() {
        "https" | "http" | "mailto" => Decision::OpenExternally,
        _ => Decision::Block,
    }
}

fn is_site(url: &Url, site_host: &str) -> bool {
    url.scheme() == "https"
        && url.host_str().is_some_and(|h| h.eq_ignore_ascii_case(site_host))
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
}

#[cfg(test)]
mod tests {
    use super::*;

    const HOST: &str = "dua.duapharma.com";
    fn d(s: &str) -> Decision {
        decide(&Url::parse(s).unwrap(), HOST)
    }

    #[test]
    fn site_pages_stay_in_the_app() {
        assert_eq!(d("https://dua.duapharma.com/"), Decision::Allow);
        assert_eq!(d("https://dua.duapharma.com/index.html#/sales"), Decision::Allow);
        assert_eq!(d("https://DUA.duapharma.com/x?y=1"), Decision::Allow);
    }

    #[test]
    fn other_hosts_open_in_the_browser() {
        assert_eq!(d("https://example.com/"), Decision::OpenExternally);
        assert_eq!(d("https://accounts.google.com/o/oauth2"), Decision::OpenExternally);
        assert_eq!(d("mailto:someone@example.com"), Decision::OpenExternally);
        assert_eq!(d("http://dua.duapharma.com/"), Decision::OpenExternally);
    }

    #[test]
    fn look_alike_addresses_are_not_the_site() {
        assert_eq!(d("https://dua.duapharma.com.evil.test/"), Decision::OpenExternally);
        assert_eq!(d("https://evildua.duapharma.com/"), Decision::OpenExternally);
        assert_eq!(d("https://duapharma.com/"), Decision::OpenExternally);
        assert_eq!(d("https://dua.duapharma.com@evil.test/"), Decision::OpenExternally);
        assert_eq!(d("https://user:pw@dua.duapharma.com/"), Decision::OpenExternally);
        assert_eq!(d("https://dua.duapharma.com:8443/"), Decision::OpenExternally);
    }

    #[test]
    fn dangerous_schemes_do_nothing() {
        assert_eq!(d("file:///C:/Windows/System32/cmd.exe"), Decision::Block);
        assert_eq!(d("javascript:alert(1)"), Decision::Block);
        assert_eq!(d("data:text/html,hello"), Decision::Block);
        assert_eq!(d("ms-msdt:/id"), Decision::Block);
        assert_eq!(d("about:blank"), Decision::Block);
    }
}
