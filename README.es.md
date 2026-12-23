# GitFlip (nombre provisional)

[English](README.md)

Usa una identidad distinta en cada proyecto: el autor de los commits y la cuenta de GitHub que envía.
Muestra cuál se usará y la cambia con perfiles, sin tocar otros proyectos ni la sesión de `gh`.

```text
  GitFlip  v0.2.0-dev.0
  demo-shop  /  main

  Perfil           ● Personal  en uso

  Próximo commit   Alex Rivera <alex@home.example>
  Cuenta de envío  alex-home  según el gestor de credenciales
  GitHub CLI       alex-work  sin comprobar
  Acceso           sin comprobar

  › Cambiar perfil
    Administrar perfiles
    Comprobar acceso de mis cuentas  usa la red
    Ver detalles
    Diagnosticar proyecto
    Deshacer último cambio
    Ajustes
    Salir
```

Antes de cambiar algo muestra exactamente qué cambia y qué no:

```text
  Aplicar el perfil Personal

  Proyecto         demo-shop
  Perfil           ● Personal
  Correo           alex@work.example → alex@home.example
  Cuenta de envío  alex-work → alex-home
  Autenticación    Git Credential Manager

  Sin cambios
  Git global       igual en tus demás proyectos
  GitHub CLI       alex-work  sin comprobar

  • Solo cambia este proyecto: sus próximos commits y la cuenta con que envía
    y descarga de github.com por HTTPS.

  › Cancelar
    Aplicar cambios
    Ver detalles técnicos
```

«Comprobar acceso de mis cuentas» pregunta a GitHub por cada cuenta que tengas en `gh`:

```text
Acceso a demo/demo-shop

✓ alex-home  Escritura disponible
• alex-work  Sin acceso confirmado  activa en gh
× alex-old   Sesión caducada

✓ Candidata recomendada: alex-home. Es la única con escritura confirmada.
! main tiene reglas: quizá necesites un pull request para enviar ahí.
```

**Estado:** en desarrollo, sin publicar en npm. A mano solo se ha usado en Windows; Linux y macOS están sin
validar. El cambio de cuenta es **experimental**: las pruebas automáticas usan Git, Git Credential Manager y `gh`
reales con cuentas inventadas. SSH y GitHub Enterprise aún no se admiten. Consulta
[docs/release-readiness.md](docs/release-readiness.md).

## Ejecutarlo desde un clon

Requiere Node.js 24 o posterior y Git. GitHub CLI (`gh`) es opcional.

```sh
git clone https://github.com/yhonaMC/gitflip.git
cd gitflip
npm ci
npm run build
node dist/cli.js
```

El comando instalado se llama `gitflip`. Desde el clon equivale a `node dist/cli.js`. Todo está en el menú:
los demás comandos son atajos, y los que escriben piden confirmación en una terminal interactiva.

Para inspeccionar otro proyecto, entra en su carpeta y ejecuta `node /ruta/de/este/clon/dist/cli.js`.

