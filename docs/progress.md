# Progreso

Última actualización: 2026-12-23. Fases 0 a 4 implementadas y validadas a mano por el titular en Windows. Fase
4.5 (estabilización) correcta en CI en los tres sistemas. Fase 5.1 (beta en npm) preparada, sin publicar. Estado para publicar en
[release-readiness.md](release-readiness.md).

## Primeras tareas pendientes

- Publicar la beta. Antes, leer el [riesgo del nombre](decisions.md#nombre).
- Usar GitFlip a mano en Linux o macOS.

## Checklist

### Fase 0 · Base

- [x] Paquete npm único, TypeScript estricto, ESM, ESLint, Prettier, Vitest
- [x] Catálogos es/en con igualdad de claves y parámetros comprobada
- [x] Ayuda y versión fuera de Git
- [x] CI escrita para tres sistemas. Resultados en la pestaña Actions del repositorio
- [x] Decisiones y versiones en [decisions.md](decisions.md)

### Fase 1 · Entender

- [x] Inspector local de solo lectura
- [x] Inicio, Detalles, Ayuda y Consulta a GitHub
- [x] Modo texto numerado, `status` y `status --json`
- [x] Consulta opcional de sesión, cuenta efectiva y permiso del repositorio
- [x] Prueba del paquete instalado en una carpeta vacía

### Fase 1.5 · Experiencia y diagnóstico

- [x] Tema central con paleta, 16 colores, `NO_COLOR` y símbolos ASCII
- [x] Inicio, Detalles, Acceso y Ayuda rediseñados; textos revisados en es/en
- [x] Acceso de cada cuenta de gh, con reglas de rama por separado
- [x] Helpers personalizados reconocidos sin ejecutarlos; cuenta de envío prevista
- [x] Restos al estrechar la ventana corregidos con la pantalla alternativa
- [x] Corregido: sin conexión ya no se muestra como sesión no válida
- [x] Prueba manual de «Comprobar acceso de mis cuentas» con cuentas reales, hecha por el titular (Windows)

### Fase 2 · Cambiar autor

- [x] Almacén de perfiles e idioma: versionado, atómico, con bloqueo y recuperación
- [x] Crear (cuenta, importar o a mano), editar, eliminar y consultar perfiles
- [x] `core/plan.ts`: cambios, bloqueos y plan inverso
- [x] Revisar y aplicar solo `user.name` y `user.email` locales; verificar releyendo
- [x] Diario, bloqueo por clon, recuperación tras interrupción y deshacer
- [x] Comandos `profiles`, `add`, `use`, `undo`; pantalla Ajustes con idioma y ubicación
- [x] Uso sin proyecto; comprobación de acceso conservada en memoria
- [x] Nombre GitFlip y comando `gitflip`; versión 0.1.0-dev.0
- [x] Prueba manual del titular en un proyecto propio (Windows)

### Fase 3 · Cuenta de envío

- [x] Investigación y matriz en [authentication-strategy.md](authentication-strategy.md)
- [x] `core/auth.ts`: métodos `gcm` y `gh_account`, bloqueos y helpers reconocidos
- [x] Elegir autor, cuenta o ambos; vista previa, detalles técnicos y resultado sin exagerar
- [x] Operación conjunta reversible; historial versión 2 compatible con la 1
- [x] Comprobar con GitHub de quién es la credencial que usaría Git
- [x] `gitflip doctor` y `doctor --json`; «Diagnosticar proyecto» en el menú
- [x] Bienvenida, creación rápida, correos verificados y aviso de dominios mal escritos
- [x] Prueba manual del titular (Windows)

### Fase 4 · Integración con la terminal

- [x] Investigación y matriz en [shell-integration.md](shell-integration.md)
- [x] `gitflip prompt` con cinco estilos, `--json` y sin cargar la interfaz
- [x] Scripts para PowerShell 5.1 y 7, Bash, Zsh y Fish, con pruebas en shells reales
- [x] Starship y Oh My Posh por variable, probados con PowerShell
- [x] Instalación con revisión, bloques administrados, desinstalación exacta y `gitflip shell`
- [x] Ajustes → Integración con la terminal, con vista previa al moverse
- [x] Medidas en [performance.md](performance.md) y `npm run bench`
- [ ] Camino frío por debajo de 100 ms
- [x] Prueba manual del titular en Windows, PowerShell 5.1 y Warp con Shell (PS1)
- [x] Zsh, Fish y Bash en Linux y macOS, en CI
- [ ] Windows Terminal y WSL a mano

### Fase 4.5 · Estabilización

- [x] Causa del fallo de CI en Windows, corrección y prueba de regresión
- [x] CI: shells exigidas en cada sistema y versiones impresas
- [x] Rutas con acentos en la activación temporal de Windows PowerShell; `○` en vez de `?`
- [x] Separador entre el indicador y el prompt
- [x] Estados de la integración, aviso para Warp y confirmación al desinstalar
- [x] Opciones y títulos según el cambio real; explicación cuando ningún perfil coincide
- [x] Instalación y desinstalación repetidas, solo lectura, script perdido y GitFlip movido
- [x] `gitflip prompt --help` y tuberías que se cierran antes de tiempo
- [x] Metadatos del paquete, revisión de seguridad y [release-readiness.md](release-readiness.md)
- [x] Una ejecución de CI correcta en los tres sistemas

### Después

- [x] Licencia MIT y repositorio público
- [x] Fase 5.1: paquete `gitflip` 0.2.0-beta.1, README, documentos de comunidad y notas de versión
- [ ] Publicar la beta en npm. Lo hace el titular
- [ ] Identidad visual y pruebas con personas

## Matriz de aceptación

Los números son los de la lista interna de casos del plan, que no se publica.

| Casos                             | Estado                                                                                                                 |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1, 7, 8, 9, 10, 19, 20, 21, 28    | Probado con Git real en repos temporales (Windows)                                                                     |
| 6, 12, 14, 15, 16, 25, 26, 27, 29 | Probado con Git real en repos temporales (Windows). La interrupción del 26 se simula dejando la escritura sin terminar |
| 13, 22, 23                        | Probado con ink-testing-library y en pseudo-TTY (Windows)                                                              |
| 17, 24, 30                        | Probado                                                                                                                |
| 2, 3, 4, 5, 18                    | Probado con dobles                                                                                                     |
| 11                                | Probado con Git, GCM y gh reales, cuentas inventadas y sin red. El titular lo validó a mano en Windows                 |

## Compatibilidad

| Entorno                                       | Estado                                               |
| --------------------------------------------- | ---------------------------------------------------- |
| Windows 11, Node 24.15, Git 2.54              | Probado en sistema real                              |
| gh 2.93                                       | Lectura local probada con configuración ficticia     |
| Acceso por cuenta con gh y cuentas reales     | Probado a mano por el titular en Windows (fase 1.5)  |
| GCM 2.7.3 y 3.1.0                             | Probado con almacén temporal, no con el de Windows   |
| `gh auth token --user` como gestor            | Probado con gh real y cuentas inventadas             |
| Correos de la cuenta y dueño de la credencial | Probado con dobles: necesita red                     |
| Warp y PowerShell 5.1                         | Probado a mano por el titular                        |
| Windows Terminal y conhost                    | Pendiente a mano. Solo se usó un pseudo-TTY (ConPTY) |
| Linux (Ubuntu) y macOS                        | Probado en CI. Pendiente a mano                      |
| WSL                                           | Pendiente                                            |
| Lectores de pantalla                          | Pendiente                                            |
| Permisos de archivos en POSIX                 | Probado en CI. Se omite en Windows                   |

## Notas para continuar

- No ejecutar `gh auth status` ni `gh api` reales al desarrollar: aunque se aísle `GH_CONFIG_DIR`, gh
  podría recuperar un token del llavero del sistema. Usar dobles.
- GCM lee el almacén de Windows si no se fijan `GCM_CREDENTIAL_STORE=plaintext` y
  `GCM_PLAINTEXT_STORE_PATH`. El entorno de pruebas ya lo hace.
- `tests/integration/sandbox.ts` crea el entorno aislado. Para ejecutar el programa a mano en pruebas hay
  que aislar también `APPDATA`, `LOCALAPPDATA`, `XDG_CONFIG_HOME` y `XDG_STATE_HOME`.
- El material de planificación (`gitid-kit/`) es interno: no entra en el repositorio ni en el paquete npm.
