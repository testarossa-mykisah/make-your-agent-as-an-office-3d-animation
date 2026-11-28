# Space 3D Agen

Mission Deck adalah ruang kendali 3D interaktif (Three.js) untuk tiga agen
voxel demo. Saat misi berjalan, agen bergiliran menuju konsol, duduk, dan
mengetik. Saat santai, mereka bisa ngopi, main game, ngobrol, peregangan,
cek ponsel, atau jalan di sepanjang dek.

> **Simulasi orkestrasi lokal — bukan panggilan API provider.** Misi
> dijalankan sebagai simulasi di sisi aplikasi: tidak ada API key, tidak ada
> panggilan ke provider mana pun, dan kontribusi tiap agen diturunkan dari
> teks misi plus template per-role. Jangan menganggap hasilnya sebagai
> keluaran model yang sebenarnya.

## Agen bawaan (3)

| Provider | Model | Role | Rilis |
| --- | --- | --- | --- |
| OpenAI | GPT-6.2 Astra | Koordinator Misi | [17 November 2026](https://openai.com/index/introducing-gpt-6-2-astra-sol/) |
| Anthropic | Claude Fable 5.2 | Programmer | [9 November 2026](https://www.anthropic.com/claude-fable-and-mythos-5-2) |
| Google | Gemini 4 Neon | Peneliti | [18 November 2026](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-4-neon/) |

Ada 9 pilihan role. Role disarankan otomatis saat model berubah, tapi
pilihan manual tetap dipertahankan.

Roster demo lama yang masih memakai pengaturan bawaan diperbarui menjadi
tiga agen saat startup. Riwayat misi dan roster yang sudah disesuaikan
tetap tersimpan.

## Fitur

- **Misi:** 4 preset (Bangun Produk, Riset Topik, Tulis Draf, Perbaiki Kode)
  atau misi bebas. Agen bekerja berurutan sesuai urutan role, dengan log
  berwaktu, timer durasi, tombol Stop, hasil akhir yang bisa disalin, dan
  riwayat misi yang tersimpan.
- **Roster:** aktif/nonaktif per agen, instruksi kustom per agen, tambah
  agen kustom, reset roster, hapus agen (per agen dengan dialog konfirmasi,
  atau hapus massal lewat checkbox — minimal 1 agen harus tersisa, dan
  hapus dinonaktifkan selama misi berjalan). Riwayat misi tidak ikut
  terhapus saat agen dihapus.
- **Mission Deck:** platform terbuka dengan konsol kerja, layar kendali,
  dan dua sudut istirahat. Tidak ada dinding, jendela, atau panorama;
  gradasi lembut menjadi latar. Konsol tambahan muncul saat agen ditambahkan.
- **Palet (3 pilihan):** Embun, Senja, dan Grafit. Palet mengganti warna
  dek dan latarnya tanpa mengubah tata ruang atau menghentikan misi.
  Pilihan tersimpan setelah reload.
- **Kamera:** sudut awal isometrik, orbit 360°, zoom, tombol Reset Kamera,
  dan tombol panah saat kanvas fokus. Label nama pendek ditata otomatis
  agar mudah dibaca.
- **Animasi santai:** tombol Jeda/Lanjutkan Animasi Santai membekukan hanya
  gerakan idle, bukan animasi kerja.

## Teknologi

- Client: React 19 + TypeScript, Three.js, Tailwind CSS 4, TanStack Query
- Server: Bun, server actions TypeScript, Drizzle ORM + SQLite
- Build frontend: bundler Bun dan plugin Tailwind CSS
- Migrasi database: `drizzle/`

## Menjalankan

Jalankan dari direktori utama repo dengan Bun versi 1.3.10 atau yang lebih baru.

```bash
bun install --frozen-lockfile
bun run dev
```

Buka `http://127.0.0.1:3000`. Server membuat `data/app.db`, menjalankan migrasi,
dan menyiapkan roster bawaan pada startup pertama. Gunakan `OFFICE_PORT` untuk
mengatur port atau `OFFICE_DB_PATH` untuk memilih lokasi database lain.

Untuk memeriksa dan menjalankan build produksi secara lokal:

```bash
bun run typecheck
bun run build
bun run start
```

## Arah pengembangan

Space 3D Agen sedang dikembangkan menjadi kantor virtual untuk memantau pekerjaan
agen AI. Target berikutnya adalah satu konektor yang dapat menerjemahkan status
agen sungguhan menjadi aktivitas karakter, dengan detail tugas dan hasil yang
bisa dibuka dari tampilan 3D.

Versi saat ini berjalan sebagai satu workspace lokal dengan kapasitas 16 agen.
Untuk versi publik, tahap berikutnya mencakup isolasi data antar-workspace,
autentikasi, dan kuota per pengguna sebelum membuka akses ke internet.

## Struktur

```text
client/src/App.tsx        # UI utama: roster, misi, riwayat, pemilih tema
client/src/Plaza3D.tsx    # kamera, karakter voxel, dan animasi aktivitas
client/src/missionDeck.ts # model 3D dek, konsol, dan palet
client/src/characters.ts  # definisi karakter voxel per agen
client/src/catalog.ts     # katalog provider/model/role
client/src/api.ts         # pemanggilan server actions
server/src/actions.ts     # actions: roster, misi, riwayat, tema
server/src/index.ts       # server HTTP dan rute aplikasi
server/src/schema.ts      # skema Drizzle
drizzle/                  # migrasi SQL
```
