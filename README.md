# Alacena

Inventario compartido de la alacena del hogar. App web instalable en el móvil (Android e iPhone) que lee códigos de barras con la cámara, avisa cuando algo llega al mínimo y arma la lista de compras.

- **Quien administra** (editor): escanea, suma, gasta, edita.
- **El resto del hogar** (lector): ve el inventario y la lista de compras en vivo.

Todo es gratis para este uso: Supabase (base de datos), Netlify (publicación) y GitHub (código).

---

## Instalación (unos 20 minutos, una sola vez)

### 1. Base de datos en Supabase

1. Crea una cuenta en <https://supabase.com> y pulsa **New project**. Ponle el nombre que quieras, elige una región cercana y guarda la contraseña de la base de datos (no la vas a necesitar en la app).
2. Cuando termine de crearse, abre **SQL Editor → New query**, pega **todo** el contenido de `supabase/schema.sql` y pulsa **Run**. Debe decir "Success".
3. Cierra el registro abierto: **Authentication → Sign In / Providers** (o **Providers → Email**) y desactiva **Allow new users to sign up**. Así nadie más puede crearse una cuenta.
4. Crea los usuarios en **Authentication → Users → Add user → Create new user**. Marca **Auto Confirm User**.
   - **Crea primero el tuyo.** El primer usuario queda como **editor**; los siguientes quedan como **lector**.
   - Crea después a las otras dos personas con su correo y una contraseña que les pasarás.
5. Abre **Project Settings → API** y copia dos datos:
   - **Project URL**
   - **anon public key** (la clave pública; no uses la `service_role`)
6. Abre el archivo `config.js` y pega esos dos datos en lugar de los textos de ejemplo.

### 2. Código en GitHub

1. Crea un repositorio nuevo en GitHub (privado está bien).
2. Sube todos los archivos de esta carpeta, incluido `config.js` ya completado. La clave `anon` es pública por diseño; la seguridad la dan las reglas de `schema.sql`.

### 3. Publicar en Netlify

1. Crea una cuenta en <https://netlify.com> (puedes entrar con GitHub).
2. **Add new site → Import an existing project → GitHub** y elige el repositorio.
3. Deja **Build command** vacío y **Publish directory** en `.` (ya lo indica `netlify.toml`). Pulsa **Deploy**.
4. Netlify te da una dirección `https://algo.netlify.app`. Puedes cambiarla en **Site configuration → Change site name**.

Cada vez que subas cambios a GitHub, Netlify republica solo.

### 4. Instalar en el móvil (cada persona)

- **iPhone**: abre la dirección en **Safari** → botón Compartir → **Añadir a pantalla de inicio**.
- **Android**: abre la dirección en **Chrome** → menú ⋮ → **Instalar app** (o *Añadir a pantalla de inicio*).

Entra con tu correo y contraseña. La primera vez que escanees, el navegador pedirá permiso para la cámara: acéptalo.

---

## Cómo se usa

1. Toca el botón central y apunta la cámara al código de barras. Lee solo, sin foto.
2. **Sumar** (al guardar las compras) o **Gastar** (al terminar un producto) cambia lo que hace cada lectura. Cada escaneo suma o resta 1.
3. La primera vez que escaneas un producto, la app busca su nombre en Open Food Facts (alimentos), Open Beauty Facts (higiene) y Open Products Facts (otros). Revisa el nombre y la categoría, ajusta el **mínimo crítico** y guarda. La próxima vez se reconoce sola.
4. Si ninguna base conoce el código, escribes el nombre una sola vez.
5. Cuando algo llega al mínimo, pasa a **Compras** con la cantidad sugerida hasta el "ideal". Al marcarlo como comprado se suma al inventario.

Para cargar la alacena por primera vez: modo **Sumar** y escanear cada producto tantas veces como unidades tengas, o ajustar la cantidad con + y − en la tarjeta que aparece abajo.

## Administración

- **Hacer editor a otra persona**: en Supabase, SQL Editor:
  ```sql
  update public.members set role = 'editor' where email = 'correo@ejemplo.com';
  ```
- **Quitar el acceso a alguien**: Authentication → Users → eliminar el usuario.
- **Olvidó su contraseña**: Authentication → Users → ese usuario → Send password recovery, o créale una nueva.
- **Respaldo**: Table Editor → `products` → Export → CSV.
- **Supabase gratis pausa los proyectos sin actividad durante una semana.** Si pasa, entra a supabase.com y pulsa *Restore*; los datos se conservan. Usarla a diario evita la pausa.

## Probar en tu computador

```
python3 -m http.server 8000
```

y abre <http://localhost:8000>. La cámara solo funciona en `localhost` o en direcciones `https`.

## Notas técnicas

- Sin paso de compilación: HTML, CSS y JavaScript puros. Las librerías (`supabase-js`, `zxing`) están en `vendor/`.
- El lector usa `BarcodeDetector` donde existe (Android) y ZXing en el resto (iPhone).
- Las reglas de acceso están en `supabase/schema.sql` (Row Level Security): solo los miembros ven los productos y solo los editores los cambian, aunque alguien manipule la app en su navegador.
- Las sumas y restas usan una función de la base de datos (`adjust_qty`), así dos personas que cambien lo mismo a la vez no se pisan.
