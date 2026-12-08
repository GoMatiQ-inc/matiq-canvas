//! Minimal ZIP container: we write STORE entries (the payloads are already
//! zstd-compressed) and read STORE or DEFLATE entries (so a bundle that was
//! unzipped and re-zipped by another tool still loads). No ZIP64, no
//! encryption, no multi-disk archives.

use std::borrow::Cow;
use std::collections::HashMap;
use std::io::{Read,Write};

use crate::FormatError;

const LOCAL_SIG: u32 = 0x0403_4b50;
const CENTRAL_SIG: u32 = 0x0201_4b50;
const EOCD_SIG: u32 = 0x0605_4b50;

/// CRC-32 (IEEE), as stored in ZIP headers.
pub fn crc32(data: &[u8]) -> u32 {
    crc32fast::hash(data)
}

/// Streaming writer for STORE entries.
pub struct ZipWriter {
    out: Vec<u8>,
    central: Vec<u8>,
    count: u16,
}

impl Default for ZipWriter {
    fn default() -> Self {
        Self::new()
    }
}

impl ZipWriter {
    /// Creates an empty archive of STORE entries.
    pub fn new() -> Self {
        ZipWriter { out: Vec::new(), central: Vec::new(), count: 0 }
    }

    /// Reserves the complete archive from its entry names and payload sizes.
    pub(crate) fn with_entries<'a>(entries: impl IntoIterator<Item = (&'a str, usize)>) -> Result<Self, FormatError> {
        let (size, directory) = entries.into_iter().try_fold((22usize, 0usize), |(size, directory), (name, bytes)| {
            let directory = directory.checked_add(46 + name.len());
            let size = size.checked_add(76).and_then(|n| n.checked_add(name.len())).and_then(|n| n.checked_add(name.len())).and_then(|n| n.checked_add(bytes));
            size.zip(directory).ok_or_else(|| FormatError::Unsupported("zip size overflow".into()))
        })?;
        let mut writer = Self::new();
        writer.out.try_reserve_exact(size).map_err(|_| FormatError::LimitExceeded("not enough memory for zip".into()))?;
        writer.central.try_reserve_exact(directory).map_err(|_| FormatError::LimitExceeded("not enough memory for zip directory".into()))?;
        Ok(writer)
    }

    /// Adds a STORE entry, rejecting names or data that exceed ZIP field limits.
    /// The entry path has a 16-bit byte length, independent of filesystem limits.
    pub fn add(&mut self, name: &str, data: &[u8]) -> Result<(), FormatError> {
        if self.count == u16::MAX {
            return Err(FormatError::Unsupported("more than 65535 zip entries (ZIP64 not supported)".into()));
        }
        let (local, central) = stored_headers(name, data, self.out.len() as u64)?;
        self.out.try_reserve(30usize.checked_add(name.len()).and_then(|n| n.checked_add(data.len())).ok_or_else(|| FormatError::Unsupported("zip entry size overflow".into()))?).map_err(|_| FormatError::LimitExceeded("not enough memory for zip entry".into()))?;
        self.central.try_reserve(46 + name.len()).map_err(|_| FormatError::LimitExceeded("not enough memory for zip directory".into()))?;
        self.out.extend_from_slice(&local);
        self.out.extend_from_slice(name.as_bytes());
        self.out.extend_from_slice(data);
        self.central.extend_from_slice(&central);
        self.central.extend_from_slice(name.as_bytes());
        self.count += 1;
        Ok(())
    }

    /// Appends the central directory and returns the complete archive.
    pub fn finish(mut self) -> Result<Vec<u8>, FormatError> {
        let cd_offset = u32::try_from(self.out.len()).map_err(|_| FormatError::Unsupported("zip over 4 GiB".into()))?;
        let cd_size = u32::try_from(self.central.len()).map_err(|_| FormatError::Unsupported("zip directory over 4 GiB".into()))?;
        self.out.try_reserve(self.central.len().saturating_add(22)).map_err(|_| FormatError::LimitExceeded("not enough memory to finish zip".into()))?;
        self.out.extend_from_slice(&self.central);
        self.out.extend_from_slice(&end_record(self.count, cd_size, cd_offset));
        Ok(self.out)
    }
}

// Both output transports use exactly the same STORE headers, names, CRC and end record.
fn stored_headers(name: &str, data: &[u8], offset: u64) -> Result<([u8; 30], [u8; 46]), FormatError> {
    stored_headers_values(name,data.len()as u64,crc32(data),offset)
}
fn stored_headers_values(name:&str,length:u64,crc:u32,offset:u64)->Result<([u8;30],[u8;46]),FormatError>{
    let size = u32::try_from(length).map_err(|_| FormatError::Unsupported("zip entry over 4 GiB".into()))?;
    let offset = u32::try_from(offset).map_err(|_| FormatError::Unsupported("zip over 4 GiB".into()))?;
    let length = u16::try_from(name.len()).map_err(|_| FormatError::Unsupported("zip entry path exceeds the 65535-byte format limit".into()))?;
    let mut local = [0u8; 30];
    local[0..4].copy_from_slice(&LOCAL_SIG.to_le_bytes());
    local[4..6].copy_from_slice(&20u16.to_le_bytes());
    local[6..8].copy_from_slice(&0x0800u16.to_le_bytes());
    local[12..14].copy_from_slice(&0x21u16.to_le_bytes());
    local[14..18].copy_from_slice(&crc.to_le_bytes());
    local[18..22].copy_from_slice(&size.to_le_bytes());
    local[22..26].copy_from_slice(&size.to_le_bytes());
    local[26..28].copy_from_slice(&length.to_le_bytes());
    let mut central = [0u8; 46];
    central[0..4].copy_from_slice(&CENTRAL_SIG.to_le_bytes());
    central[4..6].copy_from_slice(&20u16.to_le_bytes());
    central[6..8].copy_from_slice(&20u16.to_le_bytes());
    central[8..10].copy_from_slice(&0x0800u16.to_le_bytes());
    central[14..16].copy_from_slice(&0x21u16.to_le_bytes());
    central[16..20].copy_from_slice(&crc.to_le_bytes());
    central[20..24].copy_from_slice(&size.to_le_bytes());
    central[24..28].copy_from_slice(&size.to_le_bytes());
    central[28..30].copy_from_slice(&length.to_le_bytes());
    central[42..46].copy_from_slice(&offset.to_le_bytes());
    Ok((local, central))
}

fn end_record(count: u16, size: u32, offset: u32) -> [u8; 22] {
    let mut end = [0u8; 22];
    end[0..4].copy_from_slice(&EOCD_SIG.to_le_bytes());
    end[8..10].copy_from_slice(&count.to_le_bytes());
    end[10..12].copy_from_slice(&count.to_le_bytes());
    end[12..16].copy_from_slice(&size.to_le_bytes());
    end[16..20].copy_from_slice(&offset.to_le_bytes());
    end
}

