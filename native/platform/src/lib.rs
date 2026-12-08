//! Canvas-owned held-handle platform boundary.
//! Callers keep their unsafe-code prohibitions; this leaf has no external dependencies.
#![deny(unsafe_op_in_unsafe_fn)]
pub mod windows;
