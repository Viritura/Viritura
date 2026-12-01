use crate::render::{DisplayList, ElementShape, RenderCommand, SlurGeometry};
use std::collections::HashMap;

#[derive(Default)]
pub(crate) struct StitchedCurveCache {
    previous: HashMap<u64, Curve>,
    current: HashMap<u64, Curve>,
    pub(crate) reused: usize,
    pub(crate) rebuilt: usize,
}

#[derive(Clone)]
struct Curve {
    command: RenderCommand,
    geometry: SlurGeometry,
    shape: ElementShape,
}

impl StitchedCurveCache {
    pub(super) fn begin(&mut self) {
        self.reused = 0;
        self.rebuilt = 0;
    }

    pub(super) fn append(&mut self, key: u64, dl: &mut DisplayList) -> bool {
        let Some(curve) = self.previous.remove(&key) else {
            return false;
        };
        dl.push_tagged(curve.command.clone(), curve.geometry.element_id.clone());
        dl.slur_geometries.push(curve.geometry.clone());
        dl.element_shapes.push(curve.shape.clone());
        self.current.insert(key, curve);
        self.reused += 1;
        true
    }

    pub(super) fn capture(&mut self, key: u64, dl: &DisplayList) {
        self.current.insert(
            key,
            Curve {
                command: dl.commands.last().expect("stitched slur command").clone(),
                geometry: dl
                    .slur_geometries
                    .last()
                    .expect("stitched slur geometry")
                    .clone(),
                shape: dl
                    .element_shapes
                    .last()
                    .expect("stitched slur shape")
                    .clone(),
            },
        );
        self.rebuilt += 1;
    }

    pub(super) fn finish(&mut self) {
        self.previous.clear();
        std::mem::swap(&mut self.previous, &mut self.current);
    }
}