/// STORE output directly into the caller's sink. Only the bounded directory is retained.
enum StreamOutput<'a>{
    Write(&'a mut dyn std::io::Write),
    Seek(&'a mut dyn crate::atomic::WriteSeek),
}
impl std::io::Write for StreamOutput<'_>{
    fn write(&mut self,bytes:&[u8])->std::io::Result<usize>{
        match self{Self::Write(out)=>out.write(bytes),Self::Seek(out)=>out.write(bytes)}
    }
    fn flush(&mut self)->std::io::Result<()>{match self{Self::Write(out)=>out.flush(),Self::Seek(out)=>out.flush()}}
}
struct CrcDrain<'a,'b>{output:&'a mut StreamOutput<'b>,bytes:u64,limit:u64,crc:crc32fast::Hasher}
impl std::io::Write for CrcDrain<'_,'_>{
    fn write(&mut self,data:&[u8])->std::io::Result<usize>{
        if data.len()as u64>self.limit.saturating_sub(self.bytes){return Err(std::io::Error::other("Keep the streamed ZIP entry and reserved directory within ZIP32."));}
        let n=self.output.write(data)?;let part=data.get(..n).ok_or_else(||std::io::Error::other("Keep a valid byte count from the owned ZIP sink."))?;
        self.crc.update(part);self.bytes+=n as u64;Ok(n)
    }
    fn flush(&mut self)->std::io::Result<()>{self.output.flush()}
}
pub struct ZipStreamWriter<'a> {
    output: StreamOutput<'a>,
    central: Vec<u8>,
    directory_bytes: usize,
    expected: u16,
    count: u16,
    position: u64,
    _metadata: photocraft_raster::memory::Reservation,
}

impl<'a> ZipStreamWriter<'a> {
    pub fn with_names<'n>(output: &'a mut dyn std::io::Write, names: impl IntoIterator<Item = &'n str>) -> Result<Self, FormatError> {
        Self::with_output(StreamOutput::Write(output),names)
    }
    pub fn with_seek_names<'n>(output:&'a mut dyn crate::atomic::WriteSeek,names:impl IntoIterator<Item=&'n str>)->Result<Self,FormatError>{
        if output.stream_position()?!=0{return Err(FormatError::corrupt("start the streamed native ZIP sink at byte zero"));}
        Self::with_output(StreamOutput::Seek(output),names)
    }
    fn with_output<'n>(output:StreamOutput<'a>,names:impl IntoIterator<Item=&'n str>)->Result<Self,FormatError>{
        let (count, directory_bytes) = names.into_iter().try_fold((0usize, 0usize), |(count, size), name| {
            if name.len() > u16::MAX as usize { return Err(FormatError::Unsupported("zip entry path exceeds the 65535-byte format limit".into())); }
            if count == u16::MAX as usize { return Err(FormatError::Unsupported("more than 65535 zip entries (ZIP64 not supported)".into())); }
            let size = size.checked_add(46 + name.len()).ok_or_else(|| FormatError::Unsupported("zip directory size overflow".into()))?;
            Ok((count + 1, size))
        })?;
        let expected = u16::try_from(count).map_err(|_| FormatError::Unsupported("more than 65535 zip entries (ZIP64 not supported)".into()))?;
        let metadata = photocraft_raster::memory::try_reserve_operation(directory_bytes as u64).map_err(FormatError::LimitExceeded)?;
        let mut central = Vec::new();
        central.try_reserve_exact(directory_bytes).map_err(|_| FormatError::LimitExceeded("not enough memory for zip directory".into()))?;
        Ok(Self { output, central, directory_bytes, expected, count: 0, position: 0, _metadata: metadata })
    }

    pub fn add(&mut self, name: &str, data: &[u8]) -> Result<(), FormatError> {
        if self.count >= self.expected || self.central.len().saturating_add(46).saturating_add(name.len()) > self.directory_bytes {
            return Err(FormatError::LimitExceeded("zip entries exceed the reserved directory".into()));
        }
        let (local, central) = stored_headers(name, data, self.position)?;
        self.output.write_all(&local)?;
        self.output.write_all(name.as_bytes())?;
        self.output.write_all(data)?;
        self.position = self.position.checked_add(30 + name.len() as u64 + data.len() as u64).ok_or_else(|| FormatError::Unsupported("zip size overflow".into()))?;
        self.central.extend_from_slice(&central);
        self.central.extend_from_slice(name.as_bytes());
        self.count += 1;
        Ok(())
    }

    /// Encode one bounded payload directly into its existing seekable atomic sink.
    /// Count/CRC are patched with the same STORE headers after successful encoding.
    pub(crate) fn can_stream(&self)->bool{matches!(self.output,StreamOutput::Seek(_))}
    pub fn add_streamed(&mut self,name:&str,encode:&mut dyn FnMut(&mut dyn std::io::Write)->std::io::Result<()>)->Result<(),FormatError>{
        use std::io::{Seek,SeekFrom,Write};
        if !matches!(self.output,StreamOutput::Seek(_)){return Err(FormatError::Unsupported("Use an owned seekable sink before streaming an encoded ZIP entry.".into()));}
        if self.count>=self.expected||self.central.len().saturating_add(46).saturating_add(name.len())>self.directory_bytes{
            return Err(FormatError::LimitExceeded("zip entries exceed the reserved directory".into()));
        }
        let payload=self.position.checked_add(30+name.len()as u64).ok_or_else(||FormatError::Unsupported("zip size overflow".into()))?;
        let limit=(u32::MAX as u64).checked_sub(payload).and_then(|n|n.checked_sub(self.directory_bytes as u64+22)).ok_or_else(||FormatError::Unsupported("zip over4GiB including reserved directory".into()))?;
        let(local,_)=stored_headers_values(name,0,0,self.position)?;
        self.output.write_all(&local)?;self.output.write_all(name.as_bytes())?;
        let mut drain=CrcDrain{output:&mut self.output,bytes:0,limit,crc:crc32fast::Hasher::new()};
        encode(&mut drain)?;let length=drain.bytes;let crc=drain.crc.finalize();
        let end=payload.checked_add(length).ok_or_else(||FormatError::Unsupported("zip size overflow".into()))?;
        let(local,central)=stored_headers_values(name,length,crc,self.position)?;
        if let StreamOutput::Seek(output)=&mut self.output{
            if output.stream_position()?!=end{return Err(FormatError::corrupt("preserve the owned ZIP payload cursor until its header is complete"));}
            output.seek(SeekFrom::Start(self.position))?;output.write_all(&local)?;output.seek(SeekFrom::Start(end))?;
        }
        self.position=end;self.central.extend_from_slice(&central);self.central.extend_from_slice(name.as_bytes());self.count+=1;Ok(())
    }

    pub fn finish(mut self) -> Result<(), FormatError> {
        if self.count != self.expected { return Err(FormatError::corrupt("write every reserved zip entry before publication")); }
        let offset = u32::try_from(self.position).map_err(|_| FormatError::Unsupported("zip over 4 GiB".into()))?;
        let size = u32::try_from(self.central.len()).map_err(|_| FormatError::Unsupported("zip directory over 4 GiB".into()))?;
        self.output.write_all(&self.central)?;
        self.output.write_all(&end_record(self.count, size, offset))?;
        Ok(())
    }
}

