//! Prepared native-channel gradient paint; glyph coverage and shaping stay independent.
use photocraft_color::{Color, PixelFormat, SampleType};
use photocraft_doc::Fill;
use photocraft_geom::Rect;
use photocraft_compose::{effects::GradientGeometry, gradient_fill::{Ramp, dither_channels_to}};

pub(crate) struct GradientPaint {
    geometry: GradientGeometry,
    ramp: Ramp<5>,
    channels: usize,
    dither: bool,
    quantum: Option<f32>,
}
impl GradientPaint {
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


use std::{collections::HashMap,sync::Arc};
use photocraft_doc::{Pattern,text::CharStyle};
use photocraft_compose::pattern::{Tile,Placement};

const PATTERN_BYTES:u64=64<<20;
pub(crate) struct PreparedRunPatterns {
    tiles:HashMap<(String,String),Arc<Tile>>,
    pub(crate) bytes:u64,
}
impl PreparedRunPatterns {
    pub(crate) fn new(patterns:&[Pattern],styles:&[CharStyle],format:PixelFormat)->Result<Self,String> {
        let mut result=Self{tiles:HashMap::new(),bytes:0};
        let mut prepared=HashMap::<usize,Arc<Tile>>::new();
        for style in styles {
            let Some(fill)=&style.pattern else {continue};
            if style.gradient.is_some(){return Err("Choose one gradient or pattern paint per text run.".into());}
            photocraft_doc::text::validate_run_pattern(fill)?;
            if format.mode!=photocraft_color::ColorMode::Rgb {return Err("Use RGB working color before applying pattern text paint.".into());}
            let Fill::Pattern{id,name,..}=fill else {unreachable!()};
            if result.tiles.contains_key(&(id.clone(),name.clone())){continue}
            let source=photocraft_doc::pattern::find(patterns,id,name).ok_or("Restore the retained text pattern tile before rendering or editing this layer.")?;
            let key=std::ptr::from_ref(source) as usize;
            let tile=if let Some(tile)=prepared.get(&key){Arc::clone(tile)}else{
                let bytes=source.pixel_count().checked_mul(16).ok_or("Keep text pattern working copies within 64 MiB.")?;
                if !source.is_paintable() || bytes>PATTERN_BYTES.saturating_sub(result.bytes) || prepared.len()>=64 {return Err("Keep paintable text pattern working copies within 64 MiB and sixty-four tiles.".into());}
                let tile=Arc::new(Tile::new(source).ok_or("Restore a paintable retained text pattern tile.")?);
                result.bytes+=bytes;prepared.insert(key,Arc::clone(&tile));tile
            };
            result.tiles.insert((id.clone(),name.clone()),tile);
        }
        Ok(result)
    }
}
pub(crate) enum RunPaint {
    Gradient(GradientPaint),
    Pattern{tile:Arc<Tile>,placement:Placement},
}
impl RunPaint {
    pub(crate) fn new(style:&CharStyle,frame:Rect,format:&PixelFormat,patterns:Option<&PreparedRunPatterns>)->Option<Self> {
        if let Some(fill)=&style.gradient{return GradientPaint::new(fill,frame,format).map(Self::Gradient)}
        let Fill::Pattern{id,name,scale,angle,link,phase}=style.pattern.as_ref()? else {return None};
        let tile=Arc::clone(patterns?.tiles.get(&(id.clone(),name.clone()))?);
        Some(Self::Pattern{tile,placement:Placement::new(frame,*link,*phase,*scale,*angle)})
    }
    pub(crate) fn sample(&self,x:i32,y:i32)->[f32;5] {
        match self {
            Self::Gradient(paint)=>paint.sample(x,y),
            Self::Pattern{tile,placement}=>{
                let color=tile.sample_area(placement,f64::from(x)+0.5,f64::from(y)+0.5);
                [color[0],color[1],color[2],0.,color[3]]
            }
        }
    }
}
