//! River's own reading of how active a listed room is, from `discover/src/activity.rs` of https://github.com/freenet/river at
//! b37361bf, © the Freenet Project, LGPL-3.0-only, kept as it is there but for this head and its tests.
//! People are lower bounds (a room keeps only its newest messages), message times are their senders' word, and identities
//! are free: this orders and describes rooms, it never vouches for one.

use std::cmp::Ordering;

const DAY: u64 = 24 * 3600;
const WEEK: u64 = 7 * DAY;
const MONTH: u64 = 30 * DAY;

/// A measurement older than this says nothing.
const SHOWN_FOR_SECS: u64 = 2 * DAY;

/// The counts Atlas publishes: the highest of these that was reached.
const BANDS: [u32; 7] = [1, 2, 5, 10, 20, 50, 100];

/// One reading of a room, from the index entry's `ext.ac`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Activity {
    /// When Atlas read the room, in Unix seconds.
    measured_at: u64,
    /// When the newest message kept by the room was sent, if it has one.
    last_message_at: Option<u64>,
    /// At least this many people posted in the week before `measured_at`.
    /// One of [`BANDS`], or 0.
    people: u32,
}

/// How recent the newest message is. Ordered from least to most active.
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
enum Level {
    Dormant,
    Quiet,
    /// Not measured lately: no reason to put it below a room known to be quiet.
    Unknown,
    Week,
    Today,
}

impl Activity {
    /// Parse `<read at>.<newest message, or 0>.<people>`. Further `.` fields,
    /// which a later Atlas may add, are ignored.
    pub fn decode(s: &str) -> Option<Self> {
        let mut parts = s.split('.');
        let mut next = || parts.next()?.parse::<u64>().ok();
        let (measured_at, last, people) = (next()?, next()?, next()?);
        if last > measured_at {
            return None;
        }
        let people = u32::try_from(people).ok()?;
        Some(Self {
            measured_at,
            last_message_at: (last > 0).then_some(last),
            people: BANDS.into_iter().rfind(|b| *b <= people).unwrap_or(0),
        })
    }

    fn level(&self, now: u64) -> Level {
        if now.saturating_sub(self.measured_at) > SHOWN_FOR_SECS {
            return Level::Unknown;
        }
        // A reader whose clock is behind sees the room as it was when measured.
        let now = now.max(self.measured_at);
        match self.last_message_at.map(|at| now - at) {
            Some(ago) if ago <= DAY => Level::Today,
            Some(ago) if ago <= WEEK => Level::Week,
            Some(ago) if ago <= MONTH => Level::Quiet,
            _ => Level::Dormant,
        }
    }
}

/// What a card says at `now` (Unix seconds), or `None` when Atlas has not
/// measured the room lately.
pub fn activity_label(activity: Option<&Activity>, now: u64) -> Option<String> {
    let a = activity?;
    let people = a.people;
    Some(match a.level(now) {
        Level::Unknown => return None,
        // One person is not worth a count, and could be more than one.
        Level::Today if people < 2 => "Active today".to_string(),
        Level::Today => format!("Active today · {people}+ people this week"),
        Level::Week if people < 2 => "Active this week".to_string(),
        Level::Week => format!("Active this week · {people}+ people"),
        Level::Quiet => "Quiet this week".to_string(),
        Level::Dormant => "No recent messages".to_string(),
    })
}

/// The most active first: by how recent the newest message is, then, for a room
/// active this week, by how many people posted.
pub fn most_active_first(a: Option<&Activity>, b: Option<&Activity>, now: u64) -> Ordering {
    let rank = |a: Option<&Activity>| match a.map(|a| (a.level(now), a.people)) {
        Some((level, people)) if level >= Level::Week => (level, people),
        Some((level, _)) => (level, 0),
        None => (Level::Unknown, 0),
    };
    rank(b).cmp(&rank(a))
}
