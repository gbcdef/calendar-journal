use crate::diagnostic::*;
use anyhow::{ensure, Context, Result};
use chrono::{DateTime, FixedOffset};
use roxmltree::{Document, Node, ParsingOptions};
use std::path::Path;
use std::sync::Arc;

pub const GPX: &str = "http://www.topografix.com/GPX/1/1";
pub type Time = DateTime<FixedOffset>;
#[derive(Clone, Debug)]
pub struct Point {
    pub time: Time,
    pub lat: f64,
    pub lon: f64,
    speed: Option<f64>,
    accuracy: f64,
    pub xml: Arc<str>,
}
impl Point {
    fn read(n: Node, source: &str) -> Result<Self> {
        let value = |name: &str| {
            n.descendants()
                .find(|x| x.has_tag_name(name))
                .and_then(|x| x.text())
                .map(str::trim)
        };
        let time = DateTime::parse_from_rfc3339(
            n.children()
                .find(|x| x.has_tag_name("time"))
                .and_then(|x| x.text())
                .unwrap_or("")
                .trim(),
        )
        .context(BAD_TIME)?;
        let lat: f64 = n
            .attribute("lat")
            .context(BAD_LATITUDE)?
            .parse()
            .context(BAD_LATITUDE)?;
        let lon: f64 = n
            .attribute("lon")
            .context(BAD_LONGITUDE)?
            .parse()
            .context(BAD_LONGITUDE)?;
        ensure!(
            (-90.0..=90.0).contains(&lat) && (-180.0..180.0).contains(&lon),
            BAD_COORDINATES
        );
        let speed = value("speed")
            .map(str::parse::<f64>)
            .transpose()?
            .map(|v| v * 3.6)
            .filter(|v| v.is_finite() && *v >= 0.);
        let accuracy = value("accuracy_horizontal")
            .unwrap_or("0")
            .parse::<f64>()
            .context(BAD_ACCURACY)?;
        ensure!(accuracy.is_finite(), BAD_ACCURACY);
        Ok(Self {
            time,
            lat,
            lon,
            speed,
            accuracy,
            xml: source[n.range()].into(),
        })
    }
    pub fn seconds(&self, b: &Self) -> f64 {
        (b.time - self.time).as_seconds_f64()
    }
    pub fn distance(&self, b: &Self) -> f64 {
        let dy = (b.lat - self.lat).to_radians();
        let dx = (b.lon - self.lon).to_radians();
        let h = (dy / 2.).sin().powi(2)
            + self.lat.to_radians().cos() * b.lat.to_radians().cos() * (dx / 2.).sin().powi(2);
        12742000. * h.sqrt().min(1.).asin()
    }
    fn jump(&self, b: &Self) -> bool {
        let d = self.distance(b);
        let limit = match (self.speed, b.speed) {
            (Some(a), Some(b)) => (2.5 * a.max(b) + 10.).max(35.),
            _ => 400.,
        };
        d > 35. && d * 3.6 / self.seconds(b) > limit
    }
    fn speed_to(&self, b: &Self) -> f64 {
        let geo = self.distance(b) * 3.6 / self.seconds(b);
        match (self.speed, b.speed) {
            (Some(a), Some(b)) => geo.min((a + b) / 2.),
            _ => geo,
        }
    }
}
#[derive(Default)]
pub struct Counts {
    pub segments: usize,
    pub points: usize,
    pub jumps: usize,
    pub breaks: usize,
    pub duplicates: usize,
    pub singletons: usize,
}
pub struct Part {
    pub points: Vec<Point>,
    pub namespaces: Arc<str>,
}
pub struct Group {
    pub file: String,
    pub ride: bool,
    pub parts: Vec<Part>,
}
impl Group {
    pub fn start(&self) -> Time {
        self.parts[0].points[0].time
    }
    pub fn end(&self) -> Time {
        self.parts.last().unwrap().points.last().unwrap().time
    }
    pub fn km(&self) -> f64 {
        self.parts.iter().map(|p| length(&p.points)).sum::<f64>() / 1000.
    }
    pub fn label(&self) -> &'static str {
        if self.ride {
            "坐车"
        } else {
            "步行"
        }
    }
    pub fn mode(&self) -> &'static str {
        if self.ride {
            "vehicle"
        } else {
            "walking"
        }
    }
}
fn length(points: &[Point]) -> f64 {
    points.windows(2).map(|w| w[0].distance(&w[1])).sum()
}
fn boundary(p: &[Point], threshold: f64) -> bool {
    let end = p.last().unwrap();
    let dt = p[0].seconds(end);
    dt <= 60.
        && (length(p) < 35.
            || (p[0].distance(end) * 3.6 >= dt * threshold
                && p.iter().all(|p| p.speed.is_some_and(|v| v >= threshold))))
}

