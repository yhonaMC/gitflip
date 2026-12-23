# Rendimiento del indicador

Medido el 2026-12-23 en Windows 11 (10.0.26300), AMD Ryzen 7 7800X3D, Node 24.15.0, Git para Windows 2.54, con
PowerShell 5.1, PowerShell 7.7.1 y Git Bash 5.3. En otro equipo los números serán distintos. Para repetirlo
(cerca de un minuto; usa solo una carpeta temporal):

```sh
npm run bench
```

## Resultado frente a los objetivos

| Camino                                           | Objetivo | Medido                                     | ¿Se cumple?                     |
| ------------------------------------------------ | -------- | ------------------------------------------ | ------------------------------- |
| Caliente: nada cambió                            | < 10 ms  | p50 1,0–6,0 ms; p99 1,7–9,0 ms             | Sí, con picos aislados de 18 ms |
| Volver a un proyecto ya visto (PowerShell)       | < 20 ms  | Igual que en caliente                      | Sí                              |
| Volver a un proyecto ya visto (Bash, Zsh, Fish)  | < 20 ms  | Es un camino frío: guardan solo el último  | No                              |
| Frío: proyecto nuevo o algo cambió               | < 100 ms | 102–138 ms (PowerShell), 128–171 ms (Bash) | No, por poco                    |
| Primer prompt de la sesión dentro de un proyecto | < 100 ms | 221 ms (5.1), 192 ms (7), 136 ms (Bash)    | No                              |

El camino frío ocurre al entrar en otro proyecto o tras un cambio de identidad, no en cada prompt.

## Antes y después de la fase 4.5

En Windows, `cmd\git.exe` es una envoltura que arranca el Git real. El indicador ahora va directo al real. Comparación
con las dos versiones intercaladas, 50 repeticiones de `gitflip prompt --hook`, en ms (p50 / p95 / p99):

| Situación                                   | Antes                 | Después               | Cambio de p50 |
| ------------------------------------------- | --------------------- | --------------------- | ------------- |
| Fuera de un proyecto, PATH de PowerShell    | 106,2 / 119,9 / 133,6 | 95,3 / 112,6 / 119,0  | −10 %         |
| Proyecto pequeño, PATH de PowerShell        | 110,4 / 126,7 / 137,8 | 99,5 / 110,8 / 119,9  | −10 %         |
| `include` e `insteadOf`, PATH de PowerShell | 194,1 / 213,9 / 350,5 | 158,9 / 181,1 / 220,4 | −18 %         |
| Proyecto pequeño, PATH de Git Bash          | 102,4 / 109,6 / 123,2 | 103,0 / 111,1 / 118,8 | Ninguno       |

Git Bash ya tiene el Git real en su PATH, por eso no gana nada al abrirse desde ahí. En Linux y macOS no hay
envoltura. El camino caliente no cambia.

## Tiempo añadido a cada prompt, en ms

Lo mide cada shell con su reloj, dentro de la sesión: es la latencia real de la integración completa. 200
repeticiones en caliente, versión actual.

| Situación                    | 5.1 p50 / p95 / p99 / máx | 7 p50 / p95 / p99 / máx | Bash p50 / p95 / p99 / máx |
| ---------------------------- | ------------------------- | ----------------------- | -------------------------- |
| Fuera de un proyecto         | 1,3 / 1,8 / 2,7 / 13,9    | 1,1 / 1,6 / 1,8 / 6,3   | 1,0 / 1,5 / 1,7 / 1,9      |
| Proyecto pequeño, con perfil | 2,4 / 3,6 / 4,1 / 18,4    | 1,8 / 2,6 / 3,7 / 15,1  | 3,8 / 5,0 / 5,9 / 6,0      |
| Proyecto de 10 000 archivos  | 2,2 / 3,4 / 4,4 / 5,6     | 1,7 / 3,5 / 4,9 / 15,0  | 3,8 / 5,0 / 5,6 / 6,7      |
| Carpeta a 10 niveles         | 3,8 / 5,0 / 5,4 / 5,4     | 4,0 / 5,6 / 7,4 / 8,7   | 6,0 / 7,7 / 9,0 / 9,2      |
| Sin perfil que coincida      | 2,2 / 3,0 / 3,5 / 4,9     | 1,8 / 2,5 / 2,8 / 4,4   | 3,8 / 4,9 / 5,3 / 5,7      |
| Con `include` e `insteadOf`  | 2,2 / 4,0 / 5,6 / 6,0     | 2,3 / 3,2 / 4,4 / 5,5   | 4,3 / 5,5 / 5,8 / 6,5      |