/// A stable, read-only archive source. Reads are positional and never open a path.
/// The caller keeps the source alive and verifies its identity around document loading.
pub trait ReadAt {
    fn len(&self) -> usize;
    fn read_at(&self, offset: usize, output: &mut [u8]) -> std::io::Result<usize>;
}

/// Positional access to an already-open regular file, without ambient filesystem authority.
#[cfg(any(unix, windows))]
pub struct FileReadAt<'a> {
    file: &'a std::fs::File,
    length: usize,
    #[cfg(windows)]
    reader: std::fs::File,
    #[cfg(windows)]
    cursor: std::sync::Mutex<()>,
}

#[cfg(any(unix, windows))]
impl<'a> FileReadAt<'a> {
    pub fn new(file: &'a std::fs::File) -> Result<Self, FormatError> {
        let metadata = file.metadata()?;
        if !metadata.is_file() { return Err(FormatError::corrupt("archive source is not a regular file")); }
        let length = usize::try_from(metadata.len()).map_err(|_| FormatError::LimitExceeded("archive length exceeds this platform".into()))?;
        Ok(Self { file, length, #[cfg(windows)] reader: reopen_reader(file)?, #[cfg(windows)] cursor: std::sync::Mutex::new(()) })
    }
}

// Windows positional reads must not mutate the borrowed source's shared cursor.
// ReOpenFile uses the already held file object, never its replaceable pathname.
#[cfg(windows)]
fn reopen_reader(file: &std::fs::File) -> std::io::Result<std::fs::File> {
    photocraft_raster::owned_windows::reopen(file, false)
}

#[cfg(any(unix, windows))]
impl ReadAt for FileReadAt<'_> {
    fn len(&self) -> usize { self.length }
    fn read_at(&self, offset: usize, output: &mut [u8]) -> std::io::Result<usize> {
        #[cfg(unix)]
        { std::os::unix::fs::FileExt::read_at(self.file, output, offset as u64) }
        #[cfg(windows)]
        {
            let _guard = self.cursor.lock().map_err(|_| std::io::Error::other("archive reader ownership needs recovery"))?;
            // ReOpenFile pins the same kernel file object with an independent cursor.
            // Never seek or restore the caller's shared descriptor, even through clones.
            std::os::windows::fs::FileExt::seek_read(&self.reader, output, offset as u64)
        }
    }
}

enum Input<'a> {
    Bytes(&'a [u8]),
    Positional { source: &'a dyn ReadAt, length: usize },
}

impl<'a> Input<'a> {
    fn len(&self) -> usize { match self { Self::Bytes(bytes) => bytes.len(), Self::Positional { length, .. } => *length } }
    fn read_at(&self, offset: usize, output: &mut [u8]) -> std::io::Result<usize> {
        match self {
            Self::Bytes(bytes) => {
                let count = output.len().min(bytes.len().saturating_sub(offset));
                if count != 0 { output[..count].copy_from_slice(&bytes[offset..offset + count]); }
                Ok(count)
            }
            Self::Positional { source, .. } => source.read_at(offset, output),
        }
    }
    fn range(&self, start: usize, length: usize) -> Result<Cow<'a, [u8]>, FormatError> {
        let end = start.checked_add(length).filter(|end| *end <= self.len()).ok_or_else(|| FormatError::corrupt("truncated zip"))?;
        if let Self::Bytes(bytes) = self { return Ok(Cow::Borrowed(&bytes[start..end])); }
        let mut bytes = Vec::new();
        bytes.try_reserve_exact(length).map_err(|_| FormatError::LimitExceeded("not enough memory for zip metadata".into()))?;
        bytes.resize(length, 0);
        let mut at = 0;
        while at < length {
            match self.read_at(start + at, &mut bytes[at..]) {
                Ok(0) => return Err(FormatError::corrupt("truncated zip")),
                Ok(n) if n <= length - at => at += n,
                Ok(_) => return Err(FormatError::corrupt("zip source returned an invalid byte count")),
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) => return Err(error.into()),
            }
        }
        Ok(Cow::Owned(bytes))
    }
}

struct EntryRead<'r, 'a> { input: &'r Input<'a>, position: usize, end: usize }
impl Read for EntryRead<'_, '_> {
    fn read(&mut self, output: &mut [u8]) -> std::io::Result<usize> {
        let length = output.len().min(self.end.saturating_sub(self.position));
        if length == 0 { return Ok(0); }
        loop {
            match self.input.read_at(self.position, &mut output[..length]) {
                Ok(n) if n <= length => { self.position += n; return Ok(n); }
                Ok(_) => return Err(std::io::Error::other("zip source returned an invalid byte count")),
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(error) => return Err(error),
            }
        }
    }
}

#[derive(Debug, Clone)]
pub struct Entry {
    pub name: String,
    method: u16,
    crc: u32,
    compressed: usize,
    uncompressed: usize,
    data_offset: usize,
}

/// Read-only ZIP index over borrowed bytes or a caller-owned positional source.
pub struct ZipReader<'a> {
    bytes: Input<'a>,
    _metadata: Option<photocraft_raster::memory::Reservation>,
    /// All entries, in central-directory order. Treat as read-only: `find`
    /// looks names up through an index built from this list in `new`.
    pub entries: Vec<Entry>,
    /// Name -> index of the first entry with that name, so `find` is O(1)
    /// instead of a scan per lookup (a bundle reads one entry per tile).
    by_name: HashMap<Cow<'a, str>, usize>,
}

fn u16_at(b: &[u8], o: usize) -> Result<u16, FormatError> {
    o.checked_add(2).and_then(|end| b.get(o..end)).map(|s| u16::from_le_bytes([s[0], s[1]])).ok_or_else(|| FormatError::corrupt("truncated zip"))
}
fn u32_at(b: &[u8], o: usize) -> Result<u32, FormatError> {
    o.checked_add(4).and_then(|end| b.get(o..end)).map(|s| u32::from_le_bytes([s[0], s[1], s[2], s[3]])).ok_or_else(|| FormatError::corrupt("truncated zip"))
}

