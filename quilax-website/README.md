# Quilax website

## Qué hay en esta carpeta

| Archivo | Para qué |
|---------|----------|
| **`index.html`** | Landing completa (publicada en `appquilax.com`) |
| **`quiz.html`** | Landing de invite `/quiz/:id` (deep link → app / store) |
| **`_redirects`** | Netlify: `/quiz/*` → `quiz.html` |
| **`preview.html`** | Misma landing (copia de trabajo / respaldo) |
| **`coming-soon.html`** | Antigua pantalla “Coming soon” (respaldo) |
| **`css/coming-soon.css`** | Estilos Coming soon |
| **`css/styles.css`** | Estilos de la landing |
| **`js/`** | i18n + CTA App Store + invite deep link |
| **`assets/`** | Logo, favicon, icono |

## Publicar en Netlify

Arrastra la carpeta **`quilax-website`** a Deploy manually, o:

```bash
cd quilax-website
npx netlify-cli deploy --prod --dir=.
```

Dominio: `appquilax.com`
