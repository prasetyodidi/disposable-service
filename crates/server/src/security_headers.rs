//! Security headers for static HTML pages.
//!
//! `security_headers` adds `Content-Security-Policy`, `X-Content-Type-Options`
//! and `Referrer-Policy` to responses whose `Content-Type` is `text/html`.
//! Every other response (JSON API, SSE, assets, plain text) is left untouched.

use axum::body::Body;
use axum::extract::State;
use axum::http::{header, HeaderName, HeaderValue};
use axum::response::Response;
use std::path::Path;
use std::sync::Arc;

const CSP_HASHES_FILE: &str = "csp-hashes.json";

#[derive(Debug, Clone)]
pub struct CspConfig {
    /// Full `Content-Security-Policy` value, built once at startup.
    pub header_value: HeaderValue,
}

/// True for `sha256-<base64>` (standard alphabet, up to two `=` padding chars).
fn is_valid_hash(s: &str) -> bool {
    let Some(b64) = s.strip_prefix("sha256-") else {
        return false;
    };
    let body = b64.trim_end_matches('=');
    let padding = b64.len() - body.len();
    !body.is_empty()
        && padding <= 2
        && body
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/')
}

impl CspConfig {
    /// Builds the policy from `<dir>/csp-hashes.json` (array of `"sha256-..."`).
    /// A missing or malformed file yields `script-src 'self'` only; entries not
    /// matching `sha256-<base64>` are dropped. Never panics, never logs content.
    pub fn from_static_dir(dir: &Path) -> Self {
        let path = dir.join(CSP_HASHES_FILE);
        let hashes: Vec<String> = match std::fs::read_to_string(&path) {
            Ok(raw) => match serde_json::from_str::<Vec<serde_json::Value>>(&raw) {
                Ok(items) => items
                    .into_iter()
                    .filter_map(|v| match v {
                        serde_json::Value::String(s) if is_valid_hash(&s) => Some(s),
                        _ => None,
                    })
                    .collect(),
                Err(_) => {
                    tracing::warn!("{CSP_HASHES_FILE} is not a valid JSON array; using script-src 'self' only");
                    Vec::new()
                }
            },
            Err(_) => {
                tracing::warn!("{CSP_HASHES_FILE} not readable; using script-src 'self' only");
                Vec::new()
            }
        };
        Self::from_hashes(&hashes)
    }

    fn from_hashes(hashes: &[String]) -> Self {
        let mut script_src = String::from("script-src 'self'");
        for h in hashes {
            script_src.push_str(" '");
            script_src.push_str(h);
            script_src.push('\'');
        }
        let policy = format!(
            "default-src 'self'; {script_src}; connect-src 'self'; img-src 'self' blob: data:; \
             object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
        );
        // Only ASCII from validated hashes and constants: always a valid header value.
        let header_value = HeaderValue::from_str(&policy)
            .unwrap_or_else(|_| HeaderValue::from_static("default-src 'self'"));
        Self { header_value }
    }
}

fn is_html(resp: &Response<Body>) -> bool {
    resp.headers()
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .map(|v| {
            let essence = v.split(';').next().unwrap_or("").trim();
            essence.eq_ignore_ascii_case("text/html")
        })
        .unwrap_or(false)
}

