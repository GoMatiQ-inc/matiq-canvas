//! Structures and utilities used for decoding zstd formatted data

pub mod errors;
mod frame_decoder;
mod streaming_decoder;

pub use dictionary::Dictionary;
pub use frame_decoder::{BlockDecodingStrategy, FrameDecoder, DEFAULT_MAX_WINDOW_SIZE};
pub use streaming_decoder::StreamingDecoder;

pub(crate) mod block_decoder;
pub(crate) mod decode_buffer;
pub(crate) mod dictionary;
pub(crate) mod frame;
pub(crate) mod literals_section_decoder;
mod ringbuffer;
#[allow(dead_code)]
pub(crate) mod scratch;
pub(crate) mod sequence_execution;
pub(crate) mod sequence_section_decoder;

/// Parse the existing frame header without allocating its window.
/// The caller may reserve the bounded window before replaying these header bytes to the decoder.
pub fn frame_window_size(source:impl crate::io::Read)->Result<(u64,u8),errors::FrameDecoderError>{
    let(header,length)=frame::read_frame_header(source)?;
    Ok((header.window_size()?,length))
}