impl<'a> ZipReader<'a> {
    /// Checks ZIP record bounds and indexes the first entry for each name.
    pub fn new(bytes: &'a [u8]) -> Result<Self, FormatError> {
        Self::from_input(Input::Bytes(bytes))
    }

    /// Index only the ZIP metadata; entry bodies stay in the caller-owned source.
    pub fn from_read_at(source: &'a dyn ReadAt) -> Result<Self, FormatError> {
        Self::from_input(Input::Positional { source, length: source.len() })
    }

    fn from_input(bytes: Input<'a>) -> Result<Self, FormatError> {
        if bytes.len() < 22 { return Err(FormatError::corrupt("not a zip archive (too short)")); }
        let tail_start = bytes.len().saturating_sub(22 + 65535);
        let tail = bytes.range(tail_start, bytes.len() - tail_start)?;
        let local_eocd = (0..=tail.len() - 22).rev().find(|&i| {
            if u32_at(&tail, i).ok() != Some(EOCD_SIG) { return false; }
            let comment_end = u16_at(&tail, i + 20).ok().and_then(|length| i.checked_add(22)?.checked_add(usize::from(length)));
            let directory_end = u32_at(&tail, i + 16).ok().zip(u32_at(&tail, i + 12).ok())
                .and_then(|(offset, size)| usize::try_from(offset).ok()?.checked_add(usize::try_from(size).ok()?));
            comment_end == Some(tail.len()) && directory_end == Some(tail_start + i)
        }).ok_or_else(|| FormatError::corrupt("zip end-of-central-directory not found"))?;
        let eocd = tail_start + local_eocd;
        let count = u16_at(&tail, local_eocd + 10)? as usize;
        let cd_size = u32_at(&tail, local_eocd + 12)? as usize;
        let cd_off = u32_at(&tail, local_eocd + 16)? as usize;
        let cd_end = cd_off.checked_add(cd_size).filter(|end| *end <= eocd).ok_or_else(|| FormatError::corrupt("zip central directory out of range"))?;
        let metadata = if matches!(&bytes, Input::Positional { .. }) {
            let required = (cd_size as u64).saturating_mul(3).saturating_add((count as u64).saturating_mul(128)).saturating_add(65557);
            Some(photocraft_raster::memory::try_reserve_operation(required).map_err(FormatError::LimitExceeded)?)
        } else { None };
        let central = bytes.range(cd_off, cd_end - cd_off)?;
        let mut entries = Vec::with_capacity(count.min(cd_size / 46));
        let mut by_name = HashMap::with_capacity(entries.capacity());
        let mut p = 0usize;
        for _ in 0..count {
            let header_end = p.checked_add(46).filter(|end| *end <= central.len()).ok_or_else(|| FormatError::corrupt("truncated zip central directory entry"))?;
            if u32_at(&central, p)? != CENTRAL_SIG { return Err(FormatError::corrupt("bad zip central directory entry")); }
            let flags = u16_at(&central, p + 8)?;
            let method = u16_at(&central, p + 10)?;
            let crc = u32_at(&central, p + 16)?;
            let compressed = u32_at(&central, p + 20)? as usize;
            let uncompressed = u32_at(&central, p + 24)? as usize;
            let nlen = u16_at(&central, p + 28)? as usize;
            let elen = u16_at(&central, p + 30)? as usize;
            let clen = u16_at(&central, p + 32)? as usize;
            let local = u32_at(&central, p + 42)? as usize;
            let name_end = header_end.checked_add(nlen).filter(|end| *end <= central.len()).ok_or_else(|| FormatError::corrupt("zip entry name out of range"))?;
            let raw_name = central.get(header_end..name_end).ok_or_else(|| FormatError::corrupt("truncated zip name"))?;
            let name = match &bytes {
                Input::Bytes(all) => {
                    let all: &'a [u8] = all;
                    String::from_utf8_lossy(&all[cd_off + header_end..cd_off + name_end])
                }
                Input::Positional { .. } => Cow::Owned(String::from_utf8_lossy(raw_name).into_owned()),
            };
            if flags & 1 != 0 { return Err(FormatError::Unsupported("encrypted zip entries".into())); }
            let entry_end = name_end.checked_add(elen).and_then(|end| end.checked_add(clen)).filter(|end| *end <= central.len()).ok_or_else(|| FormatError::corrupt("zip central directory entry out of range"))?;
            let header = bytes.range(local, 30)?;
            if u32_at(&header, 0)? != LOCAL_SIG { return Err(FormatError::corrupt("bad zip local header")); }
            let lnlen = u16_at(&header, 26)? as usize;
            let lelen = u16_at(&header, 28)? as usize;
            let data_offset = local.checked_add(30).and_then(|offset| offset.checked_add(lnlen)).and_then(|offset| offset.checked_add(lelen)).ok_or_else(|| FormatError::corrupt("zip data offset overflow"))?;
            if data_offset.checked_add(compressed).is_none_or(|end| end > bytes.len()) { return Err(FormatError::corrupt(format!("zip entry `{name}` out of range"))); }
            by_name.entry(name.clone()).or_insert(entries.len());
            entries.push(Entry { name: name.into_owned(), method, crc, compressed, uncompressed, data_offset });
            p = entry_end;
        }
        Ok(ZipReader { bytes, entries, by_name, _metadata: metadata })
    }

    pub fn find(&self, name: &str) -> Option<&Entry> {
        self.by_name.get(name).and_then(|&i| self.entries.get(i))
    }

    /// Entry payload (decompressed), at most `max` bytes, CRC-checked.
    pub fn read(&self, e: &Entry, max: usize) -> Result<Vec<u8>, FormatError> {
        if e.uncompressed > max { return Err(FormatError::LimitExceeded(format!("zip entry `{}` is {} bytes (max {max})", e.name, e.uncompressed))); }
        let end = e.data_offset.checked_add(e.compressed).filter(|end| *end <= self.bytes.len()).ok_or_else(|| FormatError::corrupt(format!("zip entry `{}` out of range", e.name)))?;
        let _working = if matches!(&self.bytes, Input::Positional { .. }) {
            Some(photocraft_raster::memory::try_reserve_operation((e.uncompressed as u64).saturating_mul(2).saturating_add(65536)).map_err(FormatError::LimitExceeded)?)
        } else { None };
        let reader = std::io::BufReader::with_capacity(65536, EntryRead { input: &self.bytes, position: e.data_offset, end });
        decode_entry(reader, e, max)
    }

