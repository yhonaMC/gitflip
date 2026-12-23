# Estrategia de autenticación

Cómo decide GitFlip si puede cambiar la cuenta de envío de un proyecto, y qué escribe. Investigado el
2026-12-21 con Git 2.54.0.windows.1, Git Credential Manager (GCM) 2.7.3 y GitHub CLI 2.93.0.

## Cómo elige Git una credencial

1. Reúne los `credential.helper` que aplican a la dirección, de todos los niveles y en orden. Un valor
   vacío descarta los anteriores.
2. Pregunta a cada uno hasta tener usuario y contraseña. Les pasa el usuario de la URL o, si no hay, el
   de `credential.<url>.username`.
3. El usuario que devuelve un gestor **sustituye** al preferido.

Consecuencia: `credential.username` es una petición, no una garantía. Depende de quién responda.

| Gestor                                      | Qué hace con el usuario preferido                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| GCM (`manager`)                             | Lo respeta. Si no tiene esa cuenta, abre su inicio de sesión. Sin usuario y con varias cuentas, pregunta |
| `gh auth git-credential`                    | Solo entrega la cuenta activa. Si se pide otra, no responde y el envío falla o pide contraseña           |
| Helper local que llama a `gh auth token -u` | Lo ignora: siempre entrega la cuenta escrita en el helper                                                |

`credential.useHttpPath` hace que GCM busque una credencial por repositorio: la guardada para
github.com deja de encontrarse. `GH_TOKEN` cambia la respuesta de `gh auth git-credential`, pero no la de
`gh auth token --user`.

### Qué se comprobó y cómo

Con los programas reales, dos cuentas inventadas (`gitflip-fake-a` y `-b`), almacenes temporales y la red
bloqueada. `git credential fill` muestra qué credencial elegiría Git **sin enviar nada**.

| Comprobación                                                | Resultado                                |
| ----------------------------------------------------------- | ---------------------------------------- |
| GCM con `credential.https://github.com.username` local      | Entrega la cuenta pedida en cada clon    |
| GCM con una cuenta que no tiene                             | No entrega otra: necesita interacción    |
| GCM con `useHttpPath=true`                                  | No encuentra la credencial de github.com |
| `gh auth git-credential` con otra cuenta preferida          | No entrega nada                          |
| Helper fijo local: usuario en la URL o `GH_TOKEN` presentes | Sigue entregando la cuenta fija          |
| Helper fijo con una cuenta sin sesión                       | No entrega nada; nunca usa otra cuenta   |

Las dos primeras filas y la del helper fijo se repiten en `tests/integration/real-auth.test.ts`.

### Dónde responde GCM: el fallo de CI en Windows

El 2026-12-22 `real-auth.test.ts` falló en el Windows de GitHub Actions: esperaba el método `gcm` y obtuvo
`gh_account`. En local pasaba.

- **Diferencia entre equipos.** La imagen de CI traía Git 2.56.1.windows.2, que incluye GCM 3.1.0. El equipo de
  desarrollo tiene GCM 2.7.3. Con ese Git y GCM el fallo se repite en local, con gh 2.93 y con gh 2.107.
- **Causa.** `git credential-manager github list` termina con código 0 en ambas versiones, pero GCM 3.1.0 escribe
  las cuentas en **stderr** y deja stdout vacío. GitFlip leía solo stdout, creía que GCM no tenía la cuenta y
  pasaba al método `gh_account`. No se sabe si el cambio de GCM es intencionado.
- **Clase de fallo.** Es de la implementación, no de la prueba ni de CI. Afectaba a cualquiera con GCM 3: sin
  sesión de esa cuenta en `gh`, GitFlip decía que no había ninguna.
- **Corrección.** `gcmHas` lee las dos salidas, solo si el programa terminó bien, y exige que una línea completa sea
  igual a la cuenta. Un mensaje que la mencione no cuenta.
- **Pruebas.** `account.test.ts` reproduce la salida de GCM 3 con un doble y falla sin la corrección. La prueba
  original no cambió y pasa con GCM 2.7.3 y con la combinación de CI (Git 2.56.1.2, GCM 3.1.0, gh 2.107).

## Dos métodos

**`gcm`.** Si todos los gestores activos son GCM y GCM ya tiene la cuenta, se escribe:

```text
credential.https://github.com.username = <cuenta>
```

Es el mecanismo documentado por GCM para varias cuentas. No se toca ningún gestor.

**`gh_account`.** En los demás casos reconocidos, si `gh` tiene sesión de la cuenta, se escribe un gestor
local solo para `https://github.com`: un valor vacío, que descarta los heredados en este clon, y una
función corta que pide el token a `gh auth token --hostname github.com --user <cuenta>` en cada conexión.

