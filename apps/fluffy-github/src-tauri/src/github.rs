//! Everything read from or written to GitHub goes through the `gh` CLI, which owns the login.

use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::RwLock,
};

/// The `gh` the user chose in the settings.
static CHOSEN: RwLock<Option<PathBuf>> = RwLock::new(None);

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PullRequest {
    pub number: u64,
    pub title: String,
    pub url: String,
    pub is_draft: bool,
    /// OPEN, MERGED or CLOSED.
    pub state: String,
    /// APPROVED, CHANGES_REQUESTED or REVIEW_REQUIRED; none where the repository requires no review.
    pub review_decision: Option<String>,
    pub viewer_latest_review: Option<Review>,
    /// I wrote something: a comment, a review with text, or a comment on a line.
    pub viewer_commented: bool,
    pub created_at: String,
    pub updated_at: String,
    pub head_ref_oid: String,
    pub author: Author,
    pub repository: Repository,
}

/// My own last review: APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED or PENDING.
#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Review {
    pub state: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Author {
    pub login: String,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Repository {
    pub name_with_owner: String,
}

const FIELDS: &str = "... on PullRequest {
  number title url isDraft state reviewDecision createdAt updatedAt headRefOid
  author { login } repository { nameWithOwner } viewerLatestReview { state }
  comments(last: 100) { nodes { viewerDidAuthor } }
  reviews(last: 100) { nodes { viewerDidAuthor body comments { totalCount } } }
}";

/// Every open pull request that asks for my review, and those finished or reviewed by me since `since`
/// (ISO 8601), latest first. GitHub drops a request once I review it, so those need a search of their own.
pub fn review_requests(since: &str) -> Result<Vec<PullRequest>, String> {
    let searches = [
        "is:open review-requested:@me".to_owned(),
        format!("is:closed review-requested:@me updated:>={since}"),
        format!("reviewed-by:@me updated:>={since}"),
    ];
    let found: Result<Vec<_>, String> = std::thread::scope(|scope| {
        let running: Vec<_> = searches
            .iter()
            .map(|query| scope.spawn(move || search(query)))
            .collect();
        running
            .into_iter()
            .map(|thread| {
                thread
                    .join()
                    .map_err(|_| "검색이 중단됐습니다.".to_owned())?
            })
            .collect()
    });
    Ok(merge(found?))
}

fn merge(found: Vec<Vec<PullRequest>>) -> Vec<PullRequest> {
    let mut pulls = found.concat();
    pulls.sort_by(|a, b| (&b.updated_at, &a.url).cmp(&(&a.updated_at, &b.url)));
    pulls.dedup_by(|a, b| a.url == b.url);
    pulls
}

// `gh search prs` does not tell whether a pull request was approved.
fn search(query: &str) -> Result<Vec<PullRequest>, String> {
    pulls(
        &format!(
            "query($q: String!, $endCursor: String) {{
              search(query: $q, type: ISSUE, first: 100, after: $endCursor) {{
                pageInfo {{ hasNextPage endCursor }}
                nodes {{ {FIELDS} }}
              }}
            }}"
        ),
        &format!("q=is:pr archived:false sort:updated-desc {query}"),
        ".data.search.nodes[]",
    )
}

/// One pull request, which need not be in the list.
pub fn pull(url: &str) -> Result<PullRequest, String> {
    pulls(
        &format!("query($url: URI!) {{ resource(url: $url) {{ {FIELDS} }} }}"),
        &format!("url={url}"),
        ".data.resource",
    )?
    .pop()
    .ok_or_else(|| "PR을 찾지 못했습니다.".into())
}

fn pulls(query: &str, variable: &str, nodes: &str) -> Result<Vec<PullRequest>, String> {
    let found = gh(&[
        "api",
        "graphql",
        "--paginate",
        "-f",
        &format!("query={query}"),
        "-f",
        variable,
        "--jq",
        // The author of a deleted account is null.
        &format!(
            r#"{nodes} | select(.url) | .author //= {{login: "ghost"}}
              | .viewerCommented = any(.comments.nodes[], (.reviews.nodes[] | select(.body != "" or .comments.totalCount > 0)); .viewerDidAuthor)
              | del(.comments, .reviews)"#
        ),
    ])?;
    serde_json::Deserializer::from_str(&found)
        .into_iter()
        .collect::<Result<_, _>>()
        .map_err(|error| format!("gh의 응답을 읽지 못했습니다: {error}"))
}

