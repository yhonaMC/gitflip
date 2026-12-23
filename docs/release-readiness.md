# Preparación para la primera versión

Estado al 2026-12-23, versión `0.2.0-dev.0`. El paquete sigue con `private: true` y nombre provisional.

**Conclusión: todavía no está listo para publicarse.** No queda ningún fallo crítico conocido, pero CI no ha
terminado bien en los tres sistemas y falta el nombre definitivo. En Windows puede usarse como versión de prueba.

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

| Plataforma                    | Pruebas en local                         | CI real                                                   | A mano  |
| ----------------------------- | ---------------------------------------- | --------------------------------------------------------- | ------- |
| Windows 11, Git 2.54, GCM 2.7 | Pasan                                    | No aplica                                                 | Titular |
| Windows Server de CI          | Pasan con sus versiones de Git, GCM y gh | Falló antes de la corrección. Sin ejecutar desde entonces | No      |
| Ubuntu                        | No ejecutadas                            | Correcta hasta la fase 3. Fases 4 y 4.5 sin ejecutar      | No      |
| macOS                         | No ejecutadas                            | Nunca empezó: GitHub no asignó equipo                     | No      |
| WSL                           | No ejecutadas                            | No está en CI                                             | No      |

El detalle por shell está en [shell-integration.md](shell-integration.md#matriz-de-compatibilidad).

## Resultados

**En local**, Windows 11, en una copia limpia con `npm ci`, el 2026-12-23:

| Comprobación                                          | Resultado                                                                |
| ----------------------------------------------------- | ------------------------------------------------------------------------ |
| Formato, lint y tipos                                 | Correctos                                                                |
| Unidad e interfaz                                     | 459 pasan                                                                |
| Integración, con shells reales                        | 230 pasan, 3 omitidas: dos de permisos POSIX y una de Fish que no aplica |
| `npm run test:package` (instala y ejecuta el paquete) | Correcto: 44 archivos, 114 kB                                            |
| Pruebas con Git 2.56.1.2, GCM 3.1.0 y gh 2.107        | Pasan: es la combinación con la que falló CI                             |

**Simulado:** GCM 3 con un doble (además del real), la red, las respuestas de GitHub y las cuentas. Zsh y Fish son las
de MSYS2 en Windows, no las de Linux ni macOS.

**CI real:** la última ejecución es anterior a las fases 4 y 4.5: Ubuntu correcta, Windows con el fallo ya corregido y
macOS sin empezar.

**Cobertura:** 84 % de las líneas, aunque cuenta como 0 lo que se prueba ejecutando el programa compilado (`cli`, `main`,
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

| Riesgo                                                      | Qué lo reduce                                                              |
| ----------------------------------------------------------- | -------------------------------------------------------------------------- |
| Bash 3.2 y las fechas de macOS se comportan de otra forma   | La comparación de fechas trata el empate como un cambio. Falta ejecutarlo  |
| Git, GCM o gh cambian su salida, como ya pasó con GCM 3     | Prueba con los programas reales y versiones impresas en CI                 |
| Las pruebas nuevas nunca se han ejecutado en Linux ni macOS | CI las exige. Puede aparecer algún fallo en la primera ejecución           |
| GitHub vuelve a no asignar equipo de macOS                  | Repetir el trabajo. No se puede dar macOS por compatible sin una ejecución |
| El nombre `gitflip` lo ocupa otra persona en npm            | Comprobarlo justo antes de publicar                                        |

## Requisitos para la primera versión

1. CI correcta en Ubuntu, Windows y macOS con el mismo commit. Si macOS no llega a ejecutarse, publicarlo como no
   validado.
2. Nombre definitivo, y comprobar que el comando `gitflip` no choca con otro paquete.
3. Documentos de comunidad: `CHANGELOG`, `SECURITY` y `CONTRIBUTING`.
4. Una prueba a mano en Linux o macOS.

## Lista de lanzamiento

- [ ] Revisar y confirmar los cambios de las fases 4 y 4.5
- [ ] CI correcta en los tres sistemas
- [ ] Nombre definitivo en `package.json`, README y documentos
- [ ] Documentos de comunidad e identidad visual del README
- [ ] Versión definitiva y `CHANGELOG`
- [ ] `npm ci`, `npm run check` y `npm run test:package` en una copia limpia
- [ ] Revisar `npm pack --dry-run`
- [ ] Quitar `private: true`
- [ ] `npm publish` con verificación en dos pasos. `prepublishOnly` repite todas las pruebas
- [ ] Etiqueta y versión en GitHub
- [ ] Instalar desde npm en un equipo limpio y repetir lo básico
