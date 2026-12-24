# Decisiones técnicas

## Versiones (comprobadas con `npm view` el 2026-12-21)

| Paquete                             | Versión      | Motivo                                                                                       |
| ----------------------------------- | ------------ | -------------------------------------------------------------------------------------------- |
| Node                                | >= 24        | Objetivo del plan. Desarrollado con 24.15.0                                                  |
| ink / react / @types/react          | 8.0 / 19.3   | Ink 8 exige React >= 19.3.0 y Node >= 22                                                     |
| typescript                          | 6.0.3        | La última es 7.1.2, pero typescript-eslint 8.77 exige `<6.1.0`. Subir cuando lo admita       |
| vitest / eslint / typescript-eslint | 5.1 / 10 / 8 | Peers compatibles sin `--force` ni `legacy-peer-deps`                                        |
| ink-testing-library                 | 4.0.0        | Publicada para React 18; funciona con Ink 8. Su ancho fijo (100) se sustituye en las pruebas |
| zod                                 | 4.6          | Valida el JSON de `gh` y los archivos de perfiles e historial                                |
| wrap-ansi / string-width            | 10 / 8       | Ya venían con Ink. Miden Unicode para ajustar y paginar                                      |

## Nombre

- `gitid` está ocupado en npm por otra herramienta de identidades SSH.
- Desde la fase 2 el nombre visible y el comando son GitFlip y `gitflip`. Desde la fase 5.1 el paquete también se llama
  `gitflip`: el 2026-12-23 `npm view gitflip` devolvía E404.