/// `map_response_with_state` handler; see module docs.
pub async fn security_headers(State(csp): State<Arc<CspConfig>>, mut resp: Response) -> Response {
    if is_html(&resp) {
        let h = resp.headers_mut();
        h.insert(header::CONTENT_SECURITY_POLICY, csp.header_value.clone());
        h.insert(
            HeaderName::from_static("x-content-type-options"),
            HeaderValue::from_static("nosniff"),
        );
        h.insert(
            header::REFERRER_POLICY,
            HeaderValue::from_static("no-referrer"),
        );
    }
    resp
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::body::to_bytes;
    use axum::extract::Request;
    use axum::http::StatusCode;
    use axum::middleware::{map_request, map_response_with_state};
    use axum::routing::get;
    use axum::{Json, Router};
    use tower::ServiceExt;
    use tower_http::services::{ServeDir, ServeFile};

    const HASH_A: &str = "sha256-abcDEF123+/abcDEF123+/abcDEF123+/abcDEF1234=";
    const HASH_B: &str = "sha256-ZZZZ0000yyyy1111xxxx2222wwww3333vvvv4444uuu=";
    const PAGES: [&str; 9] = [
        "/", "/pandoc", "/monitor", "/scrubber", "/redactor", "/pdf-to-markdown", "/login",
        "/setup", "/watermark",
    ];

    fn site(hashes_json: Option<&str>) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path();
        std::fs::write(p.join("index.html"), "<html>index</html>").unwrap();
        for name in PAGES.iter().skip(1) {
            let f = format!("{}.html", name.trim_start_matches('/'));
            std::fs::write(p.join(f), "<html>page</html>").unwrap();
        }
        std::fs::create_dir_all(p.join("_astro")).unwrap();
        std::fs::write(p.join("_astro/app.js"), "console.log(1)").unwrap();
        std::fs::write(p.join("_astro/site.css"), "body{}").unwrap();
        std::fs::write(p.join("favicon.svg"), "<svg xmlns=\"http://www.w3.org/2000/svg\"/>").unwrap();
        if let Some(j) = hashes_json {
            std::fs::write(p.join(CSP_HASHES_FILE), j).unwrap();
        }
        dir
    }

    fn app(dir: &Path, with_middleware: bool) -> Router {
        let root = dir.to_path_buf();
        // Same clean-URL rewrite as main.rs: `/pandoc` -> `/pandoc.html`.
        let rewrite = move |mut req: Request| {
            let root = root.clone();
            async move {
                let path = req.uri().path().to_string();
                let rel = path.trim_start_matches('/');
                if !rel.is_empty()
                    && !rel.rsplit('/').next().unwrap_or("").contains('.')
                    && root.join(format!("{rel}.html")).is_file()
                {
                    *req.uri_mut() = format!("/{rel}.html").parse().unwrap();
                }
                req
            }
        };
        let serve = ServeDir::new(dir).not_found_service(ServeFile::new(dir.join("index.html")));
        let router = Router::new()
            .route(
                "/api/auth/status",
                get(|| async { Json(serde_json::json!({"configured": true})) }),
            )
            .fallback_service(serve)
            .layer(map_request(rewrite));
        if with_middleware {
            let csp = Arc::new(CspConfig::from_static_dir(dir));
            router.layer(map_response_with_state(csp, security_headers))
        } else {
            router
        }
    }

    async fn get_resp(app: &Router, uri: &str) -> Response {
        app.clone()
            .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
            .await
            .unwrap()
    }

    fn hv<'a>(r: &'a Response, name: &str) -> Option<&'a str> {
        r.headers().get(name).and_then(|v| v.to_str().ok())
    }

    #[tokio::test]
    async fn html_pages_get_full_headers_and_identical_csp() {
        let json = format!("[\"{HASH_A}\", \"{HASH_B}\"]");
        let dir = site(Some(&json));
        let app = app(dir.path(), true);
        let mut seen: Vec<String> = Vec::new();
        for page in PAGES {
            let r = get_resp(&app, page).await;
            assert_eq!(r.status(), StatusCode::OK, "{page}");
            let csp = hv(&r, "content-security-policy").expect(page).to_string();
            for d in [
                "default-src 'self'",
                "connect-src 'self'",
                "img-src 'self' blob: data:",
                "object-src 'none'",
                "base-uri 'none'",
                "frame-ancestors 'none'",
                "form-action 'self'",
            ] {
                assert!(csp.contains(d), "{page}: missing {d}");
            }
            assert!(csp.contains(&format!("script-src 'self' '{HASH_A}' '{HASH_B}'")));
            assert!(!csp.contains("unsafe-eval"));
            assert!(!csp.contains("unsafe-inline"));
            assert!(!csp.contains("report-uri") && !csp.contains("report-to"));
            assert_eq!(hv(&r, "x-content-type-options"), Some("nosniff"), "{page}");
            assert_eq!(hv(&r, "referrer-policy"), Some("no-referrer"), "{page}");
            seen.push(csp);
        }
        assert!(seen.windows(2).all(|w| w[0] == w[1]));
    }

    #[tokio::test]
    async fn non_html_assets_unchanged_and_without_csp() {
        let dir = site(Some(&format!("[\"{HASH_A}\"]")));
        let plain = app(dir.path(), false);
        let with = app(dir.path(), true);
        for uri in ["/favicon.svg", "/_astro/app.js", "/_astro/site.css"] {
            let a = get_resp(&plain, uri).await;
            let b = get_resp(&with, uri).await;
            assert_eq!(a.status(), b.status(), "{uri}");
            assert_eq!(hv(&a, "content-type"), hv(&b, "content-type"), "{uri}");
            assert!(hv(&b, "content-type").is_some());
            assert!(b.headers().get("content-security-policy").is_none(), "{uri}");
            assert!(b.headers().get("referrer-policy").is_none(), "{uri}");
            assert!(b.headers().get("x-content-type-options").is_none(), "{uri}");
        }
    }

    #[tokio::test]
    async fn json_api_has_no_csp() {
        let dir = site(Some(&format!("[\"{HASH_A}\"]")));
        let r = get_resp(&app(dir.path(), true), "/api/auth/status").await;
        assert_eq!(r.status(), StatusCode::OK);
        assert!(hv(&r, "content-type").unwrap().starts_with("application/json"));
        assert!(r.headers().get("content-security-policy").is_none());
        let body = to_bytes(r.into_body(), 1024).await.unwrap();
        assert_eq!(&body[..], br#"{"configured":true}"#);
    }

    #[tokio::test]
    async fn missing_hashes_file_falls_back_to_self_only() {
        let dir = site(None);
        let r = get_resp(&app(dir.path(), true), "/watermark").await;
        assert_eq!(r.status(), StatusCode::OK);
        let csp = hv(&r, "content-security-policy").unwrap();
        assert!(csp.contains("script-src 'self';"), "{csp}");
        assert!(!csp.contains("sha256-"));
    }

    #[test]
    fn broken_json_and_invalid_entries_are_dropped() {
        for raw in ["{not json", "{\"a\":1}", "\"sha256-abc\"", ""] {
            let dir = site(Some(raw));
            let c = CspConfig::from_static_dir(dir.path());
            let v = c.header_value.to_str().unwrap();
            assert!(v.contains("script-src 'self';"), "{raw}: {v}");
        }
        let json = format!(
            "[\"{HASH_A}\", 42, null, \"sha1-abc\", \"sha256-\", \"sha256-a b\", \"sha256-ab'cd\", \"sha256-a===\", \"{HASH_B}\"]"
        );
        let dir = site(Some(&json));
        let c = CspConfig::from_static_dir(dir.path());
        let v = c.header_value.to_str().unwrap();
        assert!(v.contains(&format!("script-src 'self' '{HASH_A}' '{HASH_B}';")), "{v}");
        assert_eq!(v.matches("sha").count(), 2);
    }

    #[tokio::test]
    async fn unknown_path_stays_404() {
        let dir = site(Some(&format!("[\"{HASH_A}\"]")));
        let r = get_resp(&app(dir.path(), true), "/does-not-exist.png").await;
        assert_eq!(r.status(), StatusCode::NOT_FOUND);
        if hv(&r, "content-type").map_or(false, |t| t.starts_with("text/html")) {
            assert!(r.headers().get("content-security-policy").is_some());
        } else {
            assert!(r.headers().get("content-security-policy").is_none());
        }
    }

    #[tokio::test]
    async fn html_content_type_with_charset_is_detected() {
        let csp = Arc::new(CspConfig::from_static_dir(Path::new("/nonexistent-dir-xyz")));
        let router = Router::new()
            .route(
                "/h",
                get(|| async { ([(header::CONTENT_TYPE, "text/html; charset=utf-8")], "x") }),
            )
            .route(
                "/u",
                get(|| async { ([(header::CONTENT_TYPE, "TEXT/HTML;charset=UTF-8")], "x") }),
            )
            .route("/t", get(|| async { ([(header::CONTENT_TYPE, "text/plain")], "x") }))
            .route("/n", get(|| async { "no content type? plain" }))
            .layer(map_response_with_state(csp, security_headers));
        for p in ["/h", "/u"] {
            let r = get_resp(&router, p).await;
            assert!(r.headers().get("content-security-policy").is_some(), "{p}");
        }
        for p in ["/t", "/n"] {
            let r = get_resp(&router, p).await;
            assert!(r.headers().get("content-security-policy").is_none(), "{p}");
        }
    }
}
