# Integración con la terminal

Muestra en el prompt el perfil y la cuenta que usará Git en cada proyecto. Es opcional, local y reversible.
Tiempos y método en [performance.md](performance.md).

```text
● Personal · alex-home │ PS C:\proyectos\demo-shop>
```

## Qué es cada cosa

| Pieza                  | Ejemplos                                              | Qué hace GitFlip con ella                                     |
| ---------------------- | ----------------------------------------------------- | ------------------------------------------------------------- |
| Emulador de terminal   | Windows Terminal, Warp, iTerm2, terminal de un editor | Nada: solo dibuja. Se muestra si se declara                   |
| Shell                  | PowerShell, Bash, Zsh, Fish                           | Aquí se instala: una línea en su archivo de inicio            |
| Motor de prompt        | Starship, Oh My Posh                                  | Recibe el texto en una variable, o GitFlip lo escribe delante |
| Marco de configuración | Oh My Zsh, Bash-it                                    | Nada: solo añade temas a la shell. GitFlip se carga después   |

## Matriz de compatibilidad

«Probado» significa que las pruebas ejecutan la shell real, cargan el archivo instalado y comprueban
cambios de carpeta, de identidad, archivos vigilados que desaparecen, código de salida, desactivación y ausencia de
GitFlip. Todo se ejecutó en Windows. En Linux y macOS aún no ha terminado ninguna ejecución con estas pruebas.

