use std::fmt;

#[derive(Debug, Clone, Copy)]
pub struct Diagnostic(pub &'static str, pub &'static str);

impl fmt::Display for Diagnostic {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.1)
    }
}

impl std::error::Error for Diagnostic {}

pub const BAD_TIME: Diagnostic = Diagnostic("badTrackTime", "时间无效或缺少时区");
pub const BAD_LATITUDE: Diagnostic = Diagnostic("badLatitude", "纬度缺失或无效");
pub const BAD_LONGITUDE: Diagnostic = Diagnostic("badLongitude", "经度缺失或无效");
pub const BAD_COORDINATES: Diagnostic = Diagnostic("badCoordinates", "坐标超出范围");
pub const BAD_ACCURACY: Diagnostic = Diagnostic("badTrackAccuracy", "精度无效");
pub const INCOMPLETE_UTF16: Diagnostic = Diagnostic("incompleteGpxUtf16", "UTF-16 文件不完整");
pub const BAD_UTF16: Diagnostic = Diagnostic("badGpxUtf16", "UTF-16 编码无效");
pub const BAD_ENCODING: Diagnostic = Diagnostic(
    "badGpxEncoding",
    "请使用 UTF-8 或带字节序标记的 UTF-16 文件",
);
pub const BAD_XML: Diagnostic = Diagnostic("badGpxXml", "无法解析 GPX，请检查格式或是否包含 DTD");
pub const BAD_VERSION: Diagnostic = Diagnostic("badGpxVersion", "需要 GPX 1.1 格式");
pub const LONG_NAMESPACE: Diagnostic = Diagnostic("longGpxNamespace", "命名空间过长");
pub const TRACK_POINT_LIMIT: Diagnostic =
    Diagnostic("trackPointLimit", "旅行超过 12 万个轨迹点，请分批导入");
pub const BAD_ORDER: Diagnostic = Diagnostic("badTrackOrder", "段内时间倒序");
pub const NO_POINTS: Diagnostic = Diagnostic("noTrackPoints", "没有轨迹点");
pub const OUTPUT_LIMIT: Diagnostic = Diagnostic("trackOutputLimit", "处理结果过大");
