# Cómo compartir tu aplicación usando GitHub (GitHub Pages)

Sí, usar Git es una excelente opción. Puedes subir tu código a GitHub y usar su servicio gratuito **GitHub Pages** para que tus colegas puedan ver la aplicación en un enlace web seguro.

Sigue estos pasos:

## 1. Preparar el proyecto para GitHub Pages

Abre el archivo `vite.config.js` y agrega la propiedad `base`.

Si tu repositorio se va a llamar `evaluacion-docente`, el archivo debe quedar así:

```javascript
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  base: '/evaluacion-docente/', // <--- IMPORTANTE: El nombre de tu repositorio entre slashes
})
```

## 2. Subir a GitHub

1.  Ve a [github.com/new](https://github.com/new) y crea un nuevo repositorio (ej: `evaluacion-docente`). **Déjalo Público**.
2.  En la terminal de tu proyecto, ejecutas:

```bash
git init
git add .
git commit -m "Primera version lista"
git branch -M main
git remote add origin https://github.com/TU_USUARIO/evaluacion-docente.git
git push -u origin main
```
*(Reemplaza `TU_USUARIO` por tu nombre de usuario de GitHub)*

## 3. Configurar la Publicación (Deploy)

La forma más fácil con Vite es usar un script de publicación o configurar GitHub Actions, pero para hacerlo rápido manualmente:

1.  Ejecuta `npm run build` en tu computador.
2.  Esto actualiza la carpeta `dist`.
3.  Puedes usar una herramienta llamada `gh-pages` para publicar solo esa carpeta.
    
    Instálala:
    ```bash
    npm install gh-pages --save-dev
    ```

    Agrega esto a tu `package.json` en la sección "scripts":
    ```json
    "scripts": {
      "dev": "vite",
      "build": "vite build",
      "preview": "vite preview",
      "deploy": "gh-pages -d dist"  // <--- Agrega esto
    }
    ```


## Opción Alternativa: Usar la web de GitHub (Sin Terminal)

Si prefieres no usar comandos, puedes hacerlo todo desde el navegador:

### 1. Guardar tu Código (Respaldo)
1.  Ve a [github.com/new](https://github.com/new) y crea el repositorio.
2.  En la pantalla siguiente, busca el enlace "uploading an existing file" (o ve a la pestaña **Code** y pulsa **Add file** > **Upload files**).
3.  Arrastra todos los archivos de tu carpeta **EXCEPTO** la carpeta `node_modules` y la carpeta `.git`.
    *   *Nota: Es muy importante NO subir `node_modules` porque pesa demasiado y da error.*
4.  Escribe un mensaje en "Commit changes" y pulsa el botón verde.

### 2. Publicar la Web (Para que tus colegas la vean)
Para tener el link activo sin comandos, el truco más fácil usando solo la web es:
1.  Entra a tu repositorio recién creado.
2.  Crea una nueva "rama" (branch) o usa la carpeta `docs` (GitHub Pages permite publicar desde una carpeta `docs`).
    *   *Opción sencilla:* Sube el contenido de tu carpeta `dist` (la que creamos con `npm run build`) y ponle de nombre `index.html` y demás archivos en la raíz de una rama nueva llamada `gh-pages`.
3.  Pero sinceramente, **lo más fácil sin comandos** para publicar es:
    *   Toma tu carpeta `dist` de tu computador.
    *   Entra a **[app.netlify.com/drop](https://app.netlify.com/drop)**.
    *   Arrastra la carpeta `dist` ahí.
    *   ¡Listo! Te dará un link web automático en segundos.
