<p align="center">
  <a href="https://www.npmjs.com/package/@yhonamc/gitflip">
    <img alt="GitFlip. Multiple GitHub accounts. One terminal. Un panel de solapas muestra el perfil y la cuenta que usa cada repositorio." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/banner.svg" width="100%">
  </a>
</p>

<p align="center">
  <a href="https://www.npmjs.com/package/@yhonamc/gitflip"><img alt="npm beta" src="https://img.shields.io/npm/v/@yhonamc/gitflip/beta?style=for-the-badge&labelColor=0C0D10&color=FFC72C&label=npm"></a>
  <a href="https://github.com/yhonaMC/gitflip/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/yhonaMC/gitflip/ci.yml?branch=main&style=for-the-badge&labelColor=0C0D10&label=CI"></a>
  <a href="https://nodejs.org"><img alt="Node.js" src="https://img.shields.io/node/v/@yhonamc/gitflip/beta?style=for-the-badge&labelColor=0C0D10&color=FFC72C&label=node"></a>
  <a href="LICENSE"><img alt="MIT" src="https://img.shields.io/npm/l/@yhonamc/gitflip?style=for-the-badge&labelColor=0C0D10&color=FFC72C"></a>
</p>

<p align="center">
  <a href="#primeros-pasos">Primeros pasos</a> ·
  <a href="#características">Características</a> ·
  <a href="#en-tu-terminal">Tu prompt</a> ·
  <a href="#compatibilidad">Compatibilidad</a> ·
  <a href="#seguridad-y-privacidad">Seguridad</a> ·
  <a href="README.md">English</a>
</p>

<h1 align="center">GitFlip</h1>

<p align="center">
  <strong>Deja de hacer commits con el correo equivocado y de enviar con la cuenta equivocada.</strong><br>
  GitFlip muestra qué identidad de Git y GitHub usará cada repositorio,<br>
  la cambia en segundos y la mantiene visible en tu prompt.
</p>

```sh
npm install -g @yhonamc/gitflip@beta
```

<p align="center">
  <img alt="Inicio de GitFlip en el proyecto demo-shop: perfil Personal, autor del próximo commit, cuenta de envío y cuenta de gh, con un menú para cambiar de perfil, comprobar el acceso y diagnosticar." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/home.es.svg" width="735">
</p>