    /// Visit a bounded decoded ZIP entry without retaining its complete compressed payload.
    /// CRC and complete declared length are checked after the consumer finishes.
    pub fn visit_by_name(&self,name:&str,max:usize,consume:&mut dyn FnMut(&mut dyn std::io::Read)->std::io::Result<()>)->Result<(),FormatError>{
        let entry=self.find(name).ok_or_else(||FormatError::corrupt(format!("missing ZIP member {name}")))?;
        if entry.uncompressed>max{return Err(FormatError::LimitExceeded(format!("zip member {name} is {} bytes (max {max})",entry.uncompressed)))}
        let end=entry.data_offset.checked_add(entry.compressed).filter(|end|*end<=self.bytes.len()).ok_or_else(||FormatError::corrupt(format!("zip member {name} out of range")))?;
        let _working=photocraft_raster::memory::try_reserve_operation(192<<10).map_err(FormatError::LimitExceeded)?;
        let reader=std::io::BufReader::with_capacity(65536,EntryRead{input:&self.bytes,position:entry.data_offset,end});
        match entry.method{
            0=>{
                if entry.compressed!=entry.uncompressed{return Err(FormatError::corrupt(format!("zip member {name} has wrong size")))}
                visit_decoded(reader,entry,consume)
            }
            8=>visit_decoded(flate2::bufread::DeflateDecoder::new(reader),entry,consume),
            method=>Err(FormatError::Unsupported(format!("zip compression method {method} for {name}"))),
        }
    }

    pub fn read_by_name(&self, name: &str, max: usize) -> Result<Vec<u8>, FormatError> {
        let e = self.find(name).ok_or_else(|| FormatError::corrupt(format!("missing `{name}`")))?;
        self.read(e, max)
    }
}

fn visit_decoded(reader:impl std::io::Read,entry:&Entry,consume:&mut dyn FnMut(&mut dyn std::io::Read)->std::io::Result<()>)->Result<(),FormatError>{
    struct Checked<R>{reader:R,count:usize,expected:usize,crc:crc32fast::Hasher}
    impl<R:std::io::Read> std::io::Read for Checked<R>{
        fn read(&mut self,out:&mut[u8])->std::io::Result<usize>{
            if out.is_empty(){return Ok(0)}
            let limit=out.len().min(65536).min(self.expected.saturating_sub(self.count).saturating_add(1));
            let n=self.reader.read(&mut out[..limit])?;
            if n>self.expected.saturating_sub(self.count){return Err(std::io::Error::other("Refuse a ZIP entry larger than its declared decoded length"))}
            self.crc.update(&out[..n]);self.count+=n;
            if n==0&&self.count!=self.expected{return Err(std::io::Error::other("Refuse a truncated ZIP entry before publishing decoded source bytes"))}
            Ok(n)
        }
    }
    let mut checked=Checked{reader,count:0,expected:entry.uncompressed,crc:crc32fast::Hasher::new()};
    consume(&mut checked)?;
    let mut drain=[0;65536];while checked.read(&mut drain).map_err(|error|FormatError::corrupt(format!("zip member {}: {error}",entry.name)))?!=0{}
    if checked.count!=entry.uncompressed{return Err(FormatError::corrupt(format!("zip member {} has wrong size",entry.name)))}
    if checked.crc.finalize()!=entry.crc{return Err(FormatError::corrupt(format!("zip member {} failed its CRC check",entry.name)))}
    Ok(())
}

