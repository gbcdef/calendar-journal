use crate::diagnostic::OUTPUT_LIMIT;
use crate::track::*;
use anyhow::{ensure, Result};
use chrono::SecondsFormat;
use serde_json::{json, Value};
use std::{fmt::Write, fs, path::Path};

fn name(i: usize, g: &Group) -> String {
    format!(
        "{:02} {} {} {:.2} km",
        i + 1,
        g.start().format("%m-%d %H:%M:%S"),
        g.label(),
        g.km()
    )
}
fn gpx(groups: &[Group], ride: Option<bool>) -> Result<String> {
    let mut s = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><gpx xmlns="{GPX}" version="1.1" creator="travel-gpx">"#
    );
    for (i, g) in groups.iter().enumerate() {
        if ride.is_some_and(|v| v != g.ride) {
            continue;
        }
        write!(
            s,
            "<trk><name>{}</name><desc>{}</desc><type>{}</type>",
            name(i, g),
            escape(&g.file),
            g.mode()
        )?;
        for part in &g.parts {
            write!(s, "<trkseg{}>", part.namespaces)?;
            for p in &part.points {
                s.push_str(&p.xml)
            }
            s.push_str("</trkseg>");
            ensure!(s.len() <= 128 * 1024 * 1024, OUTPUT_LIMIT);
        }
        s.push_str("</trk>");
    }
    s.push_str("</gpx>");
    Ok(s)
}
fn kml(groups: &[Group]) -> Result<String> {
    let mut s = String::from(
        r#"<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>旅行轨迹 · 绿色步行 / 蓝色坐车</name>"#,
    );
    for (mode, color) in [("步行", "ff598e00"), ("坐车", "ffed6324")] {
        write!(
            s,
            r#"<Style id="{mode}"><LineStyle><color>{color}</color><width>4</width></LineStyle></Style>"#
        )?;
    }
    for (i, g) in groups.iter().enumerate() {
        if g.parts.iter().all(|p| p.points.len() < 2) {
            continue;
        }
        write!(
            s,
            "<Placemark><name>{}</name><styleUrl>#{}</styleUrl><MultiGeometry>",
            name(i, g),
            g.label()
        )?;
        for p in g.parts.iter().filter(|p| p.points.len() > 1) {
            s.push_str("<LineString><tessellate>1</tessellate><coordinates>");
            for q in &p.points {
                write!(s, "{},{} ", q.lon, q.lat)?
            }
            s.push_str("</coordinates></LineString>");
        }
        s.push_str("</MultiGeometry></Placemark>");
    }
    s.push_str("</Document></kml>");
    Ok(s)
}
fn csv(groups: &[Group]) -> Result<String> {
    let mut s =
        String::from("\u{feff}编号,方式,开始,结束,公里,段内秒数(含停留),连续段数,来源文件\r\n");
    for (i, g) in groups.iter().enumerate() {
        let secs: f64 = g
            .parts
            .iter()
            .map(|p| p.points[0].seconds(p.points.last().unwrap()))
            .sum();
        let iso = |t: Time| t.to_rfc3339_opts(SecondsFormat::Secs, false);
        let prefix = if g.file.trim_start().starts_with(['=', '+', '-', '@']) {
            "'"
        } else {
            ""
        };
        write!(
            s,
            "{},{},{},{},{:.4},{:.1},{},\"{}{}\"\r\n",
            i + 1,
            g.label(),
            iso(g.start()),
            iso(g.end()),
            g.km(),
            secs,
            g.parts.len(),
            prefix,
            g.file.replace('"', "\"\"")
        )?;
    }
    Ok(s)
}
pub fn html(groups: &[Group]) -> String {
    let tracks: Vec<_> = groups
        .iter()
        .map(|g| {
            let parts: Vec<_> = g
                .parts
                .iter()
                .map(|p| {
                    p.points
                        .iter()
                        .map(|q| {
                            (
                                q.lat,
                                q.lon,
                                (q.time.timestamp_micros() as f64 / 1000.).round_ties_even() as i64,
                            )
                        })
                        .collect::<Vec<_>>()
                })
                .collect();
            json!({"mode":g.mode(),"offset":g.start().offset().local_minus_utc(),"parts":parts})
        })
        .collect();
    include_str!("../map/generated.html").replace("{{tracks}}", &Value::Array(tracks).to_string())
}
fn preview(groups: &[Group]) -> Result<String> {
    let (mut south, mut north, mut west, mut east) = (90_f64, -90_f64, 180_f64, -180_f64);
    for p in groups.iter().flat_map(|g| &g.parts).flat_map(|p| &p.points) {
        south = south.min(p.lat);
        north = north.max(p.lat);
        west = west.min(p.lon);
        east = east.max(p.lon);
    }
    let k = ((south + north) / 2.).to_radians().cos();
    let scale = (356. / ((east - west) * k).max(1e-7)).min(176. / (north - south).max(1e-7));
    let xy = |p: &Point| {
        (
            200. + (p.lon - (east + west) / 2.) * scale * k,
            110. - (p.lat - (south + north) / 2.) * scale,
        )
    };
    let mut s = String::from(
        r#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 220" fill="none" stroke-linecap="round" stroke-linejoin="round">"#,
    );
    for (ride, color) in [(true, "#3062d6"), (false, "#008268")] {
        for part in groups
            .iter()
            .filter(|g| g.ride == ride)
            .flat_map(|g| &g.parts)
        {
            write!(s, r#"<polyline stroke="{color}" stroke-width="3" points=""#)?;
            for p in &part.points {
                let (x, y) = xy(p);
                write!(s, "{x:.1},{y:.1} ")?
            }
            let (x, y) = xy(&part.points[0]);
            write!(
                s,
                r#""/><circle cx="{x:.1}" cy="{y:.1}" r="2.8" fill="{color}"/>"#
            )?;
        }
    }
    s.push_str("</svg>");
    Ok(s)
}
pub fn write_results(groups: &[Group], out: &Path) -> Result<()> {
    for (file, mode) in [
        ("merged.gpx", None),
        ("walking.gpx", Some(false)),
        ("vehicle.gpx", Some(true)),
    ] {
        fs::write(out.join(file), gpx(groups, mode)?)?
    }
    fs::write(out.join("routes.kml"), kml(groups)?)?;
    fs::write(out.join("index.html"), html(groups))?;
    fs::write(out.join("segments.csv"), csv(groups)?)?;
    fs::write(out.join("preview.svg"), preview(groups)?)?;
    Ok(())
}
