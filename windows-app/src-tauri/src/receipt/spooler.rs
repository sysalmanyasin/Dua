//! Talks to the Windows print queue: list the printers, and write raw bytes to one by name (the way a till prints to a thermal printer).
//! The Windows part is small on purpose. Off Windows (tests, other machines) the same functions answer with an error or an empty list.

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use windows_sys::Win32::Graphics::Printing::{
        ClosePrinter, EndDocPrinter, EndPagePrinter, EnumPrintersW, OpenPrinterW, StartDocPrinterW, StartPagePrinter, WritePrinter, DOC_INFO_1W,
        PRINTER_ENUM_CONNECTIONS, PRINTER_ENUM_LOCAL, PRINTER_HANDLE, PRINTER_INFO_4W,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn from_wide(p: *const u16) -> String {
        if p.is_null() {
            return String::new();
        }
        // SAFETY: Windows hands back a NUL-terminated string that lives inside the buffer we own.
        let len = (0..).take_while(|&i| unsafe { *p.add(i) } != 0).count();
        String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(p, len) })
    }

    pub fn list() -> Vec<String> {
        let flags = PRINTER_ENUM_LOCAL | PRINTER_ENUM_CONNECTIONS;
        let mut needed = 0u32;
        let mut count = 0u32;
        // SAFETY: the first call only asks how big the buffer must be.
        unsafe { EnumPrintersW(flags, std::ptr::null(), 4, std::ptr::null_mut(), 0, &mut needed, &mut count) };
        if needed == 0 {
            return Vec::new();
        }
        // u64 elements so the buffer is aligned for the structures Windows writes into it.
        let mut buf = vec![0u64; (needed as usize).div_ceil(8)];
        // SAFETY: buf is at least `needed` bytes and aligned; Windows fills it with `count` PRINTER_INFO_4W records.
        let ok = unsafe { EnumPrintersW(flags, std::ptr::null(), 4, buf.as_mut_ptr().cast::<u8>(), needed, &mut needed, &mut count) };
        if ok == 0 {
            return Vec::new();
        }
        let infos = buf.as_ptr().cast::<PRINTER_INFO_4W>();
        let mut names: Vec<String> = (0..count as usize)
            // SAFETY: count records were written at the start of the buffer.
            .map(|i| from_wide(unsafe { (*infos.add(i)).pPrinterName }))
            .filter(|n| !n.is_empty())
            .collect();
        names.sort_by_key(|n| n.to_lowercase());
        names
    }

    pub fn write_raw(printer: &str, bytes: &[u8]) -> Result<(), String> {
        let name = wide(printer);
        let mut doc = wide("Dua receipt");
        let mut datatype = wide("RAW");
        let mut handle = PRINTER_HANDLE { Value: std::ptr::null_mut() };
        // SAFETY: every pointer below points at a live local value; the handle is closed on every path.
        unsafe {
            if OpenPrinterW(name.as_ptr(), &mut handle, std::ptr::null()) == 0 {
                return Err(format!("cannot open the printer \"{printer}\""));
            }
            let info = DOC_INFO_1W { pDocName: doc.as_mut_ptr(), pOutputFile: std::ptr::null_mut(), pDatatype: datatype.as_mut_ptr() };
            let mut result = Err("the printer did not accept the receipt".to_owned());
            if StartDocPrinterW(handle, 1, &info) != 0 {
                if StartPagePrinter(handle) != 0 {
                    let mut written = 0u32;
                    let wrote = WritePrinter(handle, bytes.as_ptr().cast::<c_void>(), bytes.len() as u32, &mut written);
                    if wrote != 0 && written as usize == bytes.len() {
                        result = Ok(());
                    }
                    EndPagePrinter(handle);
                }
                EndDocPrinter(handle);
            }
            ClosePrinter(handle);
            result
        }
    }
}

#[cfg(not(windows))]
mod imp {
    pub fn list() -> Vec<String> {
        Vec::new()
    }
    pub fn write_raw(_printer: &str, _bytes: &[u8]) -> Result<(), String> {
        Err("printing to a Windows printer is only possible on Windows".to_owned())
    }
}

pub use imp::{list, write_raw};