/// The same size-limited decoder and CRC oracle serve byte slices and positional files.
fn decode_entry(reader: impl std::io::BufRead, e: &Entry, max: usize) -> Result<Vec<u8>, FormatError> {
    let data = match e.method {
        0 => {
            if e.compressed != e.uncompressed { return Err(FormatError::corrupt(format!("zip entry `{}` has wrong size", e.name))); }
            let mut out = Vec::new();
            out.try_reserve_exact(e.uncompressed).map_err(|_| FormatError::LimitExceeded("not enough memory for zip entry".into()))?;
            out.resize(e.uncompressed, 0);
            let mut reader = reader;
            reader.read_exact(&mut out).map_err(|error| FormatError::corrupt(format!("zip entry `{}`: {error}", e.name)))?;
            out
        }
        8 => {
            let mut out = Vec::with_capacity(e.uncompressed.min(e.compressed.saturating_mul(1032)).min(64 << 20));
            flate2::bufread::DeflateDecoder::new(reader).take((e.uncompressed as u64).saturating_add(1)).read_to_end(&mut out)
                .map_err(|error| FormatError::corrupt(format!("zip entry `{}`: {error}", e.name)))?;
            out
        }
        method => return Err(FormatError::Unsupported(format!("zip compression method {method} for `{}`", e.name))),
    };
    if data.len() != e.uncompressed || data.len() > max { return Err(FormatError::corrupt(format!("zip entry `{}` has wrong size", e.name))); }
    if crc32(&data) != e.crc { return Err(FormatError::corrupt(format!("zip entry `{}` failed its CRC check", e.name))); }
    Ok(data)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crc_known_value() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }

    /// ZIP entry paths have a format limit even when each component is short.
    #[test]
    fn entry_path_length_is_checked_before_writing() {
        let mut writer = ZipWriter::new();
        for name in ["dir/".repeat(16384), "é/".repeat(21846)] {
            assert!(matches!(writer.add(&name, b"invalid"), Err(FormatError::Unsupported(_))));
            assert!(writer.out.is_empty() && writer.central.is_empty());
        }
        let name = "dir/".repeat(16383) + "end";
        writer.add(&name, b"valid").unwrap();
        let bytes = writer.finish().unwrap();
        assert_eq!(ZipReader::new(&bytes).unwrap().read_by_name(&name, 5).unwrap(), b"valid");
    }

    #[test]
    fn roundtrip() {
        let mut w = ZipWriter::new();
        w.add("a.txt", b"hello").unwrap();
        w.add("dir/b.bin", &[0, 1, 2, 3]).unwrap();
        w.add("empty", &[]).unwrap();
        let bytes = w.finish().unwrap();
        let r = ZipReader::new(&bytes).unwrap();
        assert_eq!(r.entries.len(), 3);
        assert_eq!(r.read_by_name("a.txt", 100).unwrap(), b"hello");
        assert_eq!(r.read_by_name("dir/b.bin", 100).unwrap(), [0, 1, 2, 3]);
        assert!(r.read_by_name("empty", 0).unwrap().is_empty());
        assert!(matches!(r.read_by_name("a.txt", 3), Err(FormatError::LimitExceeded(_))));
        assert!(r.by_name.keys().all(|name| matches!(name, Cow::Borrowed(_))));
    }

    fn archive_with_comment(comment: &[u8]) -> Vec<u8> {
        let mut writer = ZipWriter::new();
        writer.add("manifest.json", b"project content").unwrap();
        let mut bytes = writer.finish().unwrap();
        let length_offset = bytes.len() - 2;
        bytes[length_offset..].copy_from_slice(&u16::try_from(comment.len()).unwrap().to_le_bytes());
        bytes.extend_from_slice(comment);
        bytes
    }

    #[test]
    fn directory_signature_inside_comment_does_not_hide_entries() {
        for length in [22, 32, usize::from(u16::MAX)] {
            let mut comment = vec![0; length];
            comment[..4].copy_from_slice(&EOCD_SIG.to_le_bytes());
            let bytes = archive_with_comment(&comment);
            let reader = ZipReader::new(&bytes).unwrap();
            assert_eq!(reader.entries.len(), 1, "comment length {length}");
            assert_eq!(reader.read_by_name("manifest.json", 100).unwrap(), b"project content");
        }
    }

    #[test]
    fn archive_comments_support_empty_short_and_maximum_lengths() {
        for length in [0, 1, 21, 22, 100, usize::from(u16::MAX)] {
            let bytes = archive_with_comment(&vec![b'x'; length]);
            let reader = ZipReader::new(&bytes).unwrap();
            assert_eq!(reader.read_by_name("manifest.json", 100).unwrap(), b"project content", "comment length {length}");
        }
    }

    #[test]
    fn central_directory_digital_signature_remains_supported() {
        let mut bytes = archive_with_comment(b"signed archive");
        let eocd = bytes.len() - 22 - b"signed archive".len();
        let signature = [0x50, 0x4b, 0x05, 0x05, 3, 0, 1, 2, 3];
        let size = u32_at(&bytes, eocd + 12).unwrap() + signature.len() as u32;
        bytes[eocd + 12..eocd + 16].copy_from_slice(&size.to_le_bytes());
        bytes.splice(eocd..eocd, signature);
        let reader = ZipReader::new(&bytes).unwrap();
        assert_eq!(reader.read_by_name("manifest.json", 100).unwrap(), b"project content");
    }

    #[test]
    fn truncated_archive_comment_is_rejected() {
        let mut bytes = archive_with_comment(b"comment");
        bytes.pop();
        assert!(ZipReader::new(&bytes).is_err());
    }

    #[test]
    fn crc_matches_bitwise_reference() {
        // Bit-at-a-time IEEE CRC-32 as the oracle, over lengths that cross
        // any SIMD / slicing block size.
        fn reference(data: &[u8]) -> u32 {
            let mut c = 0xFFFF_FFFFu32;
            for &b in data {
                c ^= u32::from(b);
                for _ in 0..8 {
                    c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
                }
            }
            !c
        }
        let data: Vec<u8> = (0..1000u32).map(|i| (i.wrapping_mul(2_654_435_761) >> 13) as u8).collect();
        for len in [0, 1, 7, 15, 16, 17, 63, 64, 65, 255, 256, 1000] {
            assert_eq!(crc32(&data[..len]), reference(&data[..len]), "len {len}");
        }
    }

    #[test]
    fn find_locates_every_entry_in_a_large_archive() {
        let mut w = ZipWriter::new();
        let n = 3000u32;
        for i in 0..n {
            w.add(&format!("tiles/{i:05}.zst"), &i.to_le_bytes()).unwrap();
        }
        let bytes = w.finish().unwrap();
        let r = ZipReader::new(&bytes).unwrap();
        assert_eq!(r.entries.len(), n as usize);
        for i in (0..n).rev() {
            let name = format!("tiles/{i:05}.zst");
            let e = r.find(&name).unwrap();
            assert_eq!(e.name, name);
            assert_eq!(r.read(e, 4).unwrap(), i.to_le_bytes());
        }
        assert!(r.find("tiles/missing.zst").is_none());
        assert!(r.find("").is_none());
    }

    #[test]
    fn duplicate_names_resolve_to_the_first_entry() {
        let mut w = ZipWriter::new();
        w.add("a", b"first").unwrap();
        w.add("b", b"other").unwrap();
        w.add("a", b"second").unwrap();
        let bytes = w.finish().unwrap();
        let r = ZipReader::new(&bytes).unwrap();
        assert_eq!(r.entries.len(), 3);
        assert_eq!(r.read_by_name("a", 100).unwrap(), b"first");
        assert_eq!(r.read_by_name("b", 100).unwrap(), b"other");
    }

    /// Reservation changes neither entry bytes nor final output, and avoids growth.
    #[test]
    fn whole_archive_reservation_preserves_output() {
        let entries = [("层/é.png", &b"image"[..]), ("empty", &b""[..]), ("empty", &b"duplicate"[..])];
        for entries in [&entries[..0], &entries[..]] {
            let mut previous = ZipWriter::new();
            let mut reserved = ZipWriter::with_entries(entries.iter().map(|(name, data)| (*name, data.len()))).unwrap();
            let (capacity, directory) = (reserved.out.capacity(), reserved.central.capacity());
            for (name, data) in entries {
                previous.add(name, data).unwrap();
                reserved.add(name, data).unwrap();
            }
            assert_eq!(reserved.central.capacity(), directory);
            let bytes = reserved.finish().unwrap();
            assert_eq!(bytes.capacity(), capacity);
            assert_eq!(bytes, previous.finish().unwrap());
        }
        assert!(matches!(ZipWriter::with_entries([("x", usize::MAX)]), Err(FormatError::Unsupported(_))));
        assert!(matches!(ZipWriter::with_entries([("x", isize::MAX as usize)]), Err(FormatError::LimitExceeded(_))));
    }

    /// Invalid UTF-8 names retain their lossy spelling and first-entry lookup.
    #[test]
    fn name_index_borrows_unicode_and_owns_lossy_names() {
        let mut writer = ZipWriter::new();
        for name in ["层/é.png", "a", "b"] {
            writer.add(name, name.as_bytes()).unwrap();
        }
        let mut bytes = writer.finish().unwrap();
        let mut p = u32_at(&bytes, bytes.len() - 6).unwrap() as usize;
        p += 46 + "层/é.png".len();
        bytes[p + 46] = 0xff;
        bytes[p + 47 + 46] = 0xfe;
        let reader = ZipReader::new(&bytes).unwrap();
        assert_eq!(reader.read_by_name("层/é.png", 100).unwrap(), "层/é.png".as_bytes());
        assert!(matches!(reader.by_name.get_key_value("层/é.png").unwrap().0, Cow::Borrowed(_)));
        assert!(matches!(reader.by_name.get_key_value("�").unwrap().0, Cow::Owned(_)));
        assert_eq!(reader.read_by_name("�", 1).unwrap(), b"a");
    }

    #[test]
    fn crc_mismatch_detected() {
        let mut w = ZipWriter::new();
        w.add("a", b"hello").unwrap();
        let mut bytes = w.finish().unwrap();
        let pos = bytes.windows(5).position(|x| x == b"hello").unwrap();
        bytes[pos] = b'j';
        let r = ZipReader::new(&bytes).unwrap();
        assert!(r.read_by_name("a", 100).is_err());
    }

    #[test]
    fn slice_deflate_matches_buffered_reader_and_preserves_checks() {
        use std::io::Write as _;

        let content = b"PhotoCraft ZIP payload".repeat(5000);
        let mut encoder = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::none());
        encoder.write_all(&content).unwrap();
        let compressed = encoder.finish().unwrap();
        assert!(compressed.len() > 32 * 1024);
        let mut previous = Vec::new();
        flate2::read::DeflateDecoder::new(compressed.as_slice()).read_to_end(&mut previous).unwrap();
        let mut writer = ZipWriter::new();
        writer.add("payload", &compressed).unwrap();
        let bytes = writer.finish().unwrap();
        let reader = ZipReader::new(&bytes).unwrap();
        let mut entry = reader.entries[0].clone();
        entry.method = 8;
        entry.uncompressed = content.len();
        entry.crc = crc32(&content);
        assert_eq!(reader.read(&entry, content.len()).unwrap(), previous);
        assert!(matches!(reader.read(&entry, content.len() - 1), Err(FormatError::LimitExceeded(_))));
        entry.crc ^= 1;
        assert!(matches!(reader.read(&entry, content.len()), Err(FormatError::Corrupt(_))));
        entry.crc ^= 1;
        entry.compressed /= 2;
        assert!(matches!(reader.read(&entry, content.len()), Err(FormatError::Corrupt(_))));
    }

    /// A false small size must stop expansion before decoding the rest of the stream.
    #[test]
    fn deflate_surplus_stops_before_a_corrupt_suffix() {
        // Exceed miniz's internal 32 KiB output buffer before the corrupt block.
        let raw = [&[0, 0xff, 0xff, 0, 0][..], &[b'x'; 65535], &[7]].concat();
        let reader = ZipReader { bytes: Input::Bytes(&raw), entries: Vec::new(), by_name: HashMap::new(), _metadata: None };
        for declared in [0, 7] {
            let entry = Entry { name: "surplus".into(), method: 8, crc: 0, compressed: raw.len(), uncompressed: declared, data_offset: 0 };
            let err = reader.read(&entry, usize::MAX).unwrap_err();
            assert!(err.to_string().contains("wrong size"), "{err}");
        }
    }

    /// Correct output length and CRC do not replace the final DEFLATE block.
    #[test]
    fn deflate_requires_a_complete_stream_including_empty_entries() {
        for (raw, content) in [(&[0, 1, 0, 0xfe, 0xff, b'x', 1, 0, 0, 0xff, 0xff][..], &b"x"[..]), (&[3, 0][..], &b""[..])] {
            let reader = ZipReader { bytes: Input::Bytes(raw), entries: Vec::new(), by_name: HashMap::new(), _metadata: None };
            let mut entry =
                Entry { name: "complete".into(), method: 8, crc: crc32(content), compressed: raw.len(), uncompressed: content.len(), data_offset: 0 };
            assert_eq!(reader.read(&entry, content.len()).unwrap(), content);
            for cut in 0..raw.len() {
                entry.compressed = cut;
                assert!(matches!(reader.read(&entry, content.len()), Err(FormatError::Corrupt(_))), "cut at {cut}");
            }
        }
    }

    /// An unlimited caller budget still checks a DEFLATE entry's declared size.
    #[test]
    fn deflated_entry_with_unbounded_limit_round_trips() {
        use std::io::Write as _;

        let content = b"DEFLATE-compressed PhotoCraft project content, with a valid CRC.";
        let mut encoder = flate2::write::DeflateEncoder::new(Vec::new(), flate2::Compression::default());
        encoder.write_all(content).unwrap();
        let compressed = encoder.finish().unwrap();

        // Construct a standards-conforming DEFLATE entry from the store-only
        // writer: keep its actual compressed bytes, but set the ZIP method,
        // original length and CRC in *both* the local and central headers.
        let mut writer = ZipWriter::new();
        writer.add("manifest.json", &compressed).unwrap();
        let mut bytes = writer.finish().unwrap();
        let eocd = bytes.len() - 22;
        let central = u32_at(&bytes, eocd + 16).unwrap() as usize;
        let crc = crc32(content).to_le_bytes();
        let length = (content.len() as u32).to_le_bytes();

        bytes[8..10].copy_from_slice(&8u16.to_le_bytes());
        bytes[14..18].copy_from_slice(&crc);
        bytes[22..26].copy_from_slice(&length);
        bytes[central + 10..central + 12].copy_from_slice(&8u16.to_le_bytes());
        bytes[central + 16..central + 20].copy_from_slice(&crc);
        bytes[central + 24..central + 28].copy_from_slice(&length);

        let archive = ZipReader::new(&bytes).unwrap();
        assert_eq!(archive.read_by_name("manifest.json", usize::MAX).unwrap(), content);
        assert_eq!(archive.read_by_name("manifest.json", content.len()).unwrap(), content);
        assert!(matches!(archive.read_by_name("manifest.json", content.len() - 1), Err(FormatError::LimitExceeded(_))));

        // A tiny archive with a forged 4 GiB size must be rejected without
        // trying to allocate its claimed output capacity in advance.
        let mut forged = bytes;
        forged[22..26].copy_from_slice(&u32::MAX.to_le_bytes());
        forged[central + 24..central + 28].copy_from_slice(&u32::MAX.to_le_bytes());
        let archive = ZipReader::new(&forged).unwrap();
        assert!(matches!(archive.read_by_name("manifest.json", usize::MAX), Err(FormatError::Corrupt(_))));
    }

    #[test]
    fn an_entry_from_another_archive_is_an_error_not_a_panic() {
        let mut big = ZipWriter::new();
        big.add("a", &[7; 4096]).unwrap();
        let big = big.finish().unwrap();
        let foreign = ZipReader::new(&big).unwrap().entries[0].clone();
        let mut small = ZipWriter::new();
        small.add("a", b"x").unwrap();
        let small = small.finish().unwrap();
        let r = ZipReader::new(&small).unwrap();
        assert!(matches!(r.read(&foreign, usize::MAX), Err(FormatError::Corrupt(_))));
    }

    #[test]
    fn offset_access_rejects_overflow() {
        assert!(u16_at(&[], usize::MAX).is_err());
        assert!(u32_at(&[], usize::MAX - 3).is_err());
    }
}