- El texto contiene la cuenta, nunca el token. La cuenta se valida como usuario de GitHub antes de
  escribirla, porque Git ejecuta ese texto en una shell.
- Si la sesión desaparece de `gh`, Git se queda sin credencial en vez de usar otra cuenta.
- Es la misma idea del helper escrito a mano que originó este caso, con el host fijo y sin responder si
  `gh` falla.

Ambos métodos afectan a enviar **y** descargar por HTTPS, y a todos los remotos de github.com del clon.
Si hay más de uno, la vista previa los nombra.

## Migrar un helper personalizado

Solo se sustituye un helper local si su texto es **idéntico**, salvo la cuenta, a una de las dos plantillas
conocidas (`core/auth.ts`). La comparación es de texto: no se ejecuta ni se reconstruye nada. El valor
anterior se guarda en el historial, porque no contiene secretos, y deshacer lo recupera byte a byte.

Cualquier diferencia, incluso un espacio, lo convierte en desconocido y se bloquea. Para admitir otra forma
hay que añadir su plantilla exacta y una prueba. El historial también se valida al leerlo: un archivo
editado no puede hacer que GitFlip escriba otro comando.

## Matriz de compatibilidad

| Situación                                                    | Cambiar cuenta   | Comportamiento                                 |
| ------------------------------------------------------------ | ---------------- | ---------------------------------------------- |
| HTTPS a github.com con GCM que tiene la cuenta               | Sí, `gcm`        | Preferencia local                              |
| HTTPS con GCM sin la cuenta, y `gh` con sesión               | Sí, `gh_account` | Gestor local                                   |
| HTTPS con `gh auth git-credential`                           | Sí, `gh_account` | Gestor local                                   |
| HTTPS con helper local reconocido                            | Sí, `gh_account` | Se sustituye y se puede recuperar              |
| HTTPS con `store`, `cache`, `wincred`, llaveros o sin gestor | Sí, `gh_account` | Probado solo con reglas, no con esos gestores  |
| Usuario en la URL, o `useHttpPath`                           | Sí, `gh_account` | La URL no cambia                               |
| Helper desconocido, comodines u otras reglas locales         | No               | Diagnóstico. No se ejecuta ni se modifica      |
| Configuración incluida, `GIT_CONFIG_*` o `-c`                | No               | Anularía el cambio                             |
| `http.extraheader`, credencial dentro de la URL              | No               | Podría enviarse otra credencial                |
| Varias direcciones de envío, o destino ambiguo               | No               | No se puede garantizar la cuenta de cada una   |
| Worktrees vinculados, o identidad fijada por worktree        | No               | Afectaría a otras carpetas                     |
| SSH                                                          | No               | Depende de la clave. Previsto, sin implementar |
| GitHub Enterprise, GitLab y otros                            | No               | Solo github.com                                |
| Cuenta sin sesión en GCM ni en `gh`                          | No               | Indica `gh auth login`                         |
| `gh` anterior a 2.40                                         | Solo `gcm`       | No admite `--user`                             |

En todos los «No» se puede seguir cambiando el autor, salvo con worktrees.

## Qué se afirma después de aplicar

| Dato                               | Cómo se sabe                                                              |
| ---------------------------------- | ------------------------------------------------------------------------- |
| Perfil guardado                    | Archivo de GitFlip                                                        |
| Autor aplicado, cuenta configurada | Se relee la configuración efectiva                                        |
| Credencial comprobada              | «Comprobar acceso»: se pide a Git su credencial y GitHub dice de quién es |
| Permiso en el repositorio          | «Comprobar acceso»: API de GitHub, por cuenta de `gh`                     |
| Que el envío funcione              | **No se afirma.** Las reglas de rama y otros factores pueden rechazarlo   |

La credencial solo se pide a Git si todos los gestores son conocidos. Se mantiene en memoria, se usa en una
consulta a github.com y no se guarda ni se muestra.

## Fuentes

- [Varias cuentas en GCM](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/multiple-users.md)
  y [configuración](https://github.com/git-ecosystem/git-credential-manager/blob/main/docs/configuration.md)
- [gitcredentials](https://git-scm.com/docs/gitcredentials), leído en la copia instalada con Git
- [Código del helper de gh](https://github.com/cli/cli/blob/trunk/pkg/cmd/auth/gitcredential/helper.go) y
  [gh auth token](https://cli.github.com/manual/gh_auth_token)
- [Correos en la API de GitHub](https://docs.github.com/en/rest/users/emails) y
  [direcciones noreply](https://docs.github.com/en/account-and-profile/reference/email-addresses-reference)