> [!NOTE]
> GitFlip está en **beta**. Los comandos y formatos aún pueden cambiar. Lee las
> [limitaciones conocidas](#limitaciones-conocidas) y [cuéntanos](https://github.com/yhonaMC/gitflip/issues) qué falla.

## El problema

Git decide quién firma el commit. Un gestor de credenciales decide quién envía. `gh` tiene su propia cuenta activa. Con
una cuenta personal y otra de trabajo en el mismo equipo, son **tres respuestas en tres sitios**.

GitFlip las pone en una sola pantalla y cambia solo el repositorio en el que estás.

## Características

| Característica               | Qué consigues                                                                  |
| ---------------------------- | ------------------------------------------------------------------------------ |
| **Mira quién eres**          | Autor del próximo commit, cuenta que enviará y cuenta activa de `gh`, juntos.  |
| **Cambia por repositorio**   | Guarda identidades como perfiles y aplica una. Tus demás proyectos no cambian. |
| **Revisa antes de escribir** | Cada cambio se muestra primero, y no se escribe nada hasta que confirmas.      |
| **Comprueba el acceso**      | Pregunta a GitHub cuáles de tus cuentas pueden escribir en el repositorio.     |
| **Diagnostica**              | `gitflip doctor` encuentra el problema y te lleva a la solución.               |
| **Deshaz**                   | Recupera autor y cuenta en un paso.                                            |
| **Siempre a la vista**       | Tu perfil activo en PowerShell, Bash, Zsh o Fish. Opcional.                    |
| **Privado**                  | Sin telemetría ni servidor, y los tokens nunca se guardan.                     |

## Primeros pasos

Necesitas [Node.js](https://nodejs.org) 24 o posterior y Git.

```sh
npm install -g @yhonamc/gitflip@beta

cd demo-shop          # cualquier proyecto Git
gitflip add           # crea un perfil, por ejemplo Personal
gitflip use personal  # revisa el cambio y aplícalo a este proyecto
gitflip status        # mira el resultado
```

O ejecuta solo `gitflip`: todo está en el menú.

Para cambiar la cuenta que envía necesitas además Git Credential Manager o [GitHub CLI](https://cli.github.com) (`gh`)
2.40 o posterior, con la sesión de esa cuenta ya iniciada. Para cambiar solo el autor no hace falta ninguno.

<details>
<summary><strong>Todos los comandos</strong></summary>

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

</details>

<details>
<summary><strong>Ejecutarlo desde un clon</strong></summary>

```sh
git clone https://github.com/yhonaMC/gitflip.git
cd gitflip
npm ci
npm run build
node dist/cli.js
```

</details>

<details>
<summary><strong>Desinstalar</strong></summary>

Si activaste la integración con la terminal, quítala antes con `gitflip shell uninstall`. Después:

```sh
npm uninstall -g @yhonamc/gitflip
```

</details>

## Administrar perfiles

Un **perfil** es tuyo: nombre, autor, correo, color y, si quieres, una cuenta de GitHub como referencia.
Una **cuenta** es una sesión de `gh` o de Git Credential Manager. Un perfil no inicia sesión ni demuestra
acceso.

Crea uno con `gitflip add`: desde una cuenta de `gh`, desde la identidad del proyecto o a mano. Edítalos y elimínalos en
`gitflip profiles`. Eliminar un perfil no cambia los proyectos donde lo aplicaste.

## Cambiar de cuenta por repositorio

`gitflip use` muestra exactamente qué cambia y qué no antes de escribir:

<p align="center">
  <img alt="Revisión del perfil Personal: el correo cambia de alex@work.example a alex@home.example y la cuenta de envío de alex-work a alex-home. Git global y GitHub CLI no cambian." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/apply.es.svg" width="735">
</p>

Solo escribe en la configuración local del proyecto. La configuración global, la cuenta activa de `gh`, las credenciales
guardadas, los remotos, las claves y los commits anteriores se quedan como están.

<details>
<summary><strong>Qué escribe y cuándo se niega</strong></summary>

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
de entorno que fijan el autor, o es un repositorio bare.

</details>

## Comprobar el acceso y diagnosticar

«Comprobar acceso de mis cuentas», en el menú, pregunta a GitHub por cada cuenta que tengas en `gh`:

<p align="center">
  <img alt="Acceso a demo/demo-shop: alex-home puede escribir, el acceso de alex-work no está confirmado y la sesión de alex-old caducó." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/access.es.svg" width="735">
</p>

`gitflip doctor` revisa el proyecto sin usar la red y ofrece la solución a cada problema.

## Deshacer un cambio

`gitflip undo` recupera en un paso autor y cuenta, incluida la ausencia de clave. Muestra el cambio y pregunta antes, y se
detiene si otro programa modificó esos valores. Guarda solo el último cambio de cada clon.

Si un cambio se interrumpe a medias, GitFlip lo detecta la próxima vez y ofrece recuperar los valores anteriores.

## En tu terminal

Cambia de carpeta y el prompt te dice quién eres. Opcional, local y reversible.

<p align="center">
  <img alt="Tres prompts de PowerShell: Personal y alex-home en demo-shop, Trabajo y alex-work en api-core, y otra vez Personal en dotfiles." src="https://raw.githubusercontent.com/yhonaMC/gitflip/main/.github/assets/prompt.es.svg" width="735">
</p>

Actívala en **Ajustes → Integración con la terminal**, o con `gitflip shell install`. Antes de escribir
muestra el archivo y las tres líneas exactas. Funciona en PowerShell 5.1 y 7 y en Git Bash; Zsh y Fish son
experimentales. Starship y Oh My Posh reciben el texto en una variable, con unas líneas que copias tú.

En Warp hay que elegir **Shell (PS1)** en Settings → Appearance → Input type.

Para quitarla, `gitflip shell uninstall`, que conserva tu estilo y tus perfiles, o borra a mano las líneas entre las marcas
`gitflip managed integration`. Compatibilidad, estilos y recuperación en
[docs/shell-integration.md](docs/shell-integration.md); tiempos en [docs/performance.md](docs/performance.md).

## Compatibilidad

| Entorno                                       | Estado                                                         |
| --------------------------------------------- | -------------------------------------------------------------- |
| Windows                                       | Pruebas automáticas, y usado a mano en Windows 11              |
| Linux (Ubuntu) y macOS                        | Solo pruebas automáticas. Aún sin usar a mano                  |
| WSL                                           | Sin probar. Necesita Node.js, Git y GitFlip dentro             |
| Prompt en PowerShell 5.1 y 7, y Bash          | Disponible                                                     |
| Prompt en Zsh y Fish                          | Experimental                                                   |
| Starship y Oh My Posh                         | Experimental, con configuración manual. Probado con PowerShell |
| Cambiar la cuenta en github.com por HTTPS     | Experimental: depende de Git Credential Manager y `gh`         |
| Cambiar la cuenta con SSH o GitHub Enterprise | No admitido. El autor sí se puede cambiar                      |

## Seguridad y privacidad

- **Sin telemetría, cuenta ni servidor.** Tus datos se quedan en tu equipo.
- **Los tokens nunca se guardan, se muestran ni se pasan como argumentos.**
- **La red se usa solo cuando lo pides**, para comprobar el acceso o buscar tus correos.
- **No se escribe nada sin confirmación.**

<details>
<summary><strong>Todos los detalles: qué se guarda, dónde y cómo se tratan las credenciales</strong></summary>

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
- Los gestores de credenciales desconocidos se leen como texto; GitFlip no los ejecuta ni los modifica.
- `doctor --json` no incluye nombres, correos ni cuentas.
- Las credenciales incluidas en direcciones se ocultan y se avisa.
- El JSON incluye el nombre y el correo del autor, que son datos personales.

</details>

Para avisar de una vulnerabilidad, lee [SECURITY.md](SECURITY.md) (en inglés).

## Limitaciones conocidas

- El cambio de cuenta es experimental. Las pruebas automáticas usan Git, Git Credential Manager y `gh` reales con
  cuentas inventadas y sin red.
- SSH, GitHub Enterprise, GitLab, CMD y Nushell no se admiten.
- Tras actualizar GitFlip o Node.js hay que activar otra vez la integración con la terminal. Hasta entonces el prompt
  funciona sin el indicador.
- El primer prompt en un proyecto nuevo tarda unos 100 ms en un equipo rápido.
- Comprobar todas las cuentas requiere un `gh` con `auth status --json` y `auth token --user`. Las
  versiones anteriores solo comprueban la cuenta activa.
- «Escritura disponible» es el permiso del repositorio. Las reglas de una rama pueden rechazar el envío.
- Un usuario preferido es una preferencia, no una prueba de acceso. GitFlip nunca prueba un envío.
- El autor mostrado es el de un commit normal. `--author`, amend y rebase pueden cambiarlo.

## JSON

`status`, `doctor` y `prompt` admiten `--json` para usarlos en scripts. El formato y los códigos de salida están en el
[README en inglés](README.md#json).

## Contribuir

Contar cómo funciona en tu equipo ayuda tanto como el código. Lee [CONTRIBUTING.md](CONTRIBUTING.md) y el
[código de conducta](CODE_OF_CONDUCT.md), ambos en inglés. Los cambios están en [CHANGELOG.md](CHANGELOG.md).

## Licencia

[MIT](LICENSE) © Yhonaiker Moncada
