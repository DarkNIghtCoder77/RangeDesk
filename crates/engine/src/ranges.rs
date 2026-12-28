//! Only fully validated and synced intervals are reusable.
pub type Span = (u64, u64);
pub fn gaps(done: &[Span], total: u64) -> Vec<Span> {
    let mut sorted = done.to_vec();
    sorted.sort_unstable();
    let mut cursor = 0;
    let mut missing = Vec::new();
    for (a, b) in sorted {
        if b <= a || a >= total {
            continue;
        }
        if a > cursor {
            missing.push((cursor, a))
        }
        cursor = cursor.max(b.min(total))
    }
    if cursor < total {
        missing.push((cursor, total))
    }
    missing
}
pub fn split(gaps: Vec<Span>, step: u64) -> Vec<Span> {
    let mut result = vec![];
    for (mut a, b) in gaps {
        while a < b {
            let next = b.min(a.saturating_add(step));
            result.push((a, next));
            a = next
        }
    }
    result
}
// Preserve 64-bit offsets in webviews. Read numeric snapshots from earlier builds too.
pub(crate) mod wire {
    use super::Span;
    use serde::{Deserialize, Deserializer, Serialize, Serializer};
    pub fn serialize<S: Serializer>(ranges: &[Span], s: S) -> Result<S::Ok, S::Error> {
        ranges
            .iter()
            .map(|(a, b)| (a.to_string(), b.to_string()))
            .collect::<Vec<_>>()
            .serialize(s)
    }
    #[derive(Deserialize)]
    #[serde(untagged)]
    enum Offset {
        Text(String),
        Number(u64),
    }
    impl Offset {
        fn parse<E: serde::de::Error>(self) -> Result<u64, E> {
            match self {
                Self::Text(s) => s.parse().map_err(E::custom),
                Self::Number(n) => Ok(n),
            }
        }
    }
    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<Span>, D::Error> {
        Vec::<(Offset, Offset)>::deserialize(d)?
            .into_iter()
            .map(|(a, b)| Ok((a.parse()?, b.parse()?)))
            .collect()
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn coverage() {
        assert_eq!(gaps(&[(0, 8388608)], 33554432), vec![(8388608, 33554432)]);
        let high = 1u64 << 36;
        assert_eq!(
            gaps(&[(0, high), (high + 7, high + 20)], high + 20),
            vec![(high, high + 7)]
        );
        let mut seed = 71u64;
        let mut rand = || {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
            (seed >> 32) % 120
        };
        for _ in 0..500 {
            let spans = (0..20).map(|_| (rand(), rand())).collect::<Vec<_>>();
            let missing = split(gaps(&spans, 100), 7);
            for n in 0..100 {
                assert_eq!(
                    missing.iter().filter(|&&(a, b)| a <= n && n < b).count(),
                    usize::from(!spans.iter().any(|&(a, b)| a <= n && n < b))
                )
            }
        }
    }
}