/// The files a pull request changes, each with its part of the diff. Unlike `gh pr diff`, this
/// also answers for more than 300 files.
pub fn files(url: &str) -> Result<Vec<serde_json::Value>, String> {
    let found = gh(&[
        "api",
        "--paginate",
        &format!("{}/files?per_page=100", api_path(url)?),
        "--jq",
        ".[] | {path: .filename, from: .previous_filename, status, additions, deletions, patch}",
    ])?;
    serde_json::Deserializer::from_str(&found)
        .into_iter()
        .collect::<Result<_, _>>()
        .map_err(|error| format!("gh의 응답을 읽지 못했습니다: {error}"))
}

/// Approves the commit `head`, unless a newer one was pushed since the user looked.
pub fn approve(url: &str, head: &str) -> Result<PullRequest, String> {
    let path = api_path(url)?;
    let mut before = pull(url)?;
    if before.head_ref_oid != head {
        return Err("그사이 새 커밋이 올라왔습니다. 갱신해서 다시 확인한 뒤 승인하세요.".into());
    }
    gh(&[
        "api",
        "--silent",
        "--method=POST",
        &format!("{path}/reviews"),
        "-f",
        "event=APPROVE",
        "-f",
        &format!("commit_id={head}"),
    ])?;
    // It is approved now, even if reading it again fails.
    before.viewer_latest_review = Some(Review {
        state: "APPROVED".into(),
    });
    Ok(pull(url).unwrap_or(before))
}

/// A part of a GitHub address that cannot change what the address means.
fn is_name(part: &str) -> bool {
    !part.trim_matches('.').is_empty()
        && part
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))
}

/// Where GitHub's REST API keeps a pull request.
fn api_path(url: &str) -> Result<String, String> {
    let parts: Vec<_> = url
        .strip_prefix("https://github.com/")
        .unwrap_or_default()
        .split('/')
        .collect();
    match parts[..] {
        [owner, repository, "pull", number]
            if is_name(owner) && is_name(repository) && number.parse::<u64>().is_ok() =>
        {
            Ok(format!("repos/{owner}/{repository}/pulls/{number}"))
        }
        _ => Err(format!("PR 주소가 아닙니다: {url}")),
    }
}

/// `repository` is "owner/name".
fn check_repository(repository: &str) -> Result<(), String> {
    match repository.split('/').collect::<Vec<_>>()[..] {
        [owner, name] if is_name(owner) && is_name(name) => Ok(()),
        _ => Err(format!("owner/name 꼴의 저장소가 아닙니다: {repository}")),
    }
}

/// Where GitHub's REST API keeps a file or a folder, at a branch or a commit.
fn code_path(repository: &str, path: &str, at: Option<&str>) -> Result<String, String> {
    check_repository(repository)?;
    let mut url = tauri::Url::parse("https://api.github.com").map_err(|error| error.to_string())?;
    url.path_segments_mut()
        .map_err(|_| "주소를 만들지 못했습니다.")?
        .extend(["repos"])
        .extend(repository.split('/'))
        .extend(["contents"])
        .extend(path.split('/').filter(|part| !part.is_empty()));
    if let Some(at) = at {
        url.query_pairs_mut().append_pair("ref", at);
    }
    let address = url.as_str();
    Ok(address["https://api.github.com/".len()..].to_owned())
}

/// The names in a folder, or a file's lines from `from` on, each with its number.
pub fn code(repository: &str, path: &str, at: Option<&str>, from: usize) -> Result<String, String> {
    let found = gh(&[
        "api",
        &code_path(repository, path, at)?,
        "--jq",
        r#"if type == "array" then .[] | "\(.type) \(.path)"
          elif .encoding == "base64" then .content | gsub("\n"; "") | @base64d
          else "(파일이 아니거나 1MB가 넘어 읽지 못했습니다.)" end"#,
    ])?;
    let lines: Vec<_> = found
        .lines()
        .enumerate()
        .skip(from.saturating_sub(1))
        .map(|(index, line)| format!("{} {line}", index + 1))
        .collect();
    Ok(cut(&lines.join("\n"), 36_000))
}