#[cfg(test)]
mod streaming_visit_tests{
 use super::*;
 use std::{io::Write,sync::atomic::{AtomicUsize,Ordering}};
 fn raw()->Vec<u8>{let mut state=0x817264u32;(0..262145).map(|_|{state^=state<<13;state^=state>>17;state^=state<<5;state as u8}).collect()}
 fn archive(method:u16,raw:&[u8],truncate:usize)->Vec<u8>{
  let mut encoded=if method==8{
   let mut encoder=flate2::write::DeflateEncoder::new(Vec::new(),flate2::Compression::default());encoder.write_all(raw).unwrap();encoder.finish().unwrap()
  }else{raw.to_vec()};
  encoded.truncate(encoded.len().saturating_sub(truncate));
  let mut zip=ZipWriter::new();zip.add("source",&encoded).unwrap();let mut bytes=zip.finish().unwrap();
  let cd=u32_at(&bytes,bytes.len()-22+16).unwrap()as usize;
  bytes[8..10].copy_from_slice(&method.to_le_bytes());bytes[cd+10..cd+12].copy_from_slice(&method.to_le_bytes());
  bytes[14..18].copy_from_slice(&crc32(raw).to_le_bytes());bytes[cd+16..cd+20].copy_from_slice(&crc32(raw).to_le_bytes());
  bytes[22..26].copy_from_slice(&(raw.len()as u32).to_le_bytes());bytes[cd+24..cd+28].copy_from_slice(&(raw.len()as u32).to_le_bytes());bytes
 }
 struct Fragmented<'a>{bytes:&'a[u8],largest:AtomicUsize}
 impl ReadAt for Fragmented<'_>{
  fn len(&self)->usize{self.bytes.len()}
  fn read_at(&self,offset:usize,out:&mut[u8])->std::io::Result<usize>{
   self.largest.fetch_max(out.len(),Ordering::Relaxed);
   let bytes=self.bytes.get(offset..).unwrap_or(&[]);let n=out.len().min(bytes.len()).min(997);out[..n].copy_from_slice(&bytes[..n]);Ok(n)
  }
 }
 #[test]fn stored_and_deflated_positional_entries_match_legacy_and_finish_crc_after_short_consumer(){
  let raw=raw();for method in[0,8]{
   let bytes=archive(method,&raw,0);let source=Fragmented{bytes:&bytes,largest:AtomicUsize::new(0)};let reader=ZipReader::from_read_at(&source).unwrap();
   assert_eq!(reader.read_by_name("source",raw.len()).unwrap(),raw);
   source.largest.store(0,Ordering::Relaxed); // Measure the streaming route independently of the legacy allocating control.
   let mut actual=Vec::new();reader.visit_by_name("source",raw.len(),&mut|input|{input.read_to_end(&mut actual)?;Ok(())}).unwrap();assert_eq!(actual,raw);
   let mut prefix=[0;17];reader.visit_by_name("source",raw.len(),&mut|input|input.read_exact(&mut prefix)).unwrap();assert_eq!(prefix,raw[..17]);
   assert!(source.largest.load(Ordering::Relaxed)<=65536);
   let mut wrong=bytes.clone();let cd=u32_at(&wrong,wrong.len()-22+16).unwrap()as usize;wrong[cd+16]^=1;wrong[14]^=1;
   let wrong=ZipReader::new(&wrong).unwrap();assert!(wrong.read_by_name("source",raw.len()).is_err());
   let error=wrong.visit_by_name("source",raw.len(),&mut|_|Ok(())).unwrap_err();assert!(error.to_string().contains("CRC"),"{error}");
  }
 }
 #[test]fn limits_truncation_surplus_and_consumer_errors_never_become_success(){
  let raw=raw();for method in[0,8]{
   let bytes=archive(method,&raw,0);let reader=ZipReader::new(&bytes).unwrap();let mut called=false;
   assert!(reader.visit_by_name("source",raw.len()-1,&mut|_|{called=true;Ok(())}).is_err());assert!(!called);
   assert!(reader.visit_by_name("source",raw.len(),&mut|_|Err(std::io::Error::other("Controlled spool consumer error"))).unwrap_err().to_string().contains("spool consumer"));
   let mut surplus=bytes.clone();let cd=u32_at(&surplus,surplus.len()-22+16).unwrap()as usize;
   surplus[22..26].copy_from_slice(&((raw.len()-1)as u32).to_le_bytes());surplus[cd+24..cd+28].copy_from_slice(&((raw.len()-1)as u32).to_le_bytes());
   let reader=ZipReader::new(&surplus).unwrap();assert!(reader.read_by_name("source",raw.len()).is_err());assert!(reader.visit_by_name("source",raw.len(),&mut|_|Ok(())).is_err());
  }
  let bytes=archive(8,&raw,7);let reader=ZipReader::new(&bytes).unwrap();assert!(reader.read_by_name("source",raw.len()).is_err());assert!(reader.visit_by_name("source",raw.len(),&mut|_|Ok(())).is_err());
 }
}


