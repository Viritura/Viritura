#[derive(Clone, PartialEq, Eq, Hash)]
pub(in crate::layout) enum FlatLabel {
    Literal(String),
    Part {
        part_index: usize,
        reference: Option<crate::raw::LabelRefType>,
        base_name: bool,
    },
    /// A switching performer's label. `explicit` labels name the performer
    /// (falling back to the part it plays); implicit labels name the part the
    /// performer plays at the resolved measure.
    Performer {
        performer_index: usize,
        reference: Option<crate::raw::LabelRefType>,
        explicit: bool,
    },
}
