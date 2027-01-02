//! Adapts the mixer's fixed-rate stereo render to the output device's own format.
//!
//! Plugins, SoundFonts, effects, and the transport all run at [`SAMPLE_RATE`] in
//! stereo. WASAPI shared mode only accepts the device's mix format, so an
//! interface set to 44.1 kHz (or with more than two outputs) would otherwise
//! refuse the stream. The adapter pulls as many internal frames as each device
//! buffer needs, so the transport clock keeps advancing in internal frames.

use cpal::traits::DeviceTrait;

use super::super::{OUTPUT_CHANNELS, SAMPLE_RATE};

/// The sample rate and channel count a device plays in shared mode.
#[derive(Clone, Copy, Debug, PartialEq)]
pub(super) struct DeviceFormat {
    pub sample_rate: f64,
    pub channels: usize,
}

impl DeviceFormat {
    /// The device's preferred output format, or the internal format when the
    /// device cannot report one.
    pub fn of(device: &cpal::Device) -> Self {
        device
            .default_output_config()
            .map(|config| Self {
                sample_rate: f64::from(config.sample_rate()),
                channels: usize::from(config.channels()),
            })
            .unwrap_or(Self::INTERNAL)
    }

    pub const INTERNAL: Self = Self {
        sample_rate: SAMPLE_RATE,
        channels: OUTPUT_CHANNELS,
    };
}

/// Resamples interleaved internal stereo to a device format with cubic
/// (Catmull-Rom) interpolation and maps stereo onto the device channels.
pub(super) struct DeviceAdapter {
    /// Internal frames consumed per device frame.
    step: f64,
    channels: usize,
    /// Interleaved stereo history; frame 0 is the oldest retained frame.
    source: Vec<f32>,
    /// Read position in frames into `source`; always at least 1 so the
    /// interpolator can look one frame back.
    position: f64,
    pulled: Vec<f32>,
}

impl DeviceAdapter {
    pub fn new(device: DeviceFormat) -> Self {
        Self {
            step: SAMPLE_RATE / device.sample_rate,
            channels: device.channels.max(1),
            source: vec![0.0; OUTPUT_CHANNELS],
            position: 1.0,
            pulled: Vec::new(),
        }
    }

    /// Fill one device buffer, rendering internal audio through `render` as needed.
    pub fn fill(&mut self, out: &mut [f32], mut render: impl FnMut(&mut [f32])) {
        let frames = out.len() / self.channels;
        if frames == 0 {
            return;
        }
        // Cubic interpolation reads two frames past the last read position.
        let last = self.position + self.step * (frames - 1) as f64;
        let needed = last.floor() as usize + 3;
        let available = self.source.len() / OUTPUT_CHANNELS;
        if needed > available {
            self.pulled.clear();
            self.pulled
                .resize((needed - available) * OUTPUT_CHANNELS, 0.0);
            render(&mut self.pulled);
            self.source.extend_from_slice(&self.pulled);
        }

        for (frame, samples) in out.chunks_exact_mut(self.channels).enumerate() {
            let position = self.position + self.step * frame as f64;
            let left = self.sample(position, 0);
            let right = self.sample(position, 1);
            if self.channels == 1 {
                samples[0] = 0.5 * (left + right);
            } else {
                samples[0] = left;
                samples[1] = right;
                samples[2..].fill(0.0);
            }
        }

        self.position += self.step * frames as f64;
        let consumed = (self.position.floor() as usize).saturating_sub(1);
        self.source.drain(..consumed * OUTPUT_CHANNELS);
        self.position -= consumed as f64;
    }

    fn sample(&self, position: f64, channel: usize) -> f32 {
        let index = position.floor() as usize;
        let t = (position - index as f64) as f32;
        let at = |frame: usize| self.source[frame * OUTPUT_CHANNELS + channel];
        let (p0, p1, p2, p3) = (at(index - 1), at(index), at(index + 1), at(index + 2));
        p1 + 0.5
            * t
            * (p2 - p0
                + t * (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3 + t * (3.0 * (p1 - p2) + p3 - p0)))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A continuous internal sine, rendered in whatever sizes the adapter asks for.
    fn sine_source(frequency: f64) -> impl FnMut(&mut [f32]) {
        let mut frame = 0u64;
        move |buffer: &mut [f32]| {
            for pair in buffer.as_chunks_mut::<OUTPUT_CHANNELS>().0 {
                let value =
                    (2.0 * std::f64::consts::PI * frequency * frame as f64 / SAMPLE_RATE).sin();
                pair.fill(value as f32);
                frame += 1;
            }
        }
    }

    #[test]
    fn resamples_to_a_44_1_khz_device_without_distortion_or_drift() {
        let device = DeviceFormat {
            sample_rate: 44_100.0,
            channels: 2,
        };
        let mut adapter = DeviceAdapter::new(device);
        let mut render = sine_source(440.0);
        let mut pulled = 0usize;
        let mut output = Vec::new();
        // Irregular buffer sizes, as a shared-mode device delivers them.
        for size in [441, 512, 480, 1024, 333].iter().cycle().take(200) {
            let mut buffer = vec![0.0; size * 2];
            adapter.fill(&mut buffer, |b| {
                pulled += b.len() / 2;
                render(b);
            });
            output.extend(buffer.as_chunks::<2>().0.iter().map(|pair| pair[0]));
        }
        // The output is the same sine, sampled at the device rate.
        let worst = output
            .iter()
            .enumerate()
            .skip(4)
            .map(|(i, value)| {
                let t = i as f64 / device.sample_rate;
                (f64::from(*value) - (2.0 * std::f64::consts::PI * 440.0 * t).sin()).abs()
            })
            .fold(0.0, f64::max);
        assert!(worst < 1e-3, "interpolation error {worst}");
        // The internal clock advances by exactly the resampled duration.
        let expected = output.len() as f64 * SAMPLE_RATE / device.sample_rate;
        assert!(
            (pulled as f64 - expected).abs() <= 3.0,
            "{pulled} vs {expected}"
        );
    }

    #[test]
    fn maps_stereo_onto_mono_and_multichannel_devices() {
        let stereo = |buffer: &mut [f32]| {
            for pair in buffer.as_chunks_mut::<2>().0 {
                *pair = [1.0, 0.5];
            }
        };
        let mut four = DeviceAdapter::new(DeviceFormat {
            sample_rate: SAMPLE_RATE,
            channels: 4,
        });
        let mut buffer = vec![9.0; 64 * 4];
        four.fill(&mut buffer, stereo);
        assert_eq!(&buffer[buffer.len() - 4..], &[1.0, 0.5, 0.0, 0.0]);

        let mut mono = DeviceAdapter::new(DeviceFormat {
            sample_rate: SAMPLE_RATE,
            channels: 1,
        });
        let mut buffer = vec![0.0; 64];
        mono.fill(&mut buffer, stereo);
        assert_eq!(buffer[63], 0.75);
    }
}
