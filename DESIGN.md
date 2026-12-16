# Design Direction — FazzTracker

## 1. Visual Character
- **Vibe:** Clean, editorial productivity tracker dengan kepadatan informasi yang lega dan hierarki visual yang tegas.
- **Referensi:** iOS Calendar Dark Mode yang dipadukan dengan tipografi editorial modern.
- **Mode:** Mendukung 6 theme presets (`ios_dark`, `clean_paper`, `midnight_ocean`, `matcha_forest`, `espresso_warm`, `nordic_sand`) yang dikelola sepenuhnya lewat CSS custom properties (`:root`) tanpa *hardcoded hex* di `styles.css`.

## 2. Typography System
- **Display (`--font-display`):** `Bricolage Grotesque` (600, 700) untuk *brand wordmark*, judul halaman, judul tahun/bulan, dan heading panel utama.
- **UI & Body (`--font-sans`):** `DM Sans` (400, 500, 600, 700) untuk label navigasi, nama habit, tombol, deskripsi, dan form.
- **Data & Numerik (`--font-mono`):** `JetBrains Mono` (400, 500, 600) dengan `font-variant-numeric: tabular-nums` untuk persentase, streak, tanggal kalender, angka counter, rasio matriks, dan jam Focus Timer.

## 3. Layout & Structure
- **Desktop:** 3-pane layout — Left Navigation Sidebar, Main Content (Year/Month/Today/Weekly/Insights), dan Right Panel (*Today at a Glance* di Year & Month view).
- **Mobile (`< 768px`):** Reflow ke single-column yang rapi, tanpa teks menumpuk/terpotong, dengan *touch target* nyaman (`40px–44px`) untuk tombol counter, reorder, dan skala check-in 1–5.

## 4. Shape Variety & Anti-Box-Stacking Rules
- **Hindari "box-inside-box":** Jangan membungkus setiap blok kecil ke dalam kotak ber-border seragam.
- **Elevated Surfaces Hanya untuk Fokus Utama:** Beri surface kartu/elevasi dan aksen hanya pada titik fokus utama (seperti bulan aktif saat ini di Year Overview, panel *Today at a Glance*, atau kontainer chart/kalender utama). Bulan non-aktif di Year Overview duduk terbuka di atas canvas dengan hover surface lembut.
- **Flush Top Strip:** Banner Demo Sandbox tampil sebagai strip tipis penuh di bagian atas dengan *hairline bottom border*, bukan kartu mengambang yang bersaing dengan progress bar tahunan.
- **Circular SVG Progress Ring:** Ringkasan harian di *Today at a Glance* memakai SVG circular progress ring di kiri yang dipasangkan dengan metrik tipografis tanpa kotak (Streak & Month Rate) di kanan.
- **Flat Hairline-Divided Lists:** Daftar berulang (Quick Today Checklist, breakdown habit, daftar manajemen) memakai daftar datar dengan pemisah `1px` tipis dan tag/tombol ringan tanpa border berlebihan.
- **Tactile Dot/Pill Scale:** Rating Mood & Energy `1–5` menggunakan skala titik/pill melingkar yang terhubung *subtle track* dengan status aktif penuh/menyala, tetap mempertahankan *tap target* `40px–44px` di mobile dan atribut `aria-pressed`.
- **Motion & Kontras:** Jaga kontras teks tajam di keenam tema (termasuk `clean_paper` dan `nordic_sand`), gunakan transisi singkat (`160ms–200ms ease-out`), dan hormati `prefers-reduced-motion`.
