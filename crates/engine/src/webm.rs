//! Lossless WebM remuxer for two finite, clear, single-track files.
//! Preserve compressed blocks, including Opus delay and discard padding. Rebuild
//! the track IDs, millisecond cluster times, seek positions and keyframe cues.
use crate::{Result, disk};
use std::{
    fs::File,
    io::{self, Read, Seek, SeekFrom, Write},
};
const BAD: &str = "Unsupported or incomplete WebM tracks. Choose another quality.";
const SEG: u32 = 0x18538067;
const INFO: u32 = 0x1549a966;
const TRACKS: u32 = 0x1654ae6b;
const CLUSTER: u32 = 0x1f43b675;
const CUES: u32 = 0x1c53bb6b;
const MAX: usize = 64 * 1024 * 1024;
fn uint(b: &[u8]) -> Result<u64> {
    if b.is_empty() || b.len() > 8 {
        return Err(BAD.into());
    }
    Ok(b.iter().fold(0, |x, &y| x << 8 | u64::from(y)))
}
fn head(r: &mut impl Read) -> Result<(u32, u64)> {
    fn vint(r: &mut impl Read, id: bool) -> Result<u64> {
        let mut b = [0; 8];
        r.read_exact(&mut b[..1]).map_err(|_| BAD)?;
        let n = b[0].leading_zeros() as usize + 1;
        if n > if id { 4 } else { 8 } {
            return Err(BAD.into());
        }
        if !id {
            b[0] ^= 1 << (8 - n)
        }
        r.read_exact(&mut b[1..n]).map_err(|_| BAD)?;
        uint(&b[..n])
    }
    Ok((vint(r, true)? as u32, vint(r, false)?))
}
fn size(n: u64) -> [u8; 8] {
    (0x0100000000000000 | n).to_be_bytes()
}
fn id_bytes(id: u32) -> Vec<u8> {
    id.to_be_bytes()
        .into_iter()
        .skip_while(|v| *v == 0)
        .collect()
}
fn elem(id: u32, body: &[u8]) -> Vec<u8> {
    let mut b = id_bytes(id);
    if body.len() < 127 {
        b.push(128 + body.len() as u8)
    } else {
        b.extend(size(body.len() as u64))
    }
    b.extend_from_slice(body);
    b
}
fn number(id: u32, n: u64) -> Vec<u8> {
    elem(id, &n.to_be_bytes())
}
fn parts(mut data: &[u8]) -> Result<Vec<(u32, &[u8])>> {
    let mut items = Vec::new();
    while !data.is_empty() {
        let (id, len) = head(&mut data)?;
        let n = usize::try_from(len).map_err(|_| BAD)?;
        if n > data.len() || items.len() >= 65536 {
            return Err(BAD.into());
        }
        items.push((id, &data[..n]));
        data = &data[n..];
    }
    Ok(items)
}
fn field(buf: &[u8], id: u32) -> Result<&[u8]> {
    parts(buf)?
        .into_iter()
        .find(|(tag, _)| *tag == id)
        .map(|(_, b)| b)
        .ok_or_else(|| BAD.into())
}
fn read(f: &mut File, len: u64) -> Result<Vec<u8>> {
    if len > MAX as u64 {
        return Err(BAD.into());
    }
    let mut b = vec![0; len as usize];
    f.read_exact(&mut b).map_err(|_| BAD)?;
    Ok(b)
}
struct Block {
    time: i64,
    kind: u32,
    data: Vec<u8>,
    offset: usize,
}
struct Track<'a> {
    f: &'a mut File,
    header: Vec<u8>,
    info: Vec<u8>,
    entry: Vec<u8>,
    track: u8,
    end: u64,
    blocks: std::collections::VecDeque<Block>,
    last: i64,
}
impl<'a> Track<'a> {
    fn new(f: &'a mut File, track: u8) -> Result<Self> {
        f.rewind().map_err(disk)?;
        let (id, n) = head(f)?;
        if id != 0x1a45dfa3 || n > 4096 {
            return Err(BAD.into());
        }
        let header = read(f, n)?;
        if field(&header, 0x4282)? != b"webm" {
            return Err(BAD.into());
        }
        let (id, n) = head(f)?;
        let end = f.metadata().map_err(disk)?.len();
        if id != SEG || f.stream_position().map_err(disk)?.checked_add(n) != Some(end) {
            return Err(BAD.into());
        }
        let mut info = vec![];
        let mut entry = vec![];
        loop {
            let pos = f.stream_position().map_err(disk)?;
            let (id, n) = head(f)?;
            if id == CLUSTER {
                f.seek(SeekFrom::Start(pos)).map_err(disk)?;
                break;
            }
            if n > MAX as u64 {
                return Err(BAD.into());
            }
            match id {
                INFO => info = read(f, n)?,
                TRACKS => {
                    let list = read(f, n)?;
                    if parts(&list)?.iter().filter(|(id, _)| *id == 0xae).count() != 1 {
                        return Err(BAD.into());
                    }
                    let t = field(&list, 0xae)?;
                    let codec = field(t, 0x86)?;
                    if field(t, 0xd7)? != [1]
                        || field(t, 0x83)? != [track]
                        || (if track == 1 {
                            !matches!(codec, b"V_VP9" | b"V_AV1")
                        } else {
                            codec != b"A_OPUS"
                        })
                    {
                        return Err(BAD.into());
                    }
                    for (k, b) in parts(t)? {
                        match k {
                            0x6d80 => return Err(BAD.into()),
                            0xd7 | 0x73c5 => entry.extend(elem(k, &[track])),
                            0xbf => {}
                            _ => entry.extend(elem(k, b)),
                        }
                    }
                }
                _ => {
                    f.seek(SeekFrom::Current(n as i64)).map_err(disk)?;
                }
            }
        }
        if entry.is_empty() || uint(field(&info, 0x2ad7b1)?)? != 1_000_000 {
            return Err(BAD.into());
        }
        let mut t = Self {
            f,
            header,
            info,
            entry,
            track,
            end,
            blocks: Default::default(),
            last: -1,
        };
        t.load()?;
        if t.blocks.is_empty() {
            return Err(BAD.into());
        }
        Ok(t)
    }
    fn load(&mut self) -> Result<()> {
        while self.f.stream_position().map_err(disk)? < self.end {
            let (id, n) = head(self.f)?;
            let buf = read(self.f, n)?;
            if matches!(id, CUES | 0xec) {
                continue;
            }
            if id != CLUSTER {
                return Err(BAD.into());
            }
            let base = uint(field(&buf, 0xe7)?)?;
            if base > u32::MAX as u64 {
                return Err(BAD.into());
            }
            for (kind, raw) in parts(&buf)? {
                let offset = match kind {
                    0xa3 => 0,
                    0xa0 => {
                        let block = field(raw, 0xa1)?;
                        if block.len() < 4 || parts(raw)?.iter().any(|(id, _)| *id == 0xbf) {
                            return Err(BAD.into());
                        }
                        block.as_ptr() as usize - raw.as_ptr() as usize
                    }
                    0xe7 | 0xa7 | 0xab | 0xbf | 0xec => continue,
                    _ => return Err(BAD.into()),
                };
                let b = raw.get(offset..offset + 4).ok_or(BAD)?;
                if b[0] != 0x81 {
                    return Err(BAD.into());
                }
                let time = base as i64 + i64::from(i16::from_be_bytes([b[1], b[2]]));
                if time < 0 || time < self.last {
                    return Err(BAD.into());
                }
                self.last = time;
                self.blocks.push_back(Block {
                    time,
                    kind,
                    data: raw.to_vec(),
                    offset,
                });
            }
            if !self.blocks.is_empty() {
                break;
            }
        }
        Ok(())
    }
    fn time(&self) -> i64 {
        self.blocks.front().map_or(i64::MAX, |b| b.time)
    }
    fn take(&mut self, base: i64) -> Result<Vec<u8>> {
        let mut b = self.blocks.pop_front().ok_or(BAD)?;
        b.data[b.offset] = 0x80 | self.track;
        let rel = i16::try_from(b.time - base).map_err(|_| BAD)?;
        b.data[b.offset + 1..b.offset + 3].copy_from_slice(&rel.to_be_bytes());
        if self.blocks.is_empty() {
            self.load()?
        }
        Ok(elem(b.kind, &b.data))
    }
}
fn index(info: u64, tracks: u64, cues: u64) -> Vec<u8> {
    let mut body = Vec::new();
    for (id, pos) in [(INFO, info), (TRACKS, tracks), (CUES, cues)] {
        body.extend(elem(
            0x4dbb,
            &[elem(0x53ab, &id_bytes(id)), number(0x53ac, pos)].concat(),
        ));
    }
    elem(0x114d9b74, &body)
}
pub fn join(
    video: &mut File,
    audio: &mut File,
    out: &mut File,
    check: impl Fn() -> Result<()>,
) -> Result<()> {
    let mut v = Track::new(video, 1)?;
    let mut a = Track::new(audio, 2)?;
    let mut write = io::BufWriter::new(out);
    write
        .write_all(&elem(0x1a45dfa3, &v.header))
        .map_err(disk)?;
    write.write_all(&SEG.to_be_bytes()).map_err(disk)?;
    write.write_all(&size(0)).map_err(disk)?;
    let start = write.stream_position().map_err(disk)?;
    let blank = index(0, 0, 0);
    let info = elem(INFO, &v.info);
    let tracks = elem(
        TRACKS,
        &[elem(0xae, &v.entry), elem(0xae, &a.entry)].concat(),
    );
    for obj in [&blank, &info, &tracks] {
        write.write_all(obj).map_err(disk)?
    }
    let mut cues = Vec::new();
    while v.time() != i64::MAX || a.time() != i64::MAX {
        check()?;
        let time = v.time().min(a.time());
        let pos = write.stream_position().map_err(disk)? - start;
        let mut cluster = number(0xe7, time as u64);
        if let Some(key) = v.blocks.front()
            && key.kind == 0xa3
            && key.data[3] & 0x80 != 0
            && key.time - time < 1000
        {
            let where_ = [elem(0xf7, &[1]), number(0xf1, pos)].concat();
            cues.extend(elem(
                0xbb,
                &[number(0xb3, time as u64), elem(0xb7, &where_)].concat(),
            ));
        }
        loop {
            let next = v.time().min(a.time());
            if next == i64::MAX || next - time > 30000 || cluster.len() >= MAX {
                break;
            }
            if v.time() <= a.time() {
                if v.time() > time
                    && v.blocks
                        .front()
                        .is_some_and(|b| b.kind == 0xa3 && b.data[3] & 0x80 != 0)
                {
                    break;
                }
                cluster.extend(v.take(time)?);
            } else {
                cluster.extend(a.take(time)?)
            }
        }
        write.write_all(&elem(CLUSTER, &cluster)).map_err(disk)?;
    }
    if v.last.abs_diff(a.last) > 2000 || cues.is_empty() {
        return Err(BAD.into());
    }
    let cue_pos = write.stream_position().map_err(disk)? - start;
    write.write_all(&elem(CUES, &cues)).map_err(disk)?;
    let end = write.stream_position().map_err(disk)?;
    write.seek(SeekFrom::Start(start - 8)).map_err(disk)?;
    write.write_all(&size(end - start)).map_err(disk)?;
    write
        .write_all(&index(
            blank.len() as u64,
            (blank.len() + info.len()) as u64,
            cue_pos,
        ))
        .map_err(disk)?;
    write.flush().map_err(disk)
}
#[test]
fn truncated_elements_rejected() {
    assert!(parts(&[0xff, 0x83, 1]).is_err());
    assert!(parts(&[0, 1, 2]).is_err());
    let data = elem(CLUSTER, &number(0xe7, 1234));
    assert_eq!(
        uint(field(field(&data, CLUSTER).unwrap(), 0xe7).unwrap()).unwrap(),
        1234
    )
}
