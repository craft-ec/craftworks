//! A TEXT AS A QR CODE: made as River's app makes an invite's (the invite's code alone, level M), so either app's reads in the other.

use qrcode::{types::Color, EcLevel, QrCode};

/// Its squares, row by row (as many rows as columns), 1 is dark; with no light edge.
pub fn squares(text: &str) -> Result<Vec<u8>, String> {
    let q = QrCode::with_error_correction_level(text.as_bytes(), EcLevel::M).map_err(|_| "too long for a QR code")?;
    Ok(q.into_colors().into_iter().map(|c| (c == Color::Dark) as u8).collect())
}
