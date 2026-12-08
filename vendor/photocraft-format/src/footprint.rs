//! Bounded cache admission using the existing complete native document traversal.
//! Shared allocations count by identity, not tile occurrences or compressed ZIP sizes.
use std::{collections::HashSet, io::{self, Write}, sync::Arc};
use photocraft_doc::{Document, PixelFormat};
use photocraft_raster::Tile;
use crate::{convert::{self, Sink}, manifest::Hash, FormatError};

#[derive(Debug, thiserror::Error)]
pub enum RetainedFootprintError {
    #[error("Keep retained native cache metadata within {0} bytes.")]
    MetadataLimit(usize),
    #[error(transparent)]
    Format(#[from] FormatError),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct RetainedFootprint {
    pub shared_bytes: usize,
    /// Serialized metadata bytes, excluding shared tile/blob payloads. This is an estimate
    /// input, not a claim that Rust containers occupy exactly their serialized size.
    pub metadata_bytes: usize,
}
#[derive(Default)]
struct Count {
    seen: HashSet<(bool, usize)>,
    shared: usize,
    generated: Vec<crate::manifest::DocM>,
    sources: HashSet<usize>,
    source_depth: usize,
}
impl Count {
    fn allocation(&mut self, blob: bool, address: usize, bytes: usize) -> Hash {
        if self.seen.insert((blob, address)) {
            self.shared = self.shared.saturating_add(bytes);
        }
        // Fixed-width references keep metadata counting independent of content hashing.
        format!("{:064x}", address)
    }
}
impl Sink for Count {
    fn generated(&mut self, source: &Arc<photocraft_doc::GeneratedSmartSource>) -> crate::Result<Hash> {
        let address=Arc::as_ptr(source) as usize;
        if self.sources.insert(address) {
            if self.source_depth>=convert::MAX_GROUP_DEPTH{return Err(FormatError::LimitExceeded("Keep generated Smart contents within the existing native nesting allowance.".into()));}
            self.source_depth+=1;let result=convert::doc_m(source.document(),self);self.source_depth-=1;
            self.generated.push(result?);
        }
        Ok(format!("{:064x}",address))
    }
    fn tile(&mut self, _: PixelFormat, tile: &Arc<Tile>) -> Hash {
        self.allocation(false, Arc::as_ptr(tile) as usize, tile.len())
    }
    fn blob(&mut self, data: &Arc<Vec<u8>>) -> Hash {
        self.allocation(true, Arc::as_ptr(data) as usize, data.capacity())
    }
}
struct MetadataSize { bytes: usize, limit: usize, exceeded: bool }
impl Write for MetadataSize {
    fn write(&mut self, data: &[u8]) -> io::Result<usize> {
        if data.len() > self.limit.saturating_sub(self.bytes) {
            self.exceeded = true;
            return Err(io::Error::other("Keep retained native cache metadata within its finite byte allowance."));
        }
        self.bytes += data.len(); Ok(data.len())
    }
    fn flush(&mut self) -> io::Result<()> { Ok(()) }
}
/// Reuse the lossless native manifest traversal without reading pixels, hashing blobs,
/// compressing objects, or allocating a serialized metadata buffer.
pub fn retained_footprint(doc: &Document, metadata_limit: usize) -> std::result::Result<RetainedFootprint, RetainedFootprintError> {
    convert::check_nesting(&doc.layers)?;
    let mut count = Count::default();
    let metadata = convert::doc_m(doc, &mut count)?;
    crate::finite::check(&metadata).map_err(|e|FormatError::corrupt(e.to_string()))?;
    let mut size = MetadataSize { bytes: 0, limit: metadata_limit, exceeded: false };
    if let Err(error) = serde_json::to_writer(&mut size, &metadata) {
        return Err(if size.exceeded { RetainedFootprintError::MetadataLimit(metadata_limit) } else { error.into() });
    }
    for metadata in &count.generated {
        crate::finite::check(metadata).map_err(|e|FormatError::corrupt(e.to_string()))?;
        if let Err(error)=serde_json::to_writer(&mut size,metadata) {
            return Err(if size.exceeded {RetainedFootprintError::MetadataLimit(metadata_limit)} else {error.into()});
        }
    }
    Ok(RetainedFootprint { shared_bytes: count.shared, metadata_bytes: size.bytes })
}

#[cfg(test)]
mod tests {
    use super::*;
    use photocraft_doc::{ColorMode, Layer, SampleType, Size};
    use photocraft_geom::Rect;
    #[test]
    fn shared_tiles_and_blobs_count_once_without_reading_or_serializing_pixels() {
        let mut doc = Document::new("Cache", Size::new(16, 16), ColorMode::Rgb, SampleType::U8);
        let mut layer = Layer::raster("Pixels", doc.pixel_format());
        layer.surface_mut().unwrap().fill_rect(Rect::new(0, 0, 16, 16), &[1.,0.,0.,1.]);
        let tile_bytes = layer.surface().unwrap().tiles().next().unwrap().1.len();
        doc.layers.push(layer.clone()); doc.layers.push(layer);
        let blob = Arc::new(vec![3;4096]); doc.metadata.exif = Some(blob.clone());
        doc.icc_profile = Some(blob);
        let size = retained_footprint(&doc, 1<<20).unwrap();
        assert_eq!(size.shared_bytes, tile_bytes + 4096);
        assert!(size.metadata_bytes > 100);
        assert!(matches!(retained_footprint(&doc, 10), Err(RetainedFootprintError::MetadataLimit(10))));
    }
}
