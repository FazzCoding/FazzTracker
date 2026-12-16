# Design Direction — FazzTracker

## 1. Visual Character
- **Vibe:** Clean, focused productivity tracker dengan kepadatan informasi yang tetap lega.
- **Referensi:** iOS Calendar Dark Mode.
- **Mode:** Mendukung 6 theme presets yang dikelola sepenuhnya lewat CSS custom properties (`:root`).

## 2. Layout & Structure
- **Desktop:** 3-pane layout — Left Navigation, Main Content (habit list, matrix, SVG weekly chart), dan Right Panel (*Today at a Glance*).
- **Mobile (`< 640px`):** Reflow ke single-column yang rapi, tanpa teks menumpuk/terpotong di sidebar kanan.

## 3. UI Rules Khusus Proyek Ini
- Gunakan angka `tabular-nums` untuk streak, counter, dan persentase agar sejajar rapi.
- Jaga kontras teks tetap tajam di keenam preset tema.
- Hindari elemen dekoratif AI (gradien neon, ikon sparkle, atau shadow tebal berlebihan).
- Tombol check-in, simpan catatan, dan filter harus punya feedback transisi singkat (`150ms`–`200ms`).
