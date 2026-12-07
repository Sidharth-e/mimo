//! The frontmost browser's tabs, read and switched through AppleScript. Only browsers on a fixed
//! list are scripted, and the app name in each script comes from that list, never from the model,
//! so nothing the agent says ends up inside a script.

use serde::Serialize;

#[derive(Clone, Copy, PartialEq, Debug)]
enum Family {
    Safari,
    Chromium,
}

/// Browsers mimo knows how to script, by their app name.
const BROWSERS: [(&str, Family); 7] = [
    ("Safari", Family::Safari),
    ("Safari Technology Preview", Family::Safari),
    ("Google Chrome", Family::Chromium),
    ("Arc", Family::Chromium),
    ("Brave Browser", Family::Chromium),
    ("Microsoft Edge", Family::Chromium),
    ("Vivaldi", Family::Chromium),
];

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserTab {
    pub index: u32,
    pub title: String,
    pub url: String,
}

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct BrowserInfo {
    pub browser: String,
    /// 1-based index of the active tab in the front window.
    pub active: u32,
    pub tabs: Vec<BrowserTab>,
}

fn family_of(app: &str) -> Option<(&'static str, Family)> {
    BROWSERS.iter().find(|(name, _)| *name == app).map(|(name, f)| (*name, *f))
}

fn list_script(app: &str, family: Family) -> String {
    let (active, title) = match family {
        Family::Safari => ("index of current tab of w", "name of t"),
        Family::Chromium => ("active tab index of w", "title of t"),
    };
    format!(
        r#"tell application "{app}"
  if (count of windows) is 0 then return "0"
  set w to front window
  set out to ({active}) as text
  set i to 0
  repeat with t in tabs of w
    set i to i + 1
    set out to out & linefeed & i & tab & ({title}) & tab & (URL of t)
  end repeat
  return out
end tell"#
    )
}

fn switch_script(app: &str, family: Family, index: u32) -> String {
    let set = match family {
        Family::Safari => format!("set current tab of front window to tab {index} of front window"),
        Family::Chromium => format!("set active tab index of front window to {index}"),
    };
    format!("tell application \"{app}\"\n  {set}\n  activate\nend tell")
}

fn parse_list(browser: &str, raw: &str) -> BrowserInfo {
    let mut lines = raw.lines();
    let active = lines.next().and_then(|l| l.trim().parse().ok()).unwrap_or(0);
    let tabs = lines
        .filter_map(|line| {
            let mut parts = line.splitn(3, '\t');
            let index = parts.next()?.trim().parse().ok()?;
            let title = parts.next().unwrap_or("").trim().to_string();
            let url = parts.next().unwrap_or("").trim().to_string();
            Some(BrowserTab { index, title, url })
        })
        .collect();
    BrowserInfo { browser: browser.to_string(), active, tabs }
}

#[cfg(target_os = "macos")]
fn run_osascript(script: &str) -> Result<String, String> {
    let output = std::process::Command::new("/usr/bin/osascript")
        .arg("-e")
        .arg(script)
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).trim_end().to_string())
    } else {
        let err = String::from_utf8_lossy(&output.stderr).trim().to_string();
        if err.contains("-1743") || err.contains("Not authorized") {
            Err("mimo is not allowed to control this browser: allow it in System Settings > Privacy & Security > Automation".into())
        } else {
            Err(format!("the browser script failed: {err}"))
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn run_osascript(_script: &str) -> Result<String, String> {
    Err("browser tabs are only supported on macOS".into())
}

fn resolve_browser() -> Result<(&'static str, Family), String> {
    let front = crate::ax::frontmost_app_name().unwrap_or_default();
    family_of(&front).ok_or_else(|| {
        if front.is_empty() {
            "no app is in front; open the browser first".to_string()
        } else {
            format!("{front} is in front, which is not a supported browser (Safari, Chrome, Arc, Brave, Edge, Vivaldi); bring the browser to the front first")
        }
    })
}

/// Tabs of the frontmost browser's front window, or with `switch_to` set, activates that tab
/// (1-based) first and then lists them.
pub fn browser_tabs(switch_to: Option<u32>) -> Result<BrowserInfo, String> {
    let (app, family) = resolve_browser()?;
    if let Some(index) = switch_to {
        if index == 0 {
            return Err("tab numbers start at 1".into());
        }
        run_osascript(&switch_script(app, family, index))?;
    }
    let raw = run_osascript(&list_script(app, family))?;
    Ok(parse_list(app, &raw))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_listed_browsers_are_scripted() {
        assert_eq!(family_of("Google Chrome").map(|f| f.1), Some(Family::Chromium));
        assert_eq!(family_of("Safari").map(|f| f.1), Some(Family::Safari));
        assert!(family_of("Terminal").is_none());
        assert!(family_of("Safari\" to do shell script \"rm").is_none());
    }

    #[test]
    fn parses_the_tab_listing() {
        let info = parse_list("Safari", "2\n1\tGitHub\thttps://github.com\n2\tTrending\thttps://github.com/trending");
        assert_eq!(info.active, 2);
        assert_eq!(info.tabs.len(), 2);
        assert_eq!(info.tabs[1].title, "Trending");
        assert_eq!(info.tabs[1].url, "https://github.com/trending");
        assert_eq!(parse_list("Arc", "0").tabs.len(), 0);
    }
}