| Entorno                                  | Estado                                      | Detalle                                                                                                   |
| ---------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Windows PowerShell 5.1                   | Implementado y probado                      | Windows 11                                                                                                |
| PowerShell 7                             | Implementado y probado                      | 7.7.1 en Windows. En Linux y macOS, pendiente                                                             |
| Bash en Windows                          | Implementado y probado                      | Git Bash 5.3                                                                                              |
| Bash en Linux y macOS                    | Implementado y pendiente de validación real | macOS trae Bash 3.2, cuya comparación de fechas puede tener menos precisión                               |
| Zsh                                      | Experimental                                | Las mismas pruebas pasan con 5.9.2 de MSYS2 en Windows. Falta en Linux y macOS                            |
| Fish                                     | Experimental                                | Igual, con 4.9.3 de MSYS2. Necesita la función `path`; si falta, no hace nada                             |
| Starship                                 | Compatible mediante configuración manual    | 1.28.1 con PowerShell 5.1 y 7. Con otras shells, sin probar                                               |
| Oh My Posh                               | Compatible mediante configuración manual    | 33.4.4 con PowerShell 5.1 y 7. Con otras shells, sin probar                                               |
| Windows Terminal, terminales de editores | Implementado y pendiente de validación real | No necesitan nada propio: depende de la shell. Falta mirarlo a mano                                       |
| Warp                                     | Probado a mano por el titular               | En Windows con PowerShell 5.1 y **Shell (PS1)**. Con el prompt propio de Warp no se ve. Ver [Warp](#warp) |
| WSL                                      | Implementado y pendiente de validación real | Es otro Linux: necesita Node, Git y GitFlip dentro. El de Windows no se comparte                          |
| CMD, Nushell, Git Bash con `sh`          | No soportado                                |                                                                                                           |
| Shells no interactivas, CI, agentes      | No aplica                                   | Bash, Zsh y Fish ni cargan el script. En PowerShell solo cambia la función `prompt`, que un script no usa |

## Activarla

En el menú: **Ajustes → Integración con la terminal → Activar integración**. O directamente:

```sh
gitflip shell install --shell pwsh     # powershell, pwsh, bash, zsh o fish
```

El asistente detecta la shell, deja elegir el estilo con vista previa, enseña los archivos y las líneas
exactas, y solo escribe al confirmar. Después hay que abrir una terminal nueva. No se instala nunca sola.

Para probarla en una sola sesión, sin escribir ningún archivo de la shell:

```powershell
gitflip shell init --shell powershell | Out-String | Invoke-Expression   # 5.1 y 7
```

```sh
eval "$(gitflip shell init --shell bash)"     # Zsh: --shell zsh
gitflip shell init --shell fish | source      # Fish
```

### Qué se escribe

| Archivo                                             | Contenido                                        |
| --------------------------------------------------- | ------------------------------------------------ |
| Archivo de la shell (abajo)                         | Tres líneas, entre dos marcas                    |
| `<configuración>/shell/gitflip.{ps1,bash,zsh,fish}` | Script de GitFlip                                |
| `<configuración>/terminal.json`                     | Estilo, símbolos, color y dónde se instaló       |
| `<estado>/shell-backup/<shell>.bak`                 | Copia privada de tu archivo antes del cambio     |
| `<estado>/prompt/bash-<n>`                          | Archivo vacío por sesión de Bash; se limpia solo |

`<configuración>` y `<estado>` son las carpetas de la tabla de privacidad del [README](../README.es.md).

| Shell      | Archivo                                                                      |
| ---------- | ---------------------------------------------------------------------------- |
| PowerShell | El que la propia shell indica en `$PROFILE`. 5.1 y 7 usan archivos distintos |
| Bash       | `~/.bashrc`                                                                  |
| Zsh        | `$ZDOTDIR/.zshrc` o `~/.zshrc`                                               |
| Fish       | `~/.config/fish/conf.d/gitflip.fish`                                         |

En macOS, Bash abre sesiones que leen `~/.bash_profile`: si el tuyo no carga `~/.bashrc`, usa
`--file ~/.bash_profile`.

Así queda, por ejemplo, en PowerShell y en Bash:

```powershell
# >>> gitflip managed integration >>>
if (Test-Path -LiteralPath "$env:APPDATA\GitFlip\shell\gitflip.ps1") { . "$env:APPDATA\GitFlip\shell\gitflip.ps1" }
# <<< gitflip managed integration <<<
```

```sh
# >>> gitflip managed integration >>>
if [ -r "$HOME"'/.config/gitflip/shell/gitflip.bash' ]; then . "$HOME"'/.config/gitflip/shell/gitflip.bash'; fi
# <<< gitflip managed integration <<<
```

En Linux y macOS, PowerShell parte de `$env:HOME`:

```powershell
if (Test-Path -LiteralPath ($env:HOME + '/.config/gitflip/shell/gitflip.ps1')) { . ($env:HOME + '/.config/gitflip/shell/gitflip.ps1') }
```

Se conservan la codificación, los fines de línea, los permisos y todo el resto del archivo. Instalar dos
veces no duplica nada. Si el archivo cambia entre la revisión y la confirmación, no se escribe.

### Estados

Ajustes y `gitflip shell status` separan lo instalado de lo que hay cargado en la terminal abierta.

| Estado                    | Significado                                                                         |
| ------------------------- | ----------------------------------------------------------------------------------- |
| Sin instalar              | No hay líneas de GitFlip                                                            |
| Instalada y activa        | Los archivos están bien. «Esta terminal» dice si ya se ve aquí o hay que abrir otra |
| Instalada y desactivada   | Oculta con `gitflip shell disable`                                                  |
| Activación temporal       | Solo en esta sesión, con `gitflip shell init`                                       |
| Configuración incompleta  | Falta una línea o el script, o son de otra versión de GitFlip o de Node             |
| Integración no compatible | La shell es CMD, Nushell u otra sin integración                                     |

«Esta terminal» puede fallar en un caso: una shell del mismo tipo abierta dentro de otra, sin cargar su archivo de
inicio, hereda la respuesta de la primera.

## Estilos

| Estilo                    | Con identidad                    | Sin perfil                         |
| ------------------------- | -------------------------------- | ---------------------------------- |
| Compacto (predeterminado) | `● Personal · alex-home`         | `○ Sin perfil · alex-home`         |
| Mínimo                    | `● Personal`                     | `○ Sin perfil`                     |
| Usuario                   | `● alex-home`                    | `● alex-home`                      |
| Detallado                 | `● Personal · alex-home · HTTPS` | `○ Sin perfil · alex-home · HTTPS` |
| Solo alertas              | nada                             | nada                               |

- Fuera de un proyecto no aparece nada. Las alertas (`!`) aparecen en todos los estilos: cambio
  interrumpido, autor sin definir, credenciales en la dirección o perfil aplicado que ya no coincide.
- `●` indica un perfil; `○`, que ninguno coincide o que no se puede saber. En ASCII son `[…]` y `[? …]`.
- Una línea `│` (`|` en ASCII) separa el indicador de tu prompt, con los colores de tu terminal. No aparece si no hay
  indicador ni si tu prompt empieza en otra línea. Fish es la excepción: la escribe siempre.
- «(autor)» o «(cuenta)» junto al perfil indica que solo esa mitad coincide.
- La cuenta es la **prevista** según la configuración, no una prueba de acceso.
- Símbolos: automático, Unicode, ASCII (`[Personal - alex-home]`) o ninguno. Color: el del perfil, los 16 de
  tu terminal o ninguno. Se respeta `NO_COLOR`. No hacen falta Nerd Fonts.
- Los nombres se cortan a 24 columnas, y por debajo de 60 columnas se usa el estilo mínimo.

### Si ves `?` en vez de `●`

Hasta la fase 4, `?` era el símbolo de «Sin perfil», no un fallo de letra: en un proyecto con perfil salía `●` y en otro
sin él, `?`. Se reprodujo en PowerShell 5.1 con las codificaciones 437, 850, 1252 y UTF-8, y la instalación temporal
y la permanente dan lo mismo en el mismo proyecto. Ahora es `○`. En esa investigación apareció un fallo distinto, ya
corregido: con acentos en la ruta de GitFlip o de Node, la activación temporal en PowerShell 5.1 no mostraba nada.

## Warp

Warp puede dibujar su propio prompt y entonces no muestra el de la shell. Para ver GitFlip abre **Settings →
Appearance** y, en **Input → Input type**, elige **Shell (PS1)**. GitFlip lo recuerda en Ajustes y al terminar la
instalación cuando detecta Warp. Warp no declara cuál de los dos usas, así que GitFlip no lo afirma, y no cambia sus
preferencias.

Su documentación nombra Bash y Zsh para el PS1 y no menciona PowerShell; en Windows con PowerShell 5.1 funciona,
comprobado a mano. Tampoco dice si hace falta una sesión nueva: si no cambia al momento, abre otra pestaña.

## Starship y Oh My Posh

Hay dos formas. **Delante del prompt** funciona sin más. **Dentro del motor** permite colocarlo donde
quieras: el asistente lo pregunta si detecta el motor, y GitFlip deja el texto en la variable
`GITFLIP_PROMPT`, que solo existe cuando hay algo que mostrar. No lanza un proceso por prompt. GitFlip nunca
edita la configuración del motor. `gitflip shell config <motor>` imprime estas líneas:

```toml
# ~/.config/starship.toml
[env_var.GITFLIP_PROMPT]
format = "([$env_value]($style) )"
style = "bold purple"
```

Si tu configuración define `format`, añade ahí `${env_var.GITFLIP_PROMPT}`. Para Oh My Posh, dentro de
`segments`:

```json
{
  "type": "text",
  "style": "plain",
  "foreground": "magenta",
  "template": "{{ if .Env.GITFLIP_PROMPT }}{{ .Env.GITFLIP_PROMPT }} {{ end }}"
}
```

Las líneas de GitFlip deben ir **después** de las del motor. `gitflip shell doctor` avisa si no.

## Cuándo se actualiza

En cada prompt la shell comprueba con funciones propias si algo cambió, y solo entonces ejecuta GitFlip:

- la carpeta del proyecto (el `.git` más cercano, sea carpeta o archivo de worktree o submódulo);
- las variables que cambian la identidad (`GIT_*`, `EMAIL`, `GH_CONFIG_DIR`…). De los tokens solo se
  mira si existen;
- la fecha de los archivos que decidieron la respuesta: configuración del proyecto, del worktree, global e
  incluida, `HEAD`, perfiles y preferencias de GitFlip y, si `gh` gestiona las credenciales, su `hosts.yml`,
  que nunca se abre.

**Garantía:** un cambio en esos archivos, desde cualquier terminal, se ve en el siguiente prompt. Un archivo
escrito mientras se leía se vuelve a leer.

**Antigüedad máxima:** cinco minutos para lo que no se vigila: la configuración del sistema si estaba vacía,
archivos incluidos con rutas `~usuario/` o `%(prefix)/` que aún no existían y programas que conserven la fecha al
escribir. Un prompt ya dibujado no cambia hasta el siguiente. Si no hay respuesta en
tres segundos (PowerShell) o falla, no se muestra nada y se reintenta a los 30 segundos.

La respuesta vive solo en la memoria de cada shell. PowerShell recuerda 64 proyectos; las demás, el último.

## Seguridad

- Al dibujar no se usa la red, no se pide ninguna credencial, no se ejecutan helpers ni hooks y no se escribe
  en el proyecto. Con `gh` como gestor se ejecuta solo `gh config get user`, que no lee el token.
- El texto se guarda en una variable y nunca se evalúa. Además, GitFlip sustituye por `_` los caracteres que
  alguna shell interpreta (`$`, `` ` ``, `%`, `\`, `{`…) y elimina los de control.
- Las rutas de Node y de GitFlip son absolutas: un proyecto no puede poner las suyas delante.
- No pide administrador ni cambia la política de ejecución. Si esta impide cargar perfiles, lo dice y no
  instala.

## Desactivar, desinstalar y recuperar

| Acción                    | Efecto                                                                            |
| ------------------------- | --------------------------------------------------------------------------------- |
| `gitflip shell disable`   | Oculta el indicador en todas las terminales. Conserva los archivos                |
| `gitflip shell enable`    | Lo muestra otra vez                                                               |
| `gitflip shell uninstall` | Quita las tres líneas y el script. Conserva tu estilo, los perfiles y las cuentas |
| `gitflip shell doctor`    | Comprueba archivo, script, orden con el motor y respuesta. Admite `--json`        |

Al desinstalar, GitFlip dice qué quitó de cada archivo y qué conserva. Las terminales abiertas siguen mostrando el
indicador hasta cerrarlas. Un archivo de solo lectura no se modifica: GitFlip avisa y no cambia nada.

Tu archivo solo se borra si lo creó GitFlip y no contiene nada más. Si añadiste líneas entre las marcas, se
conservan. Si falta una marca o está repetida, GitFlip no toca el archivo.

**A mano**, aunque GitFlip ya no esté: borra de tu archivo las líneas entre las dos marcas, con las marcas
incluidas, y la carpeta `shell` de la configuración de GitFlip. Si solo borras esa carpeta, la línea no hace
nada ni muestra errores. La copia de `shell-backup` es tu archivo antes de instalar; GitFlip nunca la
restaura solo, porque podrías perder cambios posteriores.

Si desinstalas GitFlip sin quitar la integración, el prompt queda como antes, sin errores. Tras cambiar de
versión de Node o mover GitFlip, vuelve a activarla: el script guarda sus rutas.

## Fuentes

Documentación oficial leída en los repositorios de PowerShell, Starship (`env_var`, scripts de inicio), Oh My
Posh (plantillas, script de PowerShell), Zsh y Fish. Warp: [prompt](https://docs.warp.dev/terminal/appearance/prompt/) y
[shells admitidas](https://docs.warp.dev/getting-started/supported-shells/), leídas el 2026-12-23. No fue posible abrir
el manual de Bash desde el equipo de desarrollo: se comprobó ejecutándolo.
