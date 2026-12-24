# Preparación para la primera versión

Estado al 2026-12-23, versión `0.2.0-beta.1` del paquete `gitflip`. Sin publicar todavía.

**Conclusión: listo para publicarse como beta, con una duda abierta sobre el nombre.** No queda ningún fallo crítico
conocido y CI pasa en los tres sistemas. npm puede rechazar `gitflip` porque existe `git-flip`: ver
[el nombre](decisions.md#nombre).

## Funciones

| Función                                              | Estado                                                           |
| ---------------------------------------------------- | ---------------------------------------------------------------- |
| Ver autor, cuenta de envío y sesión de `gh`          | Disponible                                                       |
| Comprobar el acceso de cada cuenta (usa la red)      | Disponible                                                       |
| Perfiles: crear, editar, eliminar, idioma            | Disponible                                                       |
| Cambiar el autor y deshacer                          | Disponible                                                       |
| `status`, `doctor` y `prompt`, también en JSON       | Disponible                                                       |
| Indicador en PowerShell 5.1, PowerShell 7 y Git Bash | Disponible                                                       |
| Cambiar la cuenta de GitHub                          | Experimental: depende de programas ajenos que cambian de versión |
| Indicador en Zsh y Fish                              | Experimental                                                     |
| Starship y Oh My Posh                                | Experimental: configuración manual                               |
| SSH, GitHub Enterprise, GitLab, CMD y Nushell        | No disponible. GitFlip lo explica y no cambia nada               |

## Plataformas

| Plataforma                    | Pruebas en local | CI            | A mano  |
| ----------------------------- | ---------------- | ------------- | ------- |
| Windows 11, Git 2.54, GCM 2.7 | Pasan            | No aplica     | Titular |
| Windows Server de CI          | No aplica        | Pasa          | No      |
| Ubuntu                        | No ejecutadas    | Pasa          | No      |
| macOS                         | No ejecutadas    | Pasa          | No      |
| WSL                           | No ejecutadas    | No está en CI | No      |

El detalle por shell está en [shell-integration.md](shell-integration.md#matriz-de-compatibilidad).

## Resultados

**En local**, Windows 11, tras `npm ci`, el 2026-12-23:

| Comprobación                                          | Resultado                                                                      |
| ----------------------------------------------------- | ------------------------------------------------------------------------------ |
| Formato, lint y tipos                                 | Correctos                                                                      |
| Unidad e interfaz                                     | 461 pasan                                                                      |
| Integración                                           | 210 pasan, 31 omitidas porque faltan shells o no aplican a Windows             |
| `npm run test:package` (instala y ejecuta el paquete) | Correcto: 44 archivos, 115,8 kB; 402,8 kB descomprimido                        |
| `npm publish --dry-run --tag beta --access public`    | Correcto. No comprueba si npm acepta el nombre                                 |
| Instalación global en una carpeta aislada             | Correcta: `--version`, `--help`, `status`, `doctor`, `prompt` y `shell status` |

**CI real:** correcta en Windows, Ubuntu y macOS con el commit de `main` del que parte la beta. CI exige las shells de
cada sistema: si falta una, falla en vez de omitir sus pruebas.

**Simulado:** GCM 3 con un doble (además del real), la red, las respuestas de GitHub y las cuentas.

**Cobertura** (medida en la fase 4.5): 84 % de las líneas, aunque cuenta como 0 lo que se prueba ejecutando el programa compilado (`cli`, `main`,
`prompt`, `shell`). En `core`, donde se decide la identidad, 99 %; cambio y recuperación, 95 %;
instalación en la shell, 95 %.

## Revisión de seguridad y privacidad

- `npm audit`: sin vulnerabilidades conocidas, en desarrollo y en producción. Las firmas del registro son válidas.
- Ninguna dependencia de producción ejecuta scripts al instalarse.
- El paquete contiene solo `dist`, los README, la licencia y `package.json`. Ni pruebas, ni documentos internos, ni
  planificación.
- Se buscaron en el repositorio tokens, claves privadas, correos y rutas personales. Solo hay datos ficticios, el
  usuario público de GitHub en las direcciones y el nombre del titular en la licencia.
- Un repositorio de prueba con secuencias de control, un helper y alias maliciosos y una contraseña en la dirección no
  consiguió ejecutar nada, ni mostrar la contraseña, ni colar caracteres de control en ninguna salida visible.

## Limitaciones conocidas

- El primer prompt en un proyecto nuevo tarda unos 100 ms en un equipo rápido ([performance.md](performance.md)).
- Tras actualizar GitFlip o Node hay que activar la integración otra vez. Hasta entonces el prompt funciona, sin
  indicador, y GitFlip dice «Configuración incompleta».
- La cuenta mostrada es la prevista. Solo «Comprobar acceso» la confirma, y nadie puede prometer el envío.
- En PowerShell, si tu prompt escribe con `Write-Host`, el indicador puede salir detrás y no delante.
- Solo se deshace el último cambio de cada clon.

## Riesgos

| Riesgo                                                  | Qué lo reduce                                                                     |
| ------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Git, GCM o gh cambian su salida, como ya pasó con GCM 3 | Prueba con los programas reales y versiones impresas en CI                        |
| npm rechaza `gitflip` por parecerse a `git-flip`        | Publicar con ámbito, como `@yhonamc/gitflip`, y cambiar el comando de instalación |
| Nadie ha usado GitFlip a mano en Linux ni macOS         | CI con shells reales. La beta lo declara como limitación                          |
| npm asigna `latest` a la primera versión de un paquete  | `npm install -g gitflip` también instalará la beta hasta que haya una estable     |

## Lista de lanzamiento

- [x] Fases 4 y 4.5 integradas en `main`, con CI correcta en los tres sistemas
- [x] Paquete `gitflip` 0.2.0-beta.1, sin `private: true`
- [x] Documentos de comunidad, `CHANGELOG` y [notas de versión](releases/v0.2.0-beta.1.md)
- [x] Validación y simulación de la publicación
- [ ] Pull request de la beta integrado en `main`
- [ ] `npm publish --tag beta --access public` desde `main`, con verificación en dos pasos. `prepublishOnly` repite
      todas las pruebas
- [ ] Fecha en el `CHANGELOG`, etiqueta y versión en GitHub
- [ ] Instalar desde npm en un equipo limpio y repetir lo básico
- [ ] Una prueba a mano en Linux o macOS
- [ ] Identidad visual del README
