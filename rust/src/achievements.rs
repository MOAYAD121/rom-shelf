/// RetroAchievements integration.
///
/// Uses the official Web API with the user's account name and web API key.
/// Games are matched by normalized title inside the console's catalogue, then
/// the user-progress endpoint supplies achievements and unlock dates.

use serde_json::Value;

#[derive(Clone, Debug, Default)]
pub struct RaGame {
    pub id: u64,
    pub title: String,
    pub console: String,
}

#[derive(Clone, Debug, Default)]
pub struct RaAchievement {
    pub title: String,
    pub description: String,
    pub points: u32,
    pub earned: bool,
    pub hardcore: bool,
    pub badge_name: String,
}

impl RaAchievement {
    pub fn badge_url(&self) -> Option<String> {
        if self.badge_name.is_empty() {
            return None;
        }
        Some(format!(
            "https://media.retroachievements.org/Badge/{}.png",
            self.badge_name
        ))
    }
}

#[derive(Clone, Debug, Default)]
pub struct RaGameDetail {
    pub title: String,
    pub console: String,
    pub num_awarded: u64,
    pub playtime: String,
    pub achievements: Vec<RaAchievement>,
}

impl RaGameDetail {
    pub fn earned_count(&self) -> usize {
        self.achievements.iter().filter(|entry| entry.earned).count()
    }
}

pub fn console_id(platform_id: &str, platform_label: &str) -> Option<u32> {
    let key = |value: &str| -> String {
        value
            .chars()
            .filter(|ch| ch.is_alphanumeric())
            .flat_map(char::to_lowercase)
            .collect()
    };
    let mut keys = vec![key(platform_id), key(platform_label)];
    // The label is often "Sony Playstation 2"; the first word alone is useless.
    keys.retain(|value| !value.is_empty());
    for value in keys {
        if let Some(id) = lookup_console(&value) {
            return Some(id);
        }
    }
    None
}

fn lookup_console(key: &str) -> Option<u32> {
    let table: &[(&str, u32)] = &[
        ("megadrive", 1),
        ("genesis", 1),
        ("n64", 2),
        ("nintendo64", 2),
        ("snes", 3),
        ("supernintendo", 3),
        ("gameboy", 4),
        ("gb", 4),
        ("gba", 5),
        ("gameboyadvance", 5),
        ("gameboycolor", 6),
        ("gbc", 6),
        ("nes", 7),
        ("nintendoentertainmentsystem", 7),
        ("pcengine", 8),
        ("turbografx16", 8),
        ("segacd", 9),
        ("sega32x", 10),
        ("mastersystem", 11),
        ("psx", 12),
        ("playstation", 12),
        ("playstation1", 12),
        ("atarilynx", 13),
        ("neogeopocket", 14),
        ("gamegear", 15),
        ("gamecube", 16),
        ("gc", 16),
        ("atarijaguar", 17),
        ("nds", 18),
        ("nintendods", 18),
        ("wii", 19),
        ("wiiu", 20),
        ("ps2", 21),
        ("playstation2", 21),
        ("xbox", 22),
        ("wonderswan", 23),
        ("pokemonmini", 24),
        ("atari2600", 25),
        ("dos", 26),
        ("arcade", 27),
        ("virtualboy", 28),
        ("msx", 29),
        ("commodore64", 30),
        ("zx81", 31),
        ("oric", 32),
        ("sg1000", 33),
        ("vic20", 34),
        ("amiga", 35),
        ("atarist", 36),
        ("amstradcpc", 37),
        ("appleiigs", 38),
        ("saturn", 39),
        ("dreamcast", 40),
        ("psp", 41),
        ("playstationportable", 41),
        ("cdi", 42),
        ("3do", 43),
        ("colecovision", 44),
        ("intellivision", 45),
        ("vectrex", 46),
        ("pc8800", 47),
        ("pc9800", 48),
        ("pcfx", 49),
        ("atari5200", 50),
        ("atari7800", 51),
        ("x68000", 52),
        ("wonderswancolor", 53),
        ("neogeocd", 56),
        ("fairchild", 57),
        ("fds", 58),
        ("zxspectrum", 59),
        ("gameandwatch", 60),
        ("nokiangage", 61),
        ("3ds", 62),
        ("nintendo3ds", 62),
        ("supervision", 63),
        ("sharpx1", 64),
        ("tic80", 65),
        ("thomson", 66),
        ("pc6000", 67),
        ("pikachu", 68),
        ("megaduck", 69),
        ("zeebo", 70),
        ("arduboy", 71),
        ("wasm4", 72),
        ("arcadia", 73),
        ("intertonvc4000", 74),
        ("elektor", 75),
        ("pcenginecd", 76),
        ("turbografxcd", 76),
        ("atarijaguarcd", 77),
        ("psvita", 78),
        ("playstationvita", 78),
        ("uzebox", 80),
    ];
    table
        .iter()
        .find(|(name, _)| *name == key)
        .map(|(_, id)| *id)
}

