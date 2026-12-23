//! Turns one receipt picture into the bytes an ESC/POS thermal printer (Epson TM-T88V and the like) understands.
//! Pure functions only, so they are unit-tested here without a printer. The picture arrives as 1 bit per dot (1 = black), rows packed
//! left to right, most significant bit first, exactly what the printer wants.

/// Widest picture accepted, in dots (80 mm paper on a 203 dpi printer is 576).
pub const MAX_WIDTH: u32 = 576;
/// Tallest picture accepted, in dots (a very long receipt; about 40 cm at 180 dpi).
pub const MAX_HEIGHT: u32 = 3000;
/// Rows sent per "print raster image" command, so a small printer buffer is never overrun.
const BAND: usize = 128;

#[derive(Debug, PartialEq, Eq)]
pub enum PictureError {
    Width,
    Height,
    Size,
}

impl std::fmt::Display for PictureError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(match self {
            PictureError::Width => "the receipt picture has a width the printer cannot take",
            PictureError::Height => "the receipt picture is too tall",
            PictureError::Size => "the receipt picture data does not match its size",
        })
    }
}

/// Check a picture before anything is sent to a printer.
pub fn check_picture(width: u32, height: u32, data: &[u8]) -> Result<(), PictureError> {
    if width == 0 || width % 8 != 0 || width > MAX_WIDTH {
        return Err(PictureError::Width);
    }
    if height == 0 || height > MAX_HEIGHT {
        return Err(PictureError::Height);
    }
    if data.len() != (width / 8) as usize * height as usize {
        return Err(PictureError::Size);
    }
    Ok(())
}

/// The whole print job: reset, the picture in bands, a short feed, a partial cut, and (if asked) the cash drawer pulse.
pub fn job(width: u32, height: u32, data: &[u8], cut: bool, open_drawer: bool) -> Result<Vec<u8>, PictureError> {
    check_picture(width, height, data)?;
    let row_bytes = (width / 8) as usize;
    let mut out = Vec::with_capacity(data.len() + 64);
    out.extend_from_slice(&[0x1B, 0x40]); // ESC @ : reset
    for band in data.chunks(row_bytes * BAND) {
        let rows = band.len() / row_bytes;
        // GS v 0 m xL xH yL yH d... : print raster bit image, normal size
        out.extend_from_slice(&[0x1D, 0x76, 0x30, 0x00]);
        out.extend_from_slice(&(row_bytes as u16).to_le_bytes());
        out.extend_from_slice(&(rows as u16).to_le_bytes());
        out.extend_from_slice(band);
    }
    if cut {
        out.extend_from_slice(&[0x1D, 0x56, 0x42, 0x04]); // GS V 66 n : feed to the cutter, then partial cut
    } else {
        out.extend_from_slice(&[0x1B, 0x64, 0x04]); // ESC d 4 : feed 4 lines so the slip clears the printer
    }
    if open_drawer {
        out.extend_from_slice(&[0x1B, 0x70, 0x00, 0x19, 0xFA]); // ESC p 0 25 250 : pulse drawer pin 2
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn refuses_bad_pictures() {
        assert_eq!(check_picture(0, 10, &[]), Err(PictureError::Width));
        assert_eq!(check_picture(100, 1, &[0; 13]), Err(PictureError::Width)); // not a multiple of 8
        assert_eq!(check_picture(584, 1, &[0; 73]), Err(PictureError::Width)); // wider than the roll
        assert_eq!(check_picture(8, 0, &[]), Err(PictureError::Height));
        assert_eq!(check_picture(8, MAX_HEIGHT + 1, &[]), Err(PictureError::Height));
        assert_eq!(check_picture(16, 2, &[0; 3]), Err(PictureError::Size));
        assert_eq!(check_picture(16, 2, &[0; 4]), Ok(()));
    }

    #[test]
    fn one_small_band_is_reset_picture_cut() {
        let data = [0xFF, 0x00, 0x0F, 0xF0]; // 16 dots wide, 2 rows
        let out = job(16, 2, &data, true, false).unwrap();
        assert_eq!(&out[..2], &[0x1B, 0x40]);
        assert_eq!(&out[2..6], &[0x1D, 0x76, 0x30, 0x00]);
        assert_eq!(&out[6..10], &[2, 0, 2, 0]); // 2 bytes per row, 2 rows
        assert_eq!(&out[10..14], &data);
        assert_eq!(&out[14..], &[0x1D, 0x56, 0x42, 0x04]);
    }

    #[test]
    fn a_tall_picture_is_sent_in_bands_that_add_up() {
        let (w, h) = (16u32, 300u32);
        let data = vec![0xAA; (w / 8) as usize * h as usize];
        let out = job(w, h, &data, false, true).unwrap();
        let mut at = 2;
        let mut rows = 0usize;
        let mut bands = 0;
        while out[at..].starts_with(&[0x1D, 0x76, 0x30, 0x00]) {
            let y = u16::from_le_bytes([out[at + 6], out[at + 7]]) as usize;
            assert!(y <= BAND);
            rows += y;
            bands += 1;
            at += 8 + y * 2;
        }
        assert_eq!((rows, bands), (300, 3));
        assert_eq!(&out[at..], &[0x1B, 0x64, 0x04, 0x1B, 0x70, 0x00, 0x19, 0xFA]);
    }
}