/// The files that contain a text, on the default branch, with the lines around it.
pub fn search_code(repository: &str, text: &str) -> Result<String, String> {
    check_repository(repository)?;
    let found = gh(&[
        "api",
        "--method=GET",
        "search/code",
        "-H",
        "Accept: application/vnd.github.text-match+json",
        "-f",
        &format!("q={text} repo:{repository}"),
        "-f",
        "per_page=30",
        "--jq",
        r###""\(.total_count) files", (.items[] | "## \(.path)", (.text_matches[]?.fragment))"###,
    ])?;
    Ok(cut(&found, 24_000))
}

// The raw JSON is mostly IDs and links. A running check has an empty conclusion.
const DETAILS: &str = r#"{branch: "\(.headRefName) → \(.baseRefName)", labels: [.labels[].name],
  additions, deletions, changedFiles, mergeable, reviewDecision,
  checks: [.statusCheckRollup[] | {name: (.name // .context), result: ((.conclusion | select(. != "")) // .state // .status // "")}],
  files: [.files[] | {path, additions, deletions}],
  body: .body[:BODY],
  reviews: [.reviews[] | {author: (.author.login // "ghost"), at: .submittedAt, state, body: .body[:COMMENT]}],
  comments: [.comments[] | {author: (.author.login // "ghost"), at: .createdAt, body: .body[:COMMENT]}]}"#;

/// A pull request's description, files, checks and discussion as JSON, with long texts cut.
pub fn details(url: &str, body: usize, comment: usize) -> Result<String, String> {
    let filter = DETAILS
        .replace("BODY", &body.to_string())
        .replace("COMMENT", &comment.to_string());
    gh(&[
        "pr",
        "view",
        url,
        "--json=body,baseRefName,headRefName,additions,deletions,changedFiles,files,labels,reviewDecision,mergeable,statusCheckRollup,reviews,comments",
        "--jq",
        &filter,
    ])
}

/// The image tags of the description and the discussion as GitHub shows them, with addresses that load.
pub fn images(url: &str) -> Result<String, String> {
    gh(&[
        "api",
        "graphql",
        "-f",
        "query=query($url: URI!) { resource(url: $url) { ... on PullRequest {
          bodyHTML comments(last: 100) { nodes { bodyHTML } } reviews(last: 100) { nodes { bodyHTML } }
        } } }",
        "-f",
        &format!("url={url}"),
        "--jq",
        r#".. | .bodyHTML? // empty | scan("<img [^>]*>")"#,
    ])
}

/// The details and the diff as text for the agent, or one file's part of the diff. Agents cut long tool
/// answers, so it is kept short.
pub fn read(url: &str, file: Option<&str>) -> Result<String, String> {
    if let Some(file) = file {
        let found = files(url)?.into_iter().find(|found| found["path"] == file);
        let found = found.ok_or("이 PR이 바꾸지 않는 파일입니다.")?;
        let patch = found["patch"].as_str();
        return Ok(cut(
            patch.unwrap_or("(너무 크거나 글이 아니라 diff가 없음)"),
            60_000,
        ));
    }
    let details = details(url, 8_000, 1_500)?;
    let diff = gh(&["pr", "diff", url]).unwrap_or_else(|error| format!("(diff 없음: {error})"));
    Ok(format!(
        "## details\n{}\n\n## diff\n{}",
        cut(&details, 24_000),
        cut(&diff, 36_000)
    ))
}

fn cut(text: &str, limit: usize) -> String {
    match text.char_indices().nth(limit) {
        Some((end, _)) => format!(
            "{}\n(앞 {limit}자만 표시. 나머지는 read_pull_request의 file이나 read_code로 읽으세요.)",
            &text[..end]
        ),
        None => text.to_owned(),
    }
}

/// An app started from Finder does not get the shell's PATH.
fn search_path() -> String {
    format!(
        "/opt/homebrew/bin:/usr/local/bin:{}",
        std::env::var("PATH").unwrap_or_default()
    )
}

/// The `gh` that is used unless the user chose another.
pub fn find_gh() -> Option<PathBuf> {
    std::env::split_paths(&search_path())
        .map(|dir| dir.join("gh"))
        .find(|path| path.is_file())
}

/// Uses this `gh` from now on, or the one found if none is given.
pub fn use_gh(path: Option<PathBuf>) {
    *CHOSEN.write().unwrap() = path;
}

/// Whether the file is a `gh` that runs.
pub fn check_gh(path: &Path) -> Result<(), String> {
    if !path.is_absolute() {
        return Err("/로 시작하는 절대 경로를 적으세요.".into());
    }
    let output = Command::new(path)
        .arg("--version")
        .stdin(Stdio::null())
        .output()
        .map_err(|error| format!("{}: 실행하지 못했습니다. ({error})", path.display()))?;
    if output.status.success() && output.stdout.starts_with(b"gh version ") {
        Ok(())
    } else {
        Err(format!("{}: gh가 아닙니다.", path.display()))
    }
}

fn gh(args: &[&str]) -> Result<String, String> {
    let chosen = CHOSEN.read().unwrap().clone();
    let output = Command::new(chosen.unwrap_or_else(|| "gh".into()))
        .args(args)
        .env("PATH", search_path())
        .env("GH_PROMPT_DISABLED", "1")
        .stdin(Stdio::null())
        .output()
        .map_err(|error| {
            format!("gh를 실행하지 못했습니다. 설치했는지, 설정의 gh 경로가 맞는지 확인하세요. ({error})")
        })?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_owned());
    }
    String::from_utf8(output.stdout).map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_pull_request_found_twice_is_listed_once_and_the_latest_comes_first() {
        let pull = |number: u64, updated_at: &str| -> PullRequest {
            serde_json::from_value(serde_json::json!({
                "number": number, "title": "t", "url": format!("https://x/{number}"), "isDraft": false,
                "state": "OPEN", "reviewDecision": null, "viewerLatestReview": {"state": "APPROVED"}, "viewerCommented": false,
                "createdAt": updated_at, "updatedAt": updated_at, "headRefOid": "abc", "author": {"login": "kim"}, "repository": {"nameWithOwner": "a/b"},
            }))
            .unwrap()
        };
        let day = "2026-12-28T00:00:00Z";
        let merged = merge(vec![
            vec![pull(1, "2026-12-27T00:00:00Z"), pull(2, day)],
            vec![pull(3, day), pull(2, day)],
        ]);
        let numbers: Vec<_> = merged.iter().map(|pull| pull.number).collect();
        assert_eq!(numbers, [2, 3, 1]);
    }

    #[test]
    fn only_a_pull_request_address_becomes_an_api_path() {
        assert_eq!(
            api_path("https://github.com/acme/my.app/pull/12").unwrap(),
            "repos/acme/my.app/pulls/12"
        );
        for url in [
            "https://github.com/acme/app/issues/12",
            "https://github.com/acme/../pull/12",
            "https://github.com/acme/app/pull/12/files",
            "https://github.com/acme/app?x=/pull/12",
            "https://example.com/acme/app/pull/12",
        ] {
            assert!(api_path(url).is_err(), "{url}");
        }
    }

    #[test]
    fn code_is_read_from_the_named_repository_only() {
        assert_eq!(
            code_path("acme/app", "/src/한 글?.ts", Some("feat/a&b")).unwrap(),
            "repos/acme/app/contents/src/%ED%95%9C%20%EA%B8%80%3F.ts?ref=feat%2Fa%26b"
        );
        assert_eq!(
            code_path("acme/app", "../../../user", None).unwrap(),
            "repos/acme/app/contents/user"
        );
        for repository in ["acme", "acme/app/x", "../app", "acme/app?x", ""] {
            assert!(code_path(repository, "a", None).is_err(), "{repository}");
        }
    }

    #[test]
    fn only_an_absolute_path_to_a_gh_that_runs_can_be_chosen() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let gh = dir.path().join("my gh");
        std::fs::write(&gh, "#!/bin/sh\necho gh version 2.0.0\n").unwrap();
        assert!(check_gh(&gh).is_err(), "not executable");
        std::fs::set_permissions(&gh, std::fs::Permissions::from_mode(0o755)).unwrap();
        assert_eq!(check_gh(&gh), Ok(()));
        for other in ["gh", "/bin/echo", "/nowhere/gh", "/tmp"] {
            assert!(check_gh(Path::new(other)).is_err(), "{other}");
        }
    }

    #[test]
    fn long_text_is_cut_between_characters() {
        assert_eq!(cut("가나다", 3), "가나다");
        assert!(cut("가나다", 2).starts_with("가나\n("));
    }
}