- **Riesgo del nombre.** Existe `git-flip` (0.3.2, sin relación). npm rechaza un paquete nuevo cuyo nombre solo se
  diferencia de otro en la puntuación ([regla](https://blog.npmjs.org/post/168978377570/new-package-moniker-rules.html)),
  y `npm publish --dry-run` no lo comprueba. Si lo rechaza, la salida es un nombre con ámbito, como `@yhonamc/gitflip`,
  que conserva el comando `gitflip`. No hay conflicto de comandos: el otro instala `git-flip` y `gf`.

## Lectura

- **`gh config get user` para Inicio.** Da la cuenta activa guardada sin red ni tokens. Con una
  configuración de prueba no modificó sus archivos. Una configuración de gh anterior a las cuentas
  múltiples podría migrarse al ejecutar cualquier comando de gh; ese caso no se ha probado.
- **Con `GH_TOKEN` o `GITHUB_TOKEN`, `gh.user` es `null`** y la cuenta guardada va en `savedUser`: sin
  red no se sabe a quién pertenece el token. Solo se comprueba su presencia.
- **Binarios resueltos solo por entradas absolutas de PATH.** En Windows la búsqueda normal incluye la
  carpeta actual, donde un proyecto podría colocar un `git.exe`. No se admiten envoltorios `.cmd`.
- **Una sola consulta de configuración limitada a claves concretas**, repetida con `--no-includes`. La
  diferencia revela si un valor procede de un include. No se usa `--show-origin` porque devuelve rutas.
- **`credential.username` se resuelve con `git config --get-urlmatch`**, con la URL reconstruida sin
  credenciales. La cadena de helpers se clasifica sin ejecutarla. Con comodines responde `unknown`.
- **Usuarios con forma de token no se muestran**, ya que a veces el token ocupa el lugar del usuario.
- **Procesos hijos** con `LC_ALL=C` para clasificar errores, sin prompts y con `GH_TELEMETRY=false`.

## Acceso por cuenta (fase 1.5)

Comprobado con gh 2.93, tokens ficticios y configuración aislada, y con la documentación oficial.

- **Mecanismo.** `gh auth status --json hosts` enumera las cuentas. Para cada una, `gh auth token
--user <cuenta>` da su token y `gh api --include` consulta `GET /repos/{owner}/{repo}` con ese token
  en `GH_TOKEN`, que tiene prioridad sobre las credenciales guardadas. No cambia la cuenta activa.
- **Manejo del token.** Solo en memoria y en el entorno de sus consultas, nunca en argumentos, disco,
  errores ni resultados. Destino fijo `--hostname github.com`. JavaScript no permite borrar la cadena
  de memoria: desaparece con el proceso.
- **Alternativas descartadas.** `gh auth switch` altera una sesión compartida. Un `GH_CONFIG_DIR`
  temporal escribiría tokens en disco. Usar `fetch` ignoraría el proxy y los certificados de gh.
- **Versiones.** `--user` llegó con las cuentas múltiples (gh 2.40). Se consulta la ayuda de cada
  comando en vez de comparar números. Sin `--json` o `--user` solo se comprueba la cuenta activa y se
  avisa. Si existe `--no-refresh`, se usa para no renovar tokens.
- **Interpretación.** 401 es sesión caducada. 404 y 403 son «sin acceso confirmado», porque GitHub
  oculta así los repositorios privados. 429, o 403 con cabeceras de límite, es «no se pudo verificar».
  403 con `X-GitHub-SSO` indica SSO. Un repositorio archivado cuenta como solo lectura.
- **gh usa `state: "error"` también sin conexión.** Solo un 401 en su mensaje se trata como sesión
  caducada. La fase 1 lo confundía.
- **Ramas.** `branches/{rama}` y `rules/branches/{rama}` se consultan con una cuenta que pueda
  escribir. Son un aviso: no se evalúa si esa cuenta está exenta de las reglas.
- **Límite.** `permissions.push` describe a la persona. Un token con permisos reducidos podría no poder
  enviar aunque aparezca escritura. Por eso nunca se promete el envío.

## Gestor de credenciales (fase 1.5)

- El «gestor personalizado» observado en un proyecto real era una función de shell en la configuración
  local, solo para github.com, que escribe `username=<cuenta>` y pide el token con `gh auth token
--user <cuenta>`. Ahora se reconoce como `gh_account`.
- Se lee como texto y nunca se ejecuta. Solo se acepta una cuenta literal y única. Se descartan
  variables, tokens y nombres de relleno como `x-access-token`. El comando no se muestra.
- La cuenta prevista sale, por orden, del helper, del usuario preferido o de la cuenta activa si el
  único helper es gh. Siempre se indica de dónde viene. Con varios gestores no se atribuye a ninguno.

## Perfiles y almacenamiento (fase 2)

- **Perfil y cuenta son distintos.** `github` es una referencia opcional: nunca se usa como prueba de
  sesión. Un perfil está «en uso» solo si GitFlip lo aplicó en ese clon y siguen coincidiendo nombre y
  correo. Si solo coincide, dice «mismo autor».
- **Sin dependencia nueva para rutas.** `env-paths` se sustituye por una función corta y probada.
- **Escritura atómica** con archivo temporal, `fsync` y renombrado. Se respeta un enlace simbólico hecho
  por la persona. En Windows se reintenta el renombrado si otro proceso retiene el archivo.
- **Bloqueo por archivo** creado en exclusiva, con el PID. Se retira si ese proceso terminó o tiene más
  de diez minutos. Es suficiente para un equipo; no cubre carpetas compartidas entre equipos.
- **Un archivo dañado o de una versión posterior nunca se sobrescribe.** El dañado se puede apartar, lo
  que lo renombra. Se valida con las mismas reglas que al escribir en pantalla.
- **La edición compara `updatedAt`** para no pisar cambios hechos en otra ventana.
- **El correo de Git solo se sugiere** al crear un perfil desde una cuenta: no se sabe si es de ella.
- **Listar cuentas usa la red** porque `gh auth status` comprueba cada sesión. Solo ocurre al elegirlo.

## Cambio de autor (fase 2)

- `core/plan.ts` decide sin E/S; `app/change.ts` ejecuta. Solo `writeSetting` escribe en Git, con
  `git config --local`. Al quitar una clave se usa `--fixed-value` para borrar solo el valor propio.
- **Transacción:** bloqueo del clon, relectura y comparación con lo revisado, diario pendiente, escritura,
  verificación y cierre. Si algo falla se restauran solo los valores que aún son los de GitFlip.
- **El diario se escribe antes que la primera clave.** Tras un cierre inesperado, Inicio ofrece
  restaurar o dejarlo como está, y bloquea otros cambios hasta decidir.
- **El clon se identifica** con un hash de la ruta canónica de `git-common-dir`. Si se mueve la carpeta,
  pierde el historial. Si otro clon ocupa la misma ruta, la comparación de valores impide restaurar.
- **Solo se guarda el último cambio** de cada clon. Deshacer no se puede rehacer.
- **Escribir exige Git 2.31** (`--path-format`). Con versiones anteriores solo falla el cambio.
- **Sin `--yes`.** Los comandos de escritura terminan con código 2 si no hay terminal interactiva.
- **No se marca como elegido un perfil cuyo autor ya estaba en uso**, porque no se escribe nada.

## Cuenta de envío (fase 3)

La investigación, los métodos y la matriz están en
[authentication-strategy.md](authentication-strategy.md).

- **`core/auth.ts` decide sin E/S** a partir de un `AccountScope`: si se reconoce, si se bloquea, qué se
  escribe y con qué método. No hay una clase por gestor: son dos métodos y una lista de motivos.
- **`credential.username` solo se usa con GCM.** Con `gh` como gestor no funciona, y `doctor` detecta ese
  caso (`PREFERENCE_IGNORED`).
- **Antes de proponer una cuenta se comprueba que existe** en GCM (`github list`, solo nombres y sin red) o
  en `gh` (`auth token --user`, cuyo resultado se descarta). Un helper que fallaría no se escribe.
- **`Change` guarda listas de valores**, porque un helper son dos entradas. Una lista a medio escribir se
  reconoce por ser el principio de la nueva, y se puede recuperar. A medias, Git se queda sin gestor: no
  usa una cuenta equivocada.
- **El historial pasa a la versión 2** y lee la 1. Una versión anterior de GitFlip lo ve como «más
  reciente» y no lo toca. Los helpers del historial se validan contra las plantillas al leerlo.
- **Autor y cuenta son una sola operación**: un diario, una verificación y un deshacer.
- **`accountScope().trusted`** decide si se puede pedir a Git su credencial. En la configuración del
  proyecto solo valen textos exactos; las rutas a programas solo valen en la global o del sistema.
- **`extensions.worktreeConfig` por sí sola ya no bloquea** (la fase 2 sí lo hacía). La activa, por ejemplo,
  un checkout parcial. Solo bloquean los valores de identidad o credenciales en `config.worktree`.
- **`-c alias.credential-manager=!exit 9`** evita que un alias del proyecto se ejecute si falta GCM.
- **Un cambio parcial nunca se llama «en uso»**: dice «en parte: solo el autor» o «solo la cuenta».
- **`push.account.basis: verified`** existe solo en pantalla. `status --json` no usa la red ni lo emite.

## Diagnóstico y creación rápida (fase 3)

- `core/doctor.ts` devuelve código, nivel y pantalla donde se resuelve. Los textos salen de los mismos
  mensajes de Inicio y de los bloqueos. No aplica nada.
- `doctor --json` no incluye nombres, correos, cuentas ni direcciones: para eso está `status --json`.
- **Correos.** `GET /user/emails` exige el permiso `user:email`. Si falta, se explica y se sigue a mano; no
  se pide. Solo se ofrecen los verificados que devuelve GitHub. Los noreply no se deducen: su formato
  depende de la antigüedad de la cuenta. La lista vive mientras se crea el perfil.
- **Dominios mal escritos.** Se compara con seis dominios habituales y se avisa si hay un solo error. Los
  reales parecidos (`ymail.com`, `mail.com`, `email.com`) se excluyen. `gmail.co` se puede conservar.

## Integración con la terminal (fase 4)

Compatibilidad en [shell-integration.md](shell-integration.md) y tiempos en [performance.md](performance.md).

- **La shell guarda la respuesta y decide cuándo preguntar.** Compara fechas con funciones propias; Node solo se
  ejecuta si algo cambió. No hay proceso residente, archivo de caché ni componente nativo.
- **`cli.ts` solo elige programa**: `prompt.ts` o `main.ts`. Así el indicador no carga la interfaz.
- **`prompt-git.ts` reutiliza las reglas de `git.ts`** con respuestas ya leídas, para que no haya dos versiones de
  «qué cuenta se usará». Las pruebas comparan ambas lecturas en once configuraciones.
- **`resolve-prompt.ts` valida sin Zod**, que cuesta más que todo lo demás. Nunca escribe a partir de lo que lee;
  `store.ts` sigue validando con Zod antes de escribir.
- **Un perfil nunca se deduce solo del correo**: también cuentan el nombre y la cuenta. Si varios encajan, dice
  «Varios perfiles». Si no se puede saber, lo dice o no muestra nada.
- **Bloque administrado de una línea que carga un script propio.** Actualizar GitFlip no obliga a editar el archivo
  de la persona. La línea parte de `$env:APPDATA`, `$env:HOME` o `$HOME` para no escribir su nombre de usuario.
- **Edición por bytes**: cada byte es un carácter, salvo UTF-16 con marca. Desinstalar devuelve los mismos bytes.
- **Orden al instalar**: script, preferencias y, al final, el archivo de la persona en un solo paso. Una
  interrupción deja ese archivo intacto. Se compara antes de escribir con lo que se revisó.
- **`disable` y `enable` no piden confirmación**: solo cambian una preferencia de GitFlip.
- **Motores por variable de entorno** en vez de un comando por prompt, que sería un proceso cada vez.
- **Integración sin instalar en Ajustes**: se ofrece solo ahí y en `gitflip shell`. Nada la activa por su cuenta.

## Estabilización (fase 4.5)

- **`Result` conserva stderr también cuando el programa termina bien.** Solo lo usa `gcmHas`. Nunca se muestra. El
  motivo está en [authentication-strategy.md](authentication-strategy.md#dónde-responde-gcm-el-fallo-de-ci-en-windows).
- **Git sin la envoltura de Windows.** `cmd\git.exe` prepara variables y arranca el Git real. Para leer
  configuración no hace falta: `directGit` va directo cuando reconoce esa instalación. Una prueba compara las dos
  lecturas, con valor, origen y nivel. El resto de GitFlip sigue usando la envoltura.
- **`○` en vez de `?` cuando no hay perfil.** El `?` se confundía con un carácter mal dibujado. En ASCII sigue
  siendo `[? Sin perfil]`.
- **El script de PowerShell solo contiene ASCII.** Windows PowerShell estropea lo demás al pasarlo por una tubería, así
  que las rutas con acentos se escriben con `[char]`. Antes la activación temporal no mostraba nada en esos casos.
- **Separador `│` entre el indicador y el prompt.** Lo manda Node y lo coloca cada shell. No es una preferencia. Se
  omite si no hay indicador, si el prompt empieza en otra línea y con un motor que usa la variable.
- **El protocolo pasa a `gitflip-prompt-2`.** Un script de la versión anterior no muestra nada, y GitFlip indica
  «Configuración incompleta» hasta activarlo otra vez.
- **`GITFLIP_SESSION` dice qué hay cargado en esta terminal**, porque los archivos instalados no lo demuestran. Se
  acepta solo si nombra la shell que abrió GitFlip. Si no se sabe cuál es, responde que no se puede saber.
- **Fuera de Windows, `powershell` es PowerShell 7.** Windows PowerShell no existe allí, así que ese nombre solo puede
  abrir la edición Core. En Windows siguen siendo dos programas distintos.
- **Las pruebas de PowerShell solo ven los módulos que trae la shell.** Con una carpeta personal temporal, Windows
  PowerShell no guarda su lista de comandos y cada sesión leía todos los módulos del equipo: unos 23 s en CI.
- **Un programa abierto por una prueba termina con ella** (`start` en `sandbox.ts`), también si se agota el tiempo.
  Antes seguía abierto y la carpeta temporal no se podía borrar (`EBUSY`).
- **Warp solo recibe un consejo.** No declara qué prompt está activo, así que GitFlip no lo afirma ni lo cambia.
- **Desinstalar conserva `terminal.json`** con el estilo elegido, y dice qué quitó de cada archivo.
- **Un archivo de solo lectura se respeta.** Sustituirlo solo exige permiso en la carpeta, y por eso se comprueba.
- **Las opciones nombran el cambio real.** Si el autor ya coincide, «Cambiar cuenta de GitHub». El historial sigue
  registrando el perfil completo, porque el resultado lo es.
- **CI exige sus shells** con `GITFLIP_REQUIRE_SHELLS`: si falta una, falla en vez de omitir sus pruebas. Fish se
  instala también en macOS, y se imprimen las versiones porque las imágenes cambian cada semana.
- **Descartado:** agrupar el código para ganar unos 7 ms (exige un empaquetador) y la caché de compilación de Node
  (no mejora).

## Interfaz

- `ui/session.ts` contiene la navegación y las acciones, sin React ni terminal. `App.tsx` y `plain.ts`
  solo muestran su vista y le devuelven lo elegido o escrito, así ambos modos tienen los mismos flujos.
- Los menús largos muestran la parte que rodea a la opción elegida; el contenido se pagina.
- Se usa `usePaste` de Ink para distinguir texto pegado de teclas. El cursor avanza por grafemas.
- Que gh y Git usen cuentas distintas es información (•), no una advertencia (!).
- La comprobación de acceso se conserva en memoria hasta diez minutos. Se descarta si cambian proyecto,
  rama, destino, cuenta prevista o sesión activa de gh. No detecta una sesión revocada desde fuera.
- `ui/view.ts` describe cada pantalla con bloques comunes (`statusRow`, `accountList`,
  `statusMessage`, `emptyState`), que comparten Ink y el modo texto. `ui/components.tsx` solo pinta
  cabecera, líneas y menú. No hay un componente de React por bloque porque duplicaría el modo texto.
- `ui/theme.ts` reúne colores y símbolos. Con 256 colores o más usa la paleta; con 16, los nombres
  equivalentes; con `NO_COLOR`, ninguno. La profundidad la da `getColorDepth()` de Node.
- Los símbolos pasan a ASCII en modo texto y en terminales que no declaran Unicode.
- **Pantalla alternativa.** Se aparta del «sin pantalla completa» del plan para corregir los restos al
  estrechar: en la pantalla normal la terminal reajusta las filas ya dibujadas. Se probó a calcular y
  borrar esas filas, pero fallaba y llegó a borrar texto anterior del usuario. Al salir se recupera el
  contenido previo y queda un resumen, que era el objetivo del plan.
- El foco se guarda por acción, no por posición, para conservarlo cuando cambia el tamaño.
- Si no caben las filas se pagina el contenido con «Ver más».
- El resultado de la comprobación se conserva y solo se repite cuando se pide.
- React e Ink se cargan solo en modo interactivo.

## Contrato JSON

Amplía el ejemplo de `status --json` del plan inicial sin quitar campos. Añade `status` por sección, `head`, `bare`,
`committer`, `nameSource`, `included`, `remote`, `credentialHelper`, `fetchDiffers`,
`embeddedCredentials` y `savedUser`. La fase 1.5 añade `push.account`, `helperUser`, `helperSource` y
`helperPerUrl`. El acceso por cuenta no se incluye: `status` no usa la red. La fase 3 no lo cambia.

`gitflip doctor --json` es otro documento, también con `version: 1`: `summary` cuenta por nivel y `checks`
lista `id`, `status`, `code`, `message` y `command`. Los códigos son estables; los mensajes, no.

La fase 4.5 añade a `shell status --json` los campos `state` (`not_installed`, `on`, `off`, `temporary`,
`incomplete` o `unsupported`), `detected.unsupported` y `detected.session`, y el estado `stale` en `installed`.
Los campos anteriores no cambian.

La fase 4 añade tres documentos, con `version: 1`: `prompt --json` (`state`, `profile`, `account`, `transport`,
`remote`, `alert` y `text`; nada fuera de un proyecto salvo `state: outside`), `shell status --json` y
`shell doctor --json`. Las rutas empiezan por `~` cuando están en la carpeta personal.

## Aplazado a propósito

- SSH y GitHub Enterprise: `accountBlock` ya los distingue y explica, sin escribir nada.
- `CONTRIBUTING`, `SECURITY`, `CHANGELOG` y plantillas: fase 5, requieren datos del titular.