| Una sola vez por sesión o proyecto, antes → después (una muestra) | 5.1       | 7         | Bash      |
| ----------------------------------------------------------------- | --------- | --------- | --------- |
| Cargar el script al abrir la terminal                             | 27 → 62   | 34 → 47   | 39 → 43   |
| Primer prompt en el primer proyecto                               | 220 → 221 | 200 → 192 | 145 → 136 |
| Entrar en otro proyecto                                           | 108 → 103 | 145 → 114 | 149 → 132 |
| Entrar en uno sin perfil                                          | 111 → 102 | 123 → 107 | 154 → 128 |
| Entrar en uno con `include` e `insteadOf`                         | 149 → 137 | 171 → 138 | 213 → 171 |

El script de carga apenas cambió: en esa fila se ve sobre todo cuánto varía una muestra única. Entre ejecuciones se han visto
de 27 a 81 ms en 5.1.

Zsh y Fish se midieron aparte en la fase 4, con las versiones de MSYS2, que en Windows pasan por una capa de
compatibilidad: unos 3 y 9 ms de media en caliente. No representan a Linux ni a macOS.

## Solo el proceso de Node, en ms

30 repeticiones de `gitflip prompt --hook`, sin la shell, versión actual.

| Situación                    | p50   | p95   | p99   | máx   |
| ---------------------------- | ----- | ----- | ----- | ----- |
| Node vacío                   | 39,6  | 42,9  | 44,1  | 44,1  |
| Fuera de un proyecto         | 100,0 | 105,6 | 124,8 | 124,8 |
| Proyecto pequeño, con perfil | 107,9 | 119,5 | 121,2 | 121,2 |
| Proyecto de 10 000 archivos  | 106,9 | 121,1 | 124,2 | 124,2 |
| Carpeta a 10 niveles         | 103,7 | 106,6 | 109,1 | 109,1 |
| Sin perfil que coincida      | 103,1 | 107,9 | 109,4 | 109,4 |
| Con `include` e `insteadOf`  | 134,9 | 147,0 | 300,7 | 300,7 |

De unos 100 ms, 40 son Node vacío, unos 13 cargar los módulos y el resto los dos procesos de Git. Si `gh` gestiona las
credenciales se añaden entre 15 y 30 ms. El tamaño del proyecto no influye, porque no se leen sus archivos.

## Decisiones

- **La shell decide si hay que preguntar.** Un proceso de Node por prompt costaría unos 100 ms siempre.
- **`prompt` es un programa aparte**, sin React, Ink, Zod ni catálogos (una prueba lo comprueba): Zod solo
  añade unos 80 ms e Ink unos 450.
- **Dos procesos de Git** en paralelo en vez de la docena de la lectura completa. Lo que solo Git debe
  interpretar se le pregunta aparte: por eso `insteadOf` tarda más.
- **`gh` se pregunta a la vez que Git** cuando tiene configuración, y se cancela si no hacía falta.
- **PowerShell usa `GetCommand` en vez de `Get-Item`** para leer el prompt anterior: `Get-Item` carga un módulo.
  La carga del script bajó de 229 a 68 ms en 5.1 y de 165 a 32 ms en 7.
- **Fish usa dos sustituciones `(…)` por prompt** en vez de una por archivo: de 128 a unos 9 ms en Windows.
- **Agrupar el código en un archivo se descartó**: gana unos 7 ms y exige añadir un empaquetador.
- **La caché de compilación de Node se descartó**: 123 ms frente a 114 sin ella.
- **Bajar siempre de 100 ms no compensa.** Node vacío y Git ya suman unos 85. Quitar una de las dos lecturas de Git
  obligaría a interpretar su configuración por cuenta propia y podría mostrar una identidad equivocada.
- **Sin proceso residente ni componente nativo.** Bajarían el camino frío de 100 ms, pero solo ahorrarían
  décimas al cambiar de proyecto, a cambio de un servicio que mantener y vigilar.

## Límites de estas medidas

- Un solo equipo, rápido, y con la caché de disco caliente. Un antivirus o un disco lento suben el camino frío.
- Los valores de «una sola vez» son una muestra por ejecución y varían decenas de milisegundos.
- No se midió en Linux ni en macOS. El benchmark no forma parte de las pruebas, para que CI no falle por
  tiempos.