| Comando                  | Qué hace                                                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `gitflip`                | Abre el inicio. En una tubería imprime el resumen                                                                          |
| `gitflip status`         | Imprime el resumen                                                                                                         |
| `gitflip status --json`  | Imprime un documento JSON                                                                                                  |
| `gitflip profiles`       | Administra los perfiles. En una tubería los imprime separados por tabuladores                                              |
| `gitflip add`            | Crea un perfil                                                                                                             |
| `gitflip use [perfil]`   | Revisa y aplica un perfil a este proyecto                                                                                  |
| `gitflip undo`           | Deshace el último cambio en este proyecto                                                                                  |
| `gitflip doctor`         | Diagnostica el proyecto y lleva a cada solución. Admite `--json`                                                           |
| `gitflip prompt`         | Imprime el indicador en una línea. Admite `--style`, `--path`, `--plain`, `--no-color` y `--json`                          |
| `gitflip shell`          | [Integración con la terminal](#en-tu-terminal): `install`, `uninstall`, `status`, `enable`, `disable`, `preview`, `doctor` |
| `--lang es`, `--lang en` | Elige el idioma. Si no, se usa el del sistema                                                                              |
| `--plain`                | Texto numerado, sin colores ni movimiento de cursor                                                                        |
| `--help`, `--version`    | Funcionan también fuera de un proyecto Git                                                                                 |

Teclas: ↑ ↓ mueven, Enter elige, Esc vuelve, Tab usa la sugerencia en un campo, `?` explica los términos, Ctrl+C sale. Se respeta
`NO_COLOR`. Se abre en una pantalla aparte y deja un resumen breve al salir. Con `TERM=dumb`, `INK_SCREEN_READER=true` o menos de 36 columnas se usa el texto numerado.

## Perfiles y cambios

Un **perfil** es tuyo: nombre, autor, correo, color y, si quieres, una cuenta de GitHub como referencia.
Una **cuenta** es una sesión de `gh` o de Git Credential Manager. Un perfil no inicia sesión ni demuestra
acceso.

Si el perfil tiene cuenta, eliges qué cambiar: autor y cuenta, solo el autor o solo la cuenta.

Todo se escribe en la configuración local del proyecto:

- **Autor:** `user.name` y `user.email`.
- **Cuenta:** `credential.https://github.com.username` con Git Credential Manager. En otro caso,
  `credential.https://github.com.helper` con un gestor que pide a `gh` la credencial de esa cuenta en cada
  conexión. Contiene el usuario, nunca un token.

No cambia la configuración global, la cuenta activa de `gh`, credenciales guardadas, remotos, claves ni
commits anteriores. Tras escribir, GitFlip vuelve a leer y, si algo falla, restaura lo anterior.

La cuenta solo se cambia en envíos a github.com por HTTPS. Con SSH, varias direcciones de envío o gestores
de credenciales desconocidos, GitFlip lo explica y permite cambiar solo el autor. La lista completa está en
la [matriz de compatibilidad](docs/authentication-strategy.md#matriz-de-compatibilidad).

No escribe el autor, y explica el motivo, cuando el proyecto tiene varios worktrees o fija la identidad por worktree,
valores repetidos, un autor que viene de un archivo incluido, `author.name` o `author.email`, variables
de entorno que fijan el autor, o es un repositorio bare. «Deshacer» recupera en un paso autor y
cuenta, incluida la ausencia de clave, y se detiene si otro programa los cambió.

## En tu terminal

Opcional: el prompt puede mostrar siempre la identidad de cada proyecto, y actualizarse al cambiar de carpeta,
de perfil o de configuración.

```text
● Personal · alex-home │ PS C:\proyectos\demo-shop>
```

Actívala en **Ajustes → Integración con la terminal**, o con `gitflip shell install`. Antes de escribir
muestra el archivo y las tres líneas exactas. Funciona en PowerShell 5.1 y 7 y en Git Bash; Zsh y Fish son
experimentales. Starship y Oh My Posh reciben el texto en una variable, con unas líneas que copias tú.

En Warp hay que elegir **Shell (PS1)** en Settings → Appearance → Input type.

Para quitarla, `gitflip shell uninstall`, que conserva tu estilo y tus perfiles, o borra a mano las líneas entre las marcas
`gitflip managed integration`. Compatibilidad, estilos y recuperación en
[docs/shell-integration.md](docs/shell-integration.md); tiempos en [docs/performance.md](docs/performance.md).

## Privacidad y límites

- Sin telemetría, cuenta ni servidor. Los datos se guardan solo en tu equipo:

  | Sistema | Perfiles e idioma               | Historial para deshacer                 |
  | ------- | ------------------------------- | --------------------------------------- |
  | Windows | `%APPDATA%\GitFlip`             | `%LOCALAPPDATA%\GitFlip\State`          |
  | macOS   | `~/Library/Preferences/gitflip` | `~/Library/Application Support/gitflip` |
  | Linux   | `~/.config/gitflip`             | `~/.local/state/gitflip`                |

  Contienen nombres, correos y usuarios. Nunca tokens, contraseñas, claves ni rutas de proyectos. El
  historial guarda el último cambio de cada clon, identificado por un hash. Para borrarlo todo, elimina
  esas carpetas: los proyectos conservan el autor que tengan.

- En el proyecto solo se escriben las cuatro claves anteriores, tras confirmarlo.
- La integración con la terminal, si la activas, añade tres líneas al archivo de tu shell y guarda en esas
  carpetas un script, tus preferencias y una copia privada de ese archivo. Al dibujar el prompt no usa la red ni
  pide credenciales. El nombre del perfil y la cuenta quedan a la vista en la terminal, también en capturas.
- Al abrirlo no usa la red. «Comprobar acceso», «Usar una cuenta de GitHub existente» y «Buscar los
  correos» sí, y solo si lo eliges.
- «Buscar los correos» lee los correos verificados de una cuenta si su sesión ya lo permite. GitFlip no pide
  más permisos y solo guarda el que elijas.
- El resultado de una comprobación vive en memoria diez minutos como máximo y se descarta si cambian el
  destino, la rama o la cuenta.
- Para esa comprobación, GitFlip pide a `gh` el token de cada cuenta, lo mantiene en memoria y lo pasa
  a consultas de `gh api` dirigidas solo a github.com. Los tokens nunca se guardan, se muestran ni se pasan
  como argumentos, y la cuenta activa de `gh` no cambia.
- La misma comprobación pide a Git la credencial que usaría, solo si todos sus gestores son conocidos, y
  pregunta a GitHub de quién es. Al preparar un cambio de cuenta, GitFlip pide a `gh` el token únicamente
  para saber si existe, y lo descarta.
- Comprobar todas las cuentas requiere un `gh` con `auth status --json` y `auth token --user`. Las
  versiones anteriores solo comprueban la cuenta activa.
- «Escritura disponible» es el permiso del repositorio. Las reglas de una rama pueden rechazar el envío.
- Los gestores de credenciales desconocidos se leen como texto; GitFlip no los ejecuta ni los modifica.
- `doctor --json` no incluye nombres, correos ni cuentas.
- Las credenciales incluidas en direcciones se ocultan y se avisa.
- El JSON incluye el nombre y el correo del autor, que son datos personales.
- Un usuario preferido es una preferencia, no una prueba de acceso. GitFlip nunca prueba un envío.
- El autor mostrado es el de un commit normal. `--author`, amend y rebase pueden cambiarlo.

El formato JSON, los códigos de salida y los comandos de desarrollo están en el
[README en inglés](README.md#json).

## Licencia

[MIT](LICENSE)
