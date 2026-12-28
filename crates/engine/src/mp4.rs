//! Lossless interleave of two clear, single-track, fragmented MP4 files.
//! Keep media payloads and decode times unchanged. Only movie timescale,
//! track identifiers and fragment sequence numbers need reconciling.
use crate::{Result, disk};
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom, Write},
};
const BAD: &str = "Unsupported or incomplete MP4 tracks. Choose another quality.";
const MAX_HEADER: usize = 8 * 1024 * 1024;

fn num(b: &[u8], i: usize) -> Result<u32> {
    Ok(u32::from_be_bytes(
        b.get(i..i + 4).ok_or(BAD)?.try_into().unwrap(),
    ))
}
fn put(b: &mut [u8], i: usize, n: u32) -> Result<()> {
    b.get_mut(i..i + 4)
        .ok_or(BAD)?
        .copy_from_slice(&n.to_be_bytes());
    Ok(())
}
fn child(b: &[u8], name: &[u8; 4]) -> Result<usize> {
    let mut i = 0;
    let mut found = None;
    while i < b.len() {
        let n = num(b, i)? as usize;
        if n < 8 || n > b.len() - i {
            return Err(BAD.into());
        }
        if &b[i + 4..i + 8] == name && found.replace(i).is_some() {
            return Err(BAD.into());
        }
        i += n;
    }
    found.ok_or_else(|| BAD.into())
}
fn atom(b: &[u8], name: &[u8; 4]) -> Result<Vec<u8>> {
    let i = child(b, name)?;
    Ok(b[i..i + num(b, i)? as usize].to_vec())
}
fn boxed(name: &[u8; 4], data: &[&[u8]]) -> Vec<u8> {
    let size = 8 + data.iter().map(|s| s.len()).sum::<usize>();
    let mut out = Vec::with_capacity(size);
    out.extend_from_slice(&(size as u32).to_be_bytes());
    out.extend_from_slice(name);
    for part in data {
        out.extend_from_slice(part)
    }
    out
}
fn init(moov: &[u8], id: u32, movie_scale: u32) -> Result<(Vec<u8>, Vec<u8>, u32, u32)> {
    if moov
        .windows(4)
        .any(|w| matches!(w, b"pssh" | b"encv" | b"enca" | b"tenc"))
    {
        return Err(BAD.into());
    }
    let mut trak = atom(moov, b"trak")?;
    let mdia = atom(&trak[8..], b"mdia")?;
    let handler = atom(&mdia[8..], b"hdlr")?;
    if handler.get(16..20) != Some(if id == 1 { b"vide" } else { b"soun" }) {
        return Err(BAD.into());
    }
    let scale = timescale(&atom(&mdia[8..], b"mdhd")?)?;
    let source_scale = timescale(&atom(moov, b"mvhd")?)?;
    let i = 8 + child(&trak[8..], b"tkhd")?;
    if num(&trak, i)? != 92 || trak[i + 8] != 0 {
        return Err(BAD.into());
    }
    put(&mut trak, i + 20, id)?;
    let duration = (u64::from(num(&trak, i + 28)?) * u64::from(movie_scale)
        / u64::from(source_scale))
    .try_into()
    .map_err(|_| BAD)?;
    put(&mut trak, i + 28, duration)?;
    if movie_scale != source_scale
        && let Ok(edts) = child(&trak[8..], b"edts")
    {
        let start = 8 + edts;
        let size = num(&trak, start)? as usize;
        let elst = start + 8 + child(&trak[start + 8..start + size], b"elst")?;
        if num(&trak, elst)? != 28 || num(&trak, elst + 8)? != 0 || num(&trak, elst + 12)? != 1 {
            return Err(BAD.into());
        }
        put(&mut trak, elst + 16, duration)?;
    }
    let mut trex = atom(&atom(moov, b"mvex")?[8..], b"trex")?;
    put(&mut trex, 12, id)?;
    Ok((trak, trex, scale, duration))
}
fn timescale(b: &[u8]) -> Result<u32> {
    let scale = num(b, 20)?;
    if b[8] != 0 || scale == 0 {
        return Err(BAD.into());
    }
    Ok(scale)
}
struct Fragment {
    header: Vec<u8>,
    len: u64,
    time: u64,
}
struct Track<'a> {
    file: &'a mut File,
    id: u32,
    scale: u32,
    next: Option<Fragment>,
}
fn read_header(f: &mut File) -> Result<Option<[u8; 8]>> {
    let mut h = [0; 8];
    if f.read(&mut h[..1]).map_err(disk)? == 0 {
        return Ok(None);
    }
    f.read_exact(&mut h[1..]).map_err(disk)?;
    if num(&h, 0)? < 8 {
        return Err(BAD.into());
    }
    Ok(Some(h))
}
fn read_box(f: &mut File, h: [u8; 8]) -> Result<Vec<u8>> {
    let n = num(&h, 0)? as usize;
    if n > MAX_HEADER {
        return Err(BAD.into());
    }
    let mut b = h.to_vec();
    b.resize(n, 0);
    f.read_exact(&mut b[8..]).map_err(disk)?;
    Ok(b)
}
fn start(f: &mut File) -> Result<(Vec<u8>, Vec<u8>)> {
    f.rewind().map_err(disk)?;
    let h = read_header(f)?.ok_or(BAD)?;
    if &h[4..] != b"ftyp" {
        return Err(BAD.into());
    }
    let ftyp = read_box(f, h)?;
    let h = read_header(f)?.ok_or(BAD)?;
    if &h[4..] != b"moov" {
        return Err(BAD.into());
    }
    Ok((ftyp, read_box(f, h)?))
}
impl Track<'_> {
    fn advance(&mut self) -> Result<()> {
        while let Some(h) = read_header(self.file)? {
            if matches!(&h[4..], b"sidx" | b"free" | b"mfra") {
                self.file
                    .seek(SeekFrom::Current(i64::from(num(&h, 0)?) - 8))
                    .map_err(disk)?;
                continue;
            }
            if &h[4..] != b"moof" {
                return Err(BAD.into());
            }
            let mut header = read_box(self.file, h)?;
            let traf = 8 + child(&header[8..], b"traf")?;
            let end = traf + num(&header, traf)? as usize;
            let payload = &mut header[traf + 8..end];
            let tfhd = child(payload, b"tfhd")?;
            // Data offsets must be relative to the start of this fragment.
            if num(payload, tfhd)? < 16 || num(payload, tfhd + 8)? & 0x20001 != 0x20000 {
                return Err(BAD.into());
            }
            put(payload, tfhd + 12, self.id)?;
            let time = atom(payload, b"tfdt")?;
            let t = match time.get(8) {
                Some(0) => u64::from(num(&time, 12)?),
                Some(1) => u64::from_be_bytes(time.get(12..20).ok_or(BAD)?.try_into().unwrap()),
                _ => return Err(BAD.into()),
            };
            let mdat = read_header(self.file)?.ok_or(BAD)?;
            if &mdat[4..] != b"mdat" {
                return Err(BAD.into());
            }
            let len = u64::from(num(&mdat, 0)?) - 8;
            header.extend_from_slice(&mdat);
            self.next = Some(Fragment {
                header,
                len,
                time: t,
            });
            return Ok(());
        }
        self.next = None;
        Ok(())
    }
}
pub fn join(
    video: &mut File,
    audio: &mut File,
    out: &mut File,
    check: impl Fn() -> Result<()>,
) -> Result<()> {
    let (ftyp, v) = start(video)?;
    let (_, a) = start(audio)?;
    let mut mvhd = atom(&v[8..], b"mvhd")?;
    let scale = timescale(&mvhd)?;
    let (vt, vx, vs, vd) = init(&v[8..], 1, scale)?;
    let (at, ax, as_, ad) = init(&a[8..], 2, scale)?;
    if vd.abs_diff(ad) > scale.saturating_mul(2) || mvhd.len() != 108 {
        return Err(BAD.into());
    }
    put(&mut mvhd, 24, vd.max(ad))?;
    put(&mut mvhd, 104, 3)?;
    let mvex = boxed(b"mvex", &[&vx, &ax]);
    out.write_all(&ftyp).map_err(disk)?;
    out.write_all(&boxed(b"moov", &[&mvhd, &vt, &at, &mvex]))
        .map_err(disk)?;
    let mut v = Track {
        file: video,
        id: 1,
        scale: vs,
        next: None,
    };
    let mut a = Track {
        file: audio,
        id: 2,
        scale: as_,
        next: None,
    };
    v.advance()?;
    a.advance()?;
    if v.next.is_none() || a.next.is_none() {
        return Err(BAD.into());
    }
    let mut seq = 0u32;
    loop {
        check()?;
        let track = match (&v.next, &a.next) {
            (None, None) => break,
            (None, _) => &mut a,
            (_, None) => &mut v,
            (Some(x), Some(y))
                if u128::from(x.time) * u128::from(a.scale)
                    <= u128::from(y.time) * u128::from(v.scale) =>
            {
                &mut v
            }
            _ => &mut a,
        };
        let mut fragment = track.next.take().ok_or(BAD)?;
        let i = 8 + child(&fragment.header[8..fragment.header.len() - 8], b"mfhd")?;
        if num(&fragment.header, i)? != 16 {
            return Err(BAD.into());
        }
        seq = seq.checked_add(1).ok_or(BAD)?;
        put(&mut fragment.header, i + 12, seq)?;
        out.write_all(&fragment.header).map_err(disk)?;
        if std::io::copy(&mut track.file.take(fragment.len), out).map_err(disk)? != fragment.len {
            return Err(BAD.into());
        }
        track.advance()?;
    }
    Ok(())
}
#[test]
fn rejects_truncation_duplicates_and_oversize() {
    let one = boxed(b"test", &[b"abc"]);
    assert_eq!(atom(&one, b"test").unwrap(), one);
    assert!(child(&one[..10], b"test").is_err());
    assert!(child(&[one.clone(), one].concat(), b"test").is_err());
    assert!(child(&[255; 16], b"test").is_err());
    assert!(child(&[0; 8], b"test").is_err());
}