fn encode(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn client() -> &'static reqwest::blocking::Client {
    static CLIENT: std::sync::OnceLock<reqwest::blocking::Client> = std::sync::OnceLock::new();
    CLIENT.get_or_init(|| {
        reqwest::blocking::Client::builder()
            .user_agent(concat!("ROM Shelf/", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(20))
            .build()
            .unwrap_or_else(|_| reqwest::blocking::Client::new())
    })
}

fn api(path: &str, user: &str, key: &str) -> Result<Value, String> {
    if user.trim().is_empty() || key.trim().is_empty() {
        return Err("أضف اسم مستخدم RetroAchievements ومفتاح API أولًا".to_string());
    }
    let separator = if path.contains('?') { '&' } else { '?' };
    let url = format!(
        "https://retroachievements.org/API/{path}{separator}u={}&y={}",
        encode(user.trim()),
        encode(key.trim())
    );
    let response = client()
        .get(&url)
        .header("Accept", "application/json")
        .send()
        .map_err(|error| format!("تعذّر الاتصال بـ RetroAchievements: {error}"))?;
    let status = response.status().as_u16();
    if status == 401 || status == 403 {
        return Err("مفتاح RetroAchievements غير صالح".to_string());
    }
    if status == 429 {
        return Err("تجاوز حد طلبات RetroAchievements، حاول بعد قليل".to_string());
    }
    if !response.status().is_success() {
        return Err(format!("HTTP {status}"));
    }
    let text = response.text().map_err(|error| format!("{error}"))?;
    let value: Value = serde_json::from_str(&text).map_err(|error| format!("{error}"))?;
    if let Some(message) = value.get("message").and_then(Value::as_str) {
        if message.to_ascii_lowercase().contains("unauthenticated")
            || message.to_ascii_lowercase().contains("invalid")
        {
            return Err("مفتاح RetroAchievements غير صالح".to_string());
        }
    }
    Ok(value)
}

fn parse_games(value: &Value) -> Vec<RaGame> {
    let rows: Vec<&Value> = if let Some(array) = value.as_array() {
        array.iter().collect()
    } else if let Some(object) = value.as_object() {
        object.values().collect()
    } else {
        Vec::new()
    };
    rows.into_iter()
        .filter_map(|row| {
            let id = row
                .get("ID")
                .or_else(|| row.get("id"))
                .or_else(|| row.get("GameID"))
                .and_then(|value| {
                    value
                        .as_u64()
                        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
                })?;
            let title = row
                .get("Title")
                .or_else(|| row.get("title"))
                .and_then(Value::as_str)?
                .to_string();
            let console = row
                .get("ConsoleName")
                .or_else(|| row.get("consoleName"))
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            Some(RaGame {
                id,
                title,
                console,
            })
        })
        .collect()
}

pub fn fetch_console_games(console: u32, user: &str, key: &str) -> Result<Vec<RaGame>, String> {
    let value = api(
        &format!("API_GetGameList.php?i={console}&h=0&f=1"),
        user,
        key,
    )?;
    let games = parse_games(&value);
    if games.is_empty() {
        return Err("لم تُرجع RetroAchievements أي ألعاب لهذه المنصة".to_string());
    }
    Ok(games)
}

fn normalize(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for ch in value.chars() {
        if ch.is_alphanumeric() {
            out.extend(ch.to_lowercase());
        } else {
            out.push(' ');
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub fn find_game<'a>(games: &'a [RaGame], title: &str, alternates: &[String]) -> Option<&'a RaGame> {
    let wanted = normalize(title);
    let alternates: Vec<String> = alternates.iter().map(|value| normalize(value)).collect();
    games.iter().find(|game| {
        let key = normalize(&game.title);
        key == wanted || alternates.iter().any(|alternate| alternate == &key)
    })
}

fn parse_achievements(value: &Value) -> Vec<RaAchievement> {
    let rows: Vec<&Value> = match value.get("Achievements") {
        Some(Value::Array(array)) => array.iter().collect(),
        Some(Value::Object(object)) => object.values().collect(),
        _ => Vec::new(),
    };
    rows.into_iter()
        .filter_map(|row| {
            let title = row
                .get("Title")
                .or_else(|| row.get("title"))
                .and_then(Value::as_str)?
                .to_string();
            let description = row
                .get("Description")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            let points = row
                .get("Points")
                .and_then(|value| {
                    value
                        .as_u64()
                        .or_else(|| value.as_str().and_then(|text| text.parse().ok()))
                })
                .unwrap_or(0) as u32;
            let earned = ["DateEarned", "DateEarnedHardcore"]
                .iter()
                .any(|key| row.get(*key).and_then(Value::as_str).is_some_and(|value| !value.is_empty()));
            let hardcore = row
                .get("DateEarnedHardcore")
                .and_then(Value::as_str)
                .is_some_and(|value| !value.is_empty());
            let badge_name = row
                .get("BadgeName")
                .and_then(Value::as_str)
                .unwrap_or("")
                .to_string();
            Some(RaAchievement {
                title,
                description,
                points,
                earned,
                hardcore,
                badge_name,
            })
        })
        .collect()
}

pub fn fetch_detail(game_id: u64, user: &str, key: &str) -> Result<RaGameDetail, String> {
    let progress = api(
        &format!("API_GetGameInfoAndUserProgress.php?g={game_id}"),
        user,
        key,
    )
    .and_then(|value| {
        if value.get("Achievements").is_some() {
            Ok(value)
        } else {
            Err("no-progress".to_string())
        }
    })
    .or_else(|_| api(&format!("API_GetGameExtended.php?i={game_id}"), user, key))?;

    let title = progress
        .get("Title")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let console = progress
        .get("ConsoleName")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let num_awarded = progress
        .get("NumAwarded")
        .and_then(|value| value.as_u64().or_else(|| value.as_str().and_then(|text| text.parse().ok())))
        .unwrap_or(0);
    let playtime = progress
        .get("UserTotalPlaytime")
        .and_then(|value| {
            value
                .as_str()
                .map(str::to_string)
                .or_else(|| value.as_u64().map(|number| number.to_string()))
        })
        .unwrap_or_default();
    let achievements = parse_achievements(&progress);
    if achievements.is_empty() {
        return Err("لا توجد إنجازات متاحة لهذه اللعبة".to_string());
    }
    Ok(RaGameDetail {
        title,
        console,
        num_awarded,
        playtime,
        achievements,
    })
}

/// Full lookup for one classic game.
pub fn lookup(
    title: &str,
    alternates: &[String],
    platform_id: &str,
    platform_label: &str,
    user: &str,
    key: &str,
) -> Result<RaGameDetail, String> {
    let console = console_id(platform_id, platform_label)
        .ok_or_else(|| "هذه المنصة غير مدعومة في RetroAchievements".to_string())?;
    let games = fetch_console_games(console, user, key)?;
    let game = find_game(&games, title, alternates)
        .ok_or_else(|| format!("لم يُعثر على «{title}» في RetroAchievements"))?;
    fetch_detail(game.id, user, key)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn console_ids_cover_common_systems() {
        assert_eq!(console_id("snes", "Super Nintendo"), Some(3));
        assert_eq!(console_id("ps2", "Sony Playstation 2"), Some(21));
        assert_eq!(console_id("switch", "Nintendo Switch"), None);
        assert_eq!(console_id("genesis", "Sega Genesis"), Some(1));
    }

    #[test]
    fn parses_game_lists_in_both_shapes() {
        let array: Value = serde_json::from_str(
            r#"[{"ID":1,"Title":"Super Mario World","ConsoleName":"SNES"}]"#,
        )
        .unwrap();
        let object: Value = serde_json::from_str(
            r#"{"1":{"ID":1,"Title":"Super Mario World","ConsoleName":"SNES"}}"#,
        )
        .unwrap();
        assert_eq!(parse_games(&array)[0].title, "Super Mario World");
        assert_eq!(parse_games(&object)[0].id, 1);
    }

    #[test]
    fn parses_user_progress_achievements() {
        let value: Value = serde_json::from_str(
            r#"{
              "Title":"Super Mario World",
              "ConsoleName":"SNES",
              "NumAwarded":42,
              "UserTotalPlaytime":"12",
              "Achievements":{
                "1":{"Title":"First","Description":"Do it","Points":5,"BadgeName":"00001","DateEarned":"2026-01-01"},
                "2":{"Title":"Second","Description":"Again","Points":10,"BadgeName":"00002","DateEarned":null}
              }
            }"#,
        )
        .unwrap();
        let detail = RaGameDetail {
            title: value["Title"].as_str().unwrap().to_string(),
            console: "SNES".into(),
            num_awarded: 42,
            playtime: "12".into(),
            achievements: parse_achievements(&value),
        };
        assert_eq!(detail.achievements.len(), 2);
        assert!(detail.achievements[0].earned);
        assert!(!detail.achievements[1].earned);
        assert_eq!(detail.earned_count(), 1);
        assert_eq!(detail.achievements[0].points, 5);
    }

    #[test]
    fn matches_titles_case_insensitively() {
        let games = vec![RaGame {
            id: 9,
            title: "Super Mario World".into(),
            console: "SNES".into(),
        }];
        assert_eq!(find_game(&games, "super mario world", &[]).unwrap().id, 9);
        assert!(find_game(&games, "Other", &[]).is_none());
    }
}
