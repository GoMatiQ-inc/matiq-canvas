//! Prepared native-channel gradient paint; glyph coverage and shaping stay independent.
use photocraft_color::{Color, PixelFormat, SampleType};
use photocraft_doc::Fill;
use photocraft_geom::Rect;
use photocraft_compose::{effects::GradientGeometry, gradient_fill::{Ramp, dither_channels_to}};

pub(crate) struct RunPaint {
    geometry: GradientGeometry,
    ramp: Ramp<5>,
    channels: usize,
    dither: bool,
    quantum: Option<f32>,
}
impl RunPaint {
    pub(crate) fn new(fill: &Fill, frame: Rect, format: &PixelFormat) -> Option<Self> {
        let Fill::Gradient { angle, scale, style, reverse, offset, dither, .. } = fill else { return None };
        let (angle, scale, offset) = photocraft_compose::fill_layout::gradient_layout(*style, *angle, *scale, *offset, frame);
        let channels = format.mode.color_channels();
        let ramp = Ramp::with_colors(fill, |c: Color| {
            let mut out = [0.; 5];
            let comps = super::render::color_in(format, &c);
            out[..channels].copy_from_slice(&comps);
            out[4] = c.alpha;
            out
        })?;
        let quantum = match format.sample { SampleType::U8 => Some(1./255.), SampleType::U16 => Some(1./65535.), _ => None };
        Some(Self { geometry: GradientGeometry::new(*style, angle, scale, *reverse, offset, frame), ramp, channels, dither: *dither, quantum })
    }
    pub(crate) fn sample(&self, x: i32, y: i32) -> [f32; 5] {
        let mut pixel = self.ramp.sample(self.geometry.sample(x as f32 + 0.5, y as f32 + 0.5));
        if self.dither { dither_channels_to(&mut pixel[..self.channels], x, y, self.quantum); }
        pixel
    }
}
