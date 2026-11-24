# AGENTS.md — 3D Pro Park (standing instructions)

Bu dosya master talimat setidir. Her fazda geçerlidir.

## Proje
- Mobile-first, offline MVP 3D park oyunu (Three.js + Capacitor, TypeScript, Vite).
- Faz faz ilerlenir. Her fazın kapsamı ve "YAPMA" listesi kesindir; kapsam dışına çıkma.
- Oyun kodu `src/` altında; faz sonunda `npm run build` temiz olmalı.

## Repo / Git
- GitHub: https://github.com/EmreKarahan/3d-pro-park.git
- Branch: `main`
- Faz sonunda commit mesajı conventional commits formatında (örn. `feat: storage + settings manager`).

### Push politikası (önemli)
- Agent push **çalıştırmaz**. Faz sonunda yalnızca komutu **önerir**:
  ```
  git add -A && git commit -m "<conventional>" && git push
  ```
- Remote yoksa ilk push için:
  ```
  git remote add origin https://github.com/EmreKarahan/3d-pro-park.git
  git branch -M main && git push -u origin main
  ```
- Push sırasında auth hatası olursa "token/SSH kontrol et" notu düşülür, takılmadan devam edilir.

## Commit hijyeni
- `node_modules/` ve `dist/` commit edilmez; `.gitignore`'da bulunmalıdır.
- Native projeler (`android/`, `ios/`) ve secret dosyaları (`.env*`) ignore edilir.