#[cfg(all(test, windows))]
mod windows_owned_reader_tests {
    use super::{FileReadAt, ReadAt};
    use std::{fs, io::{Seek, SeekFrom}, path::PathBuf, sync::atomic::{AtomicU64, Ordering}};
    static NEXT: AtomicU64 = AtomicU64::new(0);
    struct Root(PathBuf);
    impl Drop for Root { fn drop(&mut self) { fs::remove_dir_all(&self.0).unwrap(); } }
    #[test]
    fn independent_positional_readers_preserve_source_cursor_and_replaced_namespace() {
        let root = Root(std::env::temp_dir().join(format!("canvas-win-reader-{}-{}", std::process::id(), NEXT.fetch_add(1, Ordering::Relaxed))));
        fs::create_dir(&root.0).unwrap();
        let source = root.0.join("source.pcraft");
        let bytes: Vec<u8> = (0..131072).map(|n| (n % 251) as u8).collect();
        fs::write(&source, &bytes).unwrap();
        let file = fs::File::open(&source).unwrap();
        let mut borrowed = &file;
        borrowed.seek(SeekFrom::Start(117)).unwrap();
        let a = FileReadAt::new(&file).unwrap();
        let b = FileReadAt::new(&file).unwrap();
        fs::rename(&source, root.0.join("original-held.pcraft")).unwrap();
        fs::write(&source, vec![255; bytes.len()]).unwrap();
        std::thread::scope(|scope| {
            for (reader, base) in [(&a, 19usize), (&b, 70001usize)] {
                let bytes = &bytes;
                scope.spawn(move || {
                    let mut output = [0; 37];
                    for step in 0..1000 {
                        let at = base + step;
                        assert_eq!(reader.read_at(at, &mut output).unwrap(), output.len());
                        assert_eq!(&output, &bytes[at..at + output.len()]);
                    }
                });
            }
        });
        assert_eq!(borrowed.stream_position().unwrap(), 117);
        drop(a);drop(b);drop(file);
    }
}
