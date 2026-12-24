//! Native MNX performers: one person playing several parts.
//!
//! A performer with instrument changes plays one part at a time. The first
//! change is at the start of the piece and each later change switches the
//! active part. Only the active part has content other than rests, clefs, and
//! staff or string configurations. Without instrument changes, a performer's
//! parts may sound at the same time.

use serde::Serialize;

pub use crate::raw_viritura::PerformerExtensionsChangeLabelName as ChangeLabelName;

/// The point at which a performer starts playing one of its parts, resolved
/// to model indices.
#[derive(Debug, Clone, Copy, Serialize, PartialEq, Eq, Hash)]
pub struct PerformerChange {
    /// Global measure index of the change.
    pub measure: usize,
    /// Position within the measure, as a reduced fraction of a whole note.
    pub fraction: (u32, u32),
    /// Model index of the part that becomes active.
    pub part: usize,
}

/// One person playing two or more parts (MNX `performer`).
#[derive(Debug, Clone, Serialize, PartialEq, Eq, Hash)]
pub struct Performer {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "shortName")]
    pub short_name: Option<String>,
    /// Model indices of the performer's parts, in authored order.
    pub parts: Vec<usize>,
    /// Instrument changes in musical order. Empty when the performer's parts
    /// may sound simultaneously.
    pub changes: Vec<PerformerChange>,
    /// Shows or hides the label at each change; `None` follows the house style.
    #[serde(skip_serializing_if = "Option::is_none", rename = "showChangeLabel")]
    pub show_change_label: Option<bool>,
    /// Shows or hides the advance reminder before each change; `None` follows the house style.
    #[serde(
        skip_serializing_if = "Option::is_none",
        rename = "showAdvanceReminder"
    )]
    pub show_advance_reminder: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", rename = "changeLabelName")]
    pub change_label_name: Option<ChangeLabelName>,
    #[serde(
        skip_serializing_if = "Option::is_none",
        rename = "changeLabelTemplate"
    )]
    pub change_label_template: Option<String>,
    #[serde(
        skip_serializing_if = "Option::is_none",
        rename = "changeReminderTemplate"
    )]
    pub change_reminder_template: Option<String>,
}

fn not_after(a: (usize, (u32, u32)), b: (usize, (u32, u32))) -> bool {
    a.0 < b.0
        || (a.0 == b.0
            && u64::from(a.1 .0) * u64::from(b.1 .1) <= u64::from(b.1 .0) * u64::from(a.1 .1))
}

impl Performer {
    /// True when the performer plays one part at a time.
    pub fn is_switching(&self) -> bool {
        !self.changes.is_empty()
    }

    /// The index in [`Self::changes`] in effect at `fraction` of `measure`.
    /// Before the first change (which marks the start of the piece) the first
    /// change applies.
    pub fn change_at(&self, measure: usize, fraction: (u32, u32)) -> Option<usize> {
        if self.changes.is_empty() {
            return None;
        }
        Some(
            self.changes
                .iter()
                .rposition(|change| {
                    not_after((change.measure, change.fraction), (measure, fraction))
                })
                .unwrap_or(0),
        )
    }

    /// The part the performer plays at `fraction` of `measure`.
    pub fn active_part_at(&self, measure: usize, fraction: (u32, u32)) -> Option<usize> {
        self.change_at(measure, fraction)
            .map(|index| self.changes[index].part)
    }

    /// Every part active at some point in `measure`: the part at its start
    /// followed by the parts of changes within it.
    pub fn parts_active_in(&self, measure: usize) -> Vec<usize> {
        let mut parts: Vec<usize> = self.active_part_at(measure, (0, 1)).into_iter().collect();
        for change in self
            .changes
            .iter()
            .filter(|change| change.measure == measure)
        {
            if !parts.contains(&change.part) {
                parts.push(change.part);
            }
        }
        parts
    }

    /// The part the performer played immediately before change `index`.
    pub fn outgoing_part(&self, index: usize) -> Option<usize> {
        index
            .checked_sub(1)
            .and_then(|previous| self.changes.get(previous))
            .map(|change| change.part)
    }

    /// The performer's parts in first-use order, followed by parts that no
    /// change activates, in authored order.
    pub fn parts_in_first_use_order(&self) -> Vec<usize> {
        let mut parts = Vec::with_capacity(self.parts.len());
        for part in self
            .changes
            .iter()
            .map(|change| change.part)
            .chain(self.parts.iter().copied())
        {
            if !parts.contains(&part) {
                parts.push(part);
            }
        }
        parts
    }
}

impl super::Score {
    /// The performer that switches between `part` and its other parts.
    pub fn switching_performer(&self, part: usize) -> Option<&Performer> {
        self.performers
            .iter()
            .find(|performer| performer.is_switching() && performer.parts.contains(&part))
    }

    /// Index of the performer that switches between `part` and its other parts.
    pub fn switching_performer_index(&self, part: usize) -> Option<usize> {
        self.performers
            .iter()
            .position(|performer| performer.is_switching() && performer.parts.contains(&part))
    }

    /// Whether `part` may have content at `fraction` of `measure`: always
    /// true unless a switching performer plays another of its parts there.
    pub fn part_is_active_at(&self, part: usize, measure: usize, fraction: (u32, u32)) -> bool {
        self.switching_performer(part)
            .and_then(|performer| performer.active_part_at(measure, fraction))
            .is_none_or(|active| active == part)
    }
}

/// One person who plays notes: a performer, or a part that belongs to no
/// performer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum PlayerId {
    /// Index into `Score::performers`.
    Performer(usize),
    /// Index into `Score::parts` of a part in no performer.
    Part(usize),
}

impl super::Score {
    /// Index of the performer `part` belongs to, whether or not it switches.
    pub fn performer_of(&self, part: usize) -> Option<usize> {
        self.performers
            .iter()
            .position(|performer| performer.parts.contains(&part))
    }

    /// The player who plays `part`.
    pub fn player_of(&self, part: usize) -> PlayerId {
        self.performer_of(part)
            .map_or(PlayerId::Part(part), PlayerId::Performer)
    }

    /// Every player in score order: the order of each player's first part
    /// in `parts`. A player's index in this list is its stable ordinal.
    pub fn players(&self) -> Vec<PlayerId> {
        let mut players = Vec::new();
        for part in 0..self.parts.len() {
            let player = self.player_of(part);
            if !players.contains(&player) {
                players.push(player);
            }
        }
        players
    }

    /// Whether `player` plays one part at a time.
    pub fn player_is_exclusive(&self, player: PlayerId) -> bool {
        match player {
            PlayerId::Performer(index) => self
                .performers
                .get(index)
                .is_some_and(Performer::is_switching),
            PlayerId::Part(_) => false,
        }
    }
}
