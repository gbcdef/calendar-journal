mod diagnostic;
mod output;
mod track;
use anyhow::{ensure, Context, Result};
use serde_json::json;
use std::{env, fs, path::PathBuf};
use track::{Counts, Group};

fn run() -> Result<()> {
    let mut args = env::args().skip(1);
    let mut files = Vec::new();
    let mut out = None;
    let mut speed = 10_f64;
    let mut gap = 300_f64;
    let mut render = false;
    let mut web = false;
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--speed" => speed = args.next().context("缺少速度")?.parse()?,
            "--gap" => gap = args.next().context("缺少间隔")?.parse()?,
            "--render" => render = true,
            "--web" => web = true,
            "-o" | "--output" => out = Some(PathBuf::from(args.next().context("缺少输出路径")?)),
            _ => {
                let path = fs::canonicalize(arg)?;
                if !files.contains(&path) {
                    files.push(path)
                }
            }
        }
    }
    ensure!(
        !files.is_empty() && (!render || files.len() == 1),
        "travel-gpx [--speed 10] [--gap 300] [-o output] file.gpx ... 或 --render merged.gpx -o index.html"
    );
    ensure!(
        speed.is_finite() && speed > 0. && gap.is_finite() && gap > 0.,
        "速度和间隔应为正数"
    );
    let mut counts = Counts::default();
    let mut groups = vec![];
    for file in &files {
        groups.extend(
            track::parse(file, &mut counts, gap, render, web)
                .with_context(|| file.file_name().unwrap().to_string_lossy().to_string())?,
        );
    }
    if render {
        let dest = out.unwrap_or_else(|| files[0].with_file_name("index.html"));
        ensure!(
            dest.canonicalize().ok().as_ref() != Some(&files[0]),
            "输出不能覆盖输入"
        );
        if let Some(parent) = dest.parent() {
            fs::create_dir_all(parent)?
        }
        fs::write(dest, output::html(&groups))?;
        return Ok(());
    }
    let groups = track::merge(groups, &mut counts, speed);
    let out = out.unwrap_or_else(|| PathBuf::from("output"));
    fs::create_dir_all(&out)?;
    let stage = out.join(format!(".render-{}", std::process::id()));
    fs::create_dir(&stage)?;
    let publish = || -> Result<()> {
        output::write_results(&groups, &stage)?;
        let entries = fs::read_dir(&stage)?.collect::<std::io::Result<Vec<_>>>()?;
        for entry in &entries {
            if let Ok(path) = out.join(entry.file_name()).canonicalize() {
                ensure!(!files.contains(&path), "输出不能覆盖输入")
            }
        }
        for entry in entries {
            fs::rename(entry.path(), out.join(entry.file_name()))?
        }
        Ok(())
    };
    let result = publish();
    fs::remove_dir_all(stage)?;
    result?;
    let km = |ride| {
        groups
            .iter()
            .filter(|g| g.ride == ride)
            .map(Group::km)
            .sum::<f64>()
    };
    let vehicles = groups.iter().filter(|g| g.ride).count();
    let start = groups[0].start().date_naive();
    let end = groups.iter().map(Group::end).max().unwrap().date_naive();
    println!(
        "{}",
        json!({
            "start":start.to_string(), "end":end.to_string(),
            "walking":km(false), "vehicle":km(true), "groups":groups.len(),
            "speed_kmh":speed, "gap_seconds":gap,
            "files":files.len(), "walking_groups":groups.len()-vehicles, "vehicle_groups":vehicles,
            "total_km":km(true)+km(false),
            "counts":{
                "segments":counts.segments, "points":counts.points,
                "duplicates":counts.duplicates, "breaks":counts.breaks,
                "jumps":counts.jumps, "singletons":counts.singletons
            }
        })
    );
    Ok(())
}
fn main() {
    if let Err(e) = run() {
        if e.is::<std::io::Error>() {
            eprintln!("无法读写轨迹文件");
            std::process::exit(1)
        }
        if env::args().any(|flag| flag == "--web") {
            eprintln!(
                "{}",
                e.downcast_ref::<diagnostic::Diagnostic>()
                    .map_or("invalidGpx", |d| d.0)
            );
        } else {
            eprintln!("{e:#}");
        }
        std::process::exit(2)
    }
}