// Classify edges, not vertices. Two adjacent modes share one endpoint.
fn classify(p: &[Point], threshold: f64) -> Vec<bool> {
    let speeds: Vec<_> = p.windows(2).map(|w| w[0].speed_to(&w[1])).collect();
    let mut rides = vec![false; speeds.len()];
    let mut runs = Vec::new();
    let mut i = 0;
    while i < speeds.len() {
        if speeds[i] < threshold {
            i += 1;
            continue;
        }
        let start = i;
        while i < speeds.len() && speeds[i] >= threshold && p[start].seconds(&p[i]) < 45. {
            i += 1;
        }
        let dt = p[start].seconds(&p[i]);
        let net = p[start].distance(&p[i]);
        let sustained = i - start >= 2 && dt >= 8. && net >= 40.;
        let fast =
            i - start >= 2 && net >= 35. && speeds[start..i].iter().all(|v| *v >= 3. * threshold);
        let sparse = net >= 200. && dt >= 8.;
        let mut acc: Vec<_> = p[start..=i].iter().map(|x| x.accuracy).collect();
        acc.sort_by(f64::total_cmp);
        let median = (acc[acc.len() / 2] + acc[(acc.len() - 1) / 2]) / 2.;
        if (sustained || fast || sparse) && net >= 3. * median && net * 3.6 / dt >= threshold * 0.7
        {
            runs.push((start, i))
        }
    }
    // Bridge brief stops and include the slower edges at departure and arrival.
    let mut last = 0;
    for (n, &(mut a, mut b)) in runs.iter().enumerate() {
        if n > 0 && a > last {
            let dt = p[last].seconds(&p[a]);
            if dt <= 180. && (a - last <= 2 || dt <= 30. || p[last].distance(&p[a]) < 65.) {
                a = last
            }
        }
        while a > last && speeds[a - 1] >= threshold * 0.65 {
            a -= 1;
        }
        let limit = runs.get(n + 1).map_or(speeds.len(), |r| r.0);
        while b < limit && speeds[b] >= threshold * 0.65 {
            b += 1;
        }
        if n == 0 && boundary(&p[..=a], threshold) {
            a = 0
        }
        if n + 1 == runs.len() && boundary(&p[b..], threshold) {
            b = speeds.len()
        }
        rides[a..b].fill(true);
        last = b;
    }
    rides
}
pub fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}
pub fn parse(
    path: &Path,
    counts: &mut Counts,
    gap: f64,
    classified: bool,
    web: bool,
) -> Result<Vec<Group>> {
    let bytes = std::fs::read(path)?;
    let source = if bytes.starts_with(&[0xff, 0xfe]) || bytes.starts_with(&[0xfe, 0xff]) {
        ensure!(bytes.len() % 2 == 0, INCOMPLETE_UTF16);
        let decode = if bytes[0] == 0xff {
            u16::from_le_bytes
        } else {
            u16::from_be_bytes
        };
        let units = bytes[2..]
            .chunks_exact(2)
            .map(|b| decode([b[0], b[1]]))
            .collect::<Vec<_>>();
        String::from_utf16(&units).context(BAD_UTF16)?
    } else {
        String::from_utf8(bytes).context(BAD_ENCODING)?
    };
    let file = path.file_name().unwrap().to_string_lossy().to_string();
    let doc = Document::parse_with_options(
        &source,
        ParsingOptions {
            allow_dtd: false,
            nodes_limit: 2_000_000,
            ..Default::default()
        },
    )
    .context(BAD_XML)?;
    let root = doc.root_element();
    ensure!(
        root.has_tag_name("gpx")
            && matches!(root.tag_name().namespace(), None | Some(GPX))
            && root.attribute("version").unwrap_or("1.1") == "1.1",
        BAD_VERSION
    );
    let mut groups = vec![];
    for trk in root.children().filter(|n| n.has_tag_name("trk")) {
        let ride = if classified {
            let kind = trk
                .children()
                .find(|n| n.has_tag_name("type"))
                .and_then(|n| n.text());
            ensure!(
                matches!(kind, Some("walking" | "vehicle")),
                "需要已分类的 GPX"
            );
            kind == Some("vehicle")
        } else {
            false
        };
        let mut parts = vec![];
        for seg in trk.children().filter(|n| n.has_tag_name("trkseg")) {
            // Keep extension prefixes inherited from the input, once per segment.
            let mut ns = String::new();
            for attr in seg.namespaces() {
                if let Some(prefix) = attr.name() {
                    ns.push_str(&format!(" xmlns:{prefix}=\"{}\"", escape(attr.uri())))
                }
            }
            ensure!(ns.len() <= 16384, LONG_NAMESPACE);
            let namespaces: Arc<str> = ns.into();
            let mut points: Vec<Point> = vec![];
            for (i, n) in seg
                .children()
                .filter(|n| n.has_tag_name("trkpt"))
                .enumerate()
            {
                counts.points += 1;
                ensure!(!web || counts.points <= 120000, TRACK_POINT_LIMIT);
                let p = Point::read(n, &source)
                    .with_context(|| format!("段内第 {} 个轨迹点无效", i + 1))?;
                if let Some(prev) = points.last().filter(|_| !classified) {
                    let dt = prev.seconds(&p);
                    ensure!(dt >= 0., BAD_ORDER);
                    if dt == 0. && prev.lat == p.lat && prev.lon == p.lon {
                        counts.duplicates += 1;
                        continue;
                    }
                    if dt == 0. || dt > gap || prev.jump(&p) {
                        if dt == 0. || dt > gap {
                            counts.breaks += 1
                        } else {
                            counts.jumps += 1
                        }
                        parts.push(Part {
                            points: std::mem::take(&mut points),
                            namespaces: namespaces.clone(),
                        });
                    }
                }
                points.push(p);
            }
            if !points.is_empty() {
                counts.segments += 1;
                parts.push(Part { points, namespaces })
            }
        }
        if !parts.is_empty() {
            groups.push(Group {
                file: file.clone(),
                ride,
                parts,
            })
        }
    }
    ensure!(!groups.is_empty(), NO_POINTS);
    Ok(groups)
}
pub fn merge(groups: Vec<Group>, counts: &mut Counts, threshold: f64) -> Vec<Group> {
    let mut chunks = vec![];
    for group in groups {
        for Part { points, namespaces } in group.parts {
            let modes = classify(&points, threshold);
            let mut start = 0;
            for i in 1..points.len() {
                if modes.get(i) != modes.get(start) {
                    chunks.push((
                        group.file.clone(),
                        Some(modes[start]),
                        Part {
                            points: points[start..=i].to_vec(),
                            namespaces: namespaces.clone(),
                        },
                    ));
                    start = i;
                }
            }
            if modes.is_empty() {
                counts.singletons += 1;
                chunks.push((group.file.clone(), None, Part { points, namespaces }))
            }
        }
    }
    chunks.sort_by_key(|c| c.2.points[0].time);
    let mut result: Vec<Group> = vec![];
    let mut iter = chunks.into_iter().peekable();
    while let Some((file, mode, part)) = iter.next() {
        let ride = mode
            .or_else(|| result.last().filter(|t| t.file == file).map(|t| t.ride))
            .or_else(|| iter.peek().filter(|t| t.0 == file).and_then(|t| t.1))
            .unwrap_or(false);
        if let Some(last) = result
            .last_mut()
            .filter(|t| t.file == file && t.ride == ride)
        {
            last.parts.push(part)
        } else {
            result.push(Group {
                file,
                ride,
                parts: vec![part],
            })
        }
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;
    fn point(second: i64, meters: i64, speed: Option<f64>) -> Point {
        Point {
            time: DateTime::from_timestamp(second, 0).unwrap().fixed_offset(),
            lat: 0.,
            lon: meters as f64 / 111195.,
            speed,
            accuracy: 0.,
            xml: "".into(),
        }
    }
    #[test]
    fn modes_share_endpoints_and_only_count_edges_once() {
        let points = [0, 12, 24, 36, 48, 148, 248, 348, 360, 372, 384, 396]
            .into_iter()
            .enumerate()
            .map(|(i, x)| point(i as i64 * 10, x, None))
            .collect();
        let input = Group {
            file: "test.gpx".into(),
            ride: false,
            parts: vec![Part {
                namespaces: "".into(),
                points,
            }],
        };
        let result = merge(vec![input], &mut Counts::default(), 10.);
        assert_eq!(
            result
                .iter()
                .map(|g| (g.ride, g.parts[0].points.len()))
                .collect::<Vec<_>>(),
            [(false, 5), (true, 4), (false, 5)]
        );
        assert!((result.iter().map(Group::km).sum::<f64>() - 0.396).abs() < 1e-5);
    }
    #[test]
    fn drift_and_stale_sensor() {
        let stale: Vec<_> = (0..10).map(|i| point(i * 10, i * 8, Some(86.))).collect();
        assert_eq!(classify(&stale, 10.), [false; 9]);
        let drift = [(0, 0), (2, 110), (4, 0), (14, 10)].map(|(s, x)| point(s, x, None));
        assert_eq!(classify(&drift, 10.), [false; 3]);
    }
    #[test]
    fn brief_stop() {
        let samples = [
            (0, 0, 45),
            (5, 65, 45),
            (10, 125, 35),
            (74, 200, 0),
            (76, 220, 40),
            (81, 275, 40),
            (86, 330, 40),
        ]
        .map(|(s, x, v)| point(s, x, Some(v as f64)));
        assert_eq!(classify(&samples, 10.), [true; 6]);
    }
    #[test]
    fn accuracy_and_fast_recording() {
        let mut points = [0, 1, 2].map(|s| point(s, s * 35, Some(126.)));
        assert_eq!(classify(&points, 10.), [true; 2]);
        for p in &mut points {
            p.accuracy = 45.
        }
        assert_eq!(classify(&points, 10.), [false; 2]);
    }
    #[test]
    fn loop_back_to_start() {
        let points: Vec<_> = (0..=120)
            .map(|s| point(s, s.min(120 - s) * 12, Some(43.2)))
            .collect();
        assert_eq!(classify(&points, 10.), [true; 120]);
    }
}
